// The server engine: the rules of the game, with no page or window. It owns the world, creatures,
// weather, time of day and every player's state. Players' games change it only through act(), and
// it tells them what happened through its sink (see events.js). Single-player runs one engine in the
// page with one player, LOCAL.
import { World, LIT } from '../world.js';
import { WH } from '../consts.js';
import { SOLID, isWater, DEFAULT_HOTBAR, blockDrops } from '../blocks.js';
import { safeFromLava } from '../player.js';
import { trample } from '../farming.js';
import { itemDef } from '../items.js';
import { EntityManager } from '../entities.js';
import { Weather } from '../weather.js';
import { PlayerState } from './player-state.js';
import { EV } from './events.js';
import * as blocks from './blocks-rules.js';
import * as uses from './use-rules.js';
import * as screens from './screens.js';
import * as achievements from './achievements.js';
import { raycast } from '../physics.js';
import { FORMAT3, HOST, regionOf } from '../save/format3.js';
import { ruinsOf } from '../ruins/guard.js';

export const LOCAL = 'local';
export const FORMAT = 2;
export const DAY_LENGTH = 1200;

export const DIFFICULTIES = {
  peaceful: { label: 'Peaceful', hint: 'No Hollows. Health and hunger refill on their own.', mobDamage: 0 },
  easy: { label: 'Easy', hint: 'Hollows hit for 1 heart.', mobDamage: 2 },
  normal: { label: 'Normal', hint: 'Hollows hit for 1½ hearts.', mobDamage: 3 },
  hard: { label: 'Hard', hint: 'Hollows hit for 2½ hearts.', mobDamage: 5 },
};

export class Engine {
  /**
   * seed, genSettings: the world's. save: a format 2 save, or null for a new world. entry: the
   * world list's entry for a new world (its mode and difficulty from Create world). mode: a game
   * mode that wins over the save's (testing). sink(playerId, type, data): where events go. pool:
   * the WorkerPool for generation, if any.
   */
  constructor({ seed, genSettings, save = null, entry = null, mode = null, sink = () => {}, pool = null, clock = () => Date.now() / 1000 }) {
    this.clock = clock; // seconds, for checking how long a player took (digging, eating)
    // Asked after an achievement is earned: the host saves the world soon (and then writes the
    // installation's record of achievements).
    this.onSaveSoon = null;
    this.killer = null; // the player whose hit is being dealt (attack), for the kill achievements
    this.seed = seed;
    this.save = save;
    this.newMode = mode || save?.mode || entry?.mode || 'survival';
    this.sink = sink;
    this.world = new World(seed, save?.mods, genSettings, save?.tiles, ruinsOf(save)); // save.tiles: furnace and chest contents
    this.world.loadGrowth(save?.growth); // saplings' growth stages
    if (pool) this.world.attachPool(pool);
    this.difficulty = DIFFICULTIES[save?.difficulty] ? save.difficulty : DIFFICULTIES[entry?.difficulty] ? entry.difficulty : 'normal';
    this.time = save?.time ?? 0.03;
    this.weather = new Weather(save?.weather, this.world.sea);
    // Rules a server can set (its settings). These are how single-player has always played, and
    // single-player never changes them.
    // (ps, x, y, z) -> whether the player may build there; a server's spawn protection sets it.
    this.mayBuild = null;
    this.rules = { pvp: false, keepInventory: true, mobSpawning: true, dayCycle: true, weatherCycle: true };
    this.players = new Map();
    // Mods (2.0): their block and item ids in this world, and what they keep (api.storage) by mod id;
    // a mod's data stays whether or not it is loaded.
    this.ids = { blocks: { ...save?.ids?.blocks }, items: { ...save?.ids?.items } };
    this.modData = save?.modData && typeof save.modData === 'object' ? save.modData : {};
    // Creatures make sounds for everyone near them; `to` (a body): only that player hears it.
    this.audio = {
      play: (name, opts = {}) => {
        if (!opts.to) { this.broadcast(EV.SOUND, { name, opts }); return; }
        const { to, ...rest } = opts;
        const ps = this.playerOf(to);
        if (ps) this.send(ps.id, EV.SOUND, { name, opts: rest });
      },
    };
    this.bodies = []; // the players' bodies, in the order they joined (creatures look at these)
    this.entities = new EntityManager(this.world, () => this.bodies, this.audio);
    // An item goes to the player who touches it.
    this.entities.onPickup = (body, iid, count, dur) => {
      const ps = this.playerOf(body);
      if (!ps) return count;
      const left = ps.inv.add(iid, count, dur);
      if (left < count) this.send(ps.id, EV.INVENTORY);
      return left;
    };
    this.placeTimer = 0;
    // A creature killed by a hit counts for the player who hit it (a mod's hit: the local player).
    this.entities.onMobKilled = (type) => this.track(this.killer || this.players.get(LOCAL), 'kill', type);
    this.spawn = save?.spawn ?? this.findSpawn();
    // Blocks the simulation breaks (water washing a torch away) drop for players in Survival.
    this.world.onBlockBroken = (x, y, z, bid) => {
      if (![...this.players.values()].some((p) => p.body.survival)) return;
      for (const [did, n] of blockDrops(bid)) this.entities.spawnItem(did, n, x + 0.5, y + 0.3, z + 0.5);
    };
    // A furnace or chest went (broken, or replaced by a mod): what it held drops where it stood.
    this.onDataGone = null; // (x, y, z): for the page, whose screen of it closes
    this.world.onDataRemoved = (x, y, z, stacks) => {
      for (const st of stacks) this.entities.spawnItem(st.id, st.count, x + 0.5, y + 0.3, z + 0.5, st.dur);
      this.checkScreens();
      if (this.onDataGone) this.onDataGone(x, y, z);
    };
  }

  /** An action of a player's (see the actions in run's switch). Returns what the action returns. */
  act(playerId, a) {
    const ps = this.players.get(playerId);
    if (!ps || !a) return undefined;
    const r = this.run(ps, a);
    // Mods hear armorChanged as soon as what the player wears changed.
    achievements.armorCheck(this, ps);
    return r;
  }

  run(ps, a) {
    switch (a.t) {
      case 'select': ps.selected = (((a.slot | 0) % 9) + 9) % 9; this.send(ps.id, EV.INVENTORY); return true; // a dig carries on with the new tool
      case 'dig': return blocks.dig(this, ps, a.hit);
      case 'break': return blocks.playerBreak(this, ps, a.hit);
      case 'place': return blocks.useOn(this, ps, a.hit);
      case 'attack': return a.playerId !== undefined ? blocks.attackPlayer(this, ps, a.playerId) : blocks.attack(this, ps, a.mobId);
      case 'use':
        ps.sneaking = Boolean(a.sneaking); // what a server's mods read as the player's sneaking
        return uses.use(this, ps, a.hit, ps.sneaking);
      case 'bucket': return uses.useBucket(this, ps, a.hit === undefined ? undefined : blocks.toHit(a.hit));
      case 'eatStart': return uses.eatStart(this, ps);
      case 'eat': return uses.eat(this, ps);
      case 'pick': return uses.pick(this, ps, a.hit);
      case 'throw': return uses.throwHeld(this, ps, Boolean(a.all));
      case 'move': return this.move(ps, a);
      case 'respawn': return this.respawn(ps);
      case 'screen.open': return screens.open(this, ps, a.kind, a.pos);
      case 'screen.close': screens.close(this, ps); return true;
      case 'slot': return screens.clickRef(this, ps, a.ref, Boolean(a.right), Boolean(a.shift));
      case 'book': return screens.book(this, ps, a.recipe, Boolean(a.all));
      case 'mode': {
        if (a.mode !== 'survival' && a.mode !== 'creative') return false;
        ps.mode = a.mode;
        if (a.mode === 'survival') ps.body.fly = false;
        this.send(ps.id, EV.INVENTORY);
        return true;
      }
      case 'difficulty':
        if (!DIFFICULTIES[a.difficulty]) return false;
        this.difficulty = a.difficulty;
        return true;
      case 'creative.take': return screens.creativeTake(this, ps, a.id);
      default: throw new Error(`Unknown action ${a.t}`);
    }
  }

  // ---------- Movement and survival ----------
  /**
   * A player's game moved their body one step and reports it: { dt, from, pos, vel, yaw, pitch,
   * fly, moved, landedFall } (from: where the step started). A step faster than the player could move is refused: the body goes back
   * to where it was, and the answer is { pos } for the game to put it there. Then hunger, air and
   * damage run (Player.survive), with Peaceful's refill, the fall out of the world and trampling.
   */
  move(ps, a) {
    const body = ps.body;
    if (body.dead) return {};
    // Where the step started: as the game reports it (`from`), else where the last step ended,
    // unless the body was put somewhere new since (a teleport, a respawn: a new pos array).
    if (body.pos !== ps.seenPos || !ps.lastPos) { ps.seenPos = body.pos; ps.lastPos = [...body.pos]; }
    if (Array.isArray(a.from)) ps.lastPos = a.from.map(Number);
    if (Array.isArray(a.pos) && a.pos !== body.pos) for (let i = 0; i < 3; i++) body.pos[i] = +a.pos[i];
    if (Array.isArray(a.vel) && a.vel !== body.vel) body.vel = a.vel.map(Number);
    if (typeof a.yaw === 'number') body.yaw = a.yaw;
    if (typeof a.pitch === 'number') body.pitch = a.pitch;
    const flew = body.fly;
    if (typeof a.fly === 'boolean') body.fly = a.fly;
    if (typeof a.sneaking === 'boolean') ps.sneaking = a.sneaking; // what a server's mods read
    const dt = Math.max(0, Math.min(0.25, +a.dt || 0));
    const prev = ps.lastPos;
    const across = Math.hypot(body.pos[0] - prev[0], body.pos[2] - prev[2]);
    // The fastest a step can go: flying (before or after this step) or walking, or what the body's
    // own speed carries it (gliding after flight stops, a knockback), up to 30 blocks a second.
    const carried = Math.min(30, Math.hypot(body.vel[0], body.vel[2]));
    const fastest = Math.max((flew || body.fly ? 22 : 5.6) * 1.5 + 3, carried * 1.25 + 3);
    if (across > fastest * Math.max(dt, 0.05)) {
      for (let i = 0; i < 3; i++) body.pos[i] = prev[i];
      body.vel = [0, 0, 0];
      return { pos: [...prev] };
    }
    const moved = Math.max(0, Math.min(+a.moved || 0, across + 1e-6));
    const landedFall = Math.max(0, +a.landedFall || 0);
    body.survive(dt, { moved, landedFall });
    // Peaceful: hunger and health refill on their own.
    if (this.difficulty === 'peaceful' && body.survival && !body.dead) {
      body.exhaustion = 0;
      body.hunger = Math.min(20, body.hunger + dt * 0.5);
      body.peacefulRegen = (body.peacefulRegen || 0) + dt;
      if (body.peacefulRegen >= 2) { body.peacefulRegen = 0; body.health = Math.min(20, body.health + 1); }
    }
    this.track(ps, 'distance', across);
    // A jump (or any fall of more than 1.1 blocks) onto farmland tramples it back to dirt.
    if (landedFall > 0) {
      const [px, py, pz] = body.pos;
      trample(this.world, Math.floor(px), Math.floor(py - 0.05), Math.floor(pz), landedFall);
    }
    if (body.pos[1] < -40) {
      if (body.survival) body.damage(1000, null, 'void'); else this.placeAtSpawn(ps);
    }
    ps.lastPos = [...body.pos];
    ps.seenPos = body.pos;
    return {};
  }

  /** Close every block screen whose block went or whose player walked away. */
  checkScreens() { for (const ps of this.players.values()) screens.check(this, ps); }

  /** A dead player comes back at the spawn with full health. */
  respawn(ps) {
    if (!ps.body.dead) return false;
    this.placeAtSpawn(ps);
    ps.body.respawnStats();
    this.send(ps.id, EV.RESPAWN);
    return true;
  }

  /** What the engine hears from a player's body: hurt, armor breaking, death. */
  hookBody(ps) {
    const body = ps.body;
    // knock: the push the hit gave, for a game whose body moves itself (on a server).
    body.onHurt = (dealt, knock) => this.send(ps.id, EV.HURT, knock ? { knock: [...knock] } : {});
    body.onArmorBreak = (stacks) => {
      for (const s of stacks) this.send(ps.id, EV.TOAST, { text: `Your ${itemDef(s.id).name} broke!` });
      this.send(ps.id, EV.SOUND, { name: 'break', opts: { mat: 'stone' } });
      this.send(ps.id, EV.ARMOR_BROKE, { stacks: stacks.map((s) => ({ ...s })) });
      this.send(ps.id, EV.INVENTORY);
      this.track(ps, 'armor', ps.inv.armor.map((st) => (st ? st.id : null)));
    };
    body.onDeath = () => {
      if (ps.screen) screens.close(this, ps);
      if (!this.rules.keepInventory) this.dropAll(ps);
      this.send(ps.id, EV.DEATH, body.deathCause === 'player' ? { cause: 'player', by: ps.hitBy } : { cause: body.deathCause });
    };
  }

  /** Everything a player carries and wears falls where they are (a death where inventories are not kept). */
  dropAll(ps) {
    const [x, y, z] = ps.body.pos;
    const out = (s) => { if (s) this.entities.spawnItem(s.id, s.count, x, y + 0.6, z, s.dur); };
    for (const list of [ps.inv.slots, ps.inv.armor, ps.grid.cells, ps.tableGrid.cells]) {
      for (let i = 0; i < list.length; i++) { out(list[i]); list[i] = null; }
    }
    out(ps.cursor);
    ps.cursor = null;
    this.send(ps.id, EV.INVENTORY);
  }

  /** Count something a player did toward achievements. */
  /** Feed an achievement event to a player's tracker (Survival only; see achievements.js). */
  track(ps, type, data) { achievements.track(this, ps, type, data); }

  /** Send an event to one player. */
  send(playerId, type, data = {}) { this.sink(playerId, type, data); }
  /** Send an event to every player. */
  broadcast(type, data = {}) { for (const id of this.players.keys()) this.sink(id, type, data); }

  // ---------- Spawning ----------
  findSpawn() {
    const { terrain, ruins, sea } = this.world;
    let [x, z] = terrain.findSpawn();
    // Beside a ruin rather than on its roof, where there is dry land beside it.
    const p = ruins.at(x, z);
    if (p) for (const [px, pz] of [[p.x1 + 4, z], [p.x0 - 4, z], [x, p.z1 + 4], [x, p.z0 - 4]]) {
      if (ruins.ground.at(px, pz) >= sea && !ruins.at(px, pz)) { x = px; z = pz; break; }
    }
    return [x + 0.5, z + 0.5];
  }

  /**
   * Feet height for a spawn at column (x, z): on the ground (under a sky island, never on it), or,
   * where the ground is under water, in the top water block so the player starts swimming.
   */
  spawnY(x, z) {
    const world = this.world;
    const s = world.terrain.sample(x, z);
    let y = s.island ? Math.min(s.island.base - 1, world.topSolidY(x, z)) : world.topSolidY(x, z);
    while (y > 0 && !SOLID[world.getBlock(x, y, z)]) y--;
    if (isWater(world.getBlock(x, y + 1, z))) {
      let w = y + 1;
      while (w < WH - 1 && isWater(world.getBlock(x, w + 1, z))) w++;
      return w + 0.5;
    }
    return y + 1.01;
  }

  /** Put a player's body at column (px, pz), on the ground; returns the feet height. */
  spawnAt(ps, px, pz) {
    const x = Math.floor(px), z = Math.floor(pz);
    this.world.ensure(x >> 4, z >> 4, LIT);
    const y = this.spawnY(x, z);
    ps.body.pos = [px, y, pz];
    ps.body.vel = [0, 0, 0];
    return y;
  }

  placeAtSpawn(ps) { return this.spawnAt(ps, this.spawn[0], this.spawn[1]); }

  // ---------- Players ----------
  /**
   * Add a player from their saved fields (a save object), or a new one when saved is null. name: the
   * name mods see (default: the id).
   */
  addPlayer(id, saved, { name } = {}) {
    const ps = new PlayerState(id, this.world, saved, name ?? id);
    ps.mode = saved ? (id === LOCAL ? this.newMode : saved.mode || 'survival') : this.newMode;
    this.players.set(id, ps);
    this.hookBody(ps);
    screens.hookGrids(this, ps);
    ps.inv.onHeld = (iid) => this.track(ps, 'item', iid);
    this.bodies.push(ps.body);
    if (!saved?.inv && ps.mode === 'creative') DEFAULT_HOTBAR.forEach((bid, i) => { ps.inv.slots[i] = { id: bid, count: 64 }; });
    const body = ps.body;
    if (saved?.player) {
      const p = saved.player;
      body.pos = [p.x, p.y, p.z];
      body.yaw = p.yaw; body.pitch = p.pitch; body.fly = !!p.fly && body.mode === 'creative';
      body.health = p.health ?? 20; body.hunger = p.hunger ?? 20;
      body.saturation = p.saturation ?? 5; body.air = p.air ?? 10;
      this.world.ensure(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4, LIT);
      // Terrain is regenerated from the seed, so newer generation can put lava where the player
      // was saved: lift them onto the first floor above it, or else to the spawn.
      const safe = safeFromLava((x, y, z) => this.world.getBlock(x, y, z), body.pos, body.half, body.height, WH);
      if (!safe) this.placeAtSpawn(ps);
      else if (safe !== body.pos) { body.pos = safe; body.vel = [0, 0, 0]; }
    } else this.placeAtSpawn(ps);
    ps.settle(saved, (sid, count, dur) => this.dropAtFeet(ps, sid, count, dur));
    // A world from before achievements: what the player carries and wears counts.
    if (saved && saved.achievements === undefined && ps.mode === 'survival') {
      ps.inv.noteHeld();
      achievements.trackArmor(this, ps);
    }
    return ps;
  }

  // ---------- Mods ----------
  /**
   * What the mod API works on for one player (modding.js connectGame({ engine, playerId, client })):
   * the world, that player's body, inventory and achievements, all the engine's. client holds what
   * stays with the player's own game: panel, tileColor, sneaking, containerChanged (redraw an open
   * screen).
   */
  modGame(playerId, client = {}, extra = {}) {
    const engine = this;
    const ps = () => engine.players.get(playerId);
    return {
      ...extra,
      get world() { return engine.world; },
      get entities() { return engine.entities; },
      get player() { return ps().body; },
      get inv() { return ps().inv; },
      selected: () => ps().selected,
      getTime: () => engine.time,
      setTime: (t) => { engine.time = t; },
      sound: (name, opts) => engine.send(playerId, EV.SOUND, { name, opts }),
      toast: (text) => engine.send(playerId, EV.TOAST, { text }),
      refresh: () => engine.send(playerId, EV.INVENTORY),
      sneaking: () => (client.sneaking ? client.sneaking() : Boolean(ps().sneaking)), // a server's player: as their game last reported
      raycast: (reach) => {
        const body = ps().body;
        const h = raycast(engine.world, body.eye(), body.look(), Math.max(0, Math.min(64, reach)));
        return h ? { x: h.hit[0], y: h.hit[1], z: h.hit[2], id: h.id, normal: [...h.normal] } : null;
      },
      wearTool: (n) => { for (let i = 0; i < n; i++) blocks.useTool(engine, ps()); },
      heldTool: () => blocks.heldTool(ps()),
      placeAs: (by, item, x, y, z, face, look) => blocks.placeAs(engine, by, item, x, y, z, face, look),
      containerChanged: (x, y, z) => { if (client.containerChanged) client.containerChanged(x, y, z); },
      grantAchievement: (id) => achievements.grant(engine, ps(), id),
      hasAchievement: (id) => ps().tracker.has(id),
      panel: (...a) => client.panel(...a),
      tileColor: (tile) => (client.tileColor ? client.tileColor(tile) : [0, 0, 0]),
    };
  }

  /**
   * What the mod API's server side works on (modding.js connectServer): the world, time, creatures
   * and items, every player (players(): their PlayerStates; player(id): one player's modGame), and
   * sounds every player hears. client: as for modGame (single-player passes its own).
   */
  modServer(client = {}, extra = {}) {
    const engine = this;
    return {
      ...extra,
      engine,
      get world() { return engine.world; },
      get entities() { return engine.entities; },
      get modData() { return engine.modData; },
      getTime: () => engine.time,
      setTime: (t) => { engine.time = t; },
      sound: (name, opts) => engine.broadcast(EV.SOUND, { name, opts }),
      placeAs: (by, item, x, y, z, face, look) => blocks.placeAs(engine, by, item, x, y, z, face, look),
      containerChanged: (x, y, z) => { if (client.containerChanged) client.containerChanged(x, y, z); },
      players: () => [...engine.players.values()],
      player: (id) => engine.modGame(id, id === LOCAL ? client : {}),
    };
  }

  /** The player whose body this is. */
  playerOf(body) {
    for (const ps of this.players.values()) if (ps.body === body) return ps;
    return null;
  }

  /** How much daylight there is now: 0 at night, 1 by day (as the sky is drawn). */
  daylight() {
    const elev = Math.sin(this.time * Math.PI * 2);
    return Math.max(0, Math.min(1, (elev + 0.12) / 0.4));
  }

  // ---------- The simulation ----------
  /**
   * One simulation step for everyone: time of day, the world (fluids, furnaces), open screens,
   * random ticks around each player, creatures and items, the weather, and once a second the
   * place achievements. Called only while the game simulates (not while paused).
   */
  tick(dt) {
    const day = this.daylight();
    if (this.rules.dayCycle) this.time = (this.time + dt / DAY_LENGTH) % 1;
    const players = [...this.players.values()];
    this.world.tick(dt);
    this.world.tickFurnaces(dt);
    for (const ps of players) if (ps.screen) screens.check(this, ps);
    this.world.randomTicksAt(dt, players.map((ps) => [Math.floor(ps.body.pos[0]) >> 4, Math.floor(ps.body.pos[2]) >> 4]), Math.random);
    this.entities.update(dt, { day, peaceful: this.difficulty === 'peaceful', spawning: this.rules.mobSpawning, mobDamage: DIFFICULTIES[this.difficulty].mobDamage });
    // Rain and snow are drawn by each player's game; in step 1 the weather follows the first player.
    if (players.length) this.weather.update(dt, players[0].body.eye(), this.rules.weatherCycle);
    this.observe();
    this.placeTimer += dt;
    if (this.placeTimer >= 1) {
      this.placeTimer = 0;
      for (const ps of players) achievements.placeChecks(this, ps);
    }
  }

  /**
   * Checks that run every drawn frame once the world is ready, paused or not (as 2.5.3 did): mods
   * hear armorChanged when what a player wears changed, however it changed.
   */
  observe() {
    for (const ps of this.players.values()) achievements.armorCheck(this, ps);
  }

  /** Drop items where a player stands. */
  dropAtFeet(ps, id, count, dur) {
    const p = ps.body.pos;
    this.entities.spawnItem(id, count, p[0], p[1] + 0.3, p[2], dur);
  }

  /** Add a player from their record (format 3; see src/save/format3.js), or a new one. */
  loadPlayer(id, record, opts) { return this.addPlayer(id, record || null, opts); }

  /**
   * Take a player out of the world (they left): an open screen closes and what the cursor and
   * grids held goes back to the inventory as far as it fits. The rest stays in their record
   * (cursor, grid, spill) and settle() gives it back when they return: nothing drops, since a
   * player who left cannot pick it up. Returns their record.
   */
  removePlayer(id) {
    const ps = this.players.get(id);
    if (!ps) return null;
    ps.screen = null;
    ps.stow();
    const record = ps.serializeInto({});
    this.players.delete(id);
    this.bodies.splice(this.bodies.indexOf(ps.body), 1);
    return record;
  }

  // ---------- Saving ----------
  /**
   * The world in parts (format 3): world info, every player's record ('host' for LOCAL), and the
   * regions whose chunks' edits changed since the last save (every region with `all`). Changes
   * nothing: saveParts marks them saved once written.
   */
  serializeParts({ all = false } = {}) {
    const world = {
      format: FORMAT3, seed: this.seed, gen: this.world.settings, spawn: this.spawn, mode: this.players.get(LOCAL)?.mode ?? this.newMode,
      difficulty: this.difficulty, time: this.time, weather: this.weather.serialize(),
      tiles: this.world.data.serialize(), growth: this.world.serializeGrowth(), ruins: this.world.ruinInfo,
      ids: this.ids, modData: this.modData,
    };
    const players = {};
    for (const [id, ps] of this.players) players[id === LOCAL ? HOST : id] = ps.serializeInto({});
    const mods = this.world.serializeMods();
    const changed = all ? null : this.world.editedSince;
    const picked = {};
    for (const k of Object.keys(mods)) if (!changed || changed.has(k)) picked[k] = mods[k];
    // A chunk whose edits are all gone still rewrites its region (as an empty list).
    if (changed) for (const k of changed) if (!picked[k]) picked[k] = [];
    const regions = {};
    for (const k of Object.keys(picked)) (regions[regionOf(k)] ||= {})[k] = picked[k];
    // A changed region is written whole: add its unchanged chunks.
    if (changed) for (const k of Object.keys(mods)) { const r = regions[regionOf(k)]; if (r && !r[k]) r[k] = mods[k]; }
    return { world, players, regions };
  }
  /**
   * Save in parts: write(parts) puts them on disk and throws if it cannot. Only once it returned
   * do the regions it wrote count as saved; after a failure the next save writes them again.
   */
  saveParts(write, opts) {
    const taken = [...this.world.editedSince];
    const parts = this.serializeParts(opts);
    write(parts);
    for (const k of taken) this.world.editedSince.delete(k);
    return parts;
  }
  /** The world as a format 2 save, with the LOCAL player's fields. */
  serialize() {
    const save = { format: FORMAT, seed: this.seed, spawn: this.spawn };
    const ps = this.players.get(LOCAL);
    const mine = ps ? ps.serializeInto({}) : {};
    return {
      ...save,
      mode: mine.mode, difficulty: this.difficulty, inv: mine.inv, selected: mine.selected, time: this.time,
      weather: this.weather.serialize(),
      seen: mine.seen, grid: mine.grid, ...(mine.cursor ? { cursor: mine.cursor } : {}),
      armor: mine.armor,
      ...(mine.spill ? { spill: mine.spill } : {}),
      player: mine.player,
      mods: this.world.serializeMods(),
      tiles: this.world.data.serialize(),
      growth: this.world.serializeGrowth(),
      ruins: this.world.ruinInfo,
      achievements: mine.achievements,
      ids: this.ids, modData: this.modData,
    };
  }
}

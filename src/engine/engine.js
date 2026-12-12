// The server engine: the rules of the game, with no page or window. It owns the world, creatures,
// weather, time of day and every player's state. Players' games change it only through act(), and
// it tells them what happened through its sink (see events.js). Single-player runs one engine in the
// page with one player, LOCAL.
import { World, LIT } from '../world.js';
import { WH } from '../consts.js';
import { SOLID, isWater, DEFAULT_HOTBAR } from '../blocks.js';
import { safeFromLava } from '../player.js';
import { EntityManager } from '../entities.js';
import { Weather } from '../weather.js';
import { PlayerState } from './player-state.js';
import { EV } from './events.js';
import * as blocks from './blocks-rules.js';
import * as uses from './use-rules.js';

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
    // Achievements (see track): set by the page until the engine keeps them itself.
    this.onTrack = null;
    this.seed = seed;
    this.save = save;
    this.newMode = mode || save?.mode || entry?.mode || 'survival';
    this.sink = sink;
    this.world = new World(seed, save?.mods, genSettings, save?.tiles); // save.tiles: furnace and chest contents
    this.world.loadGrowth(save?.growth); // saplings' growth stages
    if (pool) this.world.attachPool(pool);
    this.difficulty = DIFFICULTIES[save?.difficulty] ? save.difficulty : DIFFICULTIES[entry?.difficulty] ? entry.difficulty : 'normal';
    this.time = save?.time ?? 0.03;
    this.weather = new Weather(save?.weather, this.world.sea);
    this.players = new Map();
    // Creatures make sounds for everyone near them.
    this.audio = { play: (name, opts) => this.broadcast(EV.SOUND, { name, opts }) };
    this.entities = new EntityManager(this.world, null, this.audio);
    this.spawn = save?.spawn ?? this.findSpawn();
  }

  /** An action of a player's (see the actions in act's switch). Returns what the action returns. */
  act(playerId, a) {
    const ps = this.players.get(playerId);
    if (!ps || !a) return undefined;
    switch (a.t) {
      case 'select': ps.selected = (((a.slot | 0) % 9) + 9) % 9; ps.mineStart = null; this.send(ps.id, EV.INVENTORY); return true;
      case 'dig': return blocks.dig(this, ps, a.hit);
      case 'break': return blocks.playerBreak(this, ps, a.hit);
      case 'place': return blocks.useOn(this, ps, a.hit);
      case 'attack': return blocks.attack(this, ps, a.mobId);
      case 'use': return uses.use(this, ps, a.hit, Boolean(a.sneaking));
      case 'bucket': return uses.useBucket(this, ps, a.hit === undefined ? undefined : blocks.toHit(a.hit));
      case 'eatStart': return uses.eatStart(this, ps);
      case 'eat': return uses.eat(this, ps);
      case 'pick': return uses.pick(this, ps, a.hit);
      case 'throw': return uses.throwHeld(this, ps, Boolean(a.all));
      default: throw new Error(`Unknown action ${a.t}`);
    }
  }

  /** Count something a player did toward achievements. */
  track(ps, type, data) { if (ps && this.onTrack) this.onTrack(ps, type, data); }

  /** Send an event to one player. */
  send(playerId, type, data = {}) { this.sink(playerId, type, data); }
  /** Send an event to every player. */
  broadcast(type, data = {}) { for (const id of this.players.keys()) this.sink(id, type, data); }

  // ---------- Spawning ----------
  findSpawn() {
    const [x, z] = this.world.terrain.findSpawn();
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
  /** Add a player from their saved fields (a save object), or a new one when saved is null. */
  addPlayer(id, saved) {
    const ps = new PlayerState(id, this.world, saved);
    ps.mode = saved ? (id === LOCAL ? this.newMode : saved.mode || 'survival') : this.newMode;
    this.players.set(id, ps);
    if (id === LOCAL && !this.entities.player) this.entities.player = ps.body;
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
    return ps;
  }

  /** Drop items where a player stands. */
  dropAtFeet(ps, id, count, dur) {
    const p = ps.body.pos;
    this.entities.spawnItem(id, count, p[0], p[1] + 0.3, p[2], dur);
  }

  // ---------- Saving ----------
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
      achievements: mine.achievements,
    };
  }
}

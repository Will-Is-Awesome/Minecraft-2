// Playing on a server (multiplayer step 2): RemoteEngine is what main.js plays on instead of the
// Engine. It has the members main.js uses (world, entities, weather, time, difficulty, players,
// act, tick, observe) and mirrors the server's engine:
// - The world is generated here from the seed; the server sends each chunk's edits once the player
//   comes near it, and every block change after that. This world never runs fluids, growth or
//   random ticks: it only applies what the server says.
// - Creatures and items glide to where the server's snapshots (20 a second) put them.
// - The player's own body moves here and is reported (`move`, 30 times a second at most); the
//   server puts it back (`pos`) when it refuses a step. Everything else the player does is an
//   action sent to the server; act() answers at once with what the action will most likely do,
//   and the real result follows as block changes, the player's state (`self`) and events.
import { World, LIT } from '../world.js';
import { idx } from '../consts.js';
import { BLOCKS } from '../blocks.js';
import { loadStack, pickItem } from '../items.js';
import { Tracker } from '../achievements.js';
import { CHEST_SLOTS } from '../blockdata.js';
import { EntityManager } from '../entities.js';
import { Weather } from '../weather.js';
import { PlayerState } from '../engine/player-state.js';
import { LOCAL, DAY_LENGTH } from '../engine/engine.js';
import { EV } from '../engine/events.js';
import { toHit, inReach } from '../engine/blocks-rules.js';
import { heldBucket } from '../engine/use-rules.js';
import { clientHandshake } from '../net/secure.js';
import { readInvite } from '../net/invite.js';
import { openSocket } from '../net/socket.js';
import { receiveNet } from '../modding.js';
import { modList } from '../net/mods.js';

const MOVE_EVERY = 1 / 30; // seconds between reports of the player's movement
const JOIN_TIMEOUT = 15000;

// What a slot list from the server becomes here: each stack checked (loadStack), empty as null.
function mirrorInto(list, from) {
  for (let i = 0; i < list.length; i++) list[i] = loadStack(from?.[i]) ?? null;
}

export class RemoteEngine {
  /**
   * Join a server. invite: bh-invite text (or a read invite); url: where to connect (default: the
   * invite's first address); conn: an open connection instead (tests); identity: the player's key
   * pair; version, mods ([{ id, name, version, environment }]), name: for the hello; localToken: the
   * host's own game. welcomed(welcome): awaited once the server let the player in, before the world
   * is made (the game loads its mods there, with the welcome's id table). sink(playerId,
   * type, data): the engine's events, as the Engine sends them. Resolves once the server welcomed
   * the player and sent the chunk they stand in; throws Error(the server's reason) when refused (its code is 'version' or 'mods' when that is why).
   */
  static async connect({
    url = null, conn = null, invite = null, identity, version, mods = [], name = 'Player', localToken = null,
    fingerprint = null, welcomed = null, sink = () => {}, clock = () => performance.now() / 1000, timeout = JOIN_TIMEOUT,
  }) {
    const inv = typeof invite === 'string' ? readInvite(invite) : invite;
    const fp = fingerprint || inv?.fingerprint;
    if (!fp) throw new Error('That is not an invite.');
    // The invite's addresses are tried in turn (home wifi, Tailscale, the internet) until one answers.
    const urls = url ? [url] : (inv?.addresses || []).map((a) => `ws://${a}`);
    let raw = conn, reachErr = null, reached = url;
    for (const u of conn ? [] : urls) {
      try { raw = await openSocket(u, { timeout: urls.length > 1 ? 4000 : 8000 }); reached = u; break; } catch (err) { reachErr = err; }
    }
    if (!raw) throw new Error(urls.length > 1 ? 'Could not reach the server at any of its addresses. Is it running, and are you on a way in it offers?' : (reachErr?.message || 'Could not reach the server.'));
    const sc = await clientHandshake(raw, identity, fp);
    const queue = [];
    let engine = null, wake = null, gone = false;
    sc.onMessage((m) => { if (engine) engine.receive(m); else { queue.push(m); if (wake) wake(); } });
    sc.onClose(() => { gone = true; if (engine) engine.dropped(); else if (wake) wake(); });
    sc.send({ m: 'hello', version, mods: modList(mods), key: identity.publicKey, name, invite: inv?.secret, localToken });
    const welcome = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { sc.close(); reject(new Error('The server did not answer.')); }, timeout);
      const look = () => {
        const i = queue.findIndex((m) => m && (m.m === 'welcome' || m.m === 'refuse'));
        if (i >= 0) {
          clearTimeout(timer);
          const m = queue.splice(i, 1)[0];
          if (m.m === 'refuse') { reject(Object.assign(new Error(String(m.reason)), { code: typeof m.code === 'string' ? m.code : null })); sc.close(); } else resolve(m);
        } else if (gone) { clearTimeout(timer); reject(new Error('The server closed the connection.')); }
      };
      wake = look;
      look();
    });
    wake = null;
    if (welcomed) {
      try { await welcomed(welcome); } catch (err) { sc.close(); throw err; }
    }
    engine = new RemoteEngine(sc, welcome, { sink, clock, serverName: String(welcome.server || inv?.server || 'Server').slice(0, 100) });
    engine.url = reached;
    engine.fingerprint = fp;
    for (const m of queue.splice(0)) engine.receive(m);
    if (gone) engine.dropped();
    const [cx, cz] = engine.playerChunk();
    await engine.waitEdits(cx, cz, timeout);
    return engine;
  }

  constructor(conn, welcome, { sink = () => {}, clock = () => performance.now() / 1000, serverName = 'Server' } = {}) {
    this.remote = true;
    this.conn = conn;
    this.sink = sink;
    this.clock = clock;
    this.serverName = serverName;
    this.you = welcome.you;
    this.name = welcome.name;
    this.seed = welcome.seed;
    this.spawn = welcome.spawn;
    this.viewDistance = welcome.viewDistance;
    this.pvp = welcome.pvp === true; // whether players can hit each other here (a server setting)
    this.time = welcome.time;
    this.difficulty = welcome.difficulty;
    this.world = new World(welcome.seed, {}, welcome.gen, undefined, welcome.ruins);
    this.weather = new Weather(welcome.weather, this.world.sea);
    this.weather.timer = Infinity; // the server says when the weather changes
    const ps = new PlayerState(LOCAL, this.world, null);
    this.ps = ps;
    this.players = new Map([[LOCAL, ps]]);
    ps.body.pos = [...welcome.pos];
    ps.body.yaw = welcome.yaw ?? 0;
    ps.body.pitch = welcome.pitch ?? 0;
    this.entities = new EntityManager(this.world, () => [ps.body], { play() {} });
    this.entities.mirror = true;
    this.roster = new Map((welcome.players || []).map((p) => [p.id, p])); // who is playing
    this.posN = 0; // the number of the server's last placement of this player (see 'pos')
    this.others = new Map(); // other players near: id -> { pos, yaw, pitch, held, flags }
    this.edited = new Set(); // chunks whose edits have arrived
    this.editWaiters = [];
    this.sentActs = 0;       // act messages sent (the server counts them back as `ack`)
    this.lastScreenAct = 0;  // the act number of the last screen action
    this.move = null;        // the movement not yet reported
    this.lastMove = -Infinity;
    this.closed = false;
    this.closeReason = null;
    this.serverClosed = false; // the server said it was closing (not a dropped connection)
    this.closeHandler = null;
    this.onSaveSoon = null;
    this.onDataGone = null;
    this.chatWaiting = []; // chat lines that came before anyone listened
    this.chatHandler = null;
  }

  /** Called with (from, text) for each chat line; from null for the server's own messages. */
  get onChat() { return this.chatHandler; }
  set onChat(fn) {
    this.chatHandler = fn;
    if (fn) for (const [from, text] of this.chatWaiting.splice(0)) fn(from, text);
  }

  /** api.net's carrier on a server's game (modding.js connectNet): this mod's message to the server. */
  netLink() {
    return {
      toServer: (mod, name, data) => { if (!this.closed) this.conn.send({ m: 'mod', mod, name, data }); },
      toClient() {},
    };
  }

  /** Say something (or a /command) to the server. */
  chat(text) {
    if (this.closed) return;
    this.conn.send({ m: 'chat', text: String(text) });
  }

  /** Called once with the reason when the server closes or the connection drops. */
  get onClose() { return this.closeHandler; }
  set onClose(fn) {
    this.closeHandler = fn;
    if (fn && this.closed && this.closeReason) fn(this.closeReason);
  }

  playerChunk() {
    const p = this.ps.body.pos;
    return [Math.floor(p[0]) >> 4, Math.floor(p[2]) >> 4];
  }

  /** Have the chunk's edits arrived (may it be shown)? */
  hasEdits(cx, cz) { return this.edited.has(`${cx},${cz}`); }

  waitEdits(cx, cz, timeout) {
    if (this.hasEdits(cx, cz)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The server did not send the world.')), timeout);
      this.editWaiters.push({ key: `${cx},${cz}`, done: () => { clearTimeout(timer); resolve(); } });
    });
  }

  // ---------- What the player does ----------
  send(a) {
    if (this.closed) return;
    this.sentActs++;
    this.conn.send({ m: 'act', a });
  }

  /** An action of this player's. Returns what it will most likely do (see the file's comment). */
  act(playerId, a) {
    if (playerId !== LOCAL || !a || this.closed) return a?.t === 'use' ? { spent: false, screen: null } : undefined;
    const ps = this.ps;
    switch (a.t) {
      case 'move': return this.queueMove(a);
      case 'select':
        ps.selected = (((a.slot | 0) % 9) + 9) % 9;
        this.send({ t: 'select', slot: ps.selected });
        return true;
      case 'use': return this.use(a);
      case 'pick': return this.pick(a);
      case 'screen.open': return this.openScreen(a);
      case 'screen.close':
        ps.screen = null;
        this.send(a);
        this.lastScreenAct = this.sentActs;
        return true;
      case 'dig': case 'break': case 'place': case 'attack': case 'bucket': case 'eatStart': case 'eat':
      case 'throw': case 'respawn': case 'slot': case 'book': case 'creative.take':
        this.send(a);
        return true;
      default: return false; // game mode and difficulty are the server's (admin commands)
    }
  }

  queueMove(a) {
    const m = this.move ||= { t: 'move', dt: 0, moved: 0, landedFall: 0 };
    m.dt += +a.dt || 0;
    m.moved += +a.moved || 0;
    m.landedFall = Math.max(m.landedFall, +a.landedFall || 0);
    m.pos = [...a.pos];
    m.vel = [...(a.vel || [0, 0, 0])];
    m.yaw = a.yaw; m.pitch = a.pitch; m.fly = Boolean(a.fly);
    m.sneaking = Boolean(a.sneaking); // for the server's mods (a player's stats)
    m.at = this.posN; // the last placement by the server this game heard of
    if (this.clock() - this.lastMove >= MOVE_EVERY) this.flush();
    return {};
  }

  /** Report the movement not yet reported. */
  flush() {
    if (!this.move) return;
    this.send(this.move);
    this.move = null;
    this.lastMove = this.clock();
  }

  // Right-click press: as the engine's use() decides, without changing anything here.
  use(a) {
    const ps = this.ps;
    if (ps.body.dead) return { spent: false, screen: null };
    const b = a.hit ? toHit(a.hit) : null;
    if (b && (this.world.getBlock(...b.hit) !== b.id || !inReach(ps, ...b.hit))) return { spent: false, screen: null };
    const def = b && BLOCKS[b.id];
    if (def?.use && !a.sneaking) return { spent: true, screen: { kind: def.use, pos: [...b.hit] } };
    if ((def?.toggle && !a.sneaking) || heldBucket(ps)) { this.send(a); return { spent: true, screen: null, acted: true }; }
    return { spent: false, screen: null };
  }

  pick(a) {
    const b = toHit(a.hit);
    if (!b) return -1;
    const ps = this.ps;
    const id = pickItem(this.world.getBlock(...b.hit), ps.body.survival);
    const at = ps.inv.slots.findIndex((s, i) => i < 9 && s && s.id === id);
    this.send(a);
    if (at >= 0) { ps.selected = at; return at; }
    return ps.body.survival ? -1 : ps.selected;
  }

  openScreen(a) {
    const ps = this.ps;
    if (ps.body.dead) return false;
    if (a.kind === 'inventory') ps.screen = { kind: 'inventory', pos: null, data: null };
    else {
      if (!Array.isArray(a.pos) || a.pos.length !== 3) return false;
      const pos = a.pos.map((v) => v | 0);
      if (BLOCKS[this.world.getBlock(...pos)].use !== a.kind) return false;
      // What it holds arrives with the server's answer; the screen fills in then.
      const data = a.kind === 'chest' ? { type: 'chest', slots: new Array(CHEST_SLOTS).fill(null) }
        : a.kind === 'furnace' ? { type: 'furnace', input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0 } : null;
      ps.screen = { kind: a.kind, pos, data };
    }
    this.send(a);
    this.lastScreenAct = this.sentActs;
    return true;
  }

  // ---------- The simulation, as far as it runs here ----------
  tick(dt) {
    if (this.closed) return;
    this.time = (this.time + dt / DAY_LENGTH) % 1;
    this.weather.update(dt, this.ps.body.eye());
    this.weather.timer = Infinity;
    this.entities.update(dt, {});
    if (this.move && this.clock() - this.lastMove >= MOVE_EVERY) this.flush();
    // Block changes queue fluid and falling-block updates that only the server runs.
    this.world.waterQueue.clear(); this.world.lavaQueue.clear(); this.world.fallQueue.clear();
  }

  observe() {}
  serialize() { return null; }
  serializeParts() { return null; }
  saveParts() { return null; }

  // ---------- What the server says ----------
  receive(m) {
    if (!m || typeof m !== 'object') return;
    const ps = this.ps, body = ps.body;
    switch (m.m) {
      case 'edits': this.applyEdits(m.cx, m.cz, m.list || []); break;
      case 'block': this.applyBlock(m.x, m.y, m.z, m.id); break;
      case 'ents':
        this.entities.applySnapshot(m.mobs || [], m.items || []);
        this.others = new Map((m.players || []).map(([id, x, y, z, yaw, pitch, held, flags]) => [id, { pos: [x, y, z], yaw, pitch, held, flags }]));
        break;
      case 'self': this.applySelf(m); break;
      case 'pos':
        body.pos = [...m.pos];
        body.vel = [...(m.vel || [0, 0, 0])];
        body.fallDist = 0;
        this.move = null; // what was walked before the correction no longer counts
        if (Number.isInteger(m.n)) this.posN = m.n; // moves from here on name this placement
        break;
      case 'ev': this.event(m.type, m.data || {}); break;
      case 'world':
        this.time = m.time;
        this.difficulty = m.difficulty;
        if (m.weather?.type) this.weather.type = m.weather.type;
        if (Number.isInteger(m.viewDistance)) this.viewDistance = m.viewDistance;
        if (typeof m.pvp === 'boolean') this.pvp = m.pvp;
        break;
      case 'joined': this.roster.set(m.id, { id: m.id, name: m.name, admin: m.admin }); break;
      case 'left': this.roster.delete(m.id); this.others.delete(m.id); break;
      case 'player':
        this.roster.set(m.id, { id: m.id, name: m.name, admin: m.admin });
        if (m.id === this.you) this.name = m.name;
        break;
      case 'chat': {
        const line = [m.from == null ? null : String(m.from), String(m.text ?? '')];
        if (this.chatHandler) this.chatHandler(...line);
        else if (this.chatWaiting.push(line) > 100) this.chatWaiting.shift();
        break;
      }
      case 'mod': receiveNet('client', m.mod, m.name, m.data); break;
      case 'closing': this.closeReason = String(m.reason || 'The server closed.'); this.serverClosed = true; break;
      default: break;
    }
  }

  event(type, data) {
    const body = this.ps.body;
    if (type === EV.HURT && Array.isArray(data.knock)) {
      body.vel[0] += data.knock[0] * 6;
      body.vel[2] += data.knock[2] * 6;
      body.vel[1] = Math.max(body.vel[1], 4.5);
      body.hurtTime = 0.4;
    }
    if (type === EV.SCREEN && data.kind === null) this.ps.screen = null;
    this.sink(LOCAL, type, data);
  }

  applyEdits(cx, cz, list) {
    const key = `${cx},${cz}`;
    const edits = new Map(list);
    this.world.mods.set(key, edits);
    const c = this.world.getChunk(cx, cz);
    if (c) for (const [i, id] of edits) this.writeCell(c, i, id);
    this.edited.add(key);
    this.editWaiters = this.editWaiters.filter((w) => { if (w.key !== key) return true; w.done(); return false; });
  }

  // A chunk generated here before its edits came: the edit goes in (lit chunks relight).
  writeCell(c, i, id) {
    if (c.blocks.get(i) === id) return;
    if (c.state >= LIT) this.world.setBlock(c.cx * 16 + (i & 15), i >> 8, c.cz * 16 + ((i >> 4) & 15), id); // boundary: the server's edit
    else c.blocks.set(i, id);
  }

  applyBlock(x, y, z, id) {
    const c = this.world.getChunk(x >> 4, z >> 4);
    if (c && c.state >= LIT) { this.world.setBlock(x, y, z, id); return; } // boundary: the server's change
    const key = `${x >> 4},${z >> 4}`;
    let edits = this.world.mods.get(key);
    if (!edits) { edits = new Map(); this.world.mods.set(key, edits); }
    const i = idx(x & 15, y, z & 15);
    edits.set(i, id);
    if (c) c.blocks.set(i, id);
  }

  applySelf(m) {
    const ps = this.ps, body = ps.body;
    if (m.inv) mirrorInto(ps.inv.slots, m.inv);
    if (m.armor) mirrorInto(ps.inv.armor, m.armor);
    if (typeof m.selected === 'number') ps.selected = m.selected;
    if ('cursor' in m) ps.cursor = loadStack(m.cursor) ?? null;
    if (m.grid) mirrorInto(ps.grid.cells, m.grid);
    if (m.tableGrid) mirrorInto(ps.tableGrid.cells, m.tableGrid);
    for (const k of ['health', 'hunger', 'saturation', 'air']) if (typeof m[k] === 'number') body[k] = m[k];
    if (typeof m.mode === 'string') { ps.mode = m.mode; if (m.mode !== 'creative') body.fly = false; }
    if (typeof m.dead === 'boolean') body.dead = m.dead;
    if (Array.isArray(m.seen)) { ps.inv.seen.clear(); for (const id of m.seen) ps.inv.seen.add(id); }
    if (m.achievements) {
      const t = new Tracker(m.achievements);
      Object.assign(ps.tracker, { earned: t.earned, progress: t.progress, other: t.other });
    }
    // The screen: only once the server has seen this game's last screen action (`ack`), so an
    // answer to an older one does not close or replace the screen just opened.
    if ('screen' in m && (m.ack ?? Infinity) >= this.lastScreenAct) this.mirrorScreen(m.screen);
    this.sink(LOCAL, EV.INVENTORY, {});
  }

  mirrorScreen(s) {
    const ps = this.ps;
    if (!s) {
      if (ps.screen) { ps.screen = null; this.sink(LOCAL, EV.SCREEN, { kind: null }); }
      return;
    }
    const open = ps.screen;
    if (open && open.kind === s.kind && String(open.pos) === String(s.pos)) {
      // Into the object the screen already holds, so what the page drew from stays current.
      const d = open.data, from = s.data;
      if (d && from) {
        if (Array.isArray(d.slots)) mirrorInto(d.slots, from.slots);
        for (const k of ['input', 'fuel', 'output']) if (k in d) d[k] = loadStack(from[k]) ?? null;
        for (const k of ['burn', 'burnMax', 'cook']) if (k in d) d[k] = from[k] ?? 0;
      }
    } else ps.screen = { kind: s.kind, pos: s.pos, data: s.data };
  }

  // ---------- Leaving ----------
  /** The connection went (closing, a drop): once, with the reason. */
  dropped() {
    if (this.closed) return;
    this.closed = true;
    this.closeReason ||= 'The connection to the server was lost.';
    if (this.closeHandler) this.closeHandler(this.closeReason);
  }

  /** Leave the server. */
  close() {
    if (this.closed) return;
    this.flush();
    this.conn.send({ m: 'bye' });
    this.closed = true;
    this.conn.end();
  }
}

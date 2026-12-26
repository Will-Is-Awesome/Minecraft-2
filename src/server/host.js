// The host (multiplayer step 2): players' sessions over one engine. It runs the handshake and the
// hello for each connection, admits or refuses the player, applies their actions to the engine in
// the order they arrive, and sends each player what they need: the edits of the chunks near them,
// every block change there, the creatures, items and players near them 20 times a second, their
// own state when it changes, and their events. Node only (src/server/).
//
// server.json in the world folder holds the server's players ({ name, key, admin, first, last } by
// id), its invites ({ hash of the secret, name, expires, used }) and its key pair. A player's id is
// 16 characters of their key's fingerprint; the host's own game plays as 'host'.
import { createHash, randomBytes } from 'node:crypto';
import { serverHandshake, fingerprintOf, unb64 } from '../net/secure.js';
import { makeInvite } from '../net/invite.js';
import { PORT, MAX_CHAT } from '../net/protocol.js';
import { achievementById } from '../achievements.js';
import { runCommand } from './commands.js';
import { emitServer, receiveNet } from '../modding.js';
import { modsDiffer, refusal } from '../net/mods.js';
import { EV } from '../engine/events.js';
import { LIT } from '../world.js';
import { HOST } from '../save/format3.js';
import { writeFolder, readPlayer, writePlayer, readServerFile, writeServerFile } from './folder.js';
import { cleanSettings, RESTART_KEYS } from './settings.js';

const HEAR = 32;                 // sounds and particles with a place reach players this near
const EDITS_PER_TICK = 8;        // chunks' edits sent to a player per tick
const GEN_PER_TICK = 4;          // chunks the server makes ready per tick (all players)
const GEN_BUDGET_MS = 25;
const SIM_MAX = 6;               // the server keeps chunks this near a player loaded (at most)
const FORGET_MARGIN = 6;         // a chunk this far past the view distance is no longer followed
const HELLO_TIMEOUT = 10000;
const MAX_PENDING = 32;
const MAX_PENDING_FROM_ONE = 4; // unfinished connections from one address
const MAX_MESSAGES_PER_SECOND = 400;
const DAY_MS = 24 * 3600 * 1000;
const CHAT_LINES = 8;            // chat lines a player may send in CHAT_WINDOW_MS
const CHAT_WINDOW_MS = 4000;
const DENIED_TOAST_MS = 3000;    // a player refused at the spawn is told why this often at most

// How a death is told to everyone: "<name> <words>".
const DEATH_WORDS = {
  fall: 'fell too far', lava: 'burned in lava', mob: 'was struck down by a Hollow', cactus: 'was pricked by a cactus',
  drown: 'drowned', starve: 'starved', void: 'fell out of the world',
};

// What a player's game may ask of the engine. Game mode and difficulty are admin commands.
const NET_ACTIONS = new Set(['select', 'dig', 'break', 'place', 'attack', 'use', 'bucket', 'eatStart', 'eat',
  'pick', 'throw', 'move', 'respawn', 'screen.open', 'screen.close', 'slot', 'book', 'creative.take']);

const RULE_KEYS = ['pvp', 'keepInventory', 'mobSpawning', 'dayCycle', 'weatherCycle'];
const sha = (text) => createHash('sha256').update(text).digest('hex');
const secret = () => randomBytes(18).toString('base64url');
const r2 = (v) => Math.round(v * 100) / 100;
const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const chunkOf = (pos) => [Math.floor(pos[0]) >> 4, Math.floor(pos[2]) >> 4];

const whole3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isInteger);
/**
 * A block hit from a player's game, checked: whole cell numbers, a block id, a face ([0, 1, 0] and
 * the like). Returns it clean ({ hit, id, normal, point, box }) or null. Nothing a game sends is
 * used as a position before this: a string there would be one cell to the world and another to a
 * distance check.
 */
export function cleanHit(h) {
  if (!h || typeof h !== 'object') return null;
  const hit = Array.isArray(h.hit) ? h.hit : [h.x, h.y, h.z];
  const n = h.normal;
  if (!whole3(hit) || !Number.isInteger(h.id) || !whole3(n) || n.some((c) => c < -1 || c > 1) || Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) > 1) return null;
  const box = Array.isArray(h.box) && h.box.length === 2 && h.box.every(finite3) ? [[...h.box[0]], [...h.box[1]]] : null;
  return { hit: [...hit], id: h.id, normal: [...n], point: finite3(h.point) ? [...h.point] : null, box };
}

/** A player's name as the server keeps it: no control characters, at most 20 characters. */
export function cleanName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
}

/** The id a key plays as: 16 characters of its fingerprint. */
export const idOfKey = (key) => fingerprintOf(createHash('sha256').update(unb64(key)).digest()).slice(3, 19);

// What a player's game draws of their own state (sent as `self`, field by field when it changes).
function stateOf(ps) {
  const b = ps.body, o = ps.screen;
  return {
    inv: ps.inv.serialize(), armor: ps.inv.serializeArmor(), selected: ps.selected,
    cursor: ps.cursor ? { ...ps.cursor } : null, grid: ps.grid.serialize(), tableGrid: ps.tableGrid.serialize(),
    screen: o ? { kind: o.kind, pos: o.pos, data: o.data ? JSON.parse(JSON.stringify(o.data)) : null } : null,
    health: b.health, hunger: b.hunger, saturation: r2(b.saturation), air: r2(b.air),
    mode: ps.mode, dead: b.dead, fly: b.fly, seen: [...ps.inv.seen],
  };
}

export class Host {
  /**
   * engine: the world's Engine (its sink and the world's onSet are the host's from now on).
   * folder: the world folder (saves, server.json), or null to keep everything in memory.
   * info: { name, version, mods, failedMods } (mods: [{ id, name, version, environment }] the server runs; failedMods: [{ id, name, error }] it could not load). identity: the server's key pair (secure.js makeIdentity).
   * clock: milliseconds. log(line). viewDistance: chunks. addresses(): where friends can reach the
   * server (for invites). records: saved player records by id, for players not playing now.
   * settings: the server's settings (settings.js; default: those in server.json). info.name is the
   * world's own name. `name` and `viewDistance`, when given, are used for this run instead of the
   * settings' (Invite friends gives the name itself).
   */
  constructor({
    engine, folder = null, info, identity, clock = () => Date.now(), log = () => {}, viewDistance = null,
    addresses = () => [`localhost:${PORT}`], records = {}, server = null, settings = null, name = null,
  }) {
    this.engine = engine;
    this.folder = folder;
    this.info = { name: 'Blockhaven world', mods: [], ...info };
    this.worldName = this.info.name;
    this.given = { name: name || null, viewDistance };
    this.identity = identity;
    this.clock = clock;
    this.log = log;
    this.addresses = addresses;
    this.fingerprint = fingerprintOf(createHash('sha256').update(unb64(identity.publicKey)).digest());
    const saved = server || (folder ? readServerFile(folder) : null) || {};
    this.server = { players: { ...(saved.players || {}) }, invites: [...(saved.invites || [])] };
    this.settings = null;
    this.applySettings(settings || saved.settings);
    this.records = new Map(Object.entries(records || {}));
    this.sessions = new Map(); // id -> session of a player playing now
    this.pending = new Set();  // connections still in the handshake or hello
    this.localTokens = new Set();
    this.ticks = 0;
    this.stopping = false;
    this.savedAt = 0;          // when the world was last written (ms)
    this.onPlayers = null;     // called when who is on the server, or what is known of them, changed
    engine.sink = (id, type, data) => this.event(id, type, data);
    engine.mayBuild = (ps, x, y, z) => this.mayBuild(ps, x, y, z);
    engine.world.onSet = (x, y, z, id) => this.blockSet(x, y, z, id);
  }

  /** Everyone the server knows: id -> { name, key, admin, session } (session null when away). */
  get players() {
    const out = new Map();
    for (const [id, p] of Object.entries(this.server.players)) out.set(id, { ...p, session: this.sessions.get(id) || null });
    return out;
  }

  /** The players playing now: [{ id, name, admin }]. */
  online() {
    return [...this.sessions.values()].map((s) => ({ id: s.id, name: s.name, admin: this.isAdmin(s.id) }));
  }

  /** server.json as it should be written. */
  serverFile() {
    return { players: this.server.players, invites: this.server.invites, identity: this.identity, settings: this.settings };
  }

  // ---------- Settings ----------
  /**
   * Take new settings (cleaned here; anything is accepted). What can change while people play does:
   * nobody is kicked by a lower player limit, and games hear a new view distance within a second.
   * Returns { changed: [keys], restart: [those that wait for the server to start again] }.
   */
  applySettings(next) {
    const clean = cleanSettings(next);
    const first = !this.settings;
    const changed = first ? [] : Object.keys(clean).filter((k) => clean[k] !== this.settings[k]);
    this.settings = clean;
    // What the server was told at its start holds until that setting itself is changed.
    if (first) {
      this.info.name = this.given.name || clean.name || this.worldName;
      this.setView(this.given.viewDistance ?? clean.viewDistance);
    }
    if (changed.includes('name')) this.info.name = clean.name || this.worldName;
    if (changed.includes('viewDistance')) this.setView(clean.viewDistance);
    const e = this.engine;
    for (const k of RULE_KEYS) e.rules[k] = clean[k];
    if (clean.difficulty) e.difficulty = clean.difficulty;
    if (clean.defaultMode) e.newMode = clean.defaultMode;
    return { changed, restart: changed.filter((k) => RESTART_KEYS.includes(k)) };
  }

  /** How far players are sent the world (chunks). */
  setView(chunks) {
    const vd = Math.max(2, Math.min(16, chunks | 0));
    if (vd === this.viewDistance) return;
    this.viewDistance = vd;
    this.simDistance = Math.min(vd, SIM_MAX);
    if (this.sessions) for (const s of this.sessions.values()) s.doneAt = null;
  }

  // ---------- Joining ----------
  /**
   * A new connection ({ send, onMessage, close, onClose }) from address `from` (if known). Runs the
   * handshake and the hello.
   */
  connect(raw, from = null) {
    const session = { from, id: null, name: null, conn: null, key: null, sent: new Set(), doneAt: null, fields: {}, ach: null, posRef: null, posN: 0, entsShown: false, since: 0, count: 0, acts: 0, screenActed: false };
    const fromHere = from == null ? 0 : [...this.pending].filter((p) => p.from === from).length;
    if (this.stopping || this.pending.size >= MAX_PENDING || fromHere >= MAX_PENDING_FROM_ONE) { try { raw.close(); } catch { /* gone */ } return session; }
    this.pending.add(session);
    this.admit(raw, session)
      .catch((err) => { this.log(`A connection failed: ${err.message}`); try { raw.close(); } catch { /* gone */ } })
      .finally(() => this.pending.delete(session));
    return session;
  }

  async admit(raw, session) {
    const { conn, clientKey } = await serverHandshake(raw, this.identity);
    session.conn = conn;
    session.key = clientKey;
    const hello = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no hello')), HELLO_TIMEOUT);
      session.handle = (m) => { clearTimeout(timer); session.handle = null; resolve(m); };
      conn.onMessage((m) => { if (session.handle) session.handle(m); });
      conn.onClose(() => { clearTimeout(timer); reject(new Error('closed before hello')); });
    });
    const verdict = this.check(hello, clientKey);
    if (typeof verdict === 'string') {
      this.log(`Refused ${cleanName(hello?.name) || 'a player'}: ${verdict}`);
      // code: 'version' or 'mods' when that is what differs, so a launcher can put it right.
      const code = hello?.m === 'hello' && !this.stopping ? this.fits(hello)?.code : undefined;
      conn.send({ m: 'refuse', reason: verdict, ...(code ? { code } : {}) });
      await conn.end();
      return;
    }
    this.enter(session, verdict);
  }

  /** null when the game saying hello is the server's version with its mods, else { code: 'version' | 'mods', reason }. */
  fits(hello) {
    if (hello.version !== this.info.version) return { code: 'version', reason: `This server plays Blockhaven ${this.info.version}; you have ${String(hello.version).slice(0, 40)}.` };
    const differs = modsDiffer(this.info.mods, hello.mods, { allowClientMods: this.settings.allowClientMods, failed: this.info.failedMods || [] });
    return differs ? { code: 'mods', reason: refusal(differs) } : null;
  }

  /** Whether a hello gets in: a reason (refused) or { id, name, admin, invite }. */
  check(hello, key) {
    if (!hello || hello.m !== 'hello') return 'The game did not say hello.';
    if (this.stopping) return 'The server is closing.';
    const unfit = this.fits(hello);
    if (unfit) return unfit.reason;
    const name = cleanName(hello.name);
    let who = null;
    if (typeof hello.localToken === 'string' && this.localTokens.delete(hello.localToken)) {
      who = { id: HOST, name: name || this.server.players[HOST]?.name || 'Host', admin: true };
    } else {
      const known = Object.entries(this.server.players).find(([, p]) => p.key === key);
      if (known) who = { id: known[0], name: known[1].name, admin: Boolean(known[1].admin) };
      else if (typeof hello.invite === 'string') {
        const invite = this.server.invites.find((i) => i.hash === sha(hello.invite));
        if (!invite) return 'This invite is not for this server.';
        if (invite.used) return 'This invite was already used. Ask the host for a new one.';
        if (invite.expires && this.clock() > invite.expires) return 'This invite has expired. Ask the host for a new one.';
        who = { id: idOfKey(key), name: invite.name || name || 'Player', admin: false, invite };
        // A name is one player's on a server: another key that has it keeps it.
        const low = who.name.toLowerCase();
        if (Object.entries(this.server.players).some(([id, p]) => id !== who.id && p.name.toLowerCase() === low)) return 'That name is taken on this server.';
      } else return 'You need an invite to join this server. Ask the host for one.';
    }
    if (this.sessions.has(who.id)) return 'You are already playing on this server.';
    if (this.sessions.size >= this.settings.maxPlayers) return `The server is full (${this.settings.maxPlayers} players).`;
    return who;
  }

  enter(session, who) {
    const now = this.clock();
    if (who.invite) who.invite.used = now;
    const rec = this.server.players[who.id] ||= { name: who.name, key: session.key, admin: who.admin, first: now };
    if (who.id === HOST) { rec.key = session.key; rec.admin = true; rec.name = who.name; }
    rec.last = now;
    session.id = who.id;
    session.name = rec.name;
    const record = this.records.has(who.id) ? this.records.get(who.id) : (this.folder ? readPlayer(this.folder, who.id) : undefined);
    this.records.delete(who.id);
    const ps = this.engine.loadPlayer(who.id, record ?? null, { name: rec.name });
    session.posRef = ps.body.pos;
    this.sessions.set(who.id, session);
    const e = this.engine;
    session.conn.send({
      m: 'welcome', server: this.info.name, you: who.id, name: rec.name, seed: e.seed, gen: e.world.settings, ruins: e.world.ruinInfo, spawn: e.spawn,
      time: e.time, weather: e.weather.serialize(), difficulty: e.difficulty, players: this.online(),
      viewDistance: this.viewDistance, pvp: e.rules.pvp, pos: [...ps.body.pos], yaw: ps.body.yaw, pitch: ps.body.pitch,
      ids: e.ids, mods: this.info.mods,
    });
    this.sendSelf(session, ps, true);
    const joined = { m: 'joined', id: who.id, name: rec.name, admin: Boolean(rec.admin) };
    for (const s of this.sessions.values()) if (s !== session) s.conn.send(joined);
    session.handle = (m) => this.message(session, m);
    session.conn.onClose(() => this.leave(session, 'left'));
    this.say(`${rec.name} joined`);
    this.playersChanged();
    if (this.settings.welcome) this.tell(session, this.settings.welcome);
    emitServer('playerJoined', { player: ps });
  }

  /** A player stopped playing: their record is kept (and written), everyone else is told. */
  leave(session, why, close = true) {
    if (this.sessions.get(session.id) !== session) return;
    this.sessions.delete(session.id);
    // Mods hear it while the player is still in the world (their handle works one last time).
    const ps = this.engine.players.get(session.id);
    if (ps) emitServer('playerLeft', { player: ps });
    const record = this.engine.removePlayer(session.id);
    if (record) {
      this.records.set(session.id, record);
      if (this.folder) {
        try { writePlayer(this.folder, session.id, record); } catch (err) { this.log(`Could not save ${session.name}: ${err.message}`); }
      }
    }
    const rec = this.server.players[session.id];
    if (rec) rec.last = this.clock();
    if (!this.stopping) {
      const left = { m: 'left', id: session.id, name: session.name, why };
      for (const s of this.sessions.values()) s.conn.send(left);
      this.say(why === 'kicked' ? `${session.name} was removed${session.kickedBy ? ` by ${session.kickedBy}` : ''}` : `${session.name} left`);
    } else this.log(`${session.name} left`);
    if (close) session.conn.close();
    this.playersChanged();
  }

  // ---------- Messages ----------
  message(session, m) {
    const now = this.clock();
    if (now - session.since >= 1000) { session.since = now; session.count = 0; }
    if (++session.count > MAX_MESSAGES_PER_SECOND) { this.log(`${session.name} sent too much`); this.leave(session, 'kicked'); return; }
    if (!m || typeof m !== 'object') return;
    if (m.m === 'act') { session.acts++; this.act(session, m.a); }
    else if (m.m === 'chat') this.chat(session, m.text);
    else if (m.m === 'bye') session.conn.end();
    else if (m.m === 'mod') {
      const ps = this.engine.players.get(session.id);
      if (ps) receiveNet('server', m.mod, m.name, m.data, ps);
    }
  }

  /** api.net's carrier on a server (modding.js connectNet): a mod's message to one player or to all. */
  netLink() {
    return {
      toServer() {},
      toClient: (playerId, mod, name, data) => {
        const msg = { m: 'mod', mod, name, data };
        if (playerId === null) for (const s of this.sessions.values()) s.conn.send(msg);
        else this.sessions.get(playerId)?.conn.send(msg);
      },
    };
  }

  // ---------- Chat and commands ----------
  /** A line a player typed: a command when it starts with '/', else said to everyone. */
  chat(session, text) {
    if (typeof text !== 'string') return;
    const line = text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_CHAT);
    if (!line) return;
    if (line.startsWith('/')) {
      this.log(`${session.name}: ${line}`);
      const by = { id: session.id, name: session.name, admin: this.isAdmin(session.id) };
      for (const l of runCommand(this, by, line)) this.tell(session, l);
      return;
    }
    // Lines said to everyone are limited, so one player can't flood the others' screens.
    const now = this.clock();
    session.chatTimes = (session.chatTimes || []).filter((t) => now - t < CHAT_WINDOW_MS);
    if (session.chatTimes.length >= CHAT_LINES) { this.tell(session, 'Slow down: you are sending too many lines.'); return; }
    session.chatTimes.push(now);
    this.log(`<${session.name}> ${line}`);
    const msg = { m: 'chat', from: session.name, text: line };
    for (const s of this.sessions.values()) s.conn.send(msg);
  }

  /** A command typed at the server itself (the Server app's console): its answer lines. */
  command(text) {
    return runCommand(this, { id: null, name: 'The server', admin: true }, text.startsWith('/') ? text : `/${text}`);
  }

  isAdmin(id) { return id === HOST || Boolean(this.server.players[id]?.admin); }

  /** A server message to everyone (and the log). */
  say(text) {
    this.log(text);
    const msg = { m: 'chat', from: null, text };
    for (const s of this.sessions.values()) s.conn.send(msg);
  }

  /** A server message to one player. */
  tell(session, text) { session.conn.send({ m: 'chat', from: null, text }); }

  /** Tell whoever runs the server (the Server app) that its people or invites changed. */
  playersChanged() { if (this.onPlayers) { try { this.onPlayers(); } catch { /* the app went away */ } } }

  /** A player's name or admin mark changed: everyone playing hears it. */
  playerChanged(id) {
    this.playersChanged();
    const rec = this.server.players[id];
    if (!rec) return;
    const msg = { m: 'player', id, name: rec.name, admin: this.isAdmin(id) };
    for (const s of this.sessions.values()) s.conn.send(msg);
  }

  /** Time, weather and difficulty to everyone now (they go out every second anyway). */
  sendWorld() {
    const e = this.engine;
    const w = { m: 'world', time: e.time, weather: e.weather.serialize(), difficulty: e.difficulty, viewDistance: this.viewDistance, pvp: e.rules.pvp };
    for (const s of this.sessions.values()) s.conn.send(w);
  }

  /** Put a player at pos (their game is told on the next tick). */
  teleport(id, pos) {
    const ps = this.engine.players.get(id);
    if (!ps) return;
    ps.body.pos = [...pos];
    ps.body.vel = [0, 0, 0];
    ps.body.fallDist = 0;
    ps.lastPos = [...pos];
  }

  /** Remove a player until they join again (`by`: who did it, for the messages). */
  kick(session, by) {
    session.kickedBy = by;
    session.conn.send({ m: 'closing', reason: `${by} removed you from the server.` });
    this.leave(session, 'kicked', false);
    session.conn.end();
  }

  act(session, a) {
    if (!a || typeof a !== 'object' || !NET_ACTIONS.has(a.t)) return;
    const ps = this.engine.players.get(session.id);
    if (!ps) return;
    if (a.hit !== undefined && a.hit !== null) {
      const hit = cleanHit(a.hit);
      if (!hit) return;
      a = { ...a, hit };
    }
    if (a.t.startsWith('screen.')) session.screenActed = true;
    if (a.t === 'move') {
      if (!finite3(a.pos) || (a.vel !== undefined && !finite3(a.vel))) return;
      // The step is measured from where the server has the player, and only Creative flies.
      a = { ...a };
      delete a.from;
      if (ps.mode !== 'creative') a.fly = false;
      for (const k of ['yaw', 'pitch', 'dt', 'moved', 'landedFall']) if (a[k] !== undefined && !Number.isFinite(a[k])) delete a[k];
    }
    if (a.t === 'move') {
      // The server put the player somewhere new (a mod's teleport, a respawn) and their game has
      // not heard yet: say so now, and drop movement made before it heard (it names an older
      // placement), or the late step would carry the player back.
      if (ps.body.pos !== session.posRef) this.sendPos(session, ps);
      if ((a.at | 0) !== session.posN) return;
      delete a.at;
    }
    const before = a.t === 'move' ? [...ps.body.pos] : null;
    const stuck = before ? ps.body.collides() : false;
    let r;
    try { r = this.engine.act(session.id, a); } catch (err) { this.log(`${session.name}: ${a.t} failed: ${err.message}`); return; } finally { this.sendDenied(session); }
    // A step into a solid block (one another player just put there, before this game heard of it)
    // is refused, unless the player was already inside one (sand fell on them).
    if (a.t === 'move' && !(r && r.pos) && !stuck && ps.body.collides()) {
      for (let i = 0; i < 3; i++) ps.body.pos[i] = before[i];
      ps.body.vel = [0, 0, 0];
      ps.lastPos = [...before];
      r = { pos: before };
    }
    if (a.t === 'move' && r && r.pos) this.sendPos(session, ps, [0, 0, 0]);
  }

  /**
   * Spawn protection: within the setting's distance of the world's spawn (across, at any height)
   * only the host and admins build. A refusal is noted, so the player's game is shown the block as
   * it is (it may have drawn the change already) and told why.
   */
  mayBuild(ps, x, y, z) {
    const r = this.settings.spawnProtection;
    if (!r || this.isAdmin(ps.id)) return true;
    const [sx, sz] = this.engine.spawn;
    if (Math.abs(x + 0.5 - sx) > r || Math.abs(z + 0.5 - sz) > r) return true;
    const s = this.sessions.get(ps.id);
    if (s) (s.denied ||= []).push([x, y, z]);
    return false;
  }

  /** After an action: the cells a player was refused go back to their game, with the reason at most every 3 seconds. */
  sendDenied(session) {
    const cells = session.denied;
    if (!cells) return;
    session.denied = null;
    for (const [x, y, z] of cells) session.conn.send({ m: 'block', x, y, z, id: this.engine.world.getBlock(x, y, z) });
    const now = this.clock();
    if (session.deniedAt != null && now - session.deniedAt < DENIED_TOAST_MS) return;
    session.deniedAt = now;
    session.conn.send({ m: 'ev', type: EV.TOAST, data: { text: 'Only admins can build near the spawn' } });
  }

  /** Tell a player's game where the server has put them. Each placement is numbered: the game's moves name the last one it heard of. */
  sendPos(session, ps, vel = ps.body.vel) {
    session.posRef = ps.body.pos;
    session.posN++;
    session.conn.send({ m: 'pos', pos: [...ps.body.pos], vel: [...vel], n: session.posN });
  }

  // ---------- What players are sent ----------
  /** An engine event for one player. Sounds and particles with a place reach only players near it. */
  event(id, type, data) {
    const s = this.sessions.get(id);
    if (!s) return;
    if (type === EV.INVENTORY) return; // their state goes out as `self`
    if (type === EV.DEATH) this.say(`${s.name} ${data?.cause === 'player' && data.by ? `was struck down by ${data.by}` : DEATH_WORDS[data?.cause] || 'died'}`);
    if (type === EV.ACHIEVEMENT) this.say(`${s.name} earned ${achievementById(data?.id)?.name || data?.id}`);
    const at = type === EV.PARTICLES ? [data.x + 0.5, data.y + 0.5, data.z + 0.5] : type === EV.SOUND ? data.opts?.pos : null;
    if (at) {
      const p = this.engine.players.get(id)?.body.pos;
      if (p && Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]) > HEAR) return;
    }
    s.conn.send({ m: 'ev', type, data });
  }

  /** A block changed: players who have its chunk's edits hear of it. */
  blockSet(x, y, z, id) {
    const key = `${x >> 4},${z >> 4}`;
    for (const s of this.sessions.values()) if (s.sent.has(key)) s.conn.send({ m: 'block', x, y, z, id });
  }

  sendEdits(s, ps) {
    const [pcx, pcz] = chunkOf(ps.body.pos);
    const here = `${pcx},${pcz}`;
    if (s.doneAt === here) return;
    const vd = this.viewDistance, want = [];
    for (let dz = -vd; dz <= vd; dz++) for (let dx = -vd; dx <= vd; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > vd * vd) continue;
      const key = `${pcx + dx},${pcz + dz}`;
      if (!s.sent.has(key)) want.push([d2, pcx + dx, pcz + dz, key]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz, key] of want.slice(0, EDITS_PER_TICK)) {
      s.sent.add(key);
      const m = this.engine.world.mods.get(key);
      s.conn.send({ m: 'edits', cx, cz, list: m ? [...m] : [] });
    }
    if (want.length <= EDITS_PER_TICK) s.doneAt = here;
  }

  sendEnts(s, ps) {
    const R2 = (this.viewDistance * 16) ** 2;
    const [px, , pz] = ps.body.pos;
    const near = (p) => (p[0] - px) ** 2 + (p[2] - pz) ** 2 <= R2;
    const mobs = [], items = [], players = [];
    for (const m of this.engine.entities.mobs) {
      if (near(m.pos)) mobs.push([m.id, m.type, r2(m.pos[0]), r2(m.pos[1]), r2(m.pos[2]), r2(m.yaw), m.hurtTime > 0 ? 1 : 0]);
    }
    for (const it of this.engine.entities.items) {
      const p = it.body.pos;
      if (near(p)) items.push([it.uid, it.id, r2(p[0]), r2(p[1]), r2(p[2])]);
    }
    for (const o of this.sessions.values()) {
      if (o === s) continue;
      const ops = this.engine.players.get(o.id);
      if (!ops || !near(ops.body.pos)) continue;
      const b = ops.body, held = ops.inv.slots[ops.selected];
      players.push([o.id, r2(b.pos[0]), r2(b.pos[1]), r2(b.pos[2]), r2(b.yaw), r2(b.pitch), held ? held.id : 0, (b.dead ? 1 : 0) | (b.fly ? 2 : 0)]);
    }
    const any = mobs.length || items.length || players.length;
    if (!any && !s.entsShown) return;
    s.entsShown = Boolean(any);
    s.conn.send({ m: 'ents', t: r2(this.ticks * 0.05), mobs, items, players });
  }

  /**
   * The player's own state, only the fields that changed (all of them with `all`), with `ack`: the
   * act messages handled so far. After a screen action the screen goes out even if unchanged, so
   * the game learns the answer to it.
   */
  sendSelf(s, ps, all = false) {
    if (all || this.ticks % 20 === 0) s.ach = ps.tracker.serialize();
    const state = { ...stateOf(ps), achievements: s.ach };
    const out = {};
    let any = false;
    for (const [k, v] of Object.entries(state)) {
      const json = JSON.stringify(v);
      if (!all && s.fields[k] === json && !(k === 'screen' && s.screenActed)) continue;
      s.fields[k] = json;
      out[k] = v;
      any = true;
    }
    s.screenActed = false;
    if (any) s.conn.send({ m: 'self', ...out, ack: s.acts });
  }

  // ---------- The simulation ----------
  /** One step: the engine, then what changed goes to each player. */
  tick(dt) {
    this.engine.tick(dt);
    this.ticks++;
    this.loadChunks();
    for (const s of this.sessions.values()) {
      const ps = this.engine.players.get(s.id);
      if (!ps) continue;
      // The server put the player somewhere new (respawn, teleport).
      if (ps.body.pos !== s.posRef) this.sendPos(s, ps);
      this.sendEdits(s, ps);
      this.sendEnts(s, ps);
      if (this.ticks % 2 === 0) this.sendSelf(s, ps);
    }
    if (this.ticks % 20 === 0) {
      this.sendWorld();
      this.unloadChunks();
    }
  }

  /** Make the chunks near players ready (generated, populated, lit), nearest first. */
  loadChunks() {
    const world = this.engine.world, sd = this.simDistance, want = [];
    for (const s of this.sessions.values()) {
      const ps = this.engine.players.get(s.id);
      if (!ps) continue;
      const [pcx, pcz] = chunkOf(ps.body.pos);
      for (let dz = -sd; dz <= sd; dz++) for (let dx = -sd; dx <= sd; dx++) {
        const c = world.getChunk(pcx + dx, pcz + dz);
        if (!c || c.state < LIT) want.push([dx * dx + dz * dz, pcx + dx, pcz + dz]);
      }
    }
    if (!want.length) return;
    want.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    for (const [, cx, cz] of want.slice(0, GEN_PER_TICK)) {
      world.ensure(cx, cz, LIT);
      if (performance.now() - t0 > GEN_BUDGET_MS) break;
    }
  }

  /** Let go of chunks no player is near, and stop following far chunks for each player. */
  unloadChunks() {
    const world = this.engine.world;
    const centers = [...this.sessions.values()].map((s) => this.engine.players.get(s.id)).filter(Boolean).map((ps) => chunkOf(ps.body.pos));
    const keep = this.simDistance + 3;
    for (const [k, c] of world.chunks) {
      if (!centers.some(([cx, cz]) => Math.max(Math.abs(c.cx - cx), Math.abs(c.cz - cz)) <= keep)) world.chunks.delete(k);
    }
    world.compactEdited(performance.now());
    const forget = this.viewDistance + FORGET_MARGIN;
    for (const s of this.sessions.values()) {
      const ps = this.engine.players.get(s.id);
      if (!ps) continue;
      const [pcx, pcz] = chunkOf(ps.body.pos);
      for (const key of s.sent) {
        const [cx, cz] = key.split(',').map(Number);
        if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > forget) s.sent.delete(key);
      }
    }
  }

  // ---------- Invites ----------
  /** A one-time invite, for a name if given, good for `days` (default: the invite days setting). Returns the bh-invite text. */
  makeInvite({ name = null, days = null } = {}) {
    const text = secret();
    days = Number.isFinite(days) && days > 0 ? Math.min(days, 365) : this.settings.inviteDays;
    const expires = this.clock() + days * DAY_MS;
    this.server.invites.push({ hash: sha(text), name: name ? cleanName(name) || null : null, expires, used: null });
    return makeInvite({ server: this.info.name, addresses: this.addresses(), fingerprint: this.fingerprint, secret: text, expires });
  }

  /** A one-time token for the host's own game (it joins as 'host', an admin, with no invite). */
  localToken() {
    const t = secret();
    this.localTokens.add(t);
    return t;
  }

  // ---------- Saving and stopping ----------
  /** Write the world (what changed), the players playing now and server.json. */
  save() {
    if (!this.folder) return;
    this.engine.saveParts((parts) => writeFolder(this.folder, parts));
    this.saveServerFile();
    this.savedAt = this.clock();
  }

  /** Write server.json alone (settings, players and invites changed, not the world). */
  saveServerFile() { if (this.folder) writeServerFile(this.folder, this.serverFile()); }

  /** Tell everyone the server is closing, save, and close every connection. */
  async stop(reason = 'The server closed.') {
    if (this.stopping) return;
    this.stopping = true;
    const sessions = [...this.sessions.values()];
    for (const s of sessions) s.conn.send({ m: 'closing', reason });
    for (const s of sessions) this.leave(s, 'closed', false);
    try { this.save(); } catch (err) { this.log(`Saving failed: ${err.message}`); }
    await Promise.all(sessions.map((s) => s.conn.end()));
    for (const p of this.pending) if (p.conn) p.conn.close();
  }
}

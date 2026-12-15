// The server process (multiplayer step 2): one world folder, its Engine and a Host, behind a
// WebSocket server. The game starts it for Invite friends; the Server app will start the same file.
//
//   node src/server/main.mjs --world <folder> [--port 47474] [--name <text>] [--view 8] [--seed N] [--flat | --type <world type>]
//                            [--no-upnp] [--no-announce] [--mods <launcher mods manifest>]
//
// --mods: the mods the launcher resolved (as it gives the game, docs/launch-contract.md in the
// launcher). Their server side runs here; client-only mods are listed for players, not run.
//
// It ticks at 20 a second, saves every 30 seconds and when it stops. SIGINT, SIGTERM, a `stop`
// message from the game, or the game going away send `closing` to every player, save, and exit 0.
// An uncaught error is logged, a save is tried, and it exits 1. Lines go to stdout; under the game
// (an Electron utility process) they also go to the game as { type: 'log' | 'ready' | 'invite' | ... }.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { aboutHandler, modArchives } from './about.js';
import { Engine } from '../engine/engine.js';
import { join } from '../save/format3.js';
import { makeIdentity } from '../net/secure.js';
import { PORT, MAX_MESSAGE } from '../net/protocol.js';
import { socketConn } from '../net/socket.js';
import { Host } from './host.js';
import { setIdTable, connectServer, connectNet, loadMods, emitServer, setModLog, modOfError } from '../modding.js';
import { modList } from '../net/mods.js';
import { readFolder, readServerFile } from './folder.js';
import { cleanSettings } from './settings.js';
import * as ways from './ways.js';

const TICK = 0.05;
const MAX_CATCH_UP = 4;
const here = path.dirname(fileURLToPath(import.meta.url));
const { readModsManifest } = createRequire(import.meta.url)('../../desktop/launch-args.js');

/**
 * Load the mods a launcher manifest lists (their server side), with the world's id table `ids`.
 * Returns { running, failed }: the mods the server runs, as players must match them
 * ([{ id, name, version, environment }]), and those that did not load ([{ id, name, error }]).
 */
async function loadServerMods(manifest, ids, onLog) {
  setIdTable(ids);
  const none = { running: [], failed: [] };
  if (!manifest) return none;
  const { mods, errors } = readModsManifest(manifest);
  for (const e of errors) onLog(e);
  if (!mods.length) return none;
  const entries = mods.map((m) => ({ ...m, base: pathToFileURL(m.dir + path.sep).href }));
  const loaded = await loadMods(entries, { sides: ['server'], read: async (url) => fs.readFileSync(fileURLToPath(url), 'utf8') });
  for (const r of loaded) if (!r.ok) onLog(`Mod ${r.name} did not load: ${r.error}`);
  return {
    running: modList(loaded.filter((r) => r.ok)),
    failed: loaded.filter((r) => !r.ok).map((r) => ({ id: r.id, name: r.name, error: r.error })),
  };
}

/** The game's version, from its package.json. */
export function gameVersion() {
  return JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8')).version;
}


/**
 * Start a server on a world folder (made when it has no world: from `seed` and `gen`).
 * addresses: where friends can reach it, as a list or (port) => list (default: the ways in, see
 * ways.js). upnp: ask the router to open the port. announce: say so on the home wifi. onWays(status).
 * port, name, view and saveEvery default to the settings in the folder's server.json (settings.js);
 * so do upnp and announce when `program` is set (the server run as a program), else they are off.
 * What is given here is used for this run and not written over the settings.
 * Returns { port, host, stop(reason) }.
 */
export async function start({
  world, port = null, name = null, view = null, version = gameVersion(), onLog = (line) => console.log(line),
  seed = null, gen = null, addresses = null, saveEvery = null, upnp = null, announce = null, onWays = null, mods = null,
  program = false,
} = {}) {
  if (!world) throw new Error('A world folder is needed (--world <folder>)');
  const parts = readFolder(world);
  const saved = readServerFile(world) || {};
  const settings = cleanSettings(saved.settings);
  port ??= settings.port;
  upnp ??= program ? settings.upnp : false;
  announce ??= program ? settings.announce : false;
  const identity = saved.identity || await makeIdentity();
  // Mods' ids come from the world (new ones are written into it), so every game on it agrees; they
  // load before the world is made, as their ores and blocks are part of it.
  const ids = { blocks: { ...parts?.world.ids?.blocks }, items: { ...parts?.world.ids?.items } };
  const { running, failed } = await loadServerMods(mods, ids, onLog);
  let engine;
  if (parts) {
    engine = new Engine({ seed: parts.world.seed, genSettings: parts.world.gen || gen, save: join(parts, null) });
  } else {
    engine = new Engine({ seed: seed ?? Math.floor(Math.random() * 2 ** 31), genSettings: gen, save: null });
  }
  engine.ids = ids;
  let actualPort = port;
  // The ways in: this computer's wifi and Tailscale addresses, and the router's port mapping.
  const found = ways.addresses();
  const list = found.some((a) => a.kind === 'tailscale') ? ways.addresses({ tailscaleName: await ways.tailscaleName() }) : found;
  const status = { list, internet: { state: upnp ? 'checking' : 'off', external: null } };
  const own = () => {
    const out = ways.inviteAddresses(status.list, actualPort, status.internet.external);
    return out.length ? out : [`localhost:${actualPort}`];
  };
  const host = new Host({
    engine, folder: world, identity, log: onLog, viewDistance: view, name, records: parts?.players || {}, settings,
    info: { name: parts?.world.name || path.basename(path.resolve(world)), version, mods: running, failedMods: failed },
    addresses: () => (typeof addresses === 'function' ? addresses(actualPort) : addresses || own()),
  });
  host.ways = status;
  // Mods' server side works on this engine; their messages go over the players' connections.
  connectServer(engine.modServer());
  connectNet(host.netLink());
  host.save(); // the folder is a whole world, and the server's key is kept, from the start

  // One port: games connect over WebSocket; a friend's launcher first asks, over plain HTTP, what
  // the server runs and for the mod files no catalog has (about.js).
  const web = http.createServer(aboutHandler({ host, version, archives: modArchives(mods) }));
  const wss = new WebSocketServer({ server: web, maxPayload: MAX_MESSAGE + 64 });
  wss.on('error', () => {}); // the port's errors are the HTTP server's, handled below
  await new Promise((resolve, reject) => { web.once('listening', resolve); web.once('error', reject); web.listen(port); });
  actualPort = web.address().port;
  wss.on('connection', (ws, req) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    host.connect(socketConn(ws), req?.socket?.remoteAddress || null);
  });
  // A player whose connection died without closing is let go after 30 seconds.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 15000);

  let last = performance.now(), behind = 0;
  const ticker = setInterval(() => {
    const now = performance.now();
    behind += (now - last) / 1000;
    last = now;
    let n = 0;
    while (behind >= TICK && n < MAX_CATCH_UP) { host.tick(TICK); emitServer('tick', { dt: TICK }); behind -= TICK; n++; }
    if (behind >= TICK) behind = 0; // too far behind: the world slows down rather than racing
  }, TICK * 1000);
  // Saved every `saveEvery` seconds (the setting, which can change while the server runs).
  let savedAt = Date.now();
  const saver = setInterval(() => {
    if (Date.now() - savedAt < (saveEvery ?? host.settings.saveEvery) * 1000) return;
    savedAt = Date.now();
    try { host.save(); } catch (err) { onLog(`Saving failed: ${err.message}`); }
  }, 1000);
  emitServer('ready', {});
  onLog(`${host.info.name}: listening on port ${actualPort}`);
  for (const a of list) onLog(`${a.kind === 'wifi' ? 'Home wifi' : 'Tailscale'}: ${a.label}:${actualPort}`);

  // Friends outside the home: ask the router (in the background; invites made after include it).
  let mapping = null;
  const mapped = upnp ? ways.openPort(actualPort).then((m) => {
    mapping = m;
    status.internet = { state: m.ok ? 'open' : 'closed', external: m.external };
    onLog(m.ok ? `Internet: ${m.external ? `${m.external}:${actualPort}` : 'the router opened the port (public address unknown)'}` : `Internet: the router did not open the port. ${ways.OUTSIDE_NOTE}`);
    if (onWays) onWays(status);
  }) : Promise.resolve();
  const announcer = announce ? ways.announce({ name: host.info.name, port: actualPort, fingerprint: host.fingerprint, version }) : null;

  let stopped = null;
  return {
    port: actualPort,
    host,
    stop(reason = 'The server closed.') {
      if (!stopped) {
        stopped = (async () => {
          clearInterval(ticker); clearInterval(saver); clearInterval(heartbeat);
          if (announcer) announcer.stop();
          await host.stop(reason);
          await mapped;
          if (mapping) await mapping.close();
          // Connections close by themselves once `closing` is out; a second at most.
          const until = Date.now() + 1000;
          while (wss.clients.size && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
          for (const ws of wss.clients) ws.terminate();
          await new Promise((resolve) => wss.close(() => resolve()));
          web.closeAllConnections?.();
          await new Promise((resolve) => web.close(() => resolve()));
          onLog('Stopped');
        })();
      }
      return stopped;
    },
  };
}

const MAX_COMMAND = 300;

/** What the Server app shows of a running server (nothing secret: no keys, no invite secrets). */
function statusOf(server) {
  const host = server.host, e = host.engine;
  const now = host.clock();
  const open = (i) => !i.used && !(i.expires && now > i.expires);
  return {
    name: host.info.name, version: host.info.version, port: server.port, fingerprint: host.fingerprint, ways: host.ways || null,
    settings: host.settings, mods: host.info.mods || [], failedMods: host.info.failedMods || [],
    world: { difficulty: e.difficulty, time: e.time, weather: e.weather.type, seed: e.seed, type: e.world.settings?.type || 'standard' },
    online: host.online().map((p) => ({ ...p, mode: e.players.get(p.id)?.mode || 'survival' })),
    players: Object.entries(host.server.players).map(([id, p]) => ({
      id, name: p.name, admin: host.isAdmin(id), first: p.first ?? null, last: p.last ?? null, online: host.sessions.has(id),
    })),
    invites: [...host.server.invites].sort((a, b) => Number(open(b)) - Number(open(a)))
      .map((i) => ({ name: i.name ?? null, expires: i.expires ?? null, used: i.used ?? null })),
    saved: host.savedAt,
  };
}

/**
 * One message from whoever runs the server (the Server app, or the game for Invite friends), with
 * `tell` for the answer. Every answer carries the `id` of what was asked, when it had one.
 *   { type: 'status' }             -> { type: 'status', ...statusOf }
 *   { type: 'command', text }      -> { type: 'command', lines }   (run as the server, an admin)
 *   { type: 'settings', settings } -> { type: 'settings', settings, changed, restart }  (those named
 *                                     change, cleaned; applied and written to server.json)
 *   { type: 'save' }               -> { type: 'saved', at }
 *   { type: 'invite', name, days } -> { type: 'invite', text }
 *   { type: 'localToken' }         -> { type: 'localToken', token }
 * Anything else is ignored; a known type with wrong fields, or one that fails, answers
 * { type: 'error', error }. It never throws.
 */
export function control(server, msg, tell) {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
  const id = typeof msg.id === 'string' || typeof msg.id === 'number' ? { id: msg.id } : {};
  const answer = (m) => { try { tell({ type: m.type, ...id, ...m }); } catch { /* whoever asked went away */ } };
  const host = server.host;
  try {
    switch (msg.type) {
      case 'status': answer({ type: 'status', ...statusOf(server) }); break;
      case 'command': {
        if (typeof msg.text !== 'string' || !msg.text.trim() || msg.text.length > MAX_COMMAND) { answer({ type: 'error', error: 'A command is a line of text.' }); break; }
        host.log(`> ${msg.text.trim()}`);
        answer({ type: 'command', lines: host.command(msg.text.trim()) });
        break;
      }
      case 'settings': {
        if (!msg.settings || typeof msg.settings !== 'object' || Array.isArray(msg.settings)) { answer({ type: 'error', error: 'Settings are an object.' }); break; }
        const r = host.applySettings({ ...host.settings, ...msg.settings });
        host.saveServerFile();
        answer({ type: 'settings', settings: host.settings, ...r });
        break;
      }
      case 'save':
        try { host.save(); } catch (err) { answer({ type: 'error', error: `Saving failed: ${err.message}` }); break; }
        answer({ type: 'saved', at: host.savedAt });
        break;
      case 'invite':
        answer({ type: 'invite', text: host.makeInvite({ name: typeof msg.name === 'string' ? msg.name : null, days: typeof msg.days === 'number' ? msg.days : null }) });
        host.playersChanged();
        break;
      case 'localToken': answer({ type: 'localToken', token: host.localToken() }); break;
      default: break;
    }
  } catch (err) {
    answer({ type: 'error', error: String(err?.message || err) });
  }
}

/** Tell whoever runs the server ({ type: 'players' }) each time its people or invites change; they then ask for the status. */
export function watch(server, tell) {
  server.host.onPlayers = () => tell({ type: 'players' });
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--world') o.world = argv[++i];
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--name') o.name = argv[++i];
    else if (a === '--view') o.view = Number(argv[++i]);
    else if (a === '--seed') o.seed = Number(argv[++i]);
    else if (a === '--flat') o.gen = { type: 'flat' };
    else if (a === '--type') o.gen = { type: argv[++i] }; // a world type of the game's (gensettings.js), for a new world
    else if (a === '--game-version') o.version = argv[++i];
    else if (a === '--no-upnp') o.upnp = false;
    else if (a === '--no-announce') o.announce = false;
    else if (a === '--mods') o.mods = argv[++i];
  }
  return o;
}

async function main() {
  // Whoever started the server and steers it: an Electron utility process's parent (the game, the
  // Server app), or a Node parent that forked it.
  const parent = process.parentPort || null;
  const nodeParent = !parent && typeof process.send === 'function';
  const tell = (msg) => {
    if (parent) parent.postMessage(msg);
    else if (nodeParent && process.connected) process.send(msg, (err) => { if (err) { /* the parent went away */ } });
  };
  const onLog = (text) => { console.log(text); tell({ type: 'log', text }); };
  let server = null, closing = false;
  const shutdown = async (code, reason) => {
    if (closing) return;
    closing = true;
    try { if (server) await server.stop(reason); } catch (err) { console.error(err); code = 1; }
    process.exit(code);
  };
  setModLog((text, err) => { console.error(err); onLog(text); });
  // A mod's script failing outside a handler (a timer, a promise) is reported; the server carries on.
  const modFailed = (err) => {
    const id = modOfError(err);
    if (!id) return false;
    console.error(err);
    onLog(`Mod ${id} failed: ${err.message}`);
    return true;
  };
  process.on('unhandledRejection', (err) => { throw err; }); // to uncaughtException, below
  process.on('uncaughtException', (err) => {
    if (modFailed(err)) return;
    console.error(err);
    tell({ type: 'log', text: `The server stopped because of an error: ${err.message}` });
    try { if (server) server.host.save(); } catch { /* nothing more to do */ }
    process.exit(1);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  if (process.send) process.on('disconnect', () => shutdown(0, 'The host left.'));
  const heard = (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'stop') shutdown(0, typeof msg.reason === 'string' ? msg.reason : undefined);
    else if (server) control(server, msg, tell);
  };
  if (parent) parent.on('message', (e) => heard(e.data));
  else if (nodeParent) process.on('message', heard);
  const args = parseArgs(process.argv.slice(2));
  // As a program the server opens the router's port and announces itself on the wifi, unless its
  // settings or the command line say not to.
  try {
    server = await start({ program: true, ...args, onLog, onWays: (w) => tell({ type: 'ways', ways: w }) });
  } catch (err) {
    // Whoever started it is told why in plain words ({ type: 'failed', error }), then it ends.
    const error = err?.code === 'EADDRINUSE' ? `Port ${err.port ?? args.port} is already in use on this computer.` : String(err?.message || err);
    console.error(error);
    tell({ type: 'failed', error });
    setTimeout(() => process.exit(1), 100);
    return;
  }
  watch(server, tell);
  tell({ type: 'ready', port: server.port, fingerprint: server.host.fingerprint, ways: server.host.ways });
}

const runAsProgram = process.parentPort || (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (runAsProgram) main().catch((err) => { console.error(err.message); process.exit(1); });

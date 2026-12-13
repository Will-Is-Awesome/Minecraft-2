// The server process (multiplayer step 2): one world folder, its Engine and a Host, behind a
// WebSocket server. The game starts it for Invite friends; the Server app will start the same file.
//
//   node src/server/main.mjs --world <folder> [--port 47474] [--name <text>] [--view 8] [--seed N] [--flat]
//
// It ticks at 20 a second, saves every 30 seconds and when it stops. SIGINT, SIGTERM, a `stop`
// message from the game, or the game going away send `closing` to every player, save, and exit 0.
// An uncaught error is logged, a save is tried, and it exits 1. Lines go to stdout; under the game
// (an Electron utility process) they also go to the game as { type: 'log' | 'ready' | 'invite' | ... }.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Engine } from '../engine/engine.js';
import { join } from '../save/format3.js';
import { makeIdentity } from '../net/secure.js';
import { PORT, MAX_MESSAGE } from '../net/protocol.js';
import { socketConn } from '../net/socket.js';
import { Host } from './host.js';
import { readFolder, readServerFile } from './folder.js';

const TICK = 0.05;
const MAX_CATCH_UP = 4;
const here = path.dirname(fileURLToPath(import.meta.url));

/** The game's version, from its package.json. */
export function gameVersion() {
  return JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8')).version;
}

/** This computer's own network addresses (the ways in come in a later part). */
function localAddresses(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`${a.address}:${port}`);
  }
  return out.length ? out.slice(0, 4) : [`localhost:${port}`];
}

/**
 * Start a server on a world folder (made when it has no world: from `seed` and `gen`).
 * addresses: where friends can reach it, as a list or (port) => list (default: this computer's).
 * Returns { port, host, stop(reason) }.
 */
export async function start({
  world, port = PORT, name = null, view = 8, version = gameVersion(), onLog = (line) => console.log(line),
  seed = null, gen = null, addresses = null, saveEvery = 30,
} = {}) {
  if (!world) throw new Error('A world folder is needed (--world <folder>)');
  const parts = readFolder(world);
  const saved = readServerFile(world) || {};
  const identity = saved.identity || await makeIdentity();
  let engine;
  if (parts) {
    engine = new Engine({ seed: parts.world.seed, genSettings: parts.world.gen || gen, save: join(parts, null) });
  } else {
    engine = new Engine({ seed: seed ?? Math.floor(Math.random() * 2 ** 31), genSettings: gen, save: null });
  }
  let actualPort = port;
  const host = new Host({
    engine, folder: world, identity, log: onLog, viewDistance: view, records: parts?.players || {},
    info: { name: name || parts?.world.name || path.basename(path.resolve(world)), version, mods: [] },
    addresses: () => (typeof addresses === 'function' ? addresses(actualPort) : addresses || localAddresses(actualPort)),
  });
  host.save(); // the folder is a whole world, and the server's key is kept, from the start

  const wss = new WebSocketServer({ port, maxPayload: MAX_MESSAGE + 64 });
  await new Promise((resolve, reject) => { wss.once('listening', resolve); wss.once('error', reject); });
  actualPort = wss.address().port;
  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    host.connect(socketConn(ws));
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
    while (behind >= TICK && n < MAX_CATCH_UP) { host.tick(TICK); behind -= TICK; n++; }
    if (behind >= TICK) behind = 0; // too far behind: the world slows down rather than racing
  }, TICK * 1000);
  const saver = setInterval(() => {
    try { host.save(); } catch (err) { onLog(`Saving failed: ${err.message}`); }
  }, saveEvery * 1000);
  onLog(`${host.info.name}: listening on port ${actualPort}`);

  let stopped = null;
  return {
    port: actualPort,
    host,
    stop(reason = 'The server closed.') {
      if (!stopped) {
        stopped = (async () => {
          clearInterval(ticker); clearInterval(saver); clearInterval(heartbeat);
          await host.stop(reason);
          // Connections close by themselves once `closing` is out; a second at most.
          const until = Date.now() + 1000;
          while (wss.clients.size && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
          for (const ws of wss.clients) ws.terminate();
          await new Promise((resolve) => wss.close(() => resolve()));
          onLog('Stopped');
        })();
      }
      return stopped;
    },
  };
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
  }
  return o;
}

async function main() {
  const parent = process.parentPort || null; // an Electron utility process
  const tell = (msg) => { if (parent) parent.postMessage(msg); };
  const onLog = (text) => { console.log(text); tell({ type: 'log', text }); };
  let server = null, closing = false;
  const shutdown = async (code, reason) => {
    if (closing) return;
    closing = true;
    try { if (server) await server.stop(reason); } catch (err) { console.error(err); code = 1; }
    process.exit(code);
  };
  process.on('uncaughtException', (err) => {
    console.error(err);
    tell({ type: 'log', text: `The server stopped because of an error: ${err.message}` });
    try { if (server) server.host.save(); } catch { /* nothing more to do */ }
    process.exit(1);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  if (process.send) process.on('disconnect', () => shutdown(0, 'The host left.'));
  if (parent) {
    parent.on('message', (e) => {
      const msg = e.data || {};
      if (msg.type === 'stop') shutdown(0, msg.reason);
      else if (msg.type === 'invite' && server) tell({ type: 'invite', text: server.host.makeInvite({ name: msg.name, days: msg.days }) });
      else if (msg.type === 'localToken' && server) tell({ type: 'localToken', token: server.host.localToken() });
    });
  }
  const args = parseArgs(process.argv.slice(2));
  server = await start({ ...args, onLog });
  tell({ type: 'ready', port: server.port, fingerprint: server.host.fingerprint });
}

const runAsProgram = process.parentPort || (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (runAsProgram) main().catch((err) => { console.error(err.message); process.exit(1); });

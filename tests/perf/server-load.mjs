// A server under load (multiplayer step 2): 10 players join a server on a flat world and walk
// outward for 30 seconds. Reports the server's tick time and the bytes each player receives a second.
//   node tests/perf/server-load.mjs [players=10] [seconds=30]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../../src/server/main.mjs';
import { makeIdentity, clientHandshake } from '../../src/net/secure.js';
import { readInvite } from '../../src/net/invite.js';
import { openSocket } from '../../src/net/socket.js';

const N = Number(process.argv[2] || 10), SECONDS = Number(process.argv[3] || 30);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-load-'));
const server = await start({ world: dir, port: 0, seed: 7, gen: { type: 'flat' }, view: 8, onLog: () => {}, addresses: (p) => [`127.0.0.1:${p}`], saveEvery: 30 });
const host = server.host;
const times = [];
const tick = host.tick.bind(host);
host.tick = (dt) => { const t0 = performance.now(); tick(dt); times.push(performance.now() - t0); };

const players = [];
for (let i = 0; i < N; i++) {
  const inv = readInvite(host.makeInvite({ name: `P${i}` }));
  const raw = await openSocket(`ws://127.0.0.1:${server.port}`);
  const p = { bytes: 0, pos: null, angle: (i / N) * Math.PI * 2 };
  const onMsg = raw.onMessage.bind(raw);
  raw.onMessage = (cb) => onMsg((d) => { p.bytes += typeof d === 'string' ? d.length : d.byteLength; cb(d); });
  const id = await makeIdentity();
  const sc = await clientHandshake(raw, id, inv.fingerprint);
  sc.onMessage((m) => { if (m.m === 'welcome' || m.m === 'pos') p.pos = [...m.pos]; });
  sc.send({ m: 'hello', version: host.info.version, mods: [], key: id.publicKey, name: `P${i}`, invite: inv.secret });
  while (!p.pos) await new Promise((r) => setTimeout(r, 10));
  p.sc = sc;
  players.push(p);
}
await new Promise((r) => setTimeout(r, 3000)); // the first chunks
const SPEED = 4.3, DT = 1 / 30;
for (const p of players) p.bytes = 0;
times.length = 0;
const walk = setInterval(() => {
  for (const p of players) {
    const vel = [Math.cos(p.angle) * SPEED, 0, Math.sin(p.angle) * SPEED];
    p.pos = [p.pos[0] + vel[0] * DT, p.pos[1], p.pos[2] + vel[2] * DT];
    p.sc.send({ m: 'act', a: { t: 'move', dt: DT, pos: p.pos, vel, yaw: p.angle, pitch: 0, fly: false, moved: SPEED * DT, landedFall: 0 } });
  }
}, DT * 1000);
await new Promise((r) => setTimeout(r, SECONDS * 1000));
clearInterval(walk);
times.sort((a, b) => a - b);
const pct = (q) => times[Math.min(times.length - 1, Math.floor(times.length * q))].toFixed(2);
const kbs = players.map((p) => p.bytes / SECONDS / 1024);
console.log(`${N} players walking for ${SECONDS} s: ${times.length} ticks`);
console.log(`tick ms: median ${pct(0.5)}, 95th ${pct(0.95)}, max ${times.at(-1).toFixed(2)}`);
console.log(`KB/s per player: mean ${(kbs.reduce((a, b) => a + b, 0) / N).toFixed(1)}, max ${Math.max(...kbs).toFixed(1)}`);
await server.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);

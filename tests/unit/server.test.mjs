// The server process (multiplayer step 2): started in this process on a free port, joined with
// Node's own WebSocket through the real handshake.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../../src/server/main.mjs';
import { readFolder } from '../../src/server/folder.js';
import { makeIdentity, clientHandshake } from '../../src/net/secure.js';
import { readInvite } from '../../src/net/invite.js';
import { openSocket } from '../../src/net/socket.js';
import { until } from './hosthelp.mjs';

const VERSION = '2.6.0-test';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-server-'));
const quiet = () => {};

async function connect(server, inviteText, hello = {}, identity = null) {
  const invite = readInvite(inviteText);
  const conn = await openSocket(`ws://127.0.0.1:${server.port}`);
  const id = identity || await makeIdentity();
  const sc = await clientHandshake(conn, id, invite.fingerprint);
  const msgs = [];
  sc.onMessage((m) => msgs.push(m));
  sc.send({ m: 'hello', version: VERSION, mods: [], key: id.publicKey, name: 'Ada', invite: invite.secret, ...hello });
  await until(() => msgs.some((m) => m.m === 'welcome' || m.m === 'refuse'));
  return { sc, msgs, identity: id, welcome: msgs.find((m) => m.m === 'welcome'), refuse: msgs.find((m) => m.m === 'refuse') };
}

test('a client joins with an invite and gets welcome', async () => {
  const server = await start({ world: tmp(), port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  try {
    assert.ok(server.port > 0);
    const c = await connect(server, server.host.makeInvite({ name: 'Ada' }));
    assert.ok(c.welcome, c.refuse?.reason);
    assert.equal(c.welcome.name, 'Ada');
    assert.equal(c.welcome.seed, 11);
    // The tick loop runs: the chunks around the player arrive.
    await until(() => c.msgs.some((m) => m.m === 'edits'));
  } finally { await server.stop(); }
});

test('a second use of the invite is refused', async () => {
  const server = await start({ world: tmp(), port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  try {
    const invite = server.host.makeInvite({});
    assert.ok((await connect(server, invite)).welcome);
    const again = await connect(server, invite, { name: 'Bo' });
    assert.match(again.refuse.reason, /already used/);
  } finally { await server.stop(); }
});

test('stop sends closing, saves, and the world folder reopens with the player\'s record', async () => {
  const dir = tmp();
  const server = await start({ world: dir, port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  const c = await connect(server, server.host.makeInvite({ name: 'Ada' }));
  const you = c.welcome.you;
  await new Promise((r) => setTimeout(r, 200));
  server.host.engine.players.get(you).inv.slots[8] = { id: 3, count: 17 };
  await server.stop('Closing for the night');
  await until(() => c.msgs.some((m) => m.m === 'closing'));
  assert.equal(c.msgs.find((m) => m.m === 'closing').reason, 'Closing for the night');
  const parts = readFolder(dir);
  assert.ok(parts, 'the folder has a world');
  assert.equal(parts.world.seed, 11);
  assert.deepEqual(parts.players[you].inv[8], { id: 3, count: 17 });
  // Started again, the same server (same fingerprint) knows the player without an invite.
  const again = await start({ world: dir, port: 0, version: VERSION, onLog: quiet });
  try {
    assert.equal(again.host.fingerprint, server.host.fingerprint);
    const back = await connect(again, again.host.makeInvite({}), { invite: undefined }, c.identity);
    assert.equal(back.welcome.you, you);
    assert.deepEqual(again.host.engine.players.get(you).inv.slots[8], { id: 3, count: 17 });
    assert.equal(again.host.engine.seed, 11);
  } finally { await again.stop(); }
});

test('a client with mods is refused', async () => {
  const server = await start({ world: tmp(), port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  try {
    const c = await connect(server, server.host.makeInvite({}), { mods: [{ id: 'brassworks', version: '2.1.1' }] });
    assert.ok(!c.welcome);
    assert.match(c.refuse.reason, /[Mm]ods/);
  } finally { await server.stop(); }
});

test('a client with another game version is refused', async () => {
  const server = await start({ world: tmp(), port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  try {
    const c = await connect(server, server.host.makeInvite({}), { version: '2.5.3' });
    assert.ok(!c.welcome);
    assert.match(c.refuse.reason, /2\.6\.0-test/);
    assert.match(c.refuse.reason, /2\.5\.3/);
  } finally { await server.stop(); }
});

test('the command line starts a server that stops cleanly on SIGTERM', async () => {
  const { spawn } = await import('node:child_process');
  const dir = tmp();
  const child = spawn(process.execPath, [new URL('../../src/server/main.mjs', import.meta.url).pathname, '--world', dir, '--port', '0', '--seed', '5', '--flat'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  await until(() => /listening on port \d+/i.test(out), 20000);
  child.kill('SIGTERM');
  const code = await new Promise((r) => child.on('exit', r));
  assert.equal(code, 0, out);
  assert.equal(readFolder(dir).world.seed, 5);
  assert.ok(fs.existsSync(path.join(dir, 'server.json')));
});

test('a server runs the mods of a launcher manifest and its players need them', async () => {
  const MODS = path.resolve('tests/mods');
  const manifest = path.join(tmp(), 'mods.json');
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [
    { id: 'api20', name: 'API 2.0 test', version: '1.0.0', path: path.join(MODS, 'api20'), entrypoints: { content: 'content.json', main: 'main.js' } },
    { id: 'api20_client', name: 'API 2.0 client test', version: '1.0.0', path: path.join(MODS, 'api20_client'), entrypoints: { main: 'main.js' } },
  ] }));
  const dir = tmp();
  const server = await start({ world: dir, port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' }, mods: manifest });
  try {
    assert.deepEqual(server.host.info.mods, [
      { id: 'api20', name: 'API 2.0 test', version: '1.0.0', environment: 'both' },
      { id: 'api20_client', name: 'API 2.0 client test', version: '1.0.0', environment: 'client' },
    ]);
    const beacon = server.host.engine.ids.blocks['api20:beacon'];
    assert.ok(beacon > 0, 'the mod\'s block has an id in the world\'s table');
    const none = await connect(server, server.host.makeInvite({ name: 'Ada' }));
    assert.equal(none.refuse?.reason, 'This server runs different mods. It needs API 2.0 test 1.0.0.');
    const same = await connect(server, server.host.makeInvite({ name: 'Bo' }), { name: 'Bo', mods: [{ id: 'api20', name: 'API 2.0 test', version: '1.0.0', environment: 'both' }] });
    assert.ok(same.welcome, same.refuse?.reason);
    assert.equal(same.welcome.ids.blocks['api20:beacon'], beacon);
    same.sc.close();
  } finally { await server.stop(); }
  assert.equal(readFolder(dir).world.ids.blocks['api20:beacon'] > 0, true, 'the table is saved in world.json');
});

// A mod folder with a manifest entry, for the tests below.
function modDir(id, main) {
  const dir = path.join(tmp(), id);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'main.js'), main);
  // The game reads modApi and environment from the mod's own manifest, as the launcher leaves them out.
  fs.writeFileSync(path.join(dir, 'blockhaven.mod.json'), JSON.stringify({ schemaVersion: 1, id, name: id, version: '1.0.0', modApi: '^2.0.0', entrypoints: { main: 'main.js' } }));
  return { id, name: id, version: '1.0.0', modApi: '^2.0.0', path: dir, entrypoints: { main: 'main.js' } };
}

test('a mod failing in a timer or a promise is logged and the server keeps running', async () => {
  const { spawn } = await import('node:child_process');
  const manifest = path.join(tmp(), 'mods.json');
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [modDir('t_crash', `export default (api) => {
    if (api.side !== 'server') return;
    api.events.on('ready', () => {
      setTimeout(() => { throw new Error('late boom'); }, 10);
      Promise.reject(new Error('promise boom'));
    });
  };\n`)] }));
  const child = spawn(process.execPath, [new URL('../../src/server/main.mjs', import.meta.url).pathname, '--world', tmp(), '--port', '0', '--seed', '5', '--flat', '--mods', manifest, '--no-upnp', '--no-announce'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  let exited = null;
  child.on('exit', (c) => { exited = c; });
  try {
    await until(() => /Mod t_crash failed: late boom/.test(out) && /Mod t_crash failed: promise boom/.test(out), 20000);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(exited, null, out);
  } finally {
    if (exited === null) { child.kill('SIGTERM'); await new Promise((r) => child.on('exit', r)); }
  }
});

test('a mod that did not load on the server is named when its player is refused', async () => {
  // (Mods an earlier test in this process loaded are still on the server's list: the player has them.)
  const manifest = path.join(tmp(), 'mods.json');
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [modDir('t_broken', `export default () => { throw new Error('cannot start'); };\n`)] }));
  const server = await start({ world: tmp(), port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' }, mods: manifest });
  try {
    const c = await connect(server, server.host.makeInvite({ name: 'Ada' }), { name: 'Ada', mods: [...server.host.info.mods, { id: 't_broken', name: 't_broken', version: '1.0.0', environment: 'both' }] });
    assert.match(c.refuse?.reason ?? '', /^This server runs different mods\. t_broken did not load on the server \(.*cannot start.*\)\.$/);
  } finally { await server.stop(); }
});

// ---------- Settings (step 5) ----------
test('a server starts with the settings in its server.json; what it is told at the start wins', async () => {
  const dir = tmp();
  const first = await start({ world: dir, port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  const free = first.port;
  first.host.applySettings({ ...first.host.settings, port: free, viewDistance: 3, name: 'The Den', maxPlayers: 4 });
  await first.stop();
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
  assert.equal(file.settings.name, 'The Den');
  const again = await start({ world: dir, version: VERSION, onLog: quiet });
  try {
    assert.equal(again.port, free, 'the port from the settings');
    assert.equal(again.host.viewDistance, 3);
    assert.equal(again.host.info.name, 'The Den');
    assert.equal(again.host.settings.maxPlayers, 4);
  } finally { await again.stop(); }
  const told = await start({ world: dir, port: 0, name: 'Tonight', view: 5, version: VERSION, onLog: quiet });
  try {
    assert.notEqual(told.port, free);
    assert.equal(told.host.viewDistance, 5);
    assert.equal(told.host.info.name, 'Tonight');
    assert.equal(told.host.settings.name, 'The Den', 'what it was told is not written over the settings');
  } finally { await told.stop(); }
});

test('a server.json with broken settings starts a server with sane ones', async () => {
  const dir = tmp();
  const first = await start({ world: dir, port: 0, version: VERSION, onLog: quiet, seed: 11, gen: { type: 'flat' } });
  await first.stop();
  const p = path.join(dir, 'server.json');
  const file = JSON.parse(fs.readFileSync(p, 'utf8'));
  file.settings = { maxPlayers: -1, viewDistance: 9999, name: 7, port: 'x', saveEvery: 0 };
  fs.writeFileSync(p, JSON.stringify(file));
  const lines = [];
  const again = await start({ world: dir, port: 0, version: VERSION, onLog: (l) => lines.push(l) });
  try {
    assert.equal(again.host.settings.maxPlayers, 1);
    assert.equal(again.host.viewDistance, 12);
    assert.equal(again.host.settings.saveEvery, 10);
    assert.ok(!lines.some((l) => /error|fail/i.test(l)), lines.join('\n'));
  } finally { await again.stop(); }
});

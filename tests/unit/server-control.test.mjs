// The control channel (multiplayer step 5): what the Server app asks a running server and tells it,
// over the messages of its parent process. control() is driven directly here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start, control, watch } from '../../src/server/main.mjs';
import { makeIdentity, clientHandshake } from '../../src/net/secure.js';
import { readInvite } from '../../src/net/invite.js';
import { openSocket } from '../../src/net/socket.js';
import { until } from './hosthelp.mjs';

const VERSION = '2.6.0-test';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-control-'));

async function running() {
  const dir = tmp();
  const server = await start({ world: dir, port: 0, version: VERSION, onLog: () => {}, seed: 11, gen: { type: 'flat' } });
  const out = [];
  const ask = (msg) => { const n = out.length; control(server, msg, (m) => out.push(m)); return out.slice(n); };
  return { dir, server, out, ask };
}

async function connect(server, name) {
  const invite = readInvite(server.host.makeInvite({ name }));
  const conn = await openSocket(`ws://127.0.0.1:${server.port}`);
  const id = await makeIdentity();
  const sc = await clientHandshake(conn, id, invite.fingerprint);
  const msgs = [];
  sc.onMessage((m) => msgs.push(m));
  sc.send({ m: 'hello', version: VERSION, mods: [], key: id.publicKey, name, invite: invite.secret });
  await until(() => msgs.some((m) => m.m === 'welcome'));
  return { sc, msgs, you: msgs.find((m) => m.m === 'welcome').you };
}

test('status says what the Server app shows: the server, its settings, who plays, who has played, invites', async () => {
  const { server, ask } = await running();
  try {
    const ada = await connect(server, 'Ada');
    server.host.makeInvite({ name: 'Sam' });
    const [s] = ask({ type: 'status', id: 7 });
    assert.equal(s.type, 'status');
    assert.equal(s.id, 7, 'an answer carries the id of what was asked');
    assert.equal(s.version, VERSION);
    assert.equal(s.port, server.port);
    assert.equal(s.fingerprint, server.host.fingerprint);
    assert.equal(s.name, server.host.info.name);
    assert.deepEqual(s.settings, server.host.settings);
    assert.deepEqual(s.mods, []);
    assert.deepEqual(s.failedMods, []);
    assert.deepEqual(s.online, [{ id: ada.you, name: 'Ada', admin: false, mode: 'survival' }]);
    assert.equal(s.players.length, 1);
    assert.deepEqual(Object.keys(s.players[0]).sort(), ['admin', 'first', 'id', 'last', 'name', 'online']);
    assert.equal(s.players[0].online, true);
    assert.ok(!JSON.stringify(s).includes(server.host.identity.privateKey), 'the server\'s key never leaves it');
    assert.ok(!('key' in s.players[0]));
    assert.deepEqual(s.invites.map((i) => [i.name, i.used !== null]), [['Sam', false], ['Ada', true]], 'waiting invites first');
    assert.ok(!('hash' in s.invites[0]));
    assert.equal(typeof s.saved, 'number');
    assert.equal(s.world.difficulty, 'normal');
    assert.equal(typeof s.world.time, 'number');
    assert.equal(s.world.weather, server.host.engine.weather.type);
    assert.ok(s.ways && Array.isArray(s.ways.list));
    JSON.stringify(s);
  } finally { await server.stop(); }
});

test('a command runs as the server and answers with its lines', async () => {
  const { server, ask } = await running();
  try {
    assert.deepEqual(ask({ type: 'command', text: 'list', id: 'a' }), [{ type: 'command', id: 'a', lines: ['0 of 10 playing.'] }]);
    assert.deepEqual(ask({ type: 'command', text: '/time night' }), [{ type: 'command', lines: ['The time is now night.'] }]);
    assert.ok(Math.abs(server.host.engine.time - 0.6) < 0.01);
  } finally { await server.stop(); }
});

test('new settings are cleaned, applied and written to server.json', async () => {
  const { server, ask, dir } = await running();
  try {
    const [r] = ask({ type: 'settings', id: 3, settings: { pvp: true, maxPlayers: 9999, port: 50123, name: 'The Den' } });
    assert.equal(r.type, 'settings');
    assert.equal(r.id, 3);
    assert.equal(r.settings.pvp, true);
    assert.equal(r.settings.maxPlayers, 50);
    assert.equal(r.settings.viewDistance, 8, 'what was not named stays');
    assert.deepEqual(r.changed.sort(), ['maxPlayers', 'name', 'port', 'pvp']);
    assert.deepEqual(r.restart, ['port']);
    assert.equal(server.host.engine.rules.pvp, true);
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
    assert.equal(file.settings.name, 'The Den');
    assert.equal(file.settings.pvp, true);
  } finally { await server.stop(); }
});

test('save saves now, and an invite is made with the settings\' days unless it names its own', async () => {
  const { server, ask } = await running();
  try {
    const t0 = Date.now();
    const [s] = ask({ type: 'save', id: 1 });
    assert.equal(s.type, 'saved');
    assert.ok(s.at >= t0);
    ask({ type: 'settings', settings: { inviteDays: 2 } });
    const [i] = ask({ type: 'invite', name: 'Sam', id: 2 });
    assert.equal(i.type, 'invite');
    assert.equal(i.id, 2);
    const exp = readInvite(i.text).expires - Date.now();
    assert.ok(Math.abs(exp - 2 * 24 * 3600 * 1000) < 60000);
    const [t] = ask({ type: 'localToken' });
    assert.equal(typeof t.token, 'string');
  } finally { await server.stop(); }
});

test('junk on the channel never throws: it is ignored or answered with an error', async () => {
  const { server, ask } = await running();
  try {
    for (const junk of [null, undefined, 7, 'status', [], {}, { type: 7 }, { type: 'dance' }, { type: {} }]) assert.deepEqual(ask(junk), [], JSON.stringify(junk));
    for (const bad of [{ type: 'settings', settings: 'x', id: 1 }, { type: 'settings', id: 1 }, { type: 'command', text: 7, id: 1 }, { type: 'command', id: 1 }, { type: 'command', text: 'x'.repeat(5000), id: 1 }]) {
      const [r] = ask(bad);
      assert.equal(r.type, 'error', JSON.stringify(bad));
      assert.equal(r.id, 1);
      assert.equal(typeof r.error, 'string');
    }
    assert.equal(ask({ type: 'invite', name: { a: 1 }, days: 'many' })[0].type, 'invite', 'odd invite fields fall back');
    // A command that fails inside answers with an error instead of taking the server down.
    server.host.save = () => { throw new Error('disk full'); };
    assert.deepEqual(ask({ type: 'save', id: 9 }), [{ type: 'error', id: 9, error: 'Saving failed: disk full' }]);
    delete server.host.save;
    // A tell that throws (the parent went away) is swallowed too.
    assert.doesNotThrow(() => control(server, { type: 'status' }, () => { throw new Error('gone'); }));
  } finally { await server.stop(); }
});

test('the app is told when the people on the server change', async () => {
  const { server } = await running();
  try {
    const pushed = [];
    watch(server, (m) => pushed.push(m));
    const ada = await connect(server, 'Ada');
    await until(() => pushed.filter((m) => m.type === 'players').length === 1);
    server.host.command('/admin Ada');
    await until(() => pushed.filter((m) => m.type === 'players').length === 2);
    ada.sc.send({ m: 'bye' });
    await until(() => pushed.filter((m) => m.type === 'players').length === 3);
  } finally { await server.stop(); }
});

test('run by plain Node (not Electron) the server takes the same messages from its parent', async () => {
  const { fork } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const main = fileURLToPath(new URL('../../src/server/main.mjs', import.meta.url));
  const dir = tmp();
  const child = fork(main, ['--world', dir, '--port', '0', '--type', 'flat', '--seed', '77', '--no-upnp', '--no-announce', '--game-version', VERSION], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const got = [];
  child.on('message', (m) => got.push(m));
  const exited = new Promise((r) => child.once('exit', r));
  try {
    await until(() => got.some((m) => m.type === 'ready'), 20000);
    const ready = got.find((m) => m.type === 'ready');
    assert.ok(ready.port > 0 && ready.fingerprint);
    child.send({ type: 'status', id: 1 });
    await until(() => got.some((m) => m.type === 'status'));
    const s = got.find((m) => m.type === 'status');
    assert.equal(s.id, 1);
    assert.equal(s.port, ready.port);
    assert.deepEqual([s.world.seed, s.world.type], [77, 'flat']);
    child.send({ type: 'stop', reason: 'Done' });
    assert.equal(await exited, 0);
    assert.ok(fs.existsSync(path.join(dir, 'world.json')), 'saved on the way out');
  } finally { child.kill(); }
});

test('a server that cannot start says why in plain words before it ends', async () => {
  const { fork } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const net = await import('node:net');
  const main = fileURLToPath(new URL('../../src/server/main.mjs', import.meta.url));
  const taken = net.createServer();
  await new Promise((r) => taken.listen(0, r));
  const port = taken.address().port;
  const child = fork(main, ['--world', tmp(), '--port', String(port), '--type', 'flat', '--no-upnp', '--no-announce'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const got = [];
  child.on('message', (m) => got.push(m));
  try {
    const code = await new Promise((r) => child.once('exit', r));
    assert.equal(code, 1);
    assert.deepEqual(got.filter((m) => m.type === 'failed'), [{ type: 'failed', error: `Port ${port} is already in use on this computer.` }]);
  } finally { child.kill(); taken.close(); }
});

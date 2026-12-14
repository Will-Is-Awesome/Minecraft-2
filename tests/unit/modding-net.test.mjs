// Mod API 2.0 messages between the sides (api.net): a mod's client and server halves talk by name.
// Single-player loops them back in the page a microtask later; the host test covers the wire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { connectServer, connectClient, connectNet, localNet, receiveNet } from '../../src/modding.js';
import { Engine, LOCAL } from '../../src/engine/engine.js';

const src = (id) => `export default (api) => {
  const got = { push: (x) => globalThis.__net.push(x) };
  (globalThis.__netApi ||= {})['${id}:' + api.side] = api;
  if (api.side === 'server') api.net.on('ping', (data, player) => { got.push(['${id}', 'server', data, player.name]); api.net.send(player, 'pong', data + 1); });
  else api.net.on('pong', (data) => got.push(['${id}', 'client', data]));
}`;
const a = await loadMod('t_net_a', src('t_net_a'), { sides: ['server', 'client'] });
const b = await loadMod('t_net_b', src('t_net_b'), { sides: ['server', 'client'] });
const api = (id, side) => globalThis.__netApi[`${id}:${side}`];

function single() {
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, sink: () => {} });
  e.addPlayer(LOCAL, null, { name: 'Me' });
  connectServer(e.modServer());
  connectClient(e.modGame(LOCAL, {}));
  connectNet(localNet(() => e.players.get(LOCAL)));
  globalThis.__net = [];
  return e;
}
const later = () => new Promise((r) => setTimeout(r, 0));

test('the test mods loaded', () => { assert.equal(a.ok, true, a.error); assert.equal(b.ok, true, b.error); });

test('single-player delivers both ways a microtask later', async () => {
  single();
  api('t_net_a', 'client').net.send('ping', 1);
  assert.deepEqual(globalThis.__net, [], 'not during the send');
  await later();
  assert.deepEqual(globalThis.__net, [['t_net_a', 'server', 1, 'Me'], ['t_net_a', 'client', 2]]);
});

test('a message for another mod or name reaches nobody', async () => {
  single();
  api('t_net_a', 'client').net.send('nobody listens', 1);
  receiveNet('client', 't_net_zz', 'pong', 5);
  await later();
  assert.deepEqual(globalThis.__net, []);
});

test('oversized or non-JSON data is refused on send', () => {
  single();
  const c = api('t_net_a', 'client');
  const msg = { message: 't_net_a: net.send: data must be JSON of at most 4096 characters' };
  assert.throws(() => c.net.send('ping', 'x'.repeat(5000)), msg);
  assert.throws(() => c.net.send('ping', () => 1), msg);
  assert.throws(() => c.net.send('ping', 10n), msg);
  assert.throws(() => api('t_net_a', 'server').net.sendAll('pong', 'x'.repeat(5000)), msg);
  assert.throws(() => api('t_net_a', 'server').net.send({ id: 'x' }, 'pong', 1), /t_net_a: net\.send: player must be a player handle/);
});

test('the sides have their own net members', () => {
  assert.throws(() => api('t_net_a', 'client').net.sendAll('x', 1), { message: 't_net_a: net.sendAll works only on the server side' });
  assert.equal(typeof api('t_net_a', 'server').net.send, 'function');
});

test('an async net handler that fails is reported and disabled, not left unhandled', async () => {
  const c = await loadMod('t_net_async', `export default (api) => {
    if (api.side === 'server') api.net.on('boom', async () => { globalThis.__boomCalls = (globalThis.__boomCalls || 0) + 1; throw new Error('async boom'); });
    (globalThis.__netApi ||= {})['t_net_async:' + api.side] = api;
  }`, { sides: ['server', 'client'] });
  assert.equal(c.ok, true, c.error);
  single();
  const unhandled = [];
  const onU = (e) => unhandled.push(e);
  process.on('unhandledRejection', onU);
  try {
    api('t_net_async', 'client').net.send('boom', 1);
    await later(); await later();
    api('t_net_async', 'client').net.send('boom', 2);
    await later(); await later();
  } finally { process.off('unhandledRejection', onU); }
  assert.deepEqual(unhandled, []);
  assert.equal(globalThis.__boomCalls, 1, 'disabled after the first failure');
});

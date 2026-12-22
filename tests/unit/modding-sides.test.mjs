// Mod API 2.0 sides: a mod's script runs on the server side and on each player's game (the client
// side); a process with both (single-player) runs it once per side, server first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modEntry, fakeGame } from './modhelp.mjs';
import { loadMods, emitServer, emitClient } from '../../src/modding.js';

const both = { sides: ['server', 'client'] };
const load = async (id, main, opts = {}, how = both) => {
  const list = await loadMods([modEntry(id, main, opts)], how);
  return list[list.length - 1];
};
// A script that keeps each side's api as globalThis.__side[id][side].
const keep = (id, body = '') => `export default function (api) { ((globalThis.__side ||= {})[${JSON.stringify(id)}] ||= {})[api.side] = api; ${body} }`;

test('a both-sides process runs init once per side, server first, with the same ids', async () => {
  globalThis.__order = [];
  const r = await load('sd_twice', `export default function (api) { globalThis.__order.push([api.side, api.blocks.register('thing', { texture: '#123456' })]); }`);
  assert.equal(r.ok, true, r.error);
  const [[s1, a], [s2, b]] = globalThis.__order;
  assert.deepEqual([s1, s2], ['server', 'client']);
  assert.equal(a, b);
  assert.equal(globalThis.__order.length, 2);
});

test('a server-only member on the client throws naming it', async () => {
  const r = await load('sd_srv', keep('sd_srv'));
  assert.equal(r.ok, true, r.error);
  fakeGame();
  const client = globalThis.__side.sd_srv.client;
  assert.throws(() => client.world.setBlock(0, 0, 0, 'STONE'), { message: 'sd_srv: world.setBlock works only on the server side' });
  assert.throws(() => client.storage.get('x'), { message: 'sd_srv: storage.get works only on the server side' });
});

test('a client-only member on the server throws naming it', async () => {
  const r = await load('sd_cli', keep('sd_cli'));
  assert.equal(r.ok, true, r.error);
  fakeGame();
  const server = globalThis.__side.sd_cli.server;
  assert.throws(() => server.ui.toast('x'), { message: 'sd_cli: ui.toast works only on the client side' });
  assert.throws(() => server.keys.register('K', '', () => {}), { message: 'sd_cli: keys.register works only on the client side' });
});

test('an event goes to its side only', async () => {
  globalThis.__heard = [];
  const r = await load('sd_ev', `export default function (api) { api.events.on('tick', () => globalThis.__heard.push(api.side)); }`);
  assert.equal(r.ok, true, r.error);
  emitServer('tick', { dt: 1 });
  assert.deepEqual(globalThis.__heard, ['server']);
  emitClient('tick', { dt: 1 });
  assert.deepEqual(globalThis.__heard, ['server', 'client']);
});

test('events.on refuses an event the side never sends', async () => {
  const r = await load('sd_never', `export default function (api) { if (api.side === 'client') api.events.on('blockBroken', () => {}); }`);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'sd_never: events.on: "blockBroken" is not sent on the client side');
});

test('a client-only mod does not run on a server side', async () => {
  globalThis.__ran = 0;
  const r = await load('sd_conly', 'export default function () { globalThis.__ran++; }', {}, { sides: ['server'] });
  // modEntry gives no environment: mark it client-only by hand.
  assert.equal(r.ok, true);
  const list = await loadMods([{ ...modEntry('sd_conly2', 'export default function () { globalThis.__ran += 10; }'), environment: 'client' }], { sides: ['server'] });
  const rec = list[list.length - 1];
  assert.equal(rec.ok, true, rec.error);
  assert.equal(rec.skipped, 'client');
  assert.equal(globalThis.__ran, 1);
});

test('the second side registers nothing new and must name what the first registered', async () => {
  const r = await load('sd_mismatch', `export default function (api) { api.blocks.register(api.side === 'server' ? 'a' : 'b', { texture: '#222222' }); }`);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'sd_mismatch: blocks.register: "b" was not registered on the server side; register the same things on both sides');
});

test('modOfError names the mod whose script threw, and null for the game', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { loadMods, modOfError } = await import('../../src/modding.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-moderr-'));
  fs.writeFileSync(path.join(dir, 'main.js'), 'export default (api) => { globalThis.__errMod = () => { throw new Error("from a timer"); }; };\n');
  const [r] = await loadMods([{ id: 't_err_mod', name: 'Err', version: '1.0.0', modApi: '^2.0.0', base: pathToFileURL(dir + path.sep).href, entrypoints: { main: 'main.js' } }]);
  assert.equal(r.ok, true, r.error);
  let err = null;
  try { globalThis.__errMod(); } catch (e) { err = e; }
  assert.equal(modOfError(err), 't_err_mod');
  assert.equal(modOfError(new Error('the game')), null);
  assert.equal(modOfError('not an error'), null);
});

test('an async event handler that fails is reported and disabled, not left unhandled', async () => {
  const r = await load('t_async_tick', `export default (api) => {
    if (api.side === 'server') api.events.on('tick', async () => { globalThis.__asyncTicks = (globalThis.__asyncTicks || 0) + 1; throw new Error('async tick'); });
  }`);
  assert.equal(r.ok, true, r.error);
  const unhandled = [];
  const onU = (e) => unhandled.push(e);
  process.on('unhandledRejection', onU);
  try {
    emitServer('tick', { dt: 0.05 });
    await new Promise((res) => setTimeout(res, 0));
    emitServer('tick', { dt: 0.05 });
    await new Promise((res) => setTimeout(res, 0));
  } finally { process.off('unhandledRejection', onU); }
  assert.deepEqual(unhandled, []);
  assert.equal(globalThis.__asyncTicks, 1);
});

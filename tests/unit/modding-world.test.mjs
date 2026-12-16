// Mod API 2.0: what mods keep (api.storage) and the ids of their blocks and items live in the world,
// so a server and every player's game agree on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { connectServer, setIdTable, idTable, mergeIdTables, idClashes } from '../../src/modding.js';
import { Engine } from '../../src/engine/engine.js';
import { join } from '../../src/save/format3.js';
import { takeOldModStore, forgetOldModStore, modStoreKey } from '../../src/worlds.js';

const r = await loadMod('t_mw_a', `export default (api) => { globalThis.__mwA = api; }`);

test('the test mod loaded', () => assert.equal(r.ok, true, r.error));

test('mod data saves with the world and survives a mod that is not loaded', () => {
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, sink: () => {} });
  e.modData.t_mw_b = { kept: [1, 2] }; // a mod not loaded now
  connectServer(e.modServer());
  globalThis.__mwA.storage.set('count', 5);
  assert.equal(globalThis.__mwA.storage.get('count'), 5);
  const parts = e.serializeParts();
  assert.deepEqual(parts.world.modData, { t_mw_b: { kept: [1, 2] }, t_mw_a: { count: 5 } });
  const e2 = new Engine({ seed: 3, genSettings: { type: 'flat' }, save: join(parts, null), sink: () => {} });
  connectServer(e2.modServer());
  assert.equal(globalThis.__mwA.storage.get('count'), 5);
  globalThis.__mwA.storage.set('count', 6);
  assert.deepEqual(e2.serializeParts().world.modData.t_mw_b, { kept: [1, 2] });
  assert.deepEqual(e2.serialize().modData.t_mw_a, { count: 6 });
  connectServer(null);
});

test('allocation uses the id table it was given', async () => {
  const table = { blocks: { 't_mw_c:x': 200 }, items: {} };
  setIdTable(table);
  try {
    const c = await loadMod('t_mw_c', `export default (api) => { globalThis.__mwC = [api.blocks.register('x', { texture: '#123456' }), api.blocks.register('y', { texture: '#654321' })]; }`);
    assert.equal(c.ok, true, c.error);
    assert.equal(globalThis.__mwC[0], 200);
    assert.equal(table.blocks['t_mw_c:y'], globalThis.__mwC[1], 'a new id is written into the given table');
    assert.equal(idTable(), table);
  } finally { setIdTable(null); }
});

test('the installation table wins when merged with a world\'s', () => {
  const merged = mergeIdTables({ blocks: { 'm:a': 300 }, items: {} }, { blocks: { 'm:a': 301, 'm:b': 302 }, items: { 'm:i': 9000 } });
  assert.deepEqual(merged, { blocks: { 'm:a': 300, 'm:b': 302 }, items: { 'm:i': 9000 } });
});

test('a 2.5 world\'s local mod store is taken once', () => {
  const ls = new Map([[modStoreKey('w1'), JSON.stringify({ seed: 1, mods: { m: { n: 2 } } })]]);
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: (k) => ls.delete(k) },
    configurable: true, writable: true,
  });
  try {
    assert.deepEqual(takeOldModStore('w1'), { m: { n: 2 } });
    assert.equal(takeOldModStore('w2'), null);
    forgetOldModStore('w1');
    assert.equal(ls.has(modStoreKey('w1')), false);
    assert.equal(takeOldModStore('w1'), null);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('a world whose ids clash with the installation\'s: never two keys on one id, and the clash is named', () => {
  const mine = { blocks: { 'm:a': 300, 'm:c': 305 }, items: {} };
  const world = { blocks: { 'm:a': 301, 'm:b': 300, 'm:d': 306 }, items: {} };
  const merged = mergeIdTables(mine, world);
  assert.deepEqual(merged.blocks, { 'm:a': 300, 'm:c': 305, 'm:d': 306 }, 'm:b would share 300 with m:a, so it is left out');
  assert.deepEqual(idClashes(mine, world), ['m:a', 'm:b']);
  assert.deepEqual(idClashes(mine, { blocks: { 'm:a': 300, 'm:z': 999 }, items: {} }), []);
  assert.deepEqual(idClashes(mine, undefined), []);
});

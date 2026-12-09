// Mod API 1.4: what it adds, and that a mod written for 1.3 or earlier sees no change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { writtenBefore14, emit } from '../../src/modding.js';

// A mod's source that hands its api out as globalThis.__api[id], then runs `body`.
const withApi = (id, body = '') => `export default function (api) { (globalThis.__api ||= {})[${JSON.stringify(id)}] = api; ${body} }`;
const NEW = { modApi: '^1.4.0' }, OLD = { modApi: '^1.3.0' };

test('which API a mod was written for (1.4)', () => {
  for (const modApi of [undefined, '^1.2.0', '^1.3.0', '1.3.9', '', 42]) {
    assert.equal(writtenBefore14(modApi === undefined ? {} : { modApi }), true, String(modApi));
  }
  for (const modApi of ['^1.4.0', '1.4.0', '>=1.4.0', '^1.5.0', '^2.0.0']) assert.equal(writtenBefore14({ modApi }), false, modApi);
});

test('the api says 1.4.0', async () => {
  const r = await loadMod('says14', withApi('says14'), NEW);
  assert.equal(r.ok, true, r.error);
  assert.equal(globalThis.__api.says14.apiVersion, '1.4.0');
});

test('scripted events skip mods written before 1.4', async () => {
  globalThis.__heard = [];
  const listen = (id) => withApi(id, `api.events.on('blockBroken', (p) => globalThis.__heard.push(['${id}', p.x]));`);
  assert.equal((await loadMod('ev_old', listen('ev_old'), OLD)).ok, true);
  assert.equal((await loadMod('ev_new', listen('ev_new'), NEW)).ok, true);
  emit('blockBroken', { x: 1, y: 2, z: 3, id: 1, by: 'someone' }, { scripted: true });
  assert.deepEqual(globalThis.__heard, [['ev_new', 1]]);
  globalThis.__heard = [];
  emit('blockBroken', { x: 2, y: 2, z: 3, id: 1, by: null });
  assert.deepEqual(globalThis.__heard.sort(), [['ev_new', 2], ['ev_old', 2]]);
});

import { B, BLOCKS } from '../../src/blocks.js';
import { I, ITEMS } from '../../src/items.js';
import { EXTRA_ORES } from '../../src/world.js';

test('a 1.4 ore row names its deep form', async () => {
  const r = await loadMod('deep14', withApi('deep14', `
    api.blocks.register('zinc', { texture: '#889988' });
    api.blocks.register('deep_zinc', { texture: '#556655' });
    api.worldgen.addOre({ block: 'deep14:zinc', deep: 'deep14:deep_zinc', minY: 12, maxY: 44 });
    api.worldgen.addOre({ block: 'deep14:zinc', minY: 100, maxY: 120 });`), NEW);
  assert.equal(r.ok, true, r.error);
  const rows = EXTRA_ORES.filter((o) => o.mod === 'deep14');
  assert.equal(rows[0].deep, globalThis.__api.deep14.id('deep14:deep_zinc'));
  assert.equal(rows[1].deep, 0);
  const bad = await loadMod('deep14b', withApi('deep14b', `api.worldgen.addOre({ block: 'STONE', deep: 'COAL' });`), NEW);
  assert.equal(bad.error, 'deep14b: ores[0].deep: must be a block');
});

test('a 1.4 food returns its container', async () => {
  const r = await loadMod('ret14', withApi('ret14', `api.items.register('stew', { food: 6, returns: 'BOWL' });`), NEW);
  assert.equal(r.ok, true, r.error);
  assert.equal(ITEMS[globalThis.__api.ret14.id('ret14:stew')].returns, I.BOWL);
  const bad = await loadMod('ret14b', withApi('ret14b', `api.items.register('stew', { food: 6, returns: 'STONE' });`), NEW);
  assert.equal(bad.error, 'ret14b: items.stew.returns: must be an item');
});

test('interactive blocks', async () => {
  const r = await loadMod('int14', withApi('int14', `api.blocks.register('altar', { texture: '#aa00aa', interactive: true }); api.blocks.register('plain', { texture: '#aa00ab' });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.int14;
  for (const ref of ['int14:altar', 'FURNACE', 'CHEST', 'CRAFTING_TABLE', 'OAK_DOOR']) assert.equal(api.blocks.info(ref).interactive, true, ref);
  for (const ref of ['int14:plain', 'STONE']) assert.equal(api.blocks.info(ref).interactive, false, ref);
});

test('a mod written for 1.3 gets what 2.5.0 gave it: deep, returns and interactive are ignored', async () => {
  const r = await loadMod('old14', withApi('old14', `
    api.blocks.register('altar', { texture: '#aa00ac', interactive: true });
    api.items.register('stew', { food: 6, returns: 'BOWL' });
    api.worldgen.addOre({ block: 'STONE', deep: 'COAL' });`), OLD);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.old14;
  assert.equal(api.blocks.info('old14:altar').interactive, false);
  assert.equal(ITEMS[api.id('old14:stew')].returns, undefined);
  assert.equal(EXTRA_ORES.find((o) => o.mod === 'old14').deep, 0);
});

test('a mod pillar (1.4)', async () => {
  const r = await loadMod('pil14', withApi('pil14', `api.blocks.register('col', { textures: { top: '#999999', side: '#777777' }, shape: 'pillar' });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.pil14, y = api.id('pil14:col'), x = api.id('pil14:col~x'), z = api.id('pil14:col~z');
  assert.deepEqual([BLOCKS[y].axis, BLOCKS[x].axis, BLOCKS[z].axis], ['y', 'x', 'z']);
  assert.deepEqual(BLOCKS[x].pillars, { y, x, z });
  for (const id of [y, x, z]) assert.equal(BLOCKS[id].shape, 'cube');
  assert.equal(BLOCKS[x].item, y);
  assert.equal(BLOCKS[z].drop, y);
  assert.equal(BLOCKS[y].opaque, true);
});

test('a pillar from a mod written for 1.3 is refused, as in 2.5.0', async () => {
  const r = await loadMod('pil13', withApi('pil13', `api.blocks.register('p', { texture: '#999998', shape: 'pillar' });`), OLD);
  assert.equal(r.error, 'pil13: blocks.p.shape: must be cube, cross, slab or stairs');
});

const cropMod = (id, extra) => withApi(id, `
  api.items.register('seed', { texture: '#118811' });
  api.items.register('berry', { texture: '#aa1111', food: 2 });
  api.crops.register('bush', { stages: ['#113311', '#225522', '#447744'], seed: '${id}:seed', drops: [['${id}:berry', 2, 3]], ${extra} });`);

test('a crop with a wild form (1.4)', async () => {
  const r = await loadMod('wild14', cropMod('wild14', `wild: '#336633', wildDrops: [['wild14:berry', 1, 1]]`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.wild14, w = BLOCKS[api.id('wild14:bush~wild')];
  assert.equal(w.shape, 'cross');
  assert.equal(w.support, true);
  assert.equal(w.crop, undefined);
  assert.equal(w.wildOf, 'wild14:bush');
  assert.equal(w.item, api.id('wild14:seed'));
  assert.equal(w.name, 'Wild bush');
  for (let k = 0; k < 20; k++) assert.deepEqual(api.blocks.drops('wild14:bush~wild'), [[api.id('wild14:berry'), 1]]);
  const r2 = await loadMod('wild14b', cropMod('wild14b', `wild: '#336634'`), NEW);
  assert.equal(r2.ok, true, r2.error);
  const api2 = globalThis.__api.wild14b;
  assert.ok(api2.blocks.drops('wild14b:bush~wild').every(([id, n]) => id === api2.id('wild14b:berry') && n >= 2 && n <= 3));
});

test('a crop from a mod written for 1.3 ignores wild', async () => {
  const r = await loadMod('wild13', cropMod('wild13', `wild: '#336635'`), OLD);
  assert.equal(r.ok, true, r.error);
  assert.throws(() => globalThis.__api.wild13.id('wild13:bush~wild'), /Unknown block\/item/);
});

import { fakeGame } from './modhelp.mjs';
import { smeltResult } from '../../src/recipes.js';

test('reading the smelting and fuel lists (1.4)', async () => {
  const r = await loadMod('read14', withApi('read14'), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.read14;
  assert.deepEqual(api.recipes.smeltResult('MEAT_RAW'), smeltResult(I.MEAT_RAW));
  assert.equal(api.recipes.smeltResult('MEAT_RAW')[0], I.MEAT_COOKED);
  assert.equal(api.recipes.smeltResult('STONE_BRICKS'), null);
  assert.equal(api.recipes.fuelTime('COAL'), 64);
  assert.equal(api.recipes.fuelTime('STONE'), 0);
});

test('crop facts and the placing item in blocks.info (1.4)', async () => {
  const r = await loadMod('crop14', cropMod('crop14', `wild: '#336636'`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.crop14;
  assert.deepEqual(api.blocks.info('WHEAT_CROP_3').crop, { key: 'WHEAT', stage: 3, stages: 4, next: null, first: B.WHEAT_CROP_0, seed: I.WHEAT_SEEDS, ripe: true });
  assert.deepEqual(api.blocks.info('WHEAT_CROP_1').crop, { key: 'WHEAT', stage: 1, stages: 4, next: B.WHEAT_CROP_2, first: B.WHEAT_CROP_0, seed: I.WHEAT_SEEDS, ripe: false });
  assert.deepEqual(api.blocks.info('WILD_WHEAT').crop, { key: 'WHEAT', wild: true, first: B.WHEAT_CROP_0, seed: I.WHEAT_SEEDS });
  const s0 = api.id('crop14:bush'), s2 = api.id('crop14:bush~2');
  assert.deepEqual(api.blocks.info(s2).crop, { key: 'crop14:bush', stage: 2, stages: 3, next: null, first: s0, seed: api.id('crop14:seed'), ripe: true });
  assert.deepEqual(api.blocks.info('crop14:bush~wild').crop, { key: 'crop14:bush', wild: true, first: s0, seed: api.id('crop14:seed') });
  assert.equal(api.blocks.info('STONE').crop, null);
  assert.equal(api.blocks.info('FURNACE_E').item, B.FURNACE);
  assert.equal(api.blocks.info('STONE').item, B.STONE);
  assert.equal(api.blocks.info(s2).item, api.id('crop14:seed'));
});

test('worn armor (1.4)', async () => {
  const r = await loadMod('arm14', withApi('arm14'), NEW);
  assert.equal(r.ok, true, r.error);
  fakeGame({ inv: { armor: [null, { id: 70000, count: 1, dur: 50 }, null, { id: 70001, count: 1 }] } });
  assert.deepEqual(globalThis.__api.arm14.player.armor(), {
    helmet: null, chestplate: { id: 70000, count: 1, durability: 50 }, leggings: null, boots: { id: 70001, count: 1, durability: null },
  });
});

test('damage with a cause armor reduces (1.4)', async () => {
  const r = await loadMod('dmg14', withApi('dmg14'), NEW);
  assert.equal(r.ok, true, r.error);
  const calls = [];
  fakeGame({ player: { mode: 'survival', damage: (...a) => calls.push(a) } });
  const api = globalThis.__api.dmg14;
  api.player.damage(4, { cause: 'mob' });
  api.player.damage(3);
  api.player.damage(-2, { cause: 'fall' });
  assert.deepEqual(calls, [[4, null, 'mob'], [3], [0, null, 'fall']]);
  assert.throws(() => api.player.damage(4, { cause: 'magic' }), /^Error: dmg14: player\.damage: cause must be mob, fall, lava or cactus$/);
});

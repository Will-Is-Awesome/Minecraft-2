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

// A stand-in world for the write tests: one cell map, a held tool, a log of drops and wear.
function writeGame(held = null) {
  const cells = new Map(), log = { drops: [], wear: 0, placed: [] };
  const k = (x, y, z) => `${x},${y},${z}`;
  return {
    log, cells,
    game: fakeGame({
      player: { mode: 'survival', survival: true },
      world: { sea: 192, seed: 1, getBlock: (x, y, z) => cells.get(k(x, y, z)) ?? 0, setBlock: (x, y, z, id) => { if ((cells.get(k(x, y, z)) ?? 0) === id) return false; cells.set(k(x, y, z), id); return true; } },
      entities: { spawnParticles() {}, spawnItem: (id, n) => log.drops.push([id, n]) },
      sound() {},
      heldTool: () => held,
      wearTool: (n) => { log.wear += n; },
      placeAs: (...a) => { log.placed.push(a); return true; },
    }),
  };
}

test('breaking with the held tool (1.4)', async () => {
  const r = await loadMod('brk14', withApi('brk14', `api.blocks.register('hard', { texture: '#123456', tool: 'pickaxe', tier: 3, drops: 'brk14:hard' });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.brk14, hard = api.id('brk14:hard');
  let w = writeGame({ type: 'pickaxe', tier: 1 });
  w.cells.set('0,5,0', hard);
  assert.equal(api.world.breakBlock(0, 5, 0, { tool: 'held' }), true);
  assert.deepEqual(w.log.drops, []);
  assert.equal(w.log.wear, 1);
  w = writeGame({ type: 'pickaxe', tier: 3 });
  w.cells.set('0,5,0', hard);
  api.world.breakBlock(0, 5, 0, { tool: 'held' });
  assert.deepEqual(w.log.drops, [[hard, 1]]);
  w = writeGame(null);
  w.cells.set('0,5,0', hard);
  api.world.breakBlock(0, 5, 0);
  assert.deepEqual(w.log.drops, [[hard, 1]], 'without tool: held the drops are as before');
  assert.equal(w.log.wear, 0);
  assert.throws(() => api.world.breakBlock(0, 5, 0, { tool: 'any' }), /brk14: world\.breakBlock: tool must be 'held'/);
});

test('a mod written for 1.3 gets 2.5.0\'s setBlock, breakBlock and damage: 1.4 options ignored', async () => {
  globalThis.__ev13 = [];
  const r = await loadMod('opt13', withApi('opt13', `api.blocks.register('hard', { texture: '#123456', tool: 'pickaxe', tier: 3 }); for (const e of ['blockBroken', 'blockPlaced']) api.events.on(e, (p) => globalThis.__ev13.push(e));`), OLD);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.opt13, hard = api.id('opt13:hard');
  const w = writeGame({ type: 'pickaxe', tier: 1 });
  w.cells.set('0,5,0', hard);
  assert.equal(api.world.breakBlock(0, 5, 0, { tool: 'nonsense', events: true }), true, 'no error for an option 2.5.0 did not have');
  assert.deepEqual(w.log.drops, [[hard, 1]], 'drops as in 2.5.0');
  assert.equal(w.log.wear, 0);
  api.world.setBlock(0, 5, 0, 'STONE', { events: true });
  assert.deepEqual(globalThis.__ev13, []);
});

test('script changes send events with by, to 1.4 mods only (1.4)', async () => {
  globalThis.__ev = [];
  const listen = (id) => withApi(id, `for (const e of ['blockBroken', 'blockPlaced']) api.events.on(e, (p) => globalThis.__ev.push(['${id}', e, p.id, p.by]));`);
  assert.equal((await loadMod('sc_old', listen('sc_old'), OLD)).ok, true);
  assert.equal((await loadMod('sc_new', listen('sc_new'), NEW)).ok, true);
  const w = writeGame();
  const api = globalThis.__api.sc_new;
  w.cells.set('1,1,1', B.DIRT);
  api.world.setBlock(1, 1, 1, 'STONE', { events: true });
  api.world.setBlock(1, 1, 1, 'GLASS');
  api.world.breakBlock(1, 1, 1, { events: true, drops: false });
  assert.deepEqual(globalThis.__ev, [
    ['sc_new', 'blockBroken', B.DIRT, 'sc_new'], ['sc_new', 'blockPlaced', B.STONE, 'sc_new'], ['sc_new', 'blockBroken', B.GLASS, 'sc_new'],
  ]);
});

test('placeBlock hands the face and look to the game (1.4)', async () => {
  const r = await loadMod('plc14', withApi('plc14'), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.plc14, w = writeGame();
  assert.equal(api.world.placeBlock(3, 4, 5, 'STONE'), true);
  assert.equal(api.world.placeBlock(3.7, 4, 5, 'STONE', { face: 'east', facing: 'w' }), true);
  assert.deepEqual(w.log.placed, [['plc14', B.STONE, 3, 4, 5, [0, -1, 0], [0, 0, -1]], ['plc14', B.STONE, 3, 4, 5, [1, 0, 0], [-1, 0, 0]]]);
  assert.throws(() => api.world.placeBlock(0, 0, 0, 'STONE', { face: 'side' }), /face must be down, up, north, south, east or west/);
  assert.throws(() => api.world.placeBlock(0, 0, 0, 'STONE', { facing: 'x' }), /facing must be n, e, s or w/);
});

import { World, LIT } from '../../src/world.js';
import { litFurnace } from '../../src/blocks.js';

const FY = 193; // flat world: grass at 192
function flat() {
  const w = new World(5, {}, { type: 'flat' });
  w.ensure(0, 0, LIT);
  w.waterTimer = w.lavaTimer = w.fallTimer = 0;
  return w;
}

test('a mod furnace (1.4)', async () => {
  const r = await loadMod('fur14', withApi('fur14', `api.blocks.register('oven', { textures: { all: '#555555', front: '#777777', frontLit: '#ffaa00' }, furnace: true });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.fur14, id = (k) => api.id(`fur14:${k}`);
  const n = id('oven'), e = id('oven~e'), litN = id('oven~lit'), litE = id('oven~lit_e');
  for (const k of ['oven~s', 'oven~w', 'oven~lit_s', 'oven~lit_w']) assert.ok(id(k));
  assert.equal(BLOCKS[n].use, 'furnace');
  assert.equal(BLOCKS[n].data, 'furnace');
  assert.deepEqual(BLOCKS[n].facings, { n, e, s: id('oven~s'), w: id('oven~w') });
  assert.equal(BLOCKS[e].facing, 'e');
  assert.equal(BLOCKS[litE].drop, n);
  assert.equal(BLOCKS[litE].item, n);
  assert.equal(BLOCKS[litE].emit, 13);
  assert.notEqual(BLOCKS[litE].front, BLOCKS[e].front);
  assert.equal(litFurnace(n, true), litN);
  assert.equal(litFurnace(litE, false), e);
  assert.equal(litFurnace(e, false), e);
  fakeGame({ tileColor: () => null });
  assert.equal(api.blocks.info('fur14:oven~lit_e').interactive, true);
  // It smelts in the world: lit while burning, unlit after, contents kept across the swap.
  const w = flat();
  w.setBlock(8, FY, 8, e);
  const f = w.dataAt(8, FY, 8);
  assert.equal(f.type, 'furnace');
  f.input = { id: I.MEAT_RAW, count: 1 };
  f.fuel = { id: I.COAL, count: 1 };
  w.tickFurnaces(0.5);
  assert.equal(w.getBlock(8, FY, 8), litE);
  for (let i = 0; i < 20; i++) w.tickFurnaces(0.5);
  assert.deepEqual(f.output, { id: I.MEAT_COOKED, count: 1 });
  assert.equal(w.data.get(8, FY, 8), f);
});

test('a mod storage block (1.4)', async () => {
  const r = await loadMod('sto14', withApi('sto14', `
    api.blocks.register('crate', { texture: '#886644', storage: true });
    api.blocks.register('cabinet', { textures: { all: '#886645', front: '#aa8866' }, storage: true });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.sto14, crate = api.id('sto14:crate'), cab = api.id('sto14:cabinet');
  assert.equal(BLOCKS[crate].use, 'chest');
  assert.equal(BLOCKS[crate].data, 'chest');
  assert.equal(BLOCKS[crate].facings, undefined);
  assert.equal(BLOCKS[cab].facings.w, api.id('sto14:cabinet~w'));
  const w = flat(), dropped = [];
  w.onDataRemoved = (x, y, z, stacks) => dropped.push(...stacks);
  w.setBlock(3, FY, 3, crate);
  w.dataAt(3, FY, 3).slots[5] = { id: I.COAL, count: 7 };
  w.setBlock(3, FY, 3, B.AIR);
  assert.deepEqual(dropped, [{ id: I.COAL, count: 7 }]);
});

test('furnace and storage: refusals, and ignored for a mod written for 1.3', async () => {
  const both = await loadMod('fs14', withApi('fs14', `api.blocks.register('x', { texture: '#111111', furnace: true, storage: true });`), NEW);
  assert.equal(both.error, 'fs14: blocks.x.furnace: cannot be combined with storage or a shape other than cube');
  const slab = await loadMod('fs14b', withApi('fs14b', `api.blocks.register('x', { texture: '#111112', storage: true, shape: 'slab' });`), NEW);
  assert.equal(slab.error, 'fs14b: blocks.x.storage: cannot be combined with a shape other than cube');
  const old = await loadMod('fs13', withApi('fs13', `api.blocks.register('oven', { texture: '#111113', furnace: true }); api.blocks.register('crate', { texture: '#111114', storage: true });`), OLD);
  assert.equal(old.ok, true, old.error);
  const api = globalThis.__api.fs13;
  for (const k of ['oven', 'crate']) { const b = BLOCKS[api.id(`fs13:${k}`)]; assert.equal(b.use, undefined); assert.equal(b.data, undefined); }
  assert.throws(() => api.id('fs13:oven~lit'), /Unknown/);
});

test('block memory (1.4): kept across its own forms, gone otherwise, saved and loaded', async () => {
  const r = await loadMod('mem14', withApi('mem14', `
    api.blocks.register('oven', { textures: { all: '#565656', front: '#787878' }, furnace: true });
    api.blocks.register('stone', { texture: '#565657' });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.mem14, oven = api.id('mem14:oven'), stone = api.id('mem14:stone');
  const w = flat();
  fakeGame({ world: w });
  w.setBlock(2, FY, 2, oven);
  const m = api.blocks.memory(2, FY, 2);
  assert.equal(m.get(), null);
  m.set({ uses: 3, owner: 'me' });
  assert.deepEqual(m.get(), { uses: 3, owner: 'me' });
  w.setBlock(2, FY, 2, api.id('mem14:oven~lit_e'));
  assert.deepEqual(api.blocks.memory(2, FY, 2).get(), { uses: 3, owner: 'me' }, 'kept when the furnace lights and turns');
  // Saved with the world and loaded back.
  const saved = JSON.parse(JSON.stringify(w.data.serialize()));
  assert.deepEqual(saved[`2,${FY},2`].mem, { uses: 3, owner: 'me' });
  // A plain mod block holds memory in a 'memory' entry.
  w.setBlock(4, FY, 4, stone);
  api.blocks.memory(4, FY, 4).set([1, 2, 3]);
  assert.deepEqual(w.data.serialize()[`4,${FY},4`], { type: 'memory', mem: [1, 2, 3] });
  w.setBlock(4, FY, 4, oven);
  assert.equal(api.blocks.memory(4, FY, 4).get(), null, 'gone when it becomes another block of the same mod');
  w.setBlock(2, FY, 2, B.AIR);
  w.setBlock(2, FY, 2, oven);
  assert.equal(api.blocks.memory(2, FY, 2).get(), null, 'gone once broken');
  assert.throws(() => api.blocks.memory(2, FY, 3), /mem14: blocks\.memory: not a block of this mod/);
  assert.throws(() => api.blocks.memory(2, FY, 2).set('x'.repeat(5000)), /value larger than 4096 characters/);
  api.blocks.memory(2, FY, 2).set(7);
  api.blocks.memory(2, FY, 2).set(null);
  assert.equal(api.blocks.memory(2, FY, 2).get(), null);
});

test('containers (1.4): a chest and a furnace filled and emptied by a mod', async () => {
  const r = await loadMod('con14', withApi('con14'), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.con14, w = flat(), changed = [];
  fakeGame({ world: w, containerChanged: (...p) => changed.push(p) });
  w.setBlock(1, FY, 1, B.CHEST);
  w.setBlock(2, FY, 1, B.FURNACE);
  assert.equal(api.world.container(3, FY, 1), null);
  const chest = api.world.container(1, FY, 1);
  assert.equal(chest.add('COAL', 70), 0);
  assert.deepEqual(chest.slots().filter(Boolean), [{ id: I.COAL, count: 64, durability: null }, { id: I.COAL, count: 6, durability: null }]);
  assert.equal(chest.take('COAL', 10), 10);
  assert.equal(chest.slots().filter(Boolean).reduce((a, s) => a + s.count, 0), 60);
  assert.equal(chest.add('COAL', 27 * 64), 27 * 64 - (27 * 64 - 60));
  assert.throws(() => chest.add('COAL', 1, 'input'), /a chest has no named slots/);
  const f = api.world.container(2, FY, 1);
  assert.equal(f.add('MEAT_RAW', 3), 0);
  assert.equal(f.add('COAL', 2, 'fuel'), 0);
  assert.deepEqual(f.slots(), [{ id: I.MEAT_RAW, count: 3, durability: null }, { id: I.COAL, count: 2, durability: null }, null]);
  assert.equal(f.take('MEAT_COOKED', 1), 0);
  w.dataAt(2, FY, 1).output = { id: I.MEAT_COOKED, count: 2 };
  assert.equal(f.take('MEAT_COOKED', 5), 2);
  assert.throws(() => f.add('COAL', 1, 'top'), /slot must be 'input', 'fuel' or 'output'/);
  assert.ok(changed.length >= 5);
});

test('containers (1.4): tools go in unworn, air is refused, a broken block takes nothing', async () => {
  const r = await loadMod('con14b', withApi('con14b'), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.con14b, w = flat();
  fakeGame({ world: w });
  w.setBlock(1, FY, 1, B.CHEST);
  const chest = api.world.container(1, FY, 1);
  assert.equal(chest.add('PICK_WOOD', 2), 0);
  const picks = chest.slots().filter(Boolean);
  assert.equal(picks.length, 2, 'a tool does not stack');
  assert.ok(picks.every((s) => s.id === I.PICK_WOOD && s.count === 1 && s.durability > 0), JSON.stringify(picks));
  assert.throws(() => chest.add('AIR', 1), /con14b: world\.container\.add: not an item/);
  w.setBlock(1, FY, 1, B.STONE);
  assert.equal(chest.add('COAL', 5), 5, 'nothing fits once the chest is gone');
  assert.equal(chest.take('PICK_WOOD', 1), 0);
  assert.deepEqual(chest.slots(), []);
  w.setBlock(1, FY, 1, B.CHEST);
  assert.equal(chest.add('COAL', 5), 5, 'nor in a new chest in its place');
});

test('a mod\'s storage survives a session without the mod (1.4)', async () => {
  const r = await loadMod('away14', withApi('away14', `api.blocks.register('crate', { texture: '#886646', storage: true });`), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.away14, crate = api.id('away14:crate');
  const w = flat();
  fakeGame({ world: w });
  w.setBlock(6, FY, 6, crate);
  w.dataAt(6, FY, 6).slots[0] = { id: I.COAL, count: 9 };
  api.blocks.memory(6, FY, 6).set({ n: 1 });
  const mods = Object.fromEntries([...w.mods].map(([k, m]) => [k, [...m]]));
  const tiles = JSON.parse(JSON.stringify(w.data.serialize()));
  // Without the mod: its block id is not registered. Saved again untouched.
  const def = BLOCKS[crate];
  BLOCKS[crate] = BLOCKS[B.AIR];
  try {
    const w2 = new World(5, mods, { type: 'flat' }, tiles);
    assert.equal(w2.data.get(6, FY, 6), undefined);
    assert.deepEqual(JSON.parse(JSON.stringify(w2.data.serialize())), tiles);
    var tiles2 = JSON.parse(JSON.stringify(w2.data.serialize()));
  } finally { BLOCKS[crate] = def; }
  // With the mod back: the items and the memory are there.
  const w3 = new World(5, mods, { type: 'flat' }, tiles2);
  assert.deepEqual(w3.data.get(6, FY, 6).slots[0], { id: I.COAL, count: 9 });
  assert.deepEqual(w3.data.get(6, FY, 6).mem, { n: 1 });
});

test('a HUD panel (1.4): checked, one per mod', async () => {
  const r = await loadMod('pan14', withApi('pan14'), NEW);
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.pan14, made = [];
  fakeGame({ panel: (...a) => { made.push(a); return { canvas: {}, text() {}, show() {} }; } });
  assert.throws(() => api.ui.panel({ corner: 'middle', width: 64, height: 64 }), /pan14: ui\.panel: corner must be top-left, top-right, bottom-left or bottom-right/);
  assert.throws(() => api.ui.panel({ corner: 'top-right', width: 300, height: 64 }), /pan14: ui\.panel\.width: must be a whole number from 16 to 256/);
  const p = api.ui.panel({ corner: 'top-right', width: 128, height: 96 });
  assert.deepEqual(made, [['pan14', 'top-right', 128, 96]]);
  assert.equal(typeof p.text, 'function');
  assert.throws(() => api.ui.panel({ corner: 'top-left', width: 64, height: 64 }), /pan14: ui\.panel: a mod has one panel/);
});

import { MOD_KEYS, pressModKey } from '../../src/modding.js';

test('mod keys (1.4): registered while loading, checked, a failing one disabled', async () => {
  const r = await loadMod('key14', withApi('key14', `
    api.keys.register('Toggle map', 'KeyM', () => { globalThis.__pressed = (globalThis.__pressed || 0) + 1; });
    api.keys.register('Broken', '', () => { throw new Error('boom'); });`), NEW);
  assert.equal(r.ok, true, r.error);
  const mine = MOD_KEYS.filter((k) => k.modId === 'key14');
  assert.deepEqual(mine.map((k) => [k.id, k.label, k.defaultKey]), [['key14:Toggle map', 'Toggle map', 'KeyM'], ['key14:Broken', 'Broken', '']]);
  pressModKey(mine[0]); pressModKey(mine[0]);
  assert.equal(globalThis.__pressed, 2);
  const err = console.error; console.error = () => {};
  try { pressModKey(mine[1]); pressModKey(mine[1]); } finally { console.error = err; }
  assert.equal(mine[1].dead, true);
  const api = globalThis.__api.key14;
  assert.throws(() => api.keys.register('Late', 'KeyL', () => {}), /key14: keys: register while the mod loads/);
  for (const [args, msg] of [[['', 'KeyM', () => {}], /name must be 1 to 40 characters/], [['x', 5, () => {}], /defaultKey must be/], [['x', 'KeyX', 1], /fn must be a function/]]) {
    const bad = await loadMod(`key14_${msg.source.length}`, withApi(`key14_${msg.source.length}`, `api.keys.register(${args.map((a) => (typeof a === 'function' ? '() => {}' : JSON.stringify(a))).join(', ')});`), NEW);
    assert.match(bad.error, msg);
  }
  const fail = await loadMod('key14f', withApi('key14f', `api.keys.register('k', 'KeyK', () => {}); throw new Error('later');`), NEW);
  assert.equal(fail.ok, false);
  assert.equal(MOD_KEYS.some((k) => k.modId === 'key14f'), false, 'a mod that fails leaves no key');
});

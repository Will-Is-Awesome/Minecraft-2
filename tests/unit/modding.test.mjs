import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, modEntry, fakeGame } from './modhelp.mjs';
import { writtenBefore13, loadMods, connectGame, emit, emitSoon } from '../../src/modding.js';
import { Inventory } from '../../src/items.js';
import { CraftGrid, quickMove, furnaceSlots, slotRefs } from '../../src/screens.js';
import { FUELS } from '../../src/recipes.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { I, ITEMS, creativeItems } from '../../src/items.js';
import { RECIPES, SMELTS, needsTable, isBulk, matchGrid, recipeMatches, smeltResult, fuelTime } from '../../src/recipes.js';
import { EXTRA_ORES } from '../../src/world.js';
import { allAchievements, achievementById, removeModAchievements, viewRows, Tracker } from '../../src/achievements.js';

// A mod's source that hands its api out as globalThis.__api[id], then runs `body`.
const withApi = (id, body = '') => `export default function (api) { (globalThis.__api ||= {})[${JSON.stringify(id)}] = api; ${body} }`;
const oresOf = (id) => EXTRA_ORES.filter((o) => o.mod === id);
const recipesOf = (id) => RECIPES.filter((r) => r.mod === id);

// Nothing a mod registered is left behind.
function leftNothing(id) {
  assert.equal(BLOCKS.some((b) => b && b.mod === id), false, `${id}: a block is left`);
  assert.equal(Object.values(ITEMS).some((it) => it && it.mod === id), false, `${id}: an item is left`);
  assert.equal(recipesOf(id).length, 0, `${id}: a recipe is left`);
  assert.equal(oresOf(id).length, 0, `${id}: an ore is left`);
  assert.equal(SMELTS.some((s) => s.mod === id), false, `${id}: a smelting row is left`);
  assert.equal(creativeItems().some((e) => BLOCKS[e.id]?.mod === id || ITEMS[e.id]?.mod === id), false, `${id}: a creative entry is left`);
}

test('which API a mod was written for', () => {
  for (const modApi of [undefined, '^1.0.0', '^1.1.0', '^1.2.0', '>=1.0.0', '', 42]) {
    assert.equal(writtenBefore13(modApi === undefined ? {} : { modApi }), true, String(modApi));
  }
  for (const modApi of ['^1.3.0', '1.3.0', '>=1.3.0', '^1.4.0', '^2.0.0']) assert.equal(writtenBefore13({ modApi }), false, modApi);
});

for (const [label, modApi] of [['^1.2.0', '^1.2.0'], ['none', null]]) {
  test(`an older mod keeps its meanings (modApi ${label})`, async () => {
    const id = label === 'none' ? 'old_none' : 'old_12';
    const r = await loadMod(id, withApi(id, `
      api.blocks.register('hard', { name: 'Hard', texture: '#445566', tool: 'pickaxe', tier: 3 });
      api.items.register('pick', { name: 'Pick', texture: '#778899', tool: { type: 'pickaxe', tier: 3 } });
      api.worldgen.addOre({ block: '${id}:hard', minY: 4, maxY: 40 });
      api.worldgen.addOre({ block: '${id}:hard', maxY: 500 });
      api.worldgen.addOre({ block: '${id}:hard' });
      api.recipes.add({ output: ['${id}:hard', 1], inputs: [['STONE', 4]] });
      api.recipes.add({ output: ['${id}:hard', 2], inputs: [['STONE', 5]] });
      api.recipes.add({ output: ['${id}:hard', 3], inputs: [['STONE', 12]] });
    `), { modApi });
    assert.equal(r.ok, true, r.error);
    const api = globalThis.__api[id];
    assert.equal(BLOCKS[api.id(`${id}:hard`)].tier, 6);
    assert.equal(ITEMS[api.id(`${id}:pick`)].tool.tier, 6);
    assert.deepEqual(oresOf(id).map((o) => [o.minY, o.maxY]), [[148, 184], [148, 271], [148, 208]]);
    const [four, five, twelve] = recipesOf(id);
    assert.equal(four.pattern, undefined);
    assert.equal(needsTable(four), false);
    assert.equal(needsTable(five), true);
    assert.equal(isBulk(twelve), true);
  });
}

test('a 1.3 mod is read as written', async () => {
  const r = await loadMod('new13', withApi('new13', `
    api.blocks.register('three', { name: 'Three', texture: '#445566', tool: 'pickaxe', tier: 3 });
    api.blocks.register('seven', { name: 'Seven', texture: '#445567', tool: 'pickaxe', tier: 7 });
    api.items.register('pick', { name: 'Pick', texture: '#778899', tool: { type: 'pickaxe', tier: 3 } });
    api.items.register('best', { name: 'Best', texture: '#77889a', tool: { type: 'pickaxe', tier: 7 } });
    api.worldgen.addOre({ block: 'new13:three', minY: 150, maxY: 190 });
  `));
  assert.equal(r.ok, true, r.error);
  const api = globalThis.__api.new13;
  assert.equal(BLOCKS[api.id('new13:three')].tier, 3);
  assert.equal(BLOCKS[api.id('new13:seven')].tier, 7);
  assert.equal(ITEMS[api.id('new13:pick')].tool.tier, 3);
  assert.equal(ITEMS[api.id('new13:best')].tool.tier, 7);
  assert.deepEqual(oresOf('new13').map((o) => [o.minY, o.maxY]), [[150, 190]]);

  const bad = await loadMod('bad_tier', `export default (api) => { api.blocks.register('rock', { texture: '#123456', tier: 9 }); }`);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'bad_tier: blocks.rock.tier: must be a whole number from 0 to 7');
  const badTool = await loadMod('bad_tool', `export default (api) => { api.items.register('pick', { texture: '#123456', tool: { type: 'pickaxe', tier: 0 } }); }`);
  assert.equal(badTool.error, 'bad_tool: items.pick.tool.tier: must be a whole number from 1 to 7');
  const low = await loadMod('bad_low', `export default (api) => { api.worldgen.addOre({ block: 'STONE', minY: 0 }); }`);
  assert.equal(low.error, 'bad_low: ores[0].minY: must be a whole number from 1 to 495');
  const flip = await loadMod('bad_flip', `export default (api) => {
    api.worldgen.addOre({ block: 'STONE', minY: 150, maxY: 190 });
    api.worldgen.addOre({ block: 'STONE', minY: 200, maxY: 100 });
  }`);
  assert.equal(flip.ok, false);
  assert.match(flip.error, /^bad_flip: ores\[1\]\.minY: /);
  const unknown = await loadMod('bad_ref', `export default (api) => { api.worldgen.addOre({ block: 'nope' }); }`);
  assert.equal(unknown.error, 'bad_ref: ores[0].block: Unknown block/item "nope"');
  const noItem = await loadMod('bad_num', `export default (api) => { api.worldgen.addOre({ block: 999999 }); }`);
  assert.equal(noItem.error, 'bad_num: ores[0].block: no such block or item');
  for (const id of ['bad_tier', 'bad_tool', 'bad_low', 'bad_flip', 'bad_ref', 'bad_num']) leftNothing(id);
});

test('a mod that fails leaves nothing', async () => {
  const boom = `export default (api) => {
    api.blocks.register('rock', { name: 'Rock', texture: '#333333' });
    api.items.register('gem', { name: 'Gem', texture: '#444444' });
    api.recipes.add({ output: ['boom:gem', 1], inputs: [['boom:rock', 1]] });
    api.worldgen.addOre({ block: 'boom:rock' });
    throw new Error('boom');
  }`;
  const after = `export default (api) => { api.blocks.register('rock', { name: 'Rock', texture: '#333334' }); }`;
  const loaded = await loadMods([modEntry('boom', boom), modEntry('after_boom', after)]);
  const [a, b] = loaded.slice(-2);
  assert.equal(a.ok, false);
  assert.equal(a.error, 'boom');
  leftNothing('boom');
  assert.equal(b.ok, true, b.error);

  // A 1.3 ore that fails rolls back the same way.
  const ore = await loadMod('boom_ore', `export default (api) => {
    api.blocks.register('rock', { name: 'Rock', texture: '#333335' });
    api.items.register('gem', { name: 'Gem', texture: '#444445' });
    api.worldgen.addOre({ block: 'boom_ore:rock', minY: 0 });
  }`);
  assert.equal(ore.ok, false);
  leftNothing('boom_ore');

  // A late step that fails after the mod's recipe was added takes the recipe away too.
  const late = await loadMod('boom_late', `export default (api) => {
    api.items.register('gem', { name: 'Gem', texture: '#444446' });
    api.recipes.add({ output: ['boom_late:gem', 1], inputs: [['STONE', 1]] });
    api.worldgen.addOre({ block: 'boom_late:missing' });
  }`);
  assert.equal(late.ok, false);
  leftNothing('boom_late');
});

test('the api says 1.3.0', async () => {
  const r = await loadMod('says', withApi('says'));
  assert.equal(r.ok, true, r.error);
  assert.equal(globalThis.__api.says.apiVersion, '1.3.0');
});

test('world facts', async () => {
  connectGame(null);
  const r = await loadMod('facts', withApi('facts'));
  assert.equal(r.ok, true, r.error);
  const { world } = globalThis.__api.facts;
  assert.equal(world.height, 512);
  fakeGame({ world: { sea: 100, terrain: { under: () => 2 } } });
  assert.equal(world.seaLevel, 100);
  assert.equal(world.underBiome(0, 0, 0), 'mossy_hollows');
  fakeGame({ world: { sea: 100, terrain: { under: () => 0 } } });
  assert.equal(world.underBiome(0, 0, 0), null);
  try { world.height = 1; } catch { /* a getter: strict code throws */ }
  assert.equal(world.height, 512);
  connectGame(null);
});

test('biomes', async () => {
  const r = await loadMod('biomes_t', withApi('biomes_t'));
  assert.equal(r.ok, true, r.error);
  const { biomes } = globalThis.__api.biomes_t;
  assert.equal(biomes.keys.length, 31);
  assert.deepEqual(biomes.keys.slice(0, 2), ['ocean', 'plains']);
  assert.ok(Object.isFrozen(biomes.keys));
  assert.deepEqual([...biomes.underground], ['crystal_caverns', 'mossy_hollows', 'ember_depths']);
  assert.ok(Object.isFrozen(biomes.underground));
  assert.deepEqual(biomes.info('desert'), { key: 'desert', name: 'Desert', id: 6, underground: false, precipitation: 'none', spawnable: false });
  assert.deepEqual(biomes.info('ember_depths'), { key: 'ember_depths', name: 'Ember Depths', id: 3, underground: true });
  assert.equal(biomes.info('Desert'), null);
  assert.equal(biomes.info('nowhere'), null);
  assert.equal(biomes.info(7), null);
});

// ---------- Task 3: shaped recipes, smelting and fuels ----------
const smeltsOf = (id) => SMELTS.filter((s) => s.mod === id);
const dropSmelts = (id) => { for (let i = SMELTS.length - 1; i >= 0; i--) if (SMELTS[i].mod === id) SMELTS.splice(i, 1); };
// Run `fn` with console.warn captured; returns the warnings as strings.
async function warnings(fn) {
  const seen = [], warn = console.warn;
  console.warn = (...a) => seen.push(a.join(' '));
  try { await fn(); } finally { console.warn = warn; }
  return seen;
}

test('a shaped recipe matches its pattern', async () => {
  const r = await loadMod('gear', withApi('gear', `
    api.items.register('gear', { name: 'Gear', texture: '#888888' });
    api.recipes.add({ output: ['gear:gear', 2], pattern: ['I ', 'II'], key: { I: 'IRON_INGOT' } });
    api.recipes.add({ output: 'gear:gear', pattern: ['III'], key: { I: 'IRON_INGOT' } });
    api.recipes.add({ output: ['gear:gear', 1], pattern: ['LL'], key: { L: ['LOG', 'BIRCH_LOG'] } });
  `));
  assert.equal(r.ok, true, r.error);
  const gear = globalThis.__api.gear.id('gear:gear');
  const [l, wide, logs] = recipesOf('gear');
  assert.deepEqual(l.out, [gear, 2]);
  assert.deepEqual(l.in, [[I.IRON_INGOT, 3]]);
  assert.deepEqual(l.pattern, ['I ', 'II']);
  assert.equal(needsTable(l), false);
  const grid = (at, id = I.IRON_INGOT) => [0, 1, 2, 3].map((i) => (at.includes(i) ? id : null));
  assert.equal(matchGrid(grid([0, 2, 3]), 2), l);
  assert.equal(matchGrid(grid([1, 2, 3]), 2), l);
  assert.notEqual(matchGrid(grid([0, 1, 2, 3]), 2), l);
  assert.equal(recipeMatches(l, grid([0, 1, 2, 3]), 2), false);
  assert.deepEqual(wide.out, [gear, 1]);
  assert.equal(needsTable(wide), true);
  assert.deepEqual(logs.key.L, { any: [B.LOG, B.BIRCH_LOG], label: 'any of 2' });
  for (const id of [B.LOG, B.BIRCH_LOG]) assert.equal(recipeMatches(logs, [id, id, null, null], 2), true);
  assert.equal(recipeMatches(logs, [B.LOG, B.BIRCH_LOG, null, null], 2), true);
  assert.equal(recipeMatches(logs, [B.STONE, B.LOG, null, null], 2), false);
});

test('a shaped recipe that is wrong is refused', async () => {
  const I1 = "{ I: 'IRON_INGOT' }";
  const cases = [
    [`pattern: [], key: ${I1}`, 'm: recipes[0].pattern: must be 1 to 3 rows'],
    [`pattern: ['I', 'I', 'I', 'I'], key: ${I1}`, 'm: recipes[0].pattern: must be 1 to 3 rows'],
    [`pattern: ['IIII'], key: ${I1}`, 'm: recipes[0].pattern: a row must be 1 to 3 characters'],
    [`pattern: ['I', ''], key: ${I1}`, 'm: recipes[0].pattern: a row must be 1 to 3 characters'],
    [`pattern: [' I', ' I'], key: ${I1}`, 'm: recipes[0].pattern: the first column is empty'],
    [`pattern: ['I ', 'I '], key: ${I1}`, 'm: recipes[0].pattern: the last column is empty'],
    [`pattern: ['  ', 'II'], key: ${I1}`, 'm: recipes[0].pattern: the first row is empty'],
    [`pattern: ['II', '  '], key: ${I1}`, 'm: recipes[0].pattern: the last row is empty'],
    [`pattern: ['IX'], key: ${I1}`, 'm: recipes[0].key.X: missing'],
    [`pattern: ['I'], key: { I: 'IRON_INGOT', Q: 'STONE' }`, 'm: recipes[0].key.Q: not used in the pattern'],
    [`pattern: ['I'], key: { I: 'IRON_INGOT', QQ: 'STONE' }`, 'm: recipes[0].key.QQ: must be one character other than a space'],
    [`pattern: ['I'], key: { I: 'nope' }`, 'm: recipes[0].key.I: Unknown block/item "nope"'],
    [`pattern: ['I'], key: { I: ['STONE', 'nope'] }`, 'm: recipes[0].key.I[1]: Unknown block/item "nope"'],
    [`pattern: ['I'], key: { I: [] }`, 'm: recipes[0].key.I: must be a name or a list of names'],
    [`pattern: ['I'], key: 'I'`, 'm: recipes[0].key: must be an object of characters and names'],
  ];
  for (const [i, [body, error]] of cases.entries()) {
    const r = await loadMod('m', `export default (api) => { /* ${i} */ api.recipes.add({ output: ['STONE', 1], ${body} }); }`);
    assert.equal(r.ok, false, body);
    assert.equal(r.error, error, body);
    leftNothing('m');
  }
  const outs = [
    ["['STONE', 65]", 'm: recipes[0].output: must be a whole number from 1 to 64'],
    ["['STONE', 1.5]", 'm: recipes[0].output: must be a whole number from 1 to 64'],
    ['undefined', 'm: recipes[0].output: must be a name or [name, count]'],
    ["'nope'", 'm: recipes[0].output: Unknown block/item "nope"'],
  ];
  for (const [out, error] of outs) {
    const r = await loadMod('m', `export default (api) => { api.recipes.add({ output: ${out}, pattern: ['I'], key: { I: 'IRON_INGOT' } }); }`);
    assert.equal(r.error, error, out);
    leftNothing('m');
  }
  // n counts the mod's calls of either form.
  const second = await loadMod('m', `export default (api) => {
    api.recipes.add({ output: ['STONE', 1], inputs: [['DIRT', 1]] });
    api.recipes.add({ output: ['STONE', 1], pattern: ['I'], key: { I: 'IRON_INGOT', Q: 'nope' } });
  }`);
  assert.equal(second.error, 'm: recipes[1].key.Q: not used in the pattern');
  leftNothing('m');
});

test('an old recipe with no inputs says so', async () => {
  const cases = [
    ["{ output: ['STONE', 1] }", 'm: recipes[0].inputs: must be a list of [name, count]'],
    ["{ output: ['STONE', 1], inputs: [['DIRT', 1], 'DIRT'] }", 'm: recipes[0].inputs[1]: must be [name, count]'],
    ["{ output: ['STONE', 1], inputs: [['nope', 1]] }", 'm: recipes[0].inputs[0]: Unknown block/item "nope"'],
    ["{ inputs: [['DIRT', 1]] }", 'm: recipes[0].output: must be a name or [name, count]'],
  ];
  for (const [recipe, error] of cases) {
    const r = await loadMod('m', `export default (api) => { api.recipes.add(${recipe}); }`, { modApi: null });
    assert.equal(r.ok, false, recipe);
    assert.equal(r.error, error, recipe);
    leftNothing('m');
  }
  // Counts keep their old leniency.
  const r = await loadMod('lenient', withApi('lenient', `
    api.recipes.add({ output: ['STONE', 0], inputs: [['DIRT', '2'], ['SAND', 0]] });
    api.recipes.add({ output: 'STONE', inputs: [['DIRT', 3]] });
  `), { modApi: '^1.2.0' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(recipesOf('lenient').map((x) => [x.out, x.in]), [[[B.STONE, 1], [[B.DIRT, 2], [B.SAND, 1]]], [[B.STONE, 1], [[B.DIRT, 3]]]]);
});

test('smelting', async () => {
  const r = await loadMod('grit', withApi('grit', `
    api.items.register('grit', { name: 'Grit', texture: '#999988' });
    api.recipes.addSmelting({ input: 'GRAVEL', output: ['grit:grit', 2] });
  `));
  assert.equal(r.ok, true, r.error);
  const grit = globalThis.__api.grit.id('grit:grit');
  assert.deepEqual(smeltResult(B.GRAVEL), [grit, 2]);
  assert.deepEqual(smeltsOf('grit'), [{ in: B.GRAVEL, out: [grit, 2], mod: 'grit' }]);
  dropSmelts('grit');

  const both = await loadMod('grit2', `export default (api) => { api.recipes.addSmelting({ input: ['GRAVEL', 'ASH'], output: 'STONE' }); }`);
  assert.equal(both.ok, true, both.error);
  assert.deepEqual(smeltResult(B.GRAVEL), [B.STONE, 1]);
  assert.deepEqual(smeltResult(B.ASH), [B.STONE, 1]);
  dropSmelts('grit2');

  let sand;
  const warned = await warnings(async () => {
    sand = await loadMod('sand2', `export default (api) => { api.recipes.addSmelting({ input: 'SAND', output: 'STONE' }); }`);
  });
  assert.equal(sand.ok, true, sand.error);
  assert.deepEqual(smeltResult(B.SAND), [B.GLASS, 1]);
  assert.equal(smeltsOf('sand2').length, 0);
  assert.equal(warned.length, 1);
  assert.equal(warned[0], '[sand2] smelting[0]: Sand already smelts into Glass; skipped');

  const zero = await loadMod('m', `export default (api) => { api.recipes.addSmelting({ input: 'GRAVEL', output: ['STONE', 0] }); }`);
  assert.equal(zero.ok, false);
  assert.match(zero.error, /^m: smelting\[0\]\.output: /);
  const big = await loadMod('m', `export default (api) => { api.recipes.addSmelting({ input: 'GRAVEL', output: ['LAVA_BUCKET', 2] }); }`);
  assert.equal(big.error, 'm: smelting[0].output: must be a whole number from 1 to 1');
  const noIn = await loadMod('m', `export default (api) => { api.recipes.addSmelting({ output: 'STONE' }); }`);
  assert.equal(noIn.error, 'm: smelting[0].input: must be a name or a list of names');
  const badIn = await loadMod('m', `export default (api) => { api.recipes.addSmelting({ input: ['GRAVEL', 'nope'], output: 'STONE' }); }`);
  assert.equal(badIn.error, 'm: smelting[0].input[1]: Unknown block/item "nope"');
  assert.equal(smeltResult(B.GRAVEL), null);
});

test('fuels', async () => {
  const r = await loadMod('fuel', withApi('fuel', `
    api.items.register('grit', { name: 'Grit', texture: '#999989' });
    api.recipes.addFuel({ item: 'fuel:grit', seconds: 30 });
  `));
  assert.equal(r.ok, true, r.error);
  assert.equal(fuelTime(globalThis.__api.fuel.id('fuel:grit')), 30);

  let coal;
  const warned = await warnings(async () => {
    coal = await loadMod('coal2', `export default (api) => { api.recipes.addFuel({ item: 'COAL', seconds: 1 }); }`);
  });
  assert.equal(coal.ok, true, coal.error);
  assert.equal(fuelTime(I.COAL), 64);
  assert.deepEqual(warned, ['[coal2] fuels[0]: Coal is already a fuel; skipped']);

  for (const s of ['0', '2.5', "'9'", '3201', 'undefined']) {
    const bad = await loadMod('m', `export default (api) => { api.recipes.addFuel({ item: 'GRAVEL', seconds: ${s} }); }`);
    assert.equal(bad.error, 'm: fuels[0].seconds: must be a whole number from 1 to 3200', s);
  }
  const badItem = await loadMod('m', `export default (api) => { api.recipes.addFuel({ item: 'nope', seconds: 5 }); }`);
  assert.equal(badItem.error, 'm: fuels[0].item: Unknown block/item "nope"');
  assert.equal(fuelTime(B.GRAVEL), 0);
});

test('content.json carries all three', async () => {
  const r = await loadMod('cj', undefined, {
    content: {
      items: { dust: { name: 'Dust', texture: '#aaaa99' } },
      recipes: [{ output: ['cj:dust', 3], pattern: ['S', 'S'], key: { S: 'SAND' } }, { output: ['cj:dust', 1], inputs: [['RED_SAND', 1]] }],
      smelting: [{ input: 'cj:dust', output: 'GLASS' }],
      fuels: [{ item: 'cj:dust', seconds: 4 }],
    },
  });
  assert.equal(r.ok, true, r.error);
  const dust = globalThis.__api?.cj?.id('cj:dust') ?? recipesOf('cj')[0].out[0];
  const [s, loose] = recipesOf('cj');
  assert.deepEqual(s.pattern, ['S', 'S']);
  assert.deepEqual(s.in, [[B.SAND, 2]]);
  assert.equal(loose.pattern, undefined);
  assert.deepEqual(smeltResult(dust), [B.GLASS, 1]);
  assert.equal(fuelTime(dust), 4);
});

test('a failing mod\'s furnace entries go', async () => {
  const r = await loadMod('furn', `export default (api) => {
    api.items.register('ember', { name: 'Ember', texture: '#aa4411' });
    api.recipes.addSmelting({ input: 'MOSS', output: 'furn:ember' });
    api.recipes.addFuel({ item: 'MOSS', seconds: 9 });
    api.recipes.add({ output: 'furn:ember', pattern: ['M'], key: { M: 'MOSS' } });
    throw new Error('furnace boom');
  }`);
  assert.equal(r.ok, false);
  assert.equal(smeltResult(B.MOSS), null);
  assert.equal(fuelTime(B.MOSS), 0);
  leftNothing('furn');
  // Failing in a late step, after the rows went in, takes them out too.
  const late = await loadMod('furn_late', `export default (api) => {
    api.recipes.addSmelting({ input: 'MOSS', output: 'STONE' });
    api.recipes.addFuel({ item: 'MOSS', seconds: 9 });
    api.recipes.addFuel({ item: 'furn_late:missing', seconds: 9 });
  }`);
  assert.equal(late.ok, false);
  assert.equal(smeltResult(B.MOSS), null);
  assert.equal(fuelTime(B.MOSS), 0);
  assert.equal(smeltsOf('furn_late').length, 0);
});

// ---------- Task 4: slabs, stairs, armor, hoes and crops ----------
const t4 = await (async () => {
  const blocks = await import('../../src/blocks.js');
  const items = await import('../../src/items.js');
  return {
    ...blocks, ...items,
    tickCrop: (await import('../../src/farming.js')).tickCrop,
    armorPoints: (await import('../../src/armor.js')).armorPoints,
    blockDefsForMesher: (await import('../../src/mesher.js')).blockDefsForMesher,
  };
})();
const apiOf = (id) => globalThis.__api[id];

test('a mod slab', async () => {
  const r = await loadMod('ms', withApi('ms', `api.blocks.register('step', { shape: 'slab', texture: '#888888', hardness: 2, tool: 'pickaxe' });`));
  assert.equal(r.ok, true, r.error);
  t4.refreshBlockTables();
  const api = apiOf('ms');
  const bottom = api.id('ms:step'), top = api.id('ms:step~top');
  assert.notEqual(bottom, top);
  const b = BLOCKS[bottom], t = BLOCKS[top];
  assert.equal(b.shape, 'slab'); assert.equal(b.half, 'bottom');
  assert.equal(t.shape, 'slab'); assert.equal(t.half, 'top');
  assert.equal(b.opaque, false); assert.equal(b.solid, true); assert.equal(b.lightOp, 15); assert.equal(b.replaceable, false);
  assert.equal(b.hardness, 2); assert.equal(t.hardness, 2); assert.equal(t.tool, 'pickaxe');
  assert.equal(b.key, 'ms:step'); assert.equal(t.key, 'ms:step~top'); assert.equal(t.mod, 'ms');
  assert.deepEqual(b.slabs, { bottom, top }); assert.equal(t.slabs, b.slabs);
  assert.equal(t.drop, bottom); assert.equal(t.item, bottom); assert.equal(t.creative, false);
  assert.equal(t4.pickItem(top, true), bottom);
  assert.deepEqual(t4.blockDrops(top), [[bottom, 1]]);
  assert.equal(t4.blockBoxes(bottom), t4.blockBoxes(B.STONE_SLAB));
  assert.equal(t4.blockBoxes(top), t4.blockBoxes(B.STONE_SLAB_TOP));
  assert.equal(b.base, undefined); assert.equal(t.base, undefined);
  const palette = creativeItems().map((e) => e.id);
  assert.ok(palette.includes(bottom)); assert.ok(!palette.includes(top));
  fakeGame();
  assert.equal(api.world.nameOf(top), 'ms:step~top');
  const defs = t4.blockDefsForMesher();
  assert.ok(defs.shapeSet[bottom] > 0 && defs.shapeSet[top] > 0);
  assert.notEqual(defs.shapeSet[bottom], defs.shapeSet[top]);
});

test('a slab that names its full block', async () => {
  const r = await loadMod('sf', withApi('sf', `
    api.blocks.register('step', { shape: 'slab', texture: '#777777', full: 'sf:rock' });
    api.blocks.register('rock', { texture: '#777777' });`));
  assert.equal(r.ok, true, r.error);
  const api = apiOf('sf'), rock = api.id('sf:rock');
  assert.equal(BLOCKS[api.id('sf:step')].base, rock);
  assert.equal(BLOCKS[api.id('sf:step~top')].base, rock);
  for (const [i, full, error] of [[0, "'TORCH'", 'm: blocks.step.full: must be a full cube block'],
    [1, "'m:step'", 'm: blocks.step.full: must be a full cube block'],
    [2, "'IRON_INGOT'", 'm: blocks.step.full: must be a full cube block'],
    [3, "'nope'", 'm: blocks.step.full: Unknown block/item "nope"']]) {
    const bad = await loadMod('m', `export default (api) => { /* ${i} */ api.blocks.register('step', { shape: 'slab', full: ${full} }); }`);
    assert.equal(bad.ok, false, full);
    assert.equal(bad.error, error, full);
    leftNothing('m');
  }
  const stairs = await loadMod('m', `export default (api) => { api.blocks.register('st', { shape: 'stairs', full: 'STONE' }); }`);
  assert.equal(stairs.error, 'm: blocks.st.full: only slabs have a full block');
  leftNothing('m');
});

test('mod stairs', async () => {
  const r = await loadMod('mst', withApi('mst', `api.blocks.register('flight', { shape: 'stairs', textures: { top: '#aa8855', side: '#996644' } });`));
  assert.equal(r.ok, true, r.error);
  t4.refreshBlockTables();
  const api = apiOf('mst');
  const first = r.ok && api.id('mst:flight');
  const ids = { n: first, e: api.id('mst:flight~e'), s: api.id('mst:flight~s'), w: api.id('mst:flight~w') };
  assert.equal(new Set(Object.values(ids)).size, 4);
  for (const f of ['n', 'e', 's', 'w']) {
    const d = BLOCKS[ids[f]];
    assert.equal(d.shape, 'stairs'); assert.equal(d.facing, f);
    assert.equal(d.stairs, BLOCKS[first].stairs);
    assert.equal(t4.blockBoxes(ids[f]), t4.blockBoxes(B[`STONE_STAIRS_${f.toUpperCase()}`]));
    assert.equal(d.key, f === 'n' ? 'mst:flight' : `mst:flight~${f}`);
    if (f !== 'n') { assert.equal(d.drop, first); assert.equal(d.item, first); assert.equal(d.creative, false); }
  }
  assert.deepEqual(BLOCKS[first].stairs, ids);
  assert.equal(BLOCKS[first].drop, undefined);
  // `drops` applies to every form.
  const d = await loadMod('mst2', withApi('mst2', `api.blocks.register('fl', { shape: 'stairs', drops: 'COBBLE' });`));
  assert.equal(d.ok, true, d.error);
  for (const k of ['fl', 'fl~e', 'fl~s', 'fl~w']) assert.equal(BLOCKS[apiOf('mst2').id(`mst2:${k}`)].drop, B.COBBLE, k);
});

test('slabs and stairs cannot be transparent; other shapes are refused', async () => {
  for (const shape of ['slab', 'stairs']) {
    const r = await loadMod('m', `export default (api) => { api.blocks.register('x', { shape: '${shape}', transparent: true }); }`);
    assert.equal(r.error, 'm: blocks.x.transparent: slabs and stairs cannot be transparent');
    leftNothing('m');
  }
  const r = await loadMod('m', `export default (api) => { api.blocks.register('x', { shape: 'door' }); }`);
  assert.equal(r.error, 'm: blocks.x.shape: must be cube, cross, slab or stairs');
  leftNothing('m');
});

test('mod armor', async () => {
  const r = await loadMod('ma', withApi('ma', `
    api.items.register('vest', { name: 'Vest', texture: '#556677', armor: { slot: 'chestplate', points: 4, durability: 120 } });
    api.items.register('cap', { texture: '#556678', armor: { slot: 'helmet', points: 1, durability: 1 } });
    api.items.register('plain', { texture: '#556679' });`));
  assert.equal(r.ok, true, r.error);
  const api = apiOf('ma'), id = api.id('ma:vest');
  assert.equal(t4.isArmorFor(id, 1), true);
  assert.equal(t4.isArmorFor(id, 0), false);
  assert.equal(t4.maxDur(id), 120);
  assert.equal(t4.armorPoints([null, { id, count: 1 }, null, null]), 4);
  assert.equal(ITEMS[id].stack, 1);
  assert.equal(ITEMS[id].category, 'tools');
  assert.deepEqual(ITEMS[id].armor, { slot: 1, points: 4, dur: 120 });
  assert.deepEqual(api.items.info(id).armor, { slot: 'chestplate', points: 4, durability: 120 });
  assert.deepEqual(api.items.info('ma:cap').armor, { slot: 'helmet', points: 1, durability: 1 });
  assert.equal(api.items.info('ma:plain').armor, null);
  assert.equal(api.items.info('STONE').armor, null);
  const cases = [
    ["{ slot: 'hat', points: 4, durability: 120 }", 'm: items.k.armor.slot: must be helmet, chestplate, leggings or boots'],
    ["{ slot: 'boots', points: 0, durability: 120 }", 'm: items.k.armor.points: must be a whole number from 1 to 10'],
    ["{ slot: 'boots', points: 11, durability: 120 }", 'm: items.k.armor.points: must be a whole number from 1 to 10'],
    ["{ slot: 'boots', points: 2, durability: 0 }", 'm: items.k.armor.durability: must be a whole number from 1 to 10000'],
    ["{ slot: 'boots', points: 2, durability: 10001 }", 'm: items.k.armor.durability: must be a whole number from 1 to 10000'],
    ["{ slot: 'boots', points: 2 }", 'm: items.k.armor.durability: must be a whole number from 1 to 10000'],
    ["'boots'", 'm: items.k.armor: must be { slot, points, durability }'],
    ["{ slot: 'boots', points: 2, durability: 9 }, tool: { type: 'sword' }", 'm: items.k.armor: an item cannot be both armor and a tool'],
  ];
  for (const [armor, error] of cases) {
    const bad = await loadMod('m', `export default (api) => { api.items.register('k', { armor: ${armor} }); }`);
    assert.equal(bad.ok, false, armor);
    assert.equal(bad.error, error, armor);
    leftNothing('m');
  }
});

test('a mod hoe', async () => {
  const r = await loadMod('mh', withApi('mh', `api.items.register('hoe', { texture: '#887766', tool: { type: 'hoe', tier: 3 } });`));
  assert.equal(r.ok, true, r.error);
  const id = apiOf('mh').id('mh:hoe');
  assert.equal(ITEMS[id].tool.type, 'hoe');
  assert.equal(ITEMS[id].tool.tier, 3);
  assert.equal(apiOf('mh').items.info(id).tool.type, 'hoe');
  const bad = await loadMod('m', `export default (api) => { api.items.register('sp', { tool: { type: 'spoon' } }); }`);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /tool\.type must be one of pickaxe, axe, shovel, sword, hoe/);
  leftNothing('m');
  // A block's tool is still one of the four.
  const block = await loadMod('m', `export default (api) => { api.blocks.register('b', { tool: 'hoe' }); }`);
  assert.equal(block.ok, false);
  leftNothing('m');
});

test('a mod crop', async () => {
  const r = await loadMod('cr', withApi('cr', `
    api.items.register('reed_seed', { name: 'Tidereed Seeds', texture: '#335533' });
    api.items.register('fibre', { name: 'Fibre', texture: '#ccddaa' });
    globalThis.__crop = api.crops.register('reed', { name: 'Tidereed', stages: ['#113311', '#226622', '#44aa44'], seed: 'cr:reed_seed', drops: [['cr:fibre', 1, 2], ['cr:reed_seed', 1, 2]] });`));
  assert.equal(r.ok, true, r.error);
  const api = apiOf('cr');
  const s0 = api.id('cr:reed'), s1 = api.id('cr:reed~1'), s2 = api.id('cr:reed~2');
  assert.equal(globalThis.__crop, s0);
  const seed = api.id('cr:reed_seed'), fibre = api.id('cr:fibre');
  assert.equal(BLOCKS[s0].crop.next, s1);
  assert.equal(BLOCKS[s1].crop.next, s2);
  assert.equal(BLOCKS[s2].crop.next, null);
  assert.deepEqual([0, 1, 2].map((i) => BLOCKS[[s0, s1, s2][i]].crop.stage), [0, 1, 2]);
  assert.equal(ITEMS[seed].plants, s0);
  for (const s of [s0, s1, s2]) {
    const d = BLOCKS[s];
    assert.equal(d.item, seed); assert.equal(d.name, 'Tidereed'); assert.equal(d.shape, 'cross');
    assert.equal(d.creative, false); assert.equal(d.support, false); assert.equal(d.replaceable, false);
    assert.equal(typeof d.onRandomTick, 'function'); assert.equal(d.mod, 'cr');
    assert.equal(t4.pickItem(s, true), seed);
  }
  assert.equal(BLOCKS[s1].key, 'cr:reed~1');
  assert.ok(!creativeItems().some((e) => [s0, s1, s2].includes(e.id)));
  assert.deepEqual(t4.blockDrops(s2, () => 0), [[fibre, 1], [seed, 1]]);
  assert.deepEqual(t4.blockDrops(s0, () => 0), [[seed, 1]]);
  assert.deepEqual(t4.blockDrops(s1, () => 0.99), [[seed, 1]]);
  // It grows on wet farmland in light, as the game's crops do.
  const cells = new Map([['0,64,0', s0], ['0,63,0', B.FARMLAND_WET]]);
  const world = {
    getBlock: (x, y, z) => cells.get(`${x},${y},${z}`) ?? B.AIR,
    setBlock: (x, y, z, id) => { cells.set(`${x},${y},${z}`, id); return true; },
    getLight: () => ({ sky: 15, block: 0 }),
  };
  BLOCKS[s0].onRandomTick(world, 0, 64, 0, () => 0);
  assert.equal(cells.get('0,64,0'), s1);
  cells.set('0,64,0', s2);
  t4.tickCrop(world, 0, 64, 0, () => 0);
  assert.equal(cells.get('0,64,0'), s2);
  cells.set('0,64,0', s0);
  t4.tickCrop(world, 0, 64, 0, () => 0);
  assert.equal(cells.get('0,64,0'), s1);
  // youngDrops, and content.json.
  const j = await loadMod('crj', undefined, {
    content: {
      items: { pip: { texture: '#aa2222' } },
      crops: { berry: { stages: ['#112211', '#aa2222'], seed: 'crj:pip', drops: [['crj:pip', 2]], youngDrops: [['STICK', 0, 1]] } },
    },
  });
  assert.equal(j.ok, true, j.error);
  const pip = Object.values(ITEMS).find((it) => it.key === 'crj:pip').id;
  const b0 = ITEMS[pip].plants, b1 = BLOCKS[b0].crop.next;
  assert.equal(BLOCKS[b0].name, 'berry');
  assert.deepEqual(t4.blockDrops(b1, () => 0), [[pip, 2]]);
  assert.deepEqual(t4.blockDrops(b0, () => 0), []);
  assert.deepEqual(t4.blockDrops(b0, () => 0.99), [[I.STICK, 1]]);
});

test('a crop that is wrong is refused', async () => {
  const items = "api.items.register('seed', { texture: '#224422' }); api.items.register('fibre', { texture: '#ddeecc' });";
  const crop = (over) => `api.crops.register('reed', { stages: ['#113311', '#226622'], seed: 'm:seed', drops: [['m:fibre', 1, 2]], ${over} });`;
  const cases = [
    [crop("stages: ['#113311']"), 'm: crops.reed.stages: must be 2 to 8 textures'],
    [crop("stages: Array(9).fill('#113311')"), 'm: crops.reed.stages: must be 2 to 8 textures'],
    [crop("stages: '#113311'"), 'm: crops.reed.stages: must be 2 to 8 textures'],
    [crop("seed: 'WHEAT_SEEDS'"), 'm: crops.reed.seed: must be an item of this mod'],
    [crop("seed: 'm:nope'"), 'm: crops.reed.seed: must be an item of this mod'],
    [crop("seed: 'cr:reed_seed'"), 'm: crops.reed.seed: must be an item of this mod'],
    [`api.blocks.register('rock', {}); ${crop("seed: 'm:rock'")}`, 'm: crops.reed.seed: must be an item of this mod'],
    [`${crop('')} api.crops.register('reed2', { stages: ['#113311', '#226622'], seed: 'm:seed', drops: [['m:fibre', 1, 1]] });`, 'm: crops.reed2.seed: already plants a crop'],
    [crop('drops: []'), 'm: crops.reed.drops: must be a non-empty list of [name, min, max]'],
    [crop('drops: undefined'), 'm: crops.reed.drops: must be a non-empty list of [name, min, max]'],
    [crop("drops: ['m:fibre']"), 'm: crops.reed.drops[0]: must be [name, min, max]'],
    [crop("drops: [['m:fibre', 3, 1]]"), 'm: crops.reed.drops[0].max: must not be below min (3)'],
    [crop("drops: [['m:fibre', 1, 65]]"), 'm: crops.reed.drops[0].max: must be a whole number from 0 to 64'],
    [crop("drops: [['m:fibre', -1]]"), 'm: crops.reed.drops[0].min: must be a whole number from 0 to 64'],
    [crop("drops: [['m:fibre', 1, 1], ['nope', 1, 1]]"), 'm: crops.reed.drops[1]: Unknown block/item "nope"'],
    [crop("youngDrops: [['nope', 1, 1]]"), 'm: crops.reed.youngDrops[0]: Unknown block/item "nope"'],
    [`api.blocks.register('reed', {}); ${crop('')}`, 'm:reed is already registered'],
  ];
  for (const [i, [body, error]] of cases.entries()) {
    const r = await loadMod('m', `export default (api) => { /* ${i} */ ${items} ${body} }`);
    assert.equal(r.ok, false, body);
    assert.equal(r.error, error, body);
    leftNothing('m');
  }
});

test('a failing mod\'s shapes and crops go', async () => {
  const r = await loadMod('fsc', `export default (api) => {
    api.items.register('seed', { texture: '#224422' });
    api.items.register('helm', { texture: '#224423', armor: { slot: 'helmet', points: 2, durability: 50 } });
    api.blocks.register('step', { shape: 'slab', texture: '#555555' });
    api.blocks.register('flight', { shape: 'stairs', texture: '#555555' });
    api.crops.register('reed', { stages: ['#113311', '#226622', '#339933'], seed: 'fsc:seed', drops: [['fsc:seed', 1, 1]] });
    globalThis.__fsc = ['step', 'step~top', 'flight', 'flight~e', 'flight~s', 'flight~w', 'reed', 'reed~1', 'reed~2', 'seed', 'helm'].map((k) => api.id('fsc:' + k));
    throw new Error('shapes boom');
  }`);
  assert.equal(r.ok, false);
  const ids = globalThis.__fsc;
  assert.equal(ids.length, 11);
  for (const id of ids.slice(0, 9)) assert.equal(BLOCKS[id], BLOCKS[B.AIR]);
  for (const id of ids.slice(9)) assert.equal(ITEMS[id], undefined);
  leftNothing('fsc');
  // Failing in a late step (the crop's seed) takes everything out too.
  const late = await loadMod('fsc2', `export default (api) => {
    api.blocks.register('step', { shape: 'slab', texture: '#555555', full: 'fsc2:rock' });
    api.crops.register('reed', { stages: ['#113311', '#226622'], seed: 'fsc2:seed', drops: [['STICK', 1, 1]] });
  }`);
  assert.equal(late.ok, false);
  leftNothing('fsc2');
});

// Achievements (1.3). Real mod ids are 2 to 64 characters, so these mods are 'am', 'ag', ... not 'm'.
test('a mod\'s achievements are listed and counted', async () => {
  try {
    const r = await loadMod('am', withApi('am', `globalThis.__amId = api.achievements.register('pearl', { name: 'Pearl Diver', hint: 'Smelt a pearl.' });`));
    assert.equal(r.ok, true, r.error);
    assert.equal(globalThis.__amId, 'am:pearl');
    const v = viewRows({}, null);
    assert.equal(v.total, 51);
    assert.equal(v.groups.at(-1).title, 'Mods');
    assert.deepEqual(v.groups.at(-1).rows.map((row) => [row.id, row.name, row.text, row.state, row.mod]), [['am:pearl', 'Pearl Diver', 'Smelt a pearl.', 'locked', 'am']]);
    assert.equal(achievementById('am:pearl').hidden, false);
    // content.json: achievements: { key: def }
    const c = await loadMod('am_json', undefined, { content: { achievements: { baron: { name: 'Baron', hint: 'Be one.', hidden: true } } } });
    assert.equal(c.ok, true, c.error);
    assert.equal(achievementById('am_json:baron').hidden, true);
    assert.equal(viewRows({}, null).groups.at(-1).rows[1].state, 'hidden');
  } finally {
    removeModAchievements('am');
    removeModAchievements('am_json');
  }
});

test('grant and has', async () => {
  try {
    const r = await loadMod('ag', withApi('ag', `api.achievements.register('pearl', { name: 'Pearl Diver', hint: 'Smelt a pearl.' });`));
    assert.equal(r.ok, true, r.error);
    await loadMod('other', `export default (api) => { api.achievements.register('x', { name: 'X', hint: 'Other.' }); }`);
    const api = globalThis.__api.ag;
    connectGame(null);
    assert.throws(() => api.achievements.grant('pearl'), /world is not loaded/);
    assert.throws(() => api.achievements.has('pearl'), /world is not loaded/);
    const calls = [], asked = [];
    fakeGame({ grantAchievement: (id) => (calls.push(id), true), hasAchievement: (id) => (asked.push(id), false) });
    assert.equal(api.achievements.grant('pearl'), true);
    assert.equal(api.achievements.grant('ag:pearl'), true);
    assert.deepEqual(calls, ['ag:pearl', 'ag:pearl']);
    assert.equal(api.achievements.has('pearl'), false);
    assert.equal(api.achievements.has('ag:pearl'), false);
    assert.deepEqual(asked, ['ag:pearl', 'ag:pearl']);
    for (const key of ['first_timber', 'other:x', 'nope', 'ag:nope', 'ag:', 'pearl ', 42]) {
      assert.throws(() => api.achievements.grant(key), { message: `ag: achievements: unknown achievement "${key}"` }, String(key));
      assert.throws(() => api.achievements.has(key), { message: `ag: achievements: unknown achievement "${key}"` }, String(key));
    }
    assert.equal(calls.length, 2);
    fakeGame({ grantAchievement: () => false, hasAchievement: () => true });
    assert.equal(api.achievements.grant('pearl'), false);
    assert.equal(api.achievements.has('pearl'), true);
  } finally {
    connectGame(null);
    removeModAchievements('ag');
    removeModAchievements('other');
  }
});

test('wrong ones are refused', async () => {
  const def = (over) => `{ name: 'Pearl Diver', hint: 'Smelt a pearl.', ${over} }`;
  const cases = [
    [`api.achievements.register('pearl', ${def(`name: '${'N'.repeat(41)}'`)});`, 'aw: achievements.pearl.name: must be text of 1 to 40 characters'],
    [`api.achievements.register('pearl', ${def("name: '   '")});`, 'aw: achievements.pearl.name: must be text of 1 to 40 characters'],
    [`api.achievements.register('pearl', ${def('name: 7')});`, 'aw: achievements.pearl.name: must be text of 1 to 40 characters'],
    [`api.achievements.register('pearl', ${def("hint: ''")});`, 'aw: achievements.pearl.hint: must be text of 1 to 80 characters'],
    [`api.achievements.register('pearl', ${def(`hint: '${'H'.repeat(81)}'`)});`, 'aw: achievements.pearl.hint: must be text of 1 to 80 characters'],
    [`api.achievements.register('pearl', ${def("hidden: 'yes'")});`, 'aw: achievements.pearl.hidden: must be true or false'],
    [`api.achievements.register('pearl', null);`, 'aw: achievements.pearl: must be { name, hint, hidden }'],
    [`api.achievements.register('Pearl', ${def('')});`, 'aw: achievements.Pearl: Invalid key (use lowercase letters, digits and _)'],
    [`api.achievements.register('pearl', ${def('')}); api.achievements.register('pearl', ${def('')});`, 'aw: achievements.pearl: already registered'],
    [`for (let i = 0; i < 101; i++) api.achievements.register('a' + i, ${def('')});`, 'aw: achievements.a100: a mod can add at most 100'],
  ];
  for (const [i, [body, error]] of cases.entries()) {
    const r = await loadMod('aw', `export default (api) => { /* ${i} */ ${body} }`);
    assert.equal(r.ok, false, body);
    assert.equal(r.error, error, body);
    assert.equal(allAchievements().length, 50, body);
  }
  // A hundred is fine; hidden may be true, false or absent.
  const ok = await loadMod('aw', `export default (api) => { for (let i = 0; i < 100; i++) api.achievements.register('a' + i, ${def('hidden: i % 2 === 0')}); }`);
  try {
    assert.equal(ok.ok, true, ok.error);
    assert.equal(allAchievements().length, 150);
    assert.equal(achievementById('aw:a0').hidden, true);
    assert.equal(achievementById('aw:a1').hidden, false);
  } finally {
    removeModAchievements('aw');
  }
});

test('a failing mod\'s achievements go', async () => {
  const r = await loadMod('af', `export default (api) => {
    api.achievements.register('one', { name: 'One', hint: 'First.' });
    api.achievements.register('two', { name: 'Two', hint: 'Second.', hidden: true });
    throw new Error('achievements boom');
  }`);
  assert.equal(r.ok, false);
  assert.equal(allAchievements().length, 50);
  assert.equal(achievementById('af:one'), undefined);
  // In a late step too.
  const late = await loadMod('af2', `export default (api) => {
    api.achievements.register('one', { name: 'One', hint: 'First.' });
    api.recipes.addFuel({ item: 'af2:nothing', seconds: 5 });
  }`);
  assert.equal(late.ok, false);
  assert.equal(allAchievements().length, 50);
});

test('a world that earned a removed mod\'s achievement', () => {
  const t = new Tracker({ earned: { 'gone:pearl': 5 } });
  assert.deepEqual(t.serialize(), { earned: { 'gone:pearl': 5 }, progress: {} });
  assert.equal(t.has('gone:pearl'), true);
  assert.equal(t.grant('gone:pearl'), false);
  const v = viewRows({ 'gone:pearl': { world: 'Home', at: 5 } }, t);
  assert.deepEqual([v.total, v.earned], [50, 0]);
  assert.ok(!v.groups.some((g) => g.title === 'Mods'));
  assert.ok(!v.groups.flatMap((g) => g.rows).some((row) => row.id === 'gone:pearl'));
  const title = viewRows({ 'gone:pearl': { world: 'Home', at: 5 } }, null);
  assert.deepEqual([title.total, title.earned], [50, 0]);
});

// ---------- Fixes from the reviews of Tasks 3 and 4 ----------
test('a mod written before 1.3 keeps its old leniency', async () => {
  // Old-form recipes naming air or a numeric id nothing has: the mod loads, the recipe is left
  // out with a warning (the screens cannot draw a missing item); its good recipes go in.
  let r;
  const warned = await warnings(async () => {
    r = await loadMod('lax', withApi('lax', `
      api.blocks.register('rock', { texture: '#556655', full: 'STONE' });
      api.items.register('cap', { texture: '#556656', armor: { slot: 'hat' } });
      api.recipes.add({ output: ['AIR', 1], inputs: [[999999, 1]] });
      api.recipes.add({ output: [999999, 1], inputs: [['DIRT', 1]] });
      api.recipes.add({ output: ['STONE', 1], inputs: [[['SAND', 888888], 1]] });
      api.recipes.add({ output: ['STONE', 2], inputs: [['DIRT', 2]] });
    `), { modApi: '^1.2.0' });
  });
  assert.equal(r.ok, true, r.error);
  const api = apiOf('lax');
  assert.equal(BLOCKS[api.id('lax:rock')].base, undefined);
  assert.equal(ITEMS[api.id('lax:cap')].armor, undefined);
  assert.equal(ITEMS[api.id('lax:cap')].stack, 64);
  assert.deepEqual(recipesOf('lax').map((x) => [x.out, x.in]), [[[B.STONE, 2], [[B.DIRT, 2]]]]);
  assert.deepEqual(warned, [
    '[lax] recipes[0]: names no block or item (0, 999999); left out',
    '[lax] recipes[1]: names no block or item (999999); left out',
    '[lax] recipes[2]: names no block or item (888888); left out',
  ]);
  // An unknown name is still an error, as it always was.
  const name = await loadMod('m', `export default (api) => { /* lax */ api.recipes.add({ output: ['nope', 1], inputs: [['DIRT', 1]] }); }`, { modApi: '^1.2.0' });
  assert.equal(name.error, 'm: recipes[0].output: Unknown block/item "nope"');
  leftNothing('m');
  // A 1.3 mod stays strict on all three.
  const strict = [
    ["api.recipes.add({ output: ['AIR', 1], inputs: [['DIRT', 1]] });", 'm: recipes[0].output: no such block or item'],
    ["api.recipes.add({ output: ['STONE', 1], inputs: [[999999, 1]] });", 'm: recipes[0].inputs[0]: no such block or item'],
    ["api.blocks.register('rock', { full: 'STONE' });", 'm: blocks.rock.full: only slabs have a full block'],
    ["api.items.register('cap', { armor: { slot: 'hat' } });", 'm: items.cap.armor.slot: must be helmet, chestplate, leggings or boots'],
  ];
  for (const [body, error] of strict) {
    const bad = await loadMod('m', `export default (api) => { /* strict */ ${body} }`);
    assert.equal(bad.error, error, body);
    leftNothing('m');
  }
});

test('a strict output count must be given as a whole number', async () => {
  const shapedNull = await loadMod('m', `export default (api) => { api.recipes.add({ output: ['STONE', null], pattern: ['I'], key: { I: 'IRON_INGOT' } }); }`);
  assert.equal(shapedNull.error, 'm: recipes[0].output: must be a whole number from 1 to 64');
  const smeltNull = await loadMod('m', `export default (api) => { api.recipes.addSmelting({ input: 'GRAVEL', output: ['STONE', null] }); }`);
  assert.equal(smeltNull.error, 'm: smelting[0].output: must be a whole number from 1 to 64');
  leftNothing('m');
  // A bare name or [name] still means one.
  const one = await loadMod('one', `export default (api) => { api.recipes.add({ output: ['STONE'], pattern: ['II', 'I '], key: { I: 'IRON_INGOT' } }); }`);
  assert.equal(one.ok, true, one.error);
  assert.deepEqual(recipesOf('one')[0].out, [B.STONE, 1]);
});

test('a shaped recipe\'s count is at most its output\'s stack', async () => {
  const big = await loadMod('m', `export default (api) => { api.recipes.add({ output: ['LAVA_BUCKET', 2], pattern: ['I'], key: { I: 'IRON_INGOT' } }); }`);
  assert.equal(big.error, 'm: recipes[0].output: must be a whole number from 1 to 1');
  leftNothing('m');
  const ok = await loadMod('stk', `export default (api) => { api.recipes.add({ output: ['LAVA_BUCKET', 1], pattern: ['I', 'I'], key: { I: 'IRON_INGOT' } }); }`);
  assert.equal(ok.ok, true, ok.error);
});

test('a mod slab is its own kind of slab', async () => {
  const r = await loadMod('kind', withApi('kind', `api.blocks.register('step', { shape: 'slab', texture: '#7f7f7f', full: 'STONE' });`));
  assert.equal(r.ok, true, r.error);
  const b = BLOCKS[apiOf('kind').id('kind:step')];
  // Placing joins two slabs only when they share one slabs table (main.js placement).
  assert.equal(b.base, B.STONE);
  assert.equal(b.base, BLOCKS[B.STONE_SLAB].base);
  assert.notEqual(b.slabs, BLOCKS[B.STONE_SLAB].slabs);
  assert.equal(BLOCKS[apiOf('kind').id('kind:step~top')].slabs, b.slabs);
});

test('slabs and stairs cannot fall', async () => {
  for (const shape of ['slab', 'stairs']) {
    const r = await loadMod('m', `export default (api) => { api.blocks.register('x', { shape: '${shape}', gravity: true }); }`);
    assert.equal(r.error, 'm: blocks.x.gravity: slabs and stairs cannot fall');
    leftNothing('m');
  }
  const sand = await loadMod('fall', withApi('fall', `api.blocks.register('grit', { texture: '#ccbb99', gravity: true });`));
  assert.equal(sand.ok, true, sand.error);
  assert.equal(BLOCKS[apiOf('fall').id('fall:grit')].gravity, true);
});

test('a shaped recipe with an earlier recipe\'s layout', async () => {
  // Four planks in a square make a crafting table; a mod adds the same layout.
  const r = await loadMod('same', withApi('same', `
    api.items.register('board', { name: 'Board', texture: '#aa8844' });
    api.recipes.add({ output: 'same:board', pattern: ['PP', 'PP'], key: { P: 'PLANKS' } });`));
  assert.equal(r.ok, true, r.error);
  const grid = [B.PLANKS, B.PLANKS, B.PLANKS, B.PLANKS];
  const mine = recipesOf('same')[0];
  assert.deepEqual(matchGrid(grid, 2).out, [B.CRAFTING_TABLE, 1]);
  assert.notEqual(matchGrid(grid, 2), mine);
  assert.equal(recipeMatches(mine, grid, 2), true);
});

test('an old mod\'s recipe with inputs and a stray pattern stays shapeless', async () => {
  const r = await loadMod('stray', `export default (api) => {
    api.recipes.add({ output: ['STONE', 1], inputs: [['DIRT', 2]], pattern: ['nonsense here'] });
  }`, { modApi: '^1.2.0' });
  assert.equal(r.ok, true, r.error);
  const [x] = recipesOf('stray');
  assert.equal(x.pattern, undefined);
  assert.deepEqual(x.in, [[B.DIRT, 2]]);
  // A 1.3 mod's pattern makes it shaped (and this one is checked as such).
  const strict = await loadMod('m', `export default (api) => { /* stray */ api.recipes.add({ output: ['STONE', 1], inputs: [['DIRT', 2]], pattern: ['DD'], key: { D: 'DIRT' } }); }`);
  assert.equal(strict.ok, true, strict.error);
  assert.deepEqual(recipesOf('m').map((y) => y.pattern), [['DD']]);
  for (let i = RECIPES.length - 1; i >= 0; i--) if (RECIPES[i].mod === 'm') RECIPES.splice(i, 1);
});

// ---------- Fixes from the whole-branch review ----------
// A stand-in game with a real inventory: all slots but the last full of dirt.
function oneFreeSlot() {
  const inv = new Inventory();
  for (let i = 0; i < inv.slots.length - 1; i++) inv.slots[i] = { id: B.DIRT, count: 64 };
  const dropped = [];
  const drop = (id, count) => dropped.push([id, count]);
  fakeGame({ inv, entities: { spawnItem: drop }, refresh() {}, player: { mode: 'survival', pos: [0, 0, 0], survival: true } });
  const has = (id) => inv.slots.reduce((n, s) => n + (s && s.id === id ? s.count : 0), 0);
  const fell = (id) => dropped.reduce((n, [d, c]) => n + (d === id ? c : 0), 0);
  return { inv, dropped, drop, has, fell };
}

test('a mod that gives items when the player crafts or smelts loses the player nothing', async () => {
  const r = await loadMod('bonus', withApi('bonus', `
    globalThis.__bonusSeen = [];
    const give = (e) => { if (!globalThis.__bonusOn) return; globalThis.__bonusSeen.push([e.id, e.count, api.player.count(e.id)]); api.player.give('STICK', 1); };
    api.events.on('smelt', give);
    api.events.on('craft', give);`));
  assert.equal(r.ok, true, r.error);
  globalThis.__bonusOn = true;
  try {
    // The game sends the event once the take has landed (emitSoon): the handler sees the ingots.
    let t = oneFreeSlot();
    let f = { input: null, fuel: null, output: { id: I.IRON_INGOT, count: 8 }, cook: 0 };
    quickMove(furnaceSlots(f, (id, n) => emitSoon('smelt', { id, count: n })).output, slotRefs(t.inv.slots), t.drop);
    assert.equal(t.has(I.IRON_INGOT), 8);
    globalThis.__bonusSeen.length = 0;
    await null;
    assert.deepEqual(globalThis.__bonusSeen, [[I.IRON_INGOT, 8, 8]]);
    assert.equal(t.fell(I.STICK) + t.has(I.STICK), 1);
    assert.equal(f.output, null);
    // Even an event sent inside the take (a stick takes the free slot first): the ingots fall at the feet.
    t = oneFreeSlot();
    f = { input: null, fuel: null, output: { id: I.IRON_INGOT, count: 8 }, cook: 0 };
    quickMove(furnaceSlots(f, (id, n) => emit('smelt', { id, count: n })).output, slotRefs(t.inv.slots), t.drop);
    assert.equal(t.has(I.IRON_INGOT) + t.fell(I.IRON_INGOT) + (f.output ? f.output.count : 0), 8);
    assert.equal(t.has(I.STICK) + t.fell(I.STICK), 1);
    // Crafting all with one free slot, both ways.
    for (const send of [(st) => emitSoon('craft', { id: st.id, count: st.count }), (st) => emit('craft', { id: st.id, count: st.count })]) {
      t = oneFreeSlot();
      const g = new CraftGrid(2);
      g.onCraft = send;
      g.cells[0] = { id: B.LOG, count: 1 };
      const [out, n] = g.result().out;
      globalThis.__bonusSeen.length = 0;
      assert.equal(g.takeAll(t.inv, t.drop), 1);
      await null;
      assert.equal(g.isEmpty(), true);
      assert.equal(t.has(out) + t.fell(out), n, 'every crafted item is in the inventory or at the feet');
      assert.equal(t.has(I.STICK) + t.fell(I.STICK), 1);
      assert.equal(globalThis.__bonusSeen.length, 1);
      if (send.toString().includes('emitSoon')) assert.deepEqual(globalThis.__bonusSeen, [[out, n, n]], 'sent after the take, the handler counts what was crafted');
    }
  } finally {
    globalThis.__bonusOn = false;
    connectGame(null);
  }
});

test('emitSoon sends each queued event once, in order, after the current step', async () => {
  const r = await loadMod('order', withApi('order', `globalThis.__order = []; api.events.on('craft', (e) => globalThis.__order.push(e.count));`));
  assert.equal(r.ok, true, r.error);
  emitSoon('craft', { id: 1, count: 1 });
  emitSoon('craft', { id: 1, count: 2 });
  assert.deepEqual(globalThis.__order, []);
  await null;
  assert.deepEqual(globalThis.__order, [1, 2]);
});

test('a failed mod\'s api registers nothing more', async () => {
  const r = await loadMod('dead', withApi('dead', `api.blocks.register('rock', { texture: '#123456' }); throw new Error('boom');`));
  assert.equal(r.ok, false);
  const api = apiOf('dead');
  const calls = [
    () => api.blocks.register('later', {}),
    () => api.items.register('later', {}),
    () => api.crops.register('later', { stages: ['#111111', '#222222'], seed: 'dead:x', drops: [['DIRT', 1]] }),
    () => api.recipes.add({ output: 'STONE', pattern: ['D'], key: { D: 'DIRT' } }),
    () => api.recipes.add({ output: ['STONE', 1], inputs: [['DIRT', 1]] }),
    () => api.recipes.addSmelting({ input: 'DIRT', output: 'STONE' }),
    () => api.recipes.addFuel({ item: 'DIRT', seconds: 5 }),
    () => api.worldgen.addOre({ block: 'STONE' }),
    () => api.achievements.register('later', { name: 'n', hint: 'h' }),
    () => api.achievements.grant('later'),
    () => api.events.on('tick', () => {}),
  ];
  for (const call of calls) assert.throws(call, { message: 'dead: this mod failed to load' }, String(call));
  leftNothing('dead');
  assert.equal(achievementById('dead:later'), undefined);
  // The same id loading again later works.
  const again = await loadMod('dead', `export default (api) => { /* again */ api.blocks.register('rock', { texture: '#123456' }); }`);
  assert.equal(again.ok, true, again.error);
});

test('a 1.3 ore must be a block', async () => {
  const item = await loadMod('m', `export default (api) => { /* ore item */ api.worldgen.addOre({ block: 'COAL' }); }`);
  assert.equal(item.error, 'm: ores[0].block: must be a block');
  const air = await loadMod('m', `export default (api) => { /* ore air */ api.worldgen.addOre({ block: 'AIR' }); }`);
  assert.equal(air.error, 'm: ores[0].block: no such block or item');
  leftNothing('m');
  const json = await loadMod('m', undefined, { content: { ores: [{ block: 'STONE' }, { block: 'COAL' }] } });
  assert.equal(json.error, 'm: ores[1].block: must be a block');
  leftNothing('m');
  // An old mod is unchanged.
  const old = await loadMod('oldore', `export default (api) => { api.worldgen.addOre({ block: 'COAL' }); }`, { modApi: '^1.1.0' });
  assert.equal(old.ok, true, old.error);
  assert.deepEqual(oresOf('oldore').map((o) => o.block), [I.COAL]);
  for (let i = EXTRA_ORES.length - 1; i >= 0; i--) if (EXTRA_ORES[i].mod === 'oldore') EXTRA_ORES.splice(i, 1);
});

test('1.3 members register only while the mod loads', async () => {
  const r = await loadMod('later', withApi('later', `
    api.items.register('seed', { texture: '#335533' });
    api.events.on('ready', () => {});`));
  assert.equal(r.ok, true, r.error);
  const api = apiOf('later');
  const refused = [
    ['recipes', () => api.recipes.add({ output: 'STONE', pattern: ['D'], key: { D: 'DIRT' } })],
    ['smelting', () => api.recipes.addSmelting({ input: 'DIRT', output: 'STONE' })],
    ['fuels', () => api.recipes.addFuel({ item: 'DIRT', seconds: 5 })],
    ['crops', () => api.crops.register('wheat', { stages: ['#111111', '#222222'], seed: 'later:seed', drops: [['DIRT', 1]] })],
    ['achievements', () => api.achievements.register('late', { name: 'n', hint: 'h' })],
  ];
  for (const [section, call] of refused) assert.throws(call, { message: `later: ${section}: register while the mod loads` }, section);
  assert.equal(FUELS.has(B.DIRT), false);
  assert.equal(achievementById('later:late'), undefined);
  assert.equal(BLOCKS.some((b) => b && b.mod === 'later'), false);
  // Members older than 1.3 keep working as before.
  const id = api.blocks.register('after', { texture: '#445544' });
  assert.equal(BLOCKS[id].mod, 'later');
  assert.doesNotThrow(() => api.events.on('tick', () => {}));
  assert.doesNotThrow(() => api.recipes.add({ output: ['STONE', 1], inputs: [['DIRT', 1]] }));
});

test('a definition that is not an object is refused with the mod and field', async () => {
  const cases = [
    [{ ores: [null] }, 'm: ores[0]: must be an object'],
    [{ ores: ['STONE'] }, 'm: ores[0]: must be an object'],
    [{ blocks: { a: null } }, 'm: blocks.a: must be an object'],
    [{ blocks: { a: 'STONE' } }, 'm: blocks.a: must be an object'],
    [{ items: { a: null } }, 'm: items.a: must be an object'],
    [{ crops: { a: null } }, 'm: crops.a: must be an object'],
  ];
  for (const [content, error] of cases) {
    const bad = await loadMod('m', undefined, { content });
    assert.equal(bad.error, error, JSON.stringify(content));
    leftNothing('m');
  }
  // An old mod: null was a TypeError and is now this message; other values keep their old meaning.
  const oldNull = await loadMod('m', undefined, { content: { ores: [null], blocks: {} }, modApi: '^1.1.0' });
  assert.equal(oldNull.error, 'm: ores[0]: must be an object');
  const oldBlock = await loadMod('m', undefined, { content: { blocks: { a: null } }, modApi: '^1.1.0' });
  assert.equal(oldBlock.error, 'm: blocks.a: must be an object');
  const oldText = await loadMod('oldtext', undefined, { content: { blocks: { a: 'x' } }, modApi: '^1.1.0' });
  assert.equal(oldText.ok, true, oldText.error);
});

test('a 1.3 shapeless recipe\'s counts are whole numbers 1-64', async () => {
  const cases = [
    [{ output: ['DIRT', -5], inputs: [['STONE', 1]] }, 'm: recipes[0].output: must be a whole number from 1 to 64'],
    [{ output: ['DIRT', 1.5], inputs: [['STONE', 1]] }, 'm: recipes[0].output: must be a whole number from 1 to 64'],
    [{ output: ['DIRT', 65], inputs: [['STONE', 1]] }, 'm: recipes[0].output: must be a whole number from 1 to 64'],
    [{ output: ['LAVA_BUCKET', 2], inputs: [['STONE', 1]] }, 'm: recipes[0].output: must be a whole number from 1 to 1'],
    [{ output: ['DIRT', 1], inputs: [['STONE', -1]] }, 'm: recipes[0].inputs[0]: must be a whole number from 1 to 64'],
    [{ output: ['DIRT', 1], inputs: [['STONE', 1], ['SAND', 0]] }, 'm: recipes[0].inputs[1]: must be a whole number from 1 to 64'],
    [{ output: ['DIRT', 1], inputs: [['STONE', '2']] }, 'm: recipes[0].inputs[0]: must be a whole number from 1 to 64'],
  ];
  for (const [recipe, error] of cases) {
    const bad = await loadMod('m', undefined, { content: { recipes: [recipe] } });
    assert.equal(bad.error, error, JSON.stringify(recipe));
    leftNothing('m');
  }
  const ok = await loadMod('sl13', undefined, { content: { recipes: [{ output: 'DIRT', inputs: [['STONE'], [['SAND', 'GRAVEL'], 2]] }, { output: ['DIRT', 64], inputs: [['STONE', 64]] }] } });
  assert.equal(ok.ok, true, ok.error);
  assert.deepEqual(recipesOf('sl13').map((x) => [x.out, x.in.map(([, n]) => n)]), [[[B.DIRT, 1], [1, 2]], [[B.DIRT, 64], [64]]]);
  // An old mod keeps `n | 0 || 1`.
  const old = await loadMod('sl12', undefined, { content: { recipes: [{ output: ['DIRT', -5], inputs: [['STONE', -1], ['SAND', 0]] }] }, modApi: '^1.2.0' });
  assert.equal(old.ok, true, old.error);
  assert.deepEqual(recipesOf('sl12').map((x) => [x.out, x.in]), [[[B.DIRT, -5], [[B.STONE, -1], [B.SAND, 1]]]]);
  for (const id of ['sl13', 'sl12']) for (let i = RECIPES.length - 1; i >= 0; i--) if (RECIPES[i].mod === id) RECIPES.splice(i, 1);
});

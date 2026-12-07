import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, modEntry, fakeGame } from './modhelp.mjs';
import { writtenBefore13, loadMods, connectGame } from '../../src/modding.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { I, ITEMS, creativeItems } from '../../src/items.js';
import { RECIPES, SMELTS, needsTable, isBulk, matchGrid, recipeMatches, smeltResult, fuelTime } from '../../src/recipes.js';
import { EXTRA_ORES } from '../../src/world.js';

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

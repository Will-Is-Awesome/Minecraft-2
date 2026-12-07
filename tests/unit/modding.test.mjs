import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, modEntry, fakeGame } from './modhelp.mjs';
import { writtenBefore13, loadMods, connectGame } from '../../src/modding.js';
import { BLOCKS } from '../../src/blocks.js';
import { ITEMS, creativeItems } from '../../src/items.js';
import { RECIPES, needsTable, isBulk } from '../../src/recipes.js';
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

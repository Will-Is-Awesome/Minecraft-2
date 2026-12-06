import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME, BIOMES, BIOME_NAMES, BIOME_KEYS, SURFACE_BIOME_KEYS, UNDER } from '../../src/biomes.js';
import { BIOME as GEN_BIOME, BIOME_NAMES as GEN_BIOME_NAMES } from '../../src/gen.js';
import { B, BLOCKS, isBlockId, VANILLA_HIGH, HIGH_BLOCK_IDS, MOD_HIGH_BLOCK_IDS, STONE_FAMILY, T } from '../../src/blocks.js';
import { CREATIVE_ITEMS } from '../../src/items.js';
import { FEATURES as ALL_FEATURES, STRUCTURES } from '../../src/features.js';

const NEW_BLOCKS = ['SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE', 'SANDSTONE', 'RED_SANDSTONE',
  'COARSE_DIRT', 'MUD', 'CLAY', 'BLACK_SAND', 'PACKED_ICE', 'SALT_BLOCK', 'MOSS', 'ASH', 'MAGMA', 'REDWOOD_LOG',
  'REDWOOD_LEAVES', 'ACACIA_LOG', 'ACACIA_LEAVES', 'PALM_LOG', 'PALM_LEAVES', 'MANGROVE_LOG', 'MANGROVE_LEAVES',
  'MAPLE_LOG', 'MAPLE_LEAVES', 'GLOWCAP_STEM', 'GLOWCAP_CAP', 'PETRIFIED_LOG', 'FOSSIL_STONE', 'SKYGLASS_CRYSTAL',
  'CAVE_CRYSTAL', 'CORAL_ROSE', 'CORAL_AZURE', 'CORAL_GOLD', 'FERN', 'REEDS', 'SHRUB', 'DRY_GRASS', 'FLOWER_BLUE',
  'FLOWER_WHITE', 'FLOWER_VIOLET', 'FLOWER_ORANGE', 'MUSHROOM_TAN', 'MUSHROOM_SPOTTED', 'GLOWSHROOM', 'CAVE_MOSS_TUFT'];
const OLD_KEYS = ['ocean', 'plains', 'forest', 'birch_forest', 'taiga', 'tundra', 'desert', 'badlands', 'mountains'];
// Features a biome table may name: everything in features.js but the structures, which are placed by their own rules.
const FEATURES = new Set(Object.keys(ALL_FEATURES).filter((f) => !STRUCTURES.has(f)));

test('biome ids: 31, contiguous, first nine unchanged', () => {
  assert.equal(Object.keys(BIOME).length, 31);
  assert.deepEqual(Object.values(BIOME).sort((a, b) => a - b), Array.from({ length: 31 }, (_, i) => i));
  assert.deepEqual([BIOME.OCEAN, BIOME.PLAINS, BIOME.FOREST, BIOME.BIRCH, BIOME.TAIGA, BIOME.TUNDRA, BIOME.DESERT, BIOME.BADLANDS, BIOME.MOUNTAINS],
    [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(BIOME.DEEP_OCEAN, 9);
  assert.equal(BIOME.SKYREACH, 30);
  assert.deepEqual(UNDER, { NONE: 0, CRYSTAL_CAVERNS: 1, MOSSY_HOLLOWS: 2, EMBER_DEPTHS: 3 });
});

test('biome keys and names', () => {
  assert.deepEqual(BIOME_KEYS.slice(0, 9), OLD_KEYS);
  assert.equal(BIOME_KEYS.length, 31);
  assert.equal(BIOME_NAMES.length, 31);
  assert.equal(BIOME_NAMES[3], 'Birch Forest');
  assert.equal(BIOME_NAMES[BIOME.REDWOOD_RAINFOREST], 'Redwood Rainforest');
  assert.equal(BIOME_KEYS[BIOME.GLOWCAP_HOLLOW], 'glowcap_hollow');
  for (const k of BIOME_KEYS) assert.match(k, /^[a-z_]+$/);
  assert.equal(new Set(BIOME_KEYS).size, 31);
  assert.ok(SURFACE_BIOME_KEYS.includes('deep_ocean') && SURFACE_BIOME_KEYS.includes('plains'));
  assert.ok(SURFACE_BIOME_KEYS.every((k) => BIOME_KEYS.includes(k)));
});

test('gen.js re-exports the biome table ids', () => {
  assert.equal(GEN_BIOME, BIOME);
  assert.equal(GEN_BIOME_NAMES, BIOME_NAMES);
});

test('every biome has a complete definition', () => {
  const rgb = (c) => Array.isArray(c) && c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255);
  for (let id = 0; id < 31; id++) {
    const b = BIOMES[id];
    assert.ok(b, `biome ${id}`);
    for (const f of ['top', 'filler', 'underwaterTop']) assert.notEqual(BLOCKS[b[f]].name, 'Air', `${BIOME_KEYS[id]}.${f}`);
    assert.ok(Number.isInteger(b.fillDepth) && b.fillDepth >= 1, `${BIOME_KEYS[id]}.fillDepth`);
    assert.ok(rgb(b.grass) && rgb(b.leaf), `${BIOME_KEYS[id]} tints`);
    assert.ok(['rain', 'snow', 'none'].includes(b.precip), `${BIOME_KEYS[id]}.precip`);
    assert.equal(typeof b.spawnable, 'boolean');
    let sum = 0;
    for (const [f, p] of b.decor) {
      assert.ok(FEATURES.has(f), `${BIOME_KEYS[id]}: unknown feature ${f}`);
      assert.ok(p > 0 && p < 1);
      sum += p;
    }
    assert.ok(sum < 1, `${BIOME_KEYS[id]} decor sums to ${sum}`);
  }
  assert.equal(BIOMES[BIOME.PLAINS].spawnable, true);
  assert.equal(BIOMES[BIOME.DEEP_OCEAN].spawnable, false);
});

test('new blocks: ids in the vanilla high range, in order, textured', () => {
  assert.deepEqual(VANILLA_HIGH, { first: 16384, last: 24575 });
  assert.equal(HIGH_BLOCK_IDS.first, 16384);
  assert.deepEqual(MOD_HIGH_BLOCK_IDS, { first: 24576, last: 65535 });
  const air = BLOCKS[B.AIR];
  const tiles = new Set();
  NEW_BLOCKS.forEach((name, i) => {
    const id = B[name];
    assert.equal(id, 16384 + i, name);
    assert.ok(id >= VANILLA_HIGH.first && id <= VANILLA_HIGH.last);
    assert.ok(isBlockId(id), name);
    const d = BLOCKS[id];
    assert.notEqual(d, air, name);
    for (const f of ['top', 'side', 'bottom']) {
      assert.ok(Number.isInteger(d[f]) && d[f] !== air[f], `${name}.${f}`);
      // New tiles sit after the item sprites and below the tiles mods get.
      if (d[f] >= 112) assert.ok(d[f] < 256, `${name}.${f} = ${d[f]}`);
    }
    tiles.add(d.side);
    assert.ok(CREATIVE_ITEMS.includes(id), `${name} in creative`);
  });
  assert.equal(new Set(NEW_BLOCKS.map((n) => B[n])).size, NEW_BLOCKS.length);
  assert.ok(tiles.size >= NEW_BLOCKS.length - 2, 'blocks mostly have their own side tile');
  const tvals = Object.values(T);
  assert.equal(new Set(tvals).size, tvals.length, 'tile indices are unique');
});

test('block properties', () => {
  const hard = { SLATE: 1.8, DEEPSTONE: 3, GRANITE: 1.8, LIMESTONE: 1.2, BASALT: 2, MARBLE: 1.8, SANDSTONE: 1, RED_SANDSTONE: 1 };
  for (const [n, h] of Object.entries(hard)) {
    const d = BLOCKS[B[n]];
    assert.equal(d.hardness, h, n);
    assert.equal(d.tool, 'pickaxe', n);
    assert.equal(d.tier, 1, n);
    assert.equal(d.drop, undefined, `${n} drops itself`);
  }
  assert.equal(BLOCKS[B.MAGMA].emit, 10);
  assert.equal(BLOCKS[B.GLOWCAP_CAP].emit, 11);
  assert.equal(BLOCKS[B.GLOWSHROOM].emit, 11);
  assert.equal(BLOCKS[B.GLOWSHROOM].shape, 'cross');
  const cc = BLOCKS[B.CAVE_CRYSTAL];
  assert.ok(cc.shape === 'cube' && cc.cutout && !cc.opaque && cc.emit === 12 && cc.sound === 'glass');
  const sc = BLOCKS[B.SKYGLASS_CRYSTAL];
  assert.ok(sc.shape === 'cube' && sc.cutout && !sc.opaque && sc.emit === 7 && sc.tier === 5 && sc.drop === 258);
  assert.equal(BLOCKS[B.BLACK_SAND].gravity, true);
  for (const n of ['BLACK_SAND', 'MUD', 'CLAY', 'COARSE_DIRT', 'ASH', 'MOSS']) assert.equal(BLOCKS[B[n]].tool, 'shovel', n);
  assert.ok(BLOCKS[B.PACKED_ICE].opaque && BLOCKS[B.PACKED_ICE].tool === 'pickaxe');
  assert.equal(BLOCKS[B.SALT_BLOCK].tool, 'pickaxe');
  for (const n of ['REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE']) {
    assert.equal(BLOCKS[B[`${n}_LOG`]].tool, 'axe');
    assert.ok(BLOCKS[B[`${n}_LEAVES`]].cutout);
  }
  const pl = BLOCKS[B.PETRIFIED_LOG];
  assert.ok(pl.tool === 'pickaxe' && pl.tier === 1 && pl.hardness === 2.5 && pl.sound === 'stone');
  assert.equal(BLOCKS[B.FOSSIL_STONE].drop, undefined);
  for (const n of ['CORAL_ROSE', 'CORAL_AZURE', 'CORAL_GOLD']) assert.ok(BLOCKS[B[n]].shape === 'cube' && BLOCKS[B[n]].hardness === 0.6);
  for (const n of ['FERN', 'REEDS', 'SHRUB', 'DRY_GRASS', 'FLOWER_BLUE', 'MUSHROOM_TAN', 'CAVE_MOSS_TUFT']) assert.equal(BLOCKS[B[n]].shape, 'cross', n);
});

test('stone family and tints', () => {
  const fam = ['STONE', 'SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE'];
  assert.equal(STONE_FAMILY.length, 65536);
  for (const n of fam) assert.equal(STONE_FAMILY[B[n]], 1, n);
  for (const n of ['DIRT', 'COBBLE', 'SANDSTONE', 'ORE', 'AIR']) assert.equal(STONE_FAMILY[B[n]], 0, n);
  assert.equal(BLOCKS[B.STONE].tint, 'none');
  for (const n of ['GRASS', 'TALL_GRASS', 'FERN', 'SHRUB']) assert.equal(BLOCKS[B[n]].tint, 'grass', n);
  for (const n of ['LEAVES', 'BIRCH_LEAVES', 'PINE_LEAVES', 'REDWOOD_LEAVES', 'ACACIA_LEAVES', 'PALM_LEAVES', 'MANGROVE_LEAVES']) {
    assert.equal(BLOCKS[B[n]].tint, 'leaf', n);
  }
  assert.equal(BLOCKS[B.MAPLE_LEAVES].tint, 'none');
  assert.equal(BLOCKS[B.GLOWCAP_CAP].tint, 'none');
});

test('biome keys are an explicit, pinned list of 31', () => {
  assert.deepEqual([...BIOME_KEYS], [
    'ocean', 'plains', 'forest', 'birch_forest', 'taiga', 'tundra', 'desert', 'badlands', 'mountains',
    'deep_ocean', 'warm_reef', 'frozen_ocean', 'river', 'beach', 'meadow', 'redwood_rainforest', 'swamp', 'savanna',
    'shrubland', 'salt_flats', 'rainforest', 'mangrove_coast', 'glacier', 'alpine_peaks', 'highland_steppe',
    'skyglass_spires', 'glowcap_hollow', 'ashlands', 'amber_woods', 'petrified_forest', 'skyreach']);
});

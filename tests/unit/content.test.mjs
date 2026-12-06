import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, modTier } from '../../src/content.js';
import { B, T, BLOCKS, BLOCK_KEYS, VANILLA_TILES, VANILLA_HIGH, NATURAL_BLOCKS } from '../../src/blocks.js';
import { I, ITEMS, ITEM_TILE_BASE, creativeItems, CREATIVE_ITEMS, canHarvest } from '../../src/items.js';

// Every block, item and tile id as it was at f37f1e0 (2.5.0-snapshot.2). Ids are append-only.
const B_AT_F37 = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7, PLANKS: 8, COBBLE: 9, GLASS: 10,
  SNOW: 11, BRICK: 12, ORE: 13, BEDROCK: 14, CACTUS: 15, LAMP: 16, GRAVEL: 17, COAL_ORE: 18, BIRCH_LOG: 19,
  BIRCH_LEAVES: 20, PINE_LOG: 21, PINE_LEAVES: 22, RED_SAND: 23, CLAY_ORANGE: 24, CLAY_CREAM: 25,
  CLAY_BROWN: 26, ICE: 27, SNOW_BLOCK: 28, TALL_GRASS: 29, FLOWER_RED: 30, FLOWER_YELLOW: 31, DEAD_BUSH: 32,
  TORCH: 33, WALL_TORCH_E: 34, WALL_TORCH_W: 35, WALL_TORCH_S: 36, WALL_TORCH_N: 37, SLATE: 16384,
  DEEPSTONE: 16385, GRANITE: 16386, LIMESTONE: 16387, BASALT: 16388, MARBLE: 16389, SANDSTONE: 16390,
  RED_SANDSTONE: 16391, COARSE_DIRT: 16392, MUD: 16393, CLAY: 16394, BLACK_SAND: 16395, PACKED_ICE: 16396,
  SALT_BLOCK: 16397, MOSS: 16398, ASH: 16399, MAGMA: 16400, REDWOOD_LOG: 16401, REDWOOD_LEAVES: 16402,
  ACACIA_LOG: 16403, ACACIA_LEAVES: 16404, PALM_LOG: 16405, PALM_LEAVES: 16406, MANGROVE_LOG: 16407,
  MANGROVE_LEAVES: 16408, MAPLE_LOG: 16409, MAPLE_LEAVES: 16410, GLOWCAP_STEM: 16411, GLOWCAP_CAP: 16412,
  PETRIFIED_LOG: 16413, FOSSIL_STONE: 16414, SKYGLASS_CRYSTAL: 16415, CAVE_CRYSTAL: 16416, CORAL_ROSE: 16417,
  CORAL_AZURE: 16418, CORAL_GOLD: 16419, FERN: 16420, REEDS: 16421, SHRUB: 16422, DRY_GRASS: 16423,
  FLOWER_BLUE: 16424, FLOWER_WHITE: 16425, FLOWER_VIOLET: 16426, FLOWER_ORANGE: 16427, MUSHROOM_TAN: 16428,
  MUSHROOM_SPOTTED: 16429, GLOWSHROOM: 16430, CAVE_MOSS_TUFT: 16431,
};
const I_AT_F37 = {
  STICK: 256, COAL: 257, SHARD: 258, APPLE: 259, MEAT_RAW: 260, MEAT_COOKED: 261, ESSENCE: 262,
  PICK_WOOD: 263, PICK_STONE: 264, PICK_SKY: 265, AXE_WOOD: 266, AXE_STONE: 267, AXE_SKY: 268,
  SHOVEL_WOOD: 269, SHOVEL_STONE: 270, SHOVEL_SKY: 271, SWORD_WOOD: 272, SWORD_STONE: 273, SWORD_SKY: 274,
};
const T_AT_F37 = {
  GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG_SIDE: 6, LOG_TOP: 7, LEAVES: 8,
  PLANKS: 9, COBBLE: 10, GLASS: 11, SNOW: 12, SNOW_SIDE: 13, BRICK: 14, ORE: 15, BEDROCK: 16, CACTUS_SIDE: 17,
  CACTUS_TOP: 18, LAMP: 19, GRAVEL: 20, COAL_ORE: 21, BIRCH_SIDE: 22, BIRCH_TOP: 23, BIRCH_LEAVES: 24,
  PINE_SIDE: 25, PINE_TOP: 26, PINE_LEAVES: 27, RED_SAND: 28, CLAY_ORANGE: 29, CLAY_CREAM: 30, CLAY_BROWN: 31,
  ICE: 32, TALL_GRASS: 33, FLOWER_RED: 34, FLOWER_YELLOW: 35, DEAD_BUSH: 36, TORCH: 37, CRACK0: 48,
  BUCK_HIDE: 64, BUCK_FACE: 65, BUCK_BELLY: 66, ANTLER: 67, HOLLOW_SKIN: 68, HOLLOW_FACE: 69, SLATE: 112,
  DEEPSTONE: 113, GRANITE: 114, LIMESTONE: 115, BASALT_SIDE: 116, BASALT_TOP: 117, MARBLE: 118,
  SANDSTONE_SIDE: 119, SANDSTONE_TOP: 120, RED_SANDSTONE_SIDE: 121, RED_SANDSTONE_TOP: 122, COARSE_DIRT: 123,
  MUD: 124, CLAY: 125, BLACK_SAND: 126, PACKED_ICE: 127, SALT_BLOCK: 128, MOSS: 129, ASH: 130, MAGMA: 131,
  REDWOOD_SIDE: 132, REDWOOD_TOP: 133, REDWOOD_LEAVES: 134, ACACIA_SIDE: 135, ACACIA_TOP: 136,
  ACACIA_LEAVES: 137, PALM_SIDE: 138, PALM_TOP: 139, PALM_LEAVES: 140, MANGROVE_SIDE: 141, MANGROVE_TOP: 142,
  MANGROVE_LEAVES: 143, MAPLE_SIDE: 144, MAPLE_TOP: 145, MAPLE_LEAVES: 146, GLOWCAP_STEM: 147,
  GLOWCAP_STEM_TOP: 148, GLOWCAP_CAP: 149, PETRIFIED_SIDE: 150, PETRIFIED_TOP: 151, FOSSIL_STONE: 152,
  SKYGLASS_CRYSTAL: 153, CAVE_CRYSTAL: 154, CORAL_ROSE: 155, CORAL_AZURE: 156, CORAL_GOLD: 157, FERN: 158,
  REEDS: 159, SHRUB: 160, DRY_GRASS: 161, FLOWER_BLUE: 162, FLOWER_WHITE: 163, FLOWER_VIOLET: 164,
  FLOWER_ORANGE: 165, MUSHROOM_TAN: 166, MUSHROOM_SPOTTED: 167, GLOWSHROOM: 168, CAVE_MOSS_TUFT: 169,
};

test('ids from snapshot 2 are pinned', () => {
  assert.equal(Object.keys(B_AT_F37).length, 86);
  assert.equal(Object.keys(I_AT_F37).length, 19);
  for (const [k, v] of Object.entries(B_AT_F37)) assert.equal(B[k], v, `B.${k}`);
  for (const [k, v] of Object.entries(I_AT_F37)) assert.equal(I[k], v, `I.${k}`);
  for (const [k, v] of Object.entries(T_AT_F37)) assert.equal(T[k], v, `T.${k}`);
  // Existing item sprites stay where they were.
  for (const v of Object.values(I_AT_F37)) assert.equal(ITEMS[v].tile, ITEM_TILE_BASE + (v - 256), `tile of item ${v}`);
  for (const [k, v] of Object.entries(B_AT_F37)) assert.equal(BLOCK_KEYS[v], k, `BLOCK_KEYS[${v}]`);
});

test('tool tiers are the ladder', () => {
  assert.deepEqual(TIERS.map((t) => t.tier), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(TIERS.map((t) => t.key), ['wood', 'stone', 'copper', 'bronze', 'iron', 'sky', 'ember']);
  assert.deepEqual(TIERS.map((t) => [t.name, t.speed, t.dur, t.dmg]), [
    ['Wooden', 2, 60, 0], ['Stone', 4, 132, 1], ['Copper', 5, 200, 1], ['Bronze', 6, 320, 2],
    ['Iron', 7, 480, 2], ['Skyglass', 8, 900, 3], ['Emberforged', 10, 1600, 4],
  ]);
  for (const t of TIERS) assert.equal(typeof t.material, 'string', `${t.key}.material`);
  assert.deepEqual({ ...GOLD_TOOLS }, { key: 'gold', name: 'Gilded', tier: 2, speed: 11, dur: 48, dmg: 1 });
  assert.deepEqual(TOOL_TYPES, ['pickaxe', 'axe', 'shovel', 'sword', 'hoe']);
  assert.equal(ITEMS[I.PICK_SKY].tool.tier, 6);
  assert.equal(ITEMS[I.PICK_STONE].tool.tier, 2);
  assert.equal(ITEMS[I.PICK_WOOD].tool.tier, 1);
  assert.equal(ITEMS[I.SWORD_SKY].tool.dur, 900);
  assert.equal(ITEMS[I.AXE_SKY].name, 'Skyglass Axe');
  // Skyglass ore and crystals need iron; everything that needed a wooden pickaxe still does.
  assert.equal(BLOCKS[B.ORE].tier, 5);
  assert.equal(BLOCKS[B.SKYGLASS_CRYSTAL].tier, 5);
  assert.equal(BLOCKS[B.STONE].tier, 1);
  assert.equal(BLOCKS[B.COAL_ORE].tier, 1);
  assert.equal(canHarvest(BLOCKS[B.ORE], ITEMS[I.PICK_STONE].tool), false);
  assert.equal(canHarvest(BLOCKS[B.ORE], ITEMS[I.PICK_SKY].tool), true);
  assert.equal(canHarvest(BLOCKS[B.STONE], ITEMS[I.PICK_WOOD].tool), true);
  assert.equal(canHarvest(BLOCKS[B.STONE], null), false);
  assert.equal(canHarvest(BLOCKS[B.DIRT], null), true);
});

test('mod tier 3 reads as skyglass', () => {
  assert.equal(modTier(3), 6);
  assert.equal(modTier(2), 2);
  assert.equal(modTier(1), 1);
  assert.equal(modTier(5), 6);
});

test('vanilla tiles end at 1023 and mods start at 1024', async () => {
  assert.deepEqual({ ...VANILLA_TILES }, { first: 0, last: 1023 });
  for (const v of Object.values(T)) assert.ok(v >= VANILLA_TILES.first && v <= VANILLA_TILES.last);
  for (const it of Object.values(ITEMS)) assert.ok(it.tile <= VANILLA_TILES.last, it.name);
  const r = await loadProbeMod();
  assert.equal(BLOCKS[r.block].top, 1024, 'first mod texture is tile 1024');
});

test('blocks and items carry a category; the creative palette lists them in registry order', () => {
  const blockCats = ['natural', 'stone', 'wood', 'ores', 'colour', 'plants', 'utility'];
  for (const v of Object.values(B_AT_F37)) assert.ok(blockCats.includes(BLOCKS[v].category), `${BLOCK_KEYS[v]}: ${BLOCKS[v].category}`);
  for (const it of Object.values(ITEMS)) if (!it.mod) assert.ok(['tools', 'materials', 'food'].includes(it.category), it.name);
  assert.equal(BLOCKS[B.STONE].category, 'stone');
  assert.equal(BLOCKS[B.BIRCH_LOG].category, 'wood');
  assert.equal(BLOCKS[B.ORE].category, 'ores');
  assert.equal(ITEMS[I.PICK_SKY].category, 'tools');
  assert.equal(ITEMS[I.APPLE].category, 'food');
  assert.equal(ITEMS[I.COAL].category, 'materials');
  const list = creativeItems().filter((e) => !(BLOCKS[e.id]?.mod || ITEMS[e.id]?.mod));
  const ids = list.map((e) => e.id);
  // The entries from before section 3, in the same order, with the blocks added since in id order.
  const before = [
    ...Array.from({ length: 34 }, (_, i) => i).filter((id) => id !== B.AIR && id !== B.BEDROCK),
    ...NATURAL_BLOCKS,
    B.STONE_SLAB, B.STONE_STAIRS_N, B.PLANKS_SLAB, B.PLANKS_STAIRS_N,
    ...Object.values(I_AT_F37),
  ];
  assert.deepEqual(ids, before);
  for (const e of list) assert.ok([...blockCats, 'tools', 'materials', 'food'].includes(e.category), String(e.id));
  for (const id of NATURAL_BLOCKS) assert.ok(CREATIVE_ITEMS.includes(id));
  assert.ok(VANILLA_HIGH.first === 16384);
});

test('a mod tool or block at tier 3 (mod API below 1.3) reads as skyglass', async () => {
  const r = await loadProbeMod();
  assert.equal(r.loaded.ok, true, r.loaded.error);
  assert.equal(ITEMS[r.pick].tool.tier, 6);
  assert.equal(r.pickInfo.tool.tier, 6);
  assert.equal(BLOCKS[r.block].tier, 6);
  assert.equal(r.blockInfo.tier, 6);
  assert.equal(BLOCKS[r.low].tier, 2);
  assert.equal(canHarvest(BLOCKS[B.ORE], ITEMS[r.pick].tool), true);
  assert.ok(creativeItems().some((e) => e.id === r.pick && e.category === 'tools'));
  assert.ok(creativeItems().some((e) => e.id === r.block));
});

// Loads one small mod (once) through the real loader.
let probe;
function loadProbeMod() {
  probe ||= (async () => {
    globalThis.window ||= {};
    const { loadMods } = await import('../../src/modding.js');
    const main = `export default function (api) {
  globalThis.__probe = {
    block: api.blocks.register('hard', { name: 'Hard Rock', texture: '#445566', tool: 'pickaxe', tier: 3 }),
    low: api.blocks.register('soft', { name: 'Soft Rock', texture: '#556677', tool: 'pickaxe', tier: 2 }),
    pick: api.items.register('pick', { name: 'Probe Pick', texture: '#778899', tool: { type: 'pickaxe', tier: 3 } }),
  };
  globalThis.__probe.blockInfo = api.blocks.info('probe:hard');
  globalThis.__probe.pickInfo = api.items.info('probe:pick');
}`;
    const [loaded] = await loadMods([{ id: 'probe', name: 'Probe', version: '1.0.0', base: 'file:///probe/',
      entrypoints: { main: `data:text/javascript,${encodeURIComponent(main)}` } }]);
    return { ...globalThis.__probe, loaded };
  })();
  return probe;
}

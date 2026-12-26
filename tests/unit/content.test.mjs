import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, modTier, STONES, WOODS, COLOURS, planksKey, ORES, STORAGE, SMELTING, toolKey } from '../../src/content.js';
import { B, T, BLOCKS, BLOCK_KEYS, VANILLA_TILES, VANILLA_HIGH, NATURAL_BLOCKS, STONE_FAMILY, EMIT, blockDrops, litFurnace } from '../../src/blocks.js';
import { I, ITEMS, ITEM_TILE_BASE, creativeItems, CREATIVE_ITEMS, canHarvest, isKnownItem, itemDef } from '../../src/items.js';
import { RECIPES, SMELTS, smeltResult } from '../../src/recipes.js';
import { buildAtlasImage, tileDrawn } from '../../tools/atlas-node.mjs';
import { FEATURES } from '../../src/features.js';
import { BIOMES } from '../../src/biomes.js';
import { hash3 } from '../../src/noise.js';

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
    // Section 3 task 3's blocks, in id order, without the hidden slab and stair variants.
    ...BLOCK_KEYS.map((k, id) => (k && id > B.PLANKS_STAIRS_W && BLOCKS[id].creative !== false ? id : -1)).filter((id) => id >= 0),
    ...Object.values(I_AT_F37),
    I.CLAY_BALL, I.BRICK_ITEM, I.CHARCOAL, I.HIDE, I.LEATHER,
    // Section 3 task 4's items, in id order.
    ...Object.values(ITEMS).filter((it) => it.id > I.LEATHER && !it.mod).map((it) => it.id),
  ];
  assert.deepEqual(ids, before);
  for (const e of list) assert.ok([...blockCats, 'tools', 'materials', 'food'].includes(e.category), String(e.id));
  for (const id of NATURAL_BLOCKS) assert.ok(CREATIVE_ITEMS.includes(id));
  assert.ok(VANILLA_HIGH.first === 16384);
});

test('a mod tool or block at tier 6 is the skyglass tier', async () => {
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
    block: api.blocks.register('hard', { name: 'Hard Rock', texture: '#445566', tool: 'pickaxe', tier: 6 }),
    low: api.blocks.register('soft', { name: 'Soft Rock', texture: '#556677', tool: 'pickaxe', tier: 2 }),
    pick: api.items.register('pick', { name: 'Probe Pick', texture: '#778899', tool: { type: 'pickaxe', tier: 6 } }),
  };
  globalThis.__probe.blockInfo = api.blocks.info('probe:hard');
  globalThis.__probe.pickInfo = api.items.info('probe:pick');
}`;
    const [loaded] = await loadMods([{ id: 'probe', name: 'Probe', version: '1.0.0', modApi: '^2.0.0', base: 'file:///probe/',
      entrypoints: { main: `data:text/javascript,${encodeURIComponent(main)}` } }]);
    return { ...globalThis.__probe, loaded };
  })();
  return probe;
}

// ---------- families (section 3, task 3) ----------
const PARTS = (key) => [`${key}_SLAB`, `${key}_SLAB_TOP`, ...['N', 'E', 'S', 'W'].map((f) => `${key}_STAIRS_${f}`)];

test('every stone family yields polished, bricks, slabs and stairs with the base\'s tool and tier', () => {
  assert.deepEqual(STONES.map((s) => s.key), ['STONE', 'SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE',
    'SANDSTONE', 'RED_SANDSTONE']);
  assert.equal(B.STONE_BRICKS > 0, true);
  for (const s of STONES) {
    const base = BLOCKS[B[s.base]];
    const keys = [`POLISHED_${s.key}`, `${s.key}_BRICKS`, ...PARTS(s.key), ...PARTS(`${s.key}_BRICKS`)];
    if (s.cobbled) keys.push(s.cobbled, ...PARTS(s.cobbled));
    for (const k of keys) {
      assert.ok(B[k] !== undefined, `B.${k}`);
      const d = BLOCKS[B[k]];
      assert.equal(d.tool, base.tool, `${k}.tool`);
      assert.equal(d.tier, base.tier, `${k}.tier`);
      assert.equal(d.category, 'stone', `${k}.category`);
    }
    assert.equal(BLOCKS[B[`POLISHED_${s.key}`]].name, `Polished ${s.name}`);
    assert.equal(BLOCKS[B[`${s.key}_BRICKS`]].name, `${s.name} Bricks`);
    assert.equal(BLOCKS[B[`${s.key}_BRICKS_SLAB`]].shape, 'slab');
    assert.equal(BLOCKS[B[`${s.key}_BRICKS_STAIRS_N`]].shape, 'stairs');
  }
  assert.equal(BLOCKS[B.COBBLED_SLATE].name, 'Cobbled Slate');
  assert.equal(BLOCKS[B.COBBLED_DEEPSTONE].name, 'Cobbled Deepstone');
  assert.equal(B.COBBLE_SLAB > B.STONE_BRICKS_SLAB, true);
  // Polished, bricks and cobbled forms are building blocks, not rock for ores and caves.
  for (const k of ['POLISHED_SLATE', 'SLATE_BRICKS', 'COBBLED_SLATE', 'STONE_BRICKS']) assert.equal(STONE_FAMILY[B[k]], 0, k);
});

test('every wood yields planks, a sapling, a slab and stairs', () => {
  assert.deepEqual(WOODS.map((w) => w.key), ['OAK', 'BIRCH', 'PINE', 'REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE']);
  for (const w of WOODS) {
    const pk = planksKey(w);
    assert.equal(BLOCKS[B[pk]].name, `${w.name} Planks`, pk);
    assert.equal(BLOCKS[B[pk]].category, 'wood');
    assert.equal(BLOCKS[B[pk]].tool, 'axe');
    const sap = BLOCKS[B[`${w.key}_SAPLING`]];
    assert.ok(sap && sap.shape === 'cross' && sap.category === 'plants' && sap.drop === undefined, `${w.key}_SAPLING`);
    assert.equal(sap.name, `${w.name} Sapling`);
    for (const k of PARTS(pk)) assert.ok(B[k] !== undefined && BLOCKS[B[k]].category === 'wood', k);
    // Leaves drop their own sapling sometimes (and never anything else's).
    const always = blockDrops(B[w.leaves], () => 0).map(([id]) => id);
    assert.ok(always.includes(B[`${w.key}_SAPLING`]), `${w.leaves} drops its sapling`);
    assert.deepEqual(blockDrops(B[w.leaves], () => 0.99), []);
    for (const o of WOODS) if (o !== w) assert.ok(!always.includes(B[`${o.key}_SAPLING`]));
  }
  assert.equal(B.PLANKS, 8);
  assert.ok(blockDrops(B.LEAVES, () => 0).some(([id]) => id === I.APPLE), 'oak leaves keep the apple');
  assert.ok(!blockDrops(B.BIRCH_LEAVES, () => 0).some(([id]) => id === I.APPLE));
});

test('colours: twelve stained glasses and terracottas', () => {
  assert.deepEqual(COLOURS.map((c) => c.key), ['WHITE', 'GREY', 'BLACK', 'RED', 'ORANGE', 'YELLOW', 'GREEN', 'CYAN', 'BLUE',
    'VIOLET', 'PINK', 'BROWN']);
  for (const c of COLOURS) {
    assert.ok(c.rgb.length === 3 && c.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), c.key);
    const g = BLOCKS[B[`GLASS_${c.key}`]], t = BLOCKS[B[`TERRACOTTA_${c.key}`]];
    assert.equal(g.name, `${c.name} Stained Glass`);
    assert.ok(!g.opaque && g.drop === undefined && g.sound === 'glass' && g.category === 'colour');
    assert.equal(t.name, `${c.name} Terracotta`);
    assert.ok(t.hardness === 1.25 && t.tool === 'pickaxe' && t.tier === 1 && t.category === 'colour');
  }
  assert.deepEqual(blockDrops(B.GLASS), [[B.GLASS, 1]], 'glass drops itself');
});

test('building blocks, plants and items of task 3', () => {
  const names = {
    MOSSY_COBBLE: 'Mossy Cobblestone', MUD_BRICKS: 'Mud Bricks', SALT_BRICKS: 'Salt Bricks', SNOW_BRICKS: 'Snow Bricks',
    ICE_BRICKS: 'Ice Bricks', LANTERN_COPPER: 'Copper Lantern', LANTERN_SILVER: 'Silver Lantern', GLOW_LAMP: 'Glowcap Lamp',
    FLOWER_PINK: 'Rosette', FLOWER_CYAN: 'Tidebloom', TALL_FERN: 'Tall Fern', CATTAIL: 'Cattail', CACTUS_FLOWER: 'Cactus Bloom',
    BARREL_CACTUS: 'Barrel Cactus', VINE_TUFT: 'Hanging Vines', MUSHROOM_RED: 'Russet Mushroom', CORAL_VIOLET: 'Violet Coral',
  };
  for (const [k, n] of Object.entries(names)) assert.equal(BLOCKS[B[k]]?.name, n, k);
  assert.equal(BLOCKS[B.LANTERN_COPPER].emit, 14);
  assert.equal(BLOCKS[B.LANTERN_SILVER].emit, 15);
  assert.equal(BLOCKS[B.GLOW_LAMP].emit, 13);
  assert.ok(BLOCKS[B.LANTERN_COPPER].cutout && BLOCKS[B.LANTERN_COPPER].shape === 'cube' && BLOCKS[B.LANTERN_COPPER].hardness === 0.5);
  for (const k of ['FLOWER_PINK', 'FLOWER_CYAN', 'TALL_FERN', 'CATTAIL', 'CACTUS_FLOWER', 'VINE_TUFT', 'MUSHROOM_RED']) {
    assert.equal(BLOCKS[B[k]].shape, 'cross', k);
    assert.equal(BLOCKS[B[k]].category, 'plants', k);
  }
  assert.equal(BLOCKS[B.BARREL_CACTUS].shape, 'cube');
  assert.equal(BLOCKS[B.CORAL_VIOLET].shape, 'cube');
  const items = { CLAY_BALL: 'Clay Ball', BRICK_ITEM: 'Brick', CHARCOAL: 'Charcoal', HIDE: 'Hide', LEATHER: 'Leather' };
  for (const [k, n] of Object.entries(items)) {
    assert.equal(ITEMS[I[k]]?.name, n, k);
    assert.ok(I[k] >= 275 && I[k] < 1024 && ITEMS[I[k]].tile >= 768 && ITEMS[I[k]].tile <= 1023, k);
  }
  assert.deepEqual(blockDrops(B.CLAY), [[I.CLAY_BALL, 4]]);
  // Ids continue after Task 2's, in the order of the plan.
  assert.equal(B.POLISHED_STONE, B.PLANKS_STAIRS_W + 1);
  assert.ok(B.COBBLED_SLATE < B.POLISHED_SLATE && B.POLISHED_SLATE < B.SLATE_BRICKS && B.SLATE_BRICKS < B.SLATE_SLAB);
  assert.ok(B.RED_SANDSTONE_BRICKS_STAIRS_W < B.BIRCH_PLANKS && B.MAPLE_PLANKS_STAIRS_W < B.GLASS_WHITE);
  assert.ok(B.TERRACOTTA_BROWN < B.MOSSY_COBBLE && B.GLOW_LAMP < B.FLOWER_PINK && B.CORAL_VIOLET === B.FLOWER_PINK + 8);
});

test('names are unique and never empty', () => {
  const seen = new Map();
  const add = (name, what) => {
    assert.ok(typeof name === 'string' && name.trim().length > 0, `${what} has no name`);
    assert.ok(!seen.has(name), `${what} and ${seen.get(name)} are both "${name}"`);
    seen.set(name, what);
  };
  // Hidden variants (top slabs, turned stairs, wall torches) share their item's name.
  BLOCK_KEYS.forEach((k, id) => { if (k && id !== B.AIR && BLOCKS[id].creative !== false) add(BLOCKS[id].name, `B.${k}`); });
  for (const it of Object.values(ITEMS)) if (!it.mod) add(it.name, `item ${it.id}`);
});

test('every visible block and item uses tiles the atlas draws (tile 0 included)', async () => {
  const img = await buildAtlasImage();
  BLOCK_KEYS.forEach((k, id) => {
    const b = BLOCKS[id];
    if (!k || b.shape === 'none' || b.mod) return;
    for (const f of ['top', 'side', 'bottom', ...(b.front !== undefined ? ['front'] : [])]) {
      const t = b[f];
      assert.ok(Number.isInteger(t) && t >= 0 && t <= 1023, `${k}.${f} = ${t}`);
      assert.ok(tileDrawn(img, t), `${k}.${f}: tile ${t} is not drawn`);
    }
  });
  for (const it of Object.values(ITEMS)) if (!it.mod) assert.ok(tileDrawn(img, it.tile), `${it.name}: sprite ${it.tile} is not drawn`);
  // Tiles nothing draws stay empty, so the check can tell them apart.
  assert.equal(tileDrawn(img, 1023), false);
  // New block tiles sit in 256..767.
  for (const v of Object.values(T)) if (v >= 256) assert.ok(v <= 767, String(v));
});

// Every block the decoration of some biome writes: each feature of each biome's table, built for
// 200 anchors in that biome (on a sea floor for coral).
function decoratedBlocks() {
  const out = new Set();
  BIOMES.forEach((b, biome) => {
    for (const [name] of b.decor) {
      for (let a = 0; a < 200; a++) {
        const ctx = { sea: 192, top: name === 'coral' ? 184 : 200, biome };
        FEATURES[name].build((dx, dy, dz, id) => out.add(id), (k) => hash3(a, k, 17, 4242), ctx);
      }
    }
  });
  return [...out];
}

// Close `have` over crafting, smelting (any fuel smelts anything, and coal comes from coal ore) and
// planting: an item that plants a crop gives what every stage of the crop drops (the pumpkin vine's
// last stage grows into the Pumpkin block). Returns true when something new was added.
function closeOverRecipes(have) {
  const ids = (ing) => (typeof ing === 'number' ? [ing] : ing.any);
  let any = false;
  for (let grew = true; grew;) {
    grew = false;
    for (const it of Object.values(ITEMS)) {
      if (it.plants === undefined || !have.has(it.id)) continue;
      for (let id = it.plants; id !== null && id !== undefined; id = BLOCKS[id].crop ? BLOCKS[id].crop.next : null) {
        for (const rnd of [() => 0, () => 0.999]) for (const [d] of blockDrops(id, rnd)) if (!have.has(d)) { have.add(d); grew = true; }
      }
    }
    for (const r of RECIPES) {
      if (have.has(r.out[0]) || !r.in.every(([ing]) => ids(ing).some((id) => have.has(id)))) continue;
      have.add(r.out[0]); grew = true;
    }
    for (const s of SMELTS) {
      if (have.has(s.out[0]) || !ids(s.in).some((id) => have.has(id))) continue;
      have.add(s.out[0]); grew = true;
    }
    // An empty bucket fills from the water and lava in the world: it gives every full bucket.
    for (const it of Object.values(ITEMS)) {
      if (!it.scoops || !have.has(it.id)) continue;
      for (const full of Object.values(ITEMS)) if (full.pours !== undefined && !have.has(full.id)) { have.add(full.id); grew = true; }
    }
    any ||= grew;
  }
  return any;
}
// What mobs drop when killed (entities.js killMob).
const MOB_DROPS = [I.MEAT_RAW, I.ESSENCE, I.COAL, I.HIDE];

test('recipes use known items, and every family member can be made from natural blocks', () => {
  const ids = (ing) => (typeof ing === 'number' ? [ing] : ing.any);
  for (const r of RECIPES) {
    assert.ok(isKnownItem(r.out[0]) && r.out[1] > 0, `output ${r.out}`);
    for (const [ing, n] of r.in) {
      assert.ok(n > 0);
      for (const id of ids(ing)) assert.ok(isKnownItem(id), `input ${id} of recipe for ${itemDef(r.out[0]).name}`);
    }
  }
  // What a player can collect: what the generator's blocks drop (every chance taken, or none).
  const natural = [B.GRASS, B.DIRT, B.STONE, B.SAND, B.LOG, B.LEAVES, B.GRAVEL, B.COAL_ORE, B.ORE, B.BIRCH_LOG, B.BIRCH_LEAVES,
    B.PINE_LOG, B.PINE_LEAVES, B.RED_SAND, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN, B.ICE, B.SNOW, B.SNOW_BLOCK, B.TALL_GRASS,
    B.FLOWER_RED, B.FLOWER_YELLOW, B.DEAD_BUSH, B.CACTUS, ...NATURAL_BLOCKS, ...decoratedBlocks()];
  const have = new Set(MOB_DROPS);
  for (const id of natural) for (const rnd of [() => 0, () => 0.999]) for (const [d] of blockDrops(id, rnd)) have.add(d);
  closeOverRecipes(have);
  const want = [];
  for (const s of STONES) {
    want.push(`POLISHED_${s.key}`, `${s.key}_BRICKS`, `${s.key}_SLAB`, `${s.key}_STAIRS_N`, `${s.key}_BRICKS_SLAB`, `${s.key}_BRICKS_STAIRS_N`);
    if (s.cobbled) want.push(s.cobbled, `${s.cobbled}_SLAB`, `${s.cobbled}_STAIRS_N`);
  }
  for (const w of WOODS) want.push(planksKey(w), `${planksKey(w)}_SLAB`, `${planksKey(w)}_STAIRS_N`, `${w.key}_SAPLING`);
  for (const c of COLOURS) want.push(`GLASS_${c.key}`, `TERRACOTTA_${c.key}`);
  want.push('MOSSY_COBBLE', 'MUD_BRICKS', 'SALT_BRICKS', 'SNOW_BRICKS', 'ICE_BRICKS', 'GLOW_LAMP', 'BRICK', 'TORCH', 'CLAY');
  // The plants of task 3, which biome decoration places (features.test.mjs finds each in generated terrain).
  want.push('FLOWER_PINK', 'FLOWER_CYAN', 'TALL_FERN', 'CATTAIL', 'CACTUS_FLOWER', 'BARREL_CACTUS', 'VINE_TUFT', 'MUSHROOM_RED', 'CORAL_VIOLET');
  const missing = want.filter((k) => !have.has(B[k]));
  assert.deepEqual(missing, []);
  for (const k of ['STICK', 'CHARCOAL', 'BRICK_ITEM', 'CLAY_BALL', 'PICK_WOOD']) assert.ok(have.has(I[k]), k);
  // Any species' planks make sticks and wooden tools; any log smelts to charcoal.
  const sticks = RECIPES.find((r) => r.out[0] === I.STICK);
  assert.ok(ids(sticks.in[0][0]).includes(B.MAPLE_PLANKS));
  const pick = RECIPES.find((r) => r.out[0] === I.PICK_WOOD);
  assert.ok(ids(pick.in[0][0]).includes(B.PALM_PLANKS));
  const torch = RECIPES.find((r) => r.out[0] === B.TORCH);
  assert.ok(torch.in.some(([ing]) => ids(ing).includes(I.COAL) && ids(ing).includes(I.CHARCOAL)));
  for (const w of WOODS) assert.deepEqual(smeltResult(B[w.log]), [I.CHARCOAL, 1], w.key);
  const birch = RECIPES.find((r) => r.out[0] === B.BIRCH_PLANKS);
  assert.deepEqual(birch, { out: [B.BIRCH_PLANKS, 4], in: [[B.BIRCH_LOG, 1]] });
  const recipe = (id) => { const r = RECIPES.find((x) => x.out[0] === id); return { out: r.out, in: r.in }; };
  assert.deepEqual(recipe(B.SLATE_SLAB), { out: [B.SLATE_SLAB, 6], in: [[B.SLATE, 3]] });
  assert.deepEqual(recipe(B.SLATE_STAIRS_N), { out: [B.SLATE_STAIRS_N, 4], in: [[B.SLATE, 6]] });
  assert.deepEqual(recipe(B.GLASS_RED), { out: [B.GLASS_RED, 8], in: [[B.GLASS, 8], [B.FLOWER_RED, 1]] });
  assert.deepEqual(recipe(B.TERRACOTTA_BLACK), { out: [B.TERRACOTTA_BLACK, 8], in: [[B.CLAY, 8], [I.COAL, 1]] });
});

test('the creative palette has at least 210 blocks, and the registry at least 230', () => {
  const blocks = creativeItems().filter((e) => BLOCKS[e.id] && e.id < 65536 && !ITEMS[e.id]);
  assert.ok(blocks.length >= 210, `${blocks.length} blocks in the palette`);
  const registered = BLOCK_KEYS.filter((k, id) => k && id !== B.AIR).length;
  assert.ok(registered >= 230, `${registered} blocks registered`);
});

// ---------- ores, metals, gems and the tool ladder (section 3, task 4) ----------

test('the ore table is as planned', () => {
  assert.deepEqual(ORES.map((o) => [o.key, o.y[0], o.y[1], o.tier, o.drop, o.veins, o.size]), [
    // Counts tuned by play in task 6 (tools/ore-census.mjs --tunnels): the bands are the plan's.
    ['COAL', 8, 330, 1, 'COAL', 12, 8], ['COPPER', 120, 200, 2, 'RAW_COPPER', 14, 6], ['TIN', 110, 190, 2, 'RAW_TIN', 10, 6],
    ['IRON', 40, 150, 3, 'RAW_IRON', 15, 5], ['SILVER', 30, 110, 4, 'RAW_SILVER', 6, 4], ['GOLD', 10, 70, 4, 'RAW_GOLD', 4, 5],
    ['RUBY', 8, 60, 5, 'RUBY', 3, 4], ['SAPPHIRE', 8, 60, 5, 'SAPPHIRE', 3, 4], ['TOPAZ', 8, 60, 5, 'TOPAZ', 4, 4],
    ['SKYGLASS', 5, 40, 5, 'SHARD', 2, 5], ['EMBERSTONE', 4, 24, 6, 'RAW_EMBERSTONE', 20, 6],
  ]);
  assert.equal(ORES.find((o) => o.key === 'COAL').block, 'COAL_ORE');
  assert.equal(ORES.find((o) => o.key === 'SKYGLASS').block, 'ORE');
  for (const o of ORES) {
    for (const k of [o.block, o.deep]) {
      if (!k) continue;
      const d = BLOCKS[B[k]];
      assert.ok(d && d.tool === 'pickaxe' && d.tier === o.tier && d.category === 'ores', k);
      assert.deepEqual(blockDrops(B[k]), [[I[o.drop], 1]], `${k} drops ${o.drop}`);
      if (B[k] >= VANILLA_HIGH.first) assert.equal(d.hardness, k.startsWith('DEEP_') ? 4.5 : 3, `${k}.hardness`);
    }
  }
  assert.equal(BLOCKS[B.COPPER_ORE].name, 'Copper Ore');
  assert.equal(BLOCKS[B.DEEP_COPPER_ORE].name, 'Deep Copper Ore');
  assert.equal(BLOCKS[B.EMBERSTONE_ORE].name, 'Emberstone Ore');
  assert.equal(B.EMBERSTONE_ORE > B.DEEP_SKYGLASS_ORE, true);
  // Appended after task 3's blocks, in the order of the plan.
  assert.equal(B.DEEP_COAL_ORE, B.CORAL_VIOLET + 1);
  assert.equal(B.COPPER_ORE, B.DEEP_COAL_ORE + 1);
  assert.equal(B.COAL_BLOCK, B.EMBERSTONE_ORE + 1);
  assert.equal(B.EMBERSTEEL_BLOCK, B.COAL_BLOCK + 11);
  for (const s of STORAGE) {
    const d = BLOCKS[B[s.key]];
    assert.ok(d && d.name === s.name && d.category === 'ores' && d.tool === 'pickaxe' && d.drop === undefined, s.key);
  }
  assert.equal(BLOCKS[B.BRONZE_BLOCK].name, 'Block of Bronze');
});

test('raw metals, ingots and gems', () => {
  const names = {
    RAW_COPPER: 'Raw Copper', RAW_TIN: 'Raw Tin', RAW_IRON: 'Raw Iron', RAW_SILVER: 'Raw Silver', RAW_GOLD: 'Raw Gold',
    RAW_EMBERSTONE: 'Raw Emberstone', COPPER_INGOT: 'Copper Ingot', TIN_INGOT: 'Tin Ingot', BRONZE_INGOT: 'Bronze Ingot',
    IRON_INGOT: 'Iron Ingot', SILVER_INGOT: 'Silver Ingot', GOLD_INGOT: 'Gold Ingot', EMBERSTEEL_INGOT: 'Embersteel Ingot',
    RUBY: 'Ruby', SAPPHIRE: 'Sapphire', TOPAZ: 'Topaz',
  };
  let prev = I.LEATHER;
  for (const [k, n] of Object.entries(names)) {
    assert.equal(ITEMS[I[k]]?.name, n, k);
    assert.equal(ITEMS[I[k]].category, 'materials', k);
    assert.equal(I[k], prev + 1, `${k} follows in order`);
    prev = I[k];
  }
});

test('every tier has all five tools with the table\'s stats', () => {
  const ladder = [...TIERS, { ...GOLD_TOOLS }];
  const label = { pickaxe: 'Pickaxe', axe: 'Axe', shovel: 'Shovel', sword: 'Sword', hoe: 'Hoe' };
  for (const t of ladder) {
    for (const type of TOOL_TYPES) {
      const k = toolKey(type, t), it = ITEMS[I[k]];
      assert.ok(it, `I.${k}`);
      assert.equal(it.name, `${t.name} ${label[type]}`, k);
      assert.equal(it.category, 'tools', k);
      assert.equal(it.stack, 1, k);
      const dmg = type === 'hoe' ? 1 : (type === 'sword' ? 4 : 2) + t.dmg;
      assert.deepEqual({ ...it.tool }, { type, tier: t.tier, speed: type === 'sword' ? 1 : t.speed, dur: t.dur, dmg }, k);
    }
  }
  assert.equal(I.PICK_WOOD, 263);
  assert.equal(I.SWORD_SKY, 274);
  assert.equal(ITEMS[I.PICK_COPPER].name, 'Copper Pickaxe');
  assert.equal(ITEMS[I.HOE_EMBER].name, 'Emberforged Hoe');
  assert.equal(ITEMS[I.SWORD_GOLD].name, 'Gilded Sword');
  // Every tool can be crafted with its tier's material and sticks.
  for (const t of ladder) for (const type of TOOL_TYPES) {
    const r = RECIPES.find((x) => x.out[0] === I[toolKey(type, t)]);
    assert.ok(r, `recipe for ${toolKey(type, t)}`);
    const n = { pickaxe: [3, 2], axe: [3, 2], shovel: [1, 2], sword: [2, 1], hoe: [2, 2] }[type];
    assert.deepEqual(r.in.map(([, c]) => c), n, toolKey(type, t));
    assert.ok(r.in.some(([ing]) => ing === I.STICK), toolKey(type, t));
  }
  const stonePick = RECIPES.find((x) => x.out[0] === I.PICK_STONE);
  assert.ok(stonePick.in[0][0].any.includes(B.COBBLED_DEEPSTONE) && stonePick.in[0][0].any.includes(B.COBBLE), 'any cobble');
});

test('the tool ladder has no gap: each ore can be mined with a pickaxe made from lower ores', () => {
  // Everything the generator places, ores included; a block drops only to a good enough pickaxe.
  const natural = [B.GRASS, B.DIRT, B.STONE, B.SAND, B.LOG, B.LEAVES, B.GRAVEL, B.BIRCH_LOG, B.BIRCH_LEAVES, B.PINE_LOG,
    B.PINE_LEAVES, B.RED_SAND, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN, B.ICE, B.SNOW, B.SNOW_BLOCK, B.TALL_GRASS,
    B.FLOWER_RED, B.FLOWER_YELLOW, B.DEAD_BUSH, B.CACTUS, ...NATURAL_BLOCKS];
  for (const o of ORES) for (const k of [o.block, o.deep]) if (k) natural.push(B[k]);
  const have = new Set();
  const pickTier = () => Math.max(0, ...[...have].map((id) => (ITEMS[id]?.tool?.type === 'pickaxe' ? ITEMS[id].tool.tier : 0)));
  const steps = [];
  for (let grew = true; grew;) {
    grew = false;
    const tier = pickTier();
    for (const id of natural) {
      const d = BLOCKS[id];
      if (d.tool === 'pickaxe' && d.tier > tier) continue;
      for (const rnd of [() => 0, () => 0.999]) for (const [x] of blockDrops(id, rnd)) if (!have.has(x)) { have.add(x); grew = true; }
    }
    if (closeOverRecipes(have)) grew = true;
    if (pickTier() > tier) steps.push(pickTier());
  }
  // Wood, stone, copper or bronze, iron, skyglass, emberforged: each step opens the next ores.
  assert.equal(steps.at(-1), 7, `pickaxe tiers reached: ${steps}`);
  for (const t of [1, 2, 5, 6]) assert.ok(steps.includes(t), `pickaxe tiers reached: ${steps}`);
  for (const o of ORES) assert.ok(have.has(I[o.drop]), `${o.key} is mined`);
  for (const it of Object.values(ITEMS)) if (it.tool && !it.mod) assert.ok(have.has(it.id), `${it.name} can be made`);
  for (const s of STORAGE) assert.ok(have.has(B[s.key]), `${s.key} can be made`);
  for (const k of ['LANTERN_COPPER', 'LANTERN_SILVER']) assert.ok(have.has(B[k]), `${k} can be made`);
});

test('smelting, bronze, lanterns and storage blocks', () => {
  const find = (id) => RECIPES.filter((r) => r.out[0] === id).map((r) => ({ out: r.out, in: r.in }));
  for (const [raw, ingot] of SMELTING) {
    assert.deepEqual(smeltResult(I[raw]), [I[ingot], 1], ingot);
    assert.ok(find(I[ingot]).every((r) => r.in[0][0] !== I[raw]), `${ingot} is no longer crafted from ${raw}`);
  }
  assert.deepEqual(find(I.BRONZE_INGOT).filter((r) => r.in[0][0] !== B.BRONZE_BLOCK), [{ out: [I.BRONZE_INGOT, 4], in: [[I.COPPER_INGOT, 3], [I.TIN_INGOT, 1]] }]);
  assert.deepEqual(find(B.LANTERN_COPPER), [{ out: [B.LANTERN_COPPER, 1], in: [[I.COPPER_INGOT, 4], [B.TORCH, 1]] }]);
  assert.deepEqual(find(B.LANTERN_SILVER), [{ out: [B.LANTERN_SILVER, 1], in: [[I.SILVER_INGOT, 4], [B.TORCH, 1]] }]);
  for (const s of STORAGE) {
    const item = I[s.item], block = B[s.key];
    assert.deepEqual(find(block), [{ out: [block, 1], in: [[item, 9]] }], s.key);
    assert.ok(find(item).some((r) => r.out[1] === 9 && r.in.length === 1 && r.in[0][0] === block && r.in[0][1] === 1), `${s.key} back to 9`);
  }
});

// ---------- crafting table, furnace and chest (section 4, task 2) ----------

test('the crafting table, furnace and chest blocks', () => {
  const table = BLOCKS[B.CRAFTING_TABLE];
  assert.equal(table.name, 'Crafting Table');
  assert.equal(new Set([table.top, table.side, table.bottom]).size, 3, 'distinct top, side and bottom');
  assert.deepEqual([table.category, table.hardness, table.tool, table.use], ['utility', BLOCKS[B.PLANKS].hardness, 'axe', 'table']);
  assert.equal(B.FURNACE, B.FURNACE_N);
  assert.equal(B.CHEST, B.CHEST_N);
  for (const key of ['FURNACE', 'FURNACE_LIT', 'CHEST']) {
    const ids = { n: B[`${key}_N`], e: B[`${key}_E`], s: B[`${key}_S`], w: B[`${key}_W`] };
    for (const [f, id] of Object.entries(ids)) {
      const b = BLOCKS[id];
      assert.equal(b.facing, f, `${key}_${f}`);
      assert.deepEqual(b.facings, ids);
      assert.equal(b.base, ids.n);
      if (f !== 'n') assert.equal(b.creative, false, `${key}_${f} is hidden`);
    }
  }
  const furnace = BLOCKS[B.FURNACE];
  assert.deepEqual([furnace.hardness, furnace.tool, furnace.tier, furnace.use, furnace.data],
    [BLOCKS[B.COBBLE].hardness, 'pickaxe', 1, 'furnace', 'furnace']);
  assert.equal(BLOCKS[B.FURNACE_E].drop, B.FURNACE);
  assert.equal(litFurnace(B.FURNACE_E, true), B.FURNACE_LIT_E);
  assert.equal(litFurnace(B.FURNACE_LIT_E, false), B.FURNACE_E);
  for (const f of ['N', 'E', 'S', 'W']) {
    assert.equal(litFurnace(B[`FURNACE_${f}`], false), B[`FURNACE_${f}`]);
    assert.equal(litFurnace(B[`FURNACE_LIT_${f}`], true), B[`FURNACE_LIT_${f}`]);
    const lit = BLOCKS[B[`FURNACE_LIT_${f}`]];
    assert.equal(lit.creative, false);
    assert.equal(lit.drop, B.FURNACE);
    assert.equal(EMIT[B[`FURNACE_LIT_${f}`]], 13);
    assert.deepEqual([lit.use, lit.data], ['furnace', 'furnace']);
  }
  assert.equal(BLOCKS[B.FURNACE_LIT_S].drop, B.FURNACE);
  assert.equal(EMIT[B.FURNACE_LIT_N], 13);
  assert.equal(EMIT[B.FURNACE], 0);
  const chest = BLOCKS[B.CHEST];
  assert.deepEqual([chest.hardness, chest.tool, chest.use, chest.data], [BLOCKS[B.PLANKS].hardness, 'axe', 'chest', 'chest']);
  assert.equal(BLOCKS[B.CHEST_W].drop, B.CHEST);
  // The front is its own tile, on the side the block faces.
  for (const id of [B.FURNACE_N, B.FURNACE_LIT_N, B.CHEST_N]) assert.ok(BLOCKS[id].front !== BLOCKS[id].side, BLOCKS[id].name);
  assert.notEqual(BLOCKS[B.FURNACE_LIT_N].front, BLOCKS[B.FURNACE_N].front);
  // The creative palette gains exactly these three.
  const added = creativeItems().map((e) => e.id).filter((id) => id > B.EMBERGLASS && id <= B.CHEST_W && !ITEMS[id]);
  assert.deepEqual(added, [B.CRAFTING_TABLE, B.FURNACE, B.CHEST]);
});

test('every survival thing is still obtainable', () => {
  // Blocks the generator places (ores too) and what mobs drop, closed over crafting and smelting.
  const natural = [B.GRASS, B.DIRT, B.STONE, B.SAND, B.LOG, B.LEAVES, B.GRAVEL, B.COAL_ORE, B.ORE, B.BIRCH_LOG, B.BIRCH_LEAVES,
    B.PINE_LOG, B.PINE_LEAVES, B.RED_SAND, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN, B.ICE, B.SNOW, B.SNOW_BLOCK, B.TALL_GRASS,
    B.FLOWER_RED, B.FLOWER_YELLOW, B.DEAD_BUSH, B.CACTUS, ...NATURAL_BLOCKS, ...decoratedBlocks(),
    // Ruins are built of these (tests/unit/ruins.test.mjs checks that they are).
    B.LAMPLIGHTER_BRICKS, B.LAMPLIGHTER_BRICKS_WORN, B.LAMPLIGHTER_NICHE, B.LAMPLIGHTER_PAVING, B.BLACKENED_METAL, B.OLD_LAMP];
  for (const o of ORES) for (const k of [o.block, o.deep]) if (k) natural.push(B[k]);
  const have = new Set(MOB_DROPS);
  for (const id of natural) for (const rnd of [() => 0, () => 0.999]) for (const [d] of blockDrops(id, rnd)) have.add(d);
  closeOverRecipes(have);
  // A generated block that breaks into something else (grass, leaves, ores) is not held, by design.
  const breaksInto = new Set(natural.filter((id) => !blockDrops(id, () => 0).some(([d]) => d === id)));
  const missing = [];
  BLOCK_KEYS.forEach((k, id) => {
    if (k && id !== B.AIR && !BLOCKS[id].mod && BLOCKS[id].creative !== false && !breaksInto.has(id) && !have.has(id)) missing.push(`B.${k}`);
  });
  for (const it of Object.values(ITEMS)) if (!it.mod && it.creative !== false && !have.has(it.id)) missing.push(`I.${Object.keys(I).find((k) => I[k] === it.id)}`);
  // Water is a fluid; Emberglass forms where water meets lava. A Bramblebuck drops Hide, so Leather
  // and leather armor can be made.
  // Pumpkin Seeds come from a wild Pumpkin, crafted (a vine only gives back the seeds it grew from).
  assert.deepEqual(missing, ['B.WATER', 'B.EMBERGLASS']);
  // An Iron Bucket is crafted from iron ingots and fills with water or lava.
  for (const k of ['BUCKET', 'WATER_BUCKET', 'LAVA_BUCKET']) assert.ok(have.has(I[k]), k);
  const justBucket = new Set([I.BUCKET]);
  closeOverRecipes(justBucket);
  assert.ok(justBucket.has(I.WATER_BUCKET) && justBucket.has(I.LAVA_BUCKET), 'an Iron Bucket gives both full buckets');
  for (const k of ['LEATHER', 'HELMET_LEATHER', 'BOOTS_COPPER', 'CHESTPLATE_SKY', 'LEGGINGS_EMBER']) assert.ok(have.has(I[k]), k);
  assert.equal(I.HELMET_LEATHER, 339);
  assert.equal(I.BOOTS_EMBER, 362);
  for (const k of ['PUMPKIN_SEEDS', 'BREAD', 'BAKED_POTATO', 'ROASTED_CARROT', 'BOWL', 'TOMATO_SOUP', 'PUMPKIN_PIE']) assert.ok(have.has(I[k]), k);
  for (const id of [B.CRAFTING_TABLE, B.FURNACE, B.CHEST]) assert.ok(have.has(id), BLOCKS[id].name);
  // Wild crops give the first seeds; planting them gives the rest.
  for (const k of ['WHEAT_SEEDS', 'WHEAT', 'CARROT', 'POTATO', 'TOMATO_SEEDS', 'TOMATO', 'FLAX_SEEDS', 'FLAX_FIBRE']) assert.ok(have.has(I[k]), k);
  assert.ok(have.has(B.PUMPKIN), 'Pumpkin');
});

// ---------- farming (section 5, task 1) ----------

test('farming: the creative palette gains the Pumpkin, the five wild crops and the nine items', () => {
  const vanilla = creativeItems().filter((e) => !(BLOCKS[e.id]?.mod || ITEMS[e.id]?.mod)).map((e) => e.id);
  // (Up to the wild crops: the doors that follow them are checked in registry.test.mjs.)
  const blocks = vanilla.filter((id) => id > B.CHEST_W && id <= B.WILD_FLAX && !ITEMS[id]);
  assert.deepEqual(blocks, [B.PUMPKIN, B.WILD_WHEAT, B.WILD_CARROT, B.WILD_POTATO, B.WILD_TOMATO, B.WILD_FLAX]);
  const items = vanilla.filter((id) => ITEMS[id] && id > I.HOE_SKY && id <= I.PUMPKIN_SEEDS);
  assert.deepEqual(items, ['WHEAT_SEEDS', 'WHEAT', 'CARROT', 'POTATO', 'TOMATO_SEEDS', 'TOMATO', 'FLAX_SEEDS', 'FLAX_FIBRE', 'PUMPKIN_SEEDS'].map((k) => I[k]));
  // Farmland and every crop stage are hidden.
  for (const k of ['FARMLAND', 'FARMLAND_WET', 'WHEAT_CROP_0', 'WHEAT_CROP_3', 'PUMPKIN_VINE_2']) assert.equal(BLOCKS[B[k]].creative, false, k);
  assert.deepEqual([ITEMS[I.CARROT].food, ITEMS[I.CARROT].sat, ITEMS[I.POTATO].food, ITEMS[I.POTATO].sat, ITEMS[I.TOMATO].food, ITEMS[I.TOMATO].sat],
    [2, 1.2, 1, 0.6, 2, 1.2]);
  assert.equal(ITEMS[I.WHEAT_SEEDS].plants, B.WHEAT_CROP_0);
  assert.equal(ITEMS[I.CARROT].plants, B.CARROT_CROP_0);
  assert.equal(ITEMS[I.PUMPKIN_SEEDS].plants, B.PUMPKIN_VINE_0);
  assert.equal(ITEMS[I.WHEAT].plants, undefined);
});

// ---------- foods (section 5, task 2) ----------

test('foods: six items follow the Pumpkin Seeds, in order, with their food values', () => {
  const keys = ['BREAD', 'BAKED_POTATO', 'ROASTED_CARROT', 'BOWL', 'TOMATO_SOUP', 'PUMPKIN_PIE'];
  keys.forEach((k, i) => assert.equal(I[k], 333 + i, `I.${k}`));
  const values = (k) => [ITEMS[I[k]].food, ITEMS[I[k]].sat];
  assert.deepEqual(values('BREAD'), [5, 6]);
  assert.deepEqual(values('BAKED_POTATO'), [5, 5]);
  assert.deepEqual(values('ROASTED_CARROT'), [4, 4.8]);
  assert.deepEqual(values('TOMATO_SOUP'), [7, 8.4]);
  assert.deepEqual(values('PUMPKIN_PIE'), [8, 6.4]);
  assert.equal(ITEMS[I.BOWL].food, undefined);
  assert.equal(ITEMS[I.BOWL].category, 'materials');
  assert.equal(ITEMS[I.TOMATO_SOUP].stack, 16);
  assert.equal(ITEMS[I.TOMATO_SOUP].returns, I.BOWL);
  assert.equal(ITEMS[I.BREAD].stack, 64);
  for (const k of keys) if (k !== 'TOMATO_SOUP') assert.equal(ITEMS[I[k]].returns, undefined, k);
  for (const k of keys) if (k !== 'BOWL') assert.equal(ITEMS[I[k]].category, 'food', k);
  // Each has its own sprite, after the Pumpkin Seeds'.
  keys.forEach((k, i) => assert.equal(ITEMS[I[k]].tile, ITEMS[I.PUMPKIN_SEEDS].tile + 1 + i, `${k} tile`));
});

// ---------- armor (section 5, task 3) ----------

test('armor: the creative palette gains exactly the 24 pieces, under Tools, after the foods', async () => {
  const { ARMOR_SETS, ARMOR_PIECES } = await import('../../src/content.js');
  const vanilla = creativeItems().filter((e) => !(BLOCKS[e.id]?.mod || ITEMS[e.id]?.mod));
  const added = vanilla.filter((e) => ITEMS[e.id] && e.id > I.PUMPKIN_PIE && e.id <= I.BOOTS_EMBER);
  const want = ARMOR_SETS.flatMap((s) => ARMOR_PIECES.map((p) => I[`${p}_${s.key}`]));
  assert.deepEqual(added.map((e) => e.id), want);
  assert.equal(want.length, 24);
  assert.ok(added.every((e) => e.category === 'tools'));
  assert.deepEqual(ARMOR_SETS.map((s) => [s.key, s.name, s.material, s.points.join(','), s.dur]), [
    ['LEATHER', 'Leather', 'LEATHER', '1,2,2,1', 50],
    ['COPPER', 'Copper', 'COPPER_INGOT', '1,3,3,1', 90],
    ['BRONZE', 'Bronze', 'BRONZE_INGOT', '2,4,3,1', 140],
    ['IRON', 'Iron', 'IRON_INGOT', '2,5,4,2', 200],
    ['SKY', 'Skyglass', 'SHARD', '3,6,5,2', 340],
    ['EMBER', 'Emberforged', 'EMBERSTEEL_INGOT', '4,7,6,3', 520],
  ]);
  assert.deepEqual(ARMOR_PIECES, ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS']);
});

test('buckets: the creative palette gains the three buckets under Tools, after the armor, with sprites from 856', () => {
  const added = creativeItems().filter((e) => ITEMS[e.id] && !ITEMS[e.id].mod && e.id > I.BOOTS_EMBER);
  assert.deepEqual(added.map((e) => [e.id, e.category]), [[I.BUCKET, 'tools'], [I.WATER_BUCKET, 'tools'], [I.LAVA_BUCKET, 'tools']]);
  assert.deepEqual([I.BUCKET, I.WATER_BUCKET, I.LAVA_BUCKET].map((id) => ITEMS[id].tile), [856, 857, 858]);
});

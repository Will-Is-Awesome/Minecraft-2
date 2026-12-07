// The registry helpers: addBlock, addItem and the tile table. This file registers throwaway
// entries, so it runs on its own (node --test gives every file its own process).
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, T, BLOCKS, BLOCK_KEYS, VANILLA_HIGH, VANILLA_TILES, addBlock, defineBlock } from '../../src/blocks.js';
import { I, ITEMS, ADDED_ITEM_TILES, addItem } from '../../src/items.js';

test('tile indices in T are all different', () => {
  const seen = new Map();
  for (const [k, v] of Object.entries(T)) {
    assert.ok(!seen.has(v), `T.${k} and T.${seen.get(v)} are both ${v}`);
    seen.set(v, k);
  }
});

test('every visible block uses tiles within the game\'s range', () => {
  for (let id = 0; id < BLOCKS.length; id++) {
    const b = BLOCKS[id];
    if (b.shape === 'none' || b.mod) continue;
    for (const side of ['top', 'side', 'bottom', 'front']) {
      const t = b[side];
      if (side === 'front' && t === undefined) continue; // only facing blocks have a front
      assert.ok(Number.isInteger(t) && t >= VANILLA_TILES.first && t <= VANILLA_TILES.last, `${b.name} (${id}).${side} = ${t}`);
    }
  }
});

// The high block ids in id order, from 16384: every one registered at a917d19 (main before
// section 4), then section 4's blocks at the end. Ids are append-only.
const HIGH_KEYS = [
  'SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE', 'SANDSTONE', 'RED_SANDSTONE', 'COARSE_DIRT',
  'MUD', 'CLAY', 'BLACK_SAND', 'PACKED_ICE', 'SALT_BLOCK', 'MOSS', 'ASH', 'MAGMA', 'REDWOOD_LOG', 'REDWOOD_LEAVES',
  'ACACIA_LOG', 'ACACIA_LEAVES', 'PALM_LOG', 'PALM_LEAVES', 'MANGROVE_LOG', 'MANGROVE_LEAVES', 'MAPLE_LOG',
  'MAPLE_LEAVES', 'GLOWCAP_STEM', 'GLOWCAP_CAP', 'PETRIFIED_LOG', 'FOSSIL_STONE', 'SKYGLASS_CRYSTAL', 'CAVE_CRYSTAL',
  'CORAL_ROSE', 'CORAL_AZURE', 'CORAL_GOLD', 'FERN', 'REEDS', 'SHRUB', 'DRY_GRASS', 'FLOWER_BLUE', 'FLOWER_WHITE',
  'FLOWER_VIOLET', 'FLOWER_ORANGE', 'MUSHROOM_TAN', 'MUSHROOM_SPOTTED', 'GLOWSHROOM', 'CAVE_MOSS_TUFT', 'STONE_SLAB',
  'STONE_SLAB_TOP', 'STONE_STAIRS_N', 'STONE_STAIRS_E', 'STONE_STAIRS_S', 'STONE_STAIRS_W', 'PLANKS_SLAB',
  'PLANKS_SLAB_TOP', 'PLANKS_STAIRS_N', 'PLANKS_STAIRS_E', 'PLANKS_STAIRS_S', 'PLANKS_STAIRS_W', 'POLISHED_STONE',
  'STONE_BRICKS', 'STONE_BRICKS_SLAB', 'STONE_BRICKS_SLAB_TOP', 'STONE_BRICKS_STAIRS_N', 'STONE_BRICKS_STAIRS_E',
  'STONE_BRICKS_STAIRS_S', 'STONE_BRICKS_STAIRS_W', 'COBBLE_SLAB', 'COBBLE_SLAB_TOP', 'COBBLE_STAIRS_N',
  'COBBLE_STAIRS_E', 'COBBLE_STAIRS_S', 'COBBLE_STAIRS_W', 'COBBLED_SLATE', 'POLISHED_SLATE', 'SLATE_BRICKS',
  'SLATE_SLAB', 'SLATE_SLAB_TOP', 'SLATE_STAIRS_N', 'SLATE_STAIRS_E', 'SLATE_STAIRS_S', 'SLATE_STAIRS_W',
  'SLATE_BRICKS_SLAB', 'SLATE_BRICKS_SLAB_TOP', 'SLATE_BRICKS_STAIRS_N', 'SLATE_BRICKS_STAIRS_E',
  'SLATE_BRICKS_STAIRS_S', 'SLATE_BRICKS_STAIRS_W', 'COBBLED_SLATE_SLAB', 'COBBLED_SLATE_SLAB_TOP',
  'COBBLED_SLATE_STAIRS_N', 'COBBLED_SLATE_STAIRS_E', 'COBBLED_SLATE_STAIRS_S', 'COBBLED_SLATE_STAIRS_W',
  'COBBLED_DEEPSTONE', 'POLISHED_DEEPSTONE', 'DEEPSTONE_BRICKS', 'DEEPSTONE_SLAB', 'DEEPSTONE_SLAB_TOP',
  'DEEPSTONE_STAIRS_N', 'DEEPSTONE_STAIRS_E', 'DEEPSTONE_STAIRS_S', 'DEEPSTONE_STAIRS_W', 'DEEPSTONE_BRICKS_SLAB',
  'DEEPSTONE_BRICKS_SLAB_TOP', 'DEEPSTONE_BRICKS_STAIRS_N', 'DEEPSTONE_BRICKS_STAIRS_E', 'DEEPSTONE_BRICKS_STAIRS_S',
  'DEEPSTONE_BRICKS_STAIRS_W', 'COBBLED_DEEPSTONE_SLAB', 'COBBLED_DEEPSTONE_SLAB_TOP', 'COBBLED_DEEPSTONE_STAIRS_N',
  'COBBLED_DEEPSTONE_STAIRS_E', 'COBBLED_DEEPSTONE_STAIRS_S', 'COBBLED_DEEPSTONE_STAIRS_W', 'POLISHED_GRANITE',
  'GRANITE_BRICKS', 'GRANITE_SLAB', 'GRANITE_SLAB_TOP', 'GRANITE_STAIRS_N', 'GRANITE_STAIRS_E', 'GRANITE_STAIRS_S',
  'GRANITE_STAIRS_W', 'GRANITE_BRICKS_SLAB', 'GRANITE_BRICKS_SLAB_TOP', 'GRANITE_BRICKS_STAIRS_N',
  'GRANITE_BRICKS_STAIRS_E', 'GRANITE_BRICKS_STAIRS_S', 'GRANITE_BRICKS_STAIRS_W', 'POLISHED_LIMESTONE',
  'LIMESTONE_BRICKS', 'LIMESTONE_SLAB', 'LIMESTONE_SLAB_TOP', 'LIMESTONE_STAIRS_N', 'LIMESTONE_STAIRS_E',
  'LIMESTONE_STAIRS_S', 'LIMESTONE_STAIRS_W', 'LIMESTONE_BRICKS_SLAB', 'LIMESTONE_BRICKS_SLAB_TOP',
  'LIMESTONE_BRICKS_STAIRS_N', 'LIMESTONE_BRICKS_STAIRS_E', 'LIMESTONE_BRICKS_STAIRS_S', 'LIMESTONE_BRICKS_STAIRS_W',
  'POLISHED_BASALT', 'BASALT_BRICKS', 'BASALT_SLAB', 'BASALT_SLAB_TOP', 'BASALT_STAIRS_N', 'BASALT_STAIRS_E',
  'BASALT_STAIRS_S', 'BASALT_STAIRS_W', 'BASALT_BRICKS_SLAB', 'BASALT_BRICKS_SLAB_TOP', 'BASALT_BRICKS_STAIRS_N',
  'BASALT_BRICKS_STAIRS_E', 'BASALT_BRICKS_STAIRS_S', 'BASALT_BRICKS_STAIRS_W', 'POLISHED_MARBLE', 'MARBLE_BRICKS',
  'MARBLE_SLAB', 'MARBLE_SLAB_TOP', 'MARBLE_STAIRS_N', 'MARBLE_STAIRS_E', 'MARBLE_STAIRS_S', 'MARBLE_STAIRS_W',
  'MARBLE_BRICKS_SLAB', 'MARBLE_BRICKS_SLAB_TOP', 'MARBLE_BRICKS_STAIRS_N', 'MARBLE_BRICKS_STAIRS_E',
  'MARBLE_BRICKS_STAIRS_S', 'MARBLE_BRICKS_STAIRS_W', 'POLISHED_SANDSTONE', 'SANDSTONE_BRICKS', 'SANDSTONE_SLAB',
  'SANDSTONE_SLAB_TOP', 'SANDSTONE_STAIRS_N', 'SANDSTONE_STAIRS_E', 'SANDSTONE_STAIRS_S', 'SANDSTONE_STAIRS_W',
  'SANDSTONE_BRICKS_SLAB', 'SANDSTONE_BRICKS_SLAB_TOP', 'SANDSTONE_BRICKS_STAIRS_N', 'SANDSTONE_BRICKS_STAIRS_E',
  'SANDSTONE_BRICKS_STAIRS_S', 'SANDSTONE_BRICKS_STAIRS_W', 'POLISHED_RED_SANDSTONE', 'RED_SANDSTONE_BRICKS',
  'RED_SANDSTONE_SLAB', 'RED_SANDSTONE_SLAB_TOP', 'RED_SANDSTONE_STAIRS_N', 'RED_SANDSTONE_STAIRS_E',
  'RED_SANDSTONE_STAIRS_S', 'RED_SANDSTONE_STAIRS_W', 'RED_SANDSTONE_BRICKS_SLAB', 'RED_SANDSTONE_BRICKS_SLAB_TOP',
  'RED_SANDSTONE_BRICKS_STAIRS_N', 'RED_SANDSTONE_BRICKS_STAIRS_E', 'RED_SANDSTONE_BRICKS_STAIRS_S',
  'RED_SANDSTONE_BRICKS_STAIRS_W', 'OAK_SAPLING', 'BIRCH_PLANKS', 'BIRCH_SAPLING', 'BIRCH_PLANKS_SLAB',
  'BIRCH_PLANKS_SLAB_TOP', 'BIRCH_PLANKS_STAIRS_N', 'BIRCH_PLANKS_STAIRS_E', 'BIRCH_PLANKS_STAIRS_S',
  'BIRCH_PLANKS_STAIRS_W', 'PINE_PLANKS', 'PINE_SAPLING', 'PINE_PLANKS_SLAB', 'PINE_PLANKS_SLAB_TOP',
  'PINE_PLANKS_STAIRS_N', 'PINE_PLANKS_STAIRS_E', 'PINE_PLANKS_STAIRS_S', 'PINE_PLANKS_STAIRS_W', 'REDWOOD_PLANKS',
  'REDWOOD_SAPLING', 'REDWOOD_PLANKS_SLAB', 'REDWOOD_PLANKS_SLAB_TOP', 'REDWOOD_PLANKS_STAIRS_N',
  'REDWOOD_PLANKS_STAIRS_E', 'REDWOOD_PLANKS_STAIRS_S', 'REDWOOD_PLANKS_STAIRS_W', 'ACACIA_PLANKS', 'ACACIA_SAPLING',
  'ACACIA_PLANKS_SLAB', 'ACACIA_PLANKS_SLAB_TOP', 'ACACIA_PLANKS_STAIRS_N', 'ACACIA_PLANKS_STAIRS_E',
  'ACACIA_PLANKS_STAIRS_S', 'ACACIA_PLANKS_STAIRS_W', 'PALM_PLANKS', 'PALM_SAPLING', 'PALM_PLANKS_SLAB',
  'PALM_PLANKS_SLAB_TOP', 'PALM_PLANKS_STAIRS_N', 'PALM_PLANKS_STAIRS_E', 'PALM_PLANKS_STAIRS_S',
  'PALM_PLANKS_STAIRS_W', 'MANGROVE_PLANKS', 'MANGROVE_SAPLING', 'MANGROVE_PLANKS_SLAB', 'MANGROVE_PLANKS_SLAB_TOP',
  'MANGROVE_PLANKS_STAIRS_N', 'MANGROVE_PLANKS_STAIRS_E', 'MANGROVE_PLANKS_STAIRS_S', 'MANGROVE_PLANKS_STAIRS_W',
  'MAPLE_PLANKS', 'MAPLE_SAPLING', 'MAPLE_PLANKS_SLAB', 'MAPLE_PLANKS_SLAB_TOP', 'MAPLE_PLANKS_STAIRS_N',
  'MAPLE_PLANKS_STAIRS_E', 'MAPLE_PLANKS_STAIRS_S', 'MAPLE_PLANKS_STAIRS_W', 'GLASS_WHITE', 'TERRACOTTA_WHITE',
  'GLASS_GREY', 'TERRACOTTA_GREY', 'GLASS_BLACK', 'TERRACOTTA_BLACK', 'GLASS_RED', 'TERRACOTTA_RED', 'GLASS_ORANGE',
  'TERRACOTTA_ORANGE', 'GLASS_YELLOW', 'TERRACOTTA_YELLOW', 'GLASS_GREEN', 'TERRACOTTA_GREEN', 'GLASS_CYAN',
  'TERRACOTTA_CYAN', 'GLASS_BLUE', 'TERRACOTTA_BLUE', 'GLASS_VIOLET', 'TERRACOTTA_VIOLET', 'GLASS_PINK',
  'TERRACOTTA_PINK', 'GLASS_BROWN', 'TERRACOTTA_BROWN', 'MOSSY_COBBLE', 'MUD_BRICKS', 'SALT_BRICKS', 'SNOW_BRICKS',
  'ICE_BRICKS', 'LANTERN_COPPER', 'LANTERN_SILVER', 'GLOW_LAMP', 'FLOWER_PINK', 'FLOWER_CYAN', 'TALL_FERN',
  'CATTAIL', 'CACTUS_FLOWER', 'BARREL_CACTUS', 'VINE_TUFT', 'MUSHROOM_RED', 'CORAL_VIOLET', 'DEEP_COAL_ORE',
  'COPPER_ORE', 'DEEP_COPPER_ORE', 'TIN_ORE', 'DEEP_TIN_ORE', 'IRON_ORE', 'DEEP_IRON_ORE', 'SILVER_ORE',
  'DEEP_SILVER_ORE', 'GOLD_ORE', 'DEEP_GOLD_ORE', 'RUBY_ORE', 'DEEP_RUBY_ORE', 'SAPPHIRE_ORE', 'DEEP_SAPPHIRE_ORE',
  'TOPAZ_ORE', 'DEEP_TOPAZ_ORE', 'DEEP_SKYGLASS_ORE', 'EMBERSTONE_ORE', 'COAL_BLOCK', 'COPPER_BLOCK', 'TIN_BLOCK',
  'BRONZE_BLOCK', 'IRON_BLOCK', 'SILVER_BLOCK', 'GOLD_BLOCK', 'RUBY_BLOCK', 'SAPPHIRE_BLOCK', 'TOPAZ_BLOCK',
  'SKYGLASS_BLOCK', 'EMBERSTEEL_BLOCK', 'LAVA', 'LAVA_FLOW_1', 'LAVA_FLOW_2', 'LAVA_FLOW_3', 'EMBERGLASS',
  // Section 4 (crafting and smelting).
  'CRAFTING_TABLE', 'FURNACE_N', 'FURNACE_E', 'FURNACE_S', 'FURNACE_W',
  'FURNACE_LIT_N', 'FURNACE_LIT_E', 'FURNACE_LIT_S', 'FURNACE_LIT_W', 'CHEST_N', 'CHEST_E', 'CHEST_S', 'CHEST_W',
  // Section 5 (farming).
  'FARMLAND', 'FARMLAND_WET', 'WHEAT_CROP_0', 'WHEAT_CROP_1', 'WHEAT_CROP_2', 'WHEAT_CROP_3',
  'CARROT_CROP_0', 'CARROT_CROP_1', 'CARROT_CROP_2', 'CARROT_CROP_3', 'POTATO_CROP_0', 'POTATO_CROP_1', 'POTATO_CROP_2',
  'POTATO_CROP_3', 'TOMATO_CROP_0', 'TOMATO_CROP_1', 'TOMATO_CROP_2', 'TOMATO_CROP_3', 'FLAX_CROP_0', 'FLAX_CROP_1',
  'FLAX_CROP_2', 'FLAX_CROP_3', 'PUMPKIN_VINE_0', 'PUMPKIN_VINE_1', 'PUMPKIN_VINE_2', 'PUMPKIN', 'WILD_WHEAT',
  'WILD_CARROT', 'WILD_POTATO', 'WILD_TOMATO', 'WILD_FLAX',
  // Section 5 (doors): 32 states each, half, then facing, then hinge, then closed / open.
  ...['OAK', 'BIRCH', 'PINE', 'REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE', 'IRON'].flatMap((kind) =>
    ['L', 'U'].flatMap((half) => ['N', 'E', 'S', 'W'].flatMap((facing) => ['L', 'R'].flatMap((hinge) =>
      ['C', 'O'].map((state) => `${kind}_DOOR_${half}${facing}${hinge}${state}`))))),
  // Section 5 (trapdoors): 16 states each, half, then facing, then closed / open; then the ladder.
  ...['OAK', 'BIRCH', 'PINE', 'REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE'].flatMap((kind) =>
    ['B', 'T'].flatMap((half) => ['N', 'E', 'S', 'W'].flatMap((facing) =>
      ['C', 'O'].map((state) => `${kind}_TRAPDOOR_${half}${facing}${state}`)))),
  'LADDER_N', 'LADDER_E', 'LADDER_S', 'LADDER_W',
];

test('block ids from a917d19 are pinned, and sections 4 and 5\'s blocks follow them', () => {
  assert.equal(HIGH_KEYS.indexOf('EMBERGLASS'), 333);
  HIGH_KEYS.forEach((k, i) => {
    assert.equal(B[k], VANILLA_HIGH.first + i, `B.${k}`);
    assert.equal(BLOCK_KEYS[VANILLA_HIGH.first + i], k, `BLOCK_KEYS[${VANILLA_HIGH.first + i}]`);
  });
  // The aliases name the north-facing form.
  assert.equal(B.FURNACE, B.FURNACE_N);
  assert.equal(B.FURNACE_LIT, B.FURNACE_LIT_N);
  assert.equal(B.CHEST, B.CHEST_N);
  // Section 5's farming blocks follow the chest, and its items the sky hoe.
  assert.equal(B.FARMLAND, 16731);
  assert.equal(B.WILD_FLAX, 16761);
  assert.equal(I.WHEAT_SEEDS, 324);
  assert.equal(I.PUMPKIN_SEEDS, 332);
  // Doors follow the wild crops: B.<KIND>_DOOR is the first of its 32 states.
  assert.equal(B.OAK_DOOR, 16762);
  assert.equal(B.OAK_DOOR, B.OAK_DOOR_LNLC);
  assert.equal(B.IRON_DOOR, 17018);
  assert.equal(B.IRON_DOOR_UWRO, 17049);
  // Trapdoors follow the doors, then the ladder.
  assert.equal(B.OAK_TRAPDOOR, 17050);
  assert.equal(B.OAK_TRAPDOOR, B.OAK_TRAPDOOR_BNC);
  assert.equal(B.MAPLE_TRAPDOOR_TWO, 17177);
  assert.equal(B.LADDER, 17178);
  assert.equal(B.LADDER, B.LADDER_N);
  assert.equal(B.LADDER_W, 17181);
  assert.equal(HIGH_KEYS.length, 17182 - VANILLA_HIGH.first);
  const items = ['WHEAT_SEEDS', 'WHEAT', 'CARROT', 'POTATO', 'TOMATO_SEEDS', 'TOMATO', 'FLAX_SEEDS', 'FLAX_FIBRE', 'PUMPKIN_SEEDS'];
  items.forEach((k, i) => assert.equal(I[k], 324 + i, `I.${k}`));
});

test('no key names both a block and an item', () => {
  assert.deepEqual(Object.keys(B).filter((k) => k in I), []);
});

test('addBlock hands out the next ids in VANILLA_HIGH and records the key', () => {
  const highest = Math.max(...Object.values(B).filter((id) => id >= VANILLA_HIGH.first && id <= VANILLA_HIGH.last));
  const a = addBlock('TEST_BLOCK_A', defineBlock('Test A', T.STONE, T.STONE, T.STONE, { category: 'stone' }));
  const b = addBlock('TEST_BLOCK_B', defineBlock('Test B', T.DIRT, T.DIRT, T.DIRT, { category: 'natural' }));
  assert.equal(a, highest + 1);
  assert.equal(b, a + 1);
  assert.equal(B.TEST_BLOCK_A, a);
  assert.equal(BLOCK_KEYS[a], 'TEST_BLOCK_A');
  assert.equal(BLOCK_KEYS[b], 'TEST_BLOCK_B');
  assert.equal(BLOCKS[b].name, 'Test B');
  assert.throws(() => addBlock('TEST_BLOCK_A', defineBlock('Again', T.STONE)), /already exists/);
  assert.throws(() => addBlock('STONE', defineBlock('Stone again', T.STONE)), /already exists/);
  // A refused key takes no id.
  assert.equal(addBlock('TEST_BLOCK_C', defineBlock('Test C', T.STONE)), b + 1);
});

test('addItem hands out ids from 275 and sprite tiles from 768', () => {
  // The game's own added items come first (CLAY_BALL is the first, at 275 with sprite 768).
  assert.equal(I.CLAY_BALL, 275);
  assert.equal(ITEMS[I.CLAY_BALL].tile, ADDED_ITEM_TILES.first);
  const last = Math.max(...Object.values(I));
  const first = addItem('TEST_ITEM_A', 'Test Item A');
  assert.equal(first, last + 1);
  assert.equal(ITEMS[first].tile, ITEMS[last].tile + 1);
  assert.equal(ADDED_ITEM_TILES.first, 768);
  const tool = addItem('TEST_ITEM_B', 'Test Tool', { tool: { type: 'pickaxe', tier: 2, speed: 4, dur: 10, dmg: 2 } });
  assert.equal(tool, first + 1);
  assert.equal(ITEMS[tool].tile, ITEMS[first].tile + 1);
  assert.equal(ITEMS[tool].stack, 1);
  assert.equal(ITEMS[tool].category, 'tools');
  assert.equal(I.TEST_ITEM_B, tool);
  assert.throws(() => addItem('TEST_ITEM_A', 'Again'), /already exists/);
});

test('addItem takes no id or tile when the definition is refused', () => {
  const before = addItem('TEST_ITEM_C', 'Test Item C');
  assert.throws(() => addItem('TEST_ITEM_BAD', 'Bad', null));
  assert.throws(() => addItem('TEST_ITEM_BAD2', ''));
  assert.ok(!('TEST_ITEM_BAD' in I) && !('TEST_ITEM_BAD2' in I));
  const after = addItem('TEST_ITEM_D', 'Test Item D');
  assert.equal(after, before + 1);
  assert.equal(ITEMS[after].tile, ITEMS[before].tile + 1);
});

test('doors: withState names the state asked for; only the nine first states are in the palette', async () => {
  const { withState } = await import('../../src/blocks.js');
  const { creativeItems } = await import('../../src/items.js');
  assert.equal(BLOCK_KEYS[withState(B.OAK_DOOR, { open: true })], 'OAK_DOOR_LNLO');
  assert.equal(BLOCK_KEYS[withState(B.OAK_DOOR, { half: 'upper', facing: 'w', hinge: 'r' })], 'OAK_DOOR_UWRC');
  assert.equal(withState(B.IRON_DOOR_UWRO, { half: 'lower', facing: 'n', hinge: 'l', open: false }), B.IRON_DOOR);
  assert.equal(withState(B.STONE, { open: true }), B.STONE, 'a block without variants is itself');
  assert.throws(() => withState(B.OAK_DOOR, { facing: 'up' }), /facing/);
  const kinds = ['OAK', 'BIRCH', 'PINE', 'REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE', 'IRON'];
  const pal = creativeItems().map((e) => e.id).filter((id) => id > B.WILD_FLAX && id <= B.IRON_DOOR_UWRO);
  assert.deepEqual(pal, kinds.map((k) => B[`${k}_DOOR`]));
  for (const k of kinds) {
    const first = B[`${k}_DOOR`], d = BLOCKS[first];
    for (let i = 0; i < 32; i++) {
      const b = BLOCKS[first + i];
      assert.equal(b.door, true);
      assert.equal(b.toggle, true);
      assert.equal(b.item, first);
      assert.equal(b.variants, d.variants, 'one shared variants table');
      assert.equal(b.name, d.name);
      assert.equal(b.icon, BLOCKS[first + 16].top, 'the icon is the upper tile');
    }
  }
});

test('trapdoors and the ladder: their states, drops and the nine palette entries', async () => {
  const { withState, blockDrops } = await import('../../src/blocks.js');
  const { creativeItems } = await import('../../src/items.js');
  const { WOODS } = await import('../../src/content.js');
  assert.equal(BLOCK_KEYS[withState(B.OAK_TRAPDOOR, { open: true })], 'OAK_TRAPDOOR_BNO');
  assert.equal(BLOCK_KEYS[withState(B.OAK_TRAPDOOR, { half: 'top', facing: 'e' })], 'OAK_TRAPDOOR_TEC');
  assert.throws(() => withState(B.OAK_TRAPDOOR, { hinge: 'l' }), /hinge/);
  // Nine palette entries after the doors: the eight trapdoors' first states and the north ladder.
  const pal = creativeItems().map((e) => e.id).filter((id) => id > B.IRON_DOOR_UWRO && id <= B.LADDER_W);
  assert.deepEqual(pal, [...WOODS.map((w) => B[`${w.key}_TRAPDOOR`]), B.LADDER]);
  assert.equal(WOODS.length, 8);
  for (const w of WOODS) {
    const first = B[`${w.key}_TRAPDOOR`], d = BLOCKS[first];
    assert.equal(d.name, `${w.name} Trapdoor`);
    assert.equal(d.hardness, 3);
    assert.equal(d.tool, 'axe');
    assert.equal(d.sound, 'wood');
    assert.equal(d.category, 'wood');
    for (let i = 0; i < 16; i++) {
      const b = BLOCKS[first + i];
      assert.equal(b.shape, 'trapdoor');
      assert.equal(b.toggle, true);
      assert.equal(b.item, first);
      assert.equal(b.variants, d.variants);
      assert.equal(b.top, d.top, 'one tile each');
      assert.equal(b.side, d.top);
      assert.deepEqual(blockDrops(first + i), [[first, 1]], `${BLOCK_KEYS[first + i]} drops the trapdoor`);
    }
  }
  // Tiles: one per trapdoor, then the ladder's, each new.
  const tiles = [...WOODS.map((w) => BLOCKS[B[`${w.key}_TRAPDOOR`]].top), BLOCKS[B.LADDER].side];
  assert.equal(new Set(tiles).size, 9);
  for (let i = 1; i < 9; i++) assert.equal(tiles[i], tiles[0] + i);
  assert.equal(tiles[0], BLOCKS[B.IRON_DOOR].side + 1, 'after the last door tile');
  const attach = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  for (const f of ['N', 'E', 'S', 'W']) {
    const b = BLOCKS[B[`LADDER_${f}`]];
    assert.equal(b.name, 'Ladder');
    assert.equal(b.shape, 'ladder');
    assert.deepEqual(b.attach, attach[f], `LADDER_${f} attach points at its wall`);
    assert.equal(b.climb, true);
    assert.equal(b.cutout, true);
    assert.equal(b.hardness, 0.4);
    assert.equal(b.tool, 'axe');
    assert.equal(b.sound, 'wood');
    assert.equal(b.category, 'utility');
    assert.deepEqual(blockDrops(B[`LADDER_${f}`]), [[B.LADDER, 1]]);
  }
});

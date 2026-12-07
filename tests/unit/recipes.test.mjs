import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { I, ITEMS } from '../../src/items.js';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, toolKey } from '../../src/content.js';
import {
  RECIPES, recipeSize, needsTable, isBulk, matchGrid, SMELTS, smeltResult, FUELS, fuelTime, fuelReturn, SMELT_SECONDS,
  ingredientsOf, discovered, recipeMatches,
} from '../../src/recipes.js';

const find = (id) => RECIPES.find((r) => r.out[0] === id);
// A grid of w×w from rows of item ids or null: rows(3, [a, b, c], ...).
const grid = (w, ...rows) => {
  const cells = new Array(w * w).fill(null);
  rows.forEach((row, y) => row.forEach((id, x) => { cells[y * w + x] = id ?? null; }));
  return cells;
};
const _ = null;
const P = B.PLANKS, S = I.STICK;

test('a pickaxe pattern matches in a 3×3 grid and not in a 2×2', () => {
  assert.equal(matchGrid(grid(3, [P, P, P], [_, S, _], [_, S, _]), 3)?.out[0], I.PICK_WOOD);
  assert.equal(matchGrid(grid(3, [P, P, P], [S, _, _], [S, _, _]), 3), null);
  assert.equal(matchGrid(grid(3, [P, _, P], [_, S, P], [_, S, _]), 3), null);
  assert.equal(matchGrid(grid(2, [P, P], [S, S]), 2), null);
});

test('a pattern matches anywhere and mirrored', () => {
  const axe = (r) => r?.out[0] === I.AXE_WOOD;
  assert.ok(axe(matchGrid(grid(3, [P, P, _], [P, S, _], [_, S, _]), 3)));
  assert.ok(axe(matchGrid(grid(3, [_, P, P], [_, P, S], [_, _, S]), 3)));
  assert.ok(axe(matchGrid(grid(3, [P, P, _], [S, P, _], [S, _, _]), 3)), 'mirrored');
  assert.ok(axe(matchGrid(grid(3, [_, P, P], [_, S, P], [_, S, _]), 3)), 'mirrored, right');
  // Sticks: P over P in each of the 2 columns of a 2×2 and the 3×2 positions of a 3×3.
  let n = 0;
  for (const w of [2, 3]) {
    for (let y = 0; y + 2 <= w; y++) {
      for (let x = 0; x < w; x++) {
        const cells = new Array(w * w).fill(null);
        cells[y * w + x] = B.BIRCH_PLANKS;
        cells[(y + 1) * w + x] = B.PALM_PLANKS;
        assert.equal(matchGrid(cells, w)?.out[0], I.STICK, `w ${w} at ${x},${y}`);
        n++;
      }
    }
  }
  assert.equal(n, 2 + 6);
});

test('extra items stop a match', () => {
  assert.equal(matchGrid(grid(3, [P, P, P], [_, S, _], [_, S, S]), 3), null);
  assert.equal(matchGrid(grid(2, [P, _], [P, S]), 2), null);
  assert.equal(matchGrid(grid(3, [I.COPPER_INGOT, I.COPPER_INGOT, I.COPPER_INGOT], [I.TIN_INGOT, P, _]), 3), null);
});

test('any-of ingredients mix', () => {
  assert.equal(matchGrid(grid(3, [B.PLANKS, B.MAPLE_PLANKS, B.PINE_PLANKS], [_, S, _], [_, S, _]), 3)?.out[0], I.PICK_WOOD);
  assert.equal(matchGrid(grid(3, [B.COBBLE, B.COBBLED_SLATE, B.COBBLED_DEEPSTONE], [_, S, _], [_, S, _]), 3)?.out[0], I.PICK_STONE);
});

test('a furnace from mixed cobblestones', () => {
  const C = B.COBBLE, L = B.COBBLED_SLATE, D = B.COBBLED_DEEPSTONE;
  assert.equal(matchGrid(grid(3, [C, L, D], [D, _, C], [L, L, C]), 3)?.out[0], B.FURNACE);
});

test('shapeless ignores position', () => {
  const Cu = I.COPPER_INGOT, Sn = I.TIN_INGOT;
  const bronze = (r) => r?.out[0] === I.BRONZE_INGOT && r.out[1] === 4;
  assert.ok(bronze(matchGrid(grid(2, [Cu, Cu], [Cu, Sn]), 2)));
  assert.ok(bronze(matchGrid(grid(2, [Sn, Cu], [Cu, Cu]), 2)));
  assert.ok(bronze(matchGrid(grid(3, [_, Cu, _], [Sn, _, Cu], [_, _, Cu]), 3)));
  assert.equal(matchGrid(grid(2, [Cu, Cu], [Cu, Cu]), 2), null);
  assert.equal(matchGrid(grid(3, [Cu, Cu, Cu], [Sn, Sn]), 3), null);
  // One log anywhere makes planks of its wood.
  assert.deepEqual(matchGrid(grid(3, [_, _, _], [_, _, B.BIRCH_LOG]), 3)?.out, [B.BIRCH_PLANKS, 4]);
});

// Lay a recipe out at the top left of a 3×3, taking option `pick` of each any-of ingredient.
function layOut(r, pick) {
  const id = (ing) => (typeof ing === 'number' ? ing : pick(ing.any));
  const cells = new Array(9).fill(null);
  if (r.pattern) {
    r.pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') cells[y * 3 + x] = id(r.key[ch]); }));
  } else {
    let i = 0;
    for (const [ing, n] of r.in) for (let k = 0; k < n; k++) cells[i++] = id(ing);
  }
  return cells;
}

test('no two recipes match the same grid', () => {
  let n = 0;
  for (const pick of [(a) => a[0], (a) => a.at(-1)]) {
    for (const r of RECIPES) {
      if (isBulk(r)) continue;
      const got = matchGrid(layOut(r, pick), 3);
      assert.equal(got, r, `${JSON.stringify(r.out)} laid out matches ${got && JSON.stringify(got.out)}`);
      n++;
    }
  }
  assert.ok(n > 200, `${n} layouts`);
});

test('needsTable', () => {
  assert.equal(needsTable(find(I.STICK)), false);
  assert.equal(needsTable(find(I.PICK_WOOD)), true);
  assert.equal(needsTable({ out: [B.STONE, 1], in: [[B.DIRT, 3], [B.SAND, 2]] }), true);
  assert.equal(needsTable({ out: [B.STONE, 1], in: [[B.DIRT, 3], [B.SAND, 1]] }), false);
  assert.deepEqual(recipeSize(find(I.PICK_WOOD)), { w: 3, h: 3, cells: 5 });
  assert.deepEqual(recipeSize(find(I.STICK)), { w: 1, h: 2, cells: 2 });
  assert.deepEqual(recipeSize(find(I.BRONZE_INGOT)), { w: 0, h: 0, cells: 4 });
});

test('needsTable for the table, furnace and chest', () => {
  assert.equal(needsTable(find(B.CRAFTING_TABLE)), false);
  assert.equal(needsTable(find(B.FURNACE)), true);
  assert.equal(needsTable(find(B.CHEST)), true);
});

test('bulk', () => {
  const r = { out: [B.GLASS, 1], in: [[B.STONE, 12]], mod: 'test' };
  RECIPES.push(r);
  try {
    assert.equal(isBulk(r), true);
    assert.equal(needsTable(r), true);
    assert.deepEqual(recipeSize(r), { w: 0, h: 0, cells: 12 });
    assert.equal(matchGrid(new Array(9).fill(B.STONE), 3), null);
    assert.equal(isBulk(find(I.BRONZE_INGOT)), false);
    assert.equal(isBulk(find(B.COAL_BLOCK)), false, 'shaped 3×3 is not bulk');
  } finally {
    RECIPES.splice(RECIPES.indexOf(r), 1);
  }
});

test('shaped recipes derive their inputs from the pattern', () => {
  const pick = find(I.PICK_COPPER);
  assert.deepEqual(pick.pattern, ['MMM', ' S ', ' S ']);
  assert.deepEqual(pick.in, [[I.COPPER_INGOT, 3], [I.STICK, 2]]);
  assert.deepEqual(find(B.LANTERN_SILVER).in, [[I.SILVER_INGOT, 4], [B.TORCH, 1]]);
  assert.deepEqual(find(B.SLATE_STAIRS_N), { out: [B.SLATE_STAIRS_N, 4], pattern: ['X  ', 'XX ', 'XXX'], key: { X: B.SLATE }, in: [[B.SLATE, 6]] });
  assert.deepEqual(find(B.SLATE_SLAB).pattern, ['XXX']);
  assert.deepEqual(find(B.GLASS_RED).in, [[B.GLASS, 8], [B.FLOWER_RED, 1]]);
  assert.deepEqual(find(B.COBBLED_SLATE), { out: [B.COBBLED_SLATE, 1], in: [[B.SLATE, 1]] });
  assert.deepEqual(find(B.BIRCH_PLANKS), { out: [B.BIRCH_PLANKS, 4], in: [[B.BIRCH_LOG, 1]] });
  // Every tool of every tier has its pattern.
  const shapes = { pickaxe: ['MMM', ' S ', ' S '], axe: ['MM', 'MS', ' S'], shovel: ['M', 'S', 'S'], sword: ['M', 'M', 'S'], hoe: ['MM', ' S', ' S'] };
  for (const t of [...TIERS, GOLD_TOOLS]) for (const type of TOOL_TYPES) assert.deepEqual(find(I[toolKey(type, t)]).pattern, shapes[type]);
});

test('smelting and fuels', () => {
  assert.deepEqual(smeltResult(I.RAW_IRON), [I.IRON_INGOT, 1]);
  assert.deepEqual(smeltResult(I.RAW_EMBERSTONE), [I.EMBERSTEEL_INGOT, 1]);
  assert.deepEqual(smeltResult(B.SAND), [B.GLASS, 1]);
  assert.deepEqual(smeltResult(B.BLACK_SAND), [B.GLASS, 1]);
  assert.deepEqual(smeltResult(B.COBBLED_DEEPSTONE), [B.DEEPSTONE, 1]);
  assert.deepEqual(smeltResult(B.COBBLE), [B.STONE, 1]);
  assert.deepEqual(smeltResult(I.CLAY_BALL), [I.BRICK_ITEM, 1]);
  assert.deepEqual(smeltResult(B.MAPLE_LOG), [I.CHARCOAL, 1]);
  assert.deepEqual(smeltResult(I.MEAT_RAW), [I.MEAT_COOKED, 1]);
  assert.deepEqual(smeltResult(B.RED_SANDSTONE), [B.POLISHED_RED_SANDSTONE, 1]);
  assert.equal(smeltResult(I.STICK), null);
  assert.ok(SMELTS.length >= 17);
  assert.equal(fuelTime(I.COAL), 64);
  assert.equal(fuelTime(I.CHARCOAL), 64);
  assert.equal(fuelTime(B.COAL_BLOCK), 576);
  assert.equal(fuelTime(B.PINE_LOG), 12);
  assert.equal(fuelTime(B.PLANKS), 6);
  assert.equal(fuelTime(B.MAPLE_PLANKS_SLAB), 3);
  assert.equal(fuelTime(I.STICK), 2);
  assert.equal(fuelTime(B.OAK_SAPLING), 2);
  assert.equal(fuelTime(B.STONE), 0);
  assert.equal(fuelTime(B.STONE_SLAB), 0);
  assert.ok(FUELS instanceof Map);
  assert.equal(SMELT_SECONDS, 8);
});

test('discovered', () => {
  const seen = new Set([I.STICK]);
  assert.ok(discovered(find(B.TORCH), seen));
  for (const t of [...TIERS, GOLD_TOOLS]) for (const type of TOOL_TYPES) assert.ok(discovered(find(I[toolKey(type, t)]), seen));
  assert.equal(discovered(find(B.GLASS_RED), seen), false);
  assert.ok(discovered(find(I.PICK_STONE), new Set([B.COBBLED_SLATE])));
  assert.deepEqual(ingredientsOf(find(I.PICK_IRON)), [I.IRON_INGOT, I.STICK]);
});

test('the furnace is not discovered from a stick', () => {
  assert.equal(discovered(find(B.FURNACE), new Set([I.STICK])), false);
});

test('the old coal stand-ins are gone', () => {
  const coal = (ing) => (typeof ing === 'number' ? ing === I.COAL : ing.any.includes(I.COAL));
  // Coal is still a material where it is not heat: the torch, the black dye, and its storage block.
  const allowed = new Set([B.TORCH, B.GLASS_BLACK, B.TERRACOTTA_BLACK, B.COAL_BLOCK]);
  const users = RECIPES.filter((r) => r.in.some(([ing]) => coal(ing))).map((r) => r.out[0]);
  assert.deepEqual(users.filter((id) => !allowed.has(id)), []);
  assert.ok(users.includes(B.TORCH));
  assert.equal(RECIPES.some((r) => r.out[0] === I.CHARCOAL), false, 'charcoal is smelted');
  assert.equal(RECIPES.some((r) => r.in.some(([ing]) => ing === I.RAW_COPPER)), false, 'ingots are smelted');
  assert.equal(RECIPES.some((r) => r.out[0] === B.GLASS), false, 'glass is smelted');
  assert.equal(RECIPES.filter((r) => r.out[0] === B.BRICK).length, 1, 'bricks only from brick items');
});

// ---------- foods (section 5, task 2) ----------

test('foods: bread, bowls, soup, pie and pumpkin seeds match when laid out', () => {
  const W = I.WHEAT, T = I.TOMATO, K = B.PUMPKIN, O = I.BOWL;
  assert.deepEqual(matchGrid(grid(3, [W, W, W]), 3)?.out, [I.BREAD, 1]);
  assert.deepEqual(matchGrid(grid(3, [_, _, _], [_, _, _], [W, W, W]), 3)?.out, [I.BREAD, 1]);
  assert.equal(matchGrid(grid(3, [W, W], [W]), 3), null, 'bread is a row');
  assert.deepEqual(matchGrid(grid(3, [P, _, B.BIRCH_PLANKS], [_, B.PINE_PLANKS, _]), 3)?.out, [I.BOWL, 4]);
  assert.deepEqual(matchGrid(grid(3, [_, _, _], [P, _, P], [_, P, _]), 3)?.out, [I.BOWL, 4]);
  assert.deepEqual(matchGrid(grid(2, [T, O], [T, T]), 2)?.out, [I.TOMATO_SOUP, 1]);
  assert.deepEqual(matchGrid(grid(3, [_, T, _], [O, _, T], [_, _, T]), 3)?.out, [I.TOMATO_SOUP, 1]);
  assert.equal(matchGrid(grid(2, [T, O], [T]), 2), null, 'soup needs three tomatoes');
  assert.deepEqual(matchGrid(grid(2, [W, K], [W]), 2)?.out, [I.PUMPKIN_PIE, 1]);
  assert.deepEqual(matchGrid(grid(2, [_, K]), 2)?.out, [I.PUMPKIN_SEEDS, 4]);
  assert.deepEqual(matchGrid(grid(3, [_, _, _], [_, _, K]), 3)?.out, [I.PUMPKIN_SEEDS, 4]);
  assert.deepEqual(find(I.BREAD).pattern, ['WWW']);
  assert.deepEqual(find(I.BOWL).pattern, ['P P', ' P ']);
  assert.deepEqual(find(I.TOMATO_SOUP), { out: [I.TOMATO_SOUP, 1], in: [[I.BOWL, 1], [I.TOMATO, 3]] });
  assert.deepEqual(find(I.PUMPKIN_PIE), { out: [I.PUMPKIN_PIE, 1], in: [[B.PUMPKIN, 1], [I.WHEAT, 2]] });
  assert.deepEqual(find(I.PUMPKIN_SEEDS), { out: [I.PUMPKIN_SEEDS, 4], in: [[B.PUMPKIN, 1]] });
});

test('foods: which need a crafting table', () => {
  assert.equal(needsTable(find(I.TOMATO_SOUP)), false);
  assert.equal(needsTable(find(I.PUMPKIN_PIE)), false);
  assert.equal(needsTable(find(I.PUMPKIN_SEEDS)), false);
  assert.equal(needsTable(find(I.BREAD)), true);
  assert.equal(needsTable(find(I.BOWL)), true);
});

test('foods: potatoes bake and carrots roast', () => {
  assert.deepEqual(smeltResult(I.POTATO), [I.BAKED_POTATO, 1]);
  assert.deepEqual(smeltResult(I.CARROT), [I.ROASTED_CARROT, 1]);
  assert.equal(smeltResult(I.TOMATO), null);
});

// ---------- armor (section 5, task 3) ----------

test('armor: all 24 pieces match their pattern and nothing else does; a crafted piece has full durability', async () => {
  const { ARMOR_SETS, ARMOR_PIECES } = await import('../../src/content.js');
  const { recipeMatches } = await import('../../src/recipes.js');
  const { CraftGrid } = await import('../../src/screens.js');
  const SHAPES = [['MMM', 'M M'], ['M M', 'MMM', 'MMM'], ['MMM', 'M M', 'M M'], ['M M', 'M M']];
  const LEATHER = [['LLL', 'LFL'], ['LFL', 'LLL', 'LLL'], ['LLL', 'LFL', 'L L'], ['LFL', 'L L']];
  const ids = { L: I.LEATHER, F: I.FLAX_FIBRE };
  // A pattern laid out in a 3×3 grid at row `oy`.
  const lay = (pattern, key, oy = 0) => {
    const cells = new Array(9).fill(null);
    pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') cells[(y + oy) * 3 + x] = key[ch]; }));
    return cells;
  };
  let n = 0;
  for (const set of ARMOR_SETS) {
    const M = I[set.material];
    assert.ok(M, set.material);
    for (let slot = 0; slot < 4; slot++) {
      const id = I[`${ARMOR_PIECES[slot]}_${set.key}`];
      const r = find(id);
      assert.ok(r, `recipe for ${ITEMS[id].name}`);
      assert.deepEqual(r.out, [id, 1]);
      const pattern = set.key === 'LEATHER' ? LEATHER[slot] : SHAPES[slot];
      const key = set.key === 'LEATHER' ? ids : { M };
      assert.deepEqual(r.pattern, pattern, ITEMS[id].name);
      for (let oy = 0; oy + pattern.length <= 3; oy++) {
        const cells = lay(pattern, key, oy);
        assert.equal(matchGrid(cells, 3), r, `${ITEMS[id].name} at row ${oy}`);
        const others = RECIPES.filter((x) => x !== r && recipeMatches(x, cells, 3));
        assert.deepEqual(others.map((x) => x.out[0]), [], `${ITEMS[id].name}: nothing else matches`);
      }
      // Every piece is three wide, even the two-row helmet and boots, so none fits the 2×2 grid.
      assert.equal(needsTable(r), true);
      const g = new CraftGrid(3);
      lay(pattern, key).forEach((c, i) => { if (c) g.cells[i] = { id: c, count: 1 }; });
      assert.deepEqual(g.take(), { id, count: 1, dur: ITEMS[id].armor.dur }, `${ITEMS[id].name} crafted whole`);
      n++;
    }
  }
  assert.equal(n, 24);
  // Leather without its flax fibre makes nothing.
  assert.equal(matchGrid(lay(SHAPES[0], { M: I.LEATHER }), 3), null);
});

// ---------- doors (section 5, task 4) ----------

test('doors: two columns of three planks make three of that species\' door; iron ingots make iron doors', async () => {
  const { WOODS, planksKey } = await import('../../src/content.js');
  const { recipeMatches } = await import('../../src/recipes.js');
  const kinds = [...WOODS.map((w) => [`${w.key}_DOOR`, B[planksKey(w)]]), ['IRON_DOOR', I.IRON_INGOT]];
  assert.equal(kinds.length, 9);
  for (const [key, m] of kinds) {
    const r = find(B[key]);
    assert.ok(r, key);
    assert.deepEqual(r.out, [B[key], 3]);
    assert.deepEqual(r.pattern, ['PP', 'PP', 'PP']);
    for (const ox of [0, 1]) {
      const cells = new Array(9).fill(null);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) cells[y * 3 + x + ox] = m;
      assert.equal(matchGrid(cells, 3), r, `${key} at column ${ox}`);
      assert.deepEqual(RECIPES.filter((x) => x !== r && recipeMatches(x, cells, 3)).map((x) => x.out[0]), [], `${key}: nothing else`);
    }
    assert.equal(needsTable(r), true);
  }
  // Mixed planks make nothing.
  const mixed = grid(3, [P, P], [P, B.BIRCH_PLANKS], [P, P]);
  assert.equal(matchGrid(mixed, 3), null);
});

// ---------- trapdoors and ladders (section 5, task 5) ----------

test('trapdoors: two rows of three of one species\' planks make two; sticks in an H make three ladders', async () => {
  const { WOODS, planksKey } = await import('../../src/content.js');
  const { recipeMatches } = await import('../../src/recipes.js');
  for (const w of WOODS) {
    const key = `${w.key}_TRAPDOOR`, m = B[planksKey(w)];
    const r = find(B[key]);
    assert.ok(r, key);
    assert.deepEqual(r.out, [B[key], 2]);
    assert.deepEqual(r.pattern, ['PPP', 'PPP']);
    for (const oy of [0, 1]) {
      const cells = new Array(9).fill(null);
      for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) cells[(y + oy) * 3 + x] = m;
      assert.equal(matchGrid(cells, 3), r, `${key} at row ${oy}`);
      assert.deepEqual(RECIPES.filter((x) => x !== r && recipeMatches(x, cells, 3)).map((x) => x.out[0]), [], `${key}: nothing else`);
    }
    assert.equal(needsTable(r), true);
  }
  assert.equal(matchGrid(grid(3, [P, P, P], [P, P, B.BIRCH_PLANKS]), 3), null, 'mixed planks make nothing');
  const ladder = find(B.LADDER);
  assert.deepEqual(ladder.out, [B.LADDER, 3]);
  assert.deepEqual(ladder.pattern, ['S S', 'SSS', 'S S']);
  const cells = grid(3, [S, _, S], [S, S, S], [S, _, S]);
  assert.equal(matchGrid(cells, 3), ladder);
  assert.deepEqual(RECIPES.filter((x) => x !== ladder && recipeMatches(x, cells, 3)).map((x) => x.out[0]), []);
  assert.equal(matchGrid(grid(3, [S, _, S], [S, S, S], [S, _, _]), 3), null);
});

test('buckets: three iron ingots in a V make one; the Bowl keeps its planks; a lava bucket is the longest fuel and leaves its bucket', async () => {
  const { stackLimit } = await import('../../src/items.js');
  const N = I.IRON_INGOT;
  const r = find(I.BUCKET);
  assert.deepEqual(r.out, [I.BUCKET, 1]);
  assert.deepEqual(r.pattern, ['I I', ' I ']);
  for (const cells of [grid(3, [N, _, N], [_, N, _]), grid(3, [_, _, _], [N, _, N], [_, N, _])]) {
    assert.equal(matchGrid(cells, 3), r);
    assert.deepEqual(RECIPES.filter((x) => x !== r && recipeMatches(x, cells, 3)).map((x) => x.out[0]), []);
  }
  assert.equal(needsTable(r), true);
  const bowlCells = grid(3, [P, _, P], [_, P, _]);
  assert.deepEqual(RECIPES.filter((x) => recipeMatches(x, bowlCells, 3)).map((x) => x.out[0]), [I.BOWL]);
  assert.equal(matchGrid(grid(3, [N, _, P], [_, N, _]), 3), null, 'ingots and planks mixed make nothing');
  assert.equal(fuelTime(I.LAVA_BUCKET), 800);
  assert.equal(Math.max(...FUELS.values()), 800);
  assert.deepEqual([...FUELS].filter(([, t]) => t === 800).map(([id]) => id), [I.LAVA_BUCKET]);
  assert.equal(fuelTime(I.BUCKET), 0);
  assert.equal(fuelTime(I.WATER_BUCKET), 0);
  assert.equal(fuelReturn(I.LAVA_BUCKET), I.BUCKET);
  assert.equal(fuelReturn(I.COAL), null);
  assert.equal(fuelReturn(B.COAL_BLOCK), null);
  assert.deepEqual([I.BUCKET, I.WATER_BUCKET, I.LAVA_BUCKET].map(stackLimit), [16, 1, 1]);
  assert.deepEqual([I.BUCKET, I.WATER_BUCKET, I.LAVA_BUCKET], [363, 364, 365]);
});

test('a fuel\'s container must be a real item', () => {
  const was = ITEMS[I.LAVA_BUCKET].returns;
  try {
    ITEMS[I.LAVA_BUCKET].returns = 99999;
    assert.equal(fuelReturn(I.LAVA_BUCKET), null);
  } finally {
    ITEMS[I.LAVA_BUCKET].returns = was;
  }
  assert.equal(fuelReturn(I.LAVA_BUCKET), I.BUCKET);
});

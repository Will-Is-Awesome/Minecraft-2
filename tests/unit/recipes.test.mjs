import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, toolKey } from '../../src/content.js';
import {
  RECIPES, recipeSize, needsTable, isBulk, matchGrid, SMELTS, smeltResult, FUELS, fuelTime, SMELT_SECONDS,
  ingredientsOf, discovered,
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
// Task 2 registers the Crafting Table, Furnace and Chest blocks.
const NO_TABLE_BLOCKS = B.CRAFTING_TABLE === undefined && 'Task 2 registers the Crafting Table, Furnace and Chest';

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

test('a furnace from mixed cobblestones', { skip: NO_TABLE_BLOCKS }, () => {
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

test('needsTable for the table, furnace and chest', { skip: NO_TABLE_BLOCKS }, () => {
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

test('the furnace is not discovered from a stick', { skip: NO_TABLE_BLOCKS }, () => {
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

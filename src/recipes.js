// Crafting recipes as grid patterns, the grid matcher, smelting and fuels.
// Loaded after items.js (it imports from it); items.js does not import this module.
import { B, BLOCKS, BLOCK_KEYS } from './blocks.js';
import { I, ITEMS, matches, isKnownItem } from './items.js';
import { STONES, WOODS, COLOURS, STORAGE, SMELTING, TIERS, GOLD_TOOLS, TOOL_TYPES, ARMOR_SETS, toolKey, planksKey, armorKey } from './content.js';

// ---------- ingredients ----------
// An ingredient is an item or block id, or { any: [ids], label }.
const ANY_LOG = { any: WOODS.map((w) => B[w.log]), label: 'any log' };
const ANY_PLANKS = { any: WOODS.map((w) => B[planksKey(w)]), label: 'any planks' };
const ANY_COAL = { any: [I.COAL, I.CHARCOAL], label: 'coal or charcoal' };
const ANY_COBBLE = { any: STONES.filter((s) => s.cobbled).map((s) => B[s.cobbled]), label: 'any cobblestone' };
// A colour's source: a B key, or I.<key> for an item.
const sourceId = (src) => (src.startsWith('I.') ? I[src.slice(2)] : B[src]);

// ---------- recipe builders ----------
/**
 * A shaped recipe: `in` is derived from the pattern (count of each key, in order of first use).
 * Mods' shaped recipes are built with it too (modding.js).
 */
export function shaped(out, pattern, key) {
  const counts = new Map();
  for (const row of pattern) {
    for (const ch of row) {
      if (ch === ' ') continue;
      if (!(ch in key)) throw new Error(`Pattern ${pattern} uses ${ch} with no key`);
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
  }
  return { out, pattern, key, in: [...counts].map(([ch, n]) => [key[ch], n]) };
}
const shapeless = (out, inputs) => ({ out, in: inputs });
const square2 = (out, x) => shaped(out, ['XX', 'XX'], { X: x });
const ring = (out, x, centre) => shaped(out, ['XXX', centre === undefined ? 'X X' : 'XCX', 'XXX'],
  centre === undefined ? { X: x } : { X: x, C: centre });

// ---------- the recipe table ----------
const TOOL_SHAPES = {
  pickaxe: ['MMM', ' S ', ' S '], axe: ['MM', 'MS', ' S'], shovel: ['M', 'S', 'S'], sword: ['M', 'M', 'S'], hoe: ['MM', ' S', ' S'],
};
const TOOL_MATERIAL = { PLANKS: ANY_PLANKS, COBBLE: ANY_COBBLE };
const toolRecipes = [];
for (const t of [...TIERS, GOLD_TOOLS]) {
  const material = t === GOLD_TOOLS ? 'GOLD_INGOT' : t.material;
  const mat = TOOL_MATERIAL[material] ?? I[material];
  for (const type of TOOL_TYPES) toolRecipes.push(shaped([I[toolKey(type, t)], 1], TOOL_SHAPES[type], { M: mat, S: I.STICK }));
}

// Armor, in slot order: helmet, chestplate, leggings, boots. Leather pieces put one Flax Fibre in a gap.
const ARMOR_SHAPES = [['MMM', 'M M'], ['M M', 'MMM', 'MMM'], ['MMM', 'M M', 'M M'], ['M M', 'M M']];
const LEATHER_SHAPES = [['LLL', 'LFL'], ['LFL', 'LLL', 'LLL'], ['LLL', 'LFL', 'L L'], ['LFL', 'L L']];
const armorRecipes = ARMOR_SETS.flatMap((set) => [0, 1, 2, 3].map((slot) => (set.key === 'LEATHER'
  ? shaped([I[armorKey(slot, set)], 1], LEATHER_SHAPES[slot], { L: I.LEATHER, F: I.FLAX_FIBRE })
  : shaped([I[armorKey(slot, set)], 1], ARMOR_SHAPES[slot], { M: I[set.material] }))));

// The Crafting Table, Furnace and Chest (registered in blocks.js).
const tableRecipes = [
  square2([B.CRAFTING_TABLE, 1], ANY_PLANKS),
  ring([B.FURNACE, 1], ANY_COBBLE),
  ring([B.CHEST, 1], ANY_PLANKS),
];

const stoneRecipes = [];
for (const s of STONES) {
  const raw = B[s.base], polished = B[`POLISHED_${s.key}`], bricks = B[`${s.key}_BRICKS`];
  stoneRecipes.push(square2([polished, 4], raw), square2([bricks, 4], polished));
  // A new cobbled form is broken down from the raw stone, one for one (smelting turns it back).
  if (s.cobbled && s.cobbled !== 'COBBLE') stoneRecipes.push(shapeless([B[s.cobbled], 1], [[raw, 1]]));
}
// Slabs and stairs of every full block that has them.
const partRecipes = [];
BLOCK_KEYS.forEach((k, id) => {
  const b = BLOCKS[id];
  if (!k || b.base === undefined) return;
  if (b.shape === 'slab' && b.half === 'bottom') partRecipes.push(shaped([id, 6], ['XXX'], { X: b.base }));
  if (b.shape === 'stairs' && b.facing === 'n') partRecipes.push(shaped([id, 4], ['X  ', 'XX ', 'XXX'], { X: b.base }));
});
const colourRecipes = COLOURS.flatMap((c) => [
  ring([B[`GLASS_${c.key}`], 8], B.GLASS, sourceId(c.source)),
  ring([B[`TERRACOTTA_${c.key}`], 8], B.CLAY, sourceId(c.source)),
]);
const lantern = (out, ingot) => shaped([out, 1], [' X ', 'XTX', ' X '], { X: ingot, T: B.TORCH });
const metalRecipes = [
  shapeless([I.BRONZE_INGOT, 4], [[I.COPPER_INGOT, 3], [I.TIN_INGOT, 1]]),
  lantern(B.LANTERN_COPPER, I.COPPER_INGOT),
  lantern(B.LANTERN_SILVER, I.SILVER_INGOT),
  ...STORAGE.flatMap((s) => [
    shaped([B[s.key], 1], ['XXX', 'XXX', 'XXX'], { X: I[s.item] }),
    shapeless([I[s.item], 9], [[B[s.key], 1]]),
  ]),
];

export const RECIPES = [
  ...WOODS.map((w) => shapeless([B[planksKey(w)], 4], [[B[w.log], 1]])),
  shaped([I.STICK, 4], ['P', 'P'], { P: ANY_PLANKS }),
  shaped([B.TORCH, 4], ['C', 'S'], { C: ANY_COAL, S: I.STICK }),
  ...tableRecipes,
  ...toolRecipes,
  shapeless([B.LAMP, 1], [[B.GLASS, 1], [I.ESSENCE, 1]]),
  shapeless([B.SNOW_BLOCK, 1], [[B.SNOW, 1]]),
  ...stoneRecipes,
  ...partRecipes,
  ...colourRecipes,
  shapeless([B.MOSSY_COBBLE, 1], [[B.COBBLE, 1], [B.MOSS, 1]]),
  square2([B.BRICK, 1], I.BRICK_ITEM),
  square2([B.CLAY, 1], I.CLAY_BALL),
  shapeless([I.LEATHER, 1], [[I.HIDE, 1]]),
  square2([B.MUD_BRICKS, 4], B.MUD),
  square2([B.SALT_BRICKS, 4], B.SALT_BLOCK),
  square2([B.SNOW_BRICKS, 4], B.SNOW_BLOCK),
  square2([B.ICE_BRICKS, 4], B.PACKED_ICE),
  shapeless([B.GLOW_LAMP, 1], [[B.GLASS, 1], [B.GLOWCAP_CAP, 1]]),
  ...metalRecipes,
  // Foods the crops make (section 5, task 2).
  shaped([I.BREAD, 1], ['WWW'], { W: I.WHEAT }),
  shaped([I.BOWL, 4], ['P P', ' P '], { P: ANY_PLANKS }),
  shapeless([I.TOMATO_SOUP, 1], [[I.BOWL, 1], [I.TOMATO, 3]]),
  shapeless([I.PUMPKIN_PIE, 1], [[B.PUMPKIN, 1], [I.WHEAT, 2]]),
  shapeless([I.PUMPKIN_SEEDS, 4], [[B.PUMPKIN, 1]]),
  ...armorRecipes,
  // Doors (section 5, task 4): two columns of three, one species' planks or iron ingots.
  ...WOODS.map((w) => shaped([B[`${w.key}_DOOR`], 3], ['PP', 'PP', 'PP'], { P: B[planksKey(w)] })),
  shaped([B.IRON_DOOR, 3], ['PP', 'PP', 'PP'], { P: I.IRON_INGOT }),
  // Trapdoors and the ladder (section 5, task 5).
  ...WOODS.map((w) => shaped([B[`${w.key}_TRAPDOOR`], 2], ['PPP', 'PPP'], { P: B[planksKey(w)] })),
  shaped([B.LADDER, 3], ['S S', 'SSS', 'S S'], { S: I.STICK }),
  // The bucket (section 5, task 6): the Bowl's shape in iron ingots.
  shaped([I.BUCKET, 1], ['I I', ' I '], { I: I.IRON_INGOT }),
  // What the Lamplighters built with is found, not made (2.7); a whole brick can be aged with Moss.
  shapeless([B.LAMPLIGHTER_BRICKS_WORN, 1], [[B.LAMPLIGHTER_BRICKS, 1], [B.MOSS, 1]]),
];

// ---------- sizes ----------
const total = (r) => r.in.reduce((n, [, c]) => n + c, 0);

/** Pattern width and height; shapeless recipes give w = h = 0 and their item count as cells. */
export function recipeSize(r) {
  if (!r.pattern) return { w: 0, h: 0, cells: total(r) };
  return {
    w: Math.max(...r.pattern.map((row) => row.length)), h: r.pattern.length,
    cells: r.pattern.reduce((n, row) => n + [...row].filter((ch) => ch !== ' ').length, 0),
  };
}
/** Too big for the inventory's 2×2 grid. */
export function needsTable(r) {
  const { w, h, cells } = recipeSize(r);
  return r.pattern ? w > 2 || h > 2 : cells > 4;
}
/** A shapeless recipe of more than nine items: it fits no grid and crafts from the recipe book. */
export const isBulk = (r) => !r.pattern && total(r) > 9;

// ---------- the grid matcher ----------
function matchShaped(r, cells, w) {
  const pat = r.pattern, ph = pat.length, pw = Math.max(...pat.map((row) => row.length));
  const gh = cells.length / w;
  if (pw > w || ph > gh) return false;
  const at = (x, y) => pat[y][x] ?? ' ';
  for (const mirror of [false, true]) {
    for (let oy = 0; oy + ph <= gh; oy++) {
      for (let ox = 0; ox + pw <= w; ox++) {
        let ok = true;
        for (let y = 0; y < gh && ok; y++) {
          for (let x = 0; x < w && ok; x++) {
            const id = cells[y * w + x];
            const px = x - ox, py = y - oy;
            const ch = px >= 0 && px < pw && py >= 0 && py < ph ? at(mirror ? pw - 1 - px : px, py) : ' ';
            ok = ch === ' ' ? id == null : id != null && matches(r.key[ch], id);
          }
        }
        if (ok) return true;
      }
    }
  }
  return false;
}

function matchShapeless(r, items) {
  if (items.length !== total(r)) return false;
  // Give each item a place among the inputs (any-of inputs can overlap, so search).
  const left = r.in.map(([, n]) => n);
  const place = (i) => {
    if (i === items.length) return true;
    for (let k = 0; k < r.in.length; k++) {
      if (left[k] > 0 && matches(r.in[k][0], items[i])) {
        left[k]--;
        if (place(i + 1)) return true;
        left[k]++;
      }
    }
    return false;
  };
  return place(0);
}

/**
 * The recipe a crafting grid makes, or null. `cells` is row-major (item ids or null), `w` is the
 * grid's width (2 or 3). The first matching recipe wins; bulk recipes never match.
 */
export function matchGrid(cells, w) {
  const items = cells.filter((id) => id != null);
  if (!items.length) return null;
  for (const r of RECIPES) {
    if (r.pattern ? matchShaped(r, cells, w) : !isBulk(r) && matchShapeless(r, items)) return r;
  }
  return null;
}

/** Does this one recipe match the grid? (A mod recipe can share a layout with an earlier one.) */
export function recipeMatches(r, cells, w) {
  const items = cells.filter((id) => id != null);
  if (!items.length) return false;
  return r.pattern ? matchShaped(r, cells, w) : !isBulk(r) && matchShapeless(r, items);
}

// ---------- discovery ----------
/** A recipe's distinct ingredients. */
export const ingredientsOf = (r) => [...new Set(r.in.map(([ing]) => ing))];
/** Has the player held any of this recipe's ingredients? `seen` is a set of item ids. */
export function discovered(r, seen) {
  return ingredientsOf(r).some((ing) => (typeof ing === 'number' ? seen.has(ing) : ing.any.some((id) => seen.has(id))));
}

// ---------- smelting and fuel ----------
export const SMELT_SECONDS = 8;
export const SMELTS = [
  ...SMELTING.map(([raw, ingot]) => ({ in: I[raw], out: [I[ingot], 1] })),
  ...[B.SAND, B.RED_SAND, B.BLACK_SAND].map((id) => ({ in: id, out: [B.GLASS, 1] })),
  ...STONES.filter((s) => s.cobbled).map((s) => ({ in: B[s.cobbled], out: [B[s.base], 1] })),
  { in: I.CLAY_BALL, out: [I.BRICK_ITEM, 1] },
  { in: ANY_LOG, out: [I.CHARCOAL, 1] },
  { in: I.MEAT_RAW, out: [I.MEAT_COOKED, 1] },
  { in: B.SANDSTONE, out: [B.POLISHED_SANDSTONE, 1] },
  { in: B.RED_SANDSTONE, out: [B.POLISHED_RED_SANDSTONE, 1] },
  { in: I.POTATO, out: [I.BAKED_POTATO, 1] },
  { in: I.CARROT, out: [I.ROASTED_CARROT, 1] },
];
/** What one of an item smelts into, as [id, count], or null. */
export function smeltResult(id) {
  const s = SMELTS.find((x) => matches(x.in, id));
  return s ? [...s.out] : null;
}

/** Seconds of burning per item. */
export const FUELS = new Map([[I.COAL, 64], [I.CHARCOAL, 64], [B.COAL_BLOCK, 576]]);
for (const w of WOODS) {
  FUELS.set(B[w.log], 12);
  FUELS.set(B[planksKey(w)], 6);
  FUELS.set(B[`${planksKey(w)}_SLAB`], 3);
  FUELS.set(B[`${w.key}_SAPLING`], 2);
}
FUELS.set(I.STICK, 2);
// A Lava Bucket burns longest of all (a Block of Coal is 576) and leaves its bucket in the fuel slot.
FUELS.set(I.LAVA_BUCKET, 800);
/** Seconds an item burns for; 0 when it is not a fuel. */
export const fuelTime = (id) => FUELS.get(id) || 0;
/**
 * What a fuel leaves behind in the fuel slot once lit (the item's `returns`: a Lava Bucket's
 * bucket), or null; null too when `returns` is not a known item (a mod's mistake), so the furnace
 * never puts an unknown id in its fuel slot.
 */
export const fuelReturn = (id) => {
  const back = ITEMS[id]?.returns;
  return back !== undefined && back !== null && isKnownItem(back) ? back : null;
};

// Items (tools, food, materials), crafting recipes and the inventory model.
import { B, BLOCKS, BLOCK_KEYS, isBlockId } from './blocks.js';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, TOOL_LABEL, STONES, WOODS, COLOURS, ORES, STORAGE, SMELTING, planksKey, toolKey, toolStats } from './content.js';

export const I = {
  STICK: 256, COAL: 257, SHARD: 258, APPLE: 259, MEAT_RAW: 260, MEAT_COOKED: 261, ESSENCE: 262,
  PICK_WOOD: 263, PICK_STONE: 264, PICK_SKY: 265,
  AXE_WOOD: 266, AXE_STONE: 267, AXE_SKY: 268,
  SHOVEL_WOOD: 269, SHOVEL_STONE: 270, SHOVEL_SKY: 271,
  SWORD_WOOD: 272, SWORD_STONE: 273, SWORD_SKY: 274,
};

// Sprite tile index in the atlas for each non-block item: the items above use
// ITEM_TILE_BASE + (id - 256); items added with addItem use ADDED_ITEM_TILES.
export const ITEM_TILE_BASE = 80;
export const ADDED_ITEM_TILES = { first: 768, last: 1023 };
// The game's own item ids end below the first mod item id (1024).
const VANILLA_ITEM_LAST = 1023;

export const ITEMS = {};
// Creative palette tab of an item: 'tools', 'food' or 'materials'.
const categoryOf = (extra) => extra.category || (extra.tool ? 'tools' : extra.food ? 'food' : 'materials');
const item = (id, name, extra = {}) => {
  ITEMS[id] = { id, name, tile: ITEM_TILE_BASE + (id - 256), stack: 64, ...extra, category: categoryOf(extra) };
};
item(I.STICK, 'Stick');
item(I.COAL, 'Coal');
item(I.SHARD, 'Skyglass Shard');
item(I.APPLE, 'Apple', { food: 4, sat: 2.4 });
item(I.MEAT_RAW, 'Raw Venison', { food: 3, sat: 1.8 });
item(I.MEAT_COOKED, 'Roast Venison', { food: 8, sat: 12.8 });
item(I.ESSENCE, 'Gloom Essence');
// The first three tool sets (wood, stone, skyglass) keep the ids they had: PICK_WOOD + ti * 3 + k.
const FIRST_TIERS = ['wood', 'stone', 'sky'].map((key) => TIERS.find((t) => t.key === key));
['pickaxe', 'axe', 'shovel', 'sword'].forEach((type, ti) => {
  FIRST_TIERS.forEach((t, k) => {
    const id = I.PICK_WOOD + ti * 3 + k;
    const label = { pickaxe: 'Pickaxe', axe: 'Axe', shovel: 'Shovel', sword: 'Sword' }[type];
    item(id, `${t.name} ${label}`, {
      stack: 1,
      tool: { type, tier: t.tier, speed: type === 'sword' ? 1 : t.speed, dur: t.dur, dmg: (type === 'sword' ? 4 : 2) + t.dmg },
    });
  });
});

let nextItem = I.SWORD_SKY + 1;
let nextItemTile = ADDED_ITEM_TILES.first;
/**
 * Register one of the game's own items at the next free id (from 275) with the next sprite tile
 * (from 768), and record it as I[key]. Ids are saved in worlds: add items in the same order, at the end.
 * extra: { stack, food, sat, tool: { type, tier, speed, dur, dmg }, category } — a tool stacks to 1.
 */
export function addItem(key, name, extra = {}) {
  if (key in I) throw new Error(`Item ${key} already exists`);
  if (typeof name !== 'string' || !name) throw new Error(`Item ${key} needs a name`);
  if (!extra || typeof extra !== 'object') throw new Error(`Item ${key}: extra must be an object`);
  if (nextItem > VANILLA_ITEM_LAST) throw new Error('No item ids left for the game');
  if (nextItemTile > ADDED_ITEM_TILES.last) throw new Error('No item sprite tiles left');
  // Build the definition first: a definition that throws takes no id and no tile.
  const id = nextItem;
  item(id, name, { ...(extra.tool ? { stack: 1 } : {}), ...extra, tile: nextItemTile });
  nextItem++;
  nextItemTile++;
  I[key] = id;
  return id;
}

/** Can a block be harvested (dropping its items) with this tool (an item's `tool`, or null)? */
export function canHarvest(def, tool) {
  if (!def.tool || !def.tier) return true;
  return !!tool && tool.type === def.tool && tool.tier >= def.tier;
}

export function itemDef(id) {
  if (isBlockId(id)) {
    const b = BLOCKS[id];
    return { id, name: b.name, block: id, stack: 64 };
  }
  return ITEMS[id];
}

export const isKnownItem = (id) => (isBlockId(id) ? id > 0 && BLOCKS[id].shape !== 'none' : !!ITEMS[id]);

export const isFood = (id) => !!(!isBlockId(id) && ITEMS[id]?.food);

// Items added in 2.5, in this order (ids from 275, sprites from 768).
addItem('CLAY_BALL', 'Clay Ball');
addItem('BRICK_ITEM', 'Brick');
addItem('CHARCOAL', 'Charcoal');
addItem('HIDE', 'Hide');
addItem('LEATHER', 'Leather');
// Clay breaks into clay balls.
BLOCKS[B.CLAY].drop = [[I.CLAY_BALL, 4]];

// Raw metals, ingots and gems (section 3, task 4).
[['RAW_COPPER', 'Raw Copper'], ['RAW_TIN', 'Raw Tin'], ['RAW_IRON', 'Raw Iron'], ['RAW_SILVER', 'Raw Silver'],
  ['RAW_GOLD', 'Raw Gold'], ['RAW_EMBERSTONE', 'Raw Emberstone'], ['COPPER_INGOT', 'Copper Ingot'], ['TIN_INGOT', 'Tin Ingot'],
  ['BRONZE_INGOT', 'Bronze Ingot'], ['IRON_INGOT', 'Iron Ingot'], ['SILVER_INGOT', 'Silver Ingot'], ['GOLD_INGOT', 'Gold Ingot'],
  ['EMBERSTEEL_INGOT', 'Embersteel Ingot'], ['RUBY', 'Ruby'], ['SAPPHIRE', 'Sapphire'], ['TOPAZ', 'Topaz'],
].forEach(([k, n]) => addItem(k, n));
// Tools: all five types for copper, bronze, iron, emberforged and gilded, then hoes for the first three tiers.
const tierOf = (key) => TIERS.find((t) => t.key === key);
/** The tool tiers in ladder order, then the gilded tools. */
export const TOOL_TIERS = [...TIERS, GOLD_TOOLS];
for (const t of [...['copper', 'bronze', 'iron', 'ember'].map(tierOf), GOLD_TOOLS]) {
  for (const type of TOOL_TYPES) addItem(toolKey(type, t), `${t.name} ${TOOL_LABEL[type]}`, { tool: toolStats(type, t) });
}
for (const t of FIRST_TIERS) addItem(toolKey('hoe', t), `${t.name} ${TOOL_LABEL.hoe}`, { tool: toolStats('hoe', t) });
// Ores drop their item, in either rock.
for (const o of ORES) for (const k of [o.block, o.deep]) if (k) BLOCKS[B[k]].drop = I[o.drop];

// ---------- Crafting ----------
// Any-of ingredients. A recipe input is [itemId or { any: [ids], label }, count].
const ANY_LOG = { any: WOODS.map((w) => B[w.log]), label: 'any log' };
const ANY_PLANKS = { any: WOODS.map((w) => B[planksKey(w)]), label: 'any planks' };
const ANY_CLAY = { any: [B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN], label: 'any clay' };
const ANY_COAL = { any: [I.COAL, I.CHARCOAL], label: 'coal or charcoal' };
// A colour's source: a B key, or I.<key> for an item.
const sourceId = (src) => (src.startsWith('I.') ? I[src.slice(2)] : B[src]);

export function matches(ing, id) {
  return typeof ing === 'number' ? ing === id : ing.any.includes(id);
}

const ANY_COBBLE = { any: STONES.filter((s) => s.cobbled).map((s) => B[s.cobbled]), label: 'any cobblestone' };
// Tools: the tier's material and sticks. Planks and cobblestone of any kind will do.
const TOOL_MATERIAL = { PLANKS: ANY_PLANKS, COBBLE: ANY_COBBLE };
const TOOL_COST = { pickaxe: [3, 2], axe: [3, 2], shovel: [1, 2], sword: [2, 1], hoe: [2, 2] };
const toolRecipes = [];
for (const t of TOOL_TIERS) {
  const material = t === GOLD_TOOLS ? 'GOLD_INGOT' : t.material;
  const mat = TOOL_MATERIAL[material] ?? I[material];
  for (const type of TOOL_TYPES) {
    const [m, sticks] = TOOL_COST[type];
    toolRecipes.push({ out: [I[toolKey(type, t)], 1], in: [[mat, m], [I.STICK, sticks]] });
  }
}
// Metals (interim smelting with coal), bronze, lanterns, and storage blocks both ways.
const metalRecipes = [
  ...SMELTING.map(([raw, ingot]) => ({ out: [I[ingot], 1], in: [[I[raw], 1], [raw === 'RAW_EMBERSTONE' ? I.COAL : ANY_COAL, 1]] })),
  { out: [I.BRONZE_INGOT, 4], in: [[I.COPPER_INGOT, 3], [I.TIN_INGOT, 1]] },
  { out: [B.LANTERN_COPPER, 1], in: [[B.TORCH, 1], [I.COPPER_INGOT, 4]] },
  { out: [B.LANTERN_SILVER, 1], in: [[B.TORCH, 1], [I.SILVER_INGOT, 4]] },
  ...STORAGE.flatMap((s) => [{ out: [B[s.key], 1], in: [[I[s.item], 9]] }, { out: [I[s.item], 9], in: [[B[s.key], 1]] }]),
];

// Family recipes (list crafting; section 4 turns them into grid recipes).
const familyRecipes = [];
for (const w of WOODS) familyRecipes.push({ out: [B[planksKey(w)], 4], in: [[B[w.log], 1]] });
for (const s of STONES) {
  const raw = B[s.base], polished = B[`POLISHED_${s.key}`], bricks = B[`${s.key}_BRICKS`];
  familyRecipes.push({ out: [polished, 4], in: [[raw, 4]] }, { out: [bricks, 4], in: [[polished, 4]] });
  // A new cobbled form: broken down from the raw stone, and baked back like cobblestone.
  if (s.cobbled && s.cobbled !== 'COBBLE') {
    familyRecipes.push({ out: [B[s.cobbled], 4], in: [[raw, 4]] }, { out: [raw, 4], in: [[B[s.cobbled], 4], [I.COAL, 1]] });
  }
}
// Slabs and stairs of every full block that has them: 3 make 6 slabs, 6 make 4 stairs.
BLOCK_KEYS.forEach((k, id) => {
  const b = BLOCKS[id];
  if (!k || b.base === undefined) return;
  if (b.shape === 'slab' && b.half === 'bottom') familyRecipes.push({ out: [id, 6], in: [[b.base, 3]] });
  if (b.shape === 'stairs' && b.facing === 'n') familyRecipes.push({ out: [id, 4], in: [[b.base, 6]] });
});
for (const c of COLOURS) {
  familyRecipes.push(
    { out: [B[`GLASS_${c.key}`], 8], in: [[B.GLASS, 8], [sourceId(c.source), 1]] },
    { out: [B[`TERRACOTTA_${c.key}`], 8], in: [[B.CLAY, 8], [sourceId(c.source), 1]] },
  );
}

export const RECIPES = [
  ...familyRecipes.slice(0, WOODS.length),
  { out: [I.STICK, 4], in: [[ANY_PLANKS, 2]] },
  { out: [B.TORCH, 4], in: [[I.STICK, 1], [ANY_COAL, 1]] },
  ...toolRecipes,
  { out: [I.MEAT_COOKED, 1], in: [[I.MEAT_RAW, 1], [I.COAL, 1]] },
  { out: [B.GLASS, 4], in: [[B.SAND, 4], [I.COAL, 1]] },
  { out: [B.STONE, 4], in: [[B.COBBLE, 4], [I.COAL, 1]] },
  { out: [B.BRICK, 4], in: [[ANY_CLAY, 4]] },
  { out: [B.BRICK, 2], in: [[B.COBBLE, 2], [I.COAL, 1]] },
  { out: [B.LAMP, 1], in: [[B.GLASS, 1], [I.ESSENCE, 1]] },
  { out: [B.SNOW_BLOCK, 1], in: [[B.SNOW, 1]] },
  ...familyRecipes.slice(WOODS.length),
  { out: [B.MOSSY_COBBLE, 1], in: [[B.COBBLE, 1], [B.MOSS, 1]] },
  // Interim smelting with coal, as for venison.
  { out: [I.BRICK_ITEM, 1], in: [[I.CLAY_BALL, 1], [I.COAL, 1]] },
  { out: [B.BRICK, 1], in: [[I.BRICK_ITEM, 4]] },
  { out: [B.CLAY, 1], in: [[I.CLAY_BALL, 4]] },
  { out: [I.CHARCOAL, 1], in: [[ANY_LOG, 2]] },
  { out: [I.LEATHER, 1], in: [[I.HIDE, 1]] },
  { out: [B.MUD_BRICKS, 4], in: [[B.MUD, 4]] },
  { out: [B.SALT_BRICKS, 4], in: [[B.SALT_BLOCK, 4]] },
  { out: [B.SNOW_BRICKS, 4], in: [[B.SNOW_BLOCK, 4]] },
  { out: [B.ICE_BRICKS, 4], in: [[B.PACKED_ICE, 4]] },
  { out: [B.GLOW_LAMP, 1], in: [[B.GLASS, 1], [B.GLOWCAP_CAP, 1]] },
  ...metalRecipes,
];

export class Inventory {
  constructor(saved) {
    this.slots = new Array(36).fill(null);
    // Skip things that no longer exist (e.g. from a mod that was removed).
    if (saved) saved.forEach((s, i) => { if (s && i < 36 && isKnownItem(s.id)) this.slots[i] = { ...s }; });
  }

  serialize() { return this.slots.map((s) => (s ? { ...s } : null)); }

  // Adds items; returns how many did not fit.
  add(id, count, dur) {
    const stack = itemDef(id).stack;
    if (stack > 1) {
      for (let pass = 0; pass < 2 && count > 0; pass++) {
        for (let i = 0; i < 36 && count > 0; i++) {
          const s = this.slots[i];
          if (pass === 0 && s && s.id === id && s.count < stack) {
            const n = Math.min(stack - s.count, count);
            s.count += n; count -= n;
          } else if (pass === 1 && !s) {
            const n = Math.min(stack, count);
            this.slots[i] = { id, count: n }; count -= n;
          }
        }
      }
      return count;
    }
    for (let i = 0; i < 36 && count > 0; i++) {
      if (!this.slots[i]) {
        const tool = ITEMS[id]?.tool;
        this.slots[i] = { id, count: 1, ...(tool ? { dur: dur ?? tool.dur } : {}) };
        count--;
      }
    }
    return count;
  }

  countOf(ing) {
    let n = 0;
    for (const s of this.slots) if (s && matches(ing, s.id)) n += s.count;
    return n;
  }

  remove(ing, n) {
    for (let i = 35; i >= 0 && n > 0; i--) {
      const s = this.slots[i];
      if (s && matches(ing, s.id)) {
        const k = Math.min(n, s.count);
        s.count -= k; n -= k;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
  }

  canCraft(r) { return r.in.every(([ing, n]) => this.countOf(ing) >= n); }

  // Crafts once; returns leftover output that didn't fit (to drop on the ground).
  craft(r) {
    if (!this.canCraft(r)) return null;
    r.in.forEach(([ing, n]) => this.remove(ing, n));
    const left = this.add(r.out[0], r.out[1]);
    return left > 0 ? [r.out[0], left] : [r.out[0], 0];
  }

  takeOne(slot) {
    const s = this.slots[slot];
    if (!s) return;
    s.count--;
    if (s.count <= 0) this.slots[slot] = null;
  }
}

export const ingredientLabel = (ing) => (typeof ing === 'number' ? itemDef(ing).name : ing.label);
export const ingredientIcon = (ing) => (typeof ing === 'number' ? ing : ing.any[0]);

// ---------- Creative palette ----------
// The game's own blocks and items, in id order, without the hidden ones (creative: false).
const vanillaCreative = () => {
  const out = [];
  BLOCK_KEYS.forEach((k, id) => {
    const b = BLOCKS[id];
    if (k && id !== B.AIR && !b.mod && b.creative !== false) out.push({ id, category: b.category });
  });
  for (const it of Object.values(ITEMS)) if (!it.mod && it.creative !== false) out.push({ id: it.id, category: it.category });
  return out;
};
// Mod blocks have no category in mod API 1.2: plants (cross shape) go under Plants, the rest Natural.
const modCategory = (id) => {
  if (!isBlockId(id)) return ITEMS[id].category || categoryOf(ITEMS[id]);
  return BLOCKS[id].shape === 'cross' ? 'plants' : 'natural';
};
/** Everything in the creative palette, in registry order: the game's blocks, its items, then mods' things. */
export function creativeItems() {
  const modIds = CREATIVE_ITEMS.filter((id) => (isBlockId(id) ? BLOCKS[id].mod : ITEMS[id]?.mod));
  return [...vanillaCreative(), ...modIds.map((id) => ({ id, category: modCategory(id) }))];
}
/**
 * Ids in the creative palette, kept for older code: the game's own at load time, then what mods
 * add (modding.js pushes here). New code uses creativeItems().
 */
export const CREATIVE_ITEMS = vanillaCreative().map((e) => e.id);

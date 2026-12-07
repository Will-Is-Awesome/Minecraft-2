// Items (tools, food, materials) and the inventory model. Recipes are in recipes.js.
import { B, BLOCKS, BLOCK_KEYS, isBlockId, isTorch } from './blocks.js';
import { TIERS, GOLD_TOOLS, TOOL_TYPES, TOOL_LABEL, ORES, CROPS, ARMOR_SETS, ARMOR_LABEL, toolKey, toolStats, armorKey, armorStats } from './content.js';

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

/** How many of an item make a full stack, without building an item definition. */
export const stackLimit = (id) => (isBlockId(id) ? 64 : ITEMS[id].stack);

/**
 * A stack read from a save, or null when it is missing, its item no longer exists, or its count
 * is not a number of at least 1. The count becomes a whole number ("3" reads as 3).
 */
export function loadStack(s) {
  if (!s || typeof s !== 'object' || !isKnownItem(s.id)) return null;
  const n = typeof s.count === 'number' || typeof s.count === 'string' ? Math.floor(Number(s.count)) : NaN;
  if (!Number.isFinite(n) || n < 1) return null;
  return { ...s, count: n };
}

export const isFood = (id) => !!(!isBlockId(id) && ITEMS[id]?.food);

/** A tool's or an armor piece's full durability; undefined for anything that does not wear. */
export function maxDur(id) {
  if (isBlockId(id)) return undefined;
  const it = ITEMS[id];
  return it?.tool?.dur ?? it?.armor?.dur;
}
/** Is this item armor worn in armor slot `slot` (0 helmet .. 3 boots)? */
export const isArmorFor = (id, slot) => !isBlockId(id) && ITEMS[id]?.armor?.slot === slot;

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

// Farming (section 5): seeds and crops. An item that plants a crop has `plants` (its stage 0 block).
addItem('WHEAT_SEEDS', 'Wheat Seeds');
addItem('WHEAT', 'Wheat');
addItem('CARROT', 'Carrot', { food: 2, sat: 1.2 });
addItem('POTATO', 'Potato', { food: 1, sat: 0.6 });
addItem('TOMATO_SEEDS', 'Tomato Seeds');
addItem('TOMATO', 'Tomato', { food: 2, sat: 1.2 });
addItem('FLAX_SEEDS', 'Flax Seeds');
addItem('FLAX_FIBRE', 'Flax Fibre');
addItem('PUMPKIN_SEEDS', 'Pumpkin Seeds');
{
  const rolls = (drops) => ({ rolls: drops.map(([k, min, max]) => [I[k], min, max]) });
  for (const c of CROPS) {
    ITEMS[I[c.seed]].plants = B[`${c.block}_0`];
    for (let stage = 0; stage < c.stages; stage++) {
      BLOCKS[B[`${c.block}_${stage}`]].item = I[c.seed]; // what picking the crop (middle-click) gives
      const ripe = stage === c.stages - 1 && c.ripe;
      BLOCKS[B[`${c.block}_${stage}`]].drop = rolls(ripe ? c.ripe : c.young);
    }
    if (c.wildDrops) BLOCKS[B[c.wild]].drop = rolls(c.wildDrops);
  }
  // Tall grass now and then gives wheat seeds.
  BLOCKS[B.TALL_GRASS].drop = { rolls: [[I.WHEAT_SEEDS, 1, 1, 0.12]] };
}

// Foods the crops make (section 5, task 2). An item with `returns` leaves that item behind when
// one is used up (the soup's bowl).
addItem('BREAD', 'Bread', { food: 5, sat: 6 });
addItem('BAKED_POTATO', 'Baked Potato', { food: 5, sat: 5 });
addItem('ROASTED_CARROT', 'Roasted Carrot', { food: 4, sat: 4.8 });
addItem('BOWL', 'Bowl');
addItem('TOMATO_SOUP', 'Tomato Soup', { food: 7, sat: 8.4, stack: 16, returns: I.BOWL });
addItem('PUMPKIN_PIE', 'Pumpkin Pie', { food: 8, sat: 6.4 });

// Armor (section 5, task 3): set by set, piece by piece. A piece has `armor: { slot, points, dur }`.
for (const set of ARMOR_SETS) {
  for (let slot = 0; slot < 4; slot++) {
    addItem(armorKey(slot, set), `${set.name} ${ARMOR_LABEL[slot]}`, { stack: 1, category: 'tools', armor: armorStats(slot, set) });
  }
}

// Buckets (section 5, task 6). An empty bucket `scoops` a water or lava source; a full one `pours`
// its fluid and `returns` the empty bucket.
addItem('BUCKET', 'Iron Bucket', { stack: 16, scoops: true, category: 'tools' });
addItem('WATER_BUCKET', 'Water Bucket', { stack: 1, returns: I.BUCKET, pours: B.WATER, category: 'tools' });
addItem('LAVA_BUCKET', 'Lava Bucket', { stack: 1, returns: I.BUCKET, pours: B.LAVA, category: 'tools' });

// ---------- Crafting ----------
// Recipes live in recipes.js (which imports this module). A recipe input is
// [itemId or { any: [ids], label }, count].
export function matches(ing, id) {
  return typeof ing === 'number' ? ing === id : ing.any.includes(id);
}

export class Inventory {
  /**
   * saved: the slots from a save; seen: item ids ever held (save.seen), or none to seed it from the
   * slots; armor: the four armor slots from a save (save.armor), or none.
   */
  constructor(saved, seen, armor) {
    this.slots = new Array(36).fill(null);
    // Skip things that no longer exist (e.g. from a mod that was removed).
    if (Array.isArray(saved)) saved.forEach((s, i) => { if (i < 36) this.slots[i] = loadStack(s); });
    // The worn armor: helmet, chestplate, leggings, boots. Separate from the 36 slots: take, remove
    // and countOf never touch it. What a save had in an armor slot that is not armor for that slot
    // goes to `misplaced`, for the caller to give back.
    this.armor = [null, null, null, null];
    this.misplaced = [];
    if (Array.isArray(armor)) {
      armor.slice(0, 4).forEach((saved, i) => {
        const s = loadStack(saved);
        if (!s) return;
        if (!isArmorFor(s.id, i)) { this.misplaced.push(s); return; }
        if (typeof s.dur === 'number' && s.dur <= 0) return; // saved worn out: it broke, so it is gone
        const dur = typeof s.dur === 'number' && s.dur > 0 ? s.dur : maxDur(s.id);
        this.armor[i] = { ...s, count: 1, dur };
        if (s.count > 1) this.misplaced.push({ ...s, count: s.count - 1, dur });
      });
    }
    // Every item id ever held, for recipe discovery. Saved separately as save.seen.
    this.seen = new Set();
    if (Array.isArray(seen)) for (const id of seen) { if (isKnownItem(id)) this.seen.add(id); }
    // Called with an item id whenever items of it go into the inventory, and for every held and
    // worn stack in noteHeld() (achievements). Not set yet for the constructor's own noteHeld().
    this.onHeld = null;
    this.noteHeld();
  }

  serialize() { return this.slots.map((s) => (s ? { ...s } : null)); }

  /** The four armor slots, for save.armor. */
  serializeArmor() { return this.armor.map((s) => (s ? { ...s } : null)); }

  /** Add everything the slots and the armor slots hold now to `seen`. */
  noteHeld() {
    for (const s of [...this.slots, ...(this.armor || [])]) {
      if (!s) continue;
      this.seen.add(s.id);
      if (this.onHeld) this.onHeld(s.id);
    }
  }

  /** How many of an item would fit. */
  room(id) {
    const stack = itemDef(id).stack;
    let n = 0;
    for (const s of this.slots) {
      if (!s) n += stack;
      else if (s.id === id && stack > 1) n += Math.max(0, stack - s.count);
    }
    return n;
  }

  /** Take up to n of one item (from the last slots first); returns the stack taken, a tool with its durability, or null. */
  take(id, n) {
    let got = 0, dur;
    for (let i = 35; i >= 0 && got < n; i--) {
      const s = this.slots[i];
      if (s && s.id === id) {
        const k = Math.min(n - got, s.count);
        if (s.dur !== undefined) dur = s.dur;
        s.count -= k; got += k;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
    return got ? { id, count: got, ...(dur !== undefined ? { dur } : {}) } : null;
  }

  // Adds items; returns how many did not fit. An item that goes in is marked as seen.
  add(id, count, dur) {
    const left = this.addTo(id, count, dur);
    if (left < count) this.seen.add(id);
    return left;
  }

  addTo(id, count, dur) {
    const left = this.fit(id, count, dur);
    if (left < count && this.onHeld) this.onHeld(id);
    return left;
  }

  fit(id, count, dur) {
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
        const full = maxDur(id);
        this.slots[i] = { id, count: 1, ...(full !== undefined ? { dur: dur ?? full } : {}) };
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

  /**
   * Use up one item from a slot (eating it). What the item returns (a bowl) goes into that slot
   * when it is now empty, else anywhere in the inventory; gives back what did not fit, or null.
   */
  useUp(slot) {
    const s = this.slots[slot];
    if (!s) return null;
    const back = isBlockId(s.id) ? undefined : ITEMS[s.id]?.returns;
    this.takeOne(slot);
    if (back === undefined || !isKnownItem(back)) return null;
    if (!this.slots[slot]) {
      this.slots[slot] = { id: back, count: 1 };
      this.seen.add(back);
      if (this.onHeld) this.onHeld(back);
      return null;
    }
    const left = this.add(back, 1);
    return left > 0 ? { id: back, count: left } : null;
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

/**
 * What picking block `id` (middle-click) gives: grass and snowy turf give dirt in Survival; a wall
 * torch the torch; a block with `item` (a door's halves and states, a crop's stages) that item; a
 * top slab or turned stairs the block they drop; anything else itself.
 */
export function pickItem(id, survival) {
  if (id === B.GRASS || id === B.SNOW) return survival ? B.DIRT : id;
  if (isTorch(id)) return B.TORCH;
  if (BLOCKS[id].item !== undefined) return BLOCKS[id].item;
  if (BLOCKS[id].base !== undefined && isBlockId(BLOCKS[id].drop)) return BLOCKS[id].drop;
  return id;
}

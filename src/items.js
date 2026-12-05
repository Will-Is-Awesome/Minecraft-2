// Items (tools, food, materials), crafting recipes and the inventory model.
import { B, BLOCKS, FLOW_BASE, NATURAL_BLOCKS, isBlockId } from './blocks.js';

export const I = {
  STICK: 256, COAL: 257, SHARD: 258, APPLE: 259, MEAT_RAW: 260, MEAT_COOKED: 261, ESSENCE: 262,
  PICK_WOOD: 263, PICK_STONE: 264, PICK_SKY: 265,
  AXE_WOOD: 266, AXE_STONE: 267, AXE_SKY: 268,
  SHOVEL_WOOD: 269, SHOVEL_STONE: 270, SHOVEL_SKY: 271,
  SWORD_WOOD: 272, SWORD_STONE: 273, SWORD_SKY: 274,
};

// Sprite tile index in the atlas for each non-block item.
export const ITEM_TILE_BASE = 80;
const TIERS = [
  { name: 'Wooden', tier: 1, speed: 2, dur: 60, dmg: 0 },
  { name: 'Stone', tier: 2, speed: 4, dur: 132, dmg: 1 },
  { name: 'Skyglass', tier: 3, speed: 8, dur: 600, dmg: 3 },
];

export const ITEMS = {};
const item = (id, name, extra = {}) => { ITEMS[id] = { id, name, tile: ITEM_TILE_BASE + (id - 256), stack: 64, ...extra }; };
item(I.STICK, 'Stick');
item(I.COAL, 'Coal');
item(I.SHARD, 'Skyglass Shard');
item(I.APPLE, 'Apple', { food: 4, sat: 2.4 });
item(I.MEAT_RAW, 'Raw Venison', { food: 3, sat: 1.8 });
item(I.MEAT_COOKED, 'Roast Venison', { food: 8, sat: 12.8 });
item(I.ESSENCE, 'Gloom Essence');
['pickaxe', 'axe', 'shovel', 'sword'].forEach((type, ti) => {
  TIERS.forEach((t, k) => {
    const id = I.PICK_WOOD + ti * 3 + k;
    const label = { pickaxe: 'Pickaxe', axe: 'Axe', shovel: 'Shovel', sword: 'Sword' }[type];
    item(id, `${t.name} ${label}`, {
      stack: 1,
      tool: { type, tier: t.tier, speed: type === 'sword' ? 1 : t.speed, dur: t.dur, dmg: (type === 'sword' ? 4 : 2) + t.dmg },
    });
  });
});

export function itemDef(id) {
  if (isBlockId(id)) {
    const b = BLOCKS[id];
    return { id, name: b.name, block: id, stack: 64 };
  }
  return ITEMS[id];
}

export const isKnownItem = (id) => (isBlockId(id) ? id > 0 && BLOCKS[id].shape !== 'none' : !!ITEMS[id]);

export const isFood = (id) => !!(!isBlockId(id) && ITEMS[id]?.food);

// ---------- Crafting ----------
const ANY_LOG = { any: [B.LOG, B.BIRCH_LOG, B.PINE_LOG], label: 'any log' };
const ANY_CLAY = { any: [B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN], label: 'any clay' };

export function matches(ing, id) {
  return typeof ing === 'number' ? ing === id : ing.any.includes(id);
}

const toolRecipes = [];
[[B.PLANKS, 0], [B.COBBLE, 1], [I.SHARD, 2]].forEach(([mat, k]) => {
  toolRecipes.push(
    { out: [I.PICK_WOOD + k, 1], in: [[mat, 3], [I.STICK, 2]] },
    { out: [I.AXE_WOOD + k, 1], in: [[mat, 3], [I.STICK, 2]] },
    { out: [I.SHOVEL_WOOD + k, 1], in: [[mat, 1], [I.STICK, 2]] },
    { out: [I.SWORD_WOOD + k, 1], in: [[mat, 2], [I.STICK, 1]] },
  );
});

export const RECIPES = [
  { out: [B.PLANKS, 4], in: [[ANY_LOG, 1]] },
  { out: [I.STICK, 4], in: [[B.PLANKS, 2]] },
  { out: [B.TORCH, 4], in: [[I.STICK, 1], [I.COAL, 1]] },
  ...toolRecipes,
  { out: [I.MEAT_COOKED, 1], in: [[I.MEAT_RAW, 1], [I.COAL, 1]] },
  { out: [B.GLASS, 4], in: [[B.SAND, 4], [I.COAL, 1]] },
  { out: [B.STONE, 4], in: [[B.COBBLE, 4], [I.COAL, 1]] },
  { out: [B.BRICK, 4], in: [[ANY_CLAY, 4]] },
  { out: [B.BRICK, 2], in: [[B.COBBLE, 2], [I.COAL, 1]] },
  { out: [B.LAMP, 1], in: [[B.GLASS, 1], [I.ESSENCE, 1]] },
  { out: [B.SNOW_BLOCK, 1], in: [[B.SNOW, 1]] },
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

// All items shown in the creative palette.
export const CREATIVE_ITEMS = [
  ...Array.from({ length: 34 }, (_, i) => i).filter((id) => id !== B.AIR && id !== B.BEDROCK && id < FLOW_BASE),
  ...NATURAL_BLOCKS,
  ...Object.keys(ITEMS).map(Number),
];

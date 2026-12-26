// What ruin chests hold: five levels, better the rarer and deeper the ruin. Tools and armor come
// worn, and Emberforged gear is never found. Every level's rows are [weight, item, min, max].
import { B } from '../blocks.js';
import { I, maxDur, stackLimit } from '../items.js';
import { CHEST_SLOTS } from '../blockdata.js';

/** Levels 1..5: rolls: [min, max] stacks a chest gets; sure: stacks every chest gets; rows. */
export const LOOT = {
  1: { rolls: [4, 6], sure: [], rows: [
    [10, I.BREAD, 1, 3], [8, I.APPLE, 1, 4], [6, I.MEAT_COOKED, 1, 2], [8, I.WHEAT_SEEDS, 2, 5], [5, I.FLAX_SEEDS, 2, 4],
    [5, I.TOMATO_SEEDS, 1, 3], [5, I.PUMPKIN_SEEDS, 1, 3], [12, B.TORCH, 2, 8], [10, I.COAL, 2, 6], [8, I.STICK, 2, 6],
    [6, I.LEATHER, 1, 3], [5, I.COPPER_INGOT, 1, 3], [4, I.TIN_INGOT, 1, 2], [3, I.HOE_COPPER, 1, 1], [3, I.PICK_COPPER, 1, 1],
    [3, B.LAMPLIGHTER_BRICKS, 4, 12],
  ] },
  2: { rolls: [5, 7], sure: [], rows: [
    [8, I.BREAD, 2, 4], [6, I.PUMPKIN_PIE, 1, 2], [8, I.COAL, 4, 10], [9, I.BRONZE_INGOT, 1, 4], [9, I.IRON_INGOT, 1, 4],
    [6, I.SILVER_INGOT, 1, 3], [5, I.ESSENCE, 1, 3], [4, I.PICK_IRON, 1, 1], [4, I.SWORD_IRON, 1, 1], [4, I.AXE_IRON, 1, 1],
    [4, I.CHESTPLATE_BRONZE, 1, 1], [4, I.BOOTS_BRONZE, 1, 1], [6, B.LAMPLIGHTER_BRICKS, 8, 20], [4, B.LAMPLIGHTER_NICHE, 1, 4],
    [3, B.OLD_LAMP, 1, 2],
  ] },
  3: { rolls: [6, 8], sure: [[I.GOLD_INGOT, 1, 3]], rows: [
    [8, I.IRON_INGOT, 3, 7], [8, I.SILVER_INGOT, 2, 5], [8, I.GOLD_INGOT, 1, 4], [4, I.RUBY, 1, 1], [4, I.SAPPHIRE, 1, 1],
    [4, I.TOPAZ, 1, 1], [6, I.ESSENCE, 2, 5], [5, I.HELMET_IRON, 1, 1], [5, I.CHESTPLATE_IRON, 1, 1], [5, I.LEGGINGS_IRON, 1, 1],
    [5, I.BOOTS_IRON, 1, 1], [4, I.PICK_IRON, 1, 1], [6, I.PUMPKIN_PIE, 1, 3], [6, B.BLACKENED_METAL, 2, 6], [5, B.OLD_LAMP, 1, 3],
  ] },
  4: { rolls: [6, 9], sure: [[I.SHARD, 1, 3]], rows: [
    [8, I.GOLD_INGOT, 2, 6], [7, I.SHARD, 1, 3], [6, I.RUBY, 1, 3], [6, I.SAPPHIRE, 1, 3], [6, I.TOPAZ, 1, 3],
    [3, I.PICK_SKY, 1, 1], [3, I.SWORD_SKY, 1, 1], [3, I.AXE_SKY, 1, 1], [8, I.IRON_INGOT, 4, 10], [6, I.ESSENCE, 3, 7],
    [6, B.BLACKENED_METAL, 4, 10], [4, I.TOMATO_SOUP, 1, 1],
  ] },
  5: { rolls: [8, 11], sure: [[I.EMBERSTEEL_INGOT, 2, 4], [I.RUBY, 2, 3], [I.SAPPHIRE, 2, 3], [I.TOPAZ, 2, 3]], rows: [
    [8, I.EMBERSTEEL_INGOT, 1, 3], [8, I.SHARD, 3, 7], [8, I.GOLD_INGOT, 5, 12], [4, I.PICK_SKY, 1, 1], [4, I.CHESTPLATE_SKY, 1, 1],
    [4, I.HELMET_SKY, 1, 1], [6, B.OLD_LAMP, 2, 5], [6, B.BLACKENED_METAL, 6, 16],
  ] },
};

/** The slots (CHEST_SLOTS of them: a stack or null) of a chest of a loot level. rnd(): 0..1. */
export function rollLoot(level, rnd) {
  const { rolls, sure, rows } = LOOT[level];
  const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const picks = sure.map(([id, lo, hi]) => [id, between(lo, hi)]);
  const total = rows.reduce((n, r) => n + r[0], 0);
  for (let k = between(rolls[0], rolls[1]); k > 0; k--) {
    let r = rnd() * total, row = rows[0];
    for (row of rows) { r -= row[0]; if (r < 0) break; }
    picks.push([row[1], between(row[2], row[3])]);
  }
  const slots = new Array(CHEST_SLOTS).fill(null);
  for (const [id, n] of picks) {
    let i = Math.floor(rnd() * CHEST_SLOTS);
    while (slots[i]) i = (i + 1) % CHEST_SLOTS;
    const full = maxDur(id);
    // A worn tool has a quarter to three quarters of its life left.
    slots[i] = { id, count: Math.min(n, stackLimit(id)), ...(full === undefined ? {} : { dur: Math.max(1, Math.round(full * (0.25 + rnd() * 0.5))) }) };
  }
  return slots;
}

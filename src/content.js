// Shared content tables: the tool tier ladder and tool types.
// Plain data with no imports, so blocks.js, items.js and modding.js can all use it.

/**
 * Tool tiers in ladder order. A tool harvests a block when its tier is at least the block's.
 * `material` names the B or I key a tool of this tier is crafted from (some arrive in later tasks).
 */
export const TIERS = [
  { key: 'wood', name: 'Wooden', tier: 1, speed: 2, dur: 60, dmg: 0, material: 'PLANKS' },
  { key: 'stone', name: 'Stone', tier: 2, speed: 4, dur: 132, dmg: 1, material: 'COBBLE' },
  { key: 'copper', name: 'Copper', tier: 3, speed: 5, dur: 200, dmg: 1, material: 'COPPER_INGOT' },
  { key: 'bronze', name: 'Bronze', tier: 4, speed: 6, dur: 320, dmg: 2, material: 'BRONZE_INGOT' },
  { key: 'iron', name: 'Iron', tier: 5, speed: 7, dur: 480, dmg: 2, material: 'IRON_INGOT' },
  { key: 'sky', name: 'Skyglass', tier: 6, speed: 8, dur: 900, dmg: 3, material: 'SHARD' },
  { key: 'ember', name: 'Emberforged', tier: 7, speed: 10, dur: 1600, dmg: 4, material: 'EMBERSTEEL_INGOT' },
];
/** Gilded tools: fast and fragile, off the ladder. */
export const GOLD_TOOLS = { key: 'gold', name: 'Gilded', tier: 2, speed: 11, dur: 48, dmg: 1 };

export const TOOL_TYPES = ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'];

/**
 * A tier as written by a mod declaring mod API below 1.3, on today's ladder. Those mods knew
 * three tiers (wood, stone, skyglass), so their tier 3 and above means skyglass.
 */
export const modTier = (t) => (t >= 3 ? 6 : t);

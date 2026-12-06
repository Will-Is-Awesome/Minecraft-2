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

// ---------- block families (section 3) ----------
// Plain data: keys name B (or, with an "I." prefix, I) entries; blocks.js and items.js expand
// each row into its blocks and recipes.

/**
 * Stone families. `base` is the raw block; `cobbled` the block it breaks down into, or null.
 * Each family gets POLISHED_<KEY>, <KEY>_BRICKS, and slabs and stairs of the raw block, the bricks
 * and the cobbled form.
 */
export const STONES = [
  { key: 'STONE', name: 'Stone', base: 'STONE', cobbled: 'COBBLE' },
  { key: 'SLATE', name: 'Slate', base: 'SLATE', cobbled: 'COBBLED_SLATE' },
  { key: 'DEEPSTONE', name: 'Deepstone', base: 'DEEPSTONE', cobbled: 'COBBLED_DEEPSTONE' },
  { key: 'GRANITE', name: 'Granite', base: 'GRANITE', cobbled: null },
  { key: 'LIMESTONE', name: 'Limestone', base: 'LIMESTONE', cobbled: null },
  { key: 'BASALT', name: 'Basalt', base: 'BASALT', cobbled: null },
  { key: 'MARBLE', name: 'Marble', base: 'MARBLE', cobbled: null },
  { key: 'SANDSTONE', name: 'Sandstone', base: 'SANDSTONE', cobbled: null },
  { key: 'RED_SANDSTONE', name: 'Red Sandstone', base: 'RED_SANDSTONE', cobbled: null },
];

/** Tree species: their log and leaves blocks. Each gets planks, a sapling, and plank slabs and stairs. */
export const WOODS = [
  { key: 'OAK', name: 'Oak', log: 'LOG', leaves: 'LEAVES' },
  { key: 'BIRCH', name: 'Birch', log: 'BIRCH_LOG', leaves: 'BIRCH_LEAVES' },
  { key: 'PINE', name: 'Pine', log: 'PINE_LOG', leaves: 'PINE_LEAVES' },
  { key: 'REDWOOD', name: 'Redwood', log: 'REDWOOD_LOG', leaves: 'REDWOOD_LEAVES' },
  { key: 'ACACIA', name: 'Acacia', log: 'ACACIA_LOG', leaves: 'ACACIA_LEAVES' },
  { key: 'PALM', name: 'Palm', log: 'PALM_LOG', leaves: 'PALM_LEAVES' },
  { key: 'MANGROVE', name: 'Mangrove', log: 'MANGROVE_LOG', leaves: 'MANGROVE_LEAVES' },
  { key: 'MAPLE', name: 'Amber Maple', log: 'MAPLE_LOG', leaves: 'MAPLE_LEAVES' },
];
/** The B key of a species' planks (oak keeps the original PLANKS). */
export const planksKey = (wood) => (wood.key === 'OAK' ? 'PLANKS' : `${wood.key}_PLANKS`);

/** Dye colours: stained glass and terracotta in each, made with `source` (a B key, or I.<key>). */
export const COLOURS = [
  { key: 'WHITE', name: 'White', rgb: [232, 232, 226], source: 'FLOWER_WHITE' },
  { key: 'GREY', name: 'Grey', rgb: [124, 124, 128], source: 'ASH' },
  { key: 'BLACK', name: 'Black', rgb: [34, 32, 38], source: 'I.COAL' },
  { key: 'RED', name: 'Red', rgb: [178, 42, 38], source: 'FLOWER_RED' },
  { key: 'ORANGE', name: 'Orange', rgb: [226, 120, 30], source: 'FLOWER_ORANGE' },
  { key: 'YELLOW', name: 'Yellow', rgb: [232, 198, 46], source: 'FLOWER_YELLOW' },
  { key: 'GREEN', name: 'Green', rgb: [80, 136, 46], source: 'FERN' },
  { key: 'CYAN', name: 'Cyan', rgb: [36, 152, 164], source: 'CORAL_AZURE' },
  { key: 'BLUE', name: 'Blue', rgb: [46, 76, 178], source: 'FLOWER_BLUE' },
  { key: 'VIOLET', name: 'Violet', rgb: [122, 58, 170], source: 'FLOWER_VIOLET' },
  { key: 'PINK', name: 'Pink', rgb: [226, 120, 160], source: 'CORAL_ROSE' },
  { key: 'BROWN', name: 'Brown', rgb: [116, 76, 44], source: 'MUSHROOM_TAN' },
];

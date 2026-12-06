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

// ---------- ores, metals and gems (section 3, task 4) ----------

/**
 * Ores, generated in this order. Heights are for sea level 192 (gen.js moves them with scaleY);
 * `tier` is the pickaxe tier that harvests the ore; `veins` per chunk and `size` (blocks walked
 * per vein) are scaled by the world's oreRichness. `block` is the ore in stone, `deep` the one
 * placed where the replaced rock is Deepstone (null: one form only). `drop` is an I key.
 * `where`: 'any'; 'warm', 'cold' or 'temperate' by the column's temperature (above 0.25, below
 * -0.25, between); 'ember' inside Ember Depths only. Gold is richer in Badlands chunks
 * (`badlands`: veins times `veins`, band up to `top`); skyglass gets a second set of veins
 * under Skyglass Spires (`spires`).
 */
export const ORES = [
  { key: 'COAL', name: 'Coal', block: 'COAL_ORE', deep: 'DEEP_COAL_ORE', y: [8, 330], tier: 1, drop: 'COAL', veins: 12, size: 8, where: 'any' },
  { key: 'COPPER', name: 'Copper', block: 'COPPER_ORE', deep: 'DEEP_COPPER_ORE', y: [120, 200], tier: 2, drop: 'RAW_COPPER', veins: 14, size: 6, where: 'any' },
  { key: 'TIN', name: 'Tin', block: 'TIN_ORE', deep: 'DEEP_TIN_ORE', y: [110, 190], tier: 2, drop: 'RAW_TIN', veins: 10, size: 6, where: 'any' },
  { key: 'IRON', name: 'Iron', block: 'IRON_ORE', deep: 'DEEP_IRON_ORE', y: [40, 150], tier: 3, drop: 'RAW_IRON', veins: 15, size: 5, where: 'any' },
  { key: 'SILVER', name: 'Silver', block: 'SILVER_ORE', deep: 'DEEP_SILVER_ORE', y: [30, 110], tier: 4, drop: 'RAW_SILVER', veins: 6, size: 4, where: 'any' },
  { key: 'GOLD', name: 'Gold', block: 'GOLD_ORE', deep: 'DEEP_GOLD_ORE', y: [10, 70], tier: 4, drop: 'RAW_GOLD', veins: 4, size: 5, where: 'any',
    badlands: { veins: 3, top: 200 } },
  { key: 'RUBY', name: 'Ruby', block: 'RUBY_ORE', deep: 'DEEP_RUBY_ORE', y: [8, 60], tier: 5, drop: 'RUBY', veins: 3, size: 4, where: 'warm' },
  { key: 'SAPPHIRE', name: 'Sapphire', block: 'SAPPHIRE_ORE', deep: 'DEEP_SAPPHIRE_ORE', y: [8, 60], tier: 5, drop: 'SAPPHIRE', veins: 3, size: 4, where: 'cold' },
  { key: 'TOPAZ', name: 'Topaz', block: 'TOPAZ_ORE', deep: 'DEEP_TOPAZ_ORE', y: [8, 60], tier: 5, drop: 'TOPAZ', veins: 4, size: 4, where: 'temperate' },
  { key: 'SKYGLASS', name: 'Skyglass', block: 'ORE', deep: 'DEEP_SKYGLASS_ORE', y: [5, 40], tier: 5, drop: 'SHARD', veins: 2, size: 5, where: 'any', spires: true },
  { key: 'EMBERSTONE', name: 'Emberstone', block: 'EMBERSTONE_ORE', deep: null, y: [4, 24], tier: 6, drop: 'RAW_EMBERSTONE', veins: 20, size: 6, where: 'ember' },
];
/** Temperature limits of the gem ores' `where`. */
export const GEM_TEMP = 0.25;

/** Smelting: raw metal (I key) + coal or charcoal -> ingot (I key). */
export const SMELTING = [
  ['RAW_COPPER', 'COPPER_INGOT'], ['RAW_TIN', 'TIN_INGOT'], ['RAW_IRON', 'IRON_INGOT'], ['RAW_SILVER', 'SILVER_INGOT'],
  ['RAW_GOLD', 'GOLD_INGOT'], ['RAW_EMBERSTONE', 'EMBERSTEEL_INGOT'],
];

/** Storage blocks: 9 of `item` (an I key) make one; `tier` is the pickaxe tier that harvests it. */
export const STORAGE = [
  { key: 'COAL_BLOCK', name: 'Block of Coal', item: 'COAL', tier: 1 },
  { key: 'COPPER_BLOCK', name: 'Block of Copper', item: 'COPPER_INGOT', tier: 2 },
  { key: 'TIN_BLOCK', name: 'Block of Tin', item: 'TIN_INGOT', tier: 2 },
  { key: 'BRONZE_BLOCK', name: 'Block of Bronze', item: 'BRONZE_INGOT', tier: 2 },
  { key: 'IRON_BLOCK', name: 'Block of Iron', item: 'IRON_INGOT', tier: 3 },
  { key: 'SILVER_BLOCK', name: 'Block of Silver', item: 'SILVER_INGOT', tier: 4 },
  { key: 'GOLD_BLOCK', name: 'Block of Gold', item: 'GOLD_INGOT', tier: 4 },
  { key: 'RUBY_BLOCK', name: 'Block of Ruby', item: 'RUBY', tier: 5 },
  { key: 'SAPPHIRE_BLOCK', name: 'Block of Sapphire', item: 'SAPPHIRE', tier: 5 },
  { key: 'TOPAZ_BLOCK', name: 'Block of Topaz', item: 'TOPAZ', tier: 5 },
  { key: 'SKYGLASS_BLOCK', name: 'Block of Skyglass', item: 'SHARD', tier: 5 },
  { key: 'EMBERSTEEL_BLOCK', name: 'Block of Embersteel', item: 'EMBERSTEEL_INGOT', tier: 6 },
];

// ---------- farming (section 5) ----------

/**
 * Crops. `block` is the B-key prefix of the stage blocks (<block>_0 .. <block>_<stages - 1>);
 * `seed` the I key of the item that plants stage 0. Drops are [I key, min, max]: `ripe` from the
 * last stage, `young` from the others. `wild` is the B key of the form found growing in the
 * world, which drops `wildDrops`. The pumpkin has no ripe stage (ripe: null): its last vine stage
 * grows into the Pumpkin block, which is also its wild form and drops itself (wildDrops: null).
 */
export const CROPS = [
  { key: 'WHEAT', name: 'Wheat', block: 'WHEAT_CROP', stages: 4, seed: 'WHEAT_SEEDS',
    ripe: [['WHEAT', 1, 1], ['WHEAT_SEEDS', 1, 3]], young: [['WHEAT_SEEDS', 1, 1]], wild: 'WILD_WHEAT', wildDrops: [['WHEAT_SEEDS', 1, 2]] },
  { key: 'CARROT', name: 'Carrot', block: 'CARROT_CROP', stages: 4, seed: 'CARROT',
    ripe: [['CARROT', 2, 4]], young: [['CARROT', 1, 1]], wild: 'WILD_CARROT', wildDrops: [['CARROT', 1, 2]] },
  { key: 'POTATO', name: 'Potato', block: 'POTATO_CROP', stages: 4, seed: 'POTATO',
    ripe: [['POTATO', 2, 4]], young: [['POTATO', 1, 1]], wild: 'WILD_POTATO', wildDrops: [['POTATO', 1, 2]] },
  { key: 'TOMATO', name: 'Tomato', block: 'TOMATO_CROP', stages: 4, seed: 'TOMATO_SEEDS',
    ripe: [['TOMATO', 2, 3], ['TOMATO_SEEDS', 1, 2]], young: [['TOMATO_SEEDS', 1, 1]], wild: 'WILD_TOMATO',
    wildDrops: [['TOMATO', 1, 1], ['TOMATO_SEEDS', 1, 2]] },
  { key: 'FLAX', name: 'Flax', block: 'FLAX_CROP', stages: 4, seed: 'FLAX_SEEDS',
    ripe: [['FLAX_FIBRE', 1, 2], ['FLAX_SEEDS', 1, 3]], young: [['FLAX_SEEDS', 1, 1]], wild: 'WILD_FLAX', wildDrops: [['FLAX_SEEDS', 1, 2]] },
  { key: 'PUMPKIN', name: 'Pumpkin', block: 'PUMPKIN_VINE', stages: 3, seed: 'PUMPKIN_SEEDS',
    ripe: null, young: [['PUMPKIN_SEEDS', 1, 1]], wild: 'PUMPKIN', wildDrops: null },
];

/** I-key prefix of each tool type: PICK_COPPER, AXE_BRONZE, HOE_EMBER, SWORD_GOLD. */
export const TOOL_PREFIX = { pickaxe: 'PICK', axe: 'AXE', shovel: 'SHOVEL', sword: 'SWORD', hoe: 'HOE' };
export const TOOL_LABEL = { pickaxe: 'Pickaxe', axe: 'Axe', shovel: 'Shovel', sword: 'Sword', hoe: 'Hoe' };
/** The I key of a tool: toolKey('pickaxe', TIERS[0]) === 'PICK_WOOD'. */
export const toolKey = (type, t) => `${TOOL_PREFIX[type]}_${t.key.toUpperCase()}`;
/** A tool's stats from its tier (a TIERS row or GOLD_TOOLS). */
export function toolStats(type, t) {
  return {
    type, tier: t.tier, speed: type === 'sword' ? 1 : t.speed, dur: t.dur,
    dmg: type === 'hoe' ? 1 : (type === 'sword' ? 4 : 2) + t.dmg,
  };
}

// ---------- armor (section 5, task 3) ----------

/** The four armor pieces, in armor-slot order; each set's items are <PIECE>_<set key>. */
export const ARMOR_PIECES = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'];
export const ARMOR_LABEL = ['Helmet', 'Chestplate', 'Leggings', 'Boots'];
/** A piece's durability is its set's `dur` times its factor, rounded. */
export const ARMOR_DUR_FACTOR = [1, 1.5, 1.3, 1.1];
/**
 * Armor sets, weakest first. `material` is the I key the pieces are crafted from (leather pieces
 * also take one Flax Fibre); `points` per piece in slot order (each point takes 4% off a hit);
 * `dur` is the helmet's durability.
 */
export const ARMOR_SETS = [
  { key: 'LEATHER', name: 'Leather', material: 'LEATHER', points: [1, 2, 2, 1], dur: 50 },
  { key: 'COPPER', name: 'Copper', material: 'COPPER_INGOT', points: [1, 3, 3, 1], dur: 90 },
  { key: 'BRONZE', name: 'Bronze', material: 'BRONZE_INGOT', points: [2, 4, 3, 1], dur: 140 },
  { key: 'IRON', name: 'Iron', material: 'IRON_INGOT', points: [2, 5, 4, 2], dur: 200 },
  { key: 'SKY', name: 'Skyglass', material: 'SHARD', points: [3, 6, 5, 2], dur: 340 },
  { key: 'EMBER', name: 'Emberforged', material: 'EMBERSTEEL_INGOT', points: [4, 7, 6, 3], dur: 520 },
];
/** The I key of a set's piece: armorKey(0, ARMOR_SETS[0]) === 'HELMET_LEATHER'. */
export const armorKey = (slot, set) => `${ARMOR_PIECES[slot]}_${set.key}`;
/** A piece's stats: its slot, armor points and durability. */
export const armorStats = (slot, set) => ({ slot, points: set.points[slot], dur: Math.round(set.dur * ARMOR_DUR_FACTOR[slot]) });

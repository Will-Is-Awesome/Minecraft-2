// The biome table: ids, names, keys, and what each biome is made of (surface blocks,
// grass and leaf tints, decoration, weather). Pure data: imports only the block registry,
// so it runs in a worker and under Node.
import { B } from './blocks.js';

// Ids 0..8 are the biomes of 2.4 and earlier and keep their numbers (saves and mods use them).
const ORDER = [
  'OCEAN', 'PLAINS', 'FOREST', 'BIRCH', 'TAIGA', 'TUNDRA', 'DESERT', 'BADLANDS', 'MOUNTAINS',
  'DEEP_OCEAN', 'WARM_REEF', 'FROZEN_OCEAN', 'RIVER', 'BEACH', 'MEADOW', 'REDWOOD_RAINFOREST', 'SWAMP', 'SAVANNA',
  'SHRUBLAND', 'SALT_FLATS', 'RAINFOREST', 'MANGROVE_COAST', 'GLACIER', 'ALPINE_PEAKS', 'HIGHLAND_STEPPE',
  'SKYGLASS_SPIRES', 'GLOWCAP_HOLLOW', 'ASHLANDS', 'AMBER_WOODS', 'PETRIFIED_FOREST', 'SKYREACH',
];
export const BIOME = Object.freeze(Object.fromEntries(ORDER.map((k, i) => [k, i])));

/** Underground biomes, picked by depth and humidity under any surface biome. */
export const UNDER = Object.freeze({ NONE: 0, CRYSTAL_CAVERNS: 1, MOSSY_HOLLOWS: 2, EMBER_DEPTHS: 3 });

// [display name, top, filler, fillDepth, underwaterTop, grass tint, leaf tint, precip, spawnable, decor]
// Tints multiply the grass-top and leaf textures, which are drawn in neutral grey-green.
// decor: [feature, chance per column]; the features are in features.js (trees, plants, coral).
// Tree chances are multiplied by the world's treeDensity. Structures are not listed here.
// New entries go at the end of a list, so every feature that generated before keeps its columns.
const S = B.SAND, D = B.DIRT, G = B.GRASS, GV = B.GRAVEL;
const DATA = {
  OCEAN: ['Ocean', S, S, 4, GV, [146, 182, 90], [124, 190, 80], 'rain', false, []],
  PLAINS: ['Plains', G, D, 3, S, [146, 182, 90], [124, 190, 80], 'rain', true,
    [['oak', 0.002], ['birch', 0.0005], ['flower_r', 0.012], ['flower_y', 0.012], ['shrub', 0.004], ['grass', 0.18], ['wild_wheat', 0.004], ['wild_flax', 0.002], ['wild_pumpkin', 0.001]]],
  FOREST: ['Forest', G, D, 3, GV, [120, 172, 80], [110, 178, 74], 'rain', true,
    [['oak', 0.05], ['birch', 0.01], ['fern', 0.02], ['flower_y', 0.004], ['mushroom_t', 0.004], ['grass', 0.1], ['wild_carrot', 0.002], ['wild_pumpkin', 0.001]]],
  BIRCH: ['Birch Forest', G, D, 3, GV, [150, 186, 92], [134, 192, 84], 'rain', true,
    [['birch', 0.045], ['flower_r', 0.006], ['flower_y', 0.006], ['flower_w', 0.006], ['fern', 0.01], ['grass', 0.1], ['wild_carrot', 0.002], ['wild_flax', 0.002]]],
  TAIGA: ['Taiga', G, D, 3, GV, [116, 160, 104], [100, 160, 110], 'snow', true,
    [['pine', 0.05], ['fern', 0.05], ['mushroom_t', 0.004], ['mushroom_s', 0.002], ['mushroom_r', 0.003], ['grass', 0.03], ['wild_carrot', 0.0015]]],
  TUNDRA: ['Tundra', B.SNOW, D, 3, GV, [150, 166, 130], [120, 150, 120], 'snow', true,
    [['pine', 0.002], ['dry_grass', 0.02], ['wild_potato', 0.001]]],
  DESERT: ['Desert', S, B.SANDSTONE, 5, S, [190, 178, 110], [150, 170, 90], 'none', false,
    [['cactus', 0.006], ['barrel_cactus', 0.003], ['cactus_bloom', 0.002], ['deadbush', 0.008]]],
  BADLANDS: ['Badlands', B.RED_SAND, B.CLAY_ORANGE, 6, B.RED_SAND, [186, 160, 100], [150, 160, 90], 'none', false,
    [['cactus', 0.002], ['deadbush', 0.012], ['dry_grass', 0.01]]],
  MOUNTAINS: ['Mountains', G, D, 2, GV, [128, 162, 106], [108, 160, 100], 'rain', false,
    [['pine', 0.012], ['grass', 0.04], ['flower_w', 0.002], ['wild_potato', 0.002]]],
  DEEP_OCEAN: ['Deep Ocean', GV, GV, 4, GV, [146, 182, 90], [124, 190, 80], 'rain', false, []],
  WARM_REEF: ['Warm Reef', S, S, 5, S, [140, 190, 96], [120, 196, 84], 'rain', false,
    [['coral', 0.07]]],
  FROZEN_OCEAN: ['Frozen Ocean', S, S, 3, GV, [140, 160, 140], [116, 150, 124], 'snow', false, []],
  RIVER: ['River', S, S, 3, B.CLAY, [136, 182, 90], [118, 186, 80], 'rain', false,
    [['reeds', 0.3], ['cattail', 0.12]]],
  BEACH: ['Beach', S, S, 4, S, [156, 188, 100], [130, 190, 84], 'rain', true,
    [['reeds', 0.08], ['tidebloom', 0.04], ['dry_grass', 0.015]]],
  MEADOW: ['Meadow', G, D, 3, S, [150, 200, 86], [130, 200, 80], 'rain', true,
    [['oak', 0.0006], ['flower_r', 0.05], ['flower_y', 0.05], ['flower_b', 0.05], ['flower_w', 0.04], ['flower_v', 0.04], ['flower_o', 0.03], ['flower_p', 0.04], ['grass', 0.15], ['wild_wheat', 0.003], ['wild_flax', 0.004]]],
  REDWOOD_RAINFOREST: ['Redwood Rainforest', G, D, 4, B.MUD, [100, 166, 76], [90, 160, 84], 'rain', true,
    [['redwood', 0.04], ['fern', 0.15], ['tall_fern', 0.05], ['shrub', 0.02], ['mushroom_s', 0.004], ['mushroom_r', 0.004], ['grass', 0.06]]],
  SWAMP: ['Swamp', G, B.MUD, 3, B.MUD, [118, 134, 80], [104, 130, 70], 'rain', true,
    [['oak', 0.015], ['mangrove', 0.003], ['reeds', 0.3], ['cattail', 0.15], ['mushroom_t', 0.01], ['mushroom_s', 0.008], ['mushroom_r', 0.004], ['fern', 0.02], ['grass', 0.12]]],
  SAVANNA: ['Savanna', G, D, 3, S, [200, 186, 96], [160, 170, 80], 'none', true,
    [['acacia', 0.006], ['dry_grass', 0.15], ['grass', 0.06], ['shrub', 0.015], ['wild_wheat', 0.002], ['wild_tomato', 0.002]]],
  SHRUBLAND: ['Shrubland', G, B.COARSE_DIRT, 3, GV, [170, 172, 98], [140, 160, 90], 'rain', true,
    [['shrub', 0.1], ['oak', 0.002], ['dry_grass', 0.05], ['flower_v', 0.012], ['flower_o', 0.008], ['barrel_cactus', 0.004], ['cactus_bloom', 0.006], ['wild_potato', 0.002], ['wild_tomato', 0.002]]],
  SALT_FLATS: ['Salt Flats', B.SALT_BLOCK, B.CLAY, 3, B.CLAY, [196, 184, 128], [160, 170, 110], 'none', true,
    [['deadbush', 0.002]]],
  RAINFOREST: ['Rainforest', G, D, 4, B.MUD, [96, 196, 70], [84, 196, 66], 'rain', true,
    [['oak', 0.06], ['palm', 0.012], ['fern', 0.14], ['tall_fern', 0.06], ['shrub', 0.05], ['flower_o', 0.008], ['grass', 0.12], ['wild_tomato', 0.003]]],
  MANGROVE_COAST: ['Mangrove Coast', B.MUD, B.MUD, 4, B.MUD, [110, 168, 78], [96, 170, 74], 'rain', true,
    [['mangrove', 0.04], ['reeds', 0.3], ['tidebloom', 0.08], ['fern', 0.03], ['grass', 0.03]]],
  GLACIER: ['Glacier', B.SNOW_BLOCK, B.PACKED_ICE, 8, B.PACKED_ICE, [160, 176, 164], [130, 160, 140], 'snow', false, []],
  ALPINE_PEAKS: ['Alpine Peaks', B.SNOW_BLOCK, B.STONE, 1, GV, [140, 164, 120], [110, 150, 110], 'snow', false, []],
  HIGHLAND_STEPPE: ['Highland Steppe', G, B.COARSE_DIRT, 2, GV, [184, 176, 108], [140, 160, 96], 'rain', true,
    [['dry_grass', 0.1], ['grass', 0.08], ['shrub', 0.01], ['flower_y', 0.004], ['pine', 0.0006], ['wild_wheat', 0.003], ['wild_potato', 0.002]]],
  SKYGLASS_SPIRES: ['Skyglass Spires', G, D, 2, GV, [116, 196, 170], [104, 190, 160], 'rain', true,
    [['grass', 0.08], ['flower_b', 0.015], ['flower_w', 0.008], ['birch', 0.002]]],
  GLOWCAP_HOLLOW: ['Glowcap Hollow', B.MOSS, D, 3, B.MUD, [110, 150, 130], [96, 144, 124], 'rain', true,
    [['glowcap', 0.02], ['mushroom_t', 0.03], ['mushroom_s', 0.03], ['mushroom_r', 0.02], ['fern', 0.05]]],
  ASHLANDS: ['Ashlands', B.ASH, B.BLACK_SAND, 3, B.BLACK_SAND, [140, 134, 108], [120, 120, 96], 'none', false,
    [['deadbush', 0.006]]],
  AMBER_WOODS: ['Amber Woods', G, D, 3, GV, [200, 170, 84], [190, 150, 70], 'rain', true,
    [['maple', 0.04], ['oak', 0.004], ['flower_o', 0.012], ['mushroom_t', 0.004], ['fern', 0.01], ['grass', 0.08], ['wild_pumpkin', 0.003]]],
  PETRIFIED_FOREST: ['Petrified Forest', B.COARSE_DIRT, D, 3, GV, [190, 168, 118], [156, 150, 100], 'none', true,
    [['petrified', 0.012], ['deadbush', 0.012], ['dry_grass', 0.05]]],
  SKYREACH: ['Skyreach', G, D, 3, S, [130, 200, 112], [116, 200, 104], 'rain', true,
    [['oak', 0.006], ['birch', 0.004], ['flower_w', 0.01], ['flower_b', 0.006], ['grass', 0.12]]],
};

const freezeDeep = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') freezeDeep(v); }); return Object.freeze(o); };

/** Display names by id. */
export const BIOME_NAMES = Object.freeze(ORDER.map((k) => DATA[k][0]));
/** Keys by id (lower case, underscores), as mods see them through api.world.biome(). */
// An explicit list: mods depend on these strings, so a display name can change without them.
export const BIOME_KEYS = Object.freeze([
  'ocean', 'plains', 'forest', 'birch_forest', 'taiga', 'tundra', 'desert', 'badlands', 'mountains',
  'deep_ocean', 'warm_reef', 'frozen_ocean', 'river', 'beach', 'meadow', 'redwood_rainforest', 'swamp', 'savanna',
  'shrubland', 'salt_flats', 'rainforest', 'mangrove_coast', 'glacier', 'alpine_peaks', 'highland_steppe',
  'skyglass_spires', 'glowcap_hollow', 'ashlands', 'amber_woods', 'petrified_forest', 'skyreach',
]);
/** Display names of the underground biomes, by UNDER id ('' for none). */
export const UNDER_NAMES = Object.freeze(['', 'Crystal Caverns', 'Mossy Hollows', 'Ember Depths']);
/** Biomes a world can be limited to (Single Biome, Custom). */
export const SURFACE_BIOME_KEYS = BIOME_KEYS;
/** Per-biome definition, by id. */
export const BIOMES = freezeDeep(ORDER.map((k) => {
  const [, top, filler, fillDepth, underwaterTop, grass, leaf, precip, spawnable, decor] = DATA[k];
  return { top, filler, fillDepth, underwaterTop, grass, leaf, decor, precip, spawnable };
}));

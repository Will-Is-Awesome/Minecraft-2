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
// decor: [feature, chance per column]; the features are the generator's (trees, plants, coral).
const S = B.SAND, D = B.DIRT, G = B.GRASS, GV = B.GRAVEL;
const DATA = {
  OCEAN: ['Ocean', S, S, 4, GV, [146, 182, 90], [124, 190, 80], 'rain', false, []],
  PLAINS: ['Plains', G, D, 3, S, [146, 182, 90], [124, 190, 80], 'rain', true,
    [['oak', 0.002], ['flower_r', 0.012], ['flower_y', 0.012], ['grass', 0.18]]],
  FOREST: ['Forest', G, D, 3, GV, [120, 172, 80], [110, 178, 74], 'rain', true,
    [['oak', 0.035], ['birch', 0.008], ['flower_y', 0.004], ['mushroom_t', 0.003], ['fern', 0.01], ['grass', 0.08]]],
  BIRCH: ['Birch Forest', G, D, 3, GV, [150, 186, 92], [134, 192, 84], 'rain', true,
    [['birch', 0.03], ['flower_r', 0.006], ['flower_y', 0.006], ['flower_w', 0.004], ['grass', 0.08]]],
  TAIGA: ['Taiga', G, D, 3, GV, [116, 160, 104], [100, 160, 110], 'snow', true,
    [['pine', 0.035], ['fern', 0.03], ['mushroom_t', 0.003], ['grass', 0.04]]],
  TUNDRA: ['Tundra', B.SNOW, D, 3, GV, [150, 166, 130], [120, 150, 120], 'snow', true,
    [['pine', 0.003], ['dry_grass', 0.01]]],
  DESERT: ['Desert', S, B.SANDSTONE, 5, S, [190, 178, 110], [150, 170, 90], 'none', false,
    [['cactus', 0.006], ['deadbush', 0.008]]],
  BADLANDS: ['Badlands', B.RED_SAND, B.CLAY_ORANGE, 6, B.RED_SAND, [186, 160, 100], [150, 160, 90], 'none', false,
    [['cactus', 0.002], ['deadbush', 0.012]]],
  MOUNTAINS: ['Mountains', G, D, 2, GV, [128, 162, 106], [108, 160, 100], 'rain', false,
    [['pine', 0.008], ['grass', 0.03]]],
  DEEP_OCEAN: ['Deep Ocean', GV, GV, 4, GV, [146, 182, 90], [124, 190, 80], 'rain', false, []],
  WARM_REEF: ['Warm Reef', S, S, 5, S, [140, 190, 96], [120, 196, 84], 'rain', false, [['coral', 0.08]]],
  FROZEN_OCEAN: ['Frozen Ocean', S, S, 3, GV, [140, 160, 140], [116, 150, 124], 'snow', false, []],
  RIVER: ['River', S, S, 3, B.CLAY, [136, 182, 90], [118, 186, 80], 'rain', false, [['reeds', 0.04]]],
  BEACH: ['Beach', S, S, 4, S, [156, 188, 100], [130, 190, 84], 'rain', true, [['dry_grass', 0.01]]],
  MEADOW: ['Meadow', G, D, 3, S, [150, 200, 86], [130, 200, 80], 'rain', true,
    [['oak', 0.0008], ['flower_r', 0.03], ['flower_y', 0.03], ['flower_b', 0.03], ['flower_w', 0.02], ['flower_v', 0.02], ['grass', 0.25]]],
  REDWOOD_RAINFOREST: ['Redwood Rainforest', G, D, 4, B.MUD, [100, 166, 76], [90, 160, 84], 'rain', true,
    [['redwood', 0.03], ['fern', 0.12], ['mushroom_s', 0.004], ['grass', 0.05]]],
  SWAMP: ['Swamp', G, B.MUD, 3, B.MUD, [118, 134, 80], [104, 130, 70], 'rain', true,
    [['oak', 0.012], ['reeds', 0.06], ['mushroom_t', 0.01], ['mushroom_s', 0.006], ['grass', 0.1]]],
  SAVANNA: ['Savanna', G, D, 3, S, [200, 186, 96], [160, 170, 80], 'none', true,
    [['acacia', 0.004], ['dry_grass', 0.12], ['grass', 0.06], ['shrub', 0.01]]],
  SHRUBLAND: ['Shrubland', G, B.COARSE_DIRT, 3, GV, [170, 172, 98], [140, 160, 90], 'rain', true,
    [['shrub', 0.08], ['oak', 0.002], ['dry_grass', 0.05], ['flower_v', 0.01], ['flower_o', 0.006]]],
  SALT_FLATS: ['Salt Flats', B.SALT_BLOCK, B.CLAY, 3, B.CLAY, [196, 184, 128], [160, 170, 110], 'none', true,
    [['deadbush', 0.002]]],
  RAINFOREST: ['Rainforest', G, D, 4, B.MUD, [96, 196, 70], [84, 196, 66], 'rain', true,
    [['oak', 0.05], ['palm', 0.01], ['fern', 0.12], ['shrub', 0.04], ['flower_o', 0.006], ['grass', 0.12]]],
  MANGROVE_COAST: ['Mangrove Coast', B.MUD, B.MUD, 4, B.MUD, [110, 168, 78], [96, 170, 74], 'rain', true,
    [['mangrove', 0.03], ['reeds', 0.05], ['fern', 0.02]]],
  GLACIER: ['Glacier', B.SNOW_BLOCK, B.PACKED_ICE, 8, B.PACKED_ICE, [160, 176, 164], [130, 160, 140], 'snow', false, []],
  ALPINE_PEAKS: ['Alpine Peaks', B.SNOW_BLOCK, B.STONE, 1, GV, [140, 164, 120], [110, 150, 110], 'snow', false, []],
  HIGHLAND_STEPPE: ['Highland Steppe', G, B.COARSE_DIRT, 2, GV, [184, 176, 108], [140, 160, 96], 'rain', true,
    [['dry_grass', 0.08], ['grass', 0.08], ['flower_y', 0.004], ['pine', 0.0008]]],
  SKYGLASS_SPIRES: ['Skyglass Spires', G, D, 2, GV, [116, 196, 170], [104, 190, 160], 'rain', true,
    [['grass', 0.06], ['flower_b', 0.01], ['flower_w', 0.006]]],
  GLOWCAP_HOLLOW: ['Glowcap Hollow', B.MOSS, D, 3, B.MUD, [110, 150, 130], [96, 144, 124], 'rain', true,
    [['glowcap', 0.012], ['mushroom_t', 0.02], ['mushroom_s', 0.02], ['fern', 0.04]]],
  ASHLANDS: ['Ashlands', B.ASH, B.BLACK_SAND, 3, B.BLACK_SAND, [140, 134, 108], [120, 120, 96], 'none', false,
    [['deadbush', 0.006]]],
  AMBER_WOODS: ['Amber Woods', G, D, 3, GV, [200, 170, 84], [190, 150, 70], 'rain', true,
    [['maple', 0.03], ['oak', 0.003], ['flower_o', 0.01], ['mushroom_t', 0.004], ['grass', 0.08]]],
  PETRIFIED_FOREST: ['Petrified Forest', B.COARSE_DIRT, D, 3, GV, [190, 168, 118], [156, 150, 100], 'none', true,
    [['petrified', 0.008], ['deadbush', 0.01], ['dry_grass', 0.04]]],
  SKYREACH: ['Skyreach', G, D, 3, S, [130, 200, 112], [116, 200, 104], 'rain', true,
    [['oak', 0.006], ['birch', 0.004], ['flower_w', 0.01], ['flower_b', 0.006], ['grass', 0.12]]],
};

const freezeDeep = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') freezeDeep(v); }); return Object.freeze(o); };

/** Display names by id. */
export const BIOME_NAMES = Object.freeze(ORDER.map((k) => DATA[k][0]));
/** Keys by id (lower case, underscores), as mods see them through api.world.biome(). */
export const BIOME_KEYS = Object.freeze(BIOME_NAMES.map((n) => n.toLowerCase().replace(/ /g, '_')));
/** Biomes a world can be limited to (Single Biome, Custom). */
export const SURFACE_BIOME_KEYS = BIOME_KEYS;
/** Per-biome definition, by id. */
export const BIOMES = freezeDeep(ORDER.map((k) => {
  const [, top, filler, fillDepth, underwaterTop, grass, leaf, precip, spawnable, decor] = DATA[k];
  return { top, filler, fillDepth, underwaterTop, grass, leaf, decor, precip, spawnable };
}));

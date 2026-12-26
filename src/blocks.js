// Block and texture-tile registry.
import { shapeBoxes, coverMask, FACINGS, THIN } from './shapes.js';
import { STONES as STONE_ROWS, WOODS, COLOURS, ORES, STORAGE, CROPS, planksKey } from './content.js';

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7,
  PLANKS: 8, COBBLE: 9, GLASS: 10, SNOW: 11, BRICK: 12, ORE: 13, BEDROCK: 14,
  CACTUS: 15, LAMP: 16, GRAVEL: 17, COAL_ORE: 18, BIRCH_LOG: 19, BIRCH_LEAVES: 20,
  PINE_LOG: 21, PINE_LEAVES: 22, RED_SAND: 23, CLAY_ORANGE: 24, CLAY_CREAM: 25,
  CLAY_BROWN: 26, ICE: 27, SNOW_BLOCK: 28, TALL_GRASS: 29, FLOWER_RED: 30,
  FLOWER_YELLOW: 31, DEAD_BUSH: 32, TORCH: 33,
  // Torches on the side of a block, named by the side of the torch the wall is on.
  WALL_TORCH_E: 34, WALL_TORCH_W: 35, WALL_TORCH_S: 36, WALL_TORCH_N: 37,
};
// Natural blocks added in 2.5 for the new generator: ids from 16384, in this order.
const NATURAL = ['SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE', 'SANDSTONE', 'RED_SANDSTONE',
  'COARSE_DIRT', 'MUD', 'CLAY', 'BLACK_SAND', 'PACKED_ICE', 'SALT_BLOCK', 'MOSS', 'ASH', 'MAGMA', 'REDWOOD_LOG',
  'REDWOOD_LEAVES', 'ACACIA_LOG', 'ACACIA_LEAVES', 'PALM_LOG', 'PALM_LEAVES', 'MANGROVE_LOG', 'MANGROVE_LEAVES',
  'MAPLE_LOG', 'MAPLE_LEAVES', 'GLOWCAP_STEM', 'GLOWCAP_CAP', 'PETRIFIED_LOG', 'FOSSIL_STONE', 'SKYGLASS_CRYSTAL',
  'CAVE_CRYSTAL', 'CORAL_ROSE', 'CORAL_AZURE', 'CORAL_GOLD', 'FERN', 'REEDS', 'SHRUB', 'DRY_GRASS', 'FLOWER_BLUE',
  'FLOWER_WHITE', 'FLOWER_VIOLET', 'FLOWER_ORANGE', 'MUSHROOM_TAN', 'MUSHROOM_SPOTTED', 'GLOWSHROOM', 'CAVE_MOSS_TUFT'];
NATURAL.forEach((name, i) => { B[name] = 16384 + i; });
/** The ids of the natural blocks above, in order. */
export const NATURAL_BLOCKS = NATURAL.map((n) => B[n]);

// Block ids. A world stores each block in 16 bits, so ids go up to 65535. Item ids sit
// in 256..16383 (and 65536 and up, see items.js), so blocks use 0..255 and 16384..65535.
export const BLOCK_ID_LIMIT = 65536;
export const HIGH_BLOCK_IDS = { first: 16384, last: 65535 };
// The high ids are split: the game's own blocks use the first part, mods the rest.
export const VANILLA_HIGH = { first: 16384, last: 24575 };
export const MOD_HIGH_BLOCK_IDS = { first: 24576, last: 65535 };
/** Is this id a block (as opposed to an item)? */
export const isBlockId = (id) => Number.isInteger(id) && id >= 0 && id < BLOCK_ID_LIMIT && (id < 256 || id >= HIGH_BLOCK_IDS.first);

// Flowing water uses ids FLOW_BASE+1 .. FLOW_BASE+7 (level 1..7). Sources are level 8.
export const FLOW_BASE = 40;
export const isWater = (id) => id === B.WATER || (id > FLOW_BASE && id <= FLOW_BASE + 7);
export const waterLevel = (id) => (id === B.WATER ? 8 : id > FLOW_BASE && id <= FLOW_BASE + 7 ? id - FLOW_BASE : 0);
export const flowId = (level) => FLOW_BASE + level;

export const T = {
  GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG_SIDE: 6,
  LOG_TOP: 7, LEAVES: 8, PLANKS: 9, COBBLE: 10, GLASS: 11, SNOW: 12, SNOW_SIDE: 13,
  BRICK: 14, ORE: 15, BEDROCK: 16, CACTUS_SIDE: 17, CACTUS_TOP: 18, LAMP: 19, GRAVEL: 20,
  COAL_ORE: 21, BIRCH_SIDE: 22, BIRCH_TOP: 23, BIRCH_LEAVES: 24, PINE_SIDE: 25, PINE_TOP: 26,
  PINE_LEAVES: 27, RED_SAND: 28, CLAY_ORANGE: 29, CLAY_CREAM: 30, CLAY_BROWN: 31, ICE: 32,
  TALL_GRASS: 33, FLOWER_RED: 34, FLOWER_YELLOW: 35, DEAD_BUSH: 36, TORCH: 37,
  CRACK0: 48, // 48..57
  BUCK_HIDE: 64, BUCK_FACE: 65, BUCK_BELLY: 66, ANTLER: 67, HOLLOW_SKIN: 68, HOLLOW_FACE: 69,
  FIGURE_CLOTH: 70, FIGURE_SKIN: 71, FIGURE_FACE: 72, // other players on a server
  // item sprites use 80..111 (see items.js)
  // Natural blocks (2.5) use 112..255. Blocks added later use 256..767 and item sprites
  // added later 768..1023; mods' textures start at 1024 (see modding.js).
  SLATE: 112, DEEPSTONE: 113, GRANITE: 114, LIMESTONE: 115, BASALT_SIDE: 116, BASALT_TOP: 117, MARBLE: 118,
  SANDSTONE_SIDE: 119, SANDSTONE_TOP: 120, RED_SANDSTONE_SIDE: 121, RED_SANDSTONE_TOP: 122, COARSE_DIRT: 123,
  MUD: 124, CLAY: 125, BLACK_SAND: 126, PACKED_ICE: 127, SALT_BLOCK: 128, MOSS: 129, ASH: 130, MAGMA: 131,
  REDWOOD_SIDE: 132, REDWOOD_TOP: 133, REDWOOD_LEAVES: 134, ACACIA_SIDE: 135, ACACIA_TOP: 136, ACACIA_LEAVES: 137,
  PALM_SIDE: 138, PALM_TOP: 139, PALM_LEAVES: 140, MANGROVE_SIDE: 141, MANGROVE_TOP: 142, MANGROVE_LEAVES: 143,
  MAPLE_SIDE: 144, MAPLE_TOP: 145, MAPLE_LEAVES: 146, GLOWCAP_STEM: 147, GLOWCAP_STEM_TOP: 148, GLOWCAP_CAP: 149,
  PETRIFIED_SIDE: 150, PETRIFIED_TOP: 151, FOSSIL_STONE: 152, SKYGLASS_CRYSTAL: 153, CAVE_CRYSTAL: 154,
  CORAL_ROSE: 155, CORAL_AZURE: 156, CORAL_GOLD: 157, FERN: 158, REEDS: 159, SHRUB: 160, DRY_GRASS: 161,
  FLOWER_BLUE: 162, FLOWER_WHITE: 163, FLOWER_VIOLET: 164, FLOWER_ORANGE: 165, MUSHROOM_TAN: 166,
  MUSHROOM_SPOTTED: 167, GLOWSHROOM: 168, CAVE_MOSS_TUFT: 169,
};
/** Atlas tiles the game draws itself (textures.js); mods get the tiles after these. */
export const VANILLA_TILES = { first: 0, last: 1023 };

const AIR_DEF = {
  name: 'Air', shape: 'none', opaque: false, solid: false, cutout: false, emit: 0, lightOp: 0,
  hardness: -1, tool: null, tier: 0, drop: null, replaceable: true, gravity: false, support: false, sound: 'stone',
  // Biome colour multiplied into the texture: 'none', 'grass' (grass top, grassy plants) or 'leaf'.
  tint: 'none',
  // Creative palette tab: 'natural', 'stone', 'wood', 'ores', 'colour', 'plants' or 'utility'.
  category: 'natural',
};

function def(name, top, side = top, bottom = top, opts = {}) {
  return {
    ...AIR_DEF, name, top, side, bottom, shape: 'cube', opaque: true, solid: true, lightOp: 15,
    hardness: 1, replaceable: false, drop: undefined, ...opts,
  };
}
const plant = (name, tile, opts = {}) => def(name, tile, tile, tile, {
  shape: 'cross', opaque: false, solid: false, lightOp: 0, hardness: 0, replaceable: true, support: true, sound: 'grass', ...opts,
});

export const BLOCKS = new Array(BLOCK_ID_LIMIT).fill(AIR_DEF);

// The box you aim at and see outlined, for blocks smaller than a full cube:
// [[minX, minY, minZ], [maxX, maxY, maxZ]] within the block, or null for the whole cube. A box
// that leans (a wall torch) carries a tilt as a third element, [[min], [max], tilt], with min and
// max in its own frame: see tilt.js. A tilt is for aiming, the outline and the crack overlay only;
// collision reads the boxes of solid blocks, which never lean.
const px = (n) => n / 16;
const TORCH_BOX = [[px(6.5), 0, px(6.5)], [px(9.5), px(10.5), px(9.5)]]; // the 2 x 10 px stick plus half a pixel
const PLANT_BOX = [[0.15, 0, 0.15], [0.85, 0.85, 0.85]];
// A wall torch is the standing torch (stick 7..9 px across, 0..10 px tall) leaning TORCH_LEAN
// radians away from the block holding it, the centre of its foot WALL_TORCH_FOOT_DEPTH behind the
// wall plane (so its far edge sits just inside the wall) and WALL_TORCH_FOOT_Y up. The mesh
// (mesher.js) and the box both come from wallTorchTilt.
export const TORCH_LEAN = 0.4;
export const WALL_TORCH_FOOT_DEPTH = px(1);
export const WALL_TORCH_FOOT_Y = px(3.5);
/** The tilt (tilt.js) taking a standing torch to a wall torch; attach = [dx, dz] points to the wall. */
export function wallTorchTilt([dx, dz]) {
  const s = -0.5 - WALL_TORCH_FOOT_DEPTH; // the foot from the cell centre, away from the wall
  return {
    axis: dx ? 'z' : 'x', angle: dx ? dx * TORCH_LEAN : -dz * TORCH_LEAN,
    pivot: [0.5, 0, 0.5], at: [0.5 - dx * s, WALL_TORCH_FOOT_Y, 0.5 - dz * s],
  };
}
// The stick plus half a pixel all round (its foot end lies inside the wall, which hides it).
const wallTorchBox = (attach) => [[px(6.5), px(-0.5), px(6.5)], [px(9.5), px(10.5), px(9.5)], wallTorchTilt(attach)];
/** The one box of a torch or plant (what you aim at), or null for any other block. */
export function blockBox(id) {
  const def = BLOCKS[id];
  if (def.shape === 'torch') return TORCH_BOX;
  if (def.shape === 'wallTorch') return (def.box ||= wallTorchBox(def.attach));
  if (def.shape === 'cross') return PLANT_BOX;
  return null;
}
/**
 * The boxes of any block: a slab's or stair's (shapes.js), a torch's or plant's one box, or
 * null for a full cube. The same block always gives the same array.
 */
export const blockBoxes = (id) => BOXES[id];
/** Face index (mesher.js FACES order: +x, -x, +y, -y, +z, -z) of a unit normal. */
export const faceOf = (n) => (n[0] > 0 ? 0 : n[0] < 0 ? 1 : n[1] > 0 ? 2 : n[1] < 0 ? 3 : n[2] > 0 ? 4 : 5);
/**
 * Can block id hold up a torch or plant on its face fi? Solid blocks can, except slabs and stairs
 * on a side they do not cover completely (a torch would hang in the air).
 */
export const solidFace = (id, fi) => SOLID[id] === 1 && (!BOXES[id] || ((COVER[id] >> fi) & 1) === 1);
/** Can a hanging plant (def.hang) hang from block id above it: a whole underside, leaves, or another hanging plant. */
export const hangsFrom = (id) => solidFace(id, 3) || BLOCKS[id].hang === true;

// Fast lookup tables. They are declared before any block is registered, so addBlock may be
// called anywhere below.
export const OPAQUE = new Uint8Array(BLOCK_ID_LIMIT);      // hides neighbor faces
export const OCCLUDES = new Uint8Array(BLOCK_ID_LIMIT);    // casts ambient occlusion
export const LIGHT_OP = new Uint8Array(BLOCK_ID_LIMIT);    // light attenuation (15 = blocks light)
export const EMIT = new Uint8Array(BLOCK_ID_LIMIT);
export const SOLID = new Uint8Array(BLOCK_ID_LIMIT);
export const REPLACEABLE = new Uint8Array(BLOCK_ID_LIMIT);
export const BOXES = new Array(BLOCK_ID_LIMIT).fill(null); // blockBoxes(id)
// Sides a partial block (slab, stairs) covers completely, as bits 1 << face (mesher.js FACES order:
// +x, -x, +y, -y, +z, -z); 63 for an opaque cube. A side covered completely holds up a torch.
// Thin panels (shapes.js THIN: doors, trapdoors, ladders) cover nothing: 0.
export const COVER = new Uint8Array(BLOCK_ID_LIMIT);
const ONE_BOX = new WeakMap(); // a torch's or plant's box -> [box], so blockBoxes keeps returning the same array
// What ores and caves treat as rock.
export const STONE_FAMILY = new Uint8Array(BLOCK_ID_LIMIT);
const STONES = [B.STONE, B.SLATE, B.DEEPSTONE, B.GRANITE, B.LIMESTONE, B.BASALT, B.MARBLE];
// Rebuilt after mods register blocks (see modding.js).
function refreshBlock(i) {
  const b = BLOCKS[i];
  OPAQUE[i] = b.opaque && b.shape === 'cube' ? 1 : 0;
  OCCLUDES[i] = (b.opaque || b.cutout) && b.shape === 'cube' ? 1 : 0;
  LIGHT_OP[i] = b.lightOp;
  EMIT[i] = b.emit;
  SOLID[i] = b.solid ? 1 : 0;
  REPLACEABLE[i] = b.replaceable ? 1 : 0;
  const shaped = shapeBoxes(b), one = shaped ? null : blockBox(i);
  if (one && !ONE_BOX.has(one)) ONE_BOX.set(one, [one]);
  BOXES[i] = shaped || (one ? ONE_BOX.get(one) : null);
  COVER[i] = shaped ? (THIN.has(b.shape) ? 0 : coverMask(shaped)) : OPAQUE[i] ? 63 : 0;
}
export function refreshBlockTables() {
  for (let i = 0; i < BLOCK_ID_LIMIT; i++) refreshBlock(i);
  STONE_FAMILY.fill(0);
  for (const id of STONES) STONE_FAMILY[id] = 1;
}
/** The B key of each of the game's own block ids (BLOCK_KEYS[B.STONE] === 'STONE'). */
export const BLOCK_KEYS = [];
for (const [k, id] of Object.entries(B)) BLOCK_KEYS[id] = k;
// The next id addBlock hands out: after the natural blocks, in the game's part of the high ids.
let nextHigh = VANILLA_HIGH.first + NATURAL.length;
/**
 * Register one of the game's own blocks at the next free id in VANILLA_HIGH and record it as
 * B[key]. Ids are saved in worlds, so blocks must always be added in the same order, at the end.
 * `def` is a full block def (from defineBlock); it should say its `category`.
 */
export function addBlock(key, def) {
  if (key in B) throw new Error(`Block ${key} already exists`);
  if (nextHigh > VANILLA_HIGH.last) throw new Error('No block ids left in VANILLA_HIGH');
  const id = nextHigh++;
  B[key] = id;
  BLOCK_KEYS[id] = key;
  BLOCKS[id] = def;
  refreshBlock(id);
  return id;
}

BLOCKS[B.GRASS] = def('Grass', T.GRASS_TOP, T.GRASS_SIDE, T.DIRT, { hardness: 0.6, tool: 'shovel', drop: B.DIRT, sound: 'grass', tint: 'grass' });
BLOCKS[B.DIRT] = def('Dirt', T.DIRT, T.DIRT, T.DIRT, { hardness: 0.5, tool: 'shovel', sound: 'dirt' });
BLOCKS[B.STONE] = def('Stone', T.STONE, T.STONE, T.STONE, { hardness: 1.5, tool: 'pickaxe', tier: 1, drop: B.COBBLE });
BLOCKS[B.SAND] = def('Sand', T.SAND, T.SAND, T.SAND, { hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
BLOCKS[B.WATER] = def('Water', T.WATER, T.WATER, T.WATER, {
  shape: 'fluid', opaque: false, solid: false, lightOp: 2, hardness: -1, replaceable: true, drop: null,
});
BLOCKS[B.LOG] = def('Oak Log', T.LOG_TOP, T.LOG_SIDE, T.LOG_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
const LEAF = { opaque: false, cutout: true, lightOp: 1, hardness: 0.2, sound: 'grass', drop: 'leaves', tint: 'leaf' };
BLOCKS[B.LEAVES] = def('Oak Leaves', T.LEAVES, T.LEAVES, T.LEAVES, LEAF);
BLOCKS[B.PLANKS] = def('Oak Planks', T.PLANKS, T.PLANKS, T.PLANKS, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.COBBLE] = def('Cobblestone', T.COBBLE, T.COBBLE, T.COBBLE, { hardness: 2, tool: 'pickaxe', tier: 1 });
BLOCKS[B.GLASS] = def('Glass', T.GLASS, T.GLASS, T.GLASS, { opaque: false, lightOp: 0, hardness: 0.3, sound: 'glass' });
BLOCKS[B.SNOW] = def('Snowy Turf', T.SNOW, T.SNOW_SIDE, T.DIRT, { hardness: 0.6, tool: 'shovel', drop: B.DIRT, sound: 'snow' });
BLOCKS[B.BRICK] = def('Bricks', T.BRICK, T.BRICK, T.BRICK, { hardness: 2, tool: 'pickaxe', tier: 1 });
BLOCKS[B.ORE] = def('Skyglass Ore', T.ORE, T.ORE, T.ORE, { hardness: 3, tool: 'pickaxe', tier: 5, drop: 258 });
BLOCKS[B.BEDROCK] = def('Bedrock', T.BEDROCK, T.BEDROCK, T.BEDROCK, { hardness: -1, creative: false });
BLOCKS[B.CACTUS] = def('Cactus', T.CACTUS_TOP, T.CACTUS_SIDE, T.CACTUS_TOP, { hardness: 0.4, sound: 'grass' });
BLOCKS[B.LAMP] = def('Sun Lamp', T.LAMP, T.LAMP, T.LAMP, { emit: 15, hardness: 0.3, sound: 'glass' });
BLOCKS[B.GRAVEL] = def('Gravel', T.GRAVEL, T.GRAVEL, T.GRAVEL, { hardness: 0.6, tool: 'shovel', gravity: true, sound: 'dirt' });
BLOCKS[B.COAL_ORE] = def('Coal Ore', T.COAL_ORE, T.COAL_ORE, T.COAL_ORE, { hardness: 2.5, tool: 'pickaxe', tier: 1, drop: 257 });
BLOCKS[B.BIRCH_LOG] = def('Birch Log', T.BIRCH_TOP, T.BIRCH_SIDE, T.BIRCH_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.BIRCH_LEAVES] = def('Birch Leaves', T.BIRCH_LEAVES, T.BIRCH_LEAVES, T.BIRCH_LEAVES, LEAF);
BLOCKS[B.PINE_LOG] = def('Pine Log', T.PINE_TOP, T.PINE_SIDE, T.PINE_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.PINE_LEAVES] = def('Pine Needles', T.PINE_LEAVES, T.PINE_LEAVES, T.PINE_LEAVES, LEAF);
BLOCKS[B.RED_SAND] = def('Red Sand', T.RED_SAND, T.RED_SAND, T.RED_SAND, { hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
BLOCKS[B.CLAY_ORANGE] = def('Amber Clay', T.CLAY_ORANGE, T.CLAY_ORANGE, T.CLAY_ORANGE, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.CLAY_CREAM] = def('Cream Clay', T.CLAY_CREAM, T.CLAY_CREAM, T.CLAY_CREAM, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.CLAY_BROWN] = def('Umber Clay', T.CLAY_BROWN, T.CLAY_BROWN, T.CLAY_BROWN, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.ICE] = def('Ice', T.ICE, T.ICE, T.ICE, { lightOp: 1, hardness: 0.5, drop: null, sound: 'glass', slippery: true });
BLOCKS[B.SNOW_BLOCK] = def('Snow', T.SNOW, T.SNOW, T.SNOW, { hardness: 0.3, tool: 'shovel', sound: 'snow' });
BLOCKS[B.TALL_GRASS] = plant('Tall Grass', T.TALL_GRASS, { drop: null, tint: 'grass' });
BLOCKS[B.FLOWER_RED] = plant('Emberbloom', T.FLOWER_RED);
BLOCKS[B.FLOWER_YELLOW] = plant('Sunpetal', T.FLOWER_YELLOW);
BLOCKS[B.DEAD_BUSH] = plant('Dry Shrub', T.DEAD_BUSH, { drop: 'deadbush' });
BLOCKS[B.TORCH] = def('Torch', T.TORCH, T.TORCH, T.TORCH, {
  shape: 'torch', opaque: false, solid: false, lightOp: 0, emit: 14, hardness: 0, support: true, sound: 'wood',
});
// Wall torches: `attach` points from the torch to the block holding it (+x east, +z south).
// They lean away from it, and drop as an ordinary torch.
for (const [id, attach] of [[B.WALL_TORCH_E, [1, 0]], [B.WALL_TORCH_W, [-1, 0]], [B.WALL_TORCH_S, [0, 1]], [B.WALL_TORCH_N, [0, -1]]]) {
  BLOCKS[id] = { ...BLOCKS[B.TORCH], shape: 'wallTorch', support: false, attach, drop: B.TORCH, creative: false };
}

// ---------- natural blocks (2.5) ----------
const one = (name, tile, opts) => def(name, tile, tile, tile, opts);
const rock = (name, tile, hardness, opts = {}) => one(name, tile, { hardness, tool: 'pickaxe', tier: 1, ...opts });
const log = (name, top, side) => def(name, top, side, top, { hardness: 2, tool: 'axe', sound: 'wood' });
const leaf = (name, tile, opts = {}) => one(name, tile, { ...LEAF, ...opts });
// Oak leaves also drop apples (see blockDrops); every species' leaves drop its sapling (set below).
BLOCKS[B.LEAVES].apple = true;
BLOCKS[B.SLATE] = rock('Slate', T.SLATE, 1.8);
BLOCKS[B.DEEPSTONE] = rock('Deepstone', T.DEEPSTONE, 3);
BLOCKS[B.GRANITE] = rock('Granite', T.GRANITE, 1.8);
BLOCKS[B.LIMESTONE] = rock('Limestone', T.LIMESTONE, 1.2);
BLOCKS[B.BASALT] = def('Basalt', T.BASALT_TOP, T.BASALT_SIDE, T.BASALT_TOP, { hardness: 2, tool: 'pickaxe', tier: 1 });
BLOCKS[B.MARBLE] = rock('Marble', T.MARBLE, 1.8);
BLOCKS[B.SANDSTONE] = def('Sandstone', T.SANDSTONE_TOP, T.SANDSTONE_SIDE, T.SANDSTONE_TOP, { hardness: 1, tool: 'pickaxe', tier: 1 });
BLOCKS[B.RED_SANDSTONE] = def('Red Sandstone', T.RED_SANDSTONE_TOP, T.RED_SANDSTONE_SIDE, T.RED_SANDSTONE_TOP, { hardness: 1, tool: 'pickaxe', tier: 1 });
BLOCKS[B.COARSE_DIRT] = one('Coarse Dirt', T.COARSE_DIRT, { hardness: 0.6, tool: 'shovel', sound: 'dirt' });
BLOCKS[B.MUD] = one('Mud', T.MUD, { hardness: 0.5, tool: 'shovel', sound: 'dirt' });
BLOCKS[B.CLAY] = one('Clay', T.CLAY, { hardness: 0.6, tool: 'shovel', sound: 'dirt' });
BLOCKS[B.BLACK_SAND] = one('Black Sand', T.BLACK_SAND, { hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
BLOCKS[B.PACKED_ICE] = one('Packed Ice', T.PACKED_ICE, { hardness: 0.5, tool: 'pickaxe', sound: 'glass', slippery: true });
BLOCKS[B.SALT_BLOCK] = one('Salt Block', T.SALT_BLOCK, { hardness: 0.8, tool: 'pickaxe' });
BLOCKS[B.MOSS] = one('Moss', T.MOSS, { hardness: 0.3, tool: 'shovel', sound: 'grass' });
BLOCKS[B.ASH] = one('Ash', T.ASH, { hardness: 0.4, tool: 'shovel', sound: 'sand' });
BLOCKS[B.MAGMA] = rock('Magma Rock', T.MAGMA, 2, { emit: 10 });
BLOCKS[B.REDWOOD_LOG] = log('Redwood Log', T.REDWOOD_TOP, T.REDWOOD_SIDE);
BLOCKS[B.REDWOOD_LEAVES] = leaf('Redwood Needles', T.REDWOOD_LEAVES);
BLOCKS[B.ACACIA_LOG] = log('Acacia Log', T.ACACIA_TOP, T.ACACIA_SIDE);
BLOCKS[B.ACACIA_LEAVES] = leaf('Acacia Leaves', T.ACACIA_LEAVES);
BLOCKS[B.PALM_LOG] = log('Palm Log', T.PALM_TOP, T.PALM_SIDE);
BLOCKS[B.PALM_LEAVES] = leaf('Palm Fronds', T.PALM_LEAVES);
BLOCKS[B.MANGROVE_LOG] = log('Mangrove Log', T.MANGROVE_TOP, T.MANGROVE_SIDE);
BLOCKS[B.MANGROVE_LEAVES] = leaf('Mangrove Leaves', T.MANGROVE_LEAVES);
BLOCKS[B.MAPLE_LOG] = log('Amber Maple Log', T.MAPLE_TOP, T.MAPLE_SIDE);
BLOCKS[B.MAPLE_LEAVES] = leaf('Amber Maple Leaves', T.MAPLE_LEAVES, { tint: 'none' });
BLOCKS[B.GLOWCAP_STEM] = def('Glowcap Stem', T.GLOWCAP_STEM_TOP, T.GLOWCAP_STEM, T.GLOWCAP_STEM_TOP, { hardness: 1, tool: 'axe', sound: 'wood' });
BLOCKS[B.GLOWCAP_CAP] = one('Glowcap Cap', T.GLOWCAP_CAP, { hardness: 0.4, tool: 'axe', emit: 11, sound: 'wood' });
BLOCKS[B.PETRIFIED_LOG] = def('Petrified Log', T.PETRIFIED_TOP, T.PETRIFIED_SIDE, T.PETRIFIED_TOP, { hardness: 2.5, tool: 'pickaxe', tier: 1, sound: 'stone' });
BLOCKS[B.FOSSIL_STONE] = rock('Fossil Stone', T.FOSSIL_STONE, 1.5);
const CRYSTAL = { opaque: false, cutout: true, lightOp: 1, sound: 'glass' };
BLOCKS[B.SKYGLASS_CRYSTAL] = one('Skyglass Crystal', T.SKYGLASS_CRYSTAL, { ...CRYSTAL, emit: 7, hardness: 3, tool: 'pickaxe', tier: 5, drop: 258 });
BLOCKS[B.CAVE_CRYSTAL] = one('Cave Crystal', T.CAVE_CRYSTAL, { ...CRYSTAL, emit: 12, hardness: 1, tool: 'pickaxe' });
BLOCKS[B.CORAL_ROSE] = one('Rose Coral', T.CORAL_ROSE, { hardness: 0.6 });
BLOCKS[B.CORAL_AZURE] = one('Azure Coral', T.CORAL_AZURE, { hardness: 0.6 });
BLOCKS[B.CORAL_GOLD] = one('Gold Coral', T.CORAL_GOLD, { hardness: 0.6 });
BLOCKS[B.FERN] = plant('Fern', T.FERN, { tint: 'grass' });
BLOCKS[B.REEDS] = plant('Reeds', T.REEDS);
BLOCKS[B.SHRUB] = plant('Shrub', T.SHRUB, { drop: 'deadbush', tint: 'grass' });
BLOCKS[B.DRY_GRASS] = plant('Dry Grass', T.DRY_GRASS, { drop: null });
BLOCKS[B.FLOWER_BLUE] = plant('Skybell', T.FLOWER_BLUE);
BLOCKS[B.FLOWER_WHITE] = plant('Frostpetal', T.FLOWER_WHITE);
BLOCKS[B.FLOWER_VIOLET] = plant('Duskbloom', T.FLOWER_VIOLET);
BLOCKS[B.FLOWER_ORANGE] = plant('Embercup', T.FLOWER_ORANGE);
BLOCKS[B.MUSHROOM_TAN] = plant('Tan Mushroom', T.MUSHROOM_TAN);
BLOCKS[B.MUSHROOM_SPOTTED] = plant('Spotted Mushroom', T.MUSHROOM_SPOTTED);
BLOCKS[B.GLOWSHROOM] = plant('Glowshroom', T.GLOWSHROOM, { emit: 11 });
BLOCKS[B.CAVE_MOSS_TUFT] = plant('Cave Moss', T.CAVE_MOSS_TUFT, { drop: null });

// Creative palette tabs of the blocks above (the rest stay 'natural').
const CATEGORIES = {
  stone: ['STONE', 'COBBLE', 'BRICK', 'SLATE', 'DEEPSTONE', 'GRANITE', 'LIMESTONE', 'BASALT', 'MARBLE', 'SANDSTONE',
    'RED_SANDSTONE', 'FOSSIL_STONE'],
  wood: ['LOG', 'PLANKS', 'BIRCH_LOG', 'PINE_LOG', 'REDWOOD_LOG', 'ACACIA_LOG', 'PALM_LOG', 'MANGROVE_LOG', 'MAPLE_LOG',
    'GLOWCAP_STEM', 'PETRIFIED_LOG'],
  ores: ['ORE', 'COAL_ORE', 'SKYGLASS_CRYSTAL'],
  colour: ['CLAY_ORANGE', 'CLAY_CREAM', 'CLAY_BROWN'],
  plants: ['LEAVES', 'BIRCH_LEAVES', 'PINE_LEAVES', 'CACTUS', 'TALL_GRASS', 'FLOWER_RED', 'FLOWER_YELLOW', 'DEAD_BUSH',
    'REDWOOD_LEAVES', 'ACACIA_LEAVES', 'PALM_LEAVES', 'MANGROVE_LEAVES', 'MAPLE_LEAVES', 'GLOWCAP_CAP', 'CORAL_ROSE',
    'CORAL_AZURE', 'CORAL_GOLD', 'FERN', 'REEDS', 'SHRUB', 'DRY_GRASS', 'FLOWER_BLUE', 'FLOWER_WHITE', 'FLOWER_VIOLET',
    'FLOWER_ORANGE', 'MUSHROOM_TAN', 'MUSHROOM_SPOTTED', 'GLOWSHROOM', 'CAVE_MOSS_TUFT'],
  utility: ['GLASS', 'LAMP', 'TORCH', 'WALL_TORCH_E', 'WALL_TORCH_W', 'WALL_TORCH_S', 'WALL_TORCH_N'],
};
for (const [category, keys] of Object.entries(CATEGORIES)) for (const k of keys) BLOCKS[B[k]].category = category;

/** The wall torch held up by the block in direction [dx, dz] (one of the four sides). */
export const wallTorchFacing = (dx, dz) => (dx > 0 ? B.WALL_TORCH_E : dx < 0 ? B.WALL_TORCH_W : dz > 0 ? B.WALL_TORCH_S : B.WALL_TORCH_N);
export const isTorch = (id) => id === B.TORCH || BLOCKS[id].shape === 'wallTorch';
for (let l = 1; l <= 7; l++) BLOCKS[flowId(l)] = { ...BLOCKS[B.WATER] };

// ---------- slabs and stairs ----------
// A slab or stair made of a full block: its tiles, hardness, tool, tier, sound, tint and palette tab.
function partOf(baseKey, name, opts) {
  const baseId = B[baseKey], b = BLOCKS[baseId];
  if (baseId === undefined || b.shape !== 'cube') throw new Error(`${baseKey} is not a full block`);
  return {
    ...AIR_DEF, name: `${b.name.replace(/ (Brick|Plank)s$/, ' $1')} ${name}`, top: b.top, side: b.side, bottom: b.bottom, hardness: b.hardness, tool: b.tool,
    tier: b.tier, sound: b.sound, category: b.category, tint: b.tint,
    opaque: false, solid: true, lightOp: 15, replaceable: false, drop: undefined, base: baseId, ...opts,
  };
}
/**
 * Register <BASE>_SLAB (bottom half) and <BASE>_SLAB_TOP. The top slab drops the bottom one and
 * is not in the creative palette: a slab item becomes either when placed. Returns the bottom slab's id.
 */
export function addSlab(baseKey) {
  const bottom = addBlock(`${baseKey}_SLAB`, partOf(baseKey, 'Slab', { shape: 'slab', half: 'bottom' }));
  const top = addBlock(`${baseKey}_SLAB_TOP`, partOf(baseKey, 'Slab', { shape: 'slab', half: 'top', drop: bottom, creative: false }));
  BLOCKS[bottom].slabs = BLOCKS[top].slabs = { bottom, top };
  return bottom;
}
/**
 * Register <BASE>_STAIRS_N/E/S/W, named by the side their high step is on. E, S and W drop the
 * N stairs and are not in the creative palette. Returns the N stairs' id.
 */
export function addStairs(baseKey) {
  const ids = {};
  for (const f of FACINGS) {
    ids[f] = addBlock(`${baseKey}_STAIRS_${f.toUpperCase()}`,
      partOf(baseKey, 'Stairs', { shape: 'stairs', facing: f, ...(f === 'n' ? {} : { drop: ids.n, creative: false }) }));
  }
  for (const f of FACINGS) BLOCKS[ids[f]].stairs = ids;
  return ids.n;
}
// Ids are saved in worlds: these keep their order, and new ones go after them.
addSlab('STONE');
addStairs('STONE');
addSlab('PLANKS');
addStairs('PLANKS');

// ---------- families (section 3) ----------
// New blocks' tiles are handed out from 256 in registration order, recorded as T[key].
let nextTile = 256;
const newTile = (key) => {
  if (key in T) throw new Error(`Tile ${key} already exists`);
  if (nextTile > 767) throw new Error('No block tiles left in 256..767');
  T[key] = nextTile++;
  return T[key];
};
// A block whose look is one new tile on every face.
function tiledDef(key, name, opts) { const t = newTile(key); return def(name, t, t, t, opts); }
const rockLike = (baseKey) => {
  const b = BLOCKS[B[baseKey]];
  return { hardness: b.hardness, tool: b.tool, tier: b.tier, sound: b.sound, category: 'stone' };
};
const slabsAndStairs = (key) => { addSlab(key); addStairs(key); };

// 1. Stones: the cobbled form (if new), polished, bricks, then slabs and stairs.
for (const s of STONE_ROWS) {
  if (s.cobbled && !(s.cobbled in B)) {
    addBlock(s.cobbled, tiledDef(s.cobbled, `Cobbled ${s.name}`, { ...rockLike(s.base), hardness: BLOCKS[B[s.base]].hardness + 0.5 }));
  }
  addBlock(`POLISHED_${s.key}`, tiledDef(`POLISHED_${s.key}`, `Polished ${s.name}`, rockLike(s.base)));
  addBlock(`${s.key}_BRICKS`, tiledDef(`${s.key}_BRICKS`, `${s.name} Bricks`, rockLike(s.base)));
  if (!(`${s.key}_SLAB` in B)) slabsAndStairs(s.key);
  slabsAndStairs(`${s.key}_BRICKS`);
  if (s.cobbled) slabsAndStairs(s.cobbled);
}

// 2. Woods: planks, sapling, plank slabs and stairs.
const SAPLINGS = [];
for (const w of WOODS) {
  const pk = planksKey(w);
  if (!(pk in B)) addBlock(pk, tiledDef(pk, `${w.name} Planks`, { hardness: 2, tool: 'axe', sound: 'wood', category: 'wood' }));
  const sap = addBlock(`${w.key}_SAPLING`, plant(`${w.name} Sapling`, newTile(`${w.key}_SAPLING`), { category: 'plants' }));
  SAPLINGS.push(sap);
  BLOCKS[B[w.leaves]].sapling = sap;
  if (!(`${pk}_SLAB` in B)) slabsAndStairs(pk);
}

// 3. Colours: stained glass (like Glass, tinted) and terracotta.
for (const c of COLOURS) {
  addBlock(`GLASS_${c.key}`, tiledDef(`GLASS_${c.key}`, `${c.name} Stained Glass`, { opaque: false, lightOp: 0, hardness: 0.3, sound: 'glass', category: 'colour' }));
  addBlock(`TERRACOTTA_${c.key}`, tiledDef(`TERRACOTTA_${c.key}`, `${c.name} Terracotta`,
    { hardness: 1.25, tool: 'pickaxe', tier: 1, category: 'colour' }));
}

// 4. Building blocks.
const bricksOf = (baseKey, opts = {}) => ({ hardness: 1.5, tool: 'pickaxe', tier: 1, sound: BLOCKS[B[baseKey]].sound, category: 'stone', ...opts });
addBlock('MOSSY_COBBLE', tiledDef('MOSSY_COBBLE', 'Mossy Cobblestone', rockLike('COBBLE')));
addBlock('MUD_BRICKS', tiledDef('MUD_BRICKS', 'Mud Bricks', bricksOf('MUD', { sound: 'stone' })));
addBlock('SALT_BRICKS', tiledDef('SALT_BRICKS', 'Salt Bricks', bricksOf('SALT_BLOCK', { hardness: 1.2 })));
addBlock('SNOW_BRICKS', tiledDef('SNOW_BRICKS', 'Snow Bricks', bricksOf('SNOW_BLOCK', { hardness: 0.8, tier: 0 })));
addBlock('ICE_BRICKS', tiledDef('ICE_BRICKS', 'Ice Bricks', bricksOf('PACKED_ICE', { hardness: 0.8, tier: 0 })));
// Lanterns: a cube drawn with a cutout (see-through) frame, top and sides from their own tiles.
const lantern = (key, name, emit) => {
  const side = newTile(key), top = newTile(`${key}_TOP`);
  return addBlock(key, def(name, top, side, top, { opaque: false, cutout: true, lightOp: 0, emit, hardness: 0.5, sound: 'glass', category: 'utility' }));
};
lantern('LANTERN_COPPER', 'Copper Lantern', 14);
lantern('LANTERN_SILVER', 'Silver Lantern', 15);
addBlock('GLOW_LAMP', tiledDef('GLOW_LAMP', 'Glowcap Lamp', { emit: 13, hardness: 0.3, sound: 'glass', category: 'utility' }));

// 5. Plants.
const newPlant = (key, name, opts) => addBlock(key, plant(name, newTile(key), { category: 'plants', ...opts }));
newPlant('FLOWER_PINK', 'Rosette');
newPlant('FLOWER_CYAN', 'Tidebloom');
newPlant('TALL_FERN', 'Tall Fern', { tint: 'grass' });
newPlant('CATTAIL', 'Cattail');
newPlant('CACTUS_FLOWER', 'Cactus Bloom');
{
  const side = newTile('BARREL_CACTUS'), top = newTile('BARREL_CACTUS_TOP');
  addBlock('BARREL_CACTUS', def('Barrel Cactus', top, side, top, { ...BLOCKS[B.CACTUS], name: 'Barrel Cactus', top, side, bottom: top, category: 'plants' }));
}
// Hanging Vines hang from the block above (solid, leaves or more vines), not stand on one below.
newPlant('VINE_TUFT', 'Hanging Vines', { support: false, hang: true });
newPlant('MUSHROOM_RED', 'Russet Mushroom');
addBlock('CORAL_VIOLET', tiledDef('CORAL_VIOLET', 'Violet Coral', { hardness: 0.6, category: 'plants' }));

// 6. Ores: each new ore in stone, then its Deepstone form (coal and skyglass ore exist and get
// only the deep form; Emberstone has one form, in basalt). Then the storage blocks.
// Drops are items, set in items.js once the items exist.
const oreDef = (key, name, tier, hardness) => tiledDef(key, name, { hardness, tool: 'pickaxe', tier, category: 'ores' });
for (const o of ORES) {
  if (!(o.block in B)) addBlock(o.block, oreDef(o.block, `${o.name} Ore`, o.tier, 3));
  if (o.deep) addBlock(o.deep, oreDef(o.deep, `Deep ${o.name} Ore`, o.tier, 4.5));
}
for (const s of STORAGE) {
  addBlock(s.key, tiledDef(s.key, s.name, { hardness: s.key === 'COAL_BLOCK' ? 3 : 4, tool: 'pickaxe', tier: s.tier, category: 'ores' }));
}
/** The saplings of WOODS, in order. */
export const SAPLING_BLOCKS = SAPLINGS;

// 7. Lava: a source (level 4) and three flowing levels, drawn glowing in the solid pass; and
// Emberglass, what a lava source turns into where it meets water.
{
  const t = newTile('LAVA');
  const lava = def('Lava', t, t, t, {
    shape: 'fluid', opaque: false, solid: false, emit: 15, lightOp: 15, hardness: -1, replaceable: true, drop: null,
    creative: false, category: 'natural',
  });
  addBlock('LAVA', lava);
  for (let l = 1; l <= 3; l++) addBlock(`LAVA_FLOW_${l}`, { ...lava });
}
addBlock('EMBERGLASS', tiledDef('EMBERGLASS', 'Emberglass', { hardness: 12, tool: 'pickaxe', tier: 5, sound: 'glass', category: 'natural' }));
const LAVA_ID = B.LAVA;
/** Lava: the source or a flowing level (LAVA_FLOW_n is LAVA + n). */
export const isLava = (id) => id >= LAVA_ID && id <= LAVA_ID + 3;
/** A lava block's level: 4 for the source, 3..1 flowing, else 0. */
export const lavaLevel = (id) => (id === LAVA_ID ? 4 : id > LAVA_ID && id <= LAVA_ID + 3 ? id - LAVA_ID : 0);
/** The flowing lava block of a level 1..3. */
export const lavaFlowId = (level) => LAVA_ID + level;
/** Water or lava. */
export const isFluid = (id) => isWater(id) || isLava(id);

// ---------- blocks that face a way (section 4) ----------
/**
 * Register KEY_N, KEY_E, KEY_S and KEY_W (in that order), named by the side their front is on;
 * B[KEY] is the N form. defFor(facing) gives each form's def, with its `front` tile (drawn on
 * that side; top, side and bottom elsewhere). Each def gets `facing`, `facings` ({ n, e, s, w }
 * ids) and `base` (the N id). E, S and W are not in the creative palette and drop the N form,
 * unless defFor says what they drop.
 */
export function addFacing(key, defFor) {
  const ids = {};
  for (const f of FACINGS) {
    const d = defFor(f);
    ids[f] = addBlock(`${key}_${f.toUpperCase()}`,
      { ...d, facing: f, ...(f === 'n' ? {} : { drop: d.drop === undefined ? ids.n : d.drop, creative: false }) });
  }
  B[key] = ids.n;
  for (const f of FACINGS) Object.assign(BLOCKS[ids[f]], { facings: ids, base: ids.n });
}

// 8. Crafting and storage: the Crafting Table, the Furnace (unlit and lit) and the Chest.
{
  const top = newTile('CRAFTING_TABLE_TOP'), side = newTile('CRAFTING_TABLE_SIDE'), bottom = newTile('CRAFTING_TABLE_BOTTOM');
  addBlock('CRAFTING_TABLE', def('Crafting Table', top, side, bottom,
    { hardness: BLOCKS[B.PLANKS].hardness, tool: 'axe', sound: 'wood', category: 'utility', use: 'table' }));
}
{
  const front = newTile('FURNACE_FRONT'), frontLit = newTile('FURNACE_FRONT_LIT'), side = newTile('FURNACE_SIDE'), top = newTile('FURNACE_TOP');
  const furnace = { hardness: BLOCKS[B.COBBLE].hardness, tool: 'pickaxe', tier: 1, sound: 'stone', category: 'utility', use: 'furnace', data: 'furnace' };
  addFacing('FURNACE', () => def('Furnace', top, side, top, { ...furnace, front }));
  addFacing('FURNACE_LIT', () => def('Furnace', top, side, top, { ...furnace, front: frontLit, emit: 13, drop: B.FURNACE, creative: false }));
}
{
  const front = newTile('CHEST_FRONT'), side = newTile('CHEST_SIDE'), top = newTile('CHEST_TOP');
  addFacing('CHEST', () => def('Chest', top, side, top,
    { hardness: BLOCKS[B.PLANKS].hardness, tool: 'axe', sound: 'wood', category: 'utility', use: 'chest', data: 'chest', front }));
}
const FURNACE_FACING = new Map();
for (const f of FACINGS) { FURNACE_FACING.set(BLOCKS[B.FURNACE].facings[f], f); FURNACE_FACING.set(BLOCKS[B.FURNACE_LIT].facings[f], f); }
/** The furnace with the same facing as furnace id, lit or not (any other id is returned as it is). */
export function litFurnace(id, lit) {
  const f = FURNACE_FACING.get(id);
  if (f !== undefined) return BLOCKS[lit ? B.FURNACE_LIT : B.FURNACE].facings[f];
  // A mod furnace (mod API 1.4): each form knows its other half, lit or unlit, with the same facing.
  const b = BLOCKS[id];
  return b && b.litPair !== undefined && !!b.lit !== lit ? b.litPair : id;
}

// ---------- farming (section 5) ----------
// 9. Farmland (dry, then wet), the stages of each crop in CROPS, the Pumpkin, then the wild crops.
// A crop's stages are blocks: `crop.next` is the block the stage grows into (null on the last).
// Drops are items, set in items.js once the items exist. Growth is in farming.js.
for (const [key, wet] of [['FARMLAND', false], ['FARMLAND_WET', true]]) {
  addBlock(key, def('Farmland', newTile(key), T.DIRT, T.DIRT,
    { hardness: 0.6, tool: 'shovel', sound: 'dirt', drop: B.DIRT, creative: false, farmland: true, ...(wet ? { wet: true } : {}) }));
}
for (const c of CROPS) {
  const ids = [];
  for (let stage = 0; stage < c.stages; stage++) {
    const key = `${c.block}_${stage}`;
    ids.push(addBlock(key, plant(c.key === 'PUMPKIN' ? 'Pumpkin Vine' : `${c.name} Crop`, newTile(key),
      { support: false, replaceable: false, creative: false, category: 'plants', crop: { key: c.key, stage, next: null } })));
  }
  ids.forEach((id, i) => { if (i + 1 < ids.length) BLOCKS[id].crop.next = ids[i + 1]; });
}
{
  const side = newTile('PUMPKIN_SIDE'), top = newTile('PUMPKIN_TOP');
  addBlock('PUMPKIN', def('Pumpkin', top, side, top, { hardness: 1, tool: 'axe', sound: 'wood', category: 'plants' }));
  BLOCKS[B[`${CROPS.find((c) => c.key === 'PUMPKIN').block}_2`]].crop.next = B.PUMPKIN;
}
for (const c of CROPS) if (c.wild !== 'PUMPKIN') newPlant(c.wild, `Wild ${c.name}`);

// ---------- blocks with states (section 5) ----------
/**
 * Register one block for each combination of `fields`, a list of [name, values, letters] (letters:
 * one per value, for the key). Blocks go in order with the last field changing fastest, keyed
 * `<KEY>_<letters>` (OAK_DOOR_LNLC), and B[KEY] is the first. defFor(state) gives each def; every
 * def gets `state` (field -> value) and the shared `variants` table ({ key, fields, ids }), which
 * withState reads. Returns the first id.
 */
export function addStates(key, fields, defFor) {
  const variants = { key, fields: fields.map(([name, values]) => [name, values]), ids: [] };
  const count = fields.reduce((n, [, values]) => n * values.length, 1);
  for (let i = 0; i < count; i++) {
    const state = {};
    let letters = '', rest = i;
    for (let f = fields.length - 1; f >= 0; f--) {
      const [name, values, ls] = fields[f];
      const v = rest % values.length;
      rest = Math.floor(rest / values.length);
      state[name] = values[v];
      letters = ls[v] + letters;
    }
    const ordered = Object.fromEntries(fields.map(([name]) => [name, state[name]]));
    variants.ids.push(addBlock(`${key}_${letters}`, { ...defFor(ordered), state: Object.freeze(ordered), variants }));
  }
  Object.freeze(variants.ids);
  Object.freeze(variants);
  B[key] = variants.ids[0];
  return variants.ids[0];
}
/**
 * The block of the same kind as `id` with the `state` fields in `changes` changed (for any block
 * with `variants`; any other block is returned as it is). An unknown field or value throws.
 */
export function withState(id, changes) {
  const b = BLOCKS[id], v = b.variants;
  if (!v) return id;
  let i = 0;
  for (const [name, values] of v.fields) {
    const want = Object.hasOwn(changes, name) ? changes[name] : b.state[name];
    const k = values.indexOf(want);
    if (k < 0) throw new Error(`${b.name}: ${name} must be one of ${values.join(', ')}, not ${want}`);
    i = i * values.length + k;
  }
  for (const name of Object.keys(changes)) if (!v.fields.some(([n]) => n === name)) throw new Error(`${b.name} has no ${name}`);
  return v.ids[i];
}

// 10. Doors: two blocks tall, each half a thin panel (shapes.js) on the side it faces, turned by
// its hinge when open. 32 states a door: half, facing, hinge, closed / open (see addDoor).
const DOOR_FIELDS = [
  ['half', ['lower', 'upper'], ['L', 'U']],
  ['facing', FACINGS, ['N', 'E', 'S', 'W']],
  ['hinge', ['l', 'r'], ['L', 'R']],
  ['open', [false, true], ['C', 'O']],
];
/**
 * Register a door's 32 states (addStates with DOOR_FIELDS) and two new tiles, <KEY>_UPPER and
 * <KEY>_LOWER. `facing` is the side of the cell the closed door lies on (the side it was placed
 * from); hinge 'l' or 'r' as seen from that side. Each def: `door`, `toggle`, `item` (the first
 * id, which the inventory holds; lower halves drop it, upper halves nothing), `icon` (the upper
 * tile); only the first is in the creative palette. opts: hardness, tool, sound, category.
 */
export function addDoor(key, name, opts) {
  const upper = newTile(`${key}_UPPER`), lower = newTile(`${key}_LOWER`);
  const first = nextHigh;
  return addStates(key, DOOR_FIELDS, (st) => {
    const t = st.half === 'upper' ? upper : lower;
    return {
      // A closed door blocks light (2.5.2); an open one lets it through.
      ...AIR_DEF, name, top: t, side: t, bottom: t, shape: 'door', opaque: false, solid: true, lightOp: st.open ? 0 : 15,
      replaceable: false, hardness: 1, tier: 0, ...opts,
      door: true, toggle: true, item: first, icon: upper, drop: st.half === 'upper' ? null : first,
      ...(st.half === 'lower' && st.facing === 'n' && st.hinge === 'l' && !st.open ? {} : { creative: false }),
    };
  });
}
const DOOR_WOOD = { hardness: 3, tool: 'axe', sound: 'wood', category: 'wood' };
for (const w of WOODS) addDoor(`${w.key}_DOOR`, `${w.name} Door`, DOOR_WOOD);
addDoor('IRON_DOOR', 'Iron Door', { hardness: 5, tool: 'pickaxe', sound: 'stone', category: 'utility' });

// 11. Trapdoors: a thin hatch on the bottom or top half of a cell; open, it stands against its
// facing side (shapes.js). 16 states a trapdoor: half, facing, closed / open (see addTrapdoor).
// They need no support.
const TRAPDOOR_FIELDS = [
  ['half', ['bottom', 'top'], ['B', 'T']],
  ['facing', FACINGS, ['N', 'E', 'S', 'W']],
  ['open', [false, true], ['C', 'O']],
];
/**
 * Register a trapdoor's 16 states (addStates with TRAPDOOR_FIELDS: half B / T, facing N / E / S / W,
 * closed C / open O, keyed like OAK_TRAPDOOR_BNC) and one new tile, <KEY>. `facing` is the side the
 * hatch stands against when open. Each def: `toggle`, `item` (the first id) and drop = item; only
 * the first is in the creative palette. opts: hardness, tool, sound, category. Returns the first id.
 */
export function addTrapdoor(key, name, opts) {
  const t = newTile(key);
  const first = nextHigh;
  return addStates(key, TRAPDOOR_FIELDS, (st) => ({
    // Closed, it blocks light like a door (2.5.2); open, it lets it through.
    ...AIR_DEF, name, top: t, side: t, bottom: t, shape: 'trapdoor', opaque: false, solid: true, lightOp: st.open ? 0 : 15,
    replaceable: false, hardness: 1, tier: 0, ...opts,
    toggle: true, item: first, drop: first,
    ...(st.half === 'bottom' && st.facing === 'n' && !st.open ? {} : { creative: false }),
  }));
}
for (const w of WOODS) addTrapdoor(`${w.key}_TRAPDOOR`, `${w.name} Trapdoor`, DOOR_WOOD);

// 12. The Ladder: a 3 px panel hung on the side of a whole block, named by the side its wall is on
// (LADDER_N's wall is north of it). It needs its wall, as wall torches do (`attach`), and bodies in
// its cell climb it (`climb`, player.js).
{
  const t = newTile('LADDER');
  const ATTACH = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
  addFacing('LADDER', (f) => def('Ladder', t, t, t, {
    shape: 'ladder', opaque: false, cutout: true, solid: true, lightOp: 0,
    hardness: 0.4, tool: 'axe', sound: 'wood', category: 'utility', attach: ATTACH[f], climb: true,
  }));
}

// 13. What the Lamplighters built with (2.7), found in ruins only: pale bricks (whole and worn), a
// carved block with a lamp niche, paving, blackened metal, and their lamps, long gone cold.
{
  const pale = { hardness: 2, tool: 'pickaxe', tier: 1, sound: 'stone', category: 'stone' };
  addBlock('LAMPLIGHTER_BRICKS', tiledDef('LAMPLIGHTER_BRICKS', 'Lamplighter Bricks', pale));
  slabsAndStairs('LAMPLIGHTER_BRICKS');
  addBlock('LAMPLIGHTER_BRICKS_WORN', tiledDef('LAMPLIGHTER_BRICKS_WORN', 'Worn Lamplighter Bricks', pale));
  addBlock('LAMPLIGHTER_NICHE', def('Lamplighter Niche', T.LAMPLIGHTER_BRICKS, newTile('LAMPLIGHTER_NICHE'), T.LAMPLIGHTER_BRICKS, pale));
  addBlock('LAMPLIGHTER_PAVING', tiledDef('LAMPLIGHTER_PAVING', 'Lamplighter Paving', pale));
  addSlab('LAMPLIGHTER_PAVING');
  addBlock('BLACKENED_METAL', tiledDef('BLACKENED_METAL', 'Blackened Metal', { hardness: 4, tool: 'pickaxe', tier: 2, sound: 'stone', category: 'stone' }));
  lantern('OLD_LAMP', 'Old Lamp', 0);
}

refreshBlockTables();

// Template for new cube blocks (used by mods).
export const defineBlock = def;

// What a block drops when mined. Returns [[itemId, count], ...].
export function blockDrops(id, rnd = Math.random) {
  const d = BLOCKS[id].drop;
  if (d === null) return [];
  if (d === undefined) return [[id, 1]];
  if (d === 'leaves') {
    // Leaves: their species' sapling at 5%; oak leaves an apple at 6%, other leaves a stick at 8%.
    const b = BLOCKS[id], out = [];
    if (b.sapling && rnd() < 0.05) out.push([b.sapling, 1]);
    if (b.apple && rnd() < 0.06) out.push([259, 1]);
    else if (rnd() < 0.08) out.push([256, 1]);
    return out;
  }
  if (d === 'deadbush') return rnd() < 0.5 ? [[256, 1]] : [];
  if (d.rolls) {
    // [[id, min, max, chance = 1], ...]: each roll that passes its chance gives min..max (none if 0).
    const out = [];
    for (const [rid, min, max, chance = 1] of d.rolls) {
      if (chance < 1 && rnd() >= chance) continue;
      const n = min + Math.floor(rnd() * (max - min + 1));
      if (n > 0) out.push([rid, n]);
    }
    return out;
  }
  if (Array.isArray(d)) return d; // [[itemId, count], ...] (mods)
  return [[d, 1]];
}

export const DEFAULT_HOTBAR = [B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.TORCH, B.LAMP];

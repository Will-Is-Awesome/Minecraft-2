// Block and texture-tile registry.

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

// Block ids. A world stores each block in 16 bits, so ids go up to 65535. Item ids sit
// in 256..16383 (and 65536 and up, see items.js), so blocks use 0..255 and 16384..65535.
export const BLOCK_ID_LIMIT = 65536;
export const HIGH_BLOCK_IDS = { first: 16384, last: 65535 };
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
  // item sprites start at 80 (see items.js)
};

const AIR_DEF = {
  name: 'Air', shape: 'none', opaque: false, solid: false, cutout: false, emit: 0, lightOp: 0,
  hardness: -1, tool: null, tier: 0, drop: null, replaceable: true, gravity: false, support: false, sound: 'stone',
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
BLOCKS[B.GRASS] = def('Grass', T.GRASS_TOP, T.GRASS_SIDE, T.DIRT, { hardness: 0.6, tool: 'shovel', drop: B.DIRT, sound: 'grass' });
BLOCKS[B.DIRT] = def('Dirt', T.DIRT, T.DIRT, T.DIRT, { hardness: 0.5, tool: 'shovel', sound: 'dirt' });
BLOCKS[B.STONE] = def('Stone', T.STONE, T.STONE, T.STONE, { hardness: 1.5, tool: 'pickaxe', tier: 1, drop: B.COBBLE });
BLOCKS[B.SAND] = def('Sand', T.SAND, T.SAND, T.SAND, { hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
BLOCKS[B.WATER] = def('Water', T.WATER, T.WATER, T.WATER, {
  shape: 'fluid', opaque: false, solid: false, lightOp: 2, hardness: -1, replaceable: true, drop: null,
});
BLOCKS[B.LOG] = def('Oak Log', T.LOG_TOP, T.LOG_SIDE, T.LOG_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.LEAVES] = def('Oak Leaves', T.LEAVES, T.LEAVES, T.LEAVES, {
  opaque: false, cutout: true, lightOp: 1, hardness: 0.2, sound: 'grass', drop: 'leaves',
});
BLOCKS[B.PLANKS] = def('Planks', T.PLANKS, T.PLANKS, T.PLANKS, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.COBBLE] = def('Cobblestone', T.COBBLE, T.COBBLE, T.COBBLE, { hardness: 2, tool: 'pickaxe', tier: 1 });
BLOCKS[B.GLASS] = def('Glass', T.GLASS, T.GLASS, T.GLASS, { opaque: false, lightOp: 0, hardness: 0.3, drop: null, sound: 'glass' });
BLOCKS[B.SNOW] = def('Snowy Turf', T.SNOW, T.SNOW_SIDE, T.DIRT, { hardness: 0.6, tool: 'shovel', drop: B.DIRT, sound: 'snow' });
BLOCKS[B.BRICK] = def('Brick', T.BRICK, T.BRICK, T.BRICK, { hardness: 2, tool: 'pickaxe', tier: 1 });
BLOCKS[B.ORE] = def('Skyglass Ore', T.ORE, T.ORE, T.ORE, { hardness: 3, tool: 'pickaxe', tier: 2, drop: 258 });
BLOCKS[B.BEDROCK] = def('Bedrock', T.BEDROCK, T.BEDROCK, T.BEDROCK, { hardness: -1 });
BLOCKS[B.CACTUS] = def('Cactus', T.CACTUS_TOP, T.CACTUS_SIDE, T.CACTUS_TOP, { hardness: 0.4, sound: 'grass' });
BLOCKS[B.LAMP] = def('Sun Lamp', T.LAMP, T.LAMP, T.LAMP, { emit: 15, hardness: 0.3, sound: 'glass' });
BLOCKS[B.GRAVEL] = def('Gravel', T.GRAVEL, T.GRAVEL, T.GRAVEL, { hardness: 0.6, tool: 'shovel', gravity: true, sound: 'dirt' });
BLOCKS[B.COAL_ORE] = def('Coal Ore', T.COAL_ORE, T.COAL_ORE, T.COAL_ORE, { hardness: 2.5, tool: 'pickaxe', tier: 1, drop: 257 });
BLOCKS[B.BIRCH_LOG] = def('Birch Log', T.BIRCH_TOP, T.BIRCH_SIDE, T.BIRCH_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.BIRCH_LEAVES] = def('Birch Leaves', T.BIRCH_LEAVES, T.BIRCH_LEAVES, T.BIRCH_LEAVES, {
  opaque: false, cutout: true, lightOp: 1, hardness: 0.2, sound: 'grass', drop: 'leaves',
});
BLOCKS[B.PINE_LOG] = def('Pine Log', T.PINE_TOP, T.PINE_SIDE, T.PINE_TOP, { hardness: 2, tool: 'axe', sound: 'wood' });
BLOCKS[B.PINE_LEAVES] = def('Pine Needles', T.PINE_LEAVES, T.PINE_LEAVES, T.PINE_LEAVES, {
  opaque: false, cutout: true, lightOp: 1, hardness: 0.2, sound: 'grass', drop: null,
});
BLOCKS[B.RED_SAND] = def('Red Sand', T.RED_SAND, T.RED_SAND, T.RED_SAND, { hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
BLOCKS[B.CLAY_ORANGE] = def('Amber Clay', T.CLAY_ORANGE, T.CLAY_ORANGE, T.CLAY_ORANGE, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.CLAY_CREAM] = def('Cream Clay', T.CLAY_CREAM, T.CLAY_CREAM, T.CLAY_CREAM, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.CLAY_BROWN] = def('Umber Clay', T.CLAY_BROWN, T.CLAY_BROWN, T.CLAY_BROWN, { hardness: 1.25, tool: 'pickaxe', tier: 1 });
BLOCKS[B.ICE] = def('Ice', T.ICE, T.ICE, T.ICE, { lightOp: 1, hardness: 0.5, drop: null, sound: 'glass', slippery: true });
BLOCKS[B.SNOW_BLOCK] = def('Snow', T.SNOW, T.SNOW, T.SNOW, { hardness: 0.3, tool: 'shovel', sound: 'snow' });
BLOCKS[B.TALL_GRASS] = plant('Tall Grass', T.TALL_GRASS, { drop: null });
BLOCKS[B.FLOWER_RED] = plant('Emberbloom', T.FLOWER_RED);
BLOCKS[B.FLOWER_YELLOW] = plant('Sunpetal', T.FLOWER_YELLOW);
BLOCKS[B.DEAD_BUSH] = plant('Dry Shrub', T.DEAD_BUSH, { drop: 'deadbush' });
BLOCKS[B.TORCH] = def('Torch', T.TORCH, T.TORCH, T.TORCH, {
  shape: 'torch', opaque: false, solid: false, lightOp: 0, emit: 14, hardness: 0, support: true, sound: 'wood',
});
// Wall torches: `attach` points from the torch to the block holding it (+x east, +z south).
// They lean away from it, and drop as an ordinary torch.
for (const [id, attach] of [[B.WALL_TORCH_E, [1, 0]], [B.WALL_TORCH_W, [-1, 0]], [B.WALL_TORCH_S, [0, 1]], [B.WALL_TORCH_N, [0, -1]]]) {
  BLOCKS[id] = { ...BLOCKS[B.TORCH], shape: 'wallTorch', support: false, attach, drop: B.TORCH };
}
/** The wall torch held up by the block in direction [dx, dz] (one of the four sides). */
export const wallTorchFacing = (dx, dz) => (dx > 0 ? B.WALL_TORCH_E : dx < 0 ? B.WALL_TORCH_W : dz > 0 ? B.WALL_TORCH_S : B.WALL_TORCH_N);
// The box you aim at and see outlined, for blocks smaller than a full cube:
// [[minX, minY, minZ], [maxX, maxY, maxZ]] within the block, or null for the whole cube.
const px = (n) => n / 16;
const TORCH_BOX = [[px(6), 0, px(6)], [px(10), px(10.5), px(10)]];
const PLANT_BOX = [[0.15, 0, 0.15], [0.85, 0.85, 0.85]];
const wallTorchBox = ([dx, dz]) => {
  // Against the wall, 6 px deep, 5 px wide, from 3 to 13 px up (it leans out from the wall).
  const lo = 0, hi = px(6), a = px(5.5), b = px(10.5);
  const span = (d) => (d > 0 ? [1 - hi, 1 - lo] : d < 0 ? [lo, hi] : [a, b]);
  const [x0, x1] = span(dx), [z0, z1] = span(dz);
  return [[x0, px(3), z0], [x1, px(13), z1]];
};
export function blockBox(id) {
  const def = BLOCKS[id];
  if (def.shape === 'torch') return TORCH_BOX;
  if (def.shape === 'wallTorch') return (def.box ||= wallTorchBox(def.attach));
  if (def.shape === 'cross') return PLANT_BOX;
  return null;
}
export const isTorch = (id) => id === B.TORCH || BLOCKS[id].shape === 'wallTorch';
for (let l = 1; l <= 7; l++) BLOCKS[flowId(l)] = { ...BLOCKS[B.WATER] };

// Fast lookup tables.
export const OPAQUE = new Uint8Array(BLOCK_ID_LIMIT);      // hides neighbor faces
export const OCCLUDES = new Uint8Array(BLOCK_ID_LIMIT);    // casts ambient occlusion
export const LIGHT_OP = new Uint8Array(BLOCK_ID_LIMIT);    // light attenuation (15 = blocks light)
export const EMIT = new Uint8Array(BLOCK_ID_LIMIT);
export const SOLID = new Uint8Array(BLOCK_ID_LIMIT);
export const REPLACEABLE = new Uint8Array(BLOCK_ID_LIMIT);
// Rebuilt after mods register blocks (see modding.js).
export function refreshBlockTables() {
  for (let i = 0; i < BLOCK_ID_LIMIT; i++) {
    const b = BLOCKS[i];
    OPAQUE[i] = b.opaque && b.shape === 'cube' ? 1 : 0;
    OCCLUDES[i] = (b.opaque || b.cutout) && b.shape === 'cube' ? 1 : 0;
    LIGHT_OP[i] = b.lightOp;
    EMIT[i] = b.emit;
    SOLID[i] = b.solid ? 1 : 0;
    REPLACEABLE[i] = b.replaceable ? 1 : 0;
  }
}
refreshBlockTables();

// Template for new cube blocks (used by mods).
export const defineBlock = def;

// What a block drops when mined. Returns [[itemId, count], ...].
export function blockDrops(id, rnd = Math.random) {
  const d = BLOCKS[id].drop;
  if (d === null) return [];
  if (d === undefined) return [[id, 1]];
  if (d === 'leaves') return rnd() < 0.06 ? [[259, 1]] : rnd() < 0.08 ? [[256, 1]] : [];
  if (d === 'deadbush') return rnd() < 0.5 ? [[256, 1]] : [];
  if (Array.isArray(d)) return d; // [[itemId, count], ...] (mods)
  return [[d, 1]];
}

export const DEFAULT_HOTBAR = [B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.TORCH, B.LAMP];

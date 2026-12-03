// Block and texture-tile registry.

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7,
  PLANKS: 8, COBBLE: 9, GLASS: 10, SNOW: 11, BRICK: 12, ORE: 13, BEDROCK: 14,
  CACTUS: 15, LAMP: 16, GRAVEL: 17,
};

export const T = {
  GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG_SIDE: 6,
  LOG_TOP: 7, LEAVES: 8, PLANKS: 9, COBBLE: 10, GLASS: 11, SNOW: 12, SNOW_SIDE: 13,
  BRICK: 14, ORE: 15, BEDROCK: 16, CACTUS_SIDE: 17, CACTUS_TOP: 18, LAMP: 19, GRAVEL: 20,
};

function def(name, top, side = top, bottom = top, opts = {}) {
  return {
    name, top, side, bottom,
    opaque: true, solid: true, cutout: false, liquid: false, emissive: false, breakable: true,
    ...opts,
  };
}

const AIR_DEF = { name: 'Air', opaque: false, solid: false, cutout: false, liquid: false, emissive: false, breakable: false };

export const BLOCKS = new Array(256).fill(AIR_DEF);
BLOCKS[B.GRASS] = def('Grass', T.GRASS_TOP, T.GRASS_SIDE, T.DIRT);
BLOCKS[B.DIRT] = def('Dirt', T.DIRT);
BLOCKS[B.STONE] = def('Stone', T.STONE);
BLOCKS[B.SAND] = def('Sand', T.SAND);
BLOCKS[B.WATER] = def('Water', T.WATER, T.WATER, T.WATER, { opaque: false, solid: false, liquid: true, breakable: false });
BLOCKS[B.LOG] = def('Log', T.LOG_TOP, T.LOG_SIDE, T.LOG_TOP);
BLOCKS[B.LEAVES] = def('Leaves', T.LEAVES, T.LEAVES, T.LEAVES, { opaque: false, cutout: true });
BLOCKS[B.PLANKS] = def('Planks', T.PLANKS);
BLOCKS[B.COBBLE] = def('Cobblestone', T.COBBLE);
BLOCKS[B.GLASS] = def('Glass', T.GLASS, T.GLASS, T.GLASS, { opaque: false });
BLOCKS[B.SNOW] = def('Snowy Turf', T.SNOW, T.SNOW_SIDE, T.DIRT);
BLOCKS[B.BRICK] = def('Brick', T.BRICK);
BLOCKS[B.ORE] = def('Skyglass Ore', T.ORE);
BLOCKS[B.BEDROCK] = def('Bedrock', T.BEDROCK, T.BEDROCK, T.BEDROCK, { breakable: false });
BLOCKS[B.CACTUS] = def('Cactus', T.CACTUS_TOP, T.CACTUS_SIDE, T.CACTUS_TOP);
BLOCKS[B.LAMP] = def('Sun Lamp', T.LAMP, T.LAMP, T.LAMP, { emissive: true });
BLOCKS[B.GRAVEL] = def('Gravel', T.GRAVEL);

// Fast lookup tables used by the mesher.
export const OPAQUE = new Uint8Array(256);
export const OCCLUDES = new Uint8Array(256); // contributes to ambient occlusion
for (let i = 0; i < 256; i++) {
  OPAQUE[i] = BLOCKS[i].opaque ? 1 : 0;
  OCCLUDES[i] = BLOCKS[i].opaque || BLOCKS[i].cutout ? 1 : 0;
}

export const PLACEABLE = [
  B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.LEAVES, B.GLASS, B.BRICK,
  B.SAND, B.GRAVEL, B.SNOW, B.CACTUS, B.ORE, B.LAMP, B.WATER,
];

export const DEFAULT_HOTBAR = [B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.BRICK, B.LAMP];

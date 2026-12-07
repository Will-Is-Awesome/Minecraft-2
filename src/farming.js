// Farming: tilling soil into farmland, farmland that is wet near water, crops that grow on it in
// light, and farmland trampled back to dirt. Growth and wetness change only in random ticks
// (World.randomTicks): this module sets onRandomTick on the farmland and crop blocks when loaded.
// The crop blocks and their drops are registered in blocks.js and items.js from CROPS (content.js).
import { B, BLOCKS, REPLACEABLE, isWater, isFluid } from './blocks.js';
import { CROPS } from './content.js';

/** Water this far away (|dx|, |dz|), level with the farmland or one above, keeps it wet. */
export const WET_RANGE = 4;
/** Least light (sky or block) in a crop's own cell for it to grow. */
export const CROP_LIGHT = 9;
/** Chance that a random tick advances a crop on wet and on dry farmland. */
export const CROP_CHANCE_WET = 0.6, CROP_CHANCE_DRY = 0.2;
/** A landing from higher than this (in blocks) tramples farmland back to dirt. */
export const TRAMPLE_FALL = 1.1;

export const isFarmland = (id) => BLOCKS[id].farmland === true;

/** Is there water (source or flowing) within WET_RANGE of the farmland at x, y, z, at y or y + 1? */
export function isWet(world, x, y, z) {
  for (let dy = 0; dy <= 1; dy++) {
    for (let dz = -WET_RANGE; dz <= WET_RANGE; dz++) for (let dx = -WET_RANGE; dx <= WET_RANGE; dx++) {
      if (isWater(world.getBlock(x + dx, y + dy, z + dz))) return true;
    }
  }
  return false;
}

/**
 * Plants a hoe tills through (it clears them first): the grasses (Tall Grass, Fern, Tall Fern, Dry
 * Grass), the flowers (every FLOWER_ key and the Cactus Bloom) and the wild crops. Any other plant
 * on top (a sapling, a mushroom, a shrub, reeds, a crop) stops the hoe and stays.
 */
export const TILL_THROUGH = new Set([
  B.TALL_GRASS, B.FERN, B.TALL_FERN, B.DRY_GRASS, B.CACTUS_FLOWER,
  ...Object.keys(B).filter((k) => k.startsWith('FLOWER_')).map((k) => B[k]),
  ...CROPS.map((c) => B[c.wild]).filter((id) => REPLACEABLE[id]),
]);

/**
 * Does a hoe till through this block (clearing it first)? The game's own plants in TILL_THROUGH,
 * and a mod's plant: a mod block drawn as a cross that is replaceable and not a fluid.
 */
export function tillsThrough(id) {
  if (TILL_THROUGH.has(id)) return true;
  const def = BLOCKS[id];
  return !!def?.mod && def.shape === 'cross' && !!REPLACEABLE[id] && !isFluid(id);
}

const farmlandFor = (world, x, y, z) => (isWet(world, x, y, z) ? B.FARMLAND_WET : B.FARMLAND);

/**
 * Hoe the block at x, y, z: grass or dirt becomes farmland (wet near water). The cell above must
 * be air or a plant a hoe tills through (tillsThrough); that plant is removed first and reported through
 * world.onBlockBroken (for its drops). Returns whether it tilled.
 */
export function tillAt(world, x, y, z) {
  const id = world.getBlock(x, y, z);
  if (id !== B.GRASS && id !== B.DIRT) return false;
  const above = world.getBlock(x, y + 1, z);
  if (above !== B.AIR) {
    if (!tillsThrough(above)) return false;
    if (!world.setBlock(x, y + 1, z, B.AIR)) return false;
    if (world.onBlockBroken) world.onBlockBroken(x, y + 1, z, above);
  }
  return world.setBlock(x, y, z, farmlandFor(world, x, y, z));
}

/** A random tick on farmland: wet and dry swap to match the water around it. */
export function tickFarmland(world, x, y, z) {
  const want = farmlandFor(world, x, y, z);
  if (world.getBlock(x, y, z) !== want) world.setBlock(x, y, z, want);
}

/**
 * A random tick on a crop: with light of at least CROP_LIGHT in its cell and farmland below, it
 * grows into its next stage with chance CROP_CHANCE_WET (wet farmland) or CROP_CHANCE_DRY.
 */
export function tickCrop(world, x, y, z, rnd = Math.random) {
  const crop = BLOCKS[world.getBlock(x, y, z)].crop;
  if (!crop || crop.next === null) return;
  const below = world.getBlock(x, y - 1, z);
  if (!isFarmland(below)) return;
  const l = world.getLight(x, y, z);
  if (Math.max(l.sky, l.block) < CROP_LIGHT) return;
  if (rnd() < (BLOCKS[below].wet ? CROP_CHANCE_WET : CROP_CHANCE_DRY)) world.setBlock(x, y, z, crop.next);
}

/** A landing of `fall` blocks on x, y, z: farmland there becomes dirt when fall > TRAMPLE_FALL. */
export function trample(world, x, y, z, fall) {
  if (!(fall > TRAMPLE_FALL) || !isFarmland(world.getBlock(x, y, z))) return false;
  return world.setBlock(x, y, z, B.DIRT);
}

for (const id of new Set(Object.values(B))) {
  const b = BLOCKS[id];
  if (b.farmland) b.onRandomTick = (world, x, y, z) => tickFarmland(world, x, y, z);
  else if (b.crop) b.onRandomTick = (world, x, y, z, rnd) => tickCrop(world, x, y, z, rnd);
}

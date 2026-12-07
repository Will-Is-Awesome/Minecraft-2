// Buckets: an empty Iron Bucket scoops up a water or lava source; a full one pours a source back.
// Only sources are taken (flowing fluid is passed over), and a source taken is not made again:
// its flow drains by the world's ordinary rules. A bucket never empties into the other fluid;
// lava poured beside water hardens by the existing rule (World.hardenLava).
import { B, REPLACEABLE, isWater, isLava, isFluid } from './blocks.js';
import { I } from './items.js';
import { raycastSource } from './physics.js';

/**
 * Scoop the first source on the ray from `eye` along `dir` within `reach` (see raycastSource):
 * its cell becomes air. Returns { x, y, z, filled } (filled: I.WATER_BUCKET or I.LAVA_BUCKET), or
 * null when there is no source on the ray before a block, or the cell could not be changed.
 */
export function scoop(world, eye, dir, reach) {
  const s = raycastSource(world, eye, dir, reach);
  if (!s) return null;
  if (!world.setBlock(s.x, s.y, s.z, B.AIR)) return null;
  return { x: s.x, y: s.y, z: s.z, filled: s.id === B.WATER ? I.WATER_BUCKET : I.LAVA_BUCKET };
}

/** The cell a block placed against a ray cast hit would go in: the hit's own cell for a plant, else the cell beside the face hit. */
export function pourCell(world, hit) {
  const [x, y, z] = hit.hit;
  const id = world.getBlock(x, y, z);
  if (REPLACEABLE[id] && !isFluid(id) && id !== B.AIR) return [x, y, z];
  return [x + hit.normal[0], y + hit.normal[1], z + hit.normal[2]];
}

/**
 * Pour a source of `fluid` (B.WATER or B.LAVA) against a ray cast hit ({ hit, normal }). The cell
 * (pourCell) must be air, a plant or the same fluid flowing. A plant is removed: for water it is
 * reported through world.onBlockBroken (its drops); lava burns it with no drops. A source of the
 * same fluid, the other fluid, or any other block gives null and changes nothing. Returns the
 * cell as [x, y, z], or null.
 */
export function pour(world, hit, fluid) {
  if (!hit || !Array.isArray(hit.hit) || !Array.isArray(hit.normal)) return null;
  if (fluid !== B.WATER && fluid !== B.LAVA) return null;
  const p = pourCell(world, hit);
  const cur = world.getBlock(...p);
  const same = fluid === B.WATER ? isWater : isLava;
  let plant = false;
  if (cur === B.AIR) { /* empty */ } else if (isFluid(cur)) {
    if (!same(cur) || cur === fluid) return null;
  } else if (REPLACEABLE[cur]) plant = true;
  else return null;
  if (!world.setBlock(...p, fluid)) return null;
  if (plant && fluid === B.WATER && world.onBlockBroken) world.onBlockBroken(...p, cur);
  return p;
}

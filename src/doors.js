// Doors (and the toggle rule other thin panels share): where a door goes when placed, which side
// its hinge is on, opening and closing, and whether a half still stands. Also where trapdoors and
// ladders go when placed.
//
// A door is two blocks of one kind (blocks.js addDoor), a lower and an upper half with the same
// facing, hinge and open state. `facing` is the side of the cell the closed door lies on: the side
// it was placed from. Left and right (the hinge) are as seen from that side, looking at the door.
// Each half is one thin panel (shapes.js PANEL), so collision, aiming, the outline and the mesh
// all use the same axis-aligned box.
import { BLOCKS, BOXES, REPLACEABLE, solidFace, withState, isFluid, faceOf } from './blocks.js';
import { facingFromLook, LEFT_OF, RIGHT_OF } from './shapes.js';
import { WH } from './consts.js';

// [dx, dz] of each side of a cell.
const DIR = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
// The side of a cell that [dx, dz] (one of DIR's) points to.
const sideOf = (dx, dz) => (dx > 0 ? 'e' : dx < 0 ? 'w' : dz > 0 ? 's' : 'n');

/** Is `id` a door half of the same kind (same variants table) as `def`, in the half `half`? */
const sameDoor = (id, def, half) => {
  const b = BLOCKS[id];
  return b.door === true && b.variants === def.variants && b.state.half === half;
};

/**
 * Does the door half `id` at (x, y, z) stand? A lower half needs a whole top face below it and the
 * same kind's upper half above; an upper half needs the same kind's lower half below.
 */
export function doorStands(world, x, y, z, id = world.getBlock(x, y, z)) {
  const def = BLOCKS[id];
  if (!def.door) return true;
  if (def.state.half === 'upper') return sameDoor(world.getBlock(x, y - 1, z), def, 'lower');
  return solidFace(world.getBlock(x, y - 1, z), 2) && sameDoor(world.getBlock(x, y + 1, z), def, 'upper');
}

/** The cell of a door half's other half: [x, y, z]. */
export const otherHalf = (def, x, y, z) => [x, def.state.half === 'upper' ? y - 1 : y + 1, z];

/** Is `id` the other half of the door half `def`: the same kind of door, in the other half? */
export const isOtherHalf = (id, def) => sameDoor(id, def, def.state.half === 'upper' ? 'lower' : 'upper');

/**
 * Where door item `id` goes when placed against `hit` (a raycast result: { hit, normal, id, point })
 * by a player looking along `look` ([x, y, z] or { x, z }): { lower: { p, id }, upper: { p, id } },
 * or null when it cannot be whole. p is the placement cell as for any block (the cell beside the
 * face hit, or the hit cell itself when it is replaceable, as tall grass is); the door needs a
 * whole top face below p, p and the cell above it replaceable, and p[1] + 1 inside the world.
 * Facing: towards the player. Hinge: when a door with the same facing stands in the cell on exactly
 * one side (left or right), on the far side from it, so the two make a pair opening from the
 * middle; else on the half of the cell's width the aim point is in.
 */
export function doorPlacement(world, hit, id, look) {
  const def = BLOCKS[id];
  if (!def.door) return null;
  let p = hit.hit.map((v, i) => v + hit.normal[i]);
  if (REPLACEABLE[hit.id] && !isFluid(hit.id)) p = [...hit.hit];
  const [x, y, z] = p;
  if (y < 1 || y + 1 >= WH) return null;
  if (!REPLACEABLE[world.getBlock(x, y, z)] || !REPLACEABLE[world.getBlock(x, y + 1, z)]) return null;
  if (!solidFace(world.getBlock(x, y - 1, z), 2)) return null;
  const lx = look.x ?? look[0], lz = look.z ?? look[2];
  const facing = facingFromLook(-lx, -lz);
  const left = DIR[LEFT_OF[facing]], right = DIR[RIGHT_OF[facing]];
  const pairs = (d) => {
    const b = BLOCKS[world.getBlock(x + d[0], y, z + d[1])];
    return b.door === true && b.state.facing === facing;
  };
  const atLeft = pairs(left), atRight = pairs(right);
  let hinge;
  if (atLeft !== atRight) hinge = atLeft ? 'r' : 'l';
  else {
    // The aim point's offset from the cell's centre line, towards the left.
    const pt = hit.point || [x + 0.5, y, z + 0.5];
    hinge = (pt[0] - x - 0.5) * left[0] + (pt[2] - z - 0.5) * left[1] >= 0 ? 'l' : 'r';
  }
  const lower = withState(id, { half: 'lower', facing, hinge, open: false });
  return { lower: { p, id: lower }, upper: { p: [x, y + 1, z], id: withState(lower, { half: 'upper' }) } };
}

/**
 * Open or close the block at (x, y, z) if it has `toggle`: flips its `open` state, and a door's
 * other half with it (both end with the same state). `blocked(p, boxes)` says whether the player or
 * a mob overlaps those boxes at cell p; it is asked for each half's new panel first, and if any is
 * blocked nothing changes (a panel never closes, or opens, on a body). Returns { open } (the new
 * state) or null when nothing changed.
 */
export function toggleAt(world, x, y, z, blocked) {
  const id = world.getBlock(x, y, z), def = BLOCKS[id];
  if (!def.toggle || !def.state) return null;
  const open = !def.state.open;
  const cells = [[x, y, z, withState(id, { open })]];
  if (def.door) {
    const [ox, oy, oz] = otherHalf(def, x, y, z), oid = world.getBlock(ox, oy, oz);
    if (isOtherHalf(oid, def)) cells.push([ox, oy, oz, withState(oid, { open })]);
  }
  for (const [cx, cy, cz, nid] of cells) if (blocked && blocked([cx, cy, cz], BOXES[nid])) return null;
  for (const [cx, cy, cz, nid] of cells) world.setBlock(cx, cy, cz, nid);
  return { open };
}

/**
 * Where trapdoor `id` (any of its states) goes when placed against `hit` by a player looking along
 * `look`: { p, id } or null when the cell is taken. p as for any block. The top half when the click
 * is on an underside or the upper half of a side face (as slabs), else the bottom half. Facing (the
 * side it stands against when open): the clicked block's side for a side face, else away from the
 * player.
 */
export function trapdoorPlacement(world, hit, id, look) {
  const def = BLOCKS[id];
  if (def.shape !== 'trapdoor' || !def.variants) return null;
  let p = hit.hit.map((v, i) => v + hit.normal[i]);
  if (REPLACEABLE[hit.id] && !isFluid(hit.id)) p = [...hit.hit];
  if (p[1] < 0 || p[1] >= WH || !REPLACEABLE[world.getBlock(...p)]) return null;
  const [nx, ny, nz] = hit.normal;
  const up = ny < 0 || (ny === 0 && Boolean(hit.point) && hit.point[1] - hit.hit[1] > 0.5);
  const lx = look.x ?? look[0], lz = look.z ?? look[2];
  const facing = ny === 0 ? sideOf(-nx, -nz) : facingFromLook(lx, lz);
  return { p, id: withState(id, { half: up ? 'top' : 'bottom', facing, open: false }) };
}

/**
 * Where ladder `id` (any of its facings) goes when placed against `hit`: { p, id } or null. Only
 * against a side face that is whole (solidFace: not a door, trapdoor, ladder, plant, air or a slab's
 * open side), in the replaceable cell in front of it, hung on that face. Tops and undersides: null.
 */
export function ladderPlacement(world, hit, id) {
  const def = BLOCKS[id];
  if (def.shape !== 'ladder' || !def.facings) return null;
  const [nx, ny, nz] = hit.normal;
  if (ny !== 0 || (nx === 0 && nz === 0)) return null;
  if (!solidFace(world.getBlock(...hit.hit), faceOf(hit.normal))) return null;
  const p = [hit.hit[0] + nx, hit.hit[1], hit.hit[2] + nz];
  if (!REPLACEABLE[world.getBlock(...p)]) return null;
  return { p, id: def.facings[sideOf(-nx, -nz)] };
}

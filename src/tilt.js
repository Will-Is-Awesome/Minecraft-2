// Tilted boxes: the maths shared by the ray cast (physics.js), the outline (renderer.js), the crack
// overlay (main.js) and the wall torch's mesh (mesher.js). No imports, so any module and the
// workers can use it.
//
// A box is [[minX, minY, minZ], [maxX, maxY, maxZ]] in block-local 0..1 space. A box that leans
// carries a third element, a tilt: [[min], [max], { axis, angle, pivot, at }]. Its min and max are
// then in the box's own frame, where it is axis-aligned. To put it in the block, the frame point
// `pivot` is moved to `at` (`at` may be left out: the pivot stays put) and the box is turned by
// `angle` radians about the axis ('x' or 'z') through that point, right-handed: about 'z' a
// positive angle turns +x towards +y, about 'x' it turns +y towards +z.

function turn(axis, c, s, v) {
  return axis === 'z' ? [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]] : [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

/** A direction in the box's frame, in block space. */
export const dirFromFrame = (tilt, d) => turn(tilt.axis, Math.cos(tilt.angle), Math.sin(tilt.angle), d);
/** A direction in block space, in the box's frame. */
export const dirToFrame = (tilt, d) => turn(tilt.axis, Math.cos(tilt.angle), -Math.sin(tilt.angle), d);

/** A point in the box's frame, in block space. */
export function fromFrame(tilt, p) {
  const q = tilt.pivot, a = tilt.at || q;
  const r = dirFromFrame(tilt, [p[0] - q[0], p[1] - q[1], p[2] - q[2]]);
  return [r[0] + a[0], r[1] + a[1], r[2] + a[2]];
}
/** A point in block space, in the box's frame. */
export function toFrame(tilt, p) {
  const q = tilt.pivot, a = tilt.at || q;
  const r = dirToFrame(tilt, [p[0] - a[0], p[1] - a[1], p[2] - a[2]]);
  return [r[0] + q[0], r[1] + q[1], r[2] + q[2]];
}

/**
 * The 8 corners of a box (tilted or not) in block space, grown by `grow` on every side of its own
 * frame: the bottom four (y = min) then the top four, each going -x-z, +x-z, +x+z, -x+z.
 */
export function boxCorners(box, grow = 0) {
  const lo = box[0].map((v) => v - grow), hi = box[1].map((v) => v + grow);
  const C = [[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], lo[1], hi[2]], [lo[0], lo[1], hi[2]],
    [lo[0], hi[1], lo[2]], [hi[0], hi[1], lo[2]], [hi[0], hi[1], hi[2]], [lo[0], hi[1], hi[2]]];
  return box[2] ? C.map((p) => fromFrame(box[2], p)) : C;
}

/** The axis-aligned unit vector nearest a direction (its largest component, with its sign). */
export function axisNormal(n) {
  const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
  const out = [0, 0, 0];
  out[a] = n[a] < 0 ? -1 : 1;
  return out;
}

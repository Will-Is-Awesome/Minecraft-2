// Block shapes smaller than a full cube: slabs and stairs, as lists of boxes in block
// space ([[x0, y0, z0], [x1, y1, z1]], 0..1), and the faces the mesher draws for them.
// +x is east, +z south; a stair's `facing` is the side its high step is on.

const freeze = (boxes) => Object.freeze(boxes.map((b) => Object.freeze(b.map((c) => Object.freeze(c)))));
const BOTTOM = [[0, 0, 0], [1, 0.5, 1]];
const SLAB = {
  bottom: freeze([BOTTOM]),
  top: freeze([[[0, 0.5, 0], [1, 1, 1]]]),
};
const STAIRS = {
  n: freeze([BOTTOM, [[0, 0.5, 0], [1, 1, 0.5]]]),
  e: freeze([BOTTOM, [[0.5, 0.5, 0], [1, 1, 1]]]),
  s: freeze([BOTTOM, [[0, 0.5, 0.5], [1, 1, 1]]]),
  w: freeze([BOTTOM, [[0, 0.5, 0], [0.5, 1, 1]]]),
};
export const FACINGS = ['n', 'e', 's', 'w'];

/**
 * The boxes of a block def, or null for a full cube (and for shapes that are not boxes).
 * The lists are shared and frozen: the same def always gives the same array. A slab or stairs
 * def with an unknown half or facing throws (addBlock calls this, so it fails when defined).
 */
export function shapeBoxes(def) {
  if (def.shape === 'slab') {
    if (!Object.hasOwn(SLAB, def.half)) throw new Error(`${def.name}: a slab's half must be 'bottom' or 'top', not ${def.half}`);
    return SLAB[def.half];
  }
  if (def.shape === 'stairs') {
    if (!Object.hasOwn(STAIRS, def.facing)) throw new Error(`${def.name}: stairs' facing must be 'n', 'e', 's' or 'w', not ${def.facing}`);
    return STAIRS[def.facing];
  }
  return null;
}

/** The facing a player looking along (dx, dz) places stairs with: the high step away from them. */
export const facingFromLook = (dx, dz) => (Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'e' : 'w') : dz > 0 ? 's' : 'n');

// Faces in the mesher's order (mesher.js FACES): +x, -x, +y, -y, +z, -z.
const AXIS = [0, 0, 1, 1, 2, 2];
const SIGN = [1, -1, 1, -1, 1, -1];
export const OPPOSITE = [1, 0, 3, 2, 5, 4];
// The two axes a face's rectangle spans.
const TAN = AXIS.map((a) => [0, 1, 2].filter((k) => k !== a));

// r minus s, both [u0, w0, u1, w1]: up to four rectangles.
function subtract(r, s) {
  const [u0, w0, u1, w1] = r;
  const a0 = Math.max(u0, s[0]), b0 = Math.max(w0, s[1]), a1 = Math.min(u1, s[2]), b1 = Math.min(w1, s[3]);
  if (a0 >= a1 || b0 >= b1) return [r];
  const out = [];
  if (w0 < b0) out.push([u0, w0, u1, b0]);
  if (b1 < w1) out.push([u0, b1, u1, w1]);
  if (u0 < a0) out.push([u0, b0, a0, b1]);
  if (a1 < u1) out.push([a1, b0, u1, b1]);
  return out;
}

/**
 * The faces to draw for a list of boxes: each box's six faces, less the parts that touch
 * another of the boxes (a stair's top box sits on its bottom box). Each face is
 * [fi, x0, y0, z0, x1, y1, z1, boundary]: fi indexes the mesher's FACES, the box is flat
 * along the face's axis, and boundary is 1 when the face lies on the block's side.
 * The boxes must not overlap.
 */
export function shapeFaces(boxes) {
  const out = [];
  boxes.forEach((b, bi) => {
    for (let fi = 0; fi < 6; fi++) {
      const a = AXIS[fi], [ua, wa] = TAN[fi];
      const plane = SIGN[fi] > 0 ? b[1][a] : b[0][a];
      let rects = [[b[0][ua], b[0][wa], b[1][ua], b[1][wa]]];
      boxes.forEach((o, oi) => {
        if (oi === bi) return;
        // Another box touching this face from outside: its opposite face lies on the same plane.
        const oPlane = SIGN[fi] > 0 ? o[0][a] : o[1][a];
        if (oPlane !== plane) return;
        const s = [o[0][ua], o[0][wa], o[1][ua], o[1][wa]];
        rects = rects.flatMap((r) => subtract(r, s));
      });
      const boundary = plane === (SIGN[fi] > 0 ? 1 : 0) ? 1 : 0;
      for (const r of rects) {
        const lo = [0, 0, 0], hi = [0, 0, 0];
        lo[a] = hi[a] = plane;
        lo[ua] = r[0]; lo[wa] = r[1]; hi[ua] = r[2]; hi[wa] = r[3];
        out.push([fi, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], boundary]);
      }
    }
  });
  return out;
}

/**
 * Which sides of the block the boxes cover completely, as bits 1 << fi. A full cube next to
 * such a side hides its face.
 */
export function coverMask(boxes) {
  let mask = 0;
  const faces = shapeFaces(boxes);
  for (let fi = 0; fi < 6; fi++) {
    const [ua, wa] = TAN[fi];
    let area = 0;
    for (const f of faces) if (f[0] === fi && f[7]) area += (f[4 + ua] - f[1 + ua]) * (f[4 + wa] - f[1 + wa]);
    if (area >= 1 - 1e-9) mask |= 1 << fi;
  }
  return mask;
}

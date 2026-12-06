// Block shapes smaller than a full cube: slabs, stairs and thin panels (doors, trapdoors, ladders), as lists of
// boxes in block space ([[x0, y0, z0], [x1, y1, z1]], 0..1), and the faces the mesher draws for
// them. +x is east, +z south; a stair's `facing` is the side its high step is on.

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

// ---------- thin panels ----------
/**
 * Shapes that are thin panels: never opaque, solid (they stop bodies), let light through
 * (lightOp 0), cover no side (COVER 0: nothing attaches to them) and never hide a neighbour's
 * face (the mesher's hides 0). Their boxes are always axis-aligned, so collision, the ray cast,
 * the outline and the mesh agree.
 */
export const THIN = new Set(['door', 'trapdoor', 'ladder']);
const PX3 = 3 / 16, PX13 = 13 / 16;
/** A full-height panel 3 px thick against side n, e, s or w of the cell. Each is a frozen one-box list. */
export const PANEL = Object.freeze({
  n: freeze([[[0, 0, 0], [1, 1, PX3]]])[0],
  e: freeze([[[PX13, 0, 0], [1, 1, 1]]])[0],
  s: freeze([[[0, 0, PX13], [1, 1, 1]]])[0],
  w: freeze([[[0, 0, 0], [PX3, 1, 1]]])[0],
});
const PANEL_LIST = Object.fromEntries(FACINGS.map((f) => [f, Object.freeze([PANEL[f]])]));
// A trapdoor's closed hatch: 3 px thick on the floor or the ceiling of its cell.
const HATCH = {
  bottom: freeze([[[0, 0, 0], [1, PX3, 1]]]),
  top: freeze([[[0, PX13, 0], [1, 1, 1]]]),
};
// A ladder: a 2 px panel against the side its wall is on.
const PX2 = 2 / 16, PX14 = 14 / 16;
const LADDER = {
  n: freeze([[[0, 0, 0], [1, 1, PX2]]]),
  e: freeze([[[PX14, 0, 0], [1, 1, 1]]]),
  s: freeze([[[0, 0, PX14], [1, 1, 1]]]),
  w: freeze([[[0, 0, 0], [PX2, 1, 1]]]),
};
/** The side to the left of `facing`, as seen from that side looking at the cell (n -> e, e -> s, s -> w, w -> n). */
export const LEFT_OF = Object.freeze({ n: 'e', e: 's', s: 'w', w: 'n' });
/** The side to the right (n -> w, e -> n, s -> e, w -> s). */
export const RIGHT_OF = Object.freeze({ n: 'w', e: 'n', s: 'e', w: 's' });
/**
 * The side a door's panel lies on: `facing` when closed; when open, the side its hinge is on
 * (left of facing for hinge 'l', right for 'r'), as the panel swings round the hinge into the cell.
 */
export function doorSide({ facing, hinge, open }) {
  return open ? (hinge === 'r' ? RIGHT_OF : LEFT_OF)[facing] : facing;
}

/**
 * The boxes of a block def, or null for a full cube (and for shapes that are not boxes).
 * The lists are shared and frozen: the same def always gives the same array. A slab, stairs or
 * door def with an unknown half, facing or hinge throws (addBlock calls this, so it fails when
 * defined). A door (`state: { facing, hinge, open }`) is one PANEL: see doorSide. A trapdoor
 * (`state: { half, facing, open }`) is a 3 px hatch on its half, or PANEL[facing] when open; a
 * ladder (`facing`: its wall's side) a 2 px panel against that side.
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
  if (def.shape === 'door') {
    const st = def.state || {};
    if (!Object.hasOwn(PANEL_LIST, st.facing)) throw new Error(`${def.name}: a door's facing must be 'n', 'e', 's' or 'w', not ${st.facing}`);
    if (st.hinge !== 'l' && st.hinge !== 'r') throw new Error(`${def.name}: a door's hinge must be 'l' or 'r', not ${st.hinge}`);
    return PANEL_LIST[doorSide(st)];
  }
  if (def.shape === 'trapdoor') {
    // `state: { half, facing, open }`: the hatch on its half when closed; open, it stands against
    // its facing side as a door panel.
    const st = def.state || {};
    if (!Object.hasOwn(HATCH, st.half)) throw new Error(`${def.name}: a trapdoor's half must be 'bottom' or 'top', not ${st.half}`);
    if (!Object.hasOwn(PANEL_LIST, st.facing)) throw new Error(`${def.name}: a trapdoor's facing must be 'n', 'e', 's' or 'w', not ${st.facing}`);
    return st.open ? PANEL_LIST[st.facing] : HATCH[st.half];
  }
  if (def.shape === 'ladder') {
    // `facing`: the side its wall is on.
    if (!Object.hasOwn(LADDER, def.facing)) throw new Error(`${def.name}: a ladder's facing must be 'n', 'e', 's' or 'w', not ${def.facing}`);
    return LADDER[def.facing];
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

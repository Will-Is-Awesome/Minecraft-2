// Turns one 16-block section of a chunk into vertex arrays with smooth lighting,
// ambient occlusion, cross-shaped plants, torches and variable-height water.
// Vertex layout (12 floats): x y z  u v  shade  sky block  anim  r g b (biome tint, 1 = none)
//
// packSection copies a section and a one-block border into flat arrays (main
// thread, reads the World). buildSectionMesh is pure: it reads only its
// arguments, so a worker can run it with a structured clone of the block defs.
import { CS, SH, WH, idx } from './consts.js';
import { tileU, tileV } from './textures.js';
import { BLOCKS, B, OPAQUE, OCCLUDES, LIGHT_OP, EMIT, BLOCK_ID_LIMIT, waterLevel, lavaLevel, wallTorchTilt } from './blocks.js';
import { fromFrameInto } from './tilt.js';
import { shapeBoxes, shapeFaces, coverMask, OPPOSITE, THIN } from './shapes.js';

const ZERO_EMIT = new Uint8Array(BLOCK_ID_LIMIT);
const ZERO_SET = new Uint16Array(BLOCK_ID_LIMIT);

// Does one of a neighbour's boundary faces on its side `side` cover the face f (both
// [fi, x0, y0, z0, x1, y1, z1, boundary], see shapes.js) completely?
function coveredBy(f, faces, side) {
  const a = side >> 1; // the axis both faces are flat along
  for (const g of faces) {
    if (g[0] !== side || !g[7]) continue;
    let inside = true;
    for (let k = 0; k < 3 && inside; k++) if (k !== a && (g[1 + k] > f[1 + k] + 1e-9 || g[4 + k] < f[4 + k] - 1e-9)) inside = false;
    if (inside) return true;
  }
  return false;
}
const clampPx = (t) => (t * 16 < EPS ? EPS : t * 16 > 16 - EPS ? 16 - EPS : t * 16);

const PW = SH + 2; // 18: the section plus a border on each side
const P = new Uint16Array(PW * PW * PW); // block ids
const L = new Uint8Array(PW * PW * PW);  // sky << 4 | block light
const G = new Uint16Array(PW * PW);     // grass tint per column (RGB565), border included
const F = new Uint16Array(PW * PW);     // leaf tint per column
const pi = (x, y, z) => ((y + 1) * PW + (z + 1)) * PW + (x + 1);
const DY = PW * PW, DZ = PW;
export const STRIDE = 12;

// Each corner: [x, y, z, u, v]  (v = 0 is the top of the texture)
const FACES = [
  { n: [1, 0, 0], s: 0.8, c: [[1, 1, 1, 0, 0], [1, 1, 0, 1, 0], [1, 0, 0, 1, 1], [1, 0, 1, 0, 1]] },
  { n: [-1, 0, 0], s: 0.8, c: [[0, 1, 0, 0, 0], [0, 1, 1, 1, 0], [0, 0, 1, 1, 1], [0, 0, 0, 0, 1]] },
  { n: [0, 1, 0], s: 1.0, c: [[0, 1, 0, 0, 0], [1, 1, 0, 1, 0], [1, 1, 1, 1, 1], [0, 1, 1, 0, 1]] },
  { n: [0, -1, 0], s: 0.5, c: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { n: [0, 0, 1], s: 0.65, c: [[0, 1, 1, 0, 0], [1, 1, 1, 1, 0], [1, 0, 1, 1, 1], [0, 0, 1, 0, 1]] },
  { n: [0, 0, -1], s: 0.65, c: [[1, 1, 0, 0, 0], [0, 1, 0, 1, 0], [0, 0, 0, 1, 1], [1, 0, 0, 0, 1]] },
];
export { FACES };

const toD = (v) => v[0] + v[2] * DZ + v[1] * DY;
for (const f of FACES) {
  f.nd = toD(f.n);
  const a = f.n.findIndex((v) => v !== 0);
  const [u, w] = [0, 1, 2].filter((k) => k !== a);
  f.ao = f.c.map((c) => {
    const eu = [0, 0, 0], ew = [0, 0, 0];
    eu[u] = c[u] ? 1 : -1;
    ew[w] = c[w] ? 1 : -1;
    return [
      toD(f.n.map((v, k) => v + eu[k])),
      toD(f.n.map((v, k) => v + ew[k])),
      toD(f.n.map((v, k) => v + eu[k] + ew[k])),
    ];
  });
}
const AO_CURVE = [0.5, 0.68, 0.84, 1.0];
const EPS = 0.01;
const QUAD = [0, 1, 2, 0, 2, 3];
const QUAD_FLIP = [1, 2, 3, 1, 3, 0];

const uvx = tileU, uvy = tileV;

// A torch: a 2×10 pixel stick with the flame on top. A wall torch (attach = [dx, dz], towards
// the block holding it) leans away from that block, its foot in it: the standing torch moved by
// wallTorchTilt (blocks.js), the same tilt its aim box has.
const torchV = [0, 0, 0]; // scratch for a turned torch vertex
function torch(out, t, wx, y, wz, sk, attach) {
  const x0 = 7 / 16, x1 = 9 / 16, h = 10 / 16;
  const tilt = attach ? wallTorchTilt(attach) : null;
  for (let fi = 0; fi < 6; fi++) {
    if (fi === 3 && !attach) continue; // a standing torch's foot is on the ground
    const f = FACES[fi];
    for (const k of QUAD) {
      const c = f.c[k];
      const p = torchV;
      p[0] = c[0] ? x1 : x0; p[1] = c[1] ? h : 0; p[2] = c[2] ? x1 : x0;
      // Texture: the top shows the flame, the bottom the stick's end, the sides the whole torch.
      const u = uvx(t, c[3] ? 9 - EPS : 7 + EPS);
      const v = fi === 2 ? uvy(t, c[4] ? 8 - EPS : 6 + EPS)
        : fi === 3 ? uvy(t, c[4] ? 16 - EPS : 14 + EPS)
          : uvy(t, c[4] ? 16 - EPS : 6 + EPS);
      if (tilt) fromFrameInto(p, tilt, p[0], p[1], p[2]);
      vert(out, wx + p[0], y + p[1], wz + p[2], u, v, f.s, sk, 1, 0);
    }
  }
}
const vert = (out, x, y, z, u, v, s, sk, bl, an, r = 1, g = 1, b = 1) => out.push(x, y, z, u, v, s, sk, bl, an, r, g, b);

// Shapes, as numbers so the defs clone cheaply.
// Slabs, stairs and the thin panels (shapes.js THIN) all take the boxed path.
const SHAPE = { none: 0, cube: 1, cross: 2, torch: 3, wallTorch: 4, fluid: 5, slab: 6, stairs: 6, door: 6, trapdoor: 6, ladder: 6 };
// The face (FACES order: +x, -x, +y, -y, +z, -z) a block facing n, e, s or w has its front on.
const FRONT_FACE = { e: 0, w: 1, s: 4, n: 5 };
const NONE = 0, CROSS = 2, TORCH = 3, WALL_TORCH = 4, FLUID = 5, BOXED = 6;

// Each face's texture axes: u and v follow position along axis ua / va, rising (1) or falling (0)
// with it, as the cube corners in FACES do.
for (const f of FACES) {
  const [c0, c1, c2] = f.c;
  f.ua = [0, 1, 2].find((a) => c0[a] !== c1[a]);
  f.uRise = c1[f.ua] === 1;
  f.va = [0, 1, 2].find((a) => c1[a] !== c2[a]);
  f.vRise = c2[f.va] === 1;
}

/**
 * A structured-cloneable snapshot of what the mesher reads from BLOCKS, indexed
 * by block id. Call it after mods have registered their blocks.
 */
export function blockDefsForMesher() {
  const n = BLOCK_ID_LIMIT;
  const d = {
    shape: new Uint8Array(n), top: new Uint16Array(n), side: new Uint16Array(n), bottom: new Uint16Array(n),
    opaque: new Uint8Array(n), occludes: new Uint8Array(n), lightOp: new Uint8Array(n), cutout: new Uint8Array(n),
    attachX: new Int8Array(n), attachZ: new Int8Array(n), level: new Uint8Array(n), tint: new Uint8Array(n),
    emit: new Uint8Array(n), lava: new Uint8Array(n), // lava level (4 source, 3..1 flowing), else 0
    // Slabs, stairs and thin panels: shapeSet[id] - 1 indexes shapes, a face list from shapeFaces();
    // cover[id] has bit fi when the block covers its side fi completely; hides[id] when that
    // side hides a neighbour's face (the shape's material is opaque). Thin panels have neither.
    shapeSet: new Uint16Array(n), shapes: [], cover: new Uint8Array(n), hides: new Uint8Array(n),
    // Thin panels (doors, trapdoors, ladders): 1.
    thin: new Uint8Array(n),
    // Cubes with a front (furnace, chest): its tile, drawn on face frontFace[id] - 1 (0: none).
    front: new Uint16Array(n), frontFace: new Uint8Array(n),
    // Pillars lying down (mod API 1.4): 1 along x, 2 along z (0: upright, or not a pillar).
    axis: new Uint8Array(n),
  };
  const sets = new Map();
  for (let id = 0; id < n; id++) {
    const b = BLOCKS[id];
    d.shape[id] = id === B.AIR ? NONE : SHAPE[b.shape] ?? SHAPE.cube;
    d.top[id] = b.top || 0;
    d.side[id] = b.side || 0;
    d.bottom[id] = b.bottom || 0;
    d.axis[id] = b.axis === 'x' ? 1 : b.axis === 'z' ? 2 : 0;
    if (b.front !== undefined && FRONT_FACE[b.facing] !== undefined) { d.front[id] = b.front; d.frontFace[id] = FRONT_FACE[b.facing] + 1; }
    d.opaque[id] = OPAQUE[id];
    d.occludes[id] = OCCLUDES[id];
    d.lightOp[id] = LIGHT_OP[id];
    d.cutout[id] = b.cutout ? 1 : 0;
    if (b.attach) { d.attachX[id] = b.attach[0]; d.attachZ[id] = b.attach[1]; }
    d.level[id] = waterLevel(id);
    d.lava[id] = lavaLevel(id);
    d.tint[id] = b.tint === 'grass' ? 1 : b.tint === 'leaf' ? 2 : 0;
    d.emit[id] = EMIT[id];
    const boxes = shapeBoxes(b);
    if (boxes) {
      if (!sets.has(boxes)) { d.shapes.push(shapeFaces(boxes)); sets.set(boxes, d.shapes.length); }
      d.shapeSet[id] = sets.get(boxes);
      if (THIN.has(b.shape)) { d.thin[id] = 1; continue; } // cover and hides stay 0
      d.cover[id] = coverMask(boxes);
      const base = BLOCKS[b.base];
      d.hides[id] = !base || (base.opaque && !base.cutout) ? 1 : 0;
    }
  }
  return d;
}

/**
 * Copies section `sy` of chunk (cx, cz) and a one-block border from its 26
 * neighbours into 18³ arrays (reused between calls). Missing chunks read as
 * stone in the dark, below the world is bedrock, above it is sky-lit air.
 * Also copies the grass and leaf tints of the 18 x 18 columns (G, F; a missing
 * neighbour reads as the centre chunk's nearest edge column).
 * Returns null when the section is all air: it has nothing to draw.
 */
export function packSection(world, cx, sy, cz) {
  const self = world.getChunk(cx, cz);
  if (!self || self.blocks.uniform(sy) === B.AIR) return null;
  const oy = sy * SH;
  for (let z = -1; z <= CS; z++) for (let x = -1; x <= CS; x++) {
    const ch = world.getChunk(cx + (x < 0 ? -1 : x >= CS ? 1 : 0), cz + (z < 0 ? -1 : z >= CS ? 1 : 0)) || self;
    const lx = ch === self ? Math.min(CS - 1, Math.max(0, x)) : (x + CS) % CS, lz = ch === self ? Math.min(CS - 1, Math.max(0, z)) : (z + CS) % CS;
    const q = (z + 1) * PW + (x + 1);
    G[q] = ch.grassTint[lz * CS + lx];
    F[q] = ch.leafTint[lz * CS + lx];
  }
  for (let ncz = 0; ncz < 3; ncz++) for (let ncx = 0; ncx < 3; ncx++) {
    const ch = world.getChunk(cx + ncx - 1, cz + ncz - 1);
    // The part of this neighbour inside the padded box, in section-local coordinates.
    const x0 = ncx === 0 ? -1 : ncx === 1 ? 0 : CS, x1 = ncx === 0 ? -1 : ncx === 1 ? CS - 1 : CS;
    const z0 = ncz === 0 ? -1 : ncz === 1 ? 0 : CS, z1 = ncz === 0 ? -1 : ncz === 1 ? CS - 1 : CS;
    const sx = (ncx - 1) * CS, sz = (ncz - 1) * CS;
    for (let y = -1; y <= SH; y++) {
      const wy = oy + y;
      let ub, ul; // a uniform value for this whole row of cells, or undefined
      if (wy < 0) { ub = B.BEDROCK; ul = 0; } else if (wy >= WH) { ub = B.AIR; ul = 0xf0; } else if (!ch) { ub = B.STONE; ul = 0; } else {
        const s = wy >> 4;
        const b = ch.blocks.uniform(s), l = ch.lights.uniform(s);
        if (b !== null && l !== null) { ub = b; ul = l; }
      }
      for (let z = z0; z <= z1; z++) {
        let p = pi(x0, y, z);
        if (ub !== undefined) {
          for (let x = x0; x <= x1; x++, p++) { P[p] = ub; L[p] = ul; }
          continue;
        }
        for (let x = x0; x <= x1; x++, p++) {
          const i = idx(x - sx, wy, z - sz);
          P[p] = ch.blocks.get(i);
          L[p] = ch.lights.get(i);
        }
      }
    }
  }
  return { P, L, G, F };
}

/**
 * Builds the vertex arrays for one packed section. Pure: reads only its
 * arguments. (ox, oy, oz) is the section's world origin; defs comes from
 * blockDefsForMesher().
 */
export function buildSectionMesh(P, L, ox, oy, oz, defs, G, F) {
  const { tint: TNT } = defs;
  const tc = [1, 1, 1];
  // The tint at a column corner: the average of the four columns touching it. cx, cz are 0/1
  // (the corner's side of the block); with no tint arrays the result is white.
  const cornerTint = (T, x, z, cx, cz) => {
    if (!T) { tc[0] = tc[1] = tc[2] = 1; return; }
    const q = (z + cz) * PW + (x + cx); // column (x + cx - 1, z + cz - 1) in the padded grid
    let r = 0, g = 0, b = 0;
    for (const t of [T[q], T[q + 1], T[q + PW], T[q + PW + 1]]) { r += (t >> 11) & 31; g += (t >> 5) & 63; b += t & 31; }
    tc[0] = r / 124; tc[1] = g / 252; tc[2] = b / 124;
  };
  const { shape: SHP, opaque: OPQ, occludes: OCC, lightOp: LOP, cutout: CUT, level: LVL } = defs;
  // A glowing block's own faces are lit at least by its own light, whatever lies beside them.
  const EMT = defs.emit || ZERO_EMIT;
  const LAV = defs.lava || ZERO_EMIT;
  const FF = defs.frontFace || ZERO_EMIT, FRN = defs.front || ZERO_SET;
  const AXS = defs.axis || ZERO_EMIT;
  const SET = defs.shapeSet || ZERO_SET, SHAPES = defs.shapes || [], COV = defs.cover || ZERO_EMIT, HID = defs.hides || ZERO_EMIT;
  const THN = defs.thin || ZERO_EMIT;
  // The light a slab or stair cell's faces get: the brightest of its neighbours in the padded grid.
  const partLight = (q) => {
    const qx = q % PW, qz = ((q / PW) | 0) % PW, qy = (q / DY) | 0;
    let ls = 0, lb = 0;
    for (const f of FACES) {
      const nx = qx + f.n[0], ny = qy + f.n[1], nz = qz + f.n[2];
      if (nx < 0 || ny < 0 || nz < 0 || nx >= PW || ny >= PW || nz >= PW) continue;
      const l = L[q + f.nd];
      if ((l >> 4) > ls) ls = l >> 4;
      if ((l & 15) > lb) lb = l & 15;
    }
    return (ls << 4) | lb;
  };
  const solid = [];
  const water = [];
  const sky = [0, 0, 0, 0], blk = [0, 0, 0, 0], shade = [0, 0, 0, 0], aos = [0, 0, 0, 0];
  const tr = [1, 1, 1, 1], tg = [1, 1, 1, 1], tb = [1, 1, 1, 1];

  for (let y = 0; y < SH; y++) for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
    const p = pi(x, y, z);
    const id = P[p];
    const shape = SHP[id];
    if (shape === NONE) continue;
    const wx = ox + x, wy = oy + y, wz = oz + z;

    if (shape === CROSS) {
      const l = L[p];
      const sk = (l >> 4) / 15, bl = Math.max(l & 15, EMT[id]) / 15;
      const t = defs.side[id];
      // Plants take their own column's tint on every quad.
      const tk = TNT[id], T = tk === 1 ? G : tk === 2 ? F : null, tv = T ? T[(z + 1) * PW + (x + 1)] : 0xffff;
      const cr = T ? ((tv >> 11) & 31) / 31 : 1, cg = T ? ((tv >> 5) & 63) / 63 : 1, cb = T ? (tv & 31) / 31 : 1;
      const quads = [[0.15, 0.15, 0.85, 0.85], [0.15, 0.85, 0.85, 0.15]];
      for (const [ax, az, bx, bz] of quads) {
        const c = [[ax, 1, az, 0, 0], [bx, 1, bz, 16, 0], [bx, 0, bz, 16, 16], [ax, 0, az, 0, 16]];
        for (const k of QUAD) {
          const q = c[k];
          vert(solid, wx + q[0], wy + q[1], wz + q[2], uvx(t, q[3] ? 16 - EPS : EPS), uvy(t, q[4] ? 16 - EPS : EPS), 0.95, sk, bl, q[1] ? 3 : 0, cr, cg, cb);
        }
      }
      continue;
    }

    if (shape === TORCH || shape === WALL_TORCH) {
      const l = L[p];
      const sk = (l >> 4) / 15;
      const attach = shape === WALL_TORCH ? [defs.attachX[id], defs.attachZ[id]] : null;
      torch(solid, defs.side[id], wx, wy, wz, sk, attach);
      continue;
    }

    if (shape === FLUID && LAV[id]) {
      // Lava: opaque and glowing, in the solid pass at full brightness (anim 5). A source's surface
      // is 2/16 below the top, flowing levels lower, and lava under lava fills its cell.
      const lavaTop = (q) => (LAV[P[q + DY]] ? 1 : (LAV[P[q]] / 4) * 0.875);
      const hTop = lavaTop(p);
      const t = defs.top[id];
      for (let fi = 0; fi < 6; fi++) {
        const f = FACES[fi];
        const nb = P[p + f.nd];
        // Beside lower lava, a side shows from the neighbour's surface up to this one's.
        let y0 = 0;
        if (LAV[nb]) {
          if (fi === 2 || fi === 3) continue;
          y0 = lavaTop(p + f.nd);
          if (y0 >= hTop) continue;
        } else if (OPQ[nb] && !(fi === 2 && hTop < 1)) continue;
        const nl = L[p + f.nd];
        const sk = (nl >> 4) / 15;
        for (const k of QUAD) {
          const c = f.c[k];
          const vy = c[1] ? hTop : y0;
          // Side faces show the part of the tile their height covers.
          const v = fi === 2 || fi === 3 ? (c[4] ? 16 - EPS : EPS) : Math.min(16 - EPS, Math.max(EPS, 16 - vy * 16));
          vert(solid, wx + c[0], wy + vy, wz + c[2], uvx(t, c[3] ? 16 - EPS : EPS), uvy(t, v), f.s, sk, 1, 5);
        }
      }
      continue;
    }

    if (shape === FLUID) {
      const above = P[p + DY];
      const lvl = LVL[id];
      const hTop = LVL[above] ? 1 : lvl === 8 ? 0.875 : Math.max(0.12, (lvl / 8) * 0.875);
      for (let fi = 0; fi < 6; fi++) {
        const f = FACES[fi];
        const nb = P[p + f.nd];
        let vis = !LVL[nb] && !OPQ[nb];
        if (fi === 2 && hTop < 1 && !LVL[nb]) vis = true;
        if (!vis) continue;
        const nl = L[p + f.nd] || L[p];
        const sk = (nl >> 4) / 15, bl = (nl & 15) / 15;
        const t = defs.top[id];
        for (const k of QUAD) {
          const c = f.c[k];
          const vy = c[1] ? hTop : 0;
          vert(water, wx + c[0], wy + vy, wz + c[2],
            uvx(t, c[3] ? 16 - EPS : EPS), uvy(t, c[4] ? 16 - EPS : EPS), f.s, sk, bl, fi === 2 && c[1] && hTop < 1 ? 1 : 0);
        }
      }
      continue;
    }

    if (shape === BOXED) {
      // Slabs, stairs and thin panels: each face of the shape (shapes.js), lit flat. A face on the block's side
      // is hidden by an opaque cube or a partial block covering it, and takes that neighbour's
      // light; faces inside the cell take the brightest of the six neighbours (the cell itself is dark).
      // A thin panel's faces inside the cell take the light of the cell they look towards when it
      // lets light through, so a closed door is lit from its own side, not from the other.
      let bs = 0, bb = 0;
      for (let fi = 0; fi < 6; fi++) { const l = L[p + FACES[fi].nd]; if ((l >> 4) > bs) bs = l >> 4; if ((l & 15) > bb) bb = l & 15; }
      const tk = TNT[id], T = tk === 1 ? G : tk === 2 ? F : null, tv = T ? T[(z + 1) * PW + (x + 1)] : 0xffff;
      const cr = T ? ((tv >> 11) & 31) / 31 : 1, cg = T ? ((tv >> 5) & 63) / 63 : 1, cb = T ? (tv & 31) / 31 : 1;
      const glow = EMT[id];
      for (const face of SHAPES[SET[id] - 1]) {
        const fi = face[0], f = FACES[fi];
        let ls = bs, lb = bb;
        if (face[7]) {
          const pn = p + f.nd, nb = P[pn];
          if (OPQ[nb]) continue;
          if (HID[nb] && (((COV[nb] >> OPPOSITE[fi]) & 1) || coveredBy(face, SHAPES[SET[nb] - 1], OPPOSITE[fi]))) continue;
          if (LOP[nb] < 15) { const l = L[pn]; ls = l >> 4; lb = l & 15; }
        } else if (THN[id]) {
          const pn = p + f.nd;
          if (LOP[P[pn]] < 15) { const l = L[pn]; ls = l >> 4; lb = l & 15; }
        }
        const sk = ls / 15, bl = Math.max(lb, glow) / 15;
        const tile = fi === 2 ? defs.top[id] : fi === 3 ? defs.bottom[id] : defs.side[id];
        const tinted = T && (tk === 2 || fi === 2);
        for (const k of QUAD) {
          const c = f.c[k];
          const vx = c[0] ? face[4] : face[1], vy = c[1] ? face[5] : face[2], vz = c[2] ? face[6] : face[3];
          const pu = f.ua === 0 ? vx : f.ua === 1 ? vy : vz, pv = f.va === 0 ? vx : f.va === 1 ? vy : vz;
          vert(solid, wx + vx, wy + vy, wz + vz, uvx(tile, clampPx(f.uRise ? pu : 1 - pu)), uvy(tile, clampPx(f.vRise ? pv : 1 - pv)),
            f.s, sk, bl, 0, tinted ? cr : 1, tinted ? cg : 1, tinted ? cb : 1);
        }
      }
      continue;
    }

    // Cubes
    const cutout = CUT[id];
    const anim = cutout ? 2 : 0;
    const tk = TNT[id];
    const TA = tk === 1 ? G : tk === 2 ? F : null;
    const glow = EMT[id];
    for (let fi = 0; fi < 6; fi++) {
      const f = FACES[fi];
      const nb = P[p + f.nd];
      if (OPQ[nb] || (nb === id && !cutout) || (HID[nb] && (COV[nb] >> OPPOSITE[fi]) & 1)) continue;
      if (fi === 2 && LAV[nb] && OPQ[id]) continue; // under lava, which hides it completely
      // A pillar lying along x or z has its ends (top, bottom textures) on the faces across that
      // axis; on its four other faces the side texture is turned so its grain (v) runs along it.
      const ax = AXS[id];
      let tile, turn = false;
      if (ax) {
        const end = ax === 1 ? fi < 2 : fi > 3;
        tile = end ? (fi === 0 || fi === 4 ? defs.top[id] : defs.bottom[id]) : defs.side[id];
        turn = !end && f.va !== (ax === 1 ? 0 : 2);
      } else tile = fi === FF[id] - 1 ? FRN[id] : fi === 2 ? defs.top[id] : fi === 3 ? defs.bottom[id] : defs.side[id];
      const pn = p + f.nd;
      const tinted = TA && (tk === 2 || fi === 2); // grass: the top face only
      for (let k = 0; k < 4; k++) {
        const o = f.ao[k];
        const a1 = p + o[0], a2 = p + o[1], a3 = p + o[2];
        const s1 = OCC[P[a1]], s2 = OCC[P[a2]], cc = OCC[P[a3]];
        const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + cc);
        aos[k] = ao;
        // Smooth light: average the transparent cells touching this corner.
        let ss = 0, sb = 0, n = 0;
        // A slab or stair cell is dark itself: it counts with the light its own faces get.
        const add = (q) => {
          const b = P[q];
          if (LOP[b] < 15) { const l = L[q]; ss += l >> 4; sb += l & 15; n++; } else if (SET[b]) { const l = partLight(q); ss += l >> 4; sb += l & 15; n++; }
        };
        add(pn); add(a1); add(a2);
        if (!(s1 && s2)) add(a3);
        if (!n) { const l = L[pn]; ss = l >> 4; sb = l & 15; n = 1; }
        sky[k] = ss / n / 15;
        blk[k] = Math.max(sb / n, glow) / 15;
        shade[k] = f.s * AO_CURVE[ao];
        if (tinted) { cornerTint(TA, x, z, f.c[k][0], f.c[k][2]); tr[k] = tc[0]; tg[k] = tc[1]; tb[k] = tc[2]; } else { tr[k] = tg[k] = tb[k] = 1; }
      }
      const order = aos[0] + aos[2] < aos[1] + aos[3] ? QUAD_FLIP : QUAD;
      for (let q = 0; q < 6; q++) {
        const k = order[q];
        const c = f.c[k];
        const cu = turn ? c[4] : c[3], cv = turn ? c[3] : c[4];
        vert(solid, wx + c[0], wy + c[1], wz + c[2],
          uvx(tile, cu ? 16 - EPS : EPS), uvy(tile, cv ? 16 - EPS : EPS), shade[k], sky[k], blk[k], anim, tr[k], tg[k], tb[k]);
      }
    }
  }

  return { solid: new Float32Array(solid), water: new Float32Array(water) };
}

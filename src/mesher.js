// Turns chunk voxel data into vertex arrays with smooth lighting, ambient
// occlusion, cross-shaped plants, torches and variable-height water.
// Vertex layout (9 floats): x y z  u v  shade  sky block  anim
import { CS, WH, idx } from './consts.js';
import { BLOCKS, B, OPAQUE, OCCLUDES, LIGHT_OP, isWater, waterLevel } from './blocks.js';

const PW = CS + 2;
const PH = WH + 2;
const P = new Uint8Array(PW * PW * PH);
const L = new Uint8Array(PW * PW * PH);
const pi = (x, y, z) => ((y + 1) * PW + (z + 1)) * PW + (x + 1);
const DY = PW * PW, DZ = PW;
export const STRIDE = 9;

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

const uvx = (tile, px) => ((tile % 16) * 16 + px) / 256;
const uvy = (tile, px) => (Math.floor(tile / 16) * 16 + px) / 256;

// A torch: a 2×10 pixel stick with the flame on top. A wall torch (attach = [dx, dz], towards
// the block holding it) leans away from that block, its foot against it.
const TORCH_LEAN = 0.4; // radians
function torch(out, t, wx, y, wz, sk, attach) {
  const x0 = 7 / 16, x1 = 9 / 16, h = 10 / 16;
  const cos = Math.cos(TORCH_LEAN), sin = Math.sin(TORCH_LEAN);
  for (let fi = 0; fi < 6; fi++) {
    if (fi === 3 && !attach) continue; // a standing torch's foot is on the ground
    const f = FACES[fi];
    for (const k of QUAD) {
      const c = f.c[k];
      let vx = c[0] ? x1 : x0, vz = c[2] ? x1 : x0, vy = c[1] ? h : 0;
      // Texture: the top shows the flame, the bottom the stick's end, the sides the whole torch.
      const u = uvx(t, c[3] ? 9 - EPS : 7 + EPS);
      const v = fi === 2 ? uvy(t, c[4] ? 8 - EPS : 6 + EPS)
        : fi === 3 ? uvy(t, c[4] ? 16 - EPS : 14 + EPS)
          : uvy(t, c[4] ? 16 - EPS : 6 + EPS);
      if (attach) {
        // Rotate in the upright plane facing away from the wall, then move the foot to the wall.
        const ox = -attach[0], oz = -attach[1];
        const dx = vx - 0.5, dz = vz - 0.5;
        const sOut = dx * ox + dz * oz;          // away from the wall
        const side = dx * -oz + dz * ox;         // along the wall
        const s2 = sOut * cos + vy * sin;
        const y2 = -sOut * sin + vy * cos;
        const s3 = s2 - 0.5 + 1.5 / 16;
        vx = 0.5 + ox * s3 - oz * side;
        vz = 0.5 + oz * s3 + ox * side;
        vy = y2 + 3.5 / 16;
      }
      vert(out, wx + vx, y + vy, wz + vz, u, v, f.s, sk, 1, 0);
    }
  }
}
const vert = (out, x, y, z, u, v, s, sk, bl, an) => out.push(x, y, z, u, v, s, sk, bl, an);

export function buildMesh(world, cx, cz) {
  const near = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) near.push(world.getChunk(cx + dx, cz + dz));

  let maxY = 0;
  for (let pz = -1; pz <= CS; pz++) for (let px = -1; px <= CS; px++) {
    const ncx = px < 0 ? 0 : px >= CS ? 2 : 1;
    const ncz = pz < 0 ? 0 : pz >= CS ? 2 : 1;
    const ch = near[ncz * 3 + ncx];
    const lx = px - (ncx - 1) * CS, lz = pz - (ncz - 1) * CS;
    P[pi(px, -1, pz)] = B.BEDROCK; L[pi(px, -1, pz)] = 0;
    P[pi(px, WH, pz)] = B.AIR; L[pi(px, WH, pz)] = 0xf0;
    for (let y = 0; y < WH; y++) {
      const p = pi(px, y, pz);
      if (ch) {
        const i = idx(lx, y, lz);
        const b = ch.data[i];
        P[p] = b;
        L[p] = ch.light[i];
        if (b && y > maxY && px >= 0 && px < CS && pz >= 0 && pz < CS) maxY = y;
      } else { P[p] = B.STONE; L[p] = 0; }
    }
  }

  const solid = [];
  const water = [];
  const ox = cx * CS, oz = cz * CS;
  const sky = [0, 0, 0, 0], blk = [0, 0, 0, 0], shade = [0, 0, 0, 0], aos = [0, 0, 0, 0];

  for (let y = 0; y <= Math.min(maxY, WH - 1); y++) for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
    const p = pi(x, y, z);
    const id = P[p];
    if (id === B.AIR) continue;
    const def = BLOCKS[id];
    const wx = ox + x, wz = oz + z;

    if (def.shape === 'cross') {
      const l = L[p];
      const sk = (l >> 4) / 15, bl = (l & 15) / 15;
      const t = def.side;
      const quads = [[0.15, 0.15, 0.85, 0.85], [0.15, 0.85, 0.85, 0.15]];
      for (const [ax, az, bx, bz] of quads) {
        const c = [[ax, 1, az, 0, 0], [bx, 1, bz, 16, 0], [bx, 0, bz, 16, 16], [ax, 0, az, 0, 16]];
        for (const k of QUAD) {
          const q = c[k];
          vert(solid, wx + q[0], y + q[1], wz + q[2], uvx(t, q[3] ? 16 - EPS : EPS), uvy(t, q[4] ? 16 - EPS : EPS), 0.95, sk, bl, q[1] ? 3 : 0);
        }
      }
      continue;
    }

    if (def.shape === 'torch' || def.shape === 'wallTorch') {
      const l = L[p];
      const sk = (l >> 4) / 15;
      torch(solid, def.side, wx, y, wz, sk, def.attach);
      continue;
    }

    if (def.shape === 'fluid') {
      const above = P[p + DY];
      const lvl = waterLevel(id);
      const hTop = isWater(above) ? 1 : lvl === 8 ? 0.875 : Math.max(0.12, (lvl / 8) * 0.875);
      for (let fi = 0; fi < 6; fi++) {
        const f = FACES[fi];
        const nb = P[p + f.nd];
        let vis = !isWater(nb) && !OPAQUE[nb];
        if (fi === 2 && hTop < 1 && !isWater(nb)) vis = true;
        if (!vis) continue;
        const nl = L[p + f.nd] || L[p];
        const sk = (nl >> 4) / 15, bl = (nl & 15) / 15;
        const t = def.top;
        for (const k of QUAD) {
          const c = f.c[k];
          const vy = c[1] ? hTop : 0;
          vert(water, wx + c[0], y + vy, wz + c[2],
            uvx(t, c[3] ? 16 - EPS : EPS), uvy(t, c[4] ? 16 - EPS : EPS), f.s, sk, bl, fi === 2 && c[1] && hTop < 1 ? 1 : 0);
        }
      }
      continue;
    }

    // Cubes
    const anim = def.cutout ? 2 : 0;
    for (let fi = 0; fi < 6; fi++) {
      const f = FACES[fi];
      const nb = P[p + f.nd];
      if (OPAQUE[nb] || (nb === id && !def.cutout)) continue;
      const tile = fi === 2 ? def.top : fi === 3 ? def.bottom : def.side;
      const pn = p + f.nd;
      for (let k = 0; k < 4; k++) {
        const o = f.ao[k];
        const a1 = p + o[0], a2 = p + o[1], a3 = p + o[2];
        const s1 = OCCLUDES[P[a1]], s2 = OCCLUDES[P[a2]], cc = OCCLUDES[P[a3]];
        const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + cc);
        aos[k] = ao;
        // Smooth light: average the transparent cells touching this corner.
        let ss = 0, sb = 0, n = 0;
        const add = (q) => { if (LIGHT_OP[P[q]] < 15) { const l = L[q]; ss += l >> 4; sb += l & 15; n++; } };
        add(pn); add(a1); add(a2);
        if (!(s1 && s2)) add(a3);
        if (!n) { const l = L[pn]; ss = l >> 4; sb = l & 15; n = 1; }
        sky[k] = ss / n / 15;
        blk[k] = sb / n / 15;
        shade[k] = f.s * AO_CURVE[ao];
      }
      const order = aos[0] + aos[2] < aos[1] + aos[3] ? QUAD_FLIP : QUAD;
      for (let q = 0; q < 6; q++) {
        const k = order[q];
        const c = f.c[k];
        vert(solid, wx + c[0], y + c[1], wz + c[2],
          uvx(tile, c[3] ? 16 - EPS : EPS), uvy(tile, c[4] ? 16 - EPS : EPS), shade[k], sky[k], blk[k], anim);
      }
    }
  }

  return { solid: new Float32Array(solid), water: new Float32Array(water) };
}

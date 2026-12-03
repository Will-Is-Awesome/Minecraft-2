// Turns chunk voxel data into vertex arrays with per-vertex ambient occlusion
// and a cheap "sky exposure" shadow term.
import { CS, WH, idx } from './world.js';
import { BLOCKS, B, OPAQUE, OCCLUDES } from './blocks.js';

const PW = CS + 2;          // padded width
const PH = WH + 2;          // padded height
const P = new Uint8Array(PW * PW * PH);
const topOpaque = new Int16Array(PW * PW);
const topAny = new Int16Array(PW * PW);
const pi = (x, y, z) => ((y + 1) * PW + (z + 1)) * PW + (x + 1);
const DY = PW * PW, DZ = PW;

// Each corner: [x, y, z, u, v]  (v = 0 is the top of the texture)
const FACES = [
  { n: [1, 0, 0], s: 0.8, c: [[1, 1, 1, 0, 0], [1, 1, 0, 1, 0], [1, 0, 0, 1, 1], [1, 0, 1, 0, 1]] },
  { n: [-1, 0, 0], s: 0.8, c: [[0, 1, 0, 0, 0], [0, 1, 1, 1, 0], [0, 0, 1, 1, 1], [0, 0, 0, 0, 1]] },
  { n: [0, 1, 0], s: 1.0, c: [[0, 1, 0, 0, 0], [1, 1, 0, 1, 0], [1, 1, 1, 1, 1], [0, 1, 1, 0, 1]] },
  { n: [0, -1, 0], s: 0.5, c: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { n: [0, 0, 1], s: 0.65, c: [[0, 1, 1, 0, 0], [1, 1, 1, 1, 0], [1, 0, 1, 1, 1], [0, 0, 1, 0, 1]] },
  { n: [0, 0, -1], s: 0.65, c: [[1, 1, 0, 0, 0], [0, 1, 0, 1, 0], [0, 0, 0, 1, 1], [1, 0, 0, 0, 1]] },
];

// Precompute padded-index offsets for the neighbor and AO samples.
const toD = (v) => v[0] + v[2] * DZ + v[1] * DY;
for (const f of FACES) {
  f.nd = toD(f.n);
  const a = f.n.findIndex((v) => v !== 0);
  const [u, w] = [0, 1, 2].filter((k) => k !== a);
  f.ao = f.c.map((c) => {
    const eu = [0, 0, 0], ew = [0, 0, 0];
    eu[u] = c[u] ? 1 : -1;
    ew[w] = c[w] ? 1 : -1;
    const s1 = f.n.map((v, k) => v + eu[k]);
    const s2 = f.n.map((v, k) => v + ew[k]);
    const cc = f.n.map((v, k) => v + eu[k] + ew[k]);
    return [toD(s1), toD(s2), toD(cc)];
  });
}
const AO_CURVE = [0.42, 0.62, 0.8, 1.0];
const EPS = 0.01;

export function buildMesh(world, cx, cz) {
  const near = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) near.push(world.getChunk(cx + dx, cz + dz));

  // Fill padded block array + heightmaps.
  for (let pz = -1; pz <= CS; pz++) for (let px = -1; px <= CS; px++) {
    const ncx = px < 0 ? 0 : px >= CS ? 2 : 1;
    const ncz = pz < 0 ? 0 : pz >= CS ? 2 : 1;
    const ch = near[ncz * 3 + ncx];
    const lx = px - (ncx - 1) * CS, lz = pz - (ncz - 1) * CS;
    P[pi(px, -1, pz)] = B.BEDROCK;
    P[pi(px, WH, pz)] = B.AIR;
    let tO = -1, tA = -1;
    for (let y = WH - 1; y >= 0; y--) {
      const b = ch ? ch.data[idx(lx, y, lz)] : B.STONE;
      P[pi(px, y, pz)] = b;
      if (tA < 0 && b !== B.AIR && b !== B.WATER && b !== B.GLASS) tA = y;
      if (tO < 0 && OPAQUE[b]) tO = y;
    }
    const col = (pz + 1) * PW + (px + 1);
    topOpaque[col] = tO;
    topAny[col] = tA;
  }

  const solid = [];
  const water = [];
  const ox = cx * CS, oz = cz * CS;
  const light = [0, 0, 0, 0];
  const aos = [0, 0, 0, 0];

  for (let y = 0; y < WH; y++) for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
    const p = pi(x, y, z);
    const id = P[p];
    if (id === B.AIR) continue;
    const def = BLOCKS[id];
    const isWater = id === B.WATER;
    const waterTop = isWater && P[p + DY] !== B.WATER;
    const out = isWater ? water : solid;

    for (let fi = 0; fi < 6; fi++) {
      const f = FACES[fi];
      const nb = P[p + f.nd];
      if (isWater) {
        if (nb === B.WATER || OPAQUE[nb]) continue;
      } else if (OPAQUE[nb] || (nb === id && !def.cutout)) continue;

      const tile = fi === 2 ? def.top : fi === 3 ? def.bottom : def.side;
      const tu = (tile % 16) * 16, tv = Math.floor(tile / 16) * 16;

      // Sky-exposure shadow from the neighbor cell's column.
      const nx = x + f.n[0], ny = y + f.n[1], nz = z + f.n[2];
      const col = (nz + 1) * PW + (nx + 1);
      let sh = 1;
      if (ny < topOpaque[col]) sh = Math.max(0.1, 0.62 - (topOpaque[col] - ny) * 0.045);
      else if (ny < topAny[col]) sh = 0.72;

      for (let k = 0; k < 4; k++) {
        let ao = 3;
        if (!isWater) {
          const o = f.ao[k];
          const s1 = OCCLUDES[P[p + o[0]]], s2 = OCCLUDES[P[p + o[1]]], c = OCCLUDES[P[p + o[2]]];
          ao = s1 && s2 ? 0 : 3 - (s1 + s2 + c);
        }
        aos[k] = ao;
        light[k] = def.emissive ? 2.0 : f.s * AO_CURVE[ao] * sh;
      }

      const order = aos[0] + aos[2] < aos[1] + aos[3] ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
      for (let q = 0; q < 6; q++) {
        const k = order[q];
        const c = f.c[k];
        out.push(
          ox + x + c[0],
          y + (waterTop && c[1] === 1 ? 0.875 : c[1]),
          oz + z + c[2],
          (tu + (c[3] ? 16 - EPS : EPS)) / 256,
          (tv + (c[4] ? 16 - EPS : EPS)) / 256,
          light[k],
        );
      }
    }
  }

  return { solid: new Float32Array(solid), water: new Float32Array(water) };
}

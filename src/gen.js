// Terrain generation as a pure function of (seed, settings, column): the terrain
// sampler's heights with 3D detail, biome surfaces, layered stone with pockets, three
// kinds of cave, underground biomes (with lava deep in Ember Depths), sky islands, spires,
// bedrock and ore veins. No player edits and no decoration. Imports nothing that touches
// the DOM or the World, so it runs in a Web Worker and under Node.
//
// Only exactly specified arithmetic is used (no exp, log, pow or trig), so a column is
// the same block for block on every machine.
import { Noise, mulberry32, hash3 } from './noise.js';
import { B, isWater, STONE_FAMILY } from './blocks.js';
import { ColumnStore } from './sections.js';
import { CS, WH, SH, SECTION_LEN, idx } from './consts.js';
import { BIOME, BIOME_NAMES, BIOMES, UNDER, SURFACE_BIOME_KEYS } from './biomes.js';
import { Terrain, snowLine } from './terrain.js';
import { normalizeGen } from './gensettings.js';
import { ORES, GEM_TEMP } from './content.js';

// The biome ids and names live in biomes.js; re-exported for existing imports.
export { BIOME, BIOME_NAMES };

/** An underground height written for sea level 192, moved to a world's sea level. */
export const scaleY = (y192, sea) => Math.max(1, Math.round(y192 * sea / 192));
/** An ore height of the old 128-tall world (sea 48), for a world's sea level. */
export const oreY = (yOld, sea) => scaleY(yOld + 144, sea);

export const TOP = WH - 17;          // highest cell anything solid is generated in
export const FADE = WH - 40;         // density fades out above this
const LW = 7;                 // lattice and 3D grids: 7 points per axis, from x0 - 4 to x0 + 20
const CLAY_BANDS = [B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_ORANGE, B.CLAY_BROWN, B.CLAY_ORANGE, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN];
const POCKET = 0.45;          // pocket noise above this: another rock (stone layer)
const POCKET_DEEP = 0.56;     // the same in slate and deepstone
const TUNNEL = 0.011;         // tunnel width (squared noise radius) at caveDensity 1
const DITHER = 3;             // surface blocks fray this far across biome borders

// The biome whose surface blocks a column takes from a nearby column: that column's biome,
// except that sky-island columns and water never lend their surface to a column of the
// other kind (so a beach is not dotted with sea gravel above the water line).
const WATERY = new Set([BIOME.OCEAN, BIOME.DEEP_OCEAN, BIOME.WARM_REEF, BIOME.FROZEN_OCEAN, BIOME.RIVER]);
function surfaceBiome(T, x, z, own) {
  const b = T.biomeAt(x, z);
  if (b === BIOME.SKYREACH || own === BIOME.SKYREACH) return own;
  return WATERY.has(b) === WATERY.has(own) ? b : own;
}

// The ore table with block ids, and a salt per ore from its key: each ore draws from its own
// random stream, so adding or retuning one never moves another.
const keySalt = (k) => { let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619); return h >>> 0; };
const ORE_GEN = ORES.map((o) => ({ ...o, id: B[o.block], deepId: o.deep ? B[o.deep] : 0, salt: keySalt(o.key) }));

const bil = (a, b, c, d, fx, fz) => { const l0 = a + (b - a) * fx, l1 = c + (d - c) * fx; return l0 + (l1 - l0) * fz; };
const ICY = new Set([BIOME.FROZEN_OCEAN, BIOME.GLACIER, BIOME.TUNDRA]);
const ROCKY = new Set([BIOME.MOUNTAINS, BIOME.ALPINE_PEAKS]);
const SNOWABLE = new Set([B.GRASS, B.DIRT, B.COARSE_DIRT, B.MOSS]);

/** The 3D detail added to the ground's height, from the world's noise (also read by ruins/ground.js). */
export const detailNoise = (n, x, y, z) => n.noise3(x * 0.018, y * 0.035, z * 0.018) + 0.5 * n.noise3(x * 0.04 + 50, y * 0.07, z * 0.04 - 50);

let cache = null;
function stateFor(seed, settings) {
  const s = normalizeGen(settings, SURFACE_BIOME_KEYS);
  const key = seed + '|' + JSON.stringify(s);
  if (cache && cache.key === key) return cache;
  const sub = (k) => (Math.imul((seed ^ Math.imul(k, 0x2c1b3c6d)) >>> 0, 0x297a2d39) ^ (k * 0x9e3779b1)) >>> 0;
  cache = { key, s, terrain: new Terrain(seed, s), n: new Noise(seed), m: new Noise(sub(21)), k: new Noise(sub(22)) };
  return cache;
}

// A 7 x ny x 7 grid of a 3D field at (x0 + 4 (gx - 1), gy * sy, z0 + 4 (gz - 1)).
function grid(ny, sy, x0, z0, f) {
  const g = new Float32Array(LW * ny * LW);
  for (let gz = 0; gz < LW; gz++) for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < LW; gx++) {
    g[(gz * ny + gy) * LW + gx] = f(x0 + 4 * (gx - 1), gy * sy, z0 + 4 * (gz - 1));
  }
  return g;
}
// A grid read down one column: bilinear across, one value per grid row. Linear in y
// between rows gives the same value as trilinear interpolation, in the same order.
function profile(g, ny, gi, fx, gj, fz, out) {
  for (let gy = 0; gy < ny; gy++) {
    const r0 = (gj * ny + gy) * LW + gi, r1 = ((gj + 1) * ny + gy) * LW + gi;
    const l0 = g[r0] + (g[r0 + 1] - g[r0]) * fx, l1 = g[r1] + (g[r1 + 1] - g[r1]) * fx;
    out[gy] = l0 + (l1 - l0) * fz;
  }
}
const at8 = (p, y) => { const g = y >> 3; return p[g] + (p[g + 1] - p[g]) * ((y & 7) / 8); };
const at4 = (p, y) => { const g = y >> 2; return p[g] + (p[g + 1] - p[g]) * ((y & 3) / 4); };

function finish(d, H) {
  const blocks = new ColumnStore('block');
  for (let s = 0; s < H / SH; s++) blocks.fillSection(s, d.slice(s * SECTION_LEN, (s + 1) * SECTION_LEN));
  blocks.compact();
  return blocks;
}

function tints(T, x0, z0) {
  const grassTint = new Uint16Array(CS * CS), leafTint = new Uint16Array(CS * CS);
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const t = T.tint(x0 + lx, z0 + lz);
    grassTint[lz * CS + lx] = t.grass; leafTint[lz * CS + lx] = t.leaf;
  }
  return { grassTint, leafTint };
}

function flatColumn(sea, T, x0, z0) {
  const H = ((sea >> 4) + 1) * SH;
  const d = new Uint16Array(CS * CS * H);
  for (let y = 1; y <= sea; y++) d.fill(y <= sea - 4 ? B.STONE : y < sea ? B.DIRT : B.GRASS, y * 256, y * 256 + 256);
  d.fill(B.BEDROCK, 0, 256);
  const biome = new Uint8Array(CS * CS);
  for (let i = 0; i < 256; i++) biome[i] = T.sample(x0 + (i & 15), z0 + (i >> 4)).biome;
  return {
    blocks: finish(d, H), surf: new Int16Array(CS * CS).fill(sea), land: new Int16Array(CS * CS).fill(sea), ground: new Uint16Array(CS * CS).fill(B.GRASS),
    biome, ...tints(T, x0, z0),
  };
}

/**
 * One 16 x 16 column of terrain. extraOres: [{ block, count, minY, maxY, size, deep }] with
 * heights for sea level 192 (see scaleY). settings: the world's generation settings.
 */
export function generateColumn(seed, cx, cz, extraOres = [], settings) {
  seed >>>= 0;
  const st = stateFor(seed, settings);
  const { s, terrain: T, n, m, k } = st;
  const sea = s.sea, x0 = cx * CS, z0 = cz * CS;
  if (s.flat) return flatColumn(sea, T, x0, z0);
  const rough = s.roughness, cd = s.caveDensity;

  // Terrain samples on a 7 x 7 lattice every 4 blocks, one point beyond the chunk each way.
  const lat = new Array(LW * LW);
  for (let j = 0; j < LW; j++) for (let i = 0; i < LW; i++) lat[j * LW + i] = T.sample(x0 + 4 * (i - 1), z0 + 4 * (j - 1));

  // Height and detail strength for the chunk's columns and a one-column ring (18 x 18).
  const hgt = new Float64Array(18 * 18), amp = new Float64Array(18 * 18), rivers = new Float64Array(CS * CS);
  let hiY = sea + 1;
  for (let lz = -1; lz <= CS; lz++) for (let lx = -1; lx <= CS; lx++) {
    const gi = (lx + 4) >> 2, fx = ((lx + 4) & 3) / 4, gj = (lz + 4) >> 2, fz = ((lz + 4) & 3) / 4;
    const a = lat[gj * LW + gi], b = lat[gj * LW + gi + 1], c = lat[(gj + 1) * LW + gi], e = lat[(gj + 1) * LW + gi + 1];
    const r = (lz + 1) * 18 + lx + 1;
    hgt[r] = bil(a.height, b.height, c.height, e.height, fx, fz);
    amp[r] = bil(a.amp, b.amp, c.amp, e.amp, fx, fz) * rough;
    hiY = Math.max(hiY, hgt[r] + 2 * amp[r] + 2);
  }
  // Biome, river and island per column: from the nearest lattice point, or sampled where
  // the four corners disagree. Decided before the column height, which must hold every island.
  const biomeOut = new Uint8Array(CS * CS), islands = new Array(CS * CS).fill(null);
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const ci = lz * CS + lx;
    const gi = (lx + 4) >> 2, fx = ((lx + 4) & 3) / 4, gj = (lz + 4) >> 2, fz = ((lz + 4) & 3) / 4;
    const a = lat[gj * LW + gi], b = lat[gj * LW + gi + 1], c = lat[(gj + 1) * LW + gi], e = lat[(gj + 1) * LW + gi + 1];
    const isles = (a.island ? 1 : 0) + (b.island ? 1 : 0) + (c.island ? 1 : 0) + (e.island ? 1 : 0);
    let island;
    if (a.biome === b.biome && a.biome === c.biome && a.biome === e.biome && (isles === 0 || isles === 4)) {
      const near = fz >= 0.5 ? (fx >= 0.5 ? e : c) : (fx >= 0.5 ? b : a);
      biomeOut[ci] = near.biome; rivers[ci] = near.river;
      island = isles ? {
        base: Math.round(bil(a.island.base, b.island.base, c.island.base, e.island.base, fx, fz)),
        top: Math.round(bil(a.island.top, b.island.top, c.island.top, e.island.top, fx, fz)),
      } : null;
    } else {
      const p = T.sample(x0 + lx, z0 + lz);
      biomeOut[ci] = p.biome; rivers[ci] = p.river; island = p.island;
    }
    if (island) { islands[ci] = island; hiY = Math.max(hiY, island.top + 1); }
  }
  // Everything written lies below hiY: ground and islands, then up to 32 more for spires and columns.
  hiY = Math.min(TOP, Math.ceil(hiY) + 32);
  const H = ((hiY >> 4) + 1) * SH;
  const NY = (H >> 3) + 1, CY = (H >> 2) + 1;

  // 3D fields: detail (4 x 8 x 4 grid), rock pockets and caverns (same grid), tunnels (4 x 4 x 4).
  const g3 = grid(NY, 8, x0, z0, (x, y, z) => detailNoise(n, x, y, z));
  const pa = grid(NY, 8, x0, z0, (x, y, z) => m.noise3(x / 30 + 3.1, y / 22, z / 30 - 7.7));
  const pb = grid(NY, 8, x0, z0, (x, y, z) => m.noise3(x / 30 - 41.3, y / 22 + 9.2, z / 30 + 18.4));
  const cyMax = scaleY(130, sea) + 8, cym = (cyMax >> 3) + 2;
  const cav = grid(Math.min(NY, cym), 8, x0, z0, (x, y, z) => k.noise3(x / 44, y / 26, z / 44) + 0.35 * k.noise3(x / 15 + 7.3, y / 11, z / 15 - 2.1));
  const chm = grid(Math.min(NY, cym), 8, x0, z0, (x, y, z) => k.noise3(x / 36 - 51.7, y / 18 + 3.3, z / 36 + 27.9));
  const ca = grid(CY, 4, x0, z0, (x, y, z) => n.noise3(x * 0.04, y * 0.06, z * 0.04));
  const cb = grid(CY, 4, x0, z0, (x, y, z) => n.noise3(x * 0.04 + 71.3, y * 0.06 + 19.1, z * 0.04 - 40.7));
  const cvNY = Math.min(NY, cym);

  const pDet = new Float64Array(NY), pA = new Float64Array(NY), pB = new Float64Array(NY);
  const pCav = new Float64Array(cvNY), pChm = new Float64Array(cvNY), pTa = new Float64Array(CY), pTb = new Float64Array(CY);

  // Solid or not, from the density, for one column (lx, lz in -1..16), y from yMax down to 0.
  const solidCol = (lx, lz, yMax, out) => {
    const gi = (lx + 4) >> 2, fx = ((lx + 4) & 3) / 4, gj = (lz + 4) >> 2, fz = ((lz + 4) & 3) / 4;
    const r = (lz + 1) * 18 + lx + 1, h = hgt[r], A = amp[r];
    const lo = h - 2 * A - 1, hi = h + 2 * A + 1;
    let prof = false;
    for (let y = yMax; y >= 0; y--) {
      if (y > hi || y > TOP) { out[y] = 0; continue; }
      if (y < lo && y < FADE) { out[y] = 1; continue; }
      if (!prof) { profile(g3, NY, gi, fx, gj, fz, pDet); prof = true; }
      const dens = h - y + A * at8(pDet, y) - (y > FADE ? (y - FADE) * 1.5 : 0);
      out[y] = dens > 0 ? 1 : 0;
    }
  };

  const d = new Uint16Array(CS * CS * H);
  const surfOut = new Int16Array(CS * CS), groundOut = new Uint16Array(CS * CS);
  const preSurf = new Int16Array(CS * CS);   // top of the ground before caves and features
  const sol = new Uint8Array(H);
  const yDeep = scaleY(48, sea), ySlate = scaleY(110, sea);
  const ashSand = (x, z) => n.noise2(x / 11 + 13.7, z / 11 - 5.3) > 0.05;

  // ---- Pass 1: ground, surface layers, stone, water, sky islands ----
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const ci = lz * CS + lx, wx = x0 + lx, wz = z0 + lz;
    const gi = (lx + 4) >> 2, fx = ((lx + 4) & 3) / 4, gj = (lz + 4) >> 2, fz = ((lz + 4) & 3) / 4;
    const a = lat[gj * LW + gi], b = lat[gj * LW + gi + 1], c = lat[(gj + 1) * LW + gi], e = lat[(gj + 1) * LW + gi + 1];
    const biome = biomeOut[ci], river = rivers[ci], island = islands[ci];
    const temp = bil(a.temp, b.temp, c.temp, e.temp, fx, fz);
    // Surface blocks come from the biome of a column up to DITHER blocks away (by a hash of
    // the position), so biome borders fray over a few blocks instead of following a line.
    // Heights, decoration and the column's biome are unchanged.
    const jx = Math.floor(hash3(wx, 5, wz, seed + 51) * (2 * DITHER + 1)) - DITHER;
    const jz = Math.floor(hash3(wx, 6, wz, seed + 51) * (2 * DITHER + 1)) - DITHER;
    const sb = jx === 0 && jz === 0 ? biome : surfaceBiome(T, wx + jx, wz + jz, biome);
    const def = BIOMES[sb];
    const icy = ICY.has(biome) || temp < -0.6;
    const snowY = snowLine(sea, temp);
    const ash = biome === BIOME.ASHLANDS, ashTop = sb === BIOME.ASHLANDS;

    solidCol(lx, lz, H - 1, sol);
    profile(pa, NY, gi, fx, gj, fz, pA);
    profile(pb, NY, gi, fx, gj, fz, pB);

    let depth = -1, top = 0, filler = 0, fillDepth = 0, ps = 0;
    for (let y = H - 1; y >= 1; y--) {
      const i = idx(lx, y, lz);
      if (!sol[y]) {
        depth = -1;
        if (y <= sea) d[i] = icy && y === sea ? B.ICE : B.WATER;
        continue;
      }
      if (!ps) ps = y;
      depth++;
      if (depth === 0) {
        // This cell is a floor: pick its surface blocks.
        fillDepth = def.fillDepth;
        if (y < sea) { top = def.underwaterTop; filler = def.filler === B.DIRT ? top : def.filler; }
        else {
          top = def.top; filler = def.filler;
          if ((river > 0.15 || biome === BIOME.RIVER) && y <= sea + 2) { top = filler = temp < -0.3 ? B.GRAVEL : B.SAND; }
          else if (ashTop && ashSand(wx, wz)) top = B.BLACK_SAND;
          if (y > snowY + 12) { top = B.SNOW_BLOCK; if (ROCKY.has(biome)) { filler = B.STONE; fillDepth = 1; } }
          else if (y > snowY) { if (SNOWABLE.has(top)) top = B.SNOW; }
          else if (biome === BIOME.MOUNTAINS && y > sea + 100) { top = filler = B.STONE; }
        }
        if (sb === BIOME.BADLANDS && y >= sea) fillDepth = 14;
      }
      if (depth === 0) { d[i] = top; continue; }
      if (depth <= fillDepth) { d[i] = sb === BIOME.BADLANDS && y >= sea ? CLAY_BANDS[(y + 1000) % 8] : filler; continue; }
      // Rock by depth, its layer boundaries dithered over +-3 blocks.
      let layer;
      if (y < yDeep - 3) layer = 0;
      else if (y <= yDeep + 3) layer = y - yDeep + 3 < Math.floor(hash3(wx, y, wz, seed + 11) * 7) + 0.5 ? 0 : 1;
      else if (y < ySlate - 3) layer = 1;
      else if (y <= ySlate + 3) layer = y - ySlate + 3 < Math.floor(hash3(wx, y, wz, seed + 12) * 7) + 0.5 ? 1 : 2;
      else layer = 2;
      const va = at8(pA, y), vb = at8(pB, y);
      if (layer === 2) d[i] = ash ? B.BASALT : va > POCKET ? B.GRANITE : vb > POCKET ? B.LIMESTONE : B.STONE;
      else d[i] = va > POCKET_DEEP ? B.BASALT : vb > POCKET_DEEP ? B.MARBLE : layer === 0 ? B.DEEPSTONE : B.SLATE;
    }
    preSurf[ci] = ps;

    // Sky island: grass, dirt, stone between its base and top.
    if (island) {
      const t = Math.min(island.top, TOP);
      if (t >= H) throw new Error(`island top ${t} outside the column (height ${H})`);
      for (let y = t; y >= island.base && y > ps + 1; y--) d[idx(lx, y, lz)] = y === t ? B.GRASS : y >= t - 3 ? B.DIRT : B.STONE;
    }
  }

  // ---- Pass 2: caves ----
  const carved = new Uint8Array(CS * CS * H);
  if (cd > 0) {
    // Solid flags of the ring of columns around the chunk up to sea level, for the water check.
    const ring = new Map();
    const ringSolid = (lx, lz, y) => {
      const key = (lz + 1) * 18 + lx + 1;
      let r = ring.get(key);
      if (!r) { r = new Uint8Array(Math.min(H, sea + 1)); solidCol(lx, lz, r.length - 1, r); ring.set(key, r); }
      return r[y] === 1;
    };
    const waterAt = (x, y, z) => {
      if (y > sea) return false;
      if (x >= 0 && x < CS && z >= 0 && z < CS) return isWater(d[idx(x, y, z)]);
      return !ringSolid(x, z, y);
    };
    const yTun = scaleY(8, sea), yCav0 = scaleY(30, sea), yCav1 = scaleY(130, sea);
    const tt = TUNNEL * cd;
    const thr = 0.78 - 0.22 * cd;   // cavern and chamber noise threshold
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const ci = lz * CS + lx;
      const gi = (lx + 4) >> 2, fx = ((lx + 4) & 3) / 4, gj = (lz + 4) >> 2, fz = ((lz + 4) & 3) / 4;
      const ps = preSurf[ci];
      const yMax = Math.min(ps < sea ? ps - 6 : ps, H - 2);
      if (yMax < yTun) continue;
      profile(ca, CY, gi, fx, gj, fz, pTa);
      profile(cb, CY, gi, fx, gj, fz, pTb);
      profile(cav, cvNY, gi, fx, gj, fz, pCav);
      profile(chm, cvNY, gi, fx, gj, fz, pChm);
      for (let y = yTun; y <= yMax; y++) {
        const i = idx(lx, y, lz), blk = d[i];
        if (blk === B.AIR || blk === B.ICE || isWater(blk)) continue;
        let cut = false;
        const a1 = at4(pTa, y);
        if (a1 * a1 < tt) { const b1 = at4(pTb, y); cut = a1 * a1 + b1 * b1 < tt; }
        if (!cut && y >= yCav0 && y <= yCav1) {
          const edge = Math.max(0, 1 - (y - yCav0) / 14, 1 - (yCav1 - y) / 14);
          cut = at8(pCav, y) > thr + 0.5 * edge;
        } else if (!cut && y < yCav0) {
          const edge = Math.max(0, 1 - (y - yTun) / 8, 1 - (yCav0 - y) / 8);
          cut = at8(pChm, y) > thr + 0.05 + 0.5 * edge;
        }
        if (!cut) continue;
        // Caves never open into water.
        if (waterAt(lx, y + 1, lz) || waterAt(lx + 1, y, lz) || waterAt(lx - 1, y, lz) || waterAt(lx, y, lz + 1) || waterAt(lx, y, lz - 1)) continue;
        d[i] = B.AIR;
        carved[i] = 1;
      }
    }

    // ---- Pass 3: underground biomes and chamber floors dress the caves ----
    const yUnder = scaleY(150, sea), yLava = scaleY(14, sea);
    const rock = (i) => STONE_FAMILY[d[i]] === 1;
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const wx = x0 + lx, wz = z0 + lz;
      for (let y = yTun; y < Math.min(yUnder, H - 1); y++) {
        const i = idx(lx, y, lz);
        if (!carved[i] || d[i] !== B.AIR) continue;
        const below = i - 256, above = i + 256;
        const floor = rock(below), ceil = rock(above);
        const u = T.under(wx, y, wz);
        const r = hash3(wx, y, wz, seed + 41);
        if (u === UNDER.CRYSTAL_CAVERNS) {
          if ((floor || ceil) && r < 0.1) d[i] = B.CAVE_CRYSTAL;
        } else if (u === UNDER.MOSSY_HOLLOWS) {
          if (floor) {
            d[below] = B.MOSS;
            if (r < 0.07) d[i] = B.GLOWSHROOM; else if (r < 0.27) d[i] = B.CAVE_MOSS_TUFT; else if (r < 0.3) d[i] = B.MUSHROOM_RED;
          } else if (ceil && hash3(wx, y, wz, seed + 47) < 0.08) d[i] = B.VINE_TUFT; // Hanging Vines under the rock
        } else if (u === UNDER.EMBER_DEPTHS) {
          const nb = [below, above];
          if (lx > 0) nb.push(i - 1); if (lx < CS - 1) nb.push(i + 1);
          if (lz > 0) nb.push(i - 16); if (lz < CS - 1) nb.push(i + 16);
          for (let q = 0; q < nb.length; q++) {
            const j = nb[q];
            if (!rock(j)) continue;
            d[j] = hash3(wx, y, wz, seed + 43 + q) < 0.1 ? B.MAGMA : B.BASALT;
          }
          // Deep in Ember Depths the cave air is lava (sources, at rest), the basalt and magma around it.
          if (y <= yLava) d[i] = B.LAVA;
        } else if (y < yCav0 && floor && r < 0.3) d[below] = B.MAGMA;
      }
    }
  }

  // ---- Pass 4: surface features (spires, basalt columns, magma hollows) ----
  const topOf = (lx, lz) => {
    for (let y = H - 1; y > 0; y--) { const b = d[idx(lx, y, lz)]; if (b !== B.AIR && !isWater(b)) return y; }
    return 0;
  };
  const base = new Int16Array(CS * CS);
  for (let ci = 0; ci < 256; ci++) base[ci] = topOf(ci & 15, ci >> 4);
  const pillar = (lx, lz, from, h, id) => {
    if (Math.min(from + h - 1, TOP) >= H) throw new Error(`feature top outside the column (height ${H})`);
    for (let y = from; y < from + h && y <= TOP; y++) { const i = idx(lx, y, lz); if (d[i] === B.AIR) d[i] = id; }
  };
  // Ground height before caves and features, for the chunk and its ring (Ashlands hollows).
  const ringTop = new Map();
  const groundAt = (lx, lz) => {
    if (lx >= 0 && lx < CS && lz >= 0 && lz < CS) return preSurf[lz * CS + lx];
    const key = (lz + 1) * 18 + lx + 1;
    let t = ringTop.get(key);
    if (t === undefined) {
      const r = new Uint8Array(H);
      solidCol(lx, lz, H - 1, r);
      t = 0;
      for (let y = H - 1; y > 0; y--) if (r[y]) { t = y; break; }
      ringTop.set(key, t);
    }
    return t;
  };
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const ci = lz * CS + lx, wx = x0 + lx, wz = z0 + lz, top = base[ci], bio = biomeOut[ci];
    if (top < sea || isWater(d[idx(lx, top + 1, lz)])) continue;
    const r = hash3(wx, 1, wz, seed + 31);
    if (bio === BIOME.SKYGLASS_SPIRES && r < 0.015) {
      const h = 6 + Math.floor(hash3(wx, 2, wz, seed + 31) * 25);
      pillar(lx, lz, top + 1, h, B.SKYGLASS_CRYSTAL);
      const bh = Math.max(2, h >> 2);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = lx + dx, nz = lz + dz;
        if ((!dx && !dz) || nx < 0 || nx >= CS || nz < 0 || nz >= CS) continue;
        const nci = nz * CS + nx;
        if (biomeOut[nci] !== bio || Math.abs(base[nci] - top) > 2) continue;
        pillar(nx, nz, base[nci] + 1, bh, B.SKYGLASS_CRYSTAL);
      }
    } else if (bio === BIOME.ASHLANDS) {
      // Basalt columns stand in clusters (where a smooth noise is high), with a few strays.
      const cl = n.noise2(wx / 20 + 3.3, wz / 20 - 7.1);
      if (cl > 0.45 ? r < 0.1 : r < 0.002) {
        pillar(lx, lz, top + 1, 2 + Math.floor(hash3(wx, 2, wz, seed + 31) * 5 + Math.max(0, cl - 0.45) * 14), B.BASALT);
      } else if (top === preSurf[ci] &&
        top * 4 + 3 <= groundAt(lx - 1, lz) + groundAt(lx + 1, lz) + groundAt(lx, lz - 1) + groundAt(lx, lz + 1)) d[idx(lx, top, lz)] = B.MAGMA;
    }
  }

  // ---- Pass 5: ore veins, which replace any rock ----
  // Each ore of the table walks its veins inside its band (scaled to the sea level), in its own
  // random stream. In Deepstone an ore takes its deep form.
  const rich = s.oreRichness;
  const hasBiome = (b) => { for (let ci = 0; ci < 256; ci++) if (biomeOut[ci] === b) return true; return false; };
  const temps = new Float64Array(CS * CS).fill(NaN);
  const tempAt = (ci) => (temps[ci] === temps[ci] ? temps[ci] : (temps[ci] = T.climate(x0 + (ci & 15), z0 + (ci >> 4))[0]));
  const placeable = (o, ci) => {
    if (o.where === 'warm') return tempAt(ci) > GEM_TEMP;
    if (o.where === 'cold') return tempAt(ci) < -GEM_TEMP;
    if (o.where === 'temperate') { const t = tempAt(ci); return t >= -GEM_TEMP && t <= GEM_TEMP; }
    return true;
  };
  // `veins` veins (a fraction draws one more by chance) of ore o between ymin and ymax (sea-192
  // heights), placing only in columns of biome `only` when given.
  const veinsOf = (o, r, veins, y0, y1, only = -1) => {
    const count = Math.floor(veins) + (r() < veins - Math.floor(veins) ? 1 : 0);
    const ymin = scaleY(y0, sea), ymax = Math.min(scaleY(y1, sea), H - 1), ember = o.where === 'ember';
    for (let v = 0; v < count; v++) {
      let x = Math.floor(r() * 16), y = ymin + Math.floor(r() * (ymax - ymin + 1)), z = Math.floor(r() * 16);
      for (let q = 0; q < o.size; q++) {
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && y >= ymin && y <= ymax) {
          const i = idx(x, y, z), b = d[i], ci = z * CS + x;
          if (only >= 0 && biomeOut[ci] !== only) { /* outside the biome */ } else if (ember) {
            // Emberstone forms in the basalt and magma of Ember Depths.
            if ((b === B.BASALT || b === B.MAGMA) && T.under(x0 + x, y, z0 + z) === UNDER.EMBER_DEPTHS) d[i] = o.id;
          } else if (STONE_FAMILY[b] && placeable(o, ci)) d[i] = b === B.DEEPSTONE && o.deepId ? o.deepId : o.id;
        }
        // The walk stays inside the chunk (it cannot write into a neighbour): a step out over a
        // side is not taken, so ore is as common along chunk lines as in the middle of a chunk.
        const k = Math.floor(r() * 6);
        if (k === 0) x = Math.min(15, x + 1); else if (k === 1) x = Math.max(0, x - 1);
        else if (k === 2) z = Math.min(15, z + 1); else if (k === 3) z = Math.max(0, z - 1);
        else if (k === 4) y++; else y--;
      }
    }
  };
  for (const o of ORE_GEN) {
    const r = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ Math.imul(seed ^ o.salt, 0x2c1b3c6d) ^ o.salt) >>> 0);
    veinsOf(o, r, o.veins * rich, o.y[0], o.y[1]);
    // Extra veins under particular biomes, decided per column (never by chunk lines): gold
    // richer and higher under Badlands, a second set of skyglass under Skyglass Spires.
    if (o.badlands && hasBiome(BIOME.BADLANDS)) veinsOf(o, r, o.veins * rich * (o.badlands.veins - 1), o.y[0], o.badlands.top, BIOME.BADLANDS);
    if (o.spires && hasBiome(BIOME.SKYGLASS_SPIRES)) veinsOf(o, r, o.veins * rich, o.y[0], o.y[1], BIOME.SKYGLASS_SPIRES);
  }
  // Mod ores (heights for sea level 192; modding.js raises an older mod's by 144) keep inside
  // their band, in their own stream.
  // oreRichness 0 (Custom worlds) removes them along with the game's own.
  const rng = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ seed) >>> 0);
  for (const o of rich > 0 ? extraOres : []) {
    const ymin = scaleY(o.minY, sea), ymax = scaleY(o.maxY, sea);
    for (let v = 0; v < o.count; v++) {
      let x = Math.floor(rng() * 16), y = ymin + Math.floor(rng() * (ymax - ymin)), z = Math.floor(rng() * 16);
      for (let q = 0; q < o.size; q++) {
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < H && y >= ymin && y <= ymax) {
          const i = idx(x, y, z);
          if (STONE_FAMILY[d[i]]) d[i] = d[i] === B.DEEPSTONE && o.deep ? o.deep : o.block; // deep form (1.4)
        }
        const k = Math.floor(rng() * 6);
        if (k === 0) x++; else if (k === 1) x--; else if (k === 2) z++; else if (k === 3) z--; else if (k === 4) y++; else y--;
      }
    }
  }

  // ---- Bedrock, and the final surface ----
  // land: the top of the ground under a sky island (the surface where there is none).
  d.fill(B.BEDROCK, 0, 256);
  const landOut = new Int16Array(CS * CS);
  for (let ci = 0; ci < 256; ci++) {
    const lx = ci & 15, lz = ci >> 4, top = topOf(lx, lz), isl = islands[ci];
    surfOut[ci] = top;
    groundOut[ci] = d[idx(lx, top, lz)];
    let low = top;
    if (isl) {
      for (low = Math.min(isl.base, top) - 1; low > 0; low--) { const b = d[idx(lx, low, lz)]; if (b !== B.AIR && !isWater(b)) break; }
    }
    landOut[ci] = low;
  }
  return { blocks: finish(d, H), surf: surfOut, land: landOut, ground: groundOut, biome: biomeOut, ...tints(T, x0, z0) };
}

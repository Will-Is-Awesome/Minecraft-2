// Terrain generation as a pure function of (seed, column): density terrain,
// biomes, surface layers, caves, bedrock and ore veins. No player edits and no
// decoration. Imports nothing that touches the DOM or the World, so it can run
// in a Web Worker and under Node.
import { Noise, mulberry32 } from './noise.js';
import { B, isWater } from './blocks.js';
import { ColumnStore } from './sections.js';
import { CS, WH, SEA, SH, SECTION_LEN, idx } from './consts.js';

export const BIOME = { OCEAN: 0, PLAINS: 1, FOREST: 2, BIRCH: 3, TAIGA: 4, TUNDRA: 5, DESERT: 6, BADLANDS: 7, MOUNTAINS: 8 };
export const BIOME_NAMES = ['Ocean', 'Plains', 'Forest', 'Birch Forest', 'Taiga', 'Tundra', 'Desert', 'Badlands', 'Mountains'];

// Sea level of the 128-tall world. Ore heights (vanilla and from mods) were
// written for it and are moved up by the difference.
export const OLD_SEA = 48;
export const oreY = (y) => y + (SEA - OLD_SEA);

const CLAY_BANDS = [B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_ORANGE, B.CLAY_BROWN, B.CLAY_ORANGE, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN];
// Largest magnitude of the detail noise (noise3 + 0.5 * noise3, each within [-1, 1]).
const DETAIL_MAX = 1.5;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function climate(noise, x, z) {
  const n = noise;
  const cont = n.fbm2(x * 0.0016 + 11, z * 0.0016 - 7, 4);
  const temp = n.fbm2(x * 0.0007 - 400, z * 0.0007 + 250, 2);
  const hum = n.fbm2(x * 0.0008 + 800, z * 0.0008 + 90, 2);
  const det = n.fbm2(x * 0.012 + 500, z * 0.012 - 300, 3);
  let ridge = 1 - Math.abs(n.noise2(x * 0.005 + 1000, z * 0.005 + 1000));
  ridge *= ridge;
  const m = smoothstep(0.1, 0.45, cont);
  const mount = m * ridge;
  let base = SEA + 1 + cont * 26 + det * 5 + mount * 58;
  if (cont < -0.15) base += (cont + 0.15) * 30;
  if (base > SEA + 45) base = SEA + 45 + (base - SEA - 45) * 0.6; // keep peaks moderate
  const amp = 3 + mount * 18 + m * 4;
  let biome;
  if (base < SEA - 1) biome = BIOME.OCEAN;
  else if (mount > 0.3) biome = BIOME.MOUNTAINS;
  else if (temp > 0.28) biome = hum < -0.02 ? (n.noise2(x * 0.004, z * 0.004) > 0.2 ? BIOME.BADLANDS : BIOME.DESERT) : BIOME.PLAINS;
  else if (temp < -0.3) biome = BIOME.TUNDRA;
  else if (temp < -0.1) biome = BIOME.TAIGA;
  else biome = hum > 0.15 ? BIOME.FOREST : hum > -0.05 ? BIOME.BIRCH : BIOME.PLAINS;
  return { base, amp, biome, temp };
}

let cachedNoise = null;
function noiseFor(seed) {
  if (!cachedNoise || cachedNoise.seed !== seed) cachedNoise = { seed, noise: new Noise(seed) };
  return cachedNoise.noise;
}

// extraOres: [{ block, count, minY, maxY, size }] with heights for the old world (see oreY).
export function generateColumn(seed, cx, cz, extraOres) {
  seed >>>= 0;
  const n = noiseFor(seed);
  const x0 = cx * CS, z0 = cz * CS;

  const cls = new Array(CS * CS);
  let maxSurface = 0;
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const cl = climate(n, x0 + lx, z0 + lz);
    cls[lz * CS + lx] = cl;
    maxSurface = Math.max(maxSurface, cl.base + cl.amp * DETAIL_MAX);
  }
  // Nothing is solid above maxSurface; everything from H up stays air sections.
  const hiY = Math.min(WH - 1, Math.max(SEA, Math.ceil(maxSurface) + 8));
  const H = ((hiY >> 4) + 1) * SH;
  const d = new Uint16Array(CS * CS * H);

  // 3D detail noise on a coarse grid (4 x 8 x 4), trilinearly interpolated.
  const NY = (H >> 3) + 1; // the loop reads rows up to y = H - 1, plus the one above
  const g3 = new Float32Array(5 * NY * 5);
  for (let gz = 0; gz < 5; gz++) for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < 5; gx++) {
    const wx = x0 + gx * 4, wy = gy * 8, wz = z0 + gz * 4;
    g3[(gz * NY + gy) * 5 + gx] = n.noise3(wx * 0.018, wy * 0.035, wz * 0.018) + 0.5 * n.noise3(wx * 0.04 + 50, wy * 0.07, wz * 0.04 - 50);
  }
  // Cave noise on a 4 x 4 x 4 grid.
  const CY = (H >> 2) + 1;
  const ca = new Float32Array(5 * CY * 5), cb = new Float32Array(5 * CY * 5);
  for (let gz = 0; gz < 5; gz++) for (let gy = 0; gy < CY; gy++) for (let gx = 0; gx < 5; gx++) {
    const wx = x0 + gx * 4, wy = gy * 4, wz = z0 + gz * 4;
    const k = (gz * CY + gy) * 5 + gx;
    ca[k] = n.noise3(wx * 0.04, wy * 0.06, wz * 0.04);
    cb[k] = n.noise3(wx * 0.04 + 71.3, wy * 0.06 + 19.1, wz * 0.04 - 40.7);
  }
  const tri = (arr, ny, lx, y, lz, sy) => {
    const gx = lx >> 2, fx = (lx & 3) / 4, gz = lz >> 2, fz = (lz & 3) / 4;
    const gy = Math.floor(y / sy), fy = (y % sy) / sy;
    const a = (xx, yy, zz) => arr[((gz + zz) * ny + gy + yy) * 5 + gx + xx];
    const l00 = a(0, 0, 0) + (a(1, 0, 0) - a(0, 0, 0)) * fx;
    const l01 = a(0, 0, 1) + (a(1, 0, 1) - a(0, 0, 1)) * fx;
    const l10 = a(0, 1, 0) + (a(1, 1, 0) - a(0, 1, 0)) * fx;
    const l11 = a(0, 1, 1) + (a(1, 1, 1) - a(0, 1, 1)) * fx;
    const l0 = l00 + (l01 - l00) * fz, l1 = l10 + (l11 - l10) * fz;
    return l0 + (l1 - l0) * fy;
  };

  const surfOut = new Int16Array(CS * CS);
  const groundOut = new Uint16Array(CS * CS);
  const biomeOut = new Uint8Array(CS * CS);
  const solid = new Uint8Array(H);
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const ci = lz * CS + lx;
    const cl = cls[ci];
    const biome = cl.biome;
    biomeOut[ci] = biome;
    const cold = biome === BIOME.TUNDRA;

    // Density
    for (let y = 0; y < H; y++) {
      const dens = cl.base - y + cl.amp * tri(g3, NY, lx, y, lz, 8) - Math.max(0, y - (WH - 28)) * 1.2;
      solid[y] = dens > 0 ? 1 : 0;
    }
    // Surface pass
    let depth = -1;
    for (let y = H - 1; y >= 0; y--) {
      const i = idx(lx, y, lz);
      if (!solid[y]) {
        depth = -1;
        d[i] = y <= SEA ? (cold && y === SEA ? B.ICE : B.WATER) : B.AIR;
        continue;
      }
      depth++;
      const underwater = y < SEA && (y + 1 > H - 1 || !solid[y + 1]);
      let top, filler, fillDepth = 3;
      if (underwater) {
        top = biome === BIOME.DESERT || biome === BIOME.BADLANDS ? B.SAND : y < SEA - 8 ? B.GRAVEL : B.SAND;
        filler = B.SAND;
      } else if (y <= SEA + 1 && y >= SEA - 2 && biome !== BIOME.TUNDRA && biome !== BIOME.MOUNTAINS) {
        top = B.SAND; filler = B.SAND;
      } else if (biome === BIOME.DESERT) {
        top = B.SAND; filler = B.SAND; fillDepth = 4;
      } else if (biome === BIOME.BADLANDS) {
        top = B.RED_SAND; filler = CLAY_BANDS[(y + 1000) % CLAY_BANDS.length]; fillDepth = 14;
      } else if (biome === BIOME.TUNDRA) {
        top = B.SNOW; filler = B.DIRT;
      } else if (biome === BIOME.MOUNTAINS) {
        if (y > SEA + 60) { top = B.SNOW_BLOCK; filler = B.SNOW_BLOCK; fillDepth = 1; }
        else if (y > SEA + 52) { top = B.SNOW; filler = B.DIRT; }
        else if (y > SEA + 36) { top = B.STONE; filler = B.STONE; }
        else { top = B.GRASS; filler = B.DIRT; }
      } else if (biome === BIOME.TAIGA && y > SEA + 40) {
        top = B.SNOW; filler = B.DIRT;
      } else {
        top = B.GRASS; filler = B.DIRT;
      }
      if (biome === BIOME.BADLANDS && depth > 0 && depth <= fillDepth) filler = CLAY_BANDS[(y + 1000) % CLAY_BANDS.length];
      d[i] = depth === 0 ? top : depth <= fillDepth ? filler : B.STONE;
    }
    // Surface height (before caves)
    let surf = 0;
    for (let y = H - 1; y >= 0; y--) if (solid[y]) { surf = y; break; }
    // Caves
    const land = surf > SEA + 2;
    for (let y = 4; y <= surf; y++) {
      if (!land && y > surf - 6) break;
      const i = idx(lx, y, lz);
      const b = d[i];
      if (b === B.WATER || b === B.ICE) continue;
      const a1 = tri(ca, CY, lx, y, lz, 4);
      if (a1 * a1 > 0.011) continue;
      const b1 = tri(cb, CY, lx, y, lz, 4);
      if (a1 * a1 + b1 * b1 < 0.011) {
        if (y + 1 < H && isWater(d[idx(lx, y + 1, lz)])) continue;
        d[i] = B.AIR;
      }
    }
    // Bedrock
    d[idx(lx, 0, lz)] = B.BEDROCK;
    // Record the final surface for decoration.
    let top = 0;
    for (let y = H - 1; y > 0; y--) {
      const b = d[idx(lx, y, lz)];
      if (b !== B.AIR && !isWater(b)) { top = y; break; }
    }
    surfOut[ci] = top;
    groundOut[ci] = d[idx(lx, top, lz)];
  }

  // Ore veins
  const rng = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ seed) >>> 0);
  // `clamp` keeps every block of the vein inside ymin..ymax (mod ores); vanilla veins may wander.
  const vein = (id, count, ymin, ymax, len, clamp = false) => {
    for (let v = 0; v < count; v++) {
      let x = Math.floor(rng() * 16), y = ymin + Math.floor(rng() * (ymax - ymin)), z = Math.floor(rng() * 16);
      for (let k = 0; k < len; k++) {
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < H && (!clamp || (y >= ymin && y <= ymax))) {
          const i = idx(x, y, z);
          if (d[i] === B.STONE) d[i] = id;
        }
        const r = Math.floor(rng() * 6);
        if (r === 0) x++; else if (r === 1) x--; else if (r === 2) z++; else if (r === 3) z--; else if (r === 4) y++; else y--;
      }
    }
  };
  vein(B.COAL_ORE, 16, oreY(6), oreY(110), 7);
  vein(B.ORE, 4, oreY(4), oreY(34), 4);
  for (const o of extraOres) vein(o.block, o.count, oreY(o.minY), oreY(o.maxY), o.size, true);

  const blocks = new ColumnStore('block');
  for (let s = 0; s < H / SH; s++) blocks.fillSection(s, d.slice(s * SECTION_LEN, (s + 1) * SECTION_LEN));
  blocks.compact();
  return { blocks, surf: surfOut, ground: groundOut, biome: biomeOut };
}

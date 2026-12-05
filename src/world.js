// Chunked voxel world: 3D density terrain, biomes, caves, decoration,
// lighting hooks, flowing water, falling blocks and player edits.
import { Noise, hash3, mulberry32 } from './noise.js';
import {
  B, BLOCKS, SOLID, REPLACEABLE, isWater, waterLevel, flowId,
} from './blocks.js';
import { ColumnStore } from './sections.js';
import { CS, WH, SEA, NS, idx, ckey, GENERATED, POPULATED, LIT } from './consts.js';
import { LightEngine } from './light.js';

export { CS, WH, SEA, idx, GENERATED, POPULATED, LIT };

// Ore veins added by mods: { block, count, minY, maxY, size } (see modding.js).
export const EXTRA_ORES = [];
// Called for every newly populated chunk with a chunk-local editor (see modding.js).
export const GEN_HOOKS = [];

export const BIOME = { OCEAN: 0, PLAINS: 1, FOREST: 2, BIRCH: 3, TAIGA: 4, TUNDRA: 5, DESERT: 6, BADLANDS: 7, MOUNTAINS: 8 };
export const BIOME_NAMES = ['Ocean', 'Plains', 'Forest', 'Birch Forest', 'Taiga', 'Tundra', 'Desert', 'Badlands', 'Mountains'];

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Decoration chance tables per biome: [feature, chance per column]
const DECOR = {
  [BIOME.PLAINS]: [['oak', 0.002], ['flower_r', 0.012], ['flower_y', 0.012], ['grass', 0.18]],
  [BIOME.FOREST]: [['oak', 0.035], ['birch', 0.008], ['flower_y', 0.004], ['grass', 0.08]],
  [BIOME.BIRCH]: [['birch', 0.03], ['flower_r', 0.006], ['flower_y', 0.006], ['grass', 0.08]],
  [BIOME.TAIGA]: [['pine', 0.035], ['grass', 0.04]],
  [BIOME.TUNDRA]: [['pine', 0.003]],
  [BIOME.DESERT]: [['cactus', 0.006], ['deadbush', 0.008]],
  [BIOME.BADLANDS]: [['cactus', 0.002], ['deadbush', 0.012]],
  [BIOME.MOUNTAINS]: [['pine', 0.008], ['grass', 0.03]],
  [BIOME.OCEAN]: [],
};
const CLAY_BANDS = [B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_ORANGE, B.CLAY_BROWN, B.CLAY_ORANGE, B.CLAY_ORANGE, B.CLAY_CREAM, B.CLAY_BROWN];

const SECTION_LEN = 4096; // one 16x16x16 section

export class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.key = ckey(cx, cz);
    this.blocks = new ColumnStore('block');    // block ids (see blocks.js)
    this.lights = new ColumnStore('light', 0); // sky << 4 | block
    this.surf = new Int16Array(CS * CS);       // generated surface height
    this.ground = new Uint16Array(CS * CS);    // generated surface block
    this.biome = new Uint8Array(CS * CS);
    this.state = GENERATED;
    this.dirty = true;
    this.mesh = null;
  }
}

export class World {
  constructor(seed, mods = {}) {
    this.seed = seed >>> 0;
    this.noise = new Noise(this.seed);
    this.chunks = new Map();
    this.mods = new Map(); // "cx,cz" -> Map(localIndex -> blockId)
    for (const k in mods) this.mods.set(k, new Map(mods[k]));
    this.light = new LightEngine(this);
    this.waterQueue = new Set();
    this.fallQueue = new Set();
    this.waterTimer = 0;
    this.fallTimer = 0;
    this.onBlockBroken = null; // (x,y,z,id) for drops when the simulation breaks blocks
  }

  serializeMods() {
    const o = {};
    for (const [k, m] of this.mods) if (m.size) o[k] = [...m];
    return o;
  }

  getChunk(cx, cz) { return this.chunks.get(ckey(cx, cz)); }

  getBlock(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= WH) return B.AIR;
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    return c ? c.blocks.get(idx(x & 15, y, z & 15)) : B.AIR;
  }

  // Returns { sky, block } in 0..15
  getLight(x, y, z) {
    if (y >= WH) return { sky: 15, block: 0 };
    if (y < 0) return { sky: 0, block: 0 };
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    if (!c) return { sky: 15, block: 0 };
    const l = c.lights.get(idx(x & 15, y, z & 15));
    return { sky: l >> 4, block: l & 15 };
  }

  markDirty(c, lx, lz) {
    if (c.mesh) c.dirty = true;
    const xs = [0], zs = [0];
    if (lx === 0) xs.push(-1); else if (lx === CS - 1) xs.push(1);
    if (lz === 0) zs.push(-1); else if (lz === CS - 1) zs.push(1);
    for (const dx of xs) for (const dz of zs) {
      if (!dx && !dz) continue;
      const n = this.getChunk(c.cx + dx, c.cz + dz);
      if (n && n.mesh) n.dirty = true;
    }
  }

  // Player/simulation edit. Returns true if applied.
  setBlock(x, y, z, id) {
    if (y < 0 || y >= WH) return false;
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    if (!c || c.state < LIT) return false;
    const lx = x & 15, lz = z & 15;
    const i = idx(lx, y, lz);
    const old = c.blocks.get(i);
    if (old === id) return false;
    c.blocks.set(i, id);
    const mk = c.cx + ',' + c.cz;
    let m = this.mods.get(mk);
    if (!m) { m = new Map(); this.mods.set(mk, m); }
    m.set(i, id);
    this.light.onBlockChanged(x, y, z, old, id);
    c.dirty = true;
    this.markDirty(c, lx, lz);
    this.scheduleAround(x, y, z);
    return true;
  }

  scheduleAround(x, y, z) {
    const k = (a, b, c) => a + ',' + b + ',' + c;
    this.waterQueue.add(k(x, y, z));
    this.waterQueue.add(k(x + 1, y, z)); this.waterQueue.add(k(x - 1, y, z));
    this.waterQueue.add(k(x, y, z + 1)); this.waterQueue.add(k(x, y, z - 1));
    this.waterQueue.add(k(x, y + 1, z)); this.waterQueue.add(k(x, y - 1, z));
    this.fallQueue.add(k(x, y, z));
    this.fallQueue.add(k(x, y + 1, z));
    // Wall torches beside it may have lost their wall.
    this.fallQueue.add(k(x + 1, y, z)); this.fallQueue.add(k(x - 1, y, z));
    this.fallQueue.add(k(x, y, z + 1)); this.fallQueue.add(k(x, y, z - 1));
  }

  // ---------- Terrain ----------
  climate(x, z) {
    const n = this.noise;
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
    if (base > SEA + 45) base = SEA + 45 + (base - SEA - 45) * 0.6; // keep peaks under the height limit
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

  biomeAt(x, z) { return this.climate(x, z).biome; }

  generate(cx, cz) {
    const c = new Chunk(cx, cz);
    const d = new Uint16Array(CS * CS * WH); // filled here, loaded into the store at the end
    const n = this.noise;
    const x0 = cx * CS, z0 = cz * CS;

    // 3D detail noise on a coarse grid (4 x 8 x 4), trilinearly interpolated.
    const NY = WH / 8 + 1;
    const g3 = new Float32Array(5 * NY * 5);
    for (let gz = 0; gz < 5; gz++) for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < 5; gx++) {
      const wx = x0 + gx * 4, wy = gy * 8, wz = z0 + gz * 4;
      g3[(gz * NY + gy) * 5 + gx] = n.noise3(wx * 0.018, wy * 0.035, wz * 0.018) + 0.5 * n.noise3(wx * 0.04 + 50, wy * 0.07, wz * 0.04 - 50);
    }
    // Cave noise on a 4 x 4 x 4 grid.
    const CY = WH / 4 + 1;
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

    const solid = new Uint8Array(WH);
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const wx = x0 + lx, wz = z0 + lz;
      const ci = lz * CS + lx;
      const cl = this.climate(wx, wz);
      const biome = cl.biome;
      c.biome[ci] = biome;
      const cold = biome === BIOME.TUNDRA;

      // Density
      for (let y = 0; y < WH; y++) {
        const dens = cl.base - y + cl.amp * tri(g3, NY, lx, y, lz, 8) - Math.max(0, y - (WH - 28)) * 1.2;
        solid[y] = dens > 0 ? 1 : 0;
      }
      // Surface pass
      let depth = -1;
      for (let y = WH - 1; y >= 0; y--) {
        const i = idx(lx, y, lz);
        if (!solid[y]) {
          depth = -1;
          d[i] = y <= SEA ? (cold && y === SEA ? B.ICE : B.WATER) : B.AIR;
          continue;
        }
        depth++;
        const underwater = y < SEA && (y + 1 > WH - 1 || !solid[y + 1]);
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
      for (let y = WH - 1; y >= 0; y--) if (solid[y]) { surf = y; break; }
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
          if (y + 1 < WH && isWater(d[idx(lx, y + 1, lz)])) continue;
          d[i] = B.AIR;
        }
      }
      // Bedrock
      d[idx(lx, 0, lz)] = B.BEDROCK;
      if (hash3(wx, 1, wz, this.seed) < 0.6) d[idx(lx, 1, lz)] = B.BEDROCK;
      if (hash3(wx, 2, wz, this.seed) < 0.3) d[idx(lx, 2, lz)] = B.BEDROCK;
      // Record the final surface for decoration.
      let top = 0;
      for (let y = WH - 1; y > 0; y--) {
        const b = d[idx(lx, y, lz)];
        if (b !== B.AIR && !isWater(b)) { top = y; break; }
      }
      c.surf[ci] = top;
      c.ground[ci] = d[idx(lx, top, lz)];
    }

    // Ore veins
    const rng = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ this.seed) >>> 0);
    // `clamp` keeps every block of the vein inside ymin..ymax (mod ores); vanilla veins may wander.
    const vein = (id, count, ymin, ymax, len, clamp = false) => {
      for (let v = 0; v < count; v++) {
        let x = Math.floor(rng() * 16), y = ymin + Math.floor(rng() * (ymax - ymin)), z = Math.floor(rng() * 16);
        for (let k = 0; k < len; k++) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < WH && (!clamp || (y >= ymin && y <= ymax))) {
            const i = idx(x, y, z);
            if (d[i] === B.STONE) d[i] = id;
          }
          const r = Math.floor(rng() * 6);
          if (r === 0) x++; else if (r === 1) x--; else if (r === 2) z++; else if (r === 3) z--; else if (r === 4) y++; else y--;
        }
      }
    };
    vein(B.COAL_ORE, 16, 6, 110, 7);
    vein(B.ORE, 4, 4, 34, 4);
    for (const o of EXTRA_ORES) vein(o.block, o.count, o.minY, o.maxY, o.size, true);

    // Player edits
    const m = this.mods.get(cx + ',' + cz);
    if (m) for (const [i, id] of m) d[i] = id;

    for (let s = 0; s < NS; s++) c.blocks.fillSection(s, d.slice(s * SECTION_LEN, (s + 1) * SECTION_LEN));
    c.blocks.compact();

    this.chunks.set(c.key, c);
    // Canopies of already-populated neighbors that reach into this chunk.
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nb = this.getChunk(cx + dx, cz + dz);
      if (nb && nb.state >= POPULATED) this.populate(nb, c);
    }
    return c;
  }

  // Place a decoration block, never overwriting the player's edits.
  decor(wx, y, wz, id, trunk, only) {
    if (y <= 0 || y >= WH) return;
    const c = this.chunks.get(ckey(wx >> 4, wz >> 4));
    if (!c || (only && c !== only)) return;
    const i = idx(wx & 15, y, wz & 15);
    const m = this.mods.get(c.cx + ',' + c.cz);
    if (m && m.has(i)) return;
    const cur = c.blocks.get(i);
    if (cur === B.AIR || (trunk && (REPLACEABLE[cur] && !isWater(cur) || BLOCKS[cur].cutout))) c.blocks.set(i, id);
  }

  populate(c, only = null) {
    const seed = this.seed;
    const x0 = c.cx * CS, z0 = c.cz * CS;
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const ci = lz * CS + lx;
      const top = c.surf[ci];
      if (top < SEA || top >= WH - 14) continue;
      const wx = x0 + lx, wz = z0 + lz;
      const table = DECOR[c.biome[ci]];
      const ground = c.ground[ci];
      let r = hash3(wx, 0, wz, seed + 101);
      let feature = null;
      for (const [f, ch] of table) { if (r < ch) { feature = f; break; } r -= ch; }
      if (!feature) continue;
      const h = (k) => hash3(wx, k, wz, seed + 7);
      const grassy = ground === B.GRASS || ground === B.SNOW || ground === B.DIRT;
      const sandy = ground === B.SAND || ground === B.RED_SAND;
      const place = (dx, dy, dz, id, trunk) => this.decor(wx + dx, top + dy, wz + dz, id, trunk, only);
      if (feature === 'oak' && grassy) {
        const th = 4 + Math.floor(h(2) * 3);
        for (let y = 1; y <= th; y++) place(0, y, 0, B.LOG, true);
        for (let dy = th - 2; dy <= th + 1; dy++) {
          const rad = dy >= th ? 1 : 2;
          for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
            if (dx === 0 && dz === 0 && dy < th) continue;
            if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2 && hash3(wx + dx, dy, wz + dz, seed + 5) < 0.6) continue;
            if (dy === th + 1 && Math.abs(dx) + Math.abs(dz) === 2) continue;
            place(dx, dy, dz, B.LEAVES, false);
          }
        }
      } else if (feature === 'birch' && grassy) {
        const th = 5 + Math.floor(h(2) * 3);
        for (let y = 1; y <= th; y++) place(0, y, 0, B.BIRCH_LOG, true);
        for (let dy = th - 3; dy <= th + 1; dy++) {
          const rad = dy >= th ? 1 : 2;
          for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
            if (dx === 0 && dz === 0 && dy < th) continue;
            if (Math.abs(dx) === rad && Math.abs(dz) === rad && (rad === 1 || hash3(wx + dx, dy, wz + dz, seed + 6) < 0.7)) continue;
            place(dx, dy, dz, B.BIRCH_LEAVES, false);
          }
        }
      } else if (feature === 'pine' && grassy) {
        const th = 6 + Math.floor(h(2) * 5);
        for (let y = 1; y <= th; y++) place(0, y, 0, B.PINE_LOG, true);
        for (let dy = 3; dy <= th + 1; dy++) {
          const k = th + 1 - dy;
          const rad = k === 0 ? 0 : k <= 2 ? 1 : k % 2 === 0 ? 2 : 1;
          for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
            if (Math.abs(dx) + Math.abs(dz) > rad + (rad === 2 ? 1 : 0)) continue;
            if (dx === 0 && dz === 0 && dy <= th) continue;
            place(dx, dy, dz, B.PINE_LEAVES, false);
          }
        }
      } else if (feature === 'cactus' && sandy) {
        const ch = 1 + Math.floor(h(2) * 3);
        for (let y = 1; y <= ch; y++) place(0, y, 0, B.CACTUS, false);
      } else if (feature === 'deadbush' && sandy) place(0, 1, 0, B.DEAD_BUSH, false);
      else if (feature === 'grass' && ground === B.GRASS) place(0, 1, 0, B.TALL_GRASS, false);
      else if (feature === 'flower_r' && ground === B.GRASS) place(0, 1, 0, B.FLOWER_RED, false);
      else if (feature === 'flower_y' && ground === B.GRASS) place(0, 1, 0, B.FLOWER_YELLOW, false);
    }
    if (!only) {
      if (GEN_HOOKS.length) this.runGenHooks(c);
      c.state = POPULATED;
    }
  }

  // Lets mods decorate a chunk while it generates. Edits stay inside the chunk,
  // never touch the player's changes and are not saved: hooks must be deterministic.
  runGenHooks(c) {
    const m = this.mods.get(c.cx + ',' + c.cz);
    const inside = (x, y, z) => (x >> 4) === c.cx && (z >> 4) === c.cz && y >= 0 && y < WH;
    const ctx = {
      cx: c.cx, cz: c.cz, x0: c.cx * CS, z0: c.cz * CS,
      getBlock: (x, y, z) => (inside(x, y, z) ? c.blocks.get(idx(x & 15, y, z & 15)) : B.AIR),
      setBlock: (x, y, z, id) => {
        if (!inside(x, y, z) || y === 0) return false;
        const i = idx(x & 15, y, z & 15);
        if (m && m.has(i)) return false;
        c.blocks.set(i, id);
        return true;
      },
      topY: (x, z) => {
        if (!inside(x, 0, z)) return 0;
        for (let y = WH - 1; y > 0; y--) if (SOLID[c.blocks.get(idx(x & 15, y, z & 15))]) return y;
        return 0;
      },
      biome: (x, z) => (inside(x, 0, z) ? c.biome[(z & 15) * CS + (x & 15)] : 0),
      random: (x, y, z, salt = 0) => hash3(x, y, z, this.seed + 977 + (salt | 0)),
    };
    for (const h of GEN_HOOKS) h(ctx);
  }

  // Advance a chunk through the pipeline. Returns the chunk.
  ensure(cx, cz, state) {
    let c = this.getChunk(cx, cz);
    if (!c) c = this.generate(cx, cz);
    if (state >= POPULATED && c.state < POPULATED) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!this.getChunk(cx + dx, cz + dz)) this.generate(cx + dx, cz + dz);
      }
      this.populate(c);
    }
    if (state >= LIT && c.state < LIT) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) this.ensure(cx + dx, cz + dz, POPULATED);
      this.light.initChunk(c);
    }
    return c;
  }

  neighborsLit(cx, cz) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = this.getChunk(cx + dx, cz + dz);
      if (!c || c.state < LIT) return false;
    }
    return true;
  }

  topSolidY(x, z) {
    for (let y = WH - 1; y >= 0; y--) {
      const b = this.getBlock(x, y, z);
      if (SOLID[b]) return y;
    }
    return 0;
  }

  // ---------- Simulation: flowing water, falling blocks, unsupported plants ----------
  tick(dt) {
    this.fallTimer += dt;
    if (this.fallTimer >= 0.05) {
      this.fallTimer = 0;
      const q = [...this.fallQueue];
      this.fallQueue.clear();
      for (const k of q) {
        const [x, y, z] = k.split(',').map(Number);
        this.updateFall(x, y, z);
      }
    }
    this.waterTimer += dt;
    if (this.waterTimer >= 0.25) {
      this.waterTimer = 0;
      const q = [...this.waterQueue];
      this.waterQueue.clear();
      for (const k of q) {
        const [x, y, z] = k.split(',').map(Number);
        this.updateWater(x, y, z);
      }
    }
  }

  updateFall(x, y, z) {
    if (y <= 0 || y >= WH) return;
    const id = this.getBlock(x, y, z);
    const below = this.getBlock(x, y - 1, z);
    const def = BLOCKS[id];
    if (def.gravity && (REPLACEABLE[below] || below === B.AIR)) {
      if (!this.getChunk(x >> 4, z >> 4)) return;
      this.setBlock(x, y, z, B.AIR);
      this.setBlock(x, y - 1, z, id);
    } else if ((def.support && !SOLID[below]) || (def.attach && !SOLID[this.getBlock(x + def.attach[0], y, z + def.attach[1])])) {
      this.setBlock(x, y, z, B.AIR);
      if (this.onBlockBroken) this.onBlockBroken(x, y, z, id);
    }
  }

  // Level this cell should have from its neighbors (0 = dry).
  flowLevel(x, y, z) {
    if (isWater(this.getBlock(x, y + 1, z))) return 7;
    let best = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nid = this.getBlock(x + dx, y, z + dz);
      const l = waterLevel(nid);
      if (!l) continue;
      if (l < 8) {
        const under = this.getBlock(x + dx, y - 1, z + dz);
        if (!SOLID[under]) continue; // falling water doesn't spread sideways
      }
      best = Math.max(best, l - 1);
    }
    return best;
  }

  updateWater(x, y, z) {
    if (y <= 0 || y >= WH) return;
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c || c.state < LIT) return;
    const id = this.getBlock(x, y, z);
    if (id === B.WATER) {
      for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
        const n = this.getBlock(x + dx, y + dy, z + dz);
        if (REPLACEABLE[n] && !isWater(n)) this.waterQueue.add((x + dx) + ',' + (y + dy) + ',' + (z + dz));
      }
      return;
    }
    const cur = waterLevel(id);
    if (!cur && !REPLACEABLE[id]) return;
    const want = this.flowLevel(x, y, z);
    if (want === cur) return;
    if (want === 0 && !cur) return;
    if (!cur && id !== B.AIR && this.onBlockBroken) this.onBlockBroken(x, y, z, id); // washed away
    this.setBlock(x, y, z, want ? flowId(want) : B.AIR);
  }
}

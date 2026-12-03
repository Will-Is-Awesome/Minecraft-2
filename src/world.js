// Chunked voxel world: procedural terrain, caves, trees and player edits.
import { Noise, hash3 } from './noise.js';
import { B } from './blocks.js';

export const CS = 16;          // chunk size (x/z)
export const WH = 96;          // world height
export const WATER_LEVEL = 30;

export const idx = (x, y, z) => (y * CS + z) * CS + x;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.data = new Uint8Array(CS * CS * WH);
    this.dirty = true;   // needs (re)meshing
    this.mesh = null;    // GPU buffers, owned by the renderer
  }
}

export class World {
  constructor(seed, mods = {}) {
    this.seed = seed >>> 0;
    this.noise = new Noise(this.seed);
    this.chunks = new Map();
    this.mods = new Map(); // chunkKey -> Map(localIndex -> blockId)
    for (const k in mods) this.mods.set(k, new Map(mods[k]));
  }

  serializeMods() {
    const o = {};
    for (const [k, m] of this.mods) if (m.size) o[k] = [...m];
    return o;
  }

  getChunk(cx, cz) {
    return this.chunks.get(cx + ',' + cz);
  }

  getBlock(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= WH) return B.AIR;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    const c = this.chunks.get(cx + ',' + cz);
    if (!c) return B.AIR;
    return c.data[idx(x - cx * CS, y, z - cz * CS)];
  }

  // Sets a block and returns the loaded chunks whose meshes are affected.
  setBlock(x, y, z, id) {
    if (y < 0 || y >= WH) return [];
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    const key = cx + ',' + cz;
    const c = this.chunks.get(key);
    if (!c) return [];
    const lx = x - cx * CS, lz = z - cz * CS;
    const i = idx(lx, y, lz);
    c.data[i] = id;
    let m = this.mods.get(key);
    if (!m) { m = new Map(); this.mods.set(key, m); }
    m.set(i, id);

    const xs = [0], zs = [0];
    if (lx === 0) xs.push(-1);
    if (lx === CS - 1) xs.push(1);
    if (lz === 0) zs.push(-1);
    if (lz === CS - 1) zs.push(1);
    const out = [];
    for (const dx of xs) for (const dz of zs) {
      const n = this.getChunk(cx + dx, cz + dz);
      if (n) { n.dirty = true; out.push(n); }
    }
    return out;
  }

  terrainInfo(x, z) {
    const n = this.noise;
    const cont = n.fbm2(x * 0.0025, z * 0.0025, 4);
    const detail = n.fbm2(x * 0.02 + 500, z * 0.02 - 300, 3);
    let ridge = 1 - Math.abs(n.noise2(x * 0.006 + 1000, z * 0.006 + 1000));
    ridge *= ridge;
    const mountain = smoothstep(0.05, 0.45, cont);
    let h = 33 + cont * 16 + detail * 4 + ridge * mountain * 40;
    h = Math.floor(Math.min(WH - 10, Math.max(3, h)));
    const desert = n.noise2(x * 0.0018 - 700, z * 0.0018 + 900) > 0.35;
    return { h, desert };
  }

  caveAt(x, y, z) {
    if (y < 3) return false;
    const n = this.noise;
    const a = n.noise3(x * 0.045, y * 0.07, z * 0.045);
    if (a * a > 0.012) return false;
    const b = n.noise3(x * 0.045 + 71.3, y * 0.07 + 19.1, z * 0.045 - 40.7);
    return a * a + b * b < 0.012;
  }

  generate(cx, cz) {
    const c = new Chunk(cx, cz);
    const d = c.data;
    const x0 = cx * CS, z0 = cz * CS;
    const seed = this.seed;

    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const wx = x0 + lx, wz = z0 + lz;
      const { h, desert } = this.terrainInfo(wx, wz);
      const top = Math.max(h, WATER_LEVEL);
      const beach = h <= WATER_LEVEL + 1;
      for (let y = 0; y <= top; y++) {
        let id;
        if (y === 0) id = B.BEDROCK;
        else if (y < h - 3) id = B.STONE;
        else if (y < h) id = desert || beach ? B.SAND : B.DIRT;
        else if (y === h) {
          if (h < WATER_LEVEL - 5) id = B.GRAVEL;
          else if (beach || desert) id = B.SAND;
          else if (h >= 67) id = B.SNOW;
          else id = B.GRASS;
        } else id = B.WATER;
        d[idx(lx, y, lz)] = id;
      }
      // Caves (only under dry land so oceans don't drain into them)
      if (h > WATER_LEVEL + 2) {
        for (let y = 3; y <= h; y++) if (this.caveAt(wx, y, wz)) d[idx(lx, y, lz)] = B.AIR;
      }
      // Ores
      for (let y = 1; y < Math.min(h - 4, 48); y++) {
        const i = idx(lx, y, lz);
        if (d[i] === B.STONE && hash3(wx, y, wz, seed) < 0.008) d[i] = B.ORE;
      }
    }

    // Trees and cacti (look a few blocks outside the chunk so canopies cross borders)
    const place = (wx, y, wz, id, overwrite) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx < 0 || lz < 0 || lx >= CS || lz >= CS || y < 0 || y >= WH) return;
      const i = idx(lx, y, lz);
      if (overwrite || d[i] === B.AIR) d[i] = id;
    };
    const M = 3;
    for (let wz = z0 - M; wz < z0 + CS + M; wz++) for (let wx = x0 - M; wx < x0 + CS + M; wx++) {
      const r = hash3(wx, 1, wz, seed);
      if (r > 0.035) continue;
      const forest = this.noise.noise2(wx * 0.012 + 300, wz * 0.012 - 200);
      const chance = 0.004 + 0.03 * Math.max(0, forest);
      if (r >= chance) continue;
      const { h, desert } = this.terrainInfo(wx, wz);
      if (h <= WATER_LEVEL + 1 || h >= 66) continue;
      if (h > WATER_LEVEL + 2 && this.caveAt(wx, h, wz)) continue;
      if (desert) {
        if (r < chance * 0.5) {
          const ch = 2 + Math.floor(hash3(wx, 2, wz, seed) * 2);
          for (let y = 1; y <= ch; y++) place(wx, h + y, wz, B.CACTUS, true);
        }
        continue;
      }
      const th = 4 + Math.floor(hash3(wx, 2, wz, seed) * 3);
      for (let y = 1; y <= th; y++) place(wx, h + y, wz, B.LOG, true);
      for (let dy = th - 2; dy <= th + 1; dy++) {
        const rad = dy >= th ? 1 : 2;
        for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
          if (dx === 0 && dz === 0 && dy < th) continue;
          if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2 && hash3(wx + dx, dy, wz + dz, seed + 5) < 0.6) continue;
          if (dy === th + 1 && Math.abs(dx) + Math.abs(dz) === 2) continue;
          place(wx + dx, h + dy, wz + dz, B.LEAVES, false);
        }
      }
    }

    const m = this.mods.get(cx + ',' + cz);
    if (m) for (const [i, id] of m) d[i] = id;

    this.chunks.set(cx + ',' + cz, c);
    return c;
  }

  neighborsReady(cx, cz) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!this.chunks.has((cx + dx) + ',' + (cz + dz))) return false;
    }
    return true;
  }

  topSolidY(x, z) {
    for (let y = WH - 1; y >= 0; y--) {
      const b = this.getBlock(x, y, z);
      if (b !== B.AIR && b !== B.WATER) return y;
    }
    return 0;
  }
}

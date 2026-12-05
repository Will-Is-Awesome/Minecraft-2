// Chunked voxel world: chunks of generated terrain (see gen.js), decoration,
// lighting hooks, flowing water, falling blocks and player edits.
import { Noise, hash3 } from './noise.js';
import {
  B, BLOCKS, SOLID, REPLACEABLE, isWater, waterLevel, flowId,
} from './blocks.js';
import { ColumnStore } from './sections.js';
import { CS, WH, SEA, NS, ALL_SECTIONS, idx, ckey, GENERATED, POPULATED, LIT } from './consts.js';
import { LightEngine } from './light.js';
import { generateColumn } from './gen.js';
import { BIOME, BIOME_NAMES, BIOMES, SURFACE_BIOME_KEYS } from './biomes.js';
import { Terrain } from './terrain.js';
import { normalizeGen } from './gensettings.js';

export { CS, WH, SEA, idx, GENERATED, POPULATED, LIT, BIOME, BIOME_NAMES };

// Ore veins added by mods: { block, count, minY, maxY, size } (see modding.js).
export const EXTRA_ORES = [];
// Called for every newly populated chunk with a chunk-local editor (see modding.js).
export const GEN_HOOKS = [];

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

// A column is kept while within this many chunks of the player beyond the render
// distance. Meshing a chunk needs its 3x3 lit, lighting a column its 3x3
// populated, populating its 3x3 generated: columns up to 3 chunks away on each
// axis, 3 * sqrt(2) = 4.24 chunks diagonally. Rounded up so nothing a visible
// chunk needs is dropped and generated again.
export const KEEP_MARGIN = 5;
export const keepDistance = (renderDist) => renderDist + KEEP_MARGIN;

const COMPACT_EVERY = 10000; // ms between compactions of one edited chunk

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
    this.grassTint = new Uint16Array(CS * CS); // per column, RGB565
    this.leafTint = new Uint16Array(CS * CS);
    this.state = GENERATED;
    this.meshes = new Array(NS).fill(null); // per section: renderer parts, or null
    this.dirty = ALL_SECTIONS;               // bit s set: section s needs a rebuild
    this.versions = new Uint32Array(NS);     // per section: bumped whenever it is dirtied
    this.edited = 0;                         // dirty bits caused by block edits (meshed first)
    this.meshed = false;                     // every section built at least once
    this.meshJobs = 0;                       // mesh jobs in the worker pool
    this.uncompacted = false;                // edited since the stores were last compacted
    this.compactedAt = 0;                    // performance.now() of the last compaction
  }
}

export class World {
  // settings: the world's generation settings (normalised here; see gensettings.js).
  constructor(seed, mods = {}, settings) {
    this.seed = seed >>> 0;
    this.settings = normalizeGen(settings, SURFACE_BIOME_KEYS);
    this.sea = this.settings.sea;
    this.terrain = new Terrain(this.seed, this.settings);
    this.noise = new Noise(this.seed); // for the sky (clouds)
    this.chunks = new Map();
    this.mods = new Map(); // "cx,cz" -> Map(localIndex -> blockId)
    for (const k in mods) this.mods.set(k, new Map(mods[k]));
    this.light = new LightEngine(this);
    this.waterQueue = new Set();
    this.fallQueue = new Set();
    this.waterTimer = 0;
    this.fallTimer = 0;
    this.onBlockBroken = null; // (x,y,z,id) for drops when the simulation breaks blocks
    this.pool = null;          // WorkerPool for generation; none: generate inline
    this.generating = new Set(); // keys of columns being generated in the pool
    this.genFailures = new Map(); // key -> failed pool jobs for that column
    this.wanted = () => true;  // (cx, cz): is a column still worth keeping when it arrives?
    this.onWork = null;        // (t0, t1): main-thread time spent on chunk loading work
    this.editing = false;      // inside setBlock: dirtied sections count as edits
  }

  attachPool(pool) { this.pool = pool; }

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

  // A cell changed: rebuild its section, and the sections and chunks whose
  // meshes read it as their border.
  markDirty(c, lx, y, lz) {
    const s = y >> 4, ly = y & 15;
    let bits = 2 ** s;
    if (ly === 0 && s > 0) bits += 2 ** (s - 1);
    else if (ly === 15 && s < NS - 1) bits += 2 ** (s + 1);
    this.dirtySections(c, bits);
    const xs = [0], zs = [0];
    if (lx === 0) xs.push(-1); else if (lx === CS - 1) xs.push(1);
    if (lz === 0) zs.push(-1); else if (lz === CS - 1) zs.push(1);
    for (const dx of xs) for (const dz of zs) {
      if (!dx && !dz) continue;
      const n = this.getChunk(c.cx + dx, c.cz + dz);
      if (n) this.dirtySections(n, bits);
    }
  }

  dirtySections(c, bits) {
    c.dirty = (c.dirty | bits) >>> 0;
    if (this.editing) { c.edited = (c.edited | bits) >>> 0; c.uncompacted = true; }
    for (let b = bits >>> 0; b;) { const s = 31 - Math.clz32(b); c.versions[s]++; b = (b ^ 2 ** s) >>> 0; }
  }

  // Re-encodes the sections of edited chunks, each chunk at most once every
  // COMPACT_EVERY ms, so a burst of edits does not repack on every block.
  compactEdited(now) {
    for (const c of this.chunks.values()) {
      if (!c.uncompacted || c.state < LIT || now - c.compactedAt < COMPACT_EVERY) continue;
      c.blocks.compact();
      c.lights.compact();
      c.uncompacted = false;
      c.compactedAt = now;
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
    this.editing = true;
    try {
      this.light.onBlockChanged(x, y, z, old, id);
      this.markDirty(c, lx, y, lz);
    } finally { this.editing = false; }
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
  // { height, biome, temp, hum, river, amp, island } of a column (see terrain.js).
  climate(x, z) { return this.terrain.sample(x, z); }

  biomeAt(x, z) { return this.terrain.biomeAt(x, z); }

  generate(cx, cz) {
    return this.addColumn(cx, cz, generateColumn(this.seed, cx, cz, EXTRA_ORES, this.settings));
  }

  // Starts generating a column in the pool unless it exists or is on its way.
  // Without a working pool it is generated now.
  request(cx, cz) {
    const key = ckey(cx, cz);
    if (this.chunks.has(key) || this.generating.has(key)) return;
    if (!this.pool || this.pool.inline) { this.generate(cx, cz); return; }
    // Failed twice already (the second time while out of range): don't ask the pool again.
    if (this.genFailures.get(key) >= 2) { this.genFailures.delete(key); this.generate(cx, cz); return; }
    this.generating.add(key);
    this.pool.run('gen', { cx, cz }).then((r) => {
      this.generating.delete(key);
      if (this.chunks.has(key) || !this.wanted(cx, cz)) return;
      const t0 = performance.now();
      this.addColumn(cx, cz, {
        blocks: ColumnStore.fromTransfer(r.blocks), surf: r.surf, ground: r.ground, biome: r.biome, grassTint: r.grassTint, leafTint: r.leafTint,
      });
      if (this.onWork) this.onWork(t0, performance.now());
    }, (e) => {
      this.generating.delete(key);
      if (e.name === 'Disposed') return;
      // A column whose job failed twice is generated here instead of being asked for every frame.
      const fails = (this.genFailures.get(key) || 0) + 1;
      this.genFailures.set(key, fails);
      if (fails === 1) console.warn('Chunk generation failed', e);
      else if (fails === 2 && !this.chunks.has(key) && this.wanted(cx, cz)) {
        console.warn(`Chunk ${cx},${cz} failed twice in the worker pool; generating it on the main thread`);
        this.generate(cx, cz);
        this.genFailures.delete(key);
      }
    });
  }

  // A generated column becomes a chunk: player edits applied, neighbours' canopies added.
  addColumn(cx, cz, col) {
    const c = new Chunk(cx, cz);
    c.blocks = col.blocks;
    c.surf = col.surf;
    c.ground = col.ground;
    c.biome = col.biome;
    c.grassTint = col.grassTint;
    c.leafTint = col.leafTint;

    // Player edits
    const m = this.mods.get(cx + ',' + cz);
    if (m && m.size) {
      for (const [i, id] of m) c.blocks.set(i, id);
      c.blocks.compact();
    }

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
    const seed = this.seed, sea = this.sea;
    const x0 = c.cx * CS, z0 = c.cz * CS;
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const ci = lz * CS + lx;
      const top = c.surf[ci];
      if (top < sea || top >= WH - 14) continue;
      const wx = x0 + lx, wz = z0 + lz;
      const table = DECOR[c.biome[ci]] || BIOMES[c.biome[ci]].decor; // new biomes: their table, old trees only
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
        for (let y = (c.blocks.top + 1) * 16 - 1; y > 0; y--) if (SOLID[c.blocks.get(idx(x & 15, y, z & 15))]) return y;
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

  // Moves a column toward LIT without blocking: requests missing columns,
  // populates when a column and its 8 neighbours exist and lights when all 9
  // are populated. Does at most one populate or light per call. True once LIT.
  advance(cx, cz) {
    const c = this.getChunk(cx, cz);
    if (c && c.state >= LIT) return true;
    let ready = true;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const n = this.getChunk(cx + dx, cz + dz);
      if (n && n.state >= POPULATED) continue;
      ready = false;
      const t0 = performance.now();
      if (this.tryPopulate(cx + dx, cz + dz)) {
        if (this.onWork) this.onWork(t0, performance.now());
        return false;
      }
    }
    if (!ready) return false;
    const t0 = performance.now();
    this.light.initChunk(c);
    if (this.onWork) this.onWork(t0, performance.now());
    return true;
  }

  // Populates a column if it and its 8 neighbours exist, requesting the missing
  // ones. Returns true if it was populated now.
  tryPopulate(cx, cz) {
    let all = true;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (this.getChunk(cx + dx, cz + dz)) continue;
      // Keep the pool's queue short so the nearest columns come first.
      if (this.pool && !this.pool.inline && this.generating.size >= 2 * this.pool.size) { all = false; continue; }
      this.request(cx + dx, cz + dz);
      if (!this.getChunk(cx + dx, cz + dz)) all = false;
    }
    if (!all) return false;
    this.populate(this.getChunk(cx, cz));
    return true;
  }

  neighborsLit(cx, cz) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = this.getChunk(cx + dx, cz + dz);
      if (!c || c.state < LIT) return false;
    }
    return true;
  }

  topSolidY(x, z) {
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    if (!c) return 0;
    for (let y = (c.blocks.top + 1) * 16 - 1; y >= 0; y--) {
      if (SOLID[c.blocks.get(idx(x & 15, y, z & 15))]) return y;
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

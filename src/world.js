// Chunked voxel world: chunks of generated terrain (see gen.js), decoration,
// lighting hooks, flowing water, falling blocks and player edits.
import { Noise, hash3 } from './noise.js';
import {
  B, BLOCKS, SOLID, REPLACEABLE, isWater, waterLevel, flowId, isLava, lavaLevel, lavaFlowId, solidFace, faceOf, isFluid, hangsFrom,
  SAPLING_BLOCKS, LIGHT_OP, BOXES,
} from './blocks.js';
import { doorStands, otherHalf, isOtherHalf } from './doors.js';
import { isFarmland } from './farming.js'; // also sets the farmland and crop blocks' onRandomTick
import { WOODS } from './content.js';
import { ColumnStore } from './sections.js';
import { CS, WH, SEA, NS, ALL_SECTIONS, idx, ckey, GENERATED, POPULATED, LIT } from './consts.js';
import { LightEngine } from './light.js';
import { generateColumn } from './gen.js';
import { BIOME, BIOME_NAMES, BIOMES, SURFACE_BIOME_KEYS } from './biomes.js';
import { Terrain } from './terrain.js';
import { normalizeGen } from './gensettings.js';
import { FEATURES, STRUCTURES, TREES, SAPLING_TREES, structureAt, pickFeature, decorRank } from './features.js';
import { BlockData } from './blockdata.js';
import { RuinPlan } from './ruins/plan.js';
import { rollLoot } from './ruins/loot.js';

export { CS, WH, SEA, idx, GENERATED, POPULATED, LIT, BIOME, BIOME_NAMES };

// Ore veins added by mods: { block, count, minY, maxY, size, deep } (see modding.js); deep (1.4): the
// block placed instead where the vein replaces Deepstone, or 0.
export const EXTRA_ORES = [];
// Called for every newly populated chunk with a chunk-local editor (see modding.js).
export const GEN_HOOKS = [];

// A column is kept while within this many chunks of the player beyond the render
// distance. Meshing a chunk needs its 3x3 lit, lighting a column its 3x3
// populated, populating its 3x3 generated: columns up to 3 chunks away on each
// axis, 3 * sqrt(2) = 4.24 chunks diagonally. Rounded up so nothing a visible
// chunk needs is dropped and generated again.
export const KEEP_MARGIN = 5;
export const keepDistance = (renderDist) => renderDist + KEEP_MARGIN;

const COMPACT_EVERY = 10000; // ms between compactions of one edited chunk
// A structure claims the cells of its columns from FOUNDATION below its anchor's top to
// CLAIM_UP above it: only the structure writes there (see structuresOf).
const FOUNDATION = 8, CLAIM_UP = 14;
const RUIN_UP = 6; // a ruin claims this far above the highest cell of each of its columns
// What a structure's foundation stops on: solid ground, not plants, leaves, logs or water.
const NEIGHBORS6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const isGround = (id) => SOLID[id] === 1 && !REPLACEABLE[id] && !BLOCKS[id].cutout && !isWater(id);

// Random ticks (growth): every RANDOM_TICK seconds, RANDOM_PICKS cells of each section of every
// lit chunk within RANDOM_REACH chunks of the player get their block's onRandomTick.
export const RANDOM_TICK = 0.05, RANDOM_PICKS = 3, RANDOM_REACH = 6;
// Saplings: a random tick in light >= SAPLING_LIGHT on soil advances a hidden stage with chance
// SAPLING_CHANCE; the SAPLING_STAGES-th advance grows the tree. A cell is picked every
// 4096 / 3 ticks on average (68 s), so a tree takes 3 * 68 / 0.7 = about 290 s.
export const SAPLING_LIGHT = 9, SAPLING_CHANCE = 0.7, SAPLING_STAGES = 3;
const SAPLING_SOIL = new Set([B.GRASS, B.DIRT, B.COARSE_DIRT, B.MUD, B.MOSS]);
const SAND_KINDS = new Set([B.SAND, B.RED_SAND, B.BLACK_SAND]);
const SAPLING_IDS = new Set(SAPLING_BLOCKS);
// What a growing tree may replace: air and plants (saplings among them), never fluids.
const growsInto = (id) => id === B.AIR || (REPLACEABLE[id] === 1 && !isFluid(id) && BLOCKS[id].shape === 'cross');
for (const w of WOODS) {
  const id = B[`${w.key}_SAPLING`];
  BLOCKS[id].onRandomTick = (world, x, y, z, rnd) => world.tickSapling(x, y, z, w.key, rnd);
}

export class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.key = ckey(cx, cz);
    this.blocks = new ColumnStore('block');    // block ids (see blocks.js)
    this.lights = new ColumnStore('light', 0); // sky << 4 | block
    this.surf = new Int16Array(CS * CS);       // generated surface height
    this.land = new Int16Array(CS * CS);       // generated ground height under any sky island
    this.ground = new Uint16Array(CS * CS);    // generated surface block
    this.biome = new Uint8Array(CS * CS);
    this.grassTint = new Uint16Array(CS * CS); // per column, RGB565
    this.leafTint = new Uint16Array(CS * CS);
    this.state = GENERATED;
    this.meshes = new Array(NS).fill(null); // per section: the renderer's record of its mesh, or null
    this.gpu = null;                         // the renderer's buffers for the whole chunk
    this.gpuDirty = 0;                       // when a section mesh last changed and awaits upload, or 0
    this.dirty = ALL_SECTIONS;               // bit s set: section s needs a rebuild
    this.versions = new Uint32Array(NS);     // per section: bumped whenever it is dirtied
    this.edited = 0;                         // dirty bits caused by block edits (meshed first)
    this.meshed = false;                     // every section built at least once
    this.meshJobs = 0;                       // mesh jobs in the worker pool
    this.uncompacted = false;                // edited since the stores were last compacted
    this.compactedAt = 0;                    // performance.now() of the last compaction
    this.anchors = null;                     // decoration anchors, worked out when first needed
    this.structs = null;                     // structures and their claims (see World.structuresOf)
  }
}

export class World {
  // settings: the world's generation settings (normalised here; see gensettings.js).
  // tiles: furnace and chest contents as saved (see blockdata.js); older saves have none.
  // ruins: what the save says about its ruins (see ruins/guard.js).
  constructor(seed, mods = {}, settings, tiles, ruins = { v: 1 }) {
    this.seed = seed >>> 0;
    this.settings = normalizeGen(settings, SURFACE_BIOME_KEYS);
    this.sea = this.settings.sea;
    this.terrain = new Terrain(this.seed, this.settings);
    this.noise = new Noise(this.seed); // for the sky (clouds)
    this.ruinInfo = ruins;
    this.ruins = new RuinPlan(this.seed, this.settings, this.terrain, ruins);
    this.chunks = new Map();
    this.mods = new Map(); // "cx,cz" -> Map(localIndex -> blockId)
    for (const k in mods) this.mods.set(k, new Map(mods[k]));
    // Contents of furnaces and chests. A saved entry is kept only where the saved edits put a
    // block with that kind of data (every block holding data is recorded as an edit: see dataAt).
    // A block of a mod not loaded this session keeps its entry as saved, for when the mod is back
    // (mod API 1.4); 'memory' is kept for any mod block.
    this.data = new BlockData(tiles, (x, y, z, type) => {
      if (y < 0 || y >= WH) return false;
      const id = this.mods.get((x >> 4) + ',' + (z >> 4))?.get(idx(x & 15, y, z & 15));
      if (id === undefined) return false;
      if (id !== B.AIR && BLOCKS[id] === BLOCKS[B.AIR]) return 'raw';
      return type === 'memory' ? !!BLOCKS[id]?.mod : BLOCKS[id]?.data === type;
    });
    this.onDataRemoved = null; // (x,y,z,stacks): a furnace or chest went; hand back what it held
    this.light = new LightEngine(this);
    this.waterQueue = new Set();
    this.fallQueue = new Set();
    this.waterTimer = 0;
    this.lavaQueue = new Set();
    this.lavaTimer = 0;
    this.fallTimer = 0;
    this.randomTimer = 0;
    this.saplingStages = new Map(); // "x,y,z" -> hidden growth stage of a sapling (saved: see serializeGrowth)
    this.onBlockBroken = null; // (x,y,z,id) for drops when the simulation breaks blocks
    this.pool = null;          // WorkerPool for generation; none: generate inline
    this.generating = new Set(); // keys of columns being generated in the pool
    this.genFailures = new Map(); // key -> failed pool jobs for that column
    this.wanted = () => true;  // (cx, cz): is a column still worth keeping when it arrives?
    this.onWork = null;        // (t0, t1): main-thread time spent on chunk loading work
    this.editing = false;      // inside setBlock: dirtied sections count as edits
    this.editedSince = new Set(); // chunk keys whose edits changed since the last save in parts
    this.onSet = null;         // (x, y, z, id): a block changed (a server tells its players)
  }

  attachPool(pool) { this.pool = pool; }

  serializeMods() {
    const o = {};
    for (const [k, m] of this.mods) if (m.size) o[k] = [...m];
    return o;
  }

  /** The saplings' hidden growth stages, { "x,y,z": stage }, saved as save.growth. */
  serializeGrowth() { return Object.fromEntries(this.saplingStages); }

  /**
   * Sapling stages from a save (save.growth; older saves have none). An entry is kept only where
   * the saved edits hold a sapling and the stage is a whole number from 1 to SAPLING_STAGES - 1.
   */
  loadGrowth(saved) {
    if (!saved || typeof saved !== 'object') return;
    for (const [k, stage] of Object.entries(saved)) {
      if (!Number.isInteger(stage) || stage < 1 || stage > SAPLING_STAGES - 1) continue;
      const p = k.split(',').map(Number);
      if (p.length !== 3 || !p.every(Number.isInteger)) continue;
      const [x, y, z] = p;
      if (y < 0 || y >= WH) continue;
      const id = this.mods.get((x >> 4) + ',' + (z >> 4))?.get(idx(x & 15, y, z & 15));
      if (SAPLING_IDS.has(id)) this.saplingStages.set(x + ',' + y + ',' + z, stage);
    }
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

  /**
   * The light to draw something in this cell with (dropped items, creatures, particles): its own,
   * or for a shaped block that blocks light (a slab, stairs, a closed door or trapdoor), whose
   * cell is dark, the brightest of the six cells beside it, as the mesher lights its faces.
   */
  shownLight(x, y, z) {
    const own = this.getLight(x, y, z);
    const id = this.getBlock(x, y, z);
    if (LIGHT_OP[id] < 15 || !BOXES[id]) return own;
    let sky = 0, block = 0;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const l = this.getLight(x + dx, y + dy, z + dz);
      if (l.sky > sky) sky = l.sky;
      if (l.block > block) block = l.block;
    }
    return { sky, block };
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
    // A ruin's chest broken before anyone looked inside still held its loot.
    if (BLOCKS[old].data === 'chest' && BLOCKS[id].data !== 'chest') this.dataAt(x, y, z);
    c.blocks.set(i, id);
    if (this.saplingStages.size && BLOCKS[old].onRandomTick) this.saplingStages.delete(x + ',' + y + ',' + z);
    const mk = c.cx + ',' + c.cz;
    let m = this.mods.get(mk);
    if (!m) { m = new Map(); this.mods.set(mk, m); }
    m.set(i, id);
    this.editedSince.add(mk);
    this.editing = true;
    try {
      this.light.onBlockChanged(x, y, z, old, id);
      this.markDirty(c, lx, y, lz);
    } finally { this.editing = false; }
    this.scheduleAround(x, y, z);
    this.data.forgetKept(x, y, z);
    if (this.onSet) this.onSet(x, y, z, id);
    // A mod's memory for a block (mod API 1.4) stays only while it changes between its own forms
    // (facings, lit and unlit, pillar axes: one `family`).
    const held = this.data.get(x, y, z);
    if (held && held.mem !== undefined && (BLOCKS[old].family ?? old) !== (BLOCKS[id].family ?? id)) {
      if (held.type === 'memory') this.data.remove(x, y, z);
      else delete held.mem;
    }
    // A furnace or chest replaced by anything but its own kind (another facing, lit or unlit)
    // hands back its contents.
    const had = BLOCKS[old].data;
    if (had && BLOCKS[id].data !== had) {
      const stacks = this.data.remove(x, y, z);
      if (stacks.length && this.onDataRemoved) this.onDataRemoved(x, y, z, stacks);
    }
    return true;
  }

  // The contents of the furnace or chest at a position, made empty on first use; undefined for
  // other blocks and unloaded chunks. The cell is recorded as an edit (a furnace or chest placed
  // by generation is not one yet), so generation never writes over it and the save keeps it.
  // A ruin's chest gets its loot here, the first time it is touched; as an edit it never refills.
  dataAt(x, y, z) {
    if (y < 0 || y >= WH) return undefined;
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    if (!c || c.state < LIT) return undefined;
    const i = idx(x & 15, y, z & 15);
    const id = c.blocks.get(i);
    const type = BLOCKS[id].data;
    if (!type) return undefined;
    const level = type === 'chest' && !this.mods.get(c.cx + ',' + c.cz)?.has(i) ? this.ruins.chestAt(x, y, z) : 0;
    this.recordEdit(c, i, id);
    const d = this.data.ensure(x, y, z, type);
    if (level) { let n = 0; d.slots = rollLoot(level, () => hash3(x, y * 512 + n++, z, this.seed + 8111)); }
    return d;
  }

  // The entry that can hold a mod's memory for the block at a position (mod API 1.4): its furnace or
  // chest data, else a 'memory' entry, made when `create`; undefined for unloaded chunks and for
  // anything but a mod's block.
  memoryAt(x, y, z, create) {
    if (y < 0 || y >= WH) return undefined;
    const c = this.chunks.get(ckey(x >> 4, z >> 4));
    if (!c || c.state < LIT) return undefined;
    const i = idx(x & 15, y, z & 15);
    const id = c.blocks.get(i);
    if (!BLOCKS[id].mod) return undefined;
    if (BLOCKS[id].data) return this.dataAt(x, y, z);
    const d = this.data.get(x, y, z);
    if (d || !create) return d;
    this.recordEdit(c, i, id);
    return this.data.ensure(x, y, z, 'memory');
  }

  // A cell holding data is recorded as an edit, so generation never writes over it and the save keeps it.
  recordEdit(c, i, id) {
    const mk = c.cx + ',' + c.cz;
    let m = this.mods.get(mk);
    if (!m) { m = new Map(); this.mods.set(mk, m); }
    m.set(i, id);
    this.editedSince.add(mk);
  }

  // Steps the furnaces in loaded chunks (every frame the game is not paused).
  tickFurnaces(dt) { this.data.tickFurnaces(dt, this); }

  scheduleAround(x, y, z) {
    const k = (a, b, c) => a + ',' + b + ',' + c;
    this.waterQueue.add(k(x, y, z));
    this.waterQueue.add(k(x + 1, y, z)); this.waterQueue.add(k(x - 1, y, z));
    this.waterQueue.add(k(x, y, z + 1)); this.waterQueue.add(k(x, y, z - 1));
    this.waterQueue.add(k(x, y + 1, z)); this.waterQueue.add(k(x, y - 1, z));
    this.lavaQueue.add(k(x, y, z));
    this.lavaQueue.add(k(x + 1, y, z)); this.lavaQueue.add(k(x - 1, y, z));
    this.lavaQueue.add(k(x, y, z + 1)); this.lavaQueue.add(k(x, y, z - 1));
    this.lavaQueue.add(k(x, y + 1, z)); this.lavaQueue.add(k(x, y - 1, z));
    this.fallQueue.add(k(x, y, z));
    this.fallQueue.add(k(x, y + 1, z));
    // Hanging vines may have lost their hold, and a door's lower half its upper half.
    const under = BLOCKS[this.getBlock(x, y - 1, z)];
    if (under.hang || under.door) this.fallQueue.add(k(x, y - 1, z));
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
        blocks: ColumnStore.fromTransfer(r.blocks), surf: r.surf, land: r.land, ground: r.ground, biome: r.biome, grassTint: r.grassTint, leafTint: r.leafTint,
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
    c.land = col.land;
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

  // Place a decoration block, never overwriting the player's edits. Overlaps resolve by
  // block rank (see decorRank in features.js), so the result does not depend on the order
  // in which features or chunks are decorated. Nothing but a structure writes inside a
  // structure's claim (see structuresOf). `trunk` is kept for callers; the rank decides.
  decor(wx, y, wz, id, trunk, only) {
    if (y < 1 || y > WH - 2) return;
    const c = this.chunks.get(ckey(wx >> 4, wz >> 4));
    if (!c || (only && c !== only)) return;
    const ci = (wz & 15) * CS + (wx & 15);
    const st = this.structuresOf(c);
    if (y >= st.lo[ci] && y <= st.hi[ci]) return;
    const i = idx(wx & 15, y, wz & 15);
    const m = this.mods.get(c.cx + ',' + c.cz);
    if (m && m.has(i)) return;
    if (decorRank(id) > decorRank(c.blocks.get(i))) c.blocks.set(i, id);
  }

  // Generated surface height of a loaded column, or null.
  surfAt(wx, wz) {
    const c = this.chunks.get(ckey(wx >> 4, wz >> 4));
    return c ? c.surf[(wz & 15) * CS + (wx & 15)] : null;
  }

  // The structures anchored in a chunk ([{ name, ci }]), the columns they take, and their
  // claims: per column, the cells lo..hi that only the structure may write. Depends only on
  // the chunk's own generated columns, so it is the same whenever it is worked out.
  structuresOf(c) {
    if (c.structs) return c.structs;
    const seed = this.seed, sea = this.sea, s = this.settings;
    const x0 = c.cx * CS, z0 = c.cz * CS;
    const list = [], taken = new Uint8Array(CS * CS);
    const lo = new Int16Array(CS * CS).fill(WH), hi = new Int16Array(CS * CS).fill(-1);
    // Ruins first: nothing else is anchored in their columns or writes near them.
    const ruins = this.ruins.touching(c.cx, c.cz);
    for (const p of ruins) for (const [ci, [y0, y1]] of this.ruins.build(p).columns.get(c.key) ?? []) {
      taken[ci] = 1; lo[ci] = Math.min(lo[ci], y0 - p.kind.deep); hi[ci] = Math.max(hi[ci], y1 + RUIN_UP);
    }
    if (s.structures) {
      for (let ci = 0; ci < CS * CS; ci++) {
        const wx = x0 + (ci & 15), wz = z0 + (ci >> 4);
        const name = structureAt(hash3(wx, 3, wz, seed + 211), c.biome[ci], ci & 15, ci >> 4, s.treeDensity, this.ruinInfo.old === true);
        if (!name) continue;
        const f = FEATURES[name], top = c.surf[ci];
        const h = (k) => hash3(wx, k, wz, seed + 7);
        if (top < sea || !f.on(c.ground[ci]) || !this.footFits(c, f, ci, h, taken)) continue;
        for (const [dx, dz] of f.foot(h)) {
          const n = ci + dz * CS + dx;
          taken[n] = 1; lo[n] = top - FOUNDATION; hi[n] = top + CLAIM_UP;
        }
        list.push({ name, ci });
      }
    }
    c.structs = { list, taken, lo, hi, ruins };
    return c.structs;
  }

  // Does a footprinted feature anchored at column ci fit: every foot column in the chunk,
  // not taken, above the sea and within the feature's tolerance of the anchor's top.
  footFits(c, f, ci, h, taken) {
    if (!f.foot) return true;
    const top = c.surf[ci], lx = ci & 15, lz = ci >> 4;
    for (const [dx, dz] of f.foot(h)) {
      const x = lx + dx, z = lz + dz;
      if (x < 0 || x >= CS || z < 0 || z >= CS) return false;
      const n = z * CS + x, t = c.surf[n];
      if (taken[n] || t < this.sea || t < top - f.tol[0] || t > top + f.tol[1]) return false;
      if (f.footGround && !f.on(c.ground[n])) return false;
    }
    return true;
  }

  // The features anchored in a chunk: [{ name, ci }], structures first. Depends only on
  // the chunk's own generated columns (and, for reeds, whether a neighbouring column is
  // under water), so it is the same whenever it is worked out. Cached on the chunk.
  anchorsOf(c) {
    if (c.anchors) return c.anchors;
    const seed = this.seed, sea = this.sea, s = this.settings;
    const x0 = c.cx * CS, z0 = c.cz * CS;
    const st = this.structuresOf(c);
    const out = [...st.list];
    let complete = true; // false if a neighbour needed for the reed test is not loaded: not cached
    for (let ci = 0; ci < CS * CS; ci++) {
      if (st.taken[ci]) continue;
      const wx = x0 + (ci & 15), wz = z0 + (ci >> 4);
      const name = pickFeature(BIOMES[c.biome[ci]].decor, hash3(wx, 0, wz, seed + 101), s.treeDensity);
      if (!name) continue;
      const f = FEATURES[name], top = c.surf[ci];
      if (!f.on(c.ground[ci])) continue;
      if ((TREES.has(name) || name === 'cactus') && st.ruins.some((p) => wx >= p.x0 && wx <= p.x1 && wz >= p.z0 && wz <= p.z1)) continue; // no trunk crowds a ruin
      if (f.water === 'reef') { if (sea - top < 2) continue; } else if (f.water === 'shallow') { if (sea - top > 2) continue; } else if (f.water === 'shore') {
        if (top !== sea) continue;
        let wet = false;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = this.surfAt(wx + dx, wz + dz); if (t === null) complete = false; else if (t < sea) wet = true; }
        if (!wet) continue;
      } else if (top < sea) continue;
      if (f.foot && !this.footFits(c, f, ci, (k) => hash3(wx, k, wz, seed + 7), st.taken)) continue;
      out.push({ name, ci });
    }
    if (complete) c.anchors = out;
    return out;
  }

  // Writes a structure (only ever into its own chunk, inside its claim): its blocks replace
  // whatever was generated there, and each column's lowest block reaches down to solid
  // ground, so walls never stand on air. Player edits are kept.
  placeStructure(c, wx, wz, top, buf) {
    const m = this.mods.get(c.cx + ',' + c.cz);
    const st = this.structuresOf(c);
    const low = new Map();
    for (let i = 0; i < buf.length; i += 5) {
      const x = wx + buf[i], y = top + 1 + buf[i + 1], z = wz + buf[i + 2], id = buf[i + 3];
      if (y < 1 || y > WH - 2 || (x >> 4) !== c.cx || (z >> 4) !== c.cz) continue;
      const k = (z & 15) * CS + (x & 15);
      const li = idx(x & 15, y, z & 15);
      if (!(m && m.has(li))) c.blocks.set(li, id);
      const l = low.get(k);
      if (l === undefined || y < l[0]) low.set(k, [y, id]);
    }
    for (const [k, [y0, id]] of low) {
      const lx = k & 15, lz = k >> 4;
      for (let y = y0 - 1; y >= Math.max(1, st.lo[k]); y--) {
        const li = idx(lx, y, lz);
        if ((m && m.has(li)) || isGround(c.blocks.get(li))) break;
        c.blocks.set(li, id);
      }
    }
  }

  // Writes the part of every ruin that lies in a chunk, and under it a footing down to solid
  // ground. Player edits are kept.
  placeRuins(c) {
    const m = this.mods.get(c.cx + ',' + c.cz);
    for (const p of this.structuresOf(c).ruins) {
      const b = this.ruins.build(p), cells = b.chunks.get(c.key);
      if (!cells) continue;
      for (let i = 0; i < cells.length; i += 4) {
        const y = cells[i + 1], li = idx(cells[i] & 15, y, cells[i + 2] & 15);
        if (y < 1 || y > WH - 2 || (m && m.has(li))) continue;
        c.blocks.set(li, cells[i + 3]);
      }
      for (const [ci, [, , foot, id]] of b.columns.get(c.key)) {
        if (foot === null) continue;
        for (let y = foot - 1; y >= Math.max(1, foot - p.kind.deep); y--) {
          const li = idx(ci & 15, y, ci >> 4);
          if ((m && m.has(li)) || isGround(c.blocks.get(li))) break;
          c.blocks.set(li, id);
        }
      }
    }
  }

  // Decorates a chunk: every feature anchored in it, written into it and its neighbours.
  // With `only`, writes only into that chunk (a neighbour arriving after `c` was decorated).
  populate(c, only = null) {
    const seed = this.seed, sea = this.sea;
    const x0 = c.cx * CS, z0 = c.cz * CS;
    const buf = [];
    for (const { name, ci } of this.anchorsOf(c)) {
      const f = FEATURES[name];
      const structure = STRUCTURES.has(name);
      if (only && structure) continue; // structures stay inside their own chunk
      const wx = x0 + (ci & 15), wz = z0 + (ci >> 4);
      if (only) {
        const ox = only.cx * CS, oz = only.cz * CS;
        if (Math.max(ox - wx, wx - ox - 15, oz - wz, wz - oz - 15) > f.reach) continue;
      }
      const top = c.surf[ci], biome = c.biome[ci];
      buf.length = 0;
      let hi = 0;
      f.build((dx, dy, dz, id, trunk) => { buf.push(dx, dy, dz, id, trunk ? 1 : 0); if (dy > hi) hi = dy; },
        (k) => hash3(wx, k, wz, seed + 7), { sea, top, biome });
      if (top + 1 + hi > WH - 2) continue; // does not fit under the top of the world: skipped whole
      if (structure) { this.placeStructure(c, wx, wz, top, buf); continue; }
      for (let i = 0; i < buf.length; i += 5) this.decor(wx + buf[i], top + 1 + buf[i + 1], wz + buf[i + 2], buf[i + 3], buf[i + 4] === 1, only);
    }
    if (!only) {
      this.placeRuins(c);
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
      cx: c.cx, cz: c.cz, x0: c.cx * CS, z0: c.cz * CS, height: WH, seaLevel: this.sea,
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

  // ---------- Simulation: flowing water and lava, falling blocks, unsupported plants ----------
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
    this.lavaTimer += dt;
    if (this.lavaTimer >= 0.75) {
      this.lavaTimer = 0;
      const q = [...this.lavaQueue];
      this.lavaQueue.clear();
      for (const k of q) {
        const [x, y, z] = k.split(',').map(Number);
        this.updateLava(x, y, z);
      }
    }
  }

  // ---------- Random ticks: saplings grow ----------
  // Called every frame; each RANDOM_TICK seconds ticks the lit chunks within RANDOM_REACH of
  // chunk (cx, cz). rnd: the random source (the game passes Math.random; growth is play, not
  // generation). A long frame runs at most 4 ticks; the rest is dropped.
  randomTicks(dt, cx, cz, rnd = Math.random) { this.randomTicksAt(dt, [[cx, cz]], rnd); }

  /** Random ticks around several chunks (each player's): a chunk near two of them ticks once a step. */
  randomTicksAt(dt, centers, rnd = Math.random) {
    this.randomTimer += dt;
    let n = 0;
    while (this.randomTimer >= RANDOM_TICK - 1e-9 && n < 4) {
      this.randomTimer -= RANDOM_TICK;
      n++;
      const done = centers.length > 1 ? new Set() : null;
      for (const [cx, cz] of centers) {
        for (let dz = -RANDOM_REACH; dz <= RANDOM_REACH; dz++) for (let dx = -RANDOM_REACH; dx <= RANDOM_REACH; dx++) {
          const c = this.getChunk(cx + dx, cz + dz);
          if (!c || c.state < LIT) continue;
          if (done) { if (done.has(c)) continue; done.add(c); }
          this.randomTickChunk(c, rnd);
        }
      }
    }
    if (this.randomTimer >= RANDOM_TICK) this.randomTimer = 0;
  }

  // RANDOM_PICKS random cells in each section that may hold a block with onRandomTick.
  randomTickChunk(c, rnd) {
    const x0 = c.cx * CS, z0 = c.cz * CS;
    for (let s = 0; s <= c.blocks.top; s++) {
      const u = c.blocks.uniform(s);
      if (u !== null && !BLOCKS[u].onRandomTick) continue;
      for (let k = 0; k < RANDOM_PICKS; k++) {
        const l = Math.floor(rnd() * 4096) & 4095;
        const id = c.blocks.get(s * 4096 + l);
        const tick = BLOCKS[id].onRandomTick;
        if (tick) tick(this, x0 + (l & 15), s * 16 + (l >> 8), z0 + ((l >> 4) & 15), rnd);
      }
    }
  }

  // Can a sapling of this species grow on the block below it?
  saplingSoil(x, y, z, species) {
    const g = this.getBlock(x, y - 1, z);
    if (species === 'PALM') return SAPLING_SOIL.has(g) || SAND_KINDS.has(g);
    if (species === 'MANGROVE') {
      if (g === B.MUD) return true;
      if (!SAPLING_SOIL.has(g) && !SAND_KINDS.has(g) && g !== B.CLAY) return false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (isWater(this.getBlock(x + dx, y - 1, z + dz)) || isWater(this.getBlock(x + dx, y, z + dz))) return true;
      }
      return false;
    }
    return SAPLING_SOIL.has(g);
  }

  // A random tick on a sapling: in light and on soil it advances; the last stage grows the tree.
  tickSapling(x, y, z, species, rnd) {
    const l = this.getLight(x, y + 1, z);
    if (Math.max(l.sky, l.block) < SAPLING_LIGHT || !this.saplingSoil(x, y, z, species)) return;
    if (rnd() >= SAPLING_CHANCE) return;
    const k = x + ',' + y + ',' + z;
    const stage = (this.saplingStages.get(k) || 0) + 1;
    if (stage < SAPLING_STAGES) { this.saplingStages.set(k, stage); return; }
    // Blocked: it stays a sapling at its last stage and tries again on its next advance.
    if (!this.growTree(x, y, z, SAPLING_TREES[species], rnd)) this.saplingStages.set(k, SAPLING_STAGES - 1);
  }

  // Grows the tree feature `name` with its trunk's foot at (x, y, z), written with setBlock (so it
  // is saved and meshed as an edit). Uses the writer generation uses; overlaps inside the tree
  // resolve by decoration rank. Replaces only air and plants; a trunk cell at or above the foot
  // that is anything else (or outside the lit world) blocks the whole tree. Returns true if grown.
  growTree(x, y, z, name, rnd = Math.random) {
    const f = FEATURES[name];
    const salt = Math.floor(rnd() * 2147483647);
    const c0 = this.getChunk(x >> 4, z >> 4);
    const biome = c0 ? c0.biome[(z & 15) * CS + (x & 15)] : 0;
    const cells = new Map();
    let blocked = false;
    f.build((dx, dy, dz, id, trunk) => {
      const wx = x + dx, wy = y + dy, wz = z + dz;
      const ck = this.getChunk(wx >> 4, wz >> 4);
      const free = wy >= 1 && wy <= WH - 2 && ck && ck.state >= LIT && growsInto(this.getBlock(wx, wy, wz));
      if (!free) { if (trunk && dy >= 0) blocked = true; return; }
      const key = wx + ',' + wy + ',' + wz, had = cells.get(key);
      if (had === undefined || decorRank(id) > decorRank(had[3])) cells.set(key, [wx, wy, wz, id]);
    }, (k) => hash3(x, k, z, salt), { sea: this.sea, top: y - 1, biome });
    if (blocked) return false;
    for (const [wx, wy, wz, id] of cells.values()) this.setBlock(wx, wy, wz, id);
    return true;
  }

  // Does the wall a block hangs on (a wall torch, a ladder: attach = [dx, dz] points at it) hold it
  // up? While the chunk holding the wall is not loaded (state < LIT) it is taken to: the wall
  // cannot be seen, so the block is left alone until it can.
  holds(x, y, z, [dx, dz]) {
    const wx = x + dx, wz = z + dz, c = this.getChunk(wx >> 4, wz >> 4);
    if (!c || c.state < LIT) return true;
    return solidFace(this.getBlock(wx, y, wz), faceOf([-dx, 0, -dz]));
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
    } else if ((def.support && !solidFace(below, 2)) || (def.crop && !isFarmland(below)) || (def.hang && !hangsFrom(this.getBlock(x, y + 1, z)))
      || (def.attach && !this.holds(x, y, z, def.attach))) {
      this.setBlock(x, y, z, B.AIR);
      if (this.onBlockBroken) this.onBlockBroken(x, y, z, id);
    } else if (def.door && !doorStands(this, x, y, z, id)) {
      // A door half that is not whole goes, and its other half with it if it is still there: each
      // is reported, and only a lower half drops the door, so one door drops however it went.
      this.setBlock(x, y, z, B.AIR);
      if (this.onBlockBroken) this.onBlockBroken(x, y, z, id);
      const [ox, oy, oz] = otherHalf(def, x, y, z), oid = this.getBlock(ox, oy, oz);
      if (isOtherHalf(oid, def)) {
        this.setBlock(ox, oy, oz, B.AIR);
        if (this.onBlockBroken) this.onBlockBroken(ox, oy, oz, oid);
      }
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
    if (isLava(id)) { this.hardenLava(x, y, z, id); return; } // water never flows into lava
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

  // Lava touching water hardens: flowing lava into Basalt, a source into Emberglass; the water
  // stays. Checked whenever either queue updates the lava cell, so the result depends only on
  // the blocks present. Returns true if it hardened.
  hardenLava(x, y, z, id) {
    for (const [dx, dy, dz] of NEIGHBORS6) {
      if (!isWater(this.getBlock(x + dx, y + dy, z + dz))) continue;
      this.setBlock(x, y, z, id === B.LAVA ? B.EMBERGLASS : B.BASALT);
      return true;
    }
    return false;
  }

  // Lava level this cell should have from its neighbours (0 = none): as water, but a source is
  // level 4, so lava reaches 3 blocks on flat ground.
  lavaFlowLevel(x, y, z) {
    if (isLava(this.getBlock(x, y + 1, z))) return 3;
    let best = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const l = lavaLevel(this.getBlock(x + dx, y, z + dz));
      if (!l) continue;
      if (l < 4 && !SOLID[this.getBlock(x + dx, y - 1, z + dz)]) continue; // falling lava doesn't spread sideways
      best = Math.max(best, l - 1);
    }
    return best;
  }

  updateLava(x, y, z) {
    if (y <= 0 || y >= WH) return;
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c || c.state < LIT) return;
    const id = this.getBlock(x, y, z);
    if (isLava(id) && this.hardenLava(x, y, z, id)) return;
    if (id === B.LAVA) {
      for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
        const n = this.getBlock(x + dx, y + dy, z + dz);
        if (REPLACEABLE[n] && !isWater(n) && !isLava(n)) this.lavaQueue.add((x + dx) + ',' + (y + dy) + ',' + (z + dz));
      }
      return;
    }
    const cur = lavaLevel(id);
    if (!cur && (!REPLACEABLE[id] || isWater(id))) return; // lava never flows into water
    const want = this.lavaFlowLevel(x, y, z);
    if (want === cur) return;
    if (want === 0 && !cur) return;
    // Plants in its way burn: no drops.
    this.setBlock(x, y, z, want ? lavaFlowId(want) : B.AIR);
  }
}

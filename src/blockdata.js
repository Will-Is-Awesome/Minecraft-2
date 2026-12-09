// What furnaces and chests hold, kept per block position, and the furnace's smelting.
// World owns one BlockData (world.data); world.setBlock hands back the contents of a furnace or
// chest that goes, and world.tickFurnaces steps the furnaces every frame the game is not paused.
import { LIT, ckey } from './consts.js';
import { litFurnace } from './blocks.js';
import { stackLimit, loadStack } from './items.js';
import { SMELTS, smeltResult, fuelTime, fuelReturn, SMELT_SECONDS } from './recipes.js';

export const CHEST_SLOTS = 27;
// 'memory' (mod API 1.4): a mod block that holds only what its mod keeps for it (`mem`). A furnace
// or chest entry may carry `mem` too.
const TYPES = new Set(['furnace', 'chest', 'memory']);

/** The most game time one stepFurnace call works through (longer steps are cut to this). */
export const MAX_FURNACE_STEP = 600;

// What an input smelts into, per input id, so a frame's smelting allocates nothing. Rebuilt if SMELTS grows.
const smeltCache = new Map();
let smeltCount = SMELTS.length;
/** What one of an item smelts into, as { id, n, max } (max: the output's stack limit), or null. Cached. */
export function smeltOf(id) {
  if (smeltCount !== SMELTS.length) { smeltCache.clear(); smeltCount = SMELTS.length; }
  let r = smeltCache.get(id);
  if (r === undefined) {
    const s = smeltResult(id);
    r = s ? { id: s[0], n: s[1], max: stackLimit(s[0]) } : null;
    smeltCache.set(id, r);
  }
  return r;
}

/** Can the furnace's input smelt now, with room in the output for the result? */
function canSmelt(f) {
  if (!f.input) return null;
  const r = smeltOf(f.input.id);
  if (!r) return null;
  const o = f.output;
  if (o && (o.id !== r.id || o.count + r.n > r.max)) return null;
  return r;
}

// Lights the next fuel item if the furnace is not burning and the fuel burns at all. A fuel that
// returns a container (a Lava Bucket) lights only from a stack of one, and the fuel slot then
// holds the container (one Iron Bucket), so it is neither lost nor doubled.
function light(f) {
  if (f.burn > 0 || !f.fuel) return;
  const t = fuelTime(f.fuel.id);
  if (!(t > 0)) return;
  const back = fuelReturn(f.fuel.id);
  if (back !== null) {
    if (f.fuel.count !== 1) return;
    f.burn = f.burnMax = t;
    f.fuel = { id: back, count: 1 };
    return;
  }
  f.burn = f.burnMax = t;
  if (--f.fuel.count <= 0) f.fuel = null;
}

// One step of at most 1 s. When the fuel runs out with smelting still to do, the next fuel item
// lights in the same step and takes the rest of it, so the furnace stays lit across fuel items.
function stepOnce(f, dt) {
  let r = canSmelt(f);
  if (r) light(f);
  if (!(f.burn > 0)) { f.cook = 0; return; }
  for (;;) {
    const t = Math.min(dt, f.burn); // the burning part of this step
    f.burn = Math.max(0, f.burn - dt);
    dt -= t;
    if (r) {
      f.cook += t;
      if (f.cook >= SMELT_SECONDS - 1e-9) {
        f.cook = 0;
        if (--f.input.count <= 0) f.input = null;
        if (f.output) f.output.count += r.n;
        else f.output = { id: r.id, count: r.n };
      }
    } else f.cook = 0;
    if (f.burn > 0) return;
    // Out of fuel: light the next item only if there is something to smelt into room in the output.
    r = canSmelt(f);
    if (!r) return;
    light(f);
    if (!(f.burn > 0) || !(dt > 0)) return;
  }
}

/**
 * Advances a furnace by dt seconds (in steps of at most 1 s, and at most MAX_FURNACE_STEP in
 * all). Returns whether it is burning. A dt that is not a finite number of at least 0 does
 * nothing. Fuel is lit only when the input can smelt into the output; progress is lost when it stops.
 */
export function stepFurnace(f, dt) {
  if (typeof dt !== 'number' || !(dt >= 0) || dt === Infinity) return f.burn > 0;
  if (dt > MAX_FURNACE_STEP) dt = MAX_FURNACE_STEP;
  while (dt > 1e-9) {
    const s = dt > 1 ? 1 : dt;
    stepOnce(f, s);
    dt -= s;
  }
  return f.burn > 0;
}

const newData = (type) => (type === 'furnace'
  ? { type, input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0 }
  : type === 'memory' ? { type } : { type, slots: new Array(CHEST_SLOTS).fill(null) });

const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

// Saved data made safe: unknown items dropped, missing or broken fields reset.
function loadData(v) {
  if (!v || typeof v !== 'object' || !TYPES.has(v.type)) return null;
  const d = newData(v.type);
  if (d.type === 'furnace') {
    d.input = loadStack(v.input); d.fuel = loadStack(v.fuel); d.output = loadStack(v.output);
    d.burn = num(v.burn); d.burnMax = num(v.burnMax); d.cook = num(v.cook);
  } else if (d.type === 'chest' && Array.isArray(v.slots)) {
    for (let i = 0; i < CHEST_SLOTS && i < v.slots.length; i++) d.slots[i] = loadStack(v.slots[i]);
  }
  if (v.mem !== undefined && v.mem !== null) d.mem = v.mem;
  else if (d.type === 'memory') return null;
  return d;
}

const copy = (s) => (s ? { ...s } : null);

export class BlockData {
  /**
   * saved: what serialize() returned, or nothing. keep(x, y, z, type), if given, says whether the
   * block at that position (as saved) holds that type of data; entries it rejects are dropped. It
   * may answer 'raw' (a block of a mod not loaded this session): the entry is kept as saved, untouched,
   * and saved again, so it is back when the mod is (mod API 1.4).
   */
  constructor(saved, keep) {
    this.map = new Map();  // "x,y,z" -> data
    this.furnaces = [];    // { key, x, y, z, ck, d }: the furnaces, for ticking without a scan
    this.kept = new Map(); // "x,y,z" -> a saved entry kept as it was (see keep)
    if (!saved || typeof saved !== 'object') return;
    for (const k of Object.keys(saved)) {
      const p = k.split(',');
      if (p.length !== 3) continue;
      const [x, y, z] = p.map(Number);
      if (![x, y, z].every(Number.isInteger) || `${x},${y},${z}` !== k) continue;
      const v = saved[k];
      if (!v || typeof v !== 'object') continue;
      const verdict = keep ? keep(x, y, z, v.type) : true;
      if (verdict === 'raw') { this.kept.set(k, v); continue; }
      const d = loadData(v);
      if (!d || !verdict) continue;
      this.put(x, y, z, d);
    }
  }

  /** Forgets a kept entry (its position was edited). */
  forgetKept(x, y, z) { if (this.kept.size) this.kept.delete(`${x},${y},${z}`); }

  put(x, y, z, d) {
    const key = `${x},${y},${z}`;
    if (this.map.has(key)) this.remove(x, y, z);
    this.map.set(key, d);
    if (d.type === 'furnace') this.furnaces.push({ key, x, y, z, ck: ckey(x >> 4, z >> 4), d });
    return d;
  }

  /** The data at a position, or undefined. */
  get(x, y, z) { return this.map.get(`${x},${y},${z}`); }

  /** The data at a position, made empty if there is none of that type. */
  ensure(x, y, z, type) {
    const d = this.get(x, y, z);
    if (d && d.type === type) return d;
    return this.put(x, y, z, newData(type));
  }

  /** Forgets the data at a position; returns the stacks it held. */
  remove(x, y, z) {
    const key = `${x},${y},${z}`;
    const d = this.map.get(key);
    if (!d) return [];
    this.map.delete(key);
    if (d.type === 'furnace') {
      const i = this.furnaces.findIndex((e) => e.key === key);
      const last = this.furnaces.pop();
      if (i >= 0 && i < this.furnaces.length) this.furnaces[i] = last;
      return [d.input, d.fuel, d.output].filter(Boolean);
    }
    return d.type === 'chest' ? d.slots.filter(Boolean) : [];
  }

  /**
   * A plain object for the save: { "x,y,z": data }. Empty chests and idle, empty furnaces are left
   * out unless they hold a mod's memory; kept entries are written back as they were.
   */
  serialize() {
    const o = {};
    for (const [k, v] of this.kept) o[k] = v;
    for (const [k, d] of this.map) {
      const hasMem = d.mem !== undefined;
      if (d.type === 'memory') { if (hasMem) o[k] = { type: d.type, mem: d.mem }; continue; }
      if (!hasMem && (d.type === 'furnace' ? !d.input && !d.fuel && !d.output && !(d.burn > 0) && !(d.cook > 0) : d.slots.every((s) => !s))) continue;
      o[k] = d.type === 'furnace'
        ? { type: d.type, input: copy(d.input), fuel: copy(d.fuel), output: copy(d.output), burn: d.burn, burnMax: d.burnMax, cook: d.cook }
        : { type: d.type, slots: d.slots.map(copy) };
      if (hasMem) o[k].mem = d.mem;
    }
    return o;
  }

  /**
   * Steps every furnace in a loaded chunk; a furnace that lights or goes out swaps its block.
   * Returns how many furnaces were stepped.
   */
  tickFurnaces(dt, world) {
    const list = this.furnaces;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const c = world.chunks.get(e.ck);
      if (!c || c.state < LIT) continue;
      n++;
      const lit = stepFurnace(e.d, dt);
      const id = world.getBlock(e.x, e.y, e.z);
      const want = litFurnace(id, lit);
      if (want !== id) world.setBlock(e.x, e.y, e.z, want);
    }
    return n;
  }
}

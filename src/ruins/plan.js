// Where ruins stand. Each kind of ruin has a grid of its own over the world; a cell of the grid
// holds at most one, at a spot chosen by the seed, where the biome and the lie of the land suit it.
// Everything is worked out from the seed, the settings and the terrain sampler, never from loaded
// chunks: a chunk asks which ruins touch it and writes its own cells of them, in any order. Pure.
import { hash3 } from '../noise.js';
import { B, BLOCKS } from '../blocks.js';
import { ckey } from '../consts.js';
import { Ground } from './ground.js';
import { Kit } from './kit.js';
import { SURFACE } from './surface.js';

/** Every kind of ruin, the rarest first: where two would overlap, the earlier one stands. */
export const RUINS = Object.freeze([...SURFACE]);
/** In a world from before 2.7, a ruin keeps this many chunks away from every guarded chunk. */
export const GUARD_CHUNKS = 4;
const TRIES = 10;     // spots looked at in a grid cell
const APART = 6;      // free blocks between two ruins
const BUILT_MAX = 48; // ruins kept drawn

// The block a foundation is made of under a block: slabs and stairs stand on their whole block.
const footing = (id) => (BLOCKS[id].slabs || BLOCKS[id].stairs ? BLOCKS[id].base : id);

export class RuinPlan {
  static kinds = RUINS;
  /** ruins: what the save says ({ old, guard }: see guard.js). */
  constructor(seed, settings, terrain, ruins = {}) {
    this.seed = seed >>> 0;
    this.on = settings.structures && !settings.flat;
    this.sea = settings.sea;
    this.terrain = terrain;
    this.ground = new Ground(this.seed, settings, terrain);
    this.guard = new Set();
    for (let i = 0; i + 1 < (ruins.guard?.length ?? 0); i += 2) this.guard.add(ckey(ruins.guard[i], ruins.guard[i + 1]));
    this.cells = new Map(); // "kind,gx,gz" -> placement or null
    this.built = new Map(); // placement -> what build() returned, the oldest first
  }

  // The ruin of a kind in a cell of its grid, or null.
  cell(k, gx, gz) {
    const key = k + ',' + gx + ',' + gz;
    let p = this.cells.get(key);
    if (p === undefined) { p = this.choose(k, gx, gz); this.cells.set(key, p); }
    return p;
  }

  choose(k, gx, gz) {
    const kind = RUINS[k], salt = this.seed + 7001 + k * 97, size = kind.every;
    if (hash3(gx, 0, gz, salt) >= kind.chance) return null;
    for (let t = 0; t < TRIES; t++) {
      const x = gx * size + Math.floor(hash3(gx, 3 * t + 1, gz, salt) * size), z = gz * size + Math.floor(hash3(gx, 3 * t + 2, gz, salt) * size);
      const turn = Math.floor(hash3(gx, 3 * t + 3, gz, salt) * 4);
      const p = this.fit(k, x, z, turn);
      if (p) return p;
    }
    return null;
  }

  // The ruin of kind k standing with its middle at (x, z), or null where it does not suit.
  fit(k, x, z, turn) {
    const kind = RUINS[k];
    let faces = turn;
    const biome = this.terrain.biomeAt(x, z);
    if (!kind.biomes.has(biome)) return null;
    const top = this.ground.at(x, z);
    if (top < this.sea + (kind.above ?? 1)) return null;
    // Half sizes of what it covers, turned; `foot` of it must lie flat enough (tol) and dry.
    const [hx, hz] = turn & 1 ? [kind.half[1], kind.half[0]] : kind.half;
    const [fx, fz] = turn & 1 ? [kind.foot[1], kind.foot[0]] : kind.foot;
    const tops = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const px = x + Math.round(i * fx / 2), pz = z + Math.round(j * fz / 2), y = this.ground.at(px, pz);
      if (y < this.sea || y - top > kind.tol || top - y > kind.tol) return null;
      tops.push(y);
    }
    tops.sort((a, b) => a - b);
    if (tops[tops.length - 1] - tops[0] > kind.tol) return null;
    if (this.terrain.sample(x, z).island) return null; // in the shadow of a sky island
    const y = tops[tops.length >> 1] + 1;
    // The front looks the way the ground is nearest to its floor, not into a hillside.
    let best = Infinity;
    for (const way of kind.half[0] === kind.half[1] && kind.foot[0] === kind.foot[1] ? [0, 1, 2, 3] : [0, 2]) {
      const t = (turn + way) & 3, [dx, dz] = Kit.turnXZ(0, -kind.foot[1] - 4, t), off = this.ground.at(x + dx, z + dz) + 1 - y;
      const cost = off > 0 ? 2 * off : -off; // a step down is better than a step up
      if (cost < best) { best = cost; faces = t; }
    }
    const p = { kind, k, x, y, z, turn: faces, biome, x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
    if (this.guarded(p)) return null;
    for (let o = 0; o < k; o++) if (this.inBox(o, p.x0 - APART, p.z0 - APART, p.x1 + APART, p.z1 + APART).length) return null;
    return p;
  }

  guarded(p) {
    if (!this.guard.size) return false;
    for (let cx = (p.x0 >> 4) - GUARD_CHUNKS; cx <= (p.x1 >> 4) + GUARD_CHUNKS; cx++) {
      for (let cz = (p.z0 >> 4) - GUARD_CHUNKS; cz <= (p.z1 >> 4) + GUARD_CHUNKS; cz++) if (this.guard.has(ckey(cx, cz))) return true;
    }
    return false;
  }

  // The ruins of kind k whose box meets the given one.
  inBox(k, x0, z0, x1, z1) {
    const { every: size, half } = RUINS[k], r = Math.max(half[0], half[1]), out = [];
    for (let gx = Math.floor((x0 - r) / size); gx <= Math.floor((x1 + r) / size); gx++) {
      for (let gz = Math.floor((z0 - r) / size); gz <= Math.floor((z1 + r) / size); gz++) {
        const p = this.cell(k, gx, gz);
        if (p && p.x0 <= x1 && p.x1 >= x0 && p.z0 <= z1 && p.z1 >= z0) out.push(p);
      }
    }
    return out;
  }

  /** The ruins that may write into chunk (cx, cz). */
  touching(cx, cz) {
    if (!this.on) return [];
    const x0 = cx * 16, z0 = cz * 16, out = [];
    for (let k = 0; k < RUINS.length; k++) out.push(...this.inBox(k, x0, z0, x0 + 15, z0 + 15));
    return out;
  }

  /** The ruin whose ground a column lies in, or null. */
  at(x, z) { return this.touching(x >> 4, z >> 4).find((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) ?? null; }

  /**
   * A ruin drawn: { chunks: Map(ckey -> [x, y, z, id, ...] in world cells), columns: Map(ckey ->
   * Map(column -> [lowest y, highest y, lowest y of its footing or null, block of it])), chests: Map("x,y,z" -> level) }.
   */
  build(p) {
    let b = this.built.get(p);
    if (b) return b;
    const hash = (n) => hash3(p.x, n, p.z, this.seed + 7919 + p.k);
    const kit = new Kit({
      turn: p.turn, hash,
      ground: (x, z) => { const [tx, tz] = Kit.turnXZ(x, z, p.turn); return this.ground.at(p.x + tx, p.z + tz) - p.y; },
    });
    p.kind.build(kit, { biome: p.biome, sea: this.sea, y: p.y });
    kit.prune();
    b = { chunks: new Map(), columns: new Map(), chests: new Map() };
    for (const [dx, dy, dz, id] of kit.cells.values()) {
      const x = p.x + dx, y = p.y + dy, z = p.z + dz;
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) throw new Error(`${p.kind.key} writes outside its box at ${dx},${dz}`);
      const key = ckey(x >> 4, z >> 4), ci = (z & 15) * 16 + (x & 15);
      if (!b.chunks.has(key)) { b.chunks.set(key, []); b.columns.set(key, new Map()); }
      b.chunks.get(key).push(x, y, z, id);
      const cols = b.columns.get(key);
      let c = cols.get(ci);
      if (!c) cols.set(ci, c = [y, y, null, 0]);
      if (y < c[0]) c[0] = y;
      if (y > c[1]) c[1] = y;
      // What must not hang in the air: the lowest block at floor level or under it (not a crown).
      if (dy <= 0 && id !== B.AIR && (c[2] === null || y < c[2])) { c[2] = y; c[3] = footing(id); }
    }
    for (const c of kit.chests) if (BLOCKS[kit.cells.get(`${c.x},${c.y},${c.z}`)[3]].base === B.CHEST) b.chests.set(`${p.x + c.x},${p.y + c.y},${p.z + c.z}`, c.level);
    if (this.built.size >= BUILT_MAX) this.built.delete(this.built.keys().next().value);
    this.built.set(p, b);
    return b;
  }

  /** The loot level of the ruin chest generated at a cell, or 0. */
  chestAt(x, y, z) {
    for (const p of this.touching(x >> 4, z >> 4)) {
      const level = this.build(p).chests.get(`${x},${y},${z}`);
      if (level) return level;
    }
    return 0;
  }

  /** The nearest ruin of a kind (its key) to (x, z), looking `rings` grid cells out, or null. */
  nearest(key, x, z, rings = 6) {
    if (!this.on) return null;
    const k = RUINS.findIndex((r) => r.key === key), size = RUINS[k].every;
    const gx = Math.floor(x / size), gz = Math.floor(z / size), far = (p) => (p.x - x) ** 2 + (p.z - z) ** 2;
    let best = null;
    for (let r = 0; r <= rings; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const p = this.cell(k, gx + i, gz + j);
        if (p && (!best || far(p) < far(best))) best = p;
      }
      // A nearer one could still be one ring further out than the ring this was found in.
      if (best && (r * size) ** 2 >= far(best)) break;
    }
    return best;
  }
}

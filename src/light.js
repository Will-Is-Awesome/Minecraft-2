// Flood-fill lighting: sky light (15 from above, falls without loss) and block
// light (torches, lamps). Each chunk stores sky<<4 | block per cell.
import { LIGHT_OP, EMIT } from './blocks.js';
import { CS, WH, SH, NS, ALL_SECTIONS, SECTION_LEN, idx, ckey, POPULATED, LIT } from './consts.js';
import { ColumnStore } from './sections.js';

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const DOWN = 3;
const SKY = 4, BLK = 0; // bit shifts

class Queue {
  constructor() { this.a = new Int32Array(3 * 4096); this.n = 0; }
  push(x, y, z) {
    if (this.n + 3 > this.a.length) { const b = new Int32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z;
  }
}

export class LightEngine {
  constructor(world) {
    this.world = world;
  }

  chunk(x, z) {
    return this.world.chunks.get(ckey(x >> 4, z >> 4));
  }

  // A cell's light changed: only meshes that read that cell need rebuilding.
  touch(c, lx, y, lz) {
    this.world.markDirty(c, lx, y, lz);
  }

  // Spread light outward from every queued cell.
  propagate(q, sh) {
    const mask = 15 << sh;
    let c = null, ccx = 1e9, ccz = 1e9;
    for (let qi = 0; qi < q.n; qi += 3) {
      // q.a is read afresh each time: a push past its end replaces it with a larger array.
      const a = q.a;
      const x = a[qi], y = a[qi + 1], z = a[qi + 2];
      if (x >> 4 !== ccx || z >> 4 !== ccz) { ccx = x >> 4; ccz = z >> 4; c = this.world.chunks.get(ckey(ccx, ccz)); }
      if (!c) continue;
      const l = (c.lights.get(idx(x & 15, y, z & 15)) >> sh) & 15;
      if (l <= 1) continue;
      for (let d = 0; d < 6; d++) {
        const D = DIRS[d];
        const nx = x + D[0], ny = y + D[1], nz = z + D[2];
        if (ny < 0 || ny >= WH) continue;
        const nc = (nx >> 4 === ccx && nz >> 4 === ccz) ? c : this.world.chunks.get(ckey(nx >> 4, nz >> 4));
        if (!nc || nc.state < POPULATED) continue;
        const ni = idx(nx & 15, ny, nz & 15);
        const op = LIGHT_OP[nc.blocks.get(ni)];
        if (op >= 15) continue;
        const nl = sh === SKY && d === DOWN && l === 15 && op === 0 ? 15 : l - 1 - op;
        if (nl <= 0) continue;
        const cur = (nc.lights.get(ni) >> sh) & 15;
        if (nl > cur) {
          nc.lights.set(ni, (nc.lights.get(ni) & ~mask) | (nl << sh));
          q.push(nx, ny, nz);
          this.touch(nc, nx & 15, ny, nz & 15);
        }
      }
    }
    q.n = 0;
  }

  // Remove light that came from (x,y,z) with the given old level.
  unlight(x, y, z, sh, level, addQ) {
    const mask = 15 << sh;
    const rq = [x, y, z, level];
    for (let qi = 0; qi < rq.length; qi += 4) {
      const cx = rq[qi], cy = rq[qi + 1], cz = rq[qi + 2], l = rq[qi + 3];
      for (let d = 0; d < 6; d++) {
        const D = DIRS[d];
        const nx = cx + D[0], ny = cy + D[1], nz = cz + D[2];
        if (ny < 0 || ny >= WH) continue;
        const nc = this.chunk(nx, nz);
        if (!nc || nc.state < POPULATED) continue;
        const ni = idx(nx & 15, ny, nz & 15);
        const cur = (nc.lights.get(ni) >> sh) & 15;
        if (cur === 0) continue;
        if (cur < l || (sh === SKY && d === DOWN && l === 15 && cur === 15)) {
          nc.lights.set(ni, nc.lights.get(ni) & ~mask);
          rq.push(nx, ny, nz, cur);
          this.touch(nc, nx & 15, ny, nz & 15);
          if (sh === BLK && EMIT[nc.blocks.get(ni)]) {
            nc.lights.set(ni, nc.lights.get(ni) | EMIT[nc.blocks.get(ni)]);
            addQ.push(nx, ny, nz);
          }
        } else {
          addQ.push(nx, ny, nz);
        }
      }
    }
  }

  onBlockChanged(x, y, z, oldId, newId) {
    const c = this.chunk(x, z);
    if (!c || c.state < LIT) return;
    const i = idx(x & 15, y, z & 15);
    const old = c.lights.get(i);
    const skyQ = new Queue(), blkQ = new Queue();
    c.lights.set(i, 0);
    if (old >> 4) this.unlight(x, y, z, SKY, old >> 4, skyQ);
    if (old & 15) this.unlight(x, y, z, BLK, old & 15, blkQ);
    if (EMIT[newId]) {
      c.lights.set(i, c.lights.get(i) | EMIT[newId]);
      blkQ.push(x, y, z);
    }
    if (LIGHT_OP[newId] < 15) {
      for (const D of DIRS) {
        skyQ.push(x + D[0], y + D[1], z + D[2]);
        blkQ.push(x + D[0], y + D[1], z + D[2]);
      }
    }
    this.propagate(skyQ, SKY);
    this.propagate(blkQ, BLK);
  }

  initChunk(c) {
    const blocks = c.blocks;
    const world = this.world;
    // Sections above the highest non-air section are open sky: fully sky-lit, free to store.
    const lights = c.lights = new ColumnStore('light', 0);
    for (let s = blocks.top + 1; s < NS; s++) lights.fillSection(s, 0xf0);
    // Where sunlight stops in each column, including a 1-wide ring of neighbors.
    const stop = new Int16Array(18 * 18);
    for (let pz = -1; pz <= CS; pz++) for (let px = -1; px <= CS; px++) {
      const wx = c.cx * CS + px, wz = c.cz * CS + pz;
      const nc = px >= 0 && px < CS && pz >= 0 && pz < CS ? c : this.chunk(wx, wz);
      let s = 0;
      if (nc) {
        const lx = wx & 15, lz = wz & 15;
        let level = 15;
        for (let y = (nc.blocks.top + 1) * SH - 1; y >= 0; y--) {
          const op = LIGHT_OP[nc.blocks.get(idx(lx, y, lz))];
          if (op >= 15) { s = y + 1; break; }
          if (op) { level -= op; if (level <= 0) { s = y + 1; break; } }
        }
      }
      stop[(pz + 1) * 18 + px + 1] = s;
    }

    const skyQ = new Queue(), blkQ = new Queue();
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      let level = 15;
      const s = stop[(lz + 1) * 18 + lx + 1];
      for (let y = (blocks.top + 1) * SH - 1; y >= s; y--) {
        const i = idx(lx, y, lz);
        const op = LIGHT_OP[blocks.get(i)];
        if (op) level -= op;
        if (level <= 0) break;
        {
          const l = lights.get(i);
          if (level > (l >> 4)) lights.set(i, (l & 15) | (level << 4));
        }
      }
      // Seed sideways spread where a neighboring column is darker lower down.
      let maxN = Math.max(
        stop[(lz + 1) * 18 + lx], stop[(lz + 1) * 18 + lx + 2],
        stop[lz * 18 + lx + 1], stop[(lz + 2) * 18 + lx + 1],
      );
      if (lx === 0 || lz === 0 || lx === CS - 1 || lz === CS - 1) maxN = Math.max(maxN, s + 1);
      for (let y = s; y < Math.min(maxN, WH); y++) skyQ.push(c.cx * CS + lx, y, c.cz * CS + lz);
    }
    // Light sources
    for (let s = 0; s < NS; s++) {
      const u = blocks.uniform(s);
      if (u !== null && !EMIT[u]) continue;
      for (let i = s * SECTION_LEN, end = i + SECTION_LEN; i < end; i++) {
        const e = EMIT[blocks.get(i)];
        if (e) {
          lights.set(i, (lights.get(i) & 0xf0) | e);
          const x = i & 15, z = (i >> 4) & 15, y = i >> 8;
          blkQ.push(c.cx * CS + x, y, c.cz * CS + z);
        }
      }
    }
    // Pull in light from lit neighbors across the borders.
    const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dx, dz] of sides) {
      const nc = world.getChunk(c.cx + dx, c.cz + dz);
      if (!nc || nc.state < LIT) continue;
      for (let k = 0; k < CS; k++) {
        const lx = dx === -1 ? 15 : dx === 1 ? 0 : k;
        const lz = dz === -1 ? 15 : dz === 1 ? 0 : k;
        const wx = nc.cx * CS + lx, wz = nc.cz * CS + lz;
        for (let y = 0; y < WH; y++) {
          const l = nc.lights.get(idx(lx, y, lz));
          if ((l >> 4) > 1) skyQ.push(wx, y, wz);
          if ((l & 15) > 1) blkQ.push(wx, y, wz);
        }
      }
    }
    c.state = LIT;
    this.propagate(skyQ, SKY);
    this.propagate(blkQ, BLK);
    c.dirty = ALL_SECTIONS;
    // Lit and settled: dark interiors and open sky shrink to single values.
    c.blocks.compact();
    c.lights.compact();
  }
}

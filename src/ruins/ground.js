// The height of the ground at any column of a world, worked out without generating its chunk: the
// top solid block gen.js makes there before caves are cut (Pass 1), block for block. Ruins are
// planned on it, so they never depend on which chunks are loaded. Pure; runs under Node.
import { Noise } from '../noise.js';
import { TOP, FADE, detailNoise } from '../gen.js';

const CACHE_MAX = 20000;

export class Ground {
  /** terrain: the world's Terrain (terrain.js). settings: normalised generation settings. */
  constructor(seed, settings, terrain) {
    this.s = settings;
    this.terrain = terrain;
    this.noise = new Noise(seed >>> 0);
    this.lattice = new Map(); // "i,j" -> { height, amp, rows: Map(row -> detail) } at (4 i, 4 j)
  }

  // A point of the 4-block lattice gen.js samples the terrain on.
  point(i, j) {
    const key = i + ',' + j;
    let p = this.lattice.get(key);
    if (!p) {
      if (this.lattice.size >= CACHE_MAX) this.lattice.clear();
      const t = this.terrain.sample(4 * i, 4 * j);
      p = { x: 4 * i, z: 4 * j, height: t.height, amp: t.amp, rows: new Map() };
      this.lattice.set(key, p);
    }
    return p;
  }

  detail(p, row) {
    let v = p.rows.get(row);
    if (v === undefined) { v = Math.fround(detailNoise(this.noise, p.x, row * 8, p.z)); p.rows.set(row, v); }
    return v;
  }

  /** The y of the highest solid block of the ground at (x, z) (under any sky island). */
  at(x, z) {
    if (this.s.flat) return this.s.sea;
    const i = x >> 2, j = z >> 2, fx = (x & 3) / 4, fz = (z & 3) / 4;
    const a = this.point(i, j), b = this.point(i + 1, j), c = this.point(i, j + 1), d = this.point(i + 1, j + 1);
    const mix = (va, vb, vc, vd) => { const l0 = va + (vb - va) * fx, l1 = vc + (vd - vc) * fx; return l0 + (l1 - l0) * fz; };
    const h = mix(a.height, b.height, c.height, d.height), A = mix(a.amp, b.amp, c.amp, d.amp) * this.s.roughness;
    const lo = h - 2 * A - 1, hi = h + 2 * A + 1;
    const row = (r) => mix(this.detail(a, r), this.detail(b, r), this.detail(c, r), this.detail(d, r));
    for (let y = Math.min(TOP, Math.floor(hi)); y > 0; y--) {
      if (y < lo && y < FADE) return y;
      const r = y >> 3, l = row(r), det = l + (row(r + 1) - l) * ((y & 7) / 8);
      if (h - y + A * det - (y > FADE ? (y - FADE) * 1.5 : 0) > 0) return y;
    }
    return 0;
  }
}

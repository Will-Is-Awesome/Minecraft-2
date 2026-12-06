// Counts the ores a world generates: blocks per chunk of each ore (stone and Deepstone forms),
// over a square of chunks, with the heights they were found at.
//   node tools/ore-census.mjs --seed 1 --chunks 256 [--type standard] [--sea 192] [--x 0 --z 0] [--spread 1]
// --chunks is rounded down to a square; --spread N takes every Nth chunk (wider area, same count).
//   node tools/ore-census.mjs --tunnels 40 [--seed 1] [--range 3000] [--ore IRON]
// instead digs, for each ore, that many tunnels 2 wide, 2 tall and 200 long at the middle of its
// band, from starts spread over +-range blocks, and counts the ore blocks each meets (dug out or
// showing in a wall, floor or ceiling). Gem tunnels start where the climate allows the gem,
// Emberstone tunnels where Ember Depths lies at the tunnel's height.
import { generateColumn, scaleY } from '../src/gen.js';
import { Terrain } from '../src/terrain.js';
import { UNDER, SURFACE_BIOME_KEYS } from '../src/biomes.js';
import { normalizeGen } from '../src/gensettings.js';
import { ORES } from '../src/content.js';
import { B, SOLID } from '../src/blocks.js';
import { WH, NS } from '../src/consts.js';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const next = process.argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[a.slice(2)] = true;
    else { args[a.slice(2)] = next; i++; }
  }
}
const seed = Number(args.seed ?? 1) >>> 0;
const side = Math.max(1, Math.floor(Math.sqrt(Number(args.chunks ?? 256))));
const spread = Math.max(1, Number(args.spread ?? 1));
const x0 = Number(args.x ?? 0) >> 4, z0 = Number(args.z ?? 0) >> 4;
const settings = { type: args.type ?? 'standard' };
if (args.sea) Object.assign(settings, { type: 'custom', sea: Number(args.sea) });

// Chunks with Ember Depths under them (sampled on a 4-block grid below scaled y 30), for Emberstone's figure.
const norm = normalizeGen(settings, SURFACE_BIOME_KEYS), terrain = new Terrain(seed, norm);
const emberChunk = (cx, cz) => {
  for (let z = 2; z < 16; z += 4) for (let x = 2; x < 16; x += 4) for (let y = 2; y < scaleY(30, norm.sea); y += 3) {
    if (terrain.under(cx * 16 + x, y, cz * 16 + z) === UNDER.EMBER_DEPTHS) return true;
  }
  return false;
};
if (args.tunnels) { tunnels(Number(args.tunnels)); process.exit(0); }

function tunnels(n) {
  const range = Number(args.range ?? 3000), LEN = 200;
  const cache = new Map();
  const blockAt = (x, y, z) => {
    const key = (x >> 4) + ',' + (z >> 4);
    let col = cache.get(key);
    if (!col) {
      if (cache.size > 600) cache.clear();
      col = generateColumn(seed, x >> 4, z >> 4, [], settings).blocks;
      cache.set(key, col);
    }
    return col.get(((y * 16) + (z & 15)) * 16 + (x & 15));
  };
  // A small seeded generator for the tunnel starts.
  let st = (seed ^ 0x9e3779b9) >>> 0;
  const rnd = () => { st = (st + 0x6d2b79f5) >>> 0; let t = Math.imul(st ^ (st >>> 15), st | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const GEMS = new Set(['RUBY', 'SAPPHIRE', 'TOPAZ']);
  const okStart = (o, x, y, z) => {
    if (GEMS.has(o.key)) {
      const t = terrain.climate(x, z)[0];
      return o.where === 'warm' ? t > 0.25 : o.where === 'cold' ? t < -0.25 : t >= -0.25 && t <= 0.25;
    }
    if (o.where === 'ember') return terrain.under(x, y, z) === UNDER.EMBER_DEPTHS;
    return true;
  };
  console.log(`seed ${seed}, ${settings.type}, ${n} tunnels per ore, 2 x 2 x ${LEN}, starts within +-${range}`);
  console.log('ore          y   blocks met per tunnel   tunnels meeting it');
  for (const o of ORES) {
    if (args.ore && args.ore !== o.key) continue;
    const ids = new Set([B[o.block], o.deep ? B[o.deep] : -1]);
    const y = scaleY(Math.round((o.y[0] + o.y[1]) / 2), norm.sea);
    let met = 0, hit = 0, tries = 0;
    for (let t = 0; t < n && tries < n * 200; tries++) {
      const x0 = Math.floor((rnd() * 2 - 1) * range), z0 = Math.floor((rnd() * 2 - 1) * range), alongX = rnd() < 0.5;
      if (!okStart(o, x0, y, z0)) continue;
      let m = 0, open = 0;
      for (let s = 0; s < LEN; s++) {
        // Cross-section: u across (0, 1 dug; -1, 2 walls), v up (0, 1 dug; -1 floor, 2 ceiling).
        for (let u = -1; u <= 2; u++) for (let v = -1; v <= 2; v++) {
          const edgeU = u < 0 || u > 1, edgeV = v < 0 || v > 1;
          if (edgeU && edgeV) continue;
          const x = alongX ? x0 + s : x0 + u, z = alongX ? z0 + u : z0 + s;
          const b = blockAt(x, y + v, z);
          if (ids.has(b)) m++;
          if (!edgeU && !edgeV && !SOLID[b]) open++;
        }
      }
      // Mostly through open water, air or lava is not a tunnel: try another start.
      if (open > LEN * 4 * 0.2) continue;
      t++;
      met += m; if (m > 0) hit++;
    }
    console.log(`${o.key.padEnd(12)} ${String(y).padStart(3)} ${(met / n).toFixed(2).padStart(10)} ${`${Math.round(100 * hit / n)}%`.padStart(22)}`);
  }
}

let emberChunks = 0, emberInEmber = 0;
const rows = ORES.map((o) => ({ o, ids: [B[o.block], o.deep ? B[o.deep] : -1], n: [0, 0], lo: Infinity, hi: -Infinity, chunks: 0 }));
const byId = new Map();
rows.forEach((r) => { byId.set(r.ids[0], [r, 0]); if (r.ids[1] >= 0) byId.set(r.ids[1], [r, 1]); });
const ember = rows.find((r) => r.o.key === 'EMBERSTONE');
const sec = new Uint16Array(4096);
const t0 = performance.now();
for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
  const cx = x0 + (i - (side >> 1)) * spread, cz = z0 + (j - (side >> 1)) * spread;
  const col = generateColumn(seed, cx, cz, [], settings);
  const seen = new Set(), emberBefore = ember.n[0];
  for (let s = 0; s < NS; s++) {
    if (s > col.blocks.top) break;
    col.blocks.readSection(s, sec);
    for (let k = 0; k < 4096; k++) {
      const hit = byId.get(sec[k]);
      if (!hit) continue;
      const [r, form] = hit, y = s * 16 + (k >> 8);
      r.n[form]++; seen.add(r);
      if (y < r.lo) r.lo = y;
      if (y > r.hi) r.hi = y;
    }
  }
  for (const r of seen) r.chunks++;
  if (emberChunk(cx, cz)) { emberChunks++; emberInEmber += ember.n[0] - emberBefore; }
}
const total = side * side, ms = (performance.now() - t0) / total;
console.log(`seed ${seed}, ${settings.type}${args.sea ? ` sea ${args.sea}` : ''}, ${total} chunks (${side} x ${side}, every ${spread}), world height ${WH}`);
console.log('ore          per chunk   stone    deep  in chunks   y range');
for (const r of rows) {
  const per = (r.n[0] + r.n[1]) / total;
  console.log(`${r.o.key.padEnd(12)} ${per.toFixed(2).padStart(9)} ${String(r.n[0]).padStart(7)} ${String(r.n[1]).padStart(7)} ${`${Math.round(100 * r.chunks / total)}%`.padStart(10)}   ${r.lo === Infinity ? '-' : `${r.lo}..${r.hi}`}`);
}
console.log(`Ember Depths under ${emberChunks} of ${total} chunks; Emberstone ${(emberInEmber / Math.max(1, emberChunks)).toFixed(2)} blocks per such chunk`);
console.log(`mean ${ms.toFixed(1)} ms per column`);

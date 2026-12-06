// Counts the ores a world generates: blocks per chunk of each ore (stone and Deepstone forms),
// over a square of chunks, with the heights they were found at.
//   node tools/ore-census.mjs --seed 1 --chunks 256 [--type standard] [--sea 192] [--x 0 --z 0] [--spread 1]
// --chunks is rounded down to a square; --spread N takes every Nth chunk (wider area, same count).
import { generateColumn, scaleY } from '../src/gen.js';
import { Terrain } from '../src/terrain.js';
import { UNDER, SURFACE_BIOME_KEYS } from '../src/biomes.js';
import { normalizeGen } from '../src/gensettings.js';
import { ORES } from '../src/content.js';
import { B } from '../src/blocks.js';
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

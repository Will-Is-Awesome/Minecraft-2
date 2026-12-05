// Draws a world's biomes and heights as a PNG, side by side, for checking the generator.
//   node tools/biome-map.mjs --seed 1 --type standard --size 4096 --step 8 --out map.png
// --out is required. Optional: --biomes desert,plains (Single Biome / Custom), --x 0 --z 0 (centre), --stats.
// Writes the PNG with zlib from Node's standard library.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Terrain } from '../src/terrain.js';
import { BIOME_KEYS, BIOME_NAMES } from '../src/biomes.js';
import { normalizeGen } from '../src/gensettings.js';
import { WH } from '../src/consts.js';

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
const type = args.type ?? 'standard';
const size = Number(args.size ?? 4096), step = Number(args.step ?? 8);
const cx = Number(args.x ?? 0), cz = Number(args.z ?? 0);
if (typeof args.out !== 'string') {
  console.error('usage: node tools/biome-map.mjs --out FILE.png [--seed 1] [--type standard] [--size 4096] [--step 8]\n' +
    '       [--biomes a,b] [--x 0 --z 0] [--sea N --heightScale N ...] [--stats]');
  process.exit(2);
}
const out = args.out;
const input = { type };
if (args.biomes) input.biomes = String(args.biomes).split(',');
for (const k of ['sea', 'heightScale', 'roughness', 'biomeSize', 'tempBias', 'humBias', 'landBias']) if (args[k] !== undefined) input[k] = Number(args[k]);
const settings = normalizeGen(input, BIOME_KEYS);
const terrain = new Terrain(seed, settings);

// One colour per biome id (same order as BIOME).
const COLOURS = [
  [30, 70, 160], [140, 190, 90], [40, 120, 40], [130, 180, 110], [50, 100, 80], [200, 210, 210], [230, 210, 140], [200, 110, 50], [130, 130, 130],
  [15, 40, 110], [40, 170, 190], [150, 170, 210], [70, 130, 230], [240, 230, 170], [190, 230, 100], [90, 60, 40], [80, 100, 60], [190, 180, 80],
  [160, 150, 90], [245, 245, 235], [20, 160, 40], [70, 110, 50], [225, 245, 255], [250, 250, 250], [170, 160, 110],
  [80, 220, 200], [150, 80, 200], [60, 50, 50], [230, 140, 30], [150, 130, 110], [255, 120, 200],
];

const n = Math.floor(size / step), W = n * 2 + 4, H = n;
const img = Buffer.alloc((W * 3 + 1) * H);
const count = new Array(31).fill(0);
let minH = Infinity, maxH = -Infinity;
const t0 = performance.now();
for (let j = 0; j < n; j++) {
  img[j * (W * 3 + 1)] = 0;
  for (let i = 0; i < n; i++) {
    const x = cx - size / 2 + i * step, z = cz - size / 2 + j * step;
    const s = terrain.sample(x, z);
    count[s.biome]++;
    minH = Math.min(minH, s.height); maxH = Math.max(maxH, s.height);
    const row = j * (W * 3 + 1) + 1;
    const c = COLOURS[s.biome];
    img.set(c, row + i * 3);
    // Height map: water blue by depth, land grey by height, islands tinted pink.
    let hc;
    if (s.height < settings.sea) { const d = Math.min(1, (settings.sea - s.height) / 80); hc = [20, 60 - 40 * d, 200 - 120 * d]; }
    else { const g = Math.round(40 + 215 * Math.min(1, (s.height - settings.sea) / (WH - 40 - settings.sea))); hc = [g, g, g]; }
    if (s.river > 0.5) hc = [60, 120, 255];
    if (s.island) hc = [Math.min(255, hc[0] + 80), hc[1], Math.min(255, hc[2] + 60)];
    img.set(hc.map(Math.round), row + (n + 4 + i) * 3);
  }
}
const ms = performance.now() - t0;

const CRC = new Int32Array(256);
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c; }
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (tag, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(tag, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(img)), chunk('IEND', Buffer.alloc(0))]));

const total = n * n;
console.log(`${out}: ${type} seed ${seed}, ${n}x${n} samples, heights ${minH.toFixed(1)}..${maxH.toFixed(1)}, ${(1000 * ms / total).toFixed(2)} us/sample`);
if (args.stats) {
  count.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0])
    .forEach(([v, i]) => console.log(`  ${BIOME_NAMES[i].padEnd(20)} ${(100 * v / total).toFixed(2)}%`));
}

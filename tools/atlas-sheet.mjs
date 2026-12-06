// Draws a range of atlas tiles as a PNG contact sheet, to look at textures outside the game.
//   node tools/atlas-sheet.mjs --from 256 --to 767 --out sheet.png [--cols 16] [--scale 2] [--all]
// Tiles nothing draws are left out unless --all is given. Transparent pixels show a checkerboard.
// Prints the tile index and T key of each cell, row by row.
import fs from 'node:fs';
import { buildAtlasImage, tileDrawn, encodePng } from './atlas-node.mjs';
import { T } from '../src/blocks.js';
import { ITEMS } from '../src/items.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const from = Number(opt('from', 0)), to = Number(opt('to', 1023));
const cols = Number(opt('cols', 16)), scale = Number(opt('scale', 2)), out = opt('out', 'atlas-sheet.png');
const all = args.includes('--all');

const img = await buildAtlasImage();
const names = new Map();
for (const [k, v] of Object.entries(T)) names.set(v, k);
for (const it of Object.values(ITEMS)) if (!names.has(it.tile)) names.set(it.tile, `item:${it.name}`);
const tiles = [];
for (let t = from; t <= to; t++) if (all || tileDrawn(img, t)) tiles.push(t);

const TS = 32, cell = TS * scale + 4;
const rows = Math.max(1, Math.ceil(tiles.length / cols));
const W = cols * cell, H = rows * cell;
const px = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) { px[i * 4] = 30; px[i * 4 + 1] = 32; px[i * 4 + 2] = 36; px[i * 4 + 3] = 255; }
tiles.forEach((t, n) => {
  const cx = (n % cols) * cell + 2, cy = Math.floor(n / cols) * cell + 2;
  const sx = (t % 64) * TS, sy = Math.floor(t / 64) * TS;
  for (let y = 0; y < TS * scale; y++) for (let x = 0; x < TS * scale; x++) {
    const si = ((sy + Math.floor(y / scale)) * img.width + sx + Math.floor(x / scale)) * 4;
    const a = img.data[si + 3] / 255;
    const chk = ((x >> 3) + (y >> 3)) % 2 ? 200 : 150;
    const o = ((cy + y) * W + cx + x) * 4;
    for (let c = 0; c < 3; c++) px[o + c] = img.data[si + c] * a + chk * (1 - a);
  }
});
fs.writeFileSync(out, encodePng(W, H, px));
for (let r = 0; r < rows; r++) {
  console.log(tiles.slice(r * cols, (r + 1) * cols).map((t) => `${t}:${names.get(t) || '?'}`).join('  '));
}
console.log(`${tiles.length} tiles -> ${out}`);

// Procedurally painted 16x16 pixel-art texture atlas (all original art).
import { mulberry32 } from './noise.js';
import { T } from './blocks.js';

export const ATLAS_SIZE = 256;

export function buildAtlas() {
  const S = ATLAS_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const rnd = mulberry32(20261203);
  let ox = 0, oy = 0;

  const wrap = (v) => ((v % 16) + 16) % 16;
  const set = (x, y, c, a = 255) => {
    const i = ((oy + wrap(y)) * S + ox + wrap(x)) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a;
  };
  const ri = (n) => Math.floor(rnd() * n);
  const vary = (c, v) => { const o = (rnd() - 0.5) * v; return [c[0] + o, c[1] + o, c[2] + o]; };
  const fill = (c, v) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, vary(c, v)); };
  const specks = (n, c, v) => { for (let i = 0; i < n; i++) set(ri(16), ri(16), vary(c, v)); };
  const tile = (i, fn) => { ox = (i % 16) * 16; oy = Math.floor(i / 16) * 16; fn(); };

  const GRASS = [96, 158, 56];
  const dirt = () => {
    fill([134, 96, 66], 22);
    specks(40, [104, 72, 48], 12);
    specks(14, [166, 126, 90], 10);
  };
  const stone = () => {
    fill([128, 128, 130], 16);
    for (let i = 0; i < 12; i++) {
      const x = ri(16), y = ri(16), len = 2 + ri(3);
      for (let k = 0; k < len; k++) set(x + k, y, vary([104, 104, 106], 8));
    }
    specks(10, [152, 152, 154], 8);
  };

  tile(T.GRASS_TOP, () => {
    fill(GRASS, 26);
    specks(30, [70, 126, 40], 14);
    specks(16, [128, 186, 78], 12);
  });
  tile(T.DIRT, dirt);
  tile(T.GRASS_SIDE, () => {
    dirt();
    for (let x = 0; x < 16; x++) {
      const depth = 3 + (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.25 ? 1 : 0);
      for (let y = 0; y < depth; y++) set(x, y, vary(GRASS, 24));
      if (rnd() < 0.35) set(x, depth, vary([74, 128, 44], 10));
    }
  });
  tile(T.STONE, stone);
  tile(T.SAND, () => { fill([220, 208, 160], 14); specks(24, [198, 184, 138], 10); });
  tile(T.WATER, () => {
    fill([46, 95, 205], 12);
    for (let i = 0; i < 10; i++) {
      const x = ri(16), y = ri(16), len = 3 + ri(3);
      for (let k = 0; k < len; k++) set(x + k, y, vary([88, 142, 236], 8));
    }
  });
  tile(T.LOG_SIDE, () => {
    const col = Array.from({ length: 16 }, () => (rnd() - 0.5) * 28);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let o = col[x] + (rnd() - 0.5) * 12;
      if (x % 4 === 1 && rnd() < 0.7) o -= 22;
      set(x, y, [104 + o, 78 + o, 48 + o]);
    }
  });
  tile(T.LOG_TOP, () => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const r = Math.hypot(x - 7.5, y - 7.5);
      if (r > 6.6) set(x, y, vary([96, 72, 44], 14));
      else set(x, y, vary(Math.floor(r * 1.15) % 2 ? [178, 142, 92] : [154, 118, 72], 8));
    }
  });
  tile(T.LEAVES, () => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (rnd() < 0.2) set(x, y, [0, 0, 0], 0);
      else set(x, y, vary(rnd() < 0.3 ? [44, 104, 30] : [62, 136, 42], 34));
    }
  });
  tile(T.PLANKS, () => {
    const tint = Array.from({ length: 4 }, () => (rnd() - 0.5) * 22);
    for (let y = 0; y < 16; y++) {
      const row = y >> 2;
      for (let x = 0; x < 16; x++) {
        if (y % 4 === 3 || x === (row * 7 + 3) % 16) { set(x, y, vary([112, 84, 50], 6)); continue; }
        const o = tint[row] + (rnd() - 0.5) * 10;
        set(x, y, [166 + o, 130 + o, 80 + o]);
      }
    }
  });
  tile(T.COBBLE, () => {
    const pts = Array.from({ length: 9 }, () => ({ x: rnd() * 16, y: rnd() * 16, c: 100 + rnd() * 55 }));
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let d1 = 1e9, d2 = 1e9, best = 0;
      pts.forEach((p, i) => {
        let dx = Math.abs(x + 0.5 - p.x), dy = Math.abs(y + 0.5 - p.y);
        dx = Math.min(dx, 16 - dx); dy = Math.min(dy, 16 - dy);
        const dd = Math.hypot(dx, dy);
        if (dd < d1) { d2 = d1; d1 = dd; best = i; } else if (dd < d2) d2 = dd;
      });
      if (d2 - d1 < 1.1) set(x, y, vary([72, 72, 74], 10));
      else { const c = pts[best].c; set(x, y, vary([c, c, c + 2], 14)); }
    }
  });
  tile(T.GLASS, () => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (x === 0 || y === 0 || x === 15 || y === 15) set(x, y, [210, 230, 238]);
      else set(x, y, [0, 0, 0], 0);
    }
    for (const [x, y] of [[3, 5], [4, 4], [5, 3], [10, 12], [11, 11], [12, 10], [11, 12]]) set(x, y, [236, 246, 250]);
  });
  tile(T.SNOW, () => { fill([242, 246, 250], 8); specks(20, [218, 228, 240], 6); });
  tile(T.SNOW_SIDE, () => {
    dirt();
    for (let x = 0; x < 16; x++) {
      const depth = 3 + ri(3);
      for (let y = 0; y < depth; y++) set(x, y, vary([240, 244, 250], 8));
    }
  });
  tile(T.BRICK, () => {
    fill([188, 180, 168], 8);
    for (let y = 0; y < 16; y++) {
      if (y % 4 === 3) continue;
      const off = (y >> 2) % 2 ? 4 : 0;
      for (let x = 0; x < 16; x++) if ((x + off) % 8 !== 7) set(x, y, vary([156, 66, 48], 18));
    }
  });
  tile(T.ORE, () => {
    stone();
    for (let i = 0; i < 5; i++) {
      const cx = 2 + ri(12), cy = 2 + ri(12);
      set(cx, cy, [110, 226, 238]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (rnd() < 0.75) set(cx + dx, cy + dy, vary([58, 170, 200], 12));
      set(cx, cy - 1, [210, 252, 255]);
    }
  });
  tile(T.BEDROCK, () => {
    const pal = [[34, 34, 38], [70, 70, 74], [106, 106, 110], [54, 54, 58]];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, pal[ri(4)]);
  });
  tile(T.CACTUS_SIDE, () => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let c = [78, 142, 58];
      if (x === 0 || x === 15) c = [48, 98, 40];
      else if (x % 4 === 2) c = [62, 120, 48];
      if (rnd() < 0.04) c = [214, 214, 160];
      set(x, y, vary(c, 10));
    }
  });
  tile(T.CACTUS_TOP, () => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const edge = x === 0 || y === 0 || x === 15 || y === 15;
      const r = Math.hypot(x - 7.5, y - 7.5);
      set(x, y, vary(edge ? [48, 98, 40] : r < 3 ? [110, 170, 80] : [86, 150, 64], 10));
    }
  });
  tile(T.LAMP, () => {
    fill([252, 214, 112], 26);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (x === 0 || y === 0 || x === 15 || y === 15) set(x, y, [140, 100, 50]);
      else if (x % 5 === 0 || y % 5 === 0) set(x, y, vary([196, 146, 64], 10));
    }
  });
  tile(T.GRAVEL, () => {
    const pal = [[132, 126, 120], [104, 100, 98], [152, 146, 140], [116, 106, 96]];
    for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
      const c = pal[ri(4)];
      for (let k = 0; k < 4; k++) set(bx * 2 + (k & 1), by * 2 + (k >> 1), vary(c, 10));
    }
  });

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function tileCanvas(atlas, tile, shade) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d');
  const src = atlas.getContext('2d').getImageData((tile % 16) * 16, Math.floor(tile / 16) * 16, 16, 16);
  for (let i = 0; i < src.data.length; i += 4) {
    src.data[i] *= shade; src.data[i + 1] *= shade; src.data[i + 2] *= shade;
  }
  g.putImageData(src, 0, 0);
  return c;
}

// Render a little isometric cube icon for a block definition. Returns a data URL.
export function makeIcon(atlas, def, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const s = size, k = s / 2 / 16;
  const face = (tile, shade, a, b, cc, dd, e, f) => {
    g.setTransform(a, b, cc, dd, e, f);
    g.drawImage(tileCanvas(atlas, tile, shade), 0, 0);
  };
  face(def.side, 0.78, k, k / 2, 0, k, 0, s / 4);       // left
  face(def.side, 0.58, k, -k / 2, 0, k, s / 2, s / 2);  // right
  face(def.top, 1.0, k, -k / 2, k, k / 2, 0, s / 4);    // top
  return c.toDataURL();
}

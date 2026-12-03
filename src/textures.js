// Procedurally painted 16x16 pixel-art texture atlas (all original art).
import { mulberry32 } from './noise.js';
import { T, BLOCKS } from './blocks.js';
import { I, ITEMS, ITEM_TILE_BASE } from './items.js';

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
  const put = (x, y, c, a = 255) => { if (x >= 0 && y >= 0 && x < 16 && y < 16) set(x, y, c, a); };
  const ri = (n) => Math.floor(rnd() * n);
  const vary = (c, v) => { const o = (rnd() - 0.5) * v; return [c[0] + o, c[1] + o, c[2] + o]; };
  const fill = (c, v) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, vary(c, v)); };
  const specks = (n, c, v) => { for (let i = 0; i < n; i++) set(ri(16), ri(16), vary(c, v)); };
  const tile = (i, fn) => { ox = (i % 16) * 16; oy = Math.floor(i / 16) * 16; fn(); };
  const clear = () => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, [0, 0, 0], 0); };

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
  const leaves = (base, dark, holes) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (rnd() < holes) set(x, y, [0, 0, 0], 0);
      else set(x, y, vary(rnd() < 0.3 ? dark : base, 30));
    }
  };
  const rings = (bark, light, darkc) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const r = Math.hypot(x - 7.5, y - 7.5);
      if (r > 6.6) set(x, y, vary(bark, 14));
      else set(x, y, vary(Math.floor(r * 1.15) % 2 ? light : darkc, 8));
    }
  };
  const oreOn = (core, edge, hi, n) => {
    stone();
    for (let i = 0; i < n; i++) {
      const cx = 2 + ri(12), cy = 2 + ri(12);
      set(cx, cy, core);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]]) if (rnd() < 0.7) set(cx + dx, cy + dy, vary(edge, 12));
      if (hi) set(cx, cy - 1, hi);
    }
  };

  tile(T.GRASS_TOP, () => { fill(GRASS, 26); specks(30, [70, 126, 40], 14); specks(16, [128, 186, 78], 12); });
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
  tile(T.LOG_TOP, () => rings([96, 72, 44], [178, 142, 92], [154, 118, 72]));
  tile(T.LEAVES, () => leaves([62, 136, 42], [44, 104, 30], 0.2));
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
  tile(T.ORE, () => oreOn([110, 226, 238], [58, 170, 200], [210, 252, 255], 5));
  tile(T.COAL_ORE, () => oreOn([30, 30, 32], [52, 52, 56], null, 6));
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
  tile(T.BIRCH_SIDE, () => {
    fill([226, 224, 214], 10);
    for (let i = 0; i < 9; i++) {
      const x = ri(16), y = ri(16), len = 2 + ri(4);
      for (let k = 0; k < len; k++) set(x + k, y, vary([40, 40, 38], 10));
    }
    specks(10, [190, 186, 170], 8);
  });
  tile(T.BIRCH_TOP, () => rings([226, 224, 214], [214, 190, 140], [196, 170, 120]));
  tile(T.BIRCH_LEAVES, () => leaves([118, 168, 64], [92, 140, 48], 0.22));
  tile(T.PINE_SIDE, () => {
    const col = Array.from({ length: 16 }, () => (rnd() - 0.5) * 20);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let o = col[x] + (rnd() - 0.5) * 10;
      if (x % 3 === 0 && rnd() < 0.8) o -= 16;
      set(x, y, [72 + o, 52 + o, 34 + o]);
    }
  });
  tile(T.PINE_TOP, () => rings([66, 48, 32], [150, 116, 76], [124, 94, 60]));
  tile(T.PINE_LEAVES, () => leaves([40, 92, 62], [28, 70, 48], 0.12));
  tile(T.RED_SAND, () => { fill([190, 102, 44], 16); specks(24, [166, 84, 36], 10); });
  tile(T.CLAY_ORANGE, () => { fill([176, 98, 52], 10); specks(10, [160, 88, 46], 6); });
  tile(T.CLAY_CREAM, () => { fill([206, 176, 146], 10); specks(10, [190, 160, 132], 6); });
  tile(T.CLAY_BROWN, () => { fill([112, 76, 56], 10); specks(10, [98, 66, 48], 6); });
  tile(T.ICE, () => {
    fill([150, 190, 240], 10);
    for (let i = 0; i < 6; i++) {
      const x = ri(16), y = ri(16), len = 3 + ri(5);
      for (let k = 0; k < len; k++) set(x + k, y - k, vary([214, 232, 252], 8));
    }
  });
  tile(T.TALL_GRASS, () => {
    clear();
    for (let b = 0; b < 7; b++) {
      let x = 1 + ri(14);
      const h = 6 + ri(9);
      for (let k = 0; k < h; k++) {
        put(x, 15 - k, vary(k > h - 3 ? [130, 190, 80] : GRASS, 24));
        if (rnd() < 0.2) x += rnd() < 0.5 ? -1 : 1;
      }
    }
  });
  const flower = (petal, center) => {
    clear();
    for (let y = 7; y < 16; y++) put(7 + (y > 12 ? 1 : 0), y, vary([64, 130, 44], 14));
    put(9, 11, [70, 140, 50]); put(10, 10, [70, 140, 50]); put(6, 12, [70, 140, 50]);
    for (const [dx, dy] of [[0, -2], [-2, 0], [2, 0], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [-1, 0], [1, 0], [0, 1]]) put(7 + dx, 5 + dy, vary(petal, 18));
    put(7, 5, center);
  };
  tile(T.FLOWER_RED, () => flower([214, 52, 46], [250, 210, 80]));
  tile(T.FLOWER_YELLOW, () => flower([246, 206, 60], [180, 110, 30]));
  tile(T.DEAD_BUSH, () => {
    clear();
    const branch = (x, y, dx, len) => { for (let k = 0; k < len; k++) { put(x, y, vary([120, 86, 50], 16)); y--; if (k % 2) x += dx; } };
    branch(8, 15, 0, 6); branch(8, 11, -1, 6); branch(8, 11, 1, 6); branch(7, 13, -1, 4); branch(9, 12, 1, 4);
  });
  tile(T.TORCH, () => {
    clear();
    for (let y = 8; y < 16; y++) { put(7, y, vary([120, 86, 50], 10)); put(8, y, vary([100, 70, 40], 10)); }
    put(7, 6, [255, 240, 150]); put(8, 6, [255, 210, 90]); put(7, 7, [255, 170, 60]); put(8, 7, [250, 150, 40]);
    put(7, 5, [255, 250, 200]); put(8, 5, [255, 220, 120]);
  });

  // Mining cracks: 10 progressively broken overlays.
  const crackRnd = mulberry32(99);
  const cracks = [];
  for (let s = 0; s < 10; s++) {
    tile(T.CRACK0 + s, () => {
      clear();
      while (cracks.length < (s + 1) * 3) {
        let x = 4 + Math.floor(crackRnd() * 8), y = 4 + Math.floor(crackRnd() * 8);
        const path = [];
        const len = 3 + Math.floor(crackRnd() * 5);
        for (let k = 0; k < len; k++) {
          path.push([x, y]);
          x += Math.floor(crackRnd() * 3) - 1; y += Math.floor(crackRnd() * 3) - 1;
        }
        cracks.push(path);
      }
      for (const p of cracks) for (const [x, y] of p) put(x, y, [20, 20, 20], 210);
    });
  }

  // Creature skins.
  tile(T.BUCK_HIDE, () => { fill([140, 96, 58], 16); specks(14, [214, 196, 160], 10); specks(20, [116, 78, 46], 10); });
  tile(T.BUCK_BELLY, () => fill([214, 196, 160], 12));
  tile(T.BUCK_FACE, () => {
    fill([140, 96, 58], 14);
    for (let y = 9; y < 16; y++) for (let x = 4; x < 12; x++) set(x, y, vary([214, 196, 160], 8));
    for (const x of [3, 4, 11, 12]) { set(x, 5, [20, 16, 14]); set(x, 6, [20, 16, 14]); }
    set(4, 5, [240, 240, 240]); set(11, 5, [240, 240, 240]);
    for (let x = 6; x < 10; x++) set(x, 13, [40, 30, 26]);
  });
  tile(T.ANTLER, () => fill([226, 214, 186], 14));
  tile(T.HOLLOW_SKIN, () => {
    fill([46, 44, 62], 14);
    for (let i = 0; i < 5; i++) {
      let x = ri(16), y = ri(16);
      for (let k = 0; k < 6; k++) { set(x, y, vary([96, 60, 130], 12)); x += ri(3) - 1; y += 1; }
    }
  });
  tile(T.HOLLOW_FACE, () => {
    fill([38, 36, 52], 12);
    for (const [x, y] of [[3, 6], [4, 6], [5, 6], [10, 6], [11, 6], [12, 6], [4, 7], [11, 7]]) set(x, y, [120, 255, 250]);
    set(4, 6, [230, 255, 255]); set(11, 6, [230, 255, 255]);
    for (let x = 5; x < 11; x++) set(x, 12, [20, 18, 28]);
  });

  // ---------- Item sprites ----------
  const MAT = { wood: [[160, 118, 64], [100, 70, 38]], stone: [[140, 140, 146], [78, 78, 84]], sky: [[110, 230, 244], [40, 140, 170]] };
  const STICK_C = [[150, 108, 60], [96, 66, 36]];
  const handle = (len = 9) => { for (let i = 0; i < len; i++) { put(2 + i, 13 - i, STICK_C[0]); put(3 + i, 13 - i, STICK_C[1]); } };
  const sprite = (id, fn) => tile(ITEM_TILE_BASE + (id - 256), () => { clear(); fn(); });
  const tools = (k, mat) => {
    const [c, o] = MAT[mat];
    sprite(I.PICK_WOOD + k, () => {
      handle(8);
      for (let i = 0; i <= 8; i++) { put(5 + i, 2 + i - (i > 1 && i < 7 ? 1 : 0), c); put(5 + i, 3 + i - (i > 1 && i < 7 ? 1 : 0), o); }
      put(4, 3, o); put(13, 12, o);
    });
    sprite(I.AXE_WOOD + k, () => {
      handle(9);
      for (let y = 1; y < 8; y++) for (let x = 8; x < 14; x++) {
        if (x - 8 + Math.abs(y - 4) > 6) continue;
        put(x, y, x === 13 || y === 1 || y === 7 ? o : c);
      }
    });
    sprite(I.SHOVEL_WOOD + k, () => {
      handle(8);
      for (let y = 0; y < 8; y++) for (let x = 8; x < 16; x++) {
        const r = Math.hypot(x - 11.5, y - 3.5);
        if (r < 3.2) put(x, y, r > 2.3 ? o : c);
      }
    });
    sprite(I.SWORD_WOOD + k, () => {
      for (let i = 0; i < 10; i++) { put(5 + i, 10 - i, c); put(6 + i, 10 - i, o); put(5 + i, 9 - i, c); }
      put(15, 0, c);
      for (let i = -2; i <= 2; i++) put(4 + i, 9 + i, [90, 70, 50]);
      for (let i = 0; i < 3; i++) { put(1 + i, 14 - i, STICK_C[0]); put(2 + i, 14 - i, STICK_C[1]); }
    });
  };
  tools(0, 'wood'); tools(1, 'stone'); tools(2, 'sky');
  const blob = (cx, cy, r, c, o, hi) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dd = Math.hypot(x - cx, (y - cy) * 1.1);
      if (dd < r) put(x, y, dd > r - 1.2 ? o : vary(c, 16));
    }
    if (hi) { put(cx - 2, cy - 2, hi); put(cx - 1, cy - 2, hi); put(cx - 2, cy - 1, hi); }
  };
  sprite(I.STICK, () => { for (let i = 0; i < 11; i++) { put(2 + i, 13 - i, STICK_C[0]); put(3 + i, 13 - i, STICK_C[1]); } });
  sprite(I.COAL, () => blob(8, 8, 5.5, [40, 40, 44], [16, 16, 18], [100, 100, 108]));
  sprite(I.SHARD, () => {
    for (let y = 1; y < 15; y++) {
      const w = y < 8 ? Math.floor((y - 1) * 0.7) : Math.floor((15 - y) * 0.6);
      for (let x = 8 - w; x <= 8 + w; x++) put(x, y, x === 8 - w || x === 8 + w ? [40, 140, 170] : [110, 230, 244]);
    }
    put(7, 4, [240, 255, 255]); put(7, 5, [240, 255, 255]); put(6, 6, [200, 250, 255]);
  });
  sprite(I.APPLE, () => {
    blob(8, 9, 5.5, [210, 40, 40], [130, 20, 24], [255, 160, 150]);
    put(8, 3, [90, 60, 30]); put(8, 2, [90, 60, 30]); put(9, 2, [70, 150, 50]); put(10, 1, [70, 150, 50]);
  });
  const meat = (c, o) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dd = Math.hypot((x - 9) * 0.8, (y - 7) * 1.0);
      if (dd < 5) put(x, y, dd > 4 ? o : vary(c, 18));
    }
    for (let i = 0; i < 4; i++) { put(4 - i, 11 + i, [236, 230, 214]); put(5 - i, 11 + i, [200, 194, 178]); }
    put(1, 14, [236, 230, 214]); put(0, 15, [236, 230, 214]); put(1, 15, [236, 230, 214]);
  };
  sprite(I.MEAT_RAW, () => meat([214, 90, 96], [150, 50, 60]));
  sprite(I.MEAT_COOKED, () => meat([150, 92, 50], [96, 56, 28]));
  sprite(I.ESSENCE, () => {
    blob(8, 8, 5.5, [110, 60, 160], [60, 30, 96], [220, 190, 255]);
    put(8, 8, [190, 140, 255]); put(9, 7, [170, 120, 240]);
  });

  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ---------- Icons ----------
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

const iconCache = new Map();
// Data-URL icon for any item id: isometric cube for blocks, flat sprite otherwise.
export function itemIcon(atlas, id, size = 64) {
  if (iconCache.has(id)) return iconCache.get(id);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  if (id < 256 && BLOCKS[id].shape === 'cube' || id < 256 && BLOCKS[id].shape === 'fluid') {
    const def = BLOCKS[id];
    const s = size, k = s / 2 / 16;
    const face = (tile, shade, a, b, cc, dd, e, f) => {
      g.setTransform(a, b, cc, dd, e, f);
      g.drawImage(tileCanvas(atlas, tile, shade), 0, 0);
    };
    face(def.side, 0.78, k, k / 2, 0, k, 0, s / 4);
    face(def.side, 0.58, k, -k / 2, 0, k, s / 2, s / 2);
    face(def.top, 1.0, k, -k / 2, k, k / 2, 0, s / 4);
  } else {
    const tile = id < 256 ? BLOCKS[id].side : ITEMS[id].tile;
    g.drawImage(tileCanvas(atlas, tile, 1), 0, 0, size, size);
  }
  const url = c.toDataURL();
  iconCache.set(id, url);
  return url;
}

// Small HUD icons (hearts, hunger, air) drawn from pixel maps.
const HUD_MAPS = {
  heart: ['.XX...XX.', 'XRRX.XRRX', 'XRWRXRRRX', 'XRRRRRRRX', 'XRRRRRRRX', '.XRRRRRX.', '..XRRRX..', '...XRX...', '....X....'],
  food: ['....XX...', '...XGGX..', '..XXXXX..', '.XOOOOOX.', 'XOWOOOOOX', 'XOOOOOOOX', 'XOOOOOOOX', '.XOOOOOX.', '..XXXXX..'],
  air: ['..XXXXX..', '.XBBBBBX.', 'XBWWBBBBX', 'XBWBBBBBX', 'XBBBBBBBX', 'XBBBBBBBX', 'XBBBBBBBX', '.XBBBBBX.', '..XXXXX..'],
};
const HUD_COL = { X: [20, 14, 14], R: [220, 40, 50], W: [255, 230, 230], G: [80, 160, 60], O: [214, 140, 60], B: [120, 190, 255] };
export function hudIcon(kind, fill) {
  // fill: 'full' | 'half' | 'empty'
  const key = kind + fill;
  if (iconCache.has(key)) return iconCache.get(key);
  const map = HUD_MAPS[kind];
  const c = document.createElement('canvas');
  c.width = c.height = 9;
  const g = c.getContext('2d');
  const img = g.createImageData(9, 9);
  map.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    let col = HUD_COL[ch];
    const lit = fill === 'full' || (fill === 'half' && x < 5);
    if (ch !== 'X' && !lit) col = [50, 40, 40];
    const i = (y * 9 + x) * 4;
    img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
  }));
  g.putImageData(img, 0, 0);
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}

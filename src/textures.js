// Procedurally painted 32x32 texture atlas (all original art).
// Every surface is built from layered, tileable value noise mapped through
// muted natural color ramps, with grain, cracks and soft occlusion instead of
// flat color fields. UVs come from tileU/tileV below, in tile/16 units.
import { mulberry32 } from './noise.js';
import { T, BLOCKS, BOXES, isBlockId } from './blocks.js';
import { I, ITEMS, TOOL_TIERS } from './items.js';
import { BIOMES, BIOME } from './biomes.js';
import { STONES, WOODS, COLOURS, ORES, STORAGE, TOOL_TYPES, CROPS, ARMOR_SETS, planksKey, toolKey, armorKey } from './content.js';

export const TILE = 32;
// The atlas is ATLAS_TILES x ATLAS_TILES tiles: 4096 in all, room for plenty of mods.
export const ATLAS_TILES = 64;
export const ATLAS_SIZE = TILE * ATLAS_TILES;
export const MAX_TILE = ATLAS_TILES * ATLAS_TILES - 1;
/** Texture coordinates of a point in a tile; px is 0..16 across the tile. */
export const tileU = (tile, px) => ((tile % ATLAS_TILES) * 16 + px) / (ATLAS_TILES * 16);
export const tileV = (tile, px) => (Math.floor(tile / ATLAS_TILES) * 16 + px) / (ATLAS_TILES * 16);
/** Where a tile starts in the atlas, in pixels. */
export const tileX = (tile) => (tile % ATLAS_TILES) * TILE;
export const tileY = (tile) => Math.floor(tile / ATLAS_TILES) * TILE;
const N = TILE;

// Extra tiles registered by mods before the atlas is built: tileIndex -> Uint8ClampedArray(32*32*4).
export const EXTRA_TILES = new Map();

// ---------- math helpers ----------
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mul3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const add3 = (c, o) => [c[0] + o[0], c[1] + o[1], c[2] + o[2]];
const smooth = (t) => t * t * (3 - 2 * t);

function hash3(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const wrapi = (a, m) => ((a % m) + m) % m;
// Tileable value noise: cx, cy lattice cells across one tile.
function vnoise(x, y, cx, cy, seed) {
  const u = (x / N) * cx, v = (y / N) * cy;
  const i = Math.floor(u), j = Math.floor(v);
  const fu = smooth(u - i), fv = smooth(v - j);
  const i0 = wrapi(i, cx), i1 = wrapi(i + 1, cx), j0 = wrapi(j, cy), j1 = wrapi(j + 1, cy);
  const a = hash3(i0, j0, seed), b = hash3(i1, j0, seed), c = hash3(i0, j1, seed), d = hash3(i1, j1, seed);
  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}
function fbm(x, y, cells, oct, seed, cellsY = cells) {
  let sum = 0, amp = 1, tot = 0, cx = cells, cy = cellsY;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x, y, Math.min(cx, N), Math.min(cy, N), seed + o * 131) * amp;
    tot += amp; amp *= 0.5; cx *= 2; cy *= 2;
  }
  return sum / tot;
}
function ramp(stops, t) {
  t = clamp(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  return mix3(stops[i], stops[i + 1], t - i);
}

// Neutral grey-green with the same lightness, for textures the mesher tints by biome
// (grass top, grassy plants, most leaves): the biome colour is multiplied in.
const neutral = (c) => { const v = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) * 1.6; return [v * 0.94, v, v * 0.9]; };
const neutralPal = (pal) => pal.map(neutral);

// ---------- palettes ----------
const P = {
  dirt: [[62, 46, 35], [86, 64, 47], [108, 82, 60], [128, 100, 74], [146, 118, 88]],
  grass: [[48, 70, 34], [64, 88, 41], [80, 106, 48], [98, 124, 58], [122, 144, 74]],
  stone: [[82, 82, 84], [102, 101, 100], [120, 118, 115], [138, 136, 132], [156, 153, 148]],
  sand: [[170, 152, 112], [188, 170, 128], [202, 186, 144], [214, 200, 160], [226, 214, 178]],
  redSand: [[128, 66, 36], [148, 80, 44], [164, 94, 54], [178, 110, 66], [192, 128, 82]],
  water: [[28, 58, 92], [34, 70, 108], [44, 84, 124], [58, 100, 140], [86, 126, 162]],
  bark: [[44, 33, 24], [60, 46, 33], [78, 60, 42], [98, 77, 55], [118, 95, 69]],
  endGrain: [[120, 86, 54], [146, 110, 72], [168, 132, 90], [186, 150, 106]],
  planks: [[104, 74, 46], [128, 94, 59], [150, 114, 74], [170, 134, 90], [186, 152, 106]],
  oakLeaf: [[36, 62, 28], [50, 82, 35], [66, 102, 42], [86, 124, 54], [108, 144, 68]],
  birchLeaf: [[62, 88, 36], [82, 110, 45], [102, 130, 56], [124, 150, 70], [146, 168, 88]],
  pineLeaf: [[30, 56, 42], [40, 72, 52], [52, 88, 62], [68, 104, 74], [88, 122, 90]],
  snow: [[200, 208, 222], [216, 222, 234], [230, 235, 243], [242, 245, 250], [252, 253, 255]],
  brick: [[90, 42, 33], [114, 54, 40], [134, 68, 50], [152, 84, 62], [168, 102, 78]],
  mortar: [[124, 118, 108], [144, 138, 128], [162, 156, 146]],
  sky: [[34, 86, 98], [56, 128, 140], [92, 172, 180], [150, 214, 216], [212, 244, 242]],
  coal: [[16, 16, 18], [28, 28, 30], [44, 44, 47], [70, 70, 75]],
  bedrock: [[22, 22, 25], [38, 37, 38], [58, 56, 55], [82, 80, 76], [104, 101, 96]],
  cactus: [[40, 66, 38], [52, 84, 46], [66, 102, 56], [82, 118, 66], [100, 134, 80]],
  lampGlow: [[176, 108, 44], [214, 150, 66], [238, 192, 104], [250, 222, 156], [255, 242, 204]],
  bronze: [[48, 34, 22], [74, 54, 34], [98, 74, 46], [124, 96, 62]],
  gravel: [[78, 74, 70], [98, 93, 88], [118, 112, 105], [138, 131, 122], [156, 149, 140]],
  birch: [[176, 172, 160], [194, 190, 178], [210, 206, 195], [224, 221, 212], [236, 234, 228]],
  birchEnd: [[176, 150, 108], [196, 172, 128], [212, 190, 148], [224, 206, 168]],
  pineBark: [[40, 26, 20], [56, 37, 28], [74, 50, 36], [92, 64, 46], [110, 78, 56]],
  ice: [[118, 154, 194], [136, 172, 210], [154, 188, 222], [178, 208, 234], [206, 226, 244]],
  wood: [[96, 68, 40], [124, 90, 56], [152, 116, 76], [178, 142, 98]],
  steel: [[70, 70, 74], [98, 98, 102], [126, 125, 124], [156, 154, 150], [186, 184, 180]],
  handle: [[70, 48, 30], [98, 70, 44], [126, 94, 60], [152, 118, 80]],
  hide: [[78, 52, 32], [98, 66, 40], [118, 82, 50], [138, 100, 64], [156, 118, 80]],
  belly: [[160, 142, 112], [180, 162, 132], [198, 182, 152], [212, 198, 172]],
  bone: [[156, 142, 116], [182, 168, 142], [204, 192, 168], [222, 212, 192]],
  shadow: [[18, 17, 26], [28, 26, 38], [40, 36, 54], [54, 48, 70]],
};

export function buildAtlas() {
  const S = ATLAS_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const rnd = mulberry32(20261204);
  let ox = 0, oy = 0, seed = 1;

  const wrap = (v) => ((v % N) + N) % N;
  const at = (x, y) => ((oy + wrap(Math.floor(y))) * S + ox + wrap(Math.floor(x))) * 4;
  const set = (x, y, c, a = 255) => {
    const i = at(x, y);
    d[i] = clamp(c[0], 0, 255); d[i + 1] = clamp(c[1], 0, 255); d[i + 2] = clamp(c[2], 0, 255); d[i + 3] = a;
  };
  const get = (x, y) => { const i = at(x, y); return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const inb = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
  const put = (x, y, c, a = 255) => { if (inb(x, y)) set(x, y, c, a); };
  const scale = (x, y, k) => { const c = get(x, y); set(x, y, mul3(c, k), c[3]); };
  const tint = (x, y, c, t) => { const o = get(x, y); set(x, y, mix3(o, c, t), o[3]); };
  const ri = (n) => Math.floor(rnd() * n);
  // Natural grain: mostly luminance, with a little independent channel drift.
  const grain = (c, v) => {
    const o = (rnd() - 0.5) * v, k = v * 0.35;
    return [c[0] + o + (rnd() - 0.5) * k, c[1] + o + (rnd() - 0.5) * k, c[2] + o + (rnd() - 0.5) * k];
  };
  const each = (fn) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) fn(x, y, x + 0.5, y + 0.5); };
  const tile = (i, fn) => { ox = tileX(i); oy = tileY(i); seed += 17; fn(seed); };
  const clear = () => each((x, y) => set(x, y, [0, 0, 0], 0));
  // Random walk used for cracks, veins and fissures.
  const walk = (x, y, len, dx, dy, fn) => {
    for (let k = 0; k < len; k++) {
      fn(Math.round(x), Math.round(y), k);
      x += dx + (rnd() - 0.5) * 1.2; y += dy + (rnd() - 0.5) * 1.2;
    }
  };
  // Wrapped Voronoi: returns nearest index, d1 and d2.
  const voronoi = (pts, x, y, sx = 1, sy = 1) => {
    let d1 = 1e9, d2 = 1e9, best = 0;
    for (let i = 0; i < pts.length; i++) {
      let dx = Math.abs(x - pts[i].x), dy = Math.abs(y - pts[i].y);
      dx = Math.min(dx, N - dx) * sx; dy = Math.min(dy, N - dy) * sy;
      const dd = Math.hypot(dx, dy);
      if (dd < d1) { d2 = d1; d1 = dd; best = i; } else if (dd < d2) d2 = dd;
    }
    return [best, d1, d2];
  };

  // ---------- shared surfaces ----------
  const dirtAt = (s, px, py) => {
    const f = fbm(px, py, 4, 3, s) * 0.6 + fbm(px, py, 16, 1, s + 7) * 0.15 + rnd() * 0.25;
    return grain(ramp(P.dirt, f * 1.05 - 0.05), 6);
  };
  const dirt = (s) => {
    each((x, y, px, py) => set(x, y, dirtAt(s, px, py)));
    for (let k = 0; k < 9; k++) {                       // small stones
      const x = ri(N), y = ri(N), c = [[118, 108, 96], [96, 88, 80], [138, 126, 108]][ri(3)];
      const w = 1 + ri(2);
      for (let i = 0; i < w; i++) { set(x + i, y, grain(c, 10)); scale(x + i, y + 1, 0.72); }
      scale(x - 1, y, 0.85);
    }
    for (let k = 0; k < 40; k++) scale(ri(N), ri(N), 0.78);
  };
  const grassAt = (s, px, py) => {
    const f = fbm(px, py, 4, 3, s) * 0.45 + fbm(px, py, 16, 1, s + 9) * 0.25 + rnd() * 0.3;
    let c = ramp(P.grass, f * 1.1 - 0.05);
    const h = fbm(px, py, 2, 2, s + 3);             // patches drift toward dry olive
    c = mix3(c, [116, 118, 62], clamp((h - 0.45) * 0.7, 0, 0.28));
    return grain(c, 5);
  };
  const grassBlades = (n, yMax = N) => {
    for (let k = 0; k < n; k++) {
      let x = ri(N), y = ri(yMax);
      const len = 2 + ri(3), light = rnd() < 0.55;
      for (let i = 0; i < len; i++) {
        if (y < yMax) scale(x, y, light ? 1.1 + i * 0.04 : 0.84);
        y -= 1; if (rnd() < 0.3) x += rnd() < 0.5 ? -1 : 1;
      }
    }
  };
  const stoneAt = (s, px, py) => {
    let f = fbm(px, py, 3, 4, s) * 0.55 + fbm(px, py, 8, 2, s + 5) * 0.25 + rnd() * 0.2;
    f += Math.sin((py + fbm(px, py, 4, 2, s + 9) * 12) * 0.55) * 0.035;
    let c = ramp(P.stone, f * 1.15 - 0.08);
    const t = fbm(px, py, 2, 2, s + 3) - 0.5;          // faint warm/cool mineral tint
    c = add3(c, [t * 14, t * 4, -t * 10]);
    return grain(c, 5);
  };
  const stoneCracks = (n) => {
    for (let k = 0; k < n; k++) {
      const dx = rnd() < 0.5 ? 1 : -1;
      walk(ri(N), ri(N), 5 + ri(9), dx * 0.8, 0.45, (x, y) => { scale(x, y, 0.74); scale(x, y + 1, 1.07); });
    }
  };
  const stone = (s) => { each((x, y, px, py) => set(x, y, stoneAt(s, px, py))); stoneCracks(4); };
  const snowAt = (s, px, py) => grain(ramp(P.snow, fbm(px, py, 4, 3, s) * 0.6 + rnd() * 0.22 + 0.1), 3);
  // Overhanging top layer on side textures (grass, snow).
  const capSide = (s, topAt, base, shadowTint, minD, varD) => {
    base(s);
    for (let x = 0; x < N; x++) {
      let depth = minD + Math.floor(vnoise(x + 0.5, 0, 8, 1, s + 40) * varD);
      if (rnd() < 0.18) depth += 1 + ri(3);
      for (let y = 0; y < depth; y++) {
        let c = topAt(s, x + 0.5, y + 0.5);
        if (y >= depth - 2) c = mul3(c, 0.88);
        set(x, y, c);
      }
      tint(x, depth, shadowTint, 0.35); scale(x, depth, 0.72);
      scale(x, depth + 1, 0.86);
    }
  };
  const endRings = (s, ringPal, barkPal, ringFreq) => {
    each((x, y, px, py) => {
      const dx = px - 16, dy = py - 16;
      const r = Math.hypot(dx, dy) + (fbm(px, py, 4, 2, s) - 0.5) * 3;
      if (r > 13.4) {
        set(x, y, grain(ramp(barkPal, fbm(px, py, 8, 2, s + 1) * 0.8 + rnd() * 0.2), 6));
      } else {
        const ring = (Math.sin(r * ringFreq) + 1) / 2;
        let c = ramp(ringPal, 0.25 + ring * 0.45 + rnd() * 0.15 - (r / 13) * 0.12);
        if (r > 12.4) c = mul3(c, 0.8);
        set(x, y, grain(c, 4));
      }
    });
    for (let k = 0; k < 2; k++) {                       // drying checks
      const a = rnd() * Math.PI * 2, len = 6 + ri(5);
      for (let i = 2; i < len; i++) scale(16 + Math.cos(a) * i, 16 + Math.sin(a) * i, 0.7);
    }
  };
  const leaves = (s, pal, holes, needles) => {
    each((x, y, px, py) => {
      const f = fbm(px, py, 8, 2, s);
      const c = grain(mul3(ramp(pal, f * 0.4), needles ? 0.7 : 0.62), 5);
      set(x, y, c, f + rnd() * 0.35 > 1 - holes ? 0 : 255);
    });
    const count = needles ? 150 : 70;
    for (let k = 0; k < count; k++) {
      const cx = rnd() * N, cy = rnd() * N, tone = rnd() * 0.5;
      if (needles) {
        const dir = rnd() < 0.5 ? 1 : -1, len = 3 + ri(3);
        for (let i = 0; i < len; i++) set(cx + i * dir, cy + i, grain(ramp(pal, tone + 0.25 + (len - i) * 0.05), 6));
        continue;
      }
      const ang = rnd() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      const L = 2.2 + rnd() * 1.6, W = 1.2 + rnd() * 0.5;
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        const lu = x * ca + y * sa, lv = -x * sa + y * ca;
        if ((lu / L) ** 2 + (lv / W) ** 2 > 1) continue;
        const f = tone + 0.3 - (y / 4) * 0.18 - lv * 0.04 + rnd() * 0.1;
        set(cx + x, cy + y, grain(ramp(pal, f), 5));
      }
    }
  };
  const clay = (pal, s) => each((x, y, px, py) => {
    const f = 0.5 + (fbm(px, py, 2, 3, s, 16) - 0.5) * 0.55 + (fbm(px, py, 8, 2, s + 2) - 0.5) * 0.2 + (rnd() - 0.5) * 0.14;
    set(x, y, grain(ramp(pal, f), 4));
  });
  const ore = (s, n, draw) => {
    stone(s);
    for (let k = 0; k < n; k++) {
      const cx = 4 + ri(24), cy = 4 + ri(24);
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y < 14) scale(cx + x, cy + y, 0.9);
      draw(cx, cy);
    }
  };

  // ---------- terrain ----------
  tile(T.DIRT, dirt);
  tile(T.GRASS_TOP, (s) => { each((x, y, px, py) => set(x, y, neutral(grassAt(s, px, py)))); grassBlades(90); });
  tile(T.GRASS_SIDE, (s) => capSide(s, grassAt, dirt, [30, 24, 18], 6, 5));
  tile(T.STONE, stone);
  tile(T.SAND, (s) => {
    each((x, y, px, py) => {
      const ripple = Math.sin(py * 0.9 + fbm(px, py, 2, 2, s) * 9) * 0.05;
      set(x, y, grain(ramp(P.sand, fbm(px, py, 4, 2, s + 1) * 0.35 + rnd() * 0.55 + ripple), 5));
    });
    for (let k = 0; k < 30; k++) scale(ri(N), ri(N), rnd() < 0.6 ? 0.84 : 1.1);
  });
  tile(T.RED_SAND, (s) => {
    each((x, y, px, py) => {
      const ripple = Math.sin(py * 0.9 + fbm(px, py, 2, 2, s) * 9) * 0.05;
      set(x, y, grain(ramp(P.redSand, fbm(px, py, 4, 2, s + 1) * 0.35 + rnd() * 0.55 + ripple), 5));
    });
    for (let k = 0; k < 30; k++) scale(ri(N), ri(N), rnd() < 0.6 ? 0.84 : 1.1);
  });
  tile(T.WATER, (s) => {
    each((x, y, px, py) => {
      const f = fbm(px, py, 2, 3, s, 8) * 0.75 + fbm(px, py, 8, 1, s + 4) * 0.15 + rnd() * 0.1;
      set(x, y, grain(ramp(P.water, f), 3));
    });
    for (let k = 0; k < 9; k++) {
      const x = ri(N), y = ri(N), len = 3 + ri(6);
      for (let i = 0; i < len; i++) tint(x + i, y, [120, 158, 186], 0.35 * Math.sin((i + 0.5) / len * Math.PI));
    }
  });
  tile(T.GRAVEL, (s) => {
    const pts = Array.from({ length: 30 }, () => ({ x: rnd() * N, y: rnd() * N, t: 0.2 + rnd() * 0.7, h: rnd() - 0.5 }));
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px + (vnoise(px, py, 8, 8, s) - 0.5) * 2, py);
      const e = d2 - d1;
      if (e < 0.9) { set(x, y, grain(ramp(P.gravel, 0.05), 6)); return; }
      const p = pts[b];
      let c = ramp(P.gravel, p.t + (rnd() - 0.5) * 0.15);
      c = add3(c, [p.h * 22, p.h * 8, -p.h * 10]);
      c = mul3(c, 0.78 + 0.22 * Math.sqrt(clamp(e / 3)));
      set(x, y, grain(c, 5));
    });
  });
  tile(T.CLAY_ORANGE, (s) => clay([[134, 70, 40], [150, 82, 48], [166, 94, 56], [180, 108, 66]], s));
  tile(T.CLAY_CREAM, (s) => clay([[170, 144, 118], [186, 160, 134], [200, 174, 148], [212, 188, 162]], s));
  tile(T.CLAY_BROWN, (s) => clay([[78, 52, 38], [92, 62, 46], [106, 72, 54], [120, 84, 64]], s));
  tile(T.BEDROCK, (s) => {
    const pts = Array.from({ length: 14 }, () => ({ x: rnd() * N, y: rnd() * N, t: rnd() }));
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px, py);
      const f = pts[b].t * 0.5 + fbm(px, py, 8, 2, s) * 0.3 + rnd() * 0.25 - (d2 - d1 < 1.2 ? 0.35 : 0);
      set(x, y, grain(ramp(P.bedrock, f), 6));
    });
  });
  tile(T.SNOW, (s) => {
    each((x, y, px, py) => set(x, y, snowAt(s, px, py)));
    for (let k = 0; k < 14; k++) set(ri(N), ri(N), [255, 255, 255]);
  });
  tile(T.SNOW_SIDE, (s) => capSide(s, snowAt, dirt, [70, 90, 130], 5, 5));
  tile(T.ICE, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(P.ice, fbm(px, py, 3, 3, s) * 0.65 + rnd() * 0.1 + 0.15), 3)));
    for (let k = 0; k < 4; k++) {
      const dx = (rnd() - 0.5) * 2, dy = (rnd() - 0.5) * 2;
      walk(ri(N), ri(N), 8 + ri(12), dx, dy, (x, y) => { tint(x, y, [222, 236, 248], 0.7); scale(x + 1, y, 0.92); });
    }
    for (let k = 0; k < 10; k++) tint(ri(N), ri(N), [214, 230, 246], 0.5);
  });

  // ---------- wood ----------
  tile(T.LOG_SIDE, (s) => each((x, y, px, py) => {
    const r = 1 - Math.abs(fbm(px, py, 6, 3, s, 1) * 2 - 1);
    const f = Math.pow(r, 0.8) * 0.72 + fbm(px, py, 4, 2, s + 1) * 0.12 + rnd() * 0.16;
    set(x, y, grain(ramp(P.bark, f), 5));
  }));
  tile(T.LOG_TOP, (s) => endRings(s, P.endGrain, P.bark, 1.5));
  tile(T.BIRCH_SIDE, (s) => {
    each((x, y, px, py) => {
      let c = ramp(P.birch, fbm(px, py, 4, 3, s, 8) * 0.55 + rnd() * 0.22 + 0.2);
      c = mix3(c, [206, 184, 156], clamp((fbm(px, py, 3, 2, s + 5) - 0.6) * 1.5, 0, 0.35)); // warm peel
      set(x, y, grain(c, 4));
    });
    for (let k = 0; k < 2; k++) {                       // dark knots
      const cx = ri(N), cy = ri(N), w = 4 + ri(4);
      for (let y = -2; y <= 2; y++) for (let x = -w; x <= w; x++) {
        const bow = Math.abs(x) / w * 1.4;           // shallow chevron "eye"
        if ((x / w) ** 2 + ((y + bow) / 1.3) ** 2 < 1) tint(cx + x, cy + y, [60, 56, 50], 0.55 + rnd() * 0.25);
      }
    }
    for (let k = 0; k < 16; k++) {                      // lenticels
      const x = ri(N), y = ri(N), len = 2 + ri(7), th = rnd() < 0.3 ? 2 : 1;
      for (let i = 0; i < len; i++) for (let t = 0; t < th; t++) {
        const edge = i === 0 || i === len - 1;
        tint(x + i, y + t, edge ? [104, 98, 90] : [46, 43, 40], edge ? 0.6 : 0.9);
      }
    }
  });
  tile(T.BIRCH_TOP, (s) => endRings(s, P.birchEnd, P.birch, 1.7));
  tile(T.PINE_SIDE, (s) => {
    const pts = Array.from({ length: 12 }, () => ({ x: rnd() * N, y: rnd() * N, t: 0.35 + rnd() * 0.5 }));
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px + (vnoise(px, py, 4, 8, s) - 0.5) * 3, py, 1.4, 0.45);
      const e = d2 - d1;
      let f = pts[b].t + (fbm(px, py, 8, 2, s + 1, 16) - 0.5) * 0.3 + rnd() * 0.12;
      if (e < 1.1) f = 0.05 + rnd() * 0.1;
      else f *= 0.8 + 0.2 * clamp(e / 3);
      set(x, y, grain(ramp(P.pineBark, f), 5));
    });
  });
  tile(T.PINE_TOP, (s) => endRings(s, [[104, 72, 46], [126, 90, 60], [146, 108, 74], [162, 124, 88]], P.pineBark, 1.9));
  tile(T.PLANKS, (s) => {
    const tone = [0, 1, 2, 3].map(() => 0.35 + rnd() * 0.3);
    const joint = [0, 1, 2, 3].map((b) => (b * 13 + 5 + ri(4)) % N);
    each((x, y, px, py) => {
      const b = y >> 3, r = y & 7;
      const g = fbm(px + b * 7, py, 2, 3, s + b, 16);
      let f = tone[b] + (g - 0.5) * 0.55 + rnd() * 0.08;
      if (r === 7) f = 0.02 + rnd() * 0.06;
      else if (r === 0) f += 0.08;
      else if (r === 6) f -= 0.08;
      if (x === joint[b] && r !== 7) f = 0.08;
      else if (x === joint[b] + 1 && r !== 7) f += 0.06;
      set(x, y, grain(ramp(P.planks, f), 4));
    });
    for (let b = 0; b < 4; b++) for (const dx of [-3, 4]) {
      put(wrap(joint[b] + dx), b * 8 + 3, [58, 46, 38]);
    }
  });

  // ---------- foliage ----------
  tile(T.LEAVES, (s) => leaves(s, neutralPal(P.oakLeaf), 0.22, false));
  tile(T.BIRCH_LEAVES, (s) => leaves(s, neutralPal(P.birchLeaf), 0.26, false));
  tile(T.PINE_LEAVES, (s) => leaves(s, neutralPal(P.pineLeaf), 0.14, true));
  tile(T.TALL_GRASS, () => {
    clear();
    for (let b = 0; b < 16; b++) {
      let x = 3 + rnd() * 26;
      const h = 10 + ri(19), lean = (rnd() - 0.5) * 0.9, olive = rnd() < 0.3;
      for (let k = 0; k < h; k++) {
        const t = k / h;
        let c = ramp(P.grass, 0.1 + t * 0.75 + rnd() * 0.1);
        if (olive) c = mix3(c, [126, 124, 64], 0.35);
        c = neutral(c);
        put(Math.round(x), N - 1 - k, grain(c, 5));
        if (t < 0.2) put(Math.round(x) + 1, N - 1 - k, grain(mul3(c, 0.85), 5));
        x += lean * t;
      }
    }
  });
  const flower = (petals, center, nPetals) => {
    clear();
    let x = 16;
    for (let y = N - 1; y > 15; y--) {                 // gently curved stem
      put(Math.round(x), y, grain(ramp(P.grass, 0.3 + (N - y) / 60), 5));
      x += Math.sin(y * 0.3) * 0.15;
    }
    const leaf = (cx, cy, dir) => {
      for (let i = 0; i < 6; i++) {
        const w = Math.sin((i + 0.5) / 6 * Math.PI) * 1.6;
        for (let j = -w; j <= w; j += 1) put(Math.round(cx + i * dir), Math.round(cy - i * 0.6 + j), grain(ramp(P.grass, 0.45 + j * -0.12), 5));
      }
    };
    leaf(16, 26, -1); leaf(17, 23, 1);
    for (let k = 0; k < nPetals; k++) {
      const a = (k / nPetals) * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a);
      for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
        const lu = x * ca + y * sa, lv = -x * sa + y * ca;
        if (lu < 0 || ((lu - 2.3) / 2.6) ** 2 + (lv / 1.7) ** 2 > 1) continue;
        put(16 + x, 14 + y, grain(ramp(petals, 0.15 + lu / 5.5 - y * 0.04 + rnd() * 0.1), 6));
      }
    }
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      put(16 + x, 14 + y, grain(ramp(center, 0.6 - (x + y) * 0.15 + rnd() * 0.15), 6));
    }
  };
  tile(T.FLOWER_RED, () => flower([[104, 22, 28], [144, 36, 38], [176, 58, 52], [198, 90, 78]], [[150, 104, 36], [196, 156, 64], [226, 196, 102]], 6));
  tile(T.FLOWER_YELLOW, () => flower([[150, 108, 28], [190, 146, 40], [214, 178, 64], [232, 204, 104]], [[78, 48, 22], [110, 72, 32], [140, 96, 46]], 8));
  tile(T.DEAD_BUSH, () => {
    clear();
    const twig = (x, y, ang, len, depth) => {
      for (let i = 0; i < len; i++) {
        put(Math.round(x), Math.round(y), grain(ramp([[74, 56, 38], [100, 76, 52], [128, 100, 70], [148, 120, 88]], 0.2 + i / len * 0.6), 8));
        x += Math.cos(ang); y += Math.sin(ang); ang += (rnd() - 0.5) * 0.4;
        if (depth < 3 && rnd() < 0.18) twig(x, y, ang + (rnd() < 0.5 ? -0.7 : 0.7), len * 0.6, depth + 1);
      }
    };
    for (let k = 0; k < 5; k++) twig(16 + (rnd() - 0.5) * 4, N - 1, -Math.PI / 2 + (k - 2) * 0.35, 10 + ri(8), 0);
  });
  tile(T.CACTUS_SIDE, (s) => {
    each((x, y, px, py) => {
      const dx = ((x % 8) - 3.5) / 4, rib = 1 - dx * dx;
      const f = 0.2 + rib * 0.45 + (fbm(px, py, 4, 2, s, 8) - 0.5) * 0.25 + rnd() * 0.1;
      set(x, y, grain(ramp(P.cactus, f), 4));
    });
    for (let r = 0; r < 4; r++) for (let y = (r * 3) % 6 + 2; y < N; y += 6) {
      put(r * 8 + 3, y, [206, 198, 162]); put(r * 8 + 4, y - 1, [178, 170, 136]);
    }
  });
  tile(T.CACTUS_TOP, (s) => {
    each((x, y, px, py) => {
      const dx = px - 16, dy = py - 16, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      let f = 0.45 + Math.cos(a * 8) * 0.15 * clamp(r / 10) + (r < 4 ? 0.2 : 0) + rnd() * 0.1 + (fbm(px, py, 8, 1, s) - 0.5) * 0.15;
      if (r > 14.5) f -= 0.25;
      set(x, y, grain(ramp(P.cactus, f), 4));
    });
    for (let k = 0; k < 8; k++) for (const r of [7, 12]) {
      const a = (k / 8) * Math.PI * 2;
      put(Math.round(16 + Math.cos(a) * r), Math.round(16 + Math.sin(a) * r), [206, 198, 162]);
    }
  });

  // ---------- built blocks ----------
  tile(T.COBBLE, (s) => {
    const pts = Array.from({ length: 11 }, () => ({ x: rnd() * N, y: rnd() * N, t: 0.25 + rnd() * 0.6, h: rnd() - 0.5 }));
    each((x, y, px, py) => {
      const qx = px + (fbm(px, py, 4, 2, s) - 0.5) * 5, qy = py + (fbm(px, py, 4, 2, s + 1) - 0.5) * 5;
      const [b, d1, d2] = voronoi(pts, qx, qy);
      const e = d2 - d1;
      if (e < 0.95) { set(x, y, grain(ramp([[48, 47, 46], [62, 60, 58], [76, 74, 70]], rnd()), 4)); return; }
      const p = pts[b];
      let dy = py - p.y; if (dy > N / 2) dy -= N; if (dy < -N / 2) dy += N;
      let c = ramp(P.stone, p.t + (fbm(px, py, 8, 2, s + 2) - 0.5) * 0.35 + (rnd() - 0.5) * 0.12);
      c = add3(c, [p.h * 12, p.h * 4, -p.h * 10]);
      c = mul3(c, (0.72 + 0.28 * Math.sqrt(clamp(e / 4.5))) * (1 - clamp(dy / 9, -1, 1) * 0.06));
      set(x, y, grain(c, 5));
    });
  });
  tile(T.BRICK, (s) => {
    const tone = [];
    each((x, y, px, py) => {
      const row = y >> 3, off = row % 2 ? 8 : 0;
      const bx = (x + off) % 16, by = y & 7;
      if (by === 7 || bx === 15) { set(x, y, grain(ramp(P.mortar, fbm(px, py, 8, 2, s) * 0.6 + rnd() * 0.4), 6)); return; }
      const key = row * 4 + Math.floor((x + off) / 16) % 2;
      if (tone[key] === undefined) tone[key] = 0.25 + rnd() * 0.5;
      let f = tone[key] + (fbm(px, py, 8, 2, s + 1) - 0.5) * 0.3 + rnd() * 0.12;
      if (by === 6 || bx === 14) f -= 0.1;
      else if (by === 0 || bx === 0) f += 0.06;
      set(x, y, grain(ramp(P.brick, f), 5));
    });
    for (let k = 0; k < 10; k++) {                      // chipped corners
      const row = ri(4), off = row % 2 ? 8 : 0, col = ri(2);
      const cx = col * 16 - off + (rnd() < 0.5 ? 0 : 14), cy = row * 8 + (rnd() < 0.5 ? 0 : 6);
      set(cx, cy, grain(ramp(P.mortar, 0.4), 6));
    }
  });
  tile(T.GLASS, () => {
    clear();
    each((x, y) => {
      const e = Math.min(x, y, N - 1 - x, N - 1 - y);
      if (e === 0) set(x, y, grain([150, 168, 172], 8));
      else if (e === 1) set(x, y, grain([196, 212, 216], 6));
    });
    for (const [x0, y0, len] of [[6, 11, 6], [8, 12, 3], [19, 26, 7], [22, 26, 3]]) {
      for (let i = 0; i < len; i++) put(x0 + i, y0 - i, [214, 226, 230]);
    }
  });
  tile(T.LAMP, (s) => {
    each((x, y, px, py) => {
      const e = Math.min(x, y, N - 1 - x, N - 1 - y);
      if (e < 2 || x === 15 || x === 16 || y === 15 || y === 16) {
        set(x, y, grain(ramp(P.bronze, (e === 0 ? 0.15 : 0.5) + fbm(px, py, 8, 2, s) * 0.3 + rnd() * 0.15), 6));
        return;
      }
      const cx = x < 16 ? 8.5 : 24, cy = y < 16 ? 8.5 : 24;
      const g = 1 - Math.hypot(px - cx, py - cy) / 9;
      set(x, y, grain(ramp(P.lampGlow, 0.15 + g * 0.65 + (fbm(px, py, 4, 2, s + 1) - 0.5) * 0.25), 4));
    });
  });
  tile(T.ORE, (s) => ore(s, 4, (cx, cy) => {
    for (let k = 0; k < 3; k++) {
      const sx = cx + ri(5) - 2, sy = cy + ri(5) - 2, sz = 1.5 + rnd() * 1.6;
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
        if (Math.abs(x) + Math.abs(y) * 0.65 > sz) continue;
        set(sx + x, sy + y, grain(ramp(P.sky, 0.45 + (-x - y) * 0.12 + rnd() * 0.15), 5));
      }
    }
  }));
  tile(T.COAL_ORE, (s) => ore(s, 6, (cx, cy) => {
    for (let k = 0; k < 4; k++) {
      const nx = cx + ri(7) - 3, ny = cy + ri(7) - 3, r = 0.8 + rnd() * 1.1;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
        if (x * x + y * y > r * r + rnd() * 1.2) continue;
        set(nx + x, ny + y, grain(ramp(P.coal, 0.35 + (-x - y) * 0.1 + rnd() * 0.2), 4));
      }
      if (rnd() < 0.6) set(nx - 1, ny - 1, [98, 98, 104]);
    }
  }));
  tile(T.TORCH, () => {
    clear();
    for (let y = 16; y < N; y++) for (let x = 14; x < 18; x++) {
      put(x, y, grain(ramp(P.wood, 0.7 - (x - 14) * 0.18 + rnd() * 0.08), 6));
    }
    for (let y = 9; y < 17; y++) for (let x = 13; x < 19; x++) {
      const dx = x + 0.5 - 16, dy = y - 9;
      const w = 1 + dy * 0.45;
      if (Math.abs(dx) > w) continue;
      const heat = clamp(1 - Math.abs(dx) / (w + 0.5) * 0.6 - (8 - dy) / 14);
      put(x, y, ramp([[196, 92, 34], [236, 146, 54], [252, 204, 112], [255, 240, 196]], heat));
    }
    for (let x = 14; x < 18; x++) put(x, 16, [70, 46, 30]);
  });

  // Mining cracks: 10 progressively broken overlays.
  const crackRnd = mulberry32(99);
  const cracks = [];
  for (let st = 0; st < 10; st++) {
    tile(T.CRACK0 + st, () => {
      clear();
      while (cracks.length < (st + 1) * 3) {
        let x = 8 + Math.floor(crackRnd() * 16), y = 8 + Math.floor(crackRnd() * 16);
        const ang = crackRnd() * Math.PI * 2, path = [];
        const len = 6 + Math.floor(crackRnd() * 10);
        for (let k = 0; k < len; k++) {
          path.push([Math.round(x), Math.round(y)]);
          x += Math.cos(ang) + (crackRnd() - 0.5) * 1.4; y += Math.sin(ang) + (crackRnd() - 0.5) * 1.4;
        }
        cracks.push(path);
      }
      for (const p of cracks) for (const [x, y] of p) put(x, y, [14, 12, 10], 220);
    });
  }

  // ---------- creatures ----------
  const fur = (pal, s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(pal, fbm(px, py, 4, 2, s, 8) * 0.5 + rnd() * 0.25 + 0.15), 5)));
    for (let k = 0; k < 120; k++) {
      const x = ri(N), y = ri(N), k2 = rnd() < 0.5 ? 0.86 : 1.1;
      for (let i = 0; i < 3; i++) scale(x, y + i, k2);
    }
  };
  tile(T.BUCK_HIDE, (s) => {
    fur(P.hide, s);
    for (let k = 0; k < 9; k++) {
      const cx = ri(N), cy = ri(N);
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x * x + y * y < 2) tint(cx + x, cy + y, [190, 172, 140], 0.75);
    }
  });
  tile(T.BUCK_BELLY, (s) => fur(P.belly, s));
  tile(T.BUCK_FACE, (s) => {
    fur(P.hide, s);
    for (let y = 17; y < N; y++) for (let x = 7; x < 25; x++) {
      if (((x + 0.5 - 16) / 9) ** 2 + ((y + 0.5 - 28) / 11) ** 2 < 1) tint(x, y, ramp(P.belly, 0.5 + rnd() * 0.3), 0.85);
    }
    for (const ex of [6, 22]) {
      for (let y = 10; y < 14; y++) for (let x = ex; x < ex + 4; x++) set(x, y, [20, 16, 14]);
      set(ex + 1, 10, [210, 206, 200]);
    }
    for (let y = 23; y < 27; y++) for (let x = 13; x < 19; x++) set(x, y, grain([36, 28, 24], 6));
    for (let x = 12; x < 20; x++) scale(x, 29, 0.7);
  });
  tile(T.ANTLER, (s) => each((x, y, px, py) => set(x, y, grain(ramp(P.bone, fbm(px, py, 8, 2, s, 2) * 0.6 + rnd() * 0.25 + 0.1), 5))));
  tile(T.HOLLOW_SKIN, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(P.shadow, fbm(px, py, 3, 4, s) * 0.8 + rnd() * 0.15), 4)));
    for (let k = 0; k < 7; k++) walk(ri(N), ri(N), 8 + ri(8), (rnd() - 0.5) * 0.6, 1, (x, y) => tint(x, y, [86, 58, 118], 0.55));
  });
  tile(T.HOLLOW_FACE, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(P.shadow, fbm(px, py, 3, 3, s) * 0.6 + rnd() * 0.1), 4)));
    for (const ex of [6, 20]) {
      for (let y = 9; y < 18; y++) for (let x = ex - 2; x < ex + 8; x++) {
        const dd = Math.hypot((x + 0.5 - (ex + 3)) / 1.6, y + 0.5 - 13);
        if (dd < 4.5) tint(x, y, [70, 150, 156], 0.3 * (1 - dd / 4.5));
      }
      for (let y = 12; y < 15; y++) for (let x = ex; x < ex + 6; x++) set(x, y, y === 13 && x > ex && x < ex + 5 ? [224, 255, 252] : [118, 226, 222]);
    }
    for (let x = 10; x < 22; x++) set(x, 24 + (x % 3 === 0 ? 1 : 0), [12, 10, 18]);
  });

  // ---------- item sprites ----------
  // Shapes are drawn as fields over local coordinates, then given a soft,
  // color-matched outline so they read clearly in slots and in hand.
  const outline = () => {
    const solid = new Uint8Array(N * N);
    each((x, y) => { solid[y * N + x] = get(x, y)[3] > 0 ? 1 : 0; });
    each((x, y) => {
      if (solid[y * N + x]) return;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (inb(nx, ny) && solid[ny * N + nx]) { set(x, y, mul3(get(nx, ny), 0.38)); return; }
      }
    });
  };
  // Each item's sprite goes in its own tile (ITEMS[id].tile: 80.. for the first items, 768.. for later ones).
  const sprite = (id, fn) => tile(ITEMS[id].tile, (s) => {
    clear();
    each((x, y, px, py) => {
      const u = ((px - 4) - (py - 28)) * Math.SQRT1_2, v = ((px - 4) + (py - 28)) * Math.SQRT1_2;
      const c = fn(px, py, u, v, s);
      if (c) set(x, y, grain(c, 4));
    });
    outline();
  });
  const handleAt = (u, v, len) => (u >= 0 && u <= len && Math.abs(v) < 1.6
    ? ramp(P.handle, 0.55 - v * 0.2 + (Math.sin(u * 2.3) * 0.05)) : null);
  const MAT = { wood: P.wood, stone: P.steel, sky: P.sky };
  // Tool heads by type, in a palette: per-pixel functions for sprite().
  const TOOL_SHAPES = {
    pickaxe: (pal) => (px, py, u, v) => {
      const uc = u - 25 + 0.045 * v * v, half = Math.max(0.8, 2.1 - Math.abs(v) * 0.1);
      if (Math.abs(v) < 12 && Math.abs(uc) < half) return ramp(pal, 0.5 + (uc / half) * 0.2 - Math.abs(v) * 0.012 + rnd() * 0.06);
      return handleAt(u, v, 24);
    },
    axe: (pal) => (px, py, u, v) => {
      const t = (-v - 1.5) / 8.5;
      if (t >= 0 && t <= 1 && u > 21 - t * 2.5 && u < 26.5 + t * 1.5) return ramp(pal, 0.35 + t * 0.4 + (t > 0.85 ? 0.15 : 0) + rnd() * 0.06);
      if (v > 1.4 && v < 3.6 && u > 22 && u < 25.5) return ramp(pal, 0.3);
      return handleAt(u, v, 26);
    },
    shovel: (pal) => (px, py, u, v) => {
      if (((u - 25.5) / 6.2) ** 2 + (v / 4.6) ** 2 < 1) {
        return ramp(pal, 0.5 - v * 0.05 + (u - 25) * 0.02 + (Math.abs(v) < 0.6 ? 0.1 : 0) + rnd() * 0.06);
      }
      if (u > 18.5 && u < 20.5 && Math.abs(v) < 1.3) return ramp(pal, 0.25);
      return handleAt(u, v, 20);
    },
    sword: (pal) => (px, py, u, v) => {
      const half = 2.0 * Math.min(1, (33 - u) / 5);
      if (u > 11 && u < 33 && Math.abs(v) < half) return ramp(pal, (Math.abs(v) < 0.5 ? 0.7 : v < 0 ? 0.6 : 0.38) + rnd() * 0.05);
      if (u >= 9 && u <= 11 && Math.abs(v) < 5.5) return ramp(P.steel, 0.25 + (v < 0 ? 0.15 : 0));
      if (u >= 2.5 && u < 9 && Math.abs(v) < 1.3) return ramp(P.handle, Math.floor(u) % 2 ? 0.3 : 0.55);
      if (Math.hypot(u - 1.5, v) < 1.8) return ramp(P.steel, 0.35);
      return null;
    },
  };
  const tools = (k, mat) => {
    const pal = MAT[mat];
    sprite(I.PICK_WOOD + k, TOOL_SHAPES.pickaxe(pal));
    sprite(I.AXE_WOOD + k, TOOL_SHAPES.axe(pal));
    sprite(I.SHOVEL_WOOD + k, TOOL_SHAPES.shovel(pal));
    sprite(I.SWORD_WOOD + k, TOOL_SHAPES.sword(pal));
  };
  tools(0, 'wood'); tools(1, 'stone'); tools(2, 'sky');
  sprite(I.STICK, (px, py, u, v) => handleAt(u, v, 29));
  sprite(I.COAL, (px, py, u, v, s) => {
    const dx = px - 16, dy = py - 17, a = Math.atan2(dy, dx);
    const r0 = 9 + 1.5 * Math.sin(a * 3 + 1) + Math.sin(a * 5 + 2);
    if (Math.hypot(dx, dy) > r0) return null;
    const facet = Math.floor(vnoise(px, py, 4, 4, s) * 4) / 4;
    return ramp(P.coal, 0.15 + facet * 0.35 + (1 - (px + py) / 32) * 0.3 + rnd() * 0.08);
  });
  sprite(I.SHARD, (px, py) => {
    const a = 0.35, lx = (px - 16) * Math.cos(a) - (py - 16) * Math.sin(a), ly = (px - 16) * Math.sin(a) + (py - 16) * Math.cos(a);
    if (Math.abs(ly) > 13) return null;
    const w = 6 * Math.pow(1 - Math.abs(ly) / 13, 0.6);
    if (Math.abs(lx) > w) return null;
    return ramp(P.sky, (lx < 0 ? 0.65 : 0.35) + (Math.abs(lx) < 0.7 ? 0.25 : 0) - ly * 0.01);
  });
  const sphere = (px, py, cx, cy, r) => {
    const dx = (px - cx) / r, dy = (py - cy) / r, q = dx * dx + dy * dy;
    if (q > 1) return null;
    const nz = Math.sqrt(1 - q);
    return clamp(-dx * 0.5 - dy * 0.6 + nz * 0.62);
  };
  sprite(I.APPLE, (px, py) => {
    if (Math.abs(px - 16.5) < 1 && py > 3 && py < 9) return [86, 60, 36];
    if (((px - 21) / 3.6) ** 2 + ((py - 5.5) / 1.8) ** 2 < 1) return ramp(P.oakLeaf, 0.6 - (py - 5.5) * 0.15);
    const l = sphere(px, py * 1.05, 16, 19.5, 10.5);
    if (l === null) return null;
    return ramp([[84, 16, 20], [132, 28, 30], [170, 48, 42], [198, 86, 66], [220, 142, 116]], 0.12 + l * 0.8);
  });
  const meat = (pal, streak) => (px, py, u, v, s) => {
    const a = -0.5, lx = (px - 19) * Math.cos(a) - (py - 13) * Math.sin(a), ly = (px - 19) * Math.sin(a) + (py - 13) * Math.cos(a);
    if ((lx / 9.5) ** 2 + (ly / 7.5) ** 2 < 1) {
      const f = 0.3 + (1 - (px + py) / 40) * 0.4 + rnd() * 0.08;
      const st = vnoise(px, py, 8, 8, s) > 0.7;
      return st ? streak : ramp(pal, f);
    }
    const t = ((px - 10) * -0.7 + (py - 20) * 0.7) / 1;
    const perp = Math.abs((px - 10) * 0.7 + (py - 20) * 0.7);
    if (t > 0 && t < 8 && perp < 1.4) return ramp(P.bone, 0.75 - t * 0.03);
    if (Math.hypot(px - 3.2, py - 25.5) < 2 || Math.hypot(px - 5.5, py - 27.8) < 2) return ramp(P.bone, 0.6);
    return null;
  };
  sprite(I.MEAT_RAW, meat([[110, 36, 40], [150, 56, 58], [182, 82, 80], [206, 124, 116]], [214, 186, 176]));
  sprite(I.MEAT_COOKED, meat([[66, 36, 20], [98, 56, 30], [128, 80, 44], [154, 106, 62]], [48, 28, 16]));
  sprite(I.ESSENCE, (px, py) => {
    const dx = px - 16, dy = py - 16, r = Math.hypot(dx, dy);
    if (r > 9.5) return null;
    const sw = Math.sin(Math.atan2(dy, dx) * 3 + r * 0.8) * 0.15;
    return ramp([[38, 20, 60], [70, 38, 106], [112, 72, 162], [168, 132, 216], [222, 204, 250]], 0.2 + (1 - r / 9.5) * 0.55 + sw + (-dx - dy) * 0.01);
  });

  // ---------- natural blocks (2.5) ----------
  // Drawn after everything else so the tiles above keep their random streams.
  const NP = {
    slate: [[40, 46, 58], [52, 59, 72], [64, 72, 86], [78, 87, 100], [96, 104, 116]],
    deep: [[22, 21, 28], [32, 31, 38], [42, 41, 48], [54, 52, 60], [68, 66, 74]],
    granite: [[132, 96, 90], [152, 112, 104], [170, 128, 118], [186, 144, 132], [200, 162, 150]],
    lime: [[164, 156, 130], [180, 172, 146], [194, 186, 160], [208, 202, 178], [222, 216, 196]],
    basalt: [[28, 28, 32], [40, 40, 44], [52, 52, 57], [66, 66, 71], [82, 82, 87]],
    marble: [[200, 199, 196], [214, 213, 210], [226, 225, 222], [236, 236, 233], [246, 246, 244]],
    sandstone: [[168, 146, 100], [186, 164, 116], [202, 182, 132], [214, 196, 148], [226, 212, 168]],
    redSandstone: [[118, 58, 30], [138, 70, 38], [156, 84, 48], [172, 100, 60], [188, 118, 76]],
    mud: [[42, 32, 26], [54, 42, 33], [66, 52, 41], [78, 62, 49], [92, 74, 59]],
    blackSand: [[24, 24, 28], [36, 35, 40], [48, 47, 52], [62, 60, 66], [78, 76, 82]],
    packed: [[84, 116, 168], [100, 134, 186], [118, 152, 202], [140, 172, 216], [170, 198, 232]],
    salt: [[196, 188, 188], [212, 206, 205], [226, 222, 221], [238, 236, 235], [250, 249, 248]],
    moss: [[40, 64, 28], [54, 84, 34], [70, 104, 42], [88, 122, 54], [108, 140, 68]],
    ash: [[92, 90, 88], [110, 108, 106], [128, 126, 124], [146, 144, 142], [164, 162, 160]],
    magmaRock: [[34, 22, 20], [48, 30, 25], [64, 40, 31], [80, 50, 38]],
    glow: [[150, 36, 10], [212, 82, 18], [246, 150, 44], [255, 214, 112], [255, 244, 200]],
    redwood: [[66, 28, 20], [92, 42, 28], [118, 58, 38], [142, 76, 50], [164, 96, 66]],
    redwoodEnd: [[150, 72, 50], [172, 90, 62], [190, 108, 76], [204, 124, 90]],
    acacia: [[84, 78, 70], [100, 94, 84], [116, 110, 98], [132, 126, 114], [148, 142, 130]],
    acaciaEnd: [[170, 84, 40], [190, 102, 52], [206, 120, 66], [220, 140, 82]],
    palm: [[112, 90, 64], [132, 108, 78], [152, 126, 92], [170, 144, 108], [186, 162, 124]],
    palmEnd: [[176, 150, 108], [192, 168, 124], [206, 184, 140], [218, 198, 156]],
    mangrove: [[58, 36, 30], [76, 48, 38], [94, 60, 46], [112, 74, 56], [130, 90, 68]],
    mangroveEnd: [[140, 74, 56], [160, 90, 66], [176, 106, 78], [190, 122, 92]],
    maple: [[82, 70, 62], [98, 84, 74], [114, 100, 88], [130, 116, 102], [146, 132, 118]],
    mapleEnd: [[176, 132, 92], [194, 150, 106], [208, 166, 120], [220, 182, 136]],
    amber: [[110, 34, 18], [158, 62, 22], [200, 104, 30], [226, 146, 46], [242, 190, 82]],
    stem: [[176, 166, 146], [192, 182, 162], [206, 198, 180], [220, 214, 198], [232, 228, 214]],
    cap: [[16, 76, 90], [26, 108, 120], [44, 142, 150], [86, 186, 186], [168, 236, 226]],
    petrified: [[96, 90, 84], [114, 106, 98], [132, 122, 110], [150, 138, 122], [168, 156, 138]],
    agate: [[110, 60, 44], [150, 96, 62], [196, 160, 116], [214, 200, 176], [120, 108, 120]],
    sky: P.sky,
    caveCrystal: [[60, 26, 92], [96, 46, 140], [146, 84, 196], [198, 140, 232], [240, 210, 252]],
    rose: [[120, 32, 58], [160, 52, 80], [196, 82, 106], [222, 120, 140], [240, 170, 184]],
    azure: [[24, 66, 128], [36, 92, 164], [56, 124, 196], [96, 162, 222], [160, 206, 244]],
    gold: [[150, 104, 24], [186, 136, 36], [214, 168, 56], [234, 198, 92], [248, 226, 146]],
    straw: [[128, 104, 56], [154, 128, 70], [178, 152, 88], [200, 176, 110], [218, 198, 136]],
    reed: [[70, 92, 44], [88, 112, 54], [108, 130, 64], [130, 146, 80], [150, 160, 96]],
    cattail: [[58, 36, 22], [80, 52, 32], [102, 68, 42], [122, 86, 56]],
    tan: [[130, 100, 68], [156, 124, 86], [180, 148, 106], [202, 172, 130], [222, 198, 160]],
    plum: [[60, 24, 40], [86, 36, 56], [112, 52, 74], [136, 70, 92], [158, 92, 110]],
    caveMoss: [[46, 62, 44], [60, 80, 56], [76, 98, 68], [94, 116, 82], [114, 134, 100]],
  };
  // A sand-grain surface (sand, black sand).
  const sandy = (s, pal, glints) => {
    each((x, y, px, py) => {
      const ripple = Math.sin(py * 0.9 + fbm(px, py, 2, 2, s) * 9) * 0.05;
      set(x, y, grain(ramp(pal, fbm(px, py, 4, 2, s + 1) * 0.35 + rnd() * 0.55 + ripple), 5));
    });
    for (let k = 0; k < glints; k++) set(ri(N), ri(N), [190, 192, 200]);
  };
  // Bark with vertical ridges (like oak), at a chosen ridge count.
  const ridged = (s, pal, ridges, sharp = 0.8) => each((x, y, px, py) => {
    const r = 1 - Math.abs(fbm(px, py, ridges, 3, s, 1) * 2 - 1);
    const f = Math.pow(r, sharp) * 0.72 + fbm(px, py, 4, 2, s + 1) * 0.12 + rnd() * 0.16;
    set(x, y, grain(ramp(pal, f), 5));
  });
  // Layered rock: strata across the tile with wobbling bedding lines.
  const strata = (s, pal, bands, lineDark) => {
    each((x, y, px, py) => {
      const wob = (fbm(px, py, 2, 2, s + 4) - 0.5) * 3;
      const band = fbm(px, py + wob, 1, 2, s, bands);
      let f = band * 0.6 + fbm(px, py, 8, 2, s + 2, 4) * 0.2 + rnd() * 0.2;
      const ph = (py + wob) * (bands / N) * Math.PI;
      if (Math.abs(Math.sin(ph)) < 0.08) f -= lineDark;
      set(x, y, grain(ramp(pal, f), 4));
    });
  };
  // Upright crystal prisms on a transparent tile.
  const crystals = (pal, list) => {
    clear();
    for (const [cx, base, w, h, lean] of list) {
      for (let y = base; y > base - h; y--) {
        const t = (base - y) / h;                       // 0 at the foot, 1 at the tip
        const half = t > 0.72 ? w * (1 - t) / 0.28 : w;
        const mid = cx + lean * (base - y);
        for (let x = Math.floor(mid - half); x <= Math.ceil(mid + half); x++) {
          const u = (x + 0.5 - mid) / Math.max(half, 0.5);
          if (Math.abs(u) > 1) continue;
          let f = u < -0.25 ? 0.75 : u > 0.35 ? 0.3 : 0.55; // three facets
          f += t * 0.15 + rnd() * 0.06;
          if (Math.abs(Math.abs(u) - 0.3) < 0.12) f += 0.12;
          put(x, y, grain(ramp(pal, f), 4));
        }
      }
    }
  };
  // A small mushroom on a transparent tile (stem, cap, optional spots).
  const mushroom = (cx, foot, stemH, capW, capH, capPal, stemPal, spots) => {
    for (let y = foot; y > foot - stemH; y--) for (let x = cx - 1; x <= cx + 1; x++) {
      put(x, y, grain(ramp(stemPal, 0.55 - (x - cx) * 0.18 + rnd() * 0.08), 4));
    }
    const top = foot - stemH;
    for (let y = top - capH; y <= top + 1; y++) for (let x = cx - capW; x <= cx + capW; x++) {
      const dx = (x + 0.5 - (cx + 0.5)) / capW, dy = (y + 0.5 - (top + 1)) / capH;
      if (dy > 0 || dx * dx + dy * dy > 1) continue;
      let f = 0.35 + (-dy) * 0.25 - dx * 0.2 + rnd() * 0.08;
      if (y === top + 1 || y === top) f -= 0.2;           // gill shadow under the rim
      put(x, y, grain(ramp(capPal, f), 4));
    }
    for (let k = 0; k < spots; k++) {
      const a = rnd() * Math.PI, r = rnd() * 0.8;
      const x = Math.round(cx + Math.cos(a) * r * capW), y = Math.round(top - Math.sin(a) * r * capH);
      if (get(x, y)[3] > 0) put(x, y, [232, 222, 196]);
    }
  };

  // Stone family.
  tile(T.SLATE, (s) => {
    strata(s, NP.slate, 9, 0.28);
    for (let k = 0; k < 7; k++) {                       // thin pale cleavage glints
      const x = ri(N), y = ri(N), len = 3 + ri(6);
      for (let i = 0; i < len; i++) tint(x + i, y, [140, 150, 166], 0.35);
    }
  });
  tile(T.DEEPSTONE, (s) => {
    each((x, y, px, py) => {
      const f = fbm(px, py, 4, 4, s) * 0.55 + fbm(px, py, 16, 1, s + 3) * 0.2 + rnd() * 0.25;
      set(x, y, grain(add3(ramp(NP.deep, f), [2, 0, 6]), 4));
    });
    stoneCracks(5);
    for (let k = 0; k < 14; k++) set(ri(N), ri(N), [96, 92, 110]);
  });
  tile(T.GRANITE, (s) => each((x, y, px, py) => {
    const r = rnd();
    let c;
    if (r < 0.1) c = grain([48, 42, 44], 10);                     // dark mica
    else if (r < 0.2) c = grain([224, 216, 210], 8);              // quartz
    else c = grain(ramp(NP.granite, fbm(px, py, 6, 2, s) * 0.5 + rnd() * 0.5), 6);
    if (fbm(px, py, 4, 2, s + 8) > 0.62) c = mix3(c, [196, 110, 96], 0.3); // feldspar patches
    set(x, y, c);
  }));
  tile(T.LIMESTONE, (s) => {
    strata(s, NP.lime, 4, 0.08);
    for (let k = 0; k < 12; k++) {                      // pits
      const x = ri(N), y = ri(N), w = 1 + ri(2);
      for (let i = 0; i < w; i++) { scale(x + i, y, 0.78); scale(x + i, y + 1, 1.06); }
    }
    for (let k = 0; k < 4; k++) {                       // shell fragments
      const x = ri(N), y = ri(N);
      for (let i = -1; i <= 1; i++) tint(x + i, y - Math.abs(i), [236, 230, 214], 0.6);
    }
  });
  tile(T.BASALT_SIDE, (s) => {
    const tone = [0, 1, 2, 3, 4].map(() => 0.3 + rnd() * 0.35);
    const cut = [0, 1, 2, 3, 4].map(() => ri(N));
    each((x, y, px, py) => {
      const col = Math.floor(x / 6.4), e = x - col * 6.4;
      let f = tone[col] + (fbm(px, py, 4, 2, s, 16) - 0.5) * 0.25 + rnd() * 0.1;
      if (e < 1) f = 0.04 + rnd() * 0.06;                 // joints between columns
      else if (e < 2) f += 0.08;
      else if (e > 5.4) f -= 0.08;
      if (y === cut[col] && e >= 1) f = 0.08;             // cross joint
      set(x, y, grain(ramp(NP.basalt, f), 4));
    });
  });
  tile(T.BASALT_TOP, (s) => {
    const pts = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) pts.push({ x: i * 8 + (j % 2) * 4 + rnd() * 1.5, y: j * 8 + rnd() * 1.5, t: 0.3 + rnd() * 0.35 });
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px, py);
      const e = d2 - d1;
      let f = pts[b].t - d1 * 0.02 + (fbm(px, py, 8, 2, s) - 0.5) * 0.15 + rnd() * 0.08;
      if (e < 1.1) f = 0.04 + rnd() * 0.05;
      set(x, y, grain(ramp(NP.basalt, f), 4));
    });
  });
  tile(T.MARBLE, (s) => {
    each((x, y, px, py) => {
      const w = fbm(px, py, 3, 3, s) * 9;
      const v = Math.abs(Math.sin(px * 0.18 + py * 0.32 + w));
      let c = ramp(NP.marble, fbm(px, py, 4, 2, s + 1) * 0.5 + rnd() * 0.15 + 0.3);
      if (v < 0.07) c = mix3(c, [112, 116, 126], 0.65);
      else if (v < 0.16) c = mix3(c, [160, 162, 170], 0.3);
      set(x, y, grain(c, 3));
    });
    walk(ri(N), 0, 30, 0.4, 1, (x, y) => tint(x, y, [138, 136, 132], 0.45));
  });
  const sandstoneSide = (s, pal) => {
    each((x, y, px, py) => {
      const band = fbm(px, py, 1, 2, s, 6);
      let f = 0.25 + band * 0.45 + rnd() * 0.12 + (fbm(px, py, 8, 1, s + 2) - 0.5) * 0.1;
      if (y < 4) f += 0.15;                              // weathered top lip
      if (y === 4 || y === N - 1) f -= 0.25;
      set(x, y, grain(ramp(pal, f), 4));
    });
  };
  const sandstoneTop = (s, pal) => {
    each((x, y, px, py) => set(x, y, grain(ramp(pal, 0.45 + (fbm(px, py, 4, 2, s) - 0.5) * 0.4 + rnd() * 0.18), 4)));
    each((x, y) => { const e = Math.min(x, y, N - 1 - x, N - 1 - y); if (e === 0) scale(x, y, 0.82); else if (e === 1) scale(x, y, 1.05); });
  };
  tile(T.SANDSTONE_SIDE, (s) => sandstoneSide(s, NP.sandstone));
  tile(T.SANDSTONE_TOP, (s) => sandstoneTop(s, NP.sandstone));
  tile(T.RED_SANDSTONE_SIDE, (s) => sandstoneSide(s, NP.redSandstone));
  tile(T.RED_SANDSTONE_TOP, (s) => sandstoneTop(s, NP.redSandstone));

  // Earth.
  tile(T.COARSE_DIRT, (s) => {
    dirt(s);
    for (let k = 0; k < 34; k++) {                      // gravel bits
      const x = ri(N), y = ri(N), c = ramp(P.gravel, 0.3 + rnd() * 0.6);
      set(x, y, grain(c, 10)); if (rnd() < 0.5) set(x + 1, y, grain(c, 10));
      scale(x, y + 1, 0.75);
    }
  });
  tile(T.MUD, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.mud, fbm(px, py, 3, 3, s) * 0.7 + rnd() * 0.15), 3)));
    for (let k = 0; k < 8; k++) {                       // wet sheen
      const x = ri(N), y = ri(N), len = 2 + ri(5);
      for (let i = 0; i < len; i++) tint(x + i, y, [138, 124, 110], 0.4 * Math.sin((i + 0.5) / len * Math.PI));
    }
    for (let k = 0; k < 6; k++) { const x = ri(N), y = ri(N); scale(x, y, 0.7); scale(x + 1, y, 0.8); }
  });
  tile(T.CLAY, (s) => clay([[124, 130, 142], [140, 146, 158], [154, 160, 172], [168, 174, 186]], s));
  tile(T.BLACK_SAND, (s) => sandy(s, NP.blackSand, 12));
  tile(T.PACKED_ICE, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.packed, fbm(px, py, 3, 3, s) * 0.6 + rnd() * 0.1 + 0.1), 3)));
    for (let k = 0; k < 9; k++) {
      const dx = (rnd() - 0.5) * 2, dy = (rnd() - 0.5) * 2;
      walk(ri(N), ri(N), 5 + ri(9), dx, dy, (x, y) => tint(x, y, [214, 230, 246], 0.55));
    }
    for (let k = 0; k < 6; k++) { const x = ri(N), y = ri(N); for (let i = 0; i < 3; i++) tint(x + i, y + i, [70, 100, 150], 0.35); }
  });
  tile(T.SALT_BLOCK, (s) => {
    const pts = Array.from({ length: 9 }, () => ({ x: rnd() * N, y: rnd() * N, t: 0.4 + rnd() * 0.4 }));
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px, py);
      let f = pts[b].t + (fbm(px, py, 8, 2, s) - 0.5) * 0.2 + rnd() * 0.12;
      if (d2 - d1 < 1.2) f -= 0.35;                      // crust ridges
      else if (d2 - d1 < 2.2) f += 0.12;
      set(x, y, grain(add3(ramp(NP.salt, f), [4, 0, 0]), 3));
    });
    for (let k = 0; k < 10; k++) set(ri(N), ri(N), [255, 255, 255]);
  });
  tile(T.MOSS, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.moss, fbm(px, py, 6, 3, s) * 0.6 + rnd() * 0.3), 5)));
    for (let k = 0; k < 70; k++) { const x = ri(N), y = ri(N); set(x, y, grain(ramp(NP.moss, 0.85 + rnd() * 0.15), 5)); scale(x, y + 1, 0.8); }
  });
  tile(T.ASH, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.ash, fbm(px, py, 4, 2, s) * 0.5 + rnd() * 0.35 + 0.1), 4)));
    for (let k = 0; k < 26; k++) set(ri(N), ri(N), grain([36, 32, 30], 8));
    for (let k = 0; k < 4; k++) set(ri(N), ri(N), [176, 84, 40]);
  });
  tile(T.MAGMA, (s) => {
    const pts = Array.from({ length: 10 }, () => ({ x: rnd() * N, y: rnd() * N, t: rnd() }));
    each((x, y, px, py) => {
      const qx = px + (fbm(px, py, 4, 2, s) - 0.5) * 4, qy = py + (fbm(px, py, 4, 2, s + 1) - 0.5) * 4;
      const [b, d1, d2] = voronoi(pts, qx, qy);
      const e = d2 - d1;
      if (e < 2.2) { set(x, y, ramp(NP.glow, clamp(1 - e / 2.2) * 0.85 + rnd() * 0.1)); return; }
      set(x, y, grain(ramp(NP.magmaRock, pts[b].t * 0.4 + fbm(px, py, 8, 2, s + 2) * 0.4 + rnd() * 0.2), 5));
    });
  });

  // Wood.
  tile(T.REDWOOD_SIDE, (s) => ridged(s, NP.redwood, 9, 1.2));
  tile(T.REDWOOD_TOP, (s) => endRings(s, NP.redwoodEnd, NP.redwood, 2.1));
  tile(T.REDWOOD_LEAVES, (s) => leaves(s, neutralPal([[28, 52, 36], [38, 68, 46], [50, 84, 56], [64, 100, 66], [82, 118, 80]]), 0.16, true));
  tile(T.ACACIA_SIDE, (s) => {
    ridged(s, NP.acacia, 5, 0.7);
    for (let k = 0; k < 6; k++) walk(ri(N), ri(N), 6 + ri(8), (rnd() - 0.5) * 0.3, 1, (x, y) => tint(x, y, [176, 92, 44], 0.7));
  });
  tile(T.ACACIA_TOP, (s) => endRings(s, NP.acaciaEnd, NP.acacia, 1.6));
  tile(T.ACACIA_LEAVES, (s) => leaves(s, neutralPal([[52, 74, 30], [68, 92, 38], [86, 110, 48], [104, 128, 60], [124, 144, 74]]), 0.3, false));
  tile(T.PALM_SIDE, (s) => {
    each((x, y, px, py) => {
      const r = y % 8, f = 0.25 + (r / 8) * 0.5 + (fbm(px, py, 6, 2, s, 4) - 0.5) * 0.25 + rnd() * 0.1;
      set(x, y, grain(ramp(NP.palm, r === 7 ? 0.05 : f), 4));
    });
    for (let b = 0; b < 4; b++) for (let x = 0; x < N; x += 4) put(x + (b % 2) * 2, b * 8 + 3, grain(ramp(NP.palm, 0.15), 4));
  });
  tile(T.PALM_TOP, (s) => endRings(s, NP.palmEnd, NP.palm, 1.2));
  tile(T.PALM_LEAVES, (s) => leaves(s, neutralPal([[44, 74, 32], [58, 94, 40], [74, 114, 50], [92, 132, 62], [114, 150, 78]]), 0.34, true));
  tile(T.MANGROVE_SIDE, (s) => {
    each((x, y, px, py) => {
      const r = 1 - Math.abs(fbm(px + py * 0.35, py, 7, 3, s, 3) * 2 - 1);
      set(x, y, grain(ramp(NP.mangrove, Math.pow(r, 1.6) * 0.85 + rnd() * 0.15), 5));
    });
    for (let k = 0; k < 7; k++) walk(ri(N), ri(N), 8 + ri(10), 0.35, 1, (x, y) => { scale(x, y, 0.7); scale(x + 1, y, 1.08); });
    for (let k = 0; k < 8; k++) { const x = ri(N), y = ri(N); tint(x, y, [176, 140, 110], 0.6); tint(x + 1, y, [176, 140, 110], 0.4); }
  });
  tile(T.MANGROVE_TOP, (s) => endRings(s, NP.mangroveEnd, NP.mangrove, 1.8));
  tile(T.MANGROVE_LEAVES, (s) => leaves(s, neutralPal([[34, 60, 30], [46, 78, 38], [60, 96, 46], [78, 114, 58], [98, 132, 72]]), 0.18, false));
  tile(T.MAPLE_SIDE, (s) => {
    ridged(s, NP.maple, 4, 0.5);
    for (let k = 0; k < 10; k++) { const x = ri(N), y = ri(N); for (let i = 0; i < 3; i++) tint(x + i, y, [60, 50, 44], 0.6); }
  });
  tile(T.MAPLE_TOP, (s) => endRings(s, NP.mapleEnd, NP.maple, 1.5));
  tile(T.MAPLE_LEAVES, (s) => leaves(s, NP.amber, 0.24, false));
  tile(T.GLOWCAP_STEM, (s) => ridged(s, NP.stem, 7, 0.4));
  tile(T.GLOWCAP_STEM_TOP, (s) => endRings(s, NP.stem, NP.stem, 0.9));
  tile(T.GLOWCAP_CAP, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.cap, fbm(px, py, 4, 3, s) * 0.55 + rnd() * 0.12 + 0.1), 4)));
    for (let k = 0; k < 9; k++) {
      const cx = ri(N), cy = ri(N), r = 1.2 + rnd() * 1.8;
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
        const d = Math.hypot(x, y);
        if (d < r) set(cx + x, cy + y, ramp(NP.cap, 0.8 + (1 - d / r) * 0.2));
        else if (d < r + 1) tint(cx + x, cy + y, [120, 220, 210], 0.3);
      }
    }
  });
  tile(T.PETRIFIED_SIDE, (s) => {
    ridged(s, NP.petrified, 7, 1.4);
    each((x, y, px, py) => {
      const b = fbm(px, py, 1, 2, s + 5, 4);
      if (b > 0.55) tint(x, y, [158, 84, 48], Math.min(0.6, (b - 0.55) * 2.4));      // rust banding
      else if (b < 0.42) tint(x, y, [204, 186, 146], Math.min(0.55, (0.42 - b) * 2.4)); // pale silica
      if (rnd() < 0.08) scale(x, y, rnd() < 0.5 ? 0.8 : 1.15);                         // stony grit
    });
    for (let k = 0; k < 3; k++) {                        // cross fractures, as in stone
      const y0 = ri(N);
      walk(0, y0, N, 1, 0.1, (x, y) => { scale(x, y, 0.62); scale(x, y + 1, 1.1); });
    }
  });
  tile(T.PETRIFIED_TOP, (s) => endRings(s, NP.agate, NP.petrified, 2.4));
  tile(T.FOSSIL_STONE, (s) => {
    stone(s);
    const cx = 15, cy = 15;                              // a coiled shell
    for (let t = 0; t < 26; t += 0.08) {
      const r = 1 + t * 0.42, a = t * 0.95;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      put(Math.round(x), Math.round(y), grain(ramp(P.bone, 0.45 + rnd() * 0.3), 6));
      if (Math.round(t * 2) % 5 === 0) put(Math.round(x + Math.cos(a)), Math.round(y + Math.sin(a)), grain(ramp(P.bone, 0.3), 6));
    }
    for (let i = 0; i < 4; i++) for (let x = 0; x < 3; x++) put(24 + x + i, 26 + i * 1, grain(ramp(P.bone, 0.55), 6)); // bone chip
  });

  // Crystals.
  tile(T.SKYGLASS_CRYSTAL, () => crystals(NP.sky, [[16, 31, 3.2, 26, 0], [9, 31, 2.4, 17, -0.18], [23, 31, 2.6, 19, 0.2], [5, 31, 1.6, 9, -0.3], [27, 31, 1.6, 11, 0.3]]));
  tile(T.CAVE_CRYSTAL, () => crystals(NP.caveCrystal, [[14, 31, 3, 22, -0.08], [21, 31, 2.6, 27, 0.12], [7, 31, 2.2, 14, -0.25], [27, 31, 1.6, 9, 0.35]]));

  // Coral.
  tile(T.CORAL_ROSE, (s) => each((x, y, px, py) => {                 // meandering ridges
    const w = fbm(px, py, 3, 2, s) * 10;
    const v = (Math.sin((px + py * 0.5) * 0.9 + w) + 1) / 2;
    set(x, y, grain(ramp(NP.rose, v * 0.7 + rnd() * 0.15 + 0.05), 4));
  }));
  tile(T.CORAL_AZURE, (s) => {
    each((x, y, px, py) => set(x, y, grain(ramp(NP.azure, fbm(px, py, 4, 2, s) * 0.4 + rnd() * 0.15 + 0.2), 4)));
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {                // polyp cups
      const cx = Math.round(i * 5.33 + (j % 2) * 2.6 + rnd() * 2), cy = Math.round(j * 5.33 + rnd() * 2);
      const r = 1.4 + rnd() * 1.1;
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
        const d = Math.hypot(x, y);
        if (d < r - 0.9) set(cx + x, cy + y, grain(ramp(NP.azure, 0.08), 4));
        else if (d < r) tint(cx + x, cy + y, ramp(NP.azure, 0.95), 0.55);
      }
    }
  });
  tile(T.CORAL_GOLD, (s) => {
    const pts = Array.from({ length: 22 }, () => ({ x: rnd() * N, y: rnd() * N }));
    each((x, y, px, py) => {
      const [, d1] = voronoi(pts, px, py);
      const f = d1 < 1.3 ? 0.05 : 0.4 + clamp(d1 / 5) * 0.45 + (fbm(px, py, 8, 2, s) - 0.5) * 0.2;
      set(x, y, grain(ramp(NP.gold, f + rnd() * 0.08), 4));
    });
  });

  // Plants.
  const grassN = neutralPal(P.grass);
  tile(T.FERN, () => {
    clear();
    for (const [x0, ang, len] of [[16, -1.57, 26], [14, -2.2, 18], [18, -0.95, 19], [15, -2.6, 13], [17, -0.5, 12]]) {
      let x = x0, y = N - 1, a = ang;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        put(Math.round(x), Math.round(y), grain(ramp(grassN, 0.2 + t * 0.3), 4));
        if (i > 2 && i % 2 === 0) {                     // leaflets either side
          const w = Math.round(4 * Math.sin(t * Math.PI) + 1);
          for (const sd of [-1, 1]) for (let k = 1; k <= w; k++) {
            put(Math.round(x + Math.cos(a + sd * 1.3) * k), Math.round(y + Math.sin(a + sd * 1.3) * k), grain(ramp(grassN, 0.35 + t * 0.4 + k * 0.03), 5));
          }
        }
        x += Math.cos(a); y += Math.sin(a); a += (a < -1.57 ? -1 : 1) * 0.035;
      }
    }
  });
  tile(T.REEDS, () => {
    clear();
    for (const [x0, h, head] of [[8, 28, true], [13, 22, false], [17, 30, true], [22, 25, true], [26, 18, false]]) {
      for (let k = 0; k < h; k++) put(x0 + (k > h * 0.7 ? 1 : 0), N - 1 - k, grain(ramp(NP.reed, 0.2 + (k / h) * 0.6), 4));
      if (head) for (let k = h - 9; k < h - 3; k++) for (let x = 0; x < 3; x++) put(x0 + x, N - 1 - k, grain(ramp(NP.cattail, 0.3 + (2 - x) * 0.2 + rnd() * 0.1), 5));
    }
    for (let k = 0; k < 4; k++) {                       // long leaves
      let x = 6 + ri(20), y = N - 1;
      const dir = rnd() < 0.5 ? -1 : 1;
      for (let i = 0; i < 18; i++) { put(Math.round(x), y, grain(ramp(NP.reed, 0.4 + i * 0.02), 4)); y--; x += dir * i * 0.03; }
    }
  });
  tile(T.SHRUB, () => {
    clear();
    for (let k = 0; k < 5; k++) {                       // twigs
      let x = 16 + (rnd() - 0.5) * 3, y = N - 1;
      const a = -Math.PI / 2 + (k - 2) * 0.4;
      for (let i = 0; i < 10; i++) { put(Math.round(x), Math.round(y), grain([84, 64, 44], 8)); x += Math.cos(a); y += Math.sin(a); }
    }
    for (let k = 0; k < 120; k++) {                     // leaf clumps
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 11;
      const x = 16 + Math.cos(a) * r * 1.2, y = 17 + Math.sin(a) * r * 0.8;
      const f = 0.25 + (17 - y) * 0.03 + rnd() * 0.3;
      put(Math.round(x), Math.round(y), grain(ramp(grassN, f), 5));
      put(Math.round(x) + 1, Math.round(y), grain(ramp(grassN, f - 0.1), 5));
    }
  });
  tile(T.DRY_GRASS, () => {
    clear();
    for (let b = 0; b < 18; b++) {
      let x = 3 + rnd() * 26;
      const h = 8 + ri(16), lean = (rnd() - 0.5) * 1.4;
      for (let k = 0; k < h; k++) {
        const t = k / h;
        put(Math.round(x), N - 1 - k, grain(ramp(NP.straw, 0.15 + t * 0.7 + rnd() * 0.1), 6));
        x += lean * t * t;
      }
    }
  });
  tile(T.FLOWER_BLUE, () => flower([[34, 52, 120], [50, 78, 162], [78, 112, 198], [124, 156, 226]], [[200, 190, 120], [226, 216, 150], [244, 236, 186]], 5));
  tile(T.FLOWER_WHITE, () => flower([[176, 178, 180], [204, 206, 208], [228, 228, 230], [248, 248, 250]], [[176, 134, 40], [208, 170, 60], [232, 200, 96]], 10));
  tile(T.FLOWER_VIOLET, () => flower([[70, 30, 96], [100, 46, 132], [132, 70, 168], [170, 112, 202]], [[40, 26, 30], [62, 40, 44], [86, 58, 60]], 4));
  tile(T.FLOWER_ORANGE, () => flower([[150, 60, 18], [196, 88, 26], [226, 124, 44], [242, 164, 84]], [[96, 30, 22], [130, 46, 30], [160, 70, 44]], 7));
  tile(T.MUSHROOM_TAN, () => { clear(); mushroom(15, 31, 8, 8, 7, NP.tan, NP.stem, 0); mushroom(24, 31, 4, 4, 4, NP.tan, NP.stem, 0); });
  tile(T.MUSHROOM_SPOTTED, () => { clear(); mushroom(16, 31, 9, 9, 8, NP.plum, NP.stem, 9); });
  tile(T.GLOWSHROOM, () => {
    clear();
    mushroom(10, 31, 7, 4, 4, NP.cap, NP.stem, 0); mushroom(19, 31, 11, 5, 5, NP.cap, NP.stem, 0); mushroom(26, 31, 4, 3, 3, NP.cap, NP.stem, 0);
    each((x, y) => { const c = get(x, y); if (c[3] && c[2] > c[0] + 40) set(x, y, mix3(c, [200, 255, 244], 0.25)); });
  });
  tile(T.CAVE_MOSS_TUFT, () => {
    clear();
    for (let b = 0; b < 40; b++) {
      let x = 2 + rnd() * 28;
      const h = 3 + ri(9), lean = (rnd() - 0.5) * 0.8;
      for (let k = 0; k < h; k++) {
        put(Math.round(x), N - 1 - k, grain(ramp(NP.caveMoss, 0.15 + (k / h) * 0.7 + rnd() * 0.1), 5));
        x += lean * 0.3;
      }
    }
  });

  // ---------- families (section 3) ----------
  // Drawn last so every tile above keeps its random stream. A family's tiles derive from its
  // base palette: polished, bricks and cobbled forms of each stone, planks and a sapling per
  // wood, stained glass and terracotta per colour.
  const shade = (pal, k) => pal.map((c) => mul3(c, k));
  const edgeOf = (x, y) => Math.min(x, y, N - 1 - x, N - 1 - y);
  // Smooth cut stone with a faint bevelled border. o: { lines, inset, panels, speck, veins, band, lift, hue }.
  const polished = (s, pal, o = {}) => {
    each((x, y, px, py) => {
      let f = 0.5 + (o.lift || 0) + (fbm(px, py, 2, 2, s) - 0.5) * 0.3 + (fbm(px, py, 8, 1, s + 3) - 0.5) * 0.08 + rnd() * 0.05;
      if (o.lines && y % o.lines === 0) f -= 0.07;                     // lamination
      if (o.veins) {
        const v = Math.abs(Math.sin(px * 0.16 + py * 0.3 + fbm(px, py, 3, 3, s + 5) * 8));
        if (v < 0.06) f -= 0.22; else if (v < 0.14) f -= 0.08;
      }
      const e = edgeOf(x, y);
      // Bevel: lit from the top left.
      if (e === 0) f = x === 0 || y === 0 ? f + 0.12 : f - 0.3;
      else if (e === 1) f = x === 1 || y === 1 ? f + 0.06 : f - 0.12;
      if (o.inset) {
        const ie = edgeOf(x, y) - o.inset;
        if (ie === 0) f -= 0.2; else if (ie === 1) f += 0.07;
      }
      if (o.panels && (x === 15 || y === 15) && e > 1) f -= 0.24;
      if (o.panels && (x === 16 || y === 16) && e > 1) f += 0.07;
      if (o.band && (y === o.band || y === N - 1 - o.band)) f -= 0.22;
      if (o.band && (y === o.band + 1 || y === N - o.band)) f += 0.07;
      set(x, y, grain(o.hue ? add3(ramp(pal, f), o.hue) : ramp(pal, f), 3));
    });
    if (o.speck) {
      for (let k = 0; k < o.speck; k++) {
        const x = 2 + ri(N - 4), y = 2 + ri(N - 4);
        tint(x, y, k % 3 ? ramp(pal, 0) : ramp(pal, 1), 0.7);
      }
    }
  };
  // Running-bond bricks with mortar a darker shade of the stone. o: { h, w, offset, vertical, speck, mortar }.
  const bricks = (s, pal, o = {}) => {
    const h = o.h || 8, w = o.w || 16, off2 = o.offset === false ? 0 : w / 2;
    const mortar = o.mortar || shade(pal.slice(0, 3), 0.62);
    const tone = new Map();
    each((x0, y0, px, py) => {
      const x = o.vertical ? y0 : x0, y = o.vertical ? x0 : y0;
      const row = Math.floor(y / h), off = (row % 2) * off2;
      const bx = (x + off) % w, by = y % h;
      if (by === h - 1 || bx === w - 1) { set(x0, y0, grain(ramp(mortar, fbm(px, py, 8, 2, s) * 0.6 + rnd() * 0.4), 5)); return; }
      const key = row * 64 + (Math.floor((x + off) / w) % (N / w));
      if (!tone.has(key)) tone.set(key, 0.32 + rnd() * 0.36);
      let f = tone.get(key) + (fbm(px, py, 8, 2, s + 1) - 0.5) * 0.25 + rnd() * 0.08;
      if (by === h - 2 || bx === w - 2) f -= 0.12;
      else if (by === 0 || bx === 0) f += 0.08;
      set(x0, y0, grain(ramp(pal, f), 4));
    });
    if (o.speck) for (let k = 0; k < o.speck; k++) tint(ri(N), ri(N), k % 2 ? [40, 36, 38] : [226, 218, 212], 0.6);
  };
  // Rounded stones set in mortar (as Cobblestone), in the family's colours.
  const cobbled = (s, pal, n = 11) => {
    const pts = Array.from({ length: n }, () => ({ x: rnd() * N, y: rnd() * N, t: 0.25 + rnd() * 0.6, h: rnd() - 0.5 }));
    const mortar = shade(pal.slice(0, 3), 0.55);
    each((x, y, px, py) => {
      const qx = px + (fbm(px, py, 4, 2, s) - 0.5) * 5, qy = py + (fbm(px, py, 4, 2, s + 1) - 0.5) * 5;
      const [b, d1, d2] = voronoi(pts, qx, qy);
      const e = d2 - d1;
      if (e < 0.95) { set(x, y, grain(ramp(mortar, rnd()), 4)); return; }
      const p = pts[b];
      let dy = py - p.y; if (dy > N / 2) dy -= N; if (dy < -N / 2) dy += N;
      let c = ramp(pal, p.t + (fbm(px, py, 8, 2, s + 2) - 0.5) * 0.35 + (rnd() - 0.5) * 0.12);
      c = add3(c, [p.h * 10, p.h * 4, -p.h * 8]);
      c = mul3(c, (0.72 + 0.28 * Math.sqrt(clamp(e / 4.5))) * (1 - clamp(dy / 9, -1, 1) * 0.06));
      set(x, y, grain(c, 5));
    });
  };
  // Four boards with joints and nail holes (as Oak Planks), in a species' colours.
  // o: { vertical, knots, flecks, streaks }
  const planks = (s, pal, o = {}) => {
    const tone = [0, 1, 2, 3].map(() => 0.35 + rnd() * 0.3);
    const joint = [0, 1, 2, 3].map((b) => (b * 13 + 5 + ri(4)) % N);
    const knot = [0, 1, 2, 3].map(() => [ri(N), 2 + ri(4)]);
    each((x0, y0) => {
      const x = o.vertical ? y0 : x0, y = o.vertical ? x0 : y0;
      const px = x + 0.5, py = y + 0.5;
      const b = y >> 3, r = y & 7;
      const g = fbm(px + b * 7, py, 2, 3, s + b, 16);
      let f = tone[b] + (g - 0.5) * (o.streaks ? 0.8 : 0.55) + rnd() * 0.08;
      if (o.knots) {
        const [kx, ky] = knot[b];
        let dx = Math.abs(x - kx); dx = Math.min(dx, N - dx);
        const d = Math.hypot(dx / 1.6, r - ky);
        if (d < 1) f = 0.06; else if (d < 2.2) f -= 0.2 * (2.2 - d);
      }
      if (r === 7) f = 0.02 + rnd() * 0.06;
      else if (r === 0) f += 0.08;
      else if (r === 6) f -= 0.08;
      if (x === joint[b] && r !== 7) f = 0.08;
      else if (x === joint[b] + 1 && r !== 7) f += 0.06;
      set(x0, y0, grain(ramp(pal, f), 4));
    });
    for (let b = 0; b < 4; b++) for (const dx of [-3, 4]) {
      const x = wrap(joint[b] + dx), y = b * 8 + 3;
      if (o.vertical) put(y, x, shade([pal[0]], 0.55)[0]); else put(x, y, shade([pal[0]], 0.55)[0]);
    }
    if (o.flecks) for (let k = 0; k < o.flecks; k++) { const x = ri(N), y = ri(N); if ((o.vertical ? x : y) % 8 !== 7) tint(x, y, ramp(pal, 0), 0.75); }
  };
  // A young tree on a transparent tile. form: 'round', 'cone', 'flat', 'fronds', 'roots'.
  const sapling = (leafPal, stemPal, form) => {
    clear();
    const stemTop = form === 'cone' ? 6 : form === 'fronds' ? 12 : 13;
    let x = 16;
    for (let y = N - 1; y >= stemTop; y--) {
      put(Math.round(x), y, grain(ramp(stemPal, 0.6 + rnd() * 0.1), 4));
      put(Math.round(x) - 1, y, grain(ramp(stemPal, 0.3 + rnd() * 0.1), 4));
      if (form === 'fronds') x += 0.08;
    }
    const blob = (cx, cy, r, f0) => {
      for (let y = -r; y <= r; y++) for (let xx = -r; xx <= r; xx++) {
        const d = Math.hypot(xx, y * 1.1);
        if (d > r + rnd() * 0.8 - 0.4) continue;
        put(Math.round(cx + xx), Math.round(cy + y), grain(ramp(leafPal, f0 + (-y / r) * 0.25 - (xx / r) * 0.1 + rnd() * 0.15), 5));
      }
    };
    if (form === 'round') { blob(16, 11, 6, 0.4); blob(10, 15, 4, 0.3); blob(22, 15, 4, 0.35); blob(15, 6, 4, 0.55); }
    if (form === 'cone') {
      for (let y = 3; y < 28; y++) {
        const t = (y - 3) / 25, tier = (y - 3) % 7;
        const w = 1 + t * 9 * (0.55 + tier / 14);
        for (let xx = -Math.floor(w); xx <= Math.floor(w); xx++) {
          if (rnd() < 0.12) continue;
          put(16 + xx, y, grain(ramp(leafPal, 0.25 + (1 - tier / 7) * 0.4 - Math.abs(xx) / 30 + rnd() * 0.12), 5));
        }
      }
    }
    if (form === 'flat') {                               // umbrella canopy on a forked stem
      for (let i = 0; i < 6; i++) { put(16 - i, 16 - i, grain(ramp(stemPal, 0.5), 4)); put(16 + i, 17 - i, grain(ramp(stemPal, 0.5), 4)); }
      for (const [cx, cy, rx] of [[10, 9, 7], [22, 10, 7], [16, 7, 6]]) {
        for (let y = -3; y <= 2; y++) for (let xx = -rx; xx <= rx; xx++) {
          if ((xx / rx) ** 2 + ((y + 0.5) / 3) ** 2 > 1 + rnd() * 0.2) continue;
          put(cx + xx, cy + y, grain(ramp(leafPal, 0.35 - y * 0.08 + rnd() * 0.15), 5));
        }
      }
    }
    if (form === 'fronds') {                             // arching palm fronds from the crown
      for (const a of [-2.9, -2.4, -1.9, -1.25, -0.7, -0.25]) {
        let fx = 17, fy = 12, ang = a;
        for (let i = 0; i < 13; i++) {
          put(Math.round(fx), Math.round(fy), grain(ramp(leafPal, 0.3), 4));
          if (i > 1) for (const sd of [-1, 1]) {
            const L = 2.5 * Math.sin((i / 13) * Math.PI) + 0.5;
            for (let k = 1; k <= L; k++) put(Math.round(fx + Math.cos(ang + sd * 1.9) * k), Math.round(fy + Math.sin(ang + sd * 1.9) * k), grain(ramp(leafPal, 0.45 + k * 0.08), 5));
          }
          fx += Math.cos(ang); fy += Math.sin(ang); ang += a < -1.57 ? -0.09 : 0.09;
        }
      }
    }
    if (form === 'roots') {                              // a stilt-rooted mangrove sprout
      for (const dx of [-5, -2, 3, 6]) {
        for (let i = 0; i < 7; i++) put(Math.round(16 + dx * (i / 7)), 24 + i, grain(ramp(stemPal, 0.45 + rnd() * 0.15), 4));
      }
      blob(16, 12, 6, 0.35); blob(11, 16, 3, 0.3); blob(21, 16, 3, 0.3);
    }
  };
  // Stained glass: Glass's frame in the colour, and a tinted pane of fine diagonal streaks
  // (the shader cuts out clear pixels, so the tint is a pattern rather than translucency).
  const stainedGlass = (rgb) => {
    clear();
    const pal = [mul3(rgb, 0.55), mul3(rgb, 0.8), rgb, mix3(rgb, [255, 255, 255], 0.35), mix3(rgb, [255, 255, 255], 0.65)];
    each((x, y) => {
      const e = edgeOf(x, y);
      if (e === 0) { set(x, y, grain(ramp(pal, 0.1), 6)); return; }
      if (e === 1) { set(x, y, grain(ramp(pal, 0.55), 5)); return; }
      const d = (x + y) % 4;                           // diagonal bands, two of every four pixels
      if (d === 0 || d === 1) set(x, y, grain(ramp(pal, d === 0 ? 0.5 : 0.42), 4));
    });
    for (const [x0, y0, len] of [[6, 11, 6], [8, 12, 3], [19, 26, 7], [22, 26, 3]]) {
      for (let i = 0; i < len; i++) put(x0 + i, y0 - i, ramp(pal, 0.95));
    }
  };
  // Terracotta: fired clay, matte and faintly banded, in an earthy version of the colour.
  const terracotta = (s, rgb) => {
    const c = mix3(rgb, [150, 112, 92], 0.22);
    const pal = [mul3(c, 0.74), mul3(c, 0.86), c, mul3(c, 1.08), mul3(c, 1.16)];
    each((x, y, px, py) => {
      const band = fbm(px, py, 1, 2, s, 5);
      const f = 0.45 + (band - 0.5) * 0.3 + (fbm(px, py, 6, 2, s + 2) - 0.5) * 0.18 + (rnd() - 0.5) * 0.1;
      set(x, y, grain(ramp(pal, f), 4));
    });
    for (let k = 0; k < 10; k++) { const x = ri(N), y = ri(N); scale(x, y, 0.86); }
  };

  const STONE_PAL = { STONE: P.stone, SLATE: NP.slate, DEEPSTONE: NP.deep, GRANITE: NP.granite, LIMESTONE: NP.lime, BASALT: NP.basalt,
    MARBLE: NP.marble, SANDSTONE: NP.sandstone, RED_SANDSTONE: NP.redSandstone };
  // What sets each family's cut forms apart, beyond its colours.
  const POLISH = { STONE: {}, SLATE: { lines: 4 }, DEEPSTONE: { inset: 4, speck: 10, lift: 0.15, hue: [6, 0, 14] }, GRANITE: { speck: 40 }, LIMESTONE: { speck: 6 },
    BASALT: { panels: true }, MARBLE: { veins: true }, SANDSTONE: { band: 5 }, RED_SANDSTONE: { band: 5 } };
  const BRICK = { STONE: {}, SLATE: { h: 4, w: 16 }, DEEPSTONE: { h: 8, w: 8, offset: false }, GRANITE: { speck: 30 },
    LIMESTONE: { h: 16, w: 16 }, BASALT: { h: 8, w: 16, vertical: true }, MARBLE: { h: 16, w: 32 }, SANDSTONE: { h: 8, w: 8 },
    RED_SANDSTONE: { h: 8, w: 8 } };
  for (const st of STONES) {
    const pal = STONE_PAL[st.key];
    if (st.cobbled && st.cobbled !== 'COBBLE') tile(T[st.cobbled], (s) => cobbled(s, pal));
    tile(T[`POLISHED_${st.key}`], (s) => polished(s, pal, POLISH[st.key]));
    tile(T[`${st.key}_BRICKS`], (s) => bricks(s, pal, BRICK[st.key]));
  }

  const WOOD = {
    BIRCH: { planks: [[170, 146, 104], [190, 166, 122], [206, 184, 140], [220, 200, 158], [232, 216, 178]], o: { flecks: 14 },
      leaf: P.birchLeaf, form: 'round' },
    PINE: { planks: [[150, 112, 66], [172, 132, 80], [192, 152, 96], [208, 170, 112], [220, 186, 130]], o: { knots: true },
      leaf: P.pineLeaf, form: 'cone' },
    REDWOOD: { planks: [[96, 38, 26], [118, 50, 34], [138, 64, 44], [156, 80, 56], [172, 96, 70]], o: { streaks: true },
      leaf: [[28, 52, 36], [38, 68, 46], [50, 84, 56], [64, 100, 66], [82, 118, 80]], form: 'cone' },
    ACACIA: { planks: [[150, 66, 30], [176, 84, 40], [198, 104, 52], [214, 124, 66], [228, 146, 86]], o: {},
      leaf: [[52, 74, 30], [68, 92, 38], [86, 110, 48], [104, 128, 60], [124, 144, 74]], form: 'flat' },
    PALM: { planks: [[138, 124, 92], [156, 142, 106], [174, 160, 122], [190, 176, 138], [204, 192, 156]], o: { vertical: true, streaks: true },
      leaf: [[44, 74, 32], [58, 94, 40], [74, 114, 50], [92, 132, 62], [114, 150, 78]], form: 'fronds' },
    MANGROVE: { planks: [[70, 30, 32], [90, 40, 40], [110, 52, 50], [128, 66, 60], [146, 82, 72]], o: { flecks: 8 },
      leaf: [[34, 60, 30], [46, 78, 38], [60, 96, 46], [78, 114, 58], [98, 132, 72]], form: 'roots' },
    MAPLE: { planks: [[176, 110, 34], [202, 134, 44], [222, 158, 60], [236, 180, 80], [244, 200, 110]], o: { streaks: true },
      leaf: NP.amber, form: 'round' },
  };
  const STEM = [[52, 38, 26], [72, 52, 34], [94, 70, 46], [116, 90, 60]];
  for (const w of WOODS) {
    if (w.key !== 'OAK') tile(T[planksKey(w)], (s) => planks(s, WOOD[w.key].planks, WOOD[w.key].o));
    const leaf = w.key === 'OAK' ? P.oakLeaf : WOOD[w.key].leaf, form = w.key === 'OAK' ? 'round' : WOOD[w.key].form;
    tile(T[`${w.key}_SAPLING`], () => sapling(leaf, w.key === 'BIRCH' ? P.birch : STEM, form));
  }
  for (const c of COLOURS) {
    tile(T[`GLASS_${c.key}`], () => stainedGlass(c.rgb));
    tile(T[`TERRACOTTA_${c.key}`], (s) => terracotta(s, c.rgb));
  }

  // Building blocks.
  tile(T.MOSSY_COBBLE, (s) => {
    cobbled(s, P.stone);
    each((x, y, px, py) => {
      const m = fbm(px, py, 3, 3, s + 9) + (get(x, y)[0] < 70 ? 0.12 : 0);   // moss creeps along the joints
      if (m > 0.56) set(x, y, grain(ramp(NP.moss, (m - 0.56) * 2.2 + rnd() * 0.35), 5));
    });
  });
  tile(T.MUD_BRICKS, (s) => bricks(s, [[100, 76, 56], [118, 92, 68], [134, 106, 80], [148, 120, 92], [162, 134, 104]], { h: 8, w: 16 }));
  tile(T.SALT_BRICKS, (s) => bricks(s, NP.salt, { h: 8, w: 16, speck: 6 }));
  tile(T.SNOW_BRICKS, (s) => bricks(s, P.snow, { h: 8, w: 16, mortar: [[150, 166, 196], [170, 184, 210], [186, 198, 222]] }));
  tile(T.ICE_BRICKS, (s) => {
    bricks(s, NP.packed, { h: 16, w: 16 });
    for (let k = 0; k < 6; k++) walk(ri(N), ri(N), 4 + ri(5), 0.8, -0.8, (x, y) => tint(x, y, [226, 238, 250], 0.5));
  });
  // Lanterns: a metal cage around a glowing pane; clear gaps show what is behind.
  const lanternSide = (metal, glow) => {
    clear();
    each((x, y, px, py) => {
      const e = edgeOf(x, y);
      const band = y < 4 || y > 27, post = x < 3 || x > 28, bar = x === 15 || x === 16;
      if (band || post) {
        let f = 0.45 + (fbm(px, py, 8, 2, 7) - 0.5) * 0.3 + rnd() * 0.1;
        if (e === 0) f -= 0.3; else if (y === 3 || y === 28 || x === 2 || x === 29) f -= 0.18; else if (y === 0 || x === 0) f += 0.1;
        set(x, y, grain(ramp(metal, f), 5));
      } else if (bar) set(x, y, grain(ramp(metal, x === 15 ? 0.5 : 0.25), 4));
      else if (x > 5 && x < 26 && y > 6 && y < 25) {
        const g = 1 - Math.hypot((px - 16) / 10, (py - 17) / 11);
        set(x, y, grain(ramp(glow, 0.15 + clamp(g) * 0.8), 3));
      }
    });
  };
  const lanternTop = (metal) => {
    clear();
    each((x, y, px, py) => {
      const r = Math.hypot(px - 16, py - 16), e = edgeOf(x, y);
      if (r > 9 && r < 11.5 && Math.floor(Math.atan2(py - 16, px - 16) / (Math.PI / 6)) % 2 === 0) return;   // vents
      let f = 0.5 - r * 0.012 + (fbm(px, py, 8, 2, 11) - 0.5) * 0.3 + rnd() * 0.08;
      if (e === 0) f -= 0.3; else if (e === 1) f += 0.1;
      if (r < 3) f += 0.2;
      set(x, y, grain(ramp(metal, f), 5));
    });
  };
  const COPPER = [[92, 44, 24], [134, 68, 36], [174, 98, 54], [204, 130, 78], [228, 168, 116]];
  const SILVER = [[84, 88, 96], [120, 126, 136], [160, 166, 174], [196, 200, 208], [228, 232, 238]];
  tile(T.LANTERN_COPPER, () => lanternSide(COPPER, P.lampGlow));
  tile(T.LANTERN_COPPER_TOP, () => lanternTop(COPPER));
  tile(T.LANTERN_SILVER, () => lanternSide(SILVER, [[150, 160, 170], [196, 210, 220], [228, 238, 244], [246, 250, 252], [255, 255, 255]]));
  tile(T.LANTERN_SILVER_TOP, () => lanternTop(SILVER));
  tile(T.GLOW_LAMP, (s) => {
    each((x, y, px, py) => {
      const e = edgeOf(x, y);
      if (e < 2) { set(x, y, grain(ramp(NP.stem, e === 0 ? 0.15 : 0.6), 5)); return; }
      const g = fbm(px, py, 4, 3, s);
      set(x, y, grain(ramp(NP.cap, 0.35 + g * 0.45 + rnd() * 0.1), 4));
    });
    for (let k = 0; k < 7; k++) {                       // bright spore spots
      const cx = 4 + ri(24), cy = 4 + ri(24);
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x * x + y * y < 2) set(cx + x, cy + y, ramp(NP.cap, 0.95));
    }
  });

  // Plants.
  tile(T.FLOWER_PINK, () => flower([[150, 56, 96], [196, 92, 136], [226, 136, 172], [244, 184, 208]], [[176, 134, 40], [214, 178, 70], [240, 214, 120]], 12));
  tile(T.FLOWER_CYAN, () => {                         // nodding bells on an arched stem
    clear();
    const bell = [[16, 86, 104], [28, 128, 144], [62, 172, 184], [140, 218, 224]];
    let x = 14;
    for (let y = N - 1; y > 8; y--) { put(Math.round(x), y, grain(ramp(P.grass, 0.3 + (N - y) / 70), 5)); x += y < 16 ? 0.35 : 0.04; }
    for (let i = 0; i < 7; i++) put(Math.round(x) + i, 8 + Math.round(i * i * 0.08), grain(ramp(P.grass, 0.5), 5));
    for (const [cx, cy, r] of [[11, 18, 3.4], [22, 13, 3.8], [17, 23, 2.8]]) {
      put(cx, cy - Math.ceil(r) - 1, grain(ramp(P.grass, 0.5), 5));
      for (let y = -Math.ceil(r); y <= Math.ceil(r) + 1; y++) for (let xx = -4; xx <= 4; xx++) {
        const t = (y + r) / (2 * r + 1), w = 1 + t * r;               // flaring downwards
        if (Math.abs(xx) > w || t < 0) continue;
        const lip = y === Math.ceil(r) + 1 && Math.abs(xx) % 2 === 1;
        put(cx + xx, cy + y, grain(lip ? [226, 244, 244] : ramp(bell, 0.25 + (1 - t) * 0.4 - xx * 0.06), 5));
      }
    }
    for (let i = 0; i < 6; i++) {                        // leaves at the foot
      put(14 - i, N - 3 - Math.round(i * 0.6), grain(ramp(P.grass, 0.45), 5));
      put(15 + i, N - 5 - Math.round(i * 0.5), grain(ramp(P.grass, 0.5), 5));
    }
  });
  tile(T.TALL_FERN, () => {
    clear();
    for (const [x0, ang, len] of [[16, -1.57, 31], [13, -2.05, 26], [19, -1.1, 27], [14, -2.5, 18], [18, -0.65, 18], [16, -1.8, 22]]) {
      let x = x0, y = N - 1, a = ang;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        put(Math.round(x), Math.round(y), grain(ramp(grassN, 0.15 + t * 0.3), 4));
        if (i > 3 && i % 2 === 1) {
          const w = Math.round(3.4 * Math.sin(t * Math.PI) + 0.6);
          for (const sd of [-1, 1]) for (let k = 1; k <= w; k++) {
            put(Math.round(x + Math.cos(a + sd * 1.1) * k), Math.round(y + Math.sin(a + sd * 1.1) * k), grain(ramp(grassN, 0.3 + t * 0.45 + k * 0.04), 5));
          }
        }
        x += Math.cos(a); y += Math.sin(a); a += (a < -1.57 ? -1 : 1) * 0.02;
      }
    }
  });
  tile(T.CATTAIL, () => {
    clear();
    for (const [x0, h, lean] of [[9, 30, -0.04], [17, 27, 0.02], [24, 31, 0.05]]) {
      for (let k = 0; k < h; k++) put(Math.round(x0 + lean * k), N - 1 - k, grain(ramp(NP.reed, 0.25 + (k / h) * 0.5), 4));
      const top = N - h, hx = Math.round(x0 + lean * (h - 6));
      for (let y = top + 3; y < top + 12; y++) for (let x = -1; x <= 2; x++) {
        if ((y === top + 3 || y === top + 11) && (x === -1 || x === 2)) continue;
        put(hx + x, y, grain(ramp(NP.cattail, 0.15 + (2 - x) * 0.18 + rnd() * 0.1), 5));
      }
      put(hx, top + 1, ramp(NP.reed, 0.6)); put(hx, top + 2, ramp(NP.reed, 0.5));
    }
    for (const [x0, dir] of [[12, -1], [14, 1], [21, 1], [20, -1]]) {     // long leaves
      let x = x0;
      for (let i = 0; i < 22; i++) { put(Math.round(x), N - 1 - i, grain(ramp(NP.reed, 0.45 + i * 0.015), 4)); x += dir * i * 0.025; }
    }
  });
  tile(T.CACTUS_FLOWER, (s) => {
    clear();
    for (let y = 14; y < N; y++) for (let x = 7; x < 25; x++) {          // a round pad
      const dx = (x + 0.5 - 16) / 9, dy = (y + 0.5 - 23) / 9;
      if (dx * dx + dy * dy > 1) continue;
      const rib = Math.cos(dx * 7) * 0.12;
      put(x, y, grain(ramp(P.cactus, 0.35 + rib - dy * 0.2 - dx * 0.1 + (fbm(x, y, 4, 2, s) - 0.5) * 0.15), 4));
    }
    for (let k = 0; k < 9; k++) put(9 + ri(14), 17 + ri(12), [214, 206, 170]);
    for (const [cx, cy, r] of [[12, 13, 3.2], [20, 12, 3.6], [16, 9, 2.8]]) {
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        const d = Math.hypot(x, y);
        if (d > r) continue;
        const a = Math.atan2(y, x), petal = (Math.cos(a * 5) + 1) / 2;
        if (d > r * (0.6 + petal * 0.4)) continue;
        put(cx + x, cy + y, grain(d < 1 ? [244, 214, 96] : ramp([[150, 30, 92], [196, 50, 120], [230, 92, 156], [248, 150, 196]], 0.3 + (1 - d / r) * 0.5), 5));
      }
    }
  });
  tile(T.BARREL_CACTUS, (s) => {
    each((x, y, px, py) => {
      const dx = ((x % 4) - 1.5) / 2, rib = 1 - dx * dx;                // narrow, close-set ribs
      const f = 0.15 + rib * 0.5 + (fbm(px, py, 4, 2, s, 8) - 0.5) * 0.2 + rnd() * 0.08;
      set(x, y, grain(ramp(P.cactus, f), 4));
    });
    for (let r = 0; r < 8; r++) for (let y = (r * 3) % 8 + 2; y < N; y += 8) {   // hooked spines on the ribs
      put(r * 4 + 1, y, [222, 190, 120]); put(r * 4 + 2, y + 1, [170, 130, 76]);
    }
    for (let x = 0; x < N; x++) { scale(x, 0, 0.8); scale(x, N - 1, 0.75); }
  });
  tile(T.BARREL_CACTUS_TOP, (s) => {
    each((x, y, px, py) => {
      const dx = px - 16, dy = py - 16, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      let f = 0.4 + Math.cos(a * 14) * 0.2 * clamp(r / 8) + rnd() * 0.08 + (fbm(px, py, 8, 1, s) - 0.5) * 0.12;
      if (r > 14.5) f -= 0.25;
      set(x, y, grain(ramp(P.cactus, f), 4));
    });
    for (let k = 0; k < 10; k++) {                       // a crown of small yellow flowers
      const a = (k / 10) * Math.PI * 2, x = Math.round(16 + Math.cos(a) * 4), y = Math.round(16 + Math.sin(a) * 4);
      set(x, y, [236, 196, 70]); set(x + 1, y, [212, 160, 52]);
    }
    set(16, 16, [196, 140, 44]);
  });
  tile(T.VINE_TUFT, () => {
    clear();
    const vine = [[44, 76, 30], [58, 98, 38], [74, 118, 48], [94, 138, 60], [118, 156, 78]];
    for (let k = 0; k < 9; k++) {
      let x = 2 + k * 3.4 + rnd() * 2;
      const len = 12 + ri(20);
      for (let y = 0; y < len; y++) {
        put(Math.round(x), y, grain(ramp(vine, 0.25 + rnd() * 0.1), 4));
        if (y % 3 === 1) {                                 // leaves along the strand
          const sd = (y + k) % 2 ? 1 : -1;
          put(Math.round(x) + sd, y, grain(ramp(vine, 0.6 + rnd() * 0.2), 4));
          put(Math.round(x) + sd * 2, y + 1, grain(ramp(vine, 0.45), 4));
          put(Math.round(x) + sd, y + 1, grain(ramp(vine, 0.5), 4));
        }
        x += Math.sin(y * 0.4 + k) * 0.25;
      }
    }
  });
  tile(T.MUSHROOM_RED, () => {
    clear();
    const russet = [[96, 34, 20], [134, 52, 28], [168, 74, 38], [196, 102, 56], [218, 138, 86]];
    mushroom(12, 31, 9, 7, 6, russet, NP.stem, 0); mushroom(23, 31, 5, 5, 4, russet, NP.stem, 0);
  });
  tile(T.CORAL_VIOLET, (s) => {
    const violet = [[56, 24, 84], [86, 40, 124], [120, 64, 164], [156, 102, 200], [196, 156, 230]];
    each((x, y, px, py) => set(x, y, grain(ramp(violet, 0.25 + fbm(px, py, 4, 2, s) * 0.3 + rnd() * 0.1), 4)));
    for (let k = 0; k < 7; k++) {                        // branching tubes
      walk(ri(N), ri(N), 10 + ri(10), (rnd() - 0.5) * 1.2, -0.9, (x, y, i) => {
        set(x, y, grain(ramp(violet, 0.75 + rnd() * 0.15), 4)); set(x + 1, y, grain(ramp(violet, 0.55), 4)); scale(x - 1, y, 0.8);
        if (i % 6 === 5) set(x, y - 1, ramp(violet, 1));
      });
    }
  });

  // Item sprites (2.5).
  sprite(I.CLAY_BALL, (px, py) => {
    const l = sphere(px, py, 16, 17, 9);
    return l === null ? null : ramp([[92, 98, 112], [124, 130, 144], [152, 158, 172], [182, 188, 200], [210, 216, 226]], 0.1 + l * 0.85);
  });
  sprite(I.BRICK_ITEM, (px, py) => {
    // A brick seen from the front, above and the right: front, top and end faces.
    const x = px - 16, y = py - 16, k = 0.8;
    if (x >= -13 && x < 9 && y >= -1 && y < 7) return ramp(P.brick, (y < 0 ? 0.65 : 0.42) + rnd() * 0.08);
    const ty = -1 - y;                                  // height above the front's top edge
    if (ty > 0 && ty <= 6 && x >= -13 + ty * k && x < 9 + ty * k) return ramp(P.brick, 0.82 + rnd() * 0.08);
    const ex = x - 9;                                   // across the right end
    if (ex >= 0 && ex < 6 * k && y >= -1 - ex / k && y < 7 - ex / k) return ramp(P.brick, 0.2 + rnd() * 0.06);
    return null;
  });
  sprite(I.CHARCOAL, (px, py, u, v, s) => {
    const dx = px - 16, dy = py - 16, a = -0.6;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) > 11 - Math.abs(ly) * 0.3 || Math.abs(ly) > 6.5) return null;
    const ring = Math.sin(lx * 1.4 + Math.sin(ly) * 1.5) > 0.6 ? -0.12 : 0;    // wood grain left in it
    return ramp([[22, 18, 16], [38, 32, 28], [58, 48, 42], [84, 72, 62]], 0.25 - ly * 0.04 + ring + rnd() * 0.08);
  });
  sprite(I.HIDE, (px, py, u, v, s) => {
    const dx = px - 16, dy = py - 16, a = Math.atan2(dy, dx);
    const r0 = 11 + Math.sin(a * 4) * 2.2 + Math.sin(a * 7 + 1) * 1;          // a stretched skin's lobes
    if (Math.hypot(dx, dy * 1.1) > r0) return null;
    return ramp(P.hide, 0.3 + vnoise(px, py, 8, 8, s) * 0.3 + (-dx - dy) * 0.012 + rnd() * 0.1);
  });
  sprite(I.LEATHER, (px, py) => {
    const dx = px - 16, dy = py - 16;
    const w = 11 + Math.sin(dy * 0.5) * 0.8, h = 9 + Math.cos(dx * 0.4) * 0.8;
    if (Math.abs(dx) > w || Math.abs(dy) > h) return null;
    const stitch = (Math.abs(Math.abs(dx) - (w - 2.5)) < 0.6 || Math.abs(Math.abs(dy) - (h - 2.5)) < 0.6) && (Math.floor(px + py) % 3 === 0);
    if (stitch) return [214, 190, 150];
    return ramp([[96, 56, 30], [128, 78, 42], [156, 100, 58], [180, 124, 78]], 0.45 - dy * 0.02 - dx * 0.01 + rnd() * 0.05);
  });

  // ---------- ores, metals, gems and tools (section 3, task 4) ----------
  // A five-step ramp around one colour: shadow, dark, the colour, light, highlight.
  const pal5 = (c) => [mul3(c, 0.42), mul3(c, 0.68), c, mix3(c, [255, 255, 255], 0.35), mix3(c, [255, 255, 255], 0.7)];
  // Copy another tile's pixels into this one (the host rock of an ore).
  const copyTile = (src) => {
    const sx = tileX(src), sy = tileY(src);
    each((x, y) => { const i = ((sy + y) * S + sx + x) * 4; set(x, y, [d[i], d[i + 1], d[i + 2]], d[i + 3]); });
  };
  // An ore: the host rock with flecks of `rgb` drawn in one of several patterns, so ores tell
  // apart by shape as well as colour: 'cluster' (round lumps), 'nugget' (lumps with a bright
  // edge and a second colour), 'speck' (many small grains), 'streak' (short slanted seams),
  // 'crystal' (faceted diamonds) and 'vein' (glowing cracks).
  // `glow` above 1 lightens the rock around the flecks instead of darkening it (dark ores on dark rock).
  const oreTile = (host, rgb, pattern, s, second = null, glow = 1) => {
    copyTile(host);
    const pal = pal5(rgb);
    const halo = (cx, cy, r, k) => {
      const kk = glow > 1 ? glow : k;
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) scale(cx + x, cy + y, kk);
    };
    if (pattern === 'cluster' || pattern === 'nugget') {
      for (let k = 0; k < (pattern === 'cluster' ? 6 : 5); k++) {
        const cx = 3 + ri(26), cy = 3 + ri(26);
        halo(cx, cy, 4, 0.88);
        for (let j = 0; j < 3; j++) {
          const nx = cx + ri(5) - 2, ny = cy + ri(5) - 2, r = 1 + rnd() * 1.2;
          for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
            if (x * x + y * y > r * r + rnd() * 1.2) continue;
            set(nx + x, ny + y, grain(ramp(pal, 0.3 + (-x - y) * 0.12 + rnd() * 0.2), 5));
          }
          if (pattern === 'nugget') set(nx - 1, ny - 1, ramp(pal, 0.95));
          if (second && rnd() < 0.7) set(nx + 1, ny + ri(2), grain(second, 8));
        }
      }
    } else if (pattern === 'speck') {
      for (let k = 0; k < 7; k++) halo(3 + ri(26), 3 + ri(26), 3, 0.92);
      for (let k = 0; k < 22; k++) {
        const x = ri(N), y = ri(N);
        set(x, y, grain(ramp(pal, 0.75 + rnd() * 0.2), 6));
        set(x + 1, y, grain(ramp(pal, 0.5 + rnd() * 0.2), 6));
        if (rnd() < 0.6) set(x, y + 1, grain(ramp(pal, 0.35 + rnd() * 0.15), 6));
        scale(x + 1, y + 1, 0.6); scale(x - 1, y, 0.8);
      }
    } else if (pattern === 'streak') {
      for (let k = 0; k < 6; k++) {
        const x0 = ri(N), y0 = ri(N), len = 4 + ri(4);
        for (let i = 0; i < len; i++) {
          const x = x0 + i, y = y0 - Math.floor(i * 0.6);
          set(x, y, grain(ramp(pal, 0.6 + (i === 1 ? 0.35 : 0) + rnd() * 0.15), 4));
          set(x, y + 1, grain(ramp(pal, 0.25 + rnd() * 0.1), 4));
          scale(x, y + 2, 0.8);
        }
      }
    } else if (pattern === 'crystal') {
      for (let k = 0; k < 5; k++) {
        const cx = 4 + ri(24), cy = 4 + ri(24), r = 1.6 + rnd() * 1.4;
        halo(cx, cy, 4, 0.8);
        for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
          const m = Math.abs(x) + Math.abs(y) * 0.7;
          if (m > r) continue;
          const f = x < 0 ? (y < 0 ? 0.92 : 0.55) : (y < 0 ? 0.7 : 0.3);
          set(cx + x, cy + y, grain(ramp(pal, f + (m > r - 0.8 ? -0.15 : 0)), 3));
        }
        set(cx - 1, cy - 1, [255, 255, 255]);
      }
    } else if (pattern === 'vein') {
      for (let k = 0; k < 4; k++) {
        walk(ri(N), ri(N), 9 + ri(8), rnd() < 0.5 ? 0.8 : -0.8, 0.5, (x, y) => {
          set(x, y, grain(ramp(pal, 0.75 + rnd() * 0.25), 4));
          tint(x + 1, y, rgb, 0.45); tint(x, y + 1, rgb, 0.3); tint(x - 1, y, rgb, 0.2);
        });
      }
      for (let k = 0; k < 6; k++) set(ri(N), ri(N), ramp(pal, 0.95));
    }
  };
  // Ore looks, by ORES key: fleck colour, pattern, and a second colour for some.
  const ORE_LOOK = {
    COAL: [[54, 54, 58], 'cluster'],
    COPPER: [[204, 112, 58], 'nugget', [84, 168, 136]],
    TIN: [[196, 216, 192], 'speck'],
    IRON: [[204, 152, 118], 'cluster'],
    SILVER: [[220, 230, 244], 'streak'],
    GOLD: [[244, 204, 52], 'nugget', [255, 246, 190]],
    RUBY: [[206, 28, 52], 'crystal'],
    SAPPHIRE: [[44, 84, 222], 'crystal'],
    TOPAZ: [[244, 150, 36], 'crystal'],
    SKYGLASS: [[92, 196, 204], 'crystal'],
    EMBERSTONE: [[255, 112, 28], 'vein'],
  };
  for (const o of ORES) {
    const [rgb, pattern, second] = ORE_LOOK[o.key];
    if (o.block !== 'COAL_ORE' && o.block !== 'ORE') {
      tile(T[o.block], (s) => oreTile(o.where === 'ember' ? T.BASALT_SIDE : T.STONE, rgb, pattern, s, second));
    }
    // On Deepstone coal is drawn darker, in lighter rock, so it still shows.
    if (o.deep) tile(T[o.deep], (s) => (o.key === 'COAL' ? oreTile(T.DEEPSTONE, [26, 26, 30], pattern, s, null, 1.4)
      : oreTile(T.DEEPSTONE, mix3(rgb, [255, 255, 255], 0.08), pattern, s, second)));
  }

  // Metals and gems: a palette for each.
  const MP = {
    copper: COPPER,
    tin: [[92, 98, 96], [134, 140, 136], [172, 178, 172], [204, 208, 200], [232, 234, 226]],
    bronze: [[78, 50, 20], [120, 82, 34], [164, 120, 54], [196, 154, 80], [226, 192, 120]],
    iron: [[88, 84, 80], [128, 124, 120], [170, 166, 160], [206, 202, 196], [236, 234, 230]],
    silver: SILVER.map((c) => mix3(c, [196, 216, 255], 0.18)),
    gold: [[124, 82, 10], [182, 132, 22], [226, 180, 40], [246, 214, 84], [255, 242, 168]],
    ember: [[34, 14, 14], [66, 24, 20], [112, 36, 24], [186, 76, 30], [255, 182, 80]],
    ruby: pal5([196, 26, 48]), sapphire: pal5([40, 78, 210]), topaz: pal5([240, 148, 34]),
    coal: [[14, 14, 16], [26, 26, 28], [40, 40, 44], [62, 62, 68], [92, 92, 100]],
  };
  // Storage blocks: metal plates with a bevel and rivets; gems and skyglass as cut facets; coal in lumps.
  const metalBlock = (pal, s) => {
    each((x, y, px, py) => {
      const e = edgeOf(x, y);
      let f = 0.5 + (fbm(px * 4, py * 0.5, 4, 2, s) - 0.5) * 0.25 + rnd() * 0.06;   // brushed
      if (e === 0) f = 0.18; else if (e === 1) f += x === 1 || y === 1 ? 0.28 : -0.2;
      else if (e === 2) f += x === 2 || y === 2 ? 0.12 : -0.1;
      set(x, y, grain(ramp(pal, f), 3));
    });
    for (const [cx, cy] of [[5, 5], [26, 5], [5, 26], [26, 26]]) {
      set(cx, cy, ramp(pal, 0.95)); set(cx + 1, cy, ramp(pal, 0.6)); set(cx, cy + 1, ramp(pal, 0.6)); set(cx + 1, cy + 1, ramp(pal, 0.15));
    }
  };
  const gemBlock = (pal, s) => {
    each((x, y, px, py) => {
      const cx = (x & 15) - 7.5, cy = (y & 15) - 7.5, e = edgeOf(x & 15, y & 15);
      // Four facets per cell, lit from the top left.
      const f = cy < -Math.abs(cx) ? 0.85 : cx < -Math.abs(cy) ? 0.65 : cx > Math.abs(cy) ? 0.4 : 0.25;
      const ring = Math.max(Math.abs(cx), Math.abs(cy)) < 3 ? 0.12 : 0;
      set(x, y, grain(ramp(pal, e === 0 ? 0.1 : f + ring + (fbm(px, py, 4, 2, s) - 0.5) * 0.1), 3));
    });
    for (let k = 0; k < 4; k++) set(ri(N), ri(N), [255, 255, 255]);
  };
  const coalBlock = (s) => {
    const pts = Array.from({ length: 12 }, () => ({ x: rnd() * N, y: rnd() * N }));
    each((x, y, px, py) => {
      const [b, d1, d2] = voronoi(pts, px, py);
      const f = d2 - d1 < 1 ? 0.05 : 0.3 + ((b * 37) % 10) / 30 + (fbm(px, py, 8, 2, s) - 0.5) * 0.2 - d1 * 0.015;
      set(x, y, grain(ramp(MP.coal, f), 3));
    });
  };
  const STORAGE_LOOK = {
    COAL_BLOCK: null, COPPER_BLOCK: 'copper', TIN_BLOCK: 'tin', BRONZE_BLOCK: 'bronze', IRON_BLOCK: 'iron', SILVER_BLOCK: 'silver',
    GOLD_BLOCK: 'gold', RUBY_BLOCK: 'ruby', SAPPHIRE_BLOCK: 'sapphire', TOPAZ_BLOCK: 'topaz', SKYGLASS_BLOCK: 'sky', EMBERSTEEL_BLOCK: 'ember',
  };
  for (const st of STORAGE) {
    const look = STORAGE_LOOK[st.key];
    tile(T[st.key], (s) => {
      if (!look) coalBlock(s);
      else if (look === 'sky') gemBlock(P.sky, s);
      else if (['ruby', 'sapphire', 'topaz'].includes(look)) gemBlock(MP[look], s);
      else metalBlock(MP[look], s);
      if (look === 'ember') {
        for (let k = 0; k < 3; k++) walk(4 + ri(24), 4 + ri(24), 7 + ri(6), rnd() < 0.5 ? 0.8 : -0.8, 0.5, (x, y) => {
          if (edgeOf(wrapi(x, N), wrapi(y, N)) > 2) { set(x, y, ramp(MP.ember, 0.95)); tint(x + 1, y, [255, 140, 40], 0.4); }
        });
      }
    });
  }

  // Raw metal: a rough lump of ore-coloured rock with bright nuggets.
  const rawOre = (pal, rock) => (px, py, u, v, s) => {
    const dx = px - 16, dy = py - 17, a = Math.atan2(dy, dx);
    const r0 = 9.5 + 1.6 * Math.sin(a * 3 + 2) + 0.9 * Math.sin(a * 7 + 1);
    if (Math.hypot(dx, dy) > r0) return null;
    const lit = (1 - (px + py) / 32) * 0.3;
    if (vnoise(px, py, 5, 5, s) > 0.38) return ramp(pal, 0.3 + vnoise(px, py, 8, 8, s + 5) * 0.3 + lit + rnd() * 0.08);
    return ramp(rock, 0.2 + vnoise(px, py, 4, 4, s + 3) * 0.3 + lit + rnd() * 0.06);
  };
  // Ingot: a bar seen from the front, the top and the right end.
  const ingot = (pal) => (px, py) => {
    const x = px - 16, y = py - 18, k = 0.8;
    if (x >= -12 && x < 8 && y >= -1 && y < 6) return ramp(pal, (y < 1 ? 0.62 : 0.45) - (x + 12) * 0.004 + rnd() * 0.05);
    const ty = -1 - y;                                    // height above the front's top edge
    if (ty > 0 && ty <= 6 && x >= -12 + ty * k + 1.5 && x < 8 + ty * k - 1.5) return ramp(pal, ty === 6 ? 0.7 : 0.88 + rnd() * 0.05);
    const ex = x - 8;
    if (ex >= 0 && ex < 6 * k - 1 && y >= -1 - ex / k && y < 6 - ex / k) return ramp(pal, 0.22 + rnd() * 0.05);
    return null;
  };
  // Gem: a cut stone, its facets lit from the top left.
  const gem = (pal) => (px, py) => {
    const dx = px - 16, dy = py - 16;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (dy < -4) { if (ay > 10 || ax > 11 - (ay - 4) * 0.9) return null; }
    else if (ax > 11 - (dy + 4) * 0.75 || dy > 11) return null;
    if (dy < -4) return ramp(pal, ax < 4 ? 0.95 : dx < 0 ? 0.8 : 0.6);   // crown
    if (dy < -2) return ramp(pal, 0.55);                                  // girdle
    return ramp(pal, dx < -2 ? 0.6 : dx > 2 ? 0.2 : 0.4);                 // pavilion
  };
  const ROCK = [[52, 50, 50], [74, 72, 70], [98, 95, 92], [122, 118, 114]];
  const RAW = {
    RAW_COPPER: [pal5([200, 108, 56]), ROCK], RAW_TIN: [pal5([200, 202, 192]), ROCK], RAW_IRON: [pal5([196, 146, 112]), ROCK],
    RAW_SILVER: [MP.silver, ROCK], RAW_GOLD: [MP.gold, ROCK], RAW_EMBERSTONE: [MP.ember, NP.basalt.slice(0, 4)],
  };
  for (const [k, [pal, rock]] of Object.entries(RAW)) sprite(I[k], rawOre(pal, rock));
  for (const [k, m] of [['COPPER_INGOT', 'copper'], ['TIN_INGOT', 'tin'], ['BRONZE_INGOT', 'bronze'], ['IRON_INGOT', 'iron'],
    ['SILVER_INGOT', 'silver'], ['GOLD_INGOT', 'gold'], ['EMBERSTEEL_INGOT', 'ember']]) sprite(I[k], ingot(MP[m]));
  for (const k of ['RUBY', 'SAPPHIRE', 'TOPAZ']) sprite(I[k], gem(MP[k.toLowerCase()]));

  // Tools of the new tiers, from the shapes of the first ones, and hoes for every tier.
  const hoeShape = (pal) => (px, py, u, v) => {
    // A narrow blade across the end of the handle, on one side, its edge bevelled.
    if (u > 22.5 && u < 27 && v > -9 && v < 1.5) {
      const tip = v < -6.5 && u < 24 + (-6.5 - v) * 0.8;
      if (tip) return null;
      return ramp(pal, 0.4 + (u - 22.5) * 0.08 + (v < -7 ? 0.15 : 0) + rnd() * 0.06);
    }
    return handleAt(u, v, 26);
  };
  const TOOL_PAL = { wood: P.wood, stone: P.steel, copper: MP.copper, bronze: MP.bronze, iron: MP.iron, sky: P.sky, ember: MP.ember, gold: MP.gold };
  for (const t of TOOL_TIERS) {
    for (const type of TOOL_TYPES) {
      const id = I[toolKey(type, t)];
      if (id <= I.SWORD_SKY) continue;     // drawn above
      sprite(id, type === 'hoe' ? hoeShape(TOOL_PAL[t.key]) : TOOL_SHAPES[type](TOOL_PAL[t.key]));
    }
  }

  // Armor (section 5, task 3): four pieces seen from the front, in each set's colours. A shape
  // gives each pixel a part: 'body', 'trim' (a lighter band or edge), 'seam' (a dark line) or null.
  const ARMOR_PAL = {
    LEATHER: [[66, 38, 20], [100, 60, 32], [134, 86, 50], [166, 116, 74], [198, 152, 106]],
    COPPER: MP.copper, BRONZE: MP.bronze, IRON: MP.iron, SKY: P.sky, EMBER: MP.ember,
  };
  const ARMOR_SHAPES = [
    (dx, py) => {                                   // helmet: a dome with a brow band, cheek guards round an open face
      const ax = Math.abs(dx);
      if (py <= 19) {
        if ((dx / 12) ** 2 + ((py - 19) / 13) ** 2 > 1) return null;
        if (py > 15.5) return 'trim';
        return ax < 0.8 && py > 8 ? 'seam' : 'body';
      }
      if (py > 27 || ax < 6.5 || ax > 12 - (py - 19) * 0.35) return null;
      return ax < 7.6 ? 'trim' : 'body';
    },
    (dx, py) => {                                   // chestplate: shoulders, a scooped neck, a tapered body
      const ax = Math.abs(dx);
      if (py < 4 || py > 28) return null;
      if ((dx / 5.5) ** 2 + ((py - 4) / 4.5) ** 2 < 1) return null;            // neck
      if (py < 12 && ax <= 14.5 - Math.max(0, py - 9) * 0.6) {                  // shoulders
        if (ax > 10.5 && py > 10) return null;
        return py < 5.6 || ax > 13 ? 'trim' : ax > 9.5 && ax < 10.5 ? 'seam' : 'body';
      }
      const half = 10.5 - Math.max(0, py - 20) * 0.25;
      if (ax > half) return null;
      if (py > 26.4) return 'trim';
      return ax < 0.6 ? 'seam' : 'body';
    },
    (dx, py) => {                                   // leggings: a waistband, two legs with a gap between
      const ax = Math.abs(dx);
      if (py < 4 || py > 29) return null;
      if (py < 8.5) return ax <= 11 ? 'trim' : null;
      if (ax > 11 - (py - 8.5) * 0.08) return null;
      if (py > 12 && ax < 1.6 + (py - 12) * 0.05) return null;
      if (py > 27) return 'trim';
      return ax > 5.8 && ax < 6.6 && py > 13 ? 'seam' : 'body';
    },
    (dx, py) => {                                   // boots: a pair, toes outwards, cuffs at the top
      const ax = Math.abs(dx);
      if (py < 8 || py > 28) return null;
      if (py < 20) {
        if (ax < 3.5 || ax > 11.5) return null;
        return py < 10.5 ? 'trim' : 'body';
      }
      const toe = 15 - Math.max(0, py - 24) * 0.6 - (py < 22 ? (22 - py) * 1.2 : 0);
      if (ax < 3.5 || ax > toe) return null;
      return py > 26.4 ? 'seam' : 'body';
    },
  ];
  for (const set of ARMOR_SETS) {
    const pal = ARMOR_PAL[set.key];
    ARMOR_SHAPES.forEach((shape, slot) => sprite(I[armorKey(slot, set)], (px, py) => {
      const dx = px - 16, part = shape(dx, py);
      if (!part) return null;
      // Lit from the top left, rounded towards the edges.
      let f = 0.55 - dx * 0.018 - (py - 16) * 0.012 + rnd() * 0.05;
      if (part === 'trim') f += 0.2;
      else if (part === 'seam') f -= 0.3;
      if (set.key === 'LEATHER' && part === 'trim' && Math.floor(px) % 3 === 0) return [222, 200, 160];       // stitching
      if (set.key === 'SKY' && part === 'body' && Math.abs(((px + py) % 9) - 4.5) < 0.6) f += 0.3;            // glints in the glass
      if (set.key === 'EMBER' && part === 'seam') return ramp(pal, 0.92);                                      // glowing seams
      return ramp(pal, clamp(f));
    }));
  }

  // Lava: molten orange churning around darker crusted patches, with bright seams.
  tile(T.LAVA, (s) => {
    const LAVA_PAL = [[120, 26, 6], [186, 56, 10], [232, 104, 18], [252, 160, 40], [255, 222, 120]];
    each((x, y, px, py) => {
      const qx = px + (fbm(px, py, 4, 2, s) - 0.5) * 6, qy = py + (fbm(px, py, 4, 2, s + 1) - 0.5) * 6;
      const f = fbm(qx, qy, 4, 3, s + 2);
      const seam = 1 - Math.min(1, Math.abs(f - 0.5) * 9);
      const crust = f < 0.34 ? (0.34 - f) * 2.2 : 0;
      set(x, y, grain(ramp(LAVA_PAL, clamp(0.45 + (f - 0.5) * 0.9 + seam * 0.45 - crust + rnd() * 0.06)), 4));
    });
  });
  // Emberglass: near-black volcanic glass with smooth violet sheen and a few ember glints.
  tile(T.EMBERGLASS, (s) => {
    const GLASS_PAL = [[14, 10, 20], [26, 18, 36], [42, 28, 58], [66, 44, 86], [104, 74, 124]];
    each((x, y, px, py) => {
      const f = fbm(px, py, 3, 2, s) * 0.6 + fbm(px, py, 8, 2, s + 1) * 0.25;
      const sheen = Math.max(0, 1 - Math.abs(px - py + (f - 0.5) * 14 - 4) / 3) * 0.35;
      set(x, y, grain(ramp(GLASS_PAL, clamp(f * 0.7 + sheen + rnd() * 0.04)), 3));
    });
    for (let k = 0; k < 6; k++) { const x = ri(N), y = ri(N); set(x, y, [255, 128, 40]); tint(x + 1, y, [200, 70, 20], 0.5); }
  });

  // ---------- crafting table, furnace and chest (section 4) ----------
  const DARK_WOOD = shade(P.planks, 0.62);
  // A frame of dark wood `w` px wide round the tile's edge, bevelled (lit from the top left).
  const woodFrame = (w) => each((x, y, px, py) => {
    const e = edgeOf(x, y);
    if (e >= w) return;
    let f = 0.45 + (fbm(px, py, 8, 2, 31) - 0.5) * 0.3 + rnd() * 0.1;
    if (e === 0) f -= 0.25; else if (e === w - 1) f = x === e || y === e ? f + 0.15 : f - 0.2;
    set(x, y, grain(ramp(DARK_WOOD, f), 4));
  });
  const ironPx = (x, y, f) => put(x, y, grain(ramp(MP.iron, f), 4));
  // Crafting table: a frame round an oak top ruled into a 3 by 3 grid; sides with legs and hanging
  // tools; a braced underside.
  tile(T.CRAFTING_TABLE_TOP, (s) => {
    planks(s, P.planks);
    woodFrame(3);
    each((x, y) => {
      const e = edgeOf(x, y);
      if (e < 3) return;
      if (x === 11 || x === 20 || y === 11 || y === 20) set(x, y, grain(ramp(DARK_WOOD, 0.1 + rnd() * 0.15), 3));
      else if (x === 12 || x === 21 || y === 12 || y === 21) scale(x, y, 1.1);
    });
  });
  tile(T.CRAFTING_TABLE_SIDE, (s) => {
    planks(s, P.planks);
    each((x, y, px, py) => {
      const rim = y < 5, leg = x < 4 || x > 27;
      if (!rim && !leg) { scale(x, y, 0.82); return; }
      let f = 0.45 + (fbm(px, py, 8, 2, s + 4) - 0.5) * 0.3 + rnd() * 0.1;
      if (y === 0 || (leg && !rim && (x === 0 || x === 28))) f += 0.15;
      if (y === 4 || (leg && !rim && (x === 3 || x === 31))) f -= 0.25;
      set(x, y, grain(ramp(DARK_WOOD, f), 4));
    });
    for (let y = 5; y < N; y++) scale(4, y, 0.7);           // shadow under the rim and beside the legs
    for (let x = 4; x < 28; x++) scale(x, 5, 0.7);
    // A saw: a grey blade with teeth under a wooden handle.
    for (let y = 8; y < 26; y++) for (let x = 8; x < 13; x++) {
      if (x === 8 && y % 2 === 0) continue;
      ironPx(x, y, x === 12 ? 0.85 : 0.45 + (y - 8) * 0.01);
    }
    for (let y = 6; y < 10; y++) for (let x = 9; x < 14; x++) put(x, y, grain(ramp(P.handle, x === 9 ? 0.2 : 0.6), 4));
    // A hammer: a handle with an iron head.
    for (let y = 10; y < 27; y++) { put(20, y, grain(ramp(DARK_WOOD, 0.75), 4)); put(21, y, grain(ramp(DARK_WOOD, 0.2), 4)); }
    for (let y = 7; y < 11; y++) for (let x = 16; x < 26; x++) ironPx(x, y, y === 7 ? 0.9 : y === 10 ? 0.2 : 0.55);
  });
  tile(T.CRAFTING_TABLE_BOTTOM, (s) => {
    planks(s, shade(P.planks, 0.78));
    woodFrame(2);
    each((x, y, px, py) => {          // two braces crossing the middle
      const d = Math.min(Math.abs(x - y), Math.abs(x + y - (N - 1)));
      if (edgeOf(x, y) < 2 || d > 1) return;
      set(x, y, grain(ramp(DARK_WOOD, 0.5 + (d === 0 ? 0.1 : -0.15) + (fbm(px, py, 8, 2, s) - 0.5) * 0.3), 4));
    });
  });
  // Furnace: dressed stone blocks with a bevelled frame; the front has a dark mouth with a grate
  // (glowing with fire when lit) and a vent above it.
  const furnaceSide = (s) => {
    bricks(s, P.stone, { h: 8, w: 16 });
    each((x, y, px, py) => {
      const e = edgeOf(x, y);
      if (e > 1) return;
      let f = 0.4 + (fbm(px, py, 8, 2, s) - 0.5) * 0.2 + rnd() * 0.08;
      f += e === 0 ? (x === 0 || y === 0 ? 0.15 : -0.3) : (x === 1 || y === 1 ? 0.25 : -0.05);
      set(x, y, grain(ramp(P.stone, f), 4));
    });
  };
  const furnaceFront = (s, lit) => {
    furnaceSide(s);
    const SOOT = [[10, 9, 9], [20, 18, 18], [32, 30, 29]];
    const FIRE = [[120, 30, 8], [196, 70, 14], [240, 128, 28], [255, 190, 70], [255, 236, 160]];
    // The vent: a narrow slot.
    for (let y = 8; y < 11; y++) for (let x = 9; x < 23; x++) set(x, y, grain(ramp(SOOT, rnd()), 2));
    for (let x = 9; x < 23; x++) { scale(x, 11, 1.2); scale(x, 7, 0.7); }
    // The mouth, with a stone lintel above it.
    for (let x = 6; x < 26; x++) { set(x, 14, grain(ramp(P.stone, 0.85), 3)); set(x, 15, grain(ramp(P.stone, 0.25), 3)); }
    each((x, y, px, py) => {
      if (x < 7 || x > 24 || y < 16 || y > 27) return;
      const depth = Math.min(x - 7, 24 - x, y - 16);
      if (!lit) { set(x, y, grain(ramp(SOOT, clamp(0.2 + depth * 0.05 + rnd() * 0.3)), 2)); return; }
      const flame = fbm(px, py * 0.6, 4, 2, s + 6) + (y - 16) / 12 * 0.6 - Math.abs(px - 16) / 20;
      set(x, y, grain(ramp(FIRE, clamp(flame * 0.9 + rnd() * 0.1)), 4));
    });
    // The grate: iron bars across the mouth, and its sill.
    for (let y = 16; y < 28; y++) for (const x of [11, 16, 21]) ironPx(x, y, lit ? 0.25 : 0.35);
    for (let x = 6; x < 26; x++) { ironPx(x, 22, lit ? 0.3 : 0.4); set(x, 28, grain(ramp(P.stone, 0.75), 3)); }
    if (lit) for (let y = 16; y < 28; y++) for (const x of [7, 24]) tint(x, y, [255, 150, 50], 0.35);
  };
  tile(T.FURNACE_FRONT, (s) => furnaceFront(s, false));
  tile(T.FURNACE_FRONT_LIT, (s) => furnaceFront(s, true));
  tile(T.FURNACE_SIDE, (s) => furnaceSide(s));
  tile(T.FURNACE_TOP, (s) => polished(s, P.stone, { inset: 4 }));
  // Chest: oak boards in a dark wooden frame, banded with iron; the front has the lid's seam and a latch.
  const CHEST_WOOD = shade(P.planks, 1.04);
  const chestBody = (s, seam) => {
    planks(s, CHEST_WOOD, { vertical: false });
    woodFrame(2);
    each((x, y) => {
      const corner = (x < 4 || x > 27) && (y < 4 || y > 27);
      if (corner) ironPx(x, y, edgeOf(x, y) === 0 ? 0.25 : 0.6 + rnd() * 0.1);
    });
    if (seam !== undefined) {
      for (let x = 0; x < N; x++) { set(x, seam, grain(ramp(DARK_WOOD, 0.05), 3)); set(x, seam + 1, grain(ramp(DARK_WOOD, 0.6), 3)); }
    }
  };
  tile(T.CHEST_FRONT, (s) => {
    chestBody(s, 11);
    // The latch: an iron plate across the seam with a keyhole.
    for (let y = 8; y < 17; y++) for (let x = 13; x < 19; x++) {
      const e = Math.min(x - 13, 18 - x, y - 8, 16 - y);
      ironPx(x, y, e === 0 ? (x === 13 || y === 8 ? 0.8 : 0.15) : 0.55);
    }
    put(15, 13, [24, 22, 22]); put(16, 13, [24, 22, 22]); put(15, 14, [40, 36, 34]);
  });
  tile(T.CHEST_SIDE, (s) => chestBody(s, 11));
  tile(T.CHEST_TOP, (s) => {
    chestBody(s);
    for (let y = 2; y < N - 2; y++) for (const x of [9, 22]) { ironPx(x, y, 0.55); ironPx(x + 1, y, 0.3); }   // straps
  });

  // ---------- farming (section 5) ----------
  // Farmland: dirt raked into four ridges and furrows running across the tile; the wet one darker
  // and cooler, with a sheen of water in the furrows.
  const farmland = (s, wet) => {
    each((x, y, px, py) => {
      const r = (y + 2) & 7;                           // 0..7 across one ridge
      const ridge = Math.sin((r + 0.5) / 8 * Math.PI); // 0 in the furrow, 1 on the crest
      let c = ramp(P.dirt, clamp(0.18 + ridge * 0.55 + (fbm(px, py, 8, 2, s) - 0.5) * 0.35 + rnd() * 0.12));
      if (r === 7 || r === 0) c = mul3(c, 0.74);       // the furrow's floor in shadow
      else if (r === 3) c = mul3(c, 1.08);             // light on the crest
      if (wet) {
        c = mix3(mul3(c, 0.58), [34, 30, 34], 0.18);
        if ((r === 7 || r === 0) && fbm(px, py, 4, 2, s + 3) > 0.52) c = mix3(c, [70, 84, 104], 0.35);
      }
      set(x, y, grain(c, 4));
    });
    for (let k = 0; k < 14; k++) {                     // clods and pebbles on the crests
      const x = ri(N), y = ((ri(4) * 8) + 1) & 31;
      set(x, y, grain(mul3(ramp(P.dirt, 0.85), wet ? 0.6 : 1), 6)); scale(x, y + 1, 0.8);
    }
  };
  tile(T.FARMLAND, (s) => farmland(s, false));
  tile(T.FARMLAND_WET, (s) => farmland(s, true));

  // Crops: four stages each, from a sprout to the ripe plant, every stage taller than the last.
  const LEAF = [[38, 70, 26], [52, 94, 34], [70, 118, 44], [94, 142, 60], [124, 166, 82]];
  const STRAW = [[118, 90, 36], [156, 122, 50], [196, 160, 72], [222, 192, 100], [240, 218, 140]];
  const HEIGHTS = [8, 14, 21, 28];
  // A stalk from (x, bottom) up h px, leaning; calls at(x, y, t) at each step (t: 0 at the foot, 1 at the tip).
  const stalk = (x, h, lean, pal, f0, at) => {
    for (let k = 0; k < h; k++) {
      const t = k / Math.max(1, h - 1), xx = Math.round(x + lean * t * t * h * 0.12), y = N - 1 - k;
      put(xx, y, grain(ramp(pal, f0 + t * 0.3 + rnd() * 0.08), 4));
      if (at) at(xx, y, t);
    }
  };
  const blade = (x0, y0, dir, len, pal, f0, droop = 0.25) => {
    let x = x0, y = y0, dy = -1;
    for (let i = 0; i < len; i++) {
      put(Math.round(x), Math.round(y), grain(ramp(pal, f0 + (i / len) * 0.3 + rnd() * 0.08), 4));
      x += dir; y += dy; dy += droop;
      if (dy > 0.6) dy = 0.6;
    }
  };
  const blob = (cx, cy, r, pal, f0) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y);
      if (d > r + 0.3) continue;
      put(Math.round(cx + x), Math.round(cy + y), grain(ramp(pal, clamp(f0 + (-x - y) / (r * 3) - d / (r * 6))), 4));
    }
  };
  const CROP_DRAW = {
    WHEAT: (stage, h) => {
      const ripe = stage === 3;
      const pal = ripe ? STRAW : stage === 2 ? LEAF.map((c, i) => mix3(c, STRAW[i], 0.3)) : LEAF;
      for (let k = 0; k < 7; k++) {
        const x = 4 + k * 4 + ri(2), hh = h - ri(4);
        stalk(x, hh, (rnd() - 0.5) * 2, pal, 0.2, null);
        if (stage >= 2) {                                // the ear: a plump head of grains
          const top = N - hh;
          for (let i = 0; i < 6; i++) {
            const y = top + i, f = 0.55 - i * 0.04 + rnd() * 0.1;
            put(x - 1 + (i & 1), y, grain(ramp(pal, f), 5)); put(x + (i & 1), y, grain(ramp(pal, f + 0.15), 5));
          }
          if (ripe) for (let i = 0; i < 3; i++) put(x + (i % 2 ? 1 : -1), top - 1 - i, grain(ramp(STRAW, 0.9), 3));   // awns
        } else blade(x, N - 1 - Math.floor(hh / 2), k % 2 ? 1 : -1, 3 + stage * 2, pal, 0.3);
      }
    },
    CARROT: (stage, h) => {
      // Feathery leaves in a fan; the ripe carrot's orange shoulder shows at the soil.
      for (let k = 0; k < 5 + stage * 2; k++) {
        const x = 8 + rnd() * 16, a = (rnd() - 0.5) * 3, hh = h - ri(5);
        stalk(x, hh, a, LEAF, 0.25, (xx, y, t) => {
          if (t > 0.35 && rnd() < 0.55) { put(xx - 1, y, grain(ramp(LEAF, 0.6 + rnd() * 0.2), 4)); put(xx + 1, y - 1, grain(ramp(LEAF, 0.5), 4)); }
        });
      }
      if (stage === 3) {
        const ORANGE = [[150, 60, 14], [196, 88, 22], [228, 122, 36], [244, 158, 70]];
        for (const cx of [11, 20]) for (let y = 27; y < N; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) <= 2 - (y - 27) * 0.3) put(cx + x, y, grain(ramp(ORANGE, 0.5 - x * 0.12), 4));
      }
    },
    POTATO: (stage, h) => {
      // A bushy plant of round leaves; the ripe one in flower.
      const n = 3 + stage * 3;
      for (let k = 0; k < n; k++) {
        const x = 9 + rnd() * 14, hh = Math.max(4, h - ri(7));
        stalk(x, hh, (rnd() - 0.5) * 3, LEAF, 0.15, null);
        blob(x + (rnd() - 0.5) * 3, N - hh + 1, 2 + (stage > 1 ? 1 : 0), LEAF, 0.45 + rnd() * 0.1);
      }
      if (stage === 3) for (let k = 0; k < 5; k++) {
        const x = 8 + ri(16), y = N - h + ri(6);
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) put(x + dx, y + dy, grain(dx || dy ? [214, 206, 226] : [232, 196, 60], 4));
      }
    },
    TOMATO: (stage, h) => {
      // A climbing vine round a stake; green fruit, red when ripe.
      for (let y = N - h; y < N; y++) { put(15, y, grain(ramp(P.wood, 0.55), 4)); put(16, y, grain(ramp(P.wood, 0.3), 4)); }
      for (let side = -1; side <= 1; side += 2) {
        stalk(15.5 + side * 2, h - 2, side * 2, LEAF, 0.2, (xx, y, t) => {
          if (rnd() < 0.3) blade(xx, y, side, 3 + stage, LEAF, 0.4, 0.4);
        });
      }
      if (stage >= 2) {
        const RED = [[120, 20, 18], [176, 36, 28], [214, 62, 44], [238, 112, 90]];
        const GREEN = [[60, 100, 30], [88, 132, 42], [122, 160, 60], [160, 190, 96]];
        for (const [x, y] of [[10, N - h + 8], [21, N - h + 11], [12, N - h + 16], [20, N - h + 4]]) blob(x, y, 2, stage === 3 ? RED : GREEN, 0.5);
      }
    },
    FLAX: (stage, h) => {
      // Many slender straight stems with narrow leaves; pale blue flowers when ripe.
      for (let k = 0; k < 9; k++) {
        const x = 3 + k * 3.2 + rnd(), hh = h - ri(4);
        stalk(x, hh, (rnd() - 0.5) * 1.2, LEAF, 0.3, (xx, y, t) => { if (t > 0.2 && rnd() < 0.18) put(xx + (rnd() < 0.5 ? -1 : 1), y, grain(ramp(LEAF, 0.55), 4)); });
        if (stage === 3) {
          const y = N - hh, BLUE = [[70, 96, 170], [104, 132, 206], [150, 176, 232], [200, 216, 246]];
          for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) put(Math.round(x) + dx, y + dy, grain(ramp(BLUE, 0.5 + rnd() * 0.3), 4));
          put(Math.round(x), y, [236, 222, 140]);
        } else if (stage === 2) put(Math.round(x), N - hh - 1, grain(ramp(LEAF, 0.85), 3));     // buds
      }
    },
  };
  for (const c of CROPS) {
    if (c.key === 'PUMPKIN') continue;
    for (let stage = 0; stage < c.stages; stage++) tile(T[`${c.block}_${stage}`], () => { clear(); CROP_DRAW[c.key](stage, HEIGHTS[stage]); });
  }
  // Pumpkin vines: low and spreading, with broad lobed leaves; the last stage sets a small fruit.
  const PUMPKIN = [[150, 70, 12], [196, 100, 20], [226, 132, 30], [242, 166, 60], [250, 200, 110]];
  for (let stage = 0; stage < 3; stage++) {
    tile(T[`PUMPKIN_VINE_${stage}`], () => {
      clear();
      const spread = 5 + stage * 5, h = 7 + stage * 5;
      for (let side = -1; side <= 1; side += 2) {     // runners along the ground
        for (let i = 0; i < spread; i++) put(16 + side * i, N - 1 - Math.round(Math.sin(i * 0.6) * 0.8), grain(ramp(LEAF, 0.3), 4));
      }
      for (let k = 0; k < 2 + stage * 2; k++) {
        const x = 16 + (rnd() - 0.5) * spread * 1.6, hh = Math.max(4, h - ri(5));
        stalk(x, hh, (rnd() - 0.5) * 2, LEAF, 0.2, null);
        blob(x, N - hh + 2, 3 + Math.min(stage, 1), LEAF, 0.35 + rnd() * 0.15);
      }
      if (stage === 2) blob(16, N - 5, 4, PUMPKIN.map((c) => mix3(c, LEAF[2], 0.3)), 0.5);
    });
  }
  // The Pumpkin: deep orange ribs down the sides; the top with its ribs meeting at a woody stalk.
  tile(T.PUMPKIN_SIDE, (s) => each((x, y, px, py) => {
    const rib = Math.abs(Math.sin((px + 2) / 32 * Math.PI * 5));      // five ribs across
    let f = 0.2 + rib * 0.55 + (fbm(px, py, 4, 2, s) - 0.5) * 0.2 + rnd() * 0.06;
    if (y < 2 || y > N - 3) f -= 0.12;
    set(x, y, grain(ramp(PUMPKIN, clamp(f)), 4));
  }));
  tile(T.PUMPKIN_TOP, (s) => {
    each((x, y, px, py) => {
      const dx = px - 16, dy = py - 16, a = Math.atan2(dy, dx), r = Math.hypot(dx, dy);
      const rib = Math.abs(Math.sin(a * 5));
      set(x, y, grain(ramp(PUMPKIN, clamp(0.25 + rib * 0.45 - r / 70 + (fbm(px, py, 4, 2, s) - 0.5) * 0.15 + rnd() * 0.05)), 4));
    });
    const STALK = [[58, 50, 26], [84, 74, 38], [112, 100, 54], [140, 126, 72]];
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 9) put(16 + x, 16 + y, grain(ramp(STALK, 0.5 - (x + y) * 0.08), 5));
  });
  // Wild crops: a loose, untidy clump of the ripe plant among grass.
  for (const c of CROPS) {
    if (c.key === 'PUMPKIN') continue;
    tile(T[c.wild], () => {
      clear();
      for (let k = 0; k < 6; k++) stalk(3 + rnd() * 26, 5 + ri(9), (rnd() - 0.5) * 3, P.grass, 0.25, null);
      CROP_DRAW[c.key](3, 22 + ri(5));
    });
  }

  // Seeds and crop items.
  const SEED_SPOTS = [[16, 16], [9, 12], [23, 11], [10, 22], [22, 22], [16, 7], [16, 26], [5, 17], [27, 17]];
  const seeds = (pal, w, h, n, spots) => (px, py) => {
    for (let k = 0; k < n; k++) {
      const [cx, cy] = SEED_SPOTS[k], t = 0.6 + k * 1.1;
      const dx = px - cx, dy = py - cy, u = dx * Math.cos(t) + dy * Math.sin(t), v = -dx * Math.sin(t) + dy * Math.cos(t);
      if ((u / w) ** 2 + (v / h) ** 2 < 1) return ramp(pal, clamp(0.55 - v / h * 0.3 - u / w * 0.1 + (spots && (Math.floor(px + py) % 5 === 0) ? -0.25 : 0)));
    }
    return null;
  };
  sprite(I.WHEAT_SEEDS, seeds(STRAW.map((c) => mul3(c, 0.85)), 2.6, 1.4, 7));
  sprite(I.TOMATO_SEEDS, seeds([[170, 150, 100], [196, 178, 124], [220, 204, 150], [238, 226, 182]], 2.4, 1.8, 6));
  sprite(I.FLAX_SEEDS, seeds([[56, 34, 20], [86, 54, 30], [120, 78, 44], [168, 120, 76]], 2.2, 1.3, 8));
  sprite(I.PUMPKIN_SEEDS, seeds([[176, 166, 130], [206, 198, 166], [228, 222, 196], [246, 242, 224]], 3.6, 2.2, 5));
  sprite(I.WHEAT, (px, py, u, v) => {
    // A sheaf: stalks bound with a band, ears at the top right.
    if (u > 6 && u < 31 && Math.abs(v) < 4) {
      if (u > 15 && u < 18) return ramp(P.wood, 0.3);
      if (u > 22) return ramp(STRAW, 0.55 + Math.sin(u * 2.4 + v) * 0.15 + rnd() * 0.08);
      return Math.round(v + 4) % 2 ? ramp(STRAW, 0.45 + rnd() * 0.08) : ramp(STRAW, 0.25);
    }
    return null;
  });
  sprite(I.CARROT, (px, py, u, v) => {
    if (u > 22 && u < 30 && Math.abs(v + (u - 26) * 0.4) < 1.2 + (u > 26 ? 1 : 0) * Math.abs(Math.sin(u))) return ramp(LEAF, 0.5 + rnd() * 0.2);
    const half = Math.max(0, (u - 3) / 19 * 4.2);
    if (u > 3 && u < 23 && Math.abs(v) < half) {
      const ring = Math.floor(u) % 4 === 0 ? -0.15 : 0;
      return ramp([[150, 60, 14], [196, 88, 22], [228, 122, 36], [244, 158, 70]], clamp(0.55 - v / half * 0.3 + ring));
    }
    return null;
  });
  sprite(I.POTATO, (px, py, u, v, s) => {
    const dx = px - 16, dy = py - 17, r = 10 + Math.sin(Math.atan2(dy, dx) * 3) * 1.2;
    if ((dx / r) ** 2 + (dy / (r * 0.75)) ** 2 > 1) return null;
    const eye = vnoise(px, py, 6, 6, s) > 0.78 ? -0.25 : 0;
    return ramp([[112, 82, 44], [148, 112, 64], [184, 146, 92], [214, 180, 128]], clamp(0.55 - dx * 0.025 - dy * 0.03 + eye + rnd() * 0.06));
  });
  sprite(I.TOMATO, (px, py) => {
    const star = Math.abs(px - 16) + Math.abs(py - 8) * 1.8;
    if (star < 4 && py < 10) return ramp(LEAF, 0.55);
    const l = sphere(px, py * 1.12, 16, 19 * 1.12, 10);
    return l === null ? null : ramp([[110, 18, 16], [168, 34, 26], [210, 58, 40], [236, 104, 82], [250, 180, 160]], 0.1 + l * 0.85);
  });
  sprite(I.FLAX_FIBRE, (px, py, u, v) => {
    // A twisted hank of pale fibre, tied in the middle.
    if (u < 3 || u > 29) return null;
    const w = 3.2 + Math.sin(u * 0.4) * 0.6;
    if (Math.abs(v) > w) return null;
    if (u > 15 && u < 17.5) return [138, 116, 80];
    return ramp([[150, 140, 112], [186, 176, 146], [214, 206, 178], [236, 230, 208]], clamp(0.5 + Math.sin((v + u * 0.6) * 1.8) * 0.2 + rnd() * 0.06));
  });

  // Foods the crops make (section 5, task 2).
  const CRUST = [[120, 64, 22], [164, 98, 36], [200, 136, 58], [226, 174, 96], [244, 214, 150]];
  sprite(I.BREAD, (px, py, u, v) => {
    // A long loaf lying corner to corner, its crust slashed three times across the top.
    const lu = u - 16, half = 6.2 * Math.sqrt(Math.max(0, 1 - (lu / 13) ** 2));
    if (Math.abs(lu) > 13 || Math.abs(v) > half) return null;
    const slash = Math.abs(((lu + 13) % 7.5) - 3.75) < 0.9 && v < half * 0.5 && v > -half * 0.7;
    return ramp(CRUST, clamp(0.62 - v / half * 0.32 - Math.abs(lu) * 0.012 + (slash ? 0.3 : 0) + rnd() * 0.05));
  });
  sprite(I.BAKED_POTATO, (px, py, u, v, s) => {
    // A browned skin split open along the top, the soft inside showing.
    const dx = px - 16, dy = py - 17, r = 10 + Math.sin(Math.atan2(dy, dx) * 3) * 1.2;
    if ((dx / r) ** 2 + (dy / (r * 0.75)) ** 2 > 1) return null;
    const split = Math.abs(dy + 2 + dx * 0.1) < 2.2 - Math.abs(dx) * 0.2;
    if (split) return ramp([[214, 186, 110], [234, 210, 136], [246, 230, 170], [252, 244, 206]], clamp(0.6 - (dy + 2) * 0.15 + rnd() * 0.08));
    const fleck = vnoise(px, py, 6, 6, s) > 0.8 ? -0.2 : 0;
    return ramp([[78, 48, 22], [112, 72, 34], [146, 100, 52], [178, 132, 76]], clamp(0.55 - dx * 0.025 - dy * 0.03 + fleck + rnd() * 0.06));
  });
  sprite(I.ROASTED_CARROT, (px, py, u, v) => {
    // The carrot's shape, its top trimmed, glazed deep orange with browned rings.
    const half = Math.max(0, (u - 3) / 19 * 4.2);
    if (u > 22 && u < 24.5 && Math.abs(v) < 2.6) return ramp([[70, 56, 24], [96, 80, 36], [124, 104, 50]], 0.5);
    if (u > 3 && u < 23 && Math.abs(v) < half) {
      const ring = Math.floor(u) % 4 === 0 ? -0.3 : 0;
      return ramp([[110, 38, 10], [156, 62, 16], [196, 92, 26], [226, 130, 52], [246, 186, 110]], clamp(0.55 - v / half * 0.35 + ring + rnd() * 0.05));
    }
    return null;
  });
  // A wooden bowl seen from above the rim: a dark opening, a grained side. fill: the contents' ramp.
  const BOWL_WOOD = [[84, 52, 26], [116, 76, 40], [148, 102, 58], [178, 132, 82], [204, 162, 110]];
  const bowl = (fill) => (px, py) => {
    const cx = 16, top = 13, rx = 13, ry = 4.5;
    const dx = (px - cx) / rx, dt = (py - top) / ry;
    const grain4 = Math.sin(px * 0.9 + py * 0.25) * 0.06;
    if (dx * dx + dt * dt <= 1) {
      // Rim and opening.
      if (dx * dx + dt * dt > 0.7) return ramp(BOWL_WOOD, clamp(0.75 - dt * 0.15 + grain4));
      if (fill) return ramp(fill, clamp(0.55 - dt * 0.2 - dx * 0.15 + (Math.hypot(px - 12, py - 12) < 1.6 ? 0.35 : 0) + rnd() * 0.05));
      return ramp(BOWL_WOOD, clamp(0.12 + dt * 0.25 + grain4));
    }
    // The side, a half ellipse below the rim.
    const depth = 13, dy = (py - top) / depth;
    if (py > top && dx * dx + dy * dy <= 1) return ramp(BOWL_WOOD, clamp(0.55 - dx * 0.25 - dy * 0.3 + grain4 + rnd() * 0.04));
    return null;
  };
  sprite(I.BOWL, bowl(null));
  sprite(I.TOMATO_SOUP, bowl([[120, 22, 14], [168, 40, 22], [204, 66, 36], [230, 108, 70], [246, 170, 140]]));
  sprite(I.PUMPKIN_PIE, (px, py) => {
    // A round pie tilted towards you: a crimped crust rim round orange filling, the crust's side below.
    const cx = 16, top = 13, rx = 14, ry = 8;
    const dx = (px - cx) / rx, dt = (py - top) / ry, q = dx * dx + dt * dt;
    if (q <= 1) {
      if (q > 0.62) {
        const crimp = Math.sin(Math.atan2(dt, dx) * 14) * 0.15;
        return ramp(CRUST, clamp(0.6 - dt * 0.15 + crimp + rnd() * 0.04));
      }
      return ramp(PUMPKIN, clamp(0.45 - dt * 0.2 - dx * 0.1 + (Math.hypot(px - 12, py - 10) < 1.8 ? 0.4 : 0) + rnd() * 0.05));
    }
    if (py > top && Math.abs(dx) <= 1 && (py - top - 6) <= ry * Math.sqrt(Math.max(0, 1 - dx * dx))) {
      return ramp(CRUST, clamp(0.35 - dx * 0.2 + (Math.floor(px) % 3 === 0 ? -0.08 : 0) + rnd() * 0.04));
    }
    return null;
  });

  // Buckets (section 5, task 6): an iron pail seen from a little above, its handle arched over the
  // rim, two ribs round its tapering side. fill: the contents' ramp in the opening, or null (empty:
  // the dark inside); glow: brighter flecks in the fill (lava).
  const bucket = (fill, glow) => (px, py, u, v, s) => {
    const cx = 16, rim = 11, rx = 11, ry = 3.6, bottom = 28;
    const dx = (px - cx) / rx, dt = (py - rim) / ry, q = dx * dx + dt * dt;
    // The handle: a thin arch over the opening, behind it at the ends.
    const hx = (px - cx) / 11.6, hy = (py - rim) / 9.5, hq = Math.sqrt(hx * hx + hy * hy);
    if (q <= 1) {
      if (q > 0.6) return ramp(MP.iron, clamp(0.78 - dt * 0.2 - dx * 0.12 + rnd() * 0.04));
      if (fill) {
        const fleck = glow && vnoise(px, py, 5, 5, s) > 0.72 ? 0.35 : 0;
        return ramp(fill, clamp(0.5 - dt * 0.25 - dx * 0.15 + fleck + (Math.hypot(px - 12.5, py - 10) < 1.5 ? 0.35 : 0) + rnd() * 0.05));
      }
      return ramp([[34, 32, 30], [52, 50, 47], [74, 71, 67], [96, 92, 88]], clamp(0.25 + dt * 0.3 + dx * 0.1 + rnd() * 0.05));
    }
    if (py < rim && hq > 0.93 && hq < 1.07) return ramp(MP.iron, clamp(0.5 - hx * 0.25 + rnd() * 0.04));
    // The side: from the rim down to a narrower base, its bottom edge curved.
    if (py > rim && py < bottom + 2.2) {
      const t = (py - rim) / (bottom - rim), half = rx - t * 3;
      const ex = (px - cx) / half;
      if (Math.abs(ex) > 1) return null;
      if (py > bottom && ((py - bottom) / 2.2) ** 2 + ex * ex > 1) return null;
      const rib = Math.abs(py - 16) < 0.9 || Math.abs(py - 23) < 0.9 ? 0.16 : 0;
      return ramp(MP.iron, clamp(0.62 - ex * 0.3 - ex * ex * 0.12 - t * 0.1 + rib + rnd() * 0.04));
    }
    return null;
  };
  sprite(I.BUCKET, bucket(null));
  sprite(I.WATER_BUCKET, bucket([[20, 52, 116], [32, 80, 164], [50, 116, 204], [94, 158, 228], [170, 210, 246]]));
  sprite(I.LAVA_BUCKET, bucket([[132, 30, 8], [190, 62, 12], [232, 112, 22], [250, 172, 52], [255, 232, 140]], true));

  // ---------- doors (section 5, task 4) ----------
  // Each door is two tiles, upper over lower, that meet at a lock rail across the middle. The art is
  // symmetric left to right (the pull is centred; no hinge is drawn), because the boxed mesh maps a
  // tile by position and so shows it mirrored from the other side or with the hinge the other way.
  // Wood: a frame of darker boards round vertical boards; a window of four panes above (see-through:
  // the solid pass cuts out clear pixels), a raised panel below. Iron: riveted plate with a barred
  // slit window above and two ribs below.
  const doorWood = (s, pal, o, upper) => {
    planks(s, shade(pal, 0.96), { ...o, vertical: true });
    const FRAME = shade(pal, 0.7);
    const frame = (x, y, lit) => set(x, y, grain(ramp(FRAME, clamp(0.45 + lit + (fbm(x + 0.5, y + 0.5, 4, 2, s + 9) - 0.5) * 0.3 + rnd() * 0.08)), 4));
    // Stiles down both sides; rails across the top, the bottom, and where the halves meet (the
    // lock rail: the upper tile's bottom rows and the lower tile's top rows).
    each((x, y) => {
      const stile = x < 3 || x > 28, rail = y < 3 || y > 28;
      if (!stile && !rail) return;
      // Bevels: the door's outer edge dark; a rail's lower edge in shadow and its upper edge lit.
      let lit = 0;
      if (x === 0 || x === 31 || (upper && y === 0) || (!upper && y === 31)) lit = -0.3;
      else if (!stile && y === 2) lit = -0.18;
      else if (!stile && y === 29) lit = 0.15;
      else if (!rail && (x === 2 || x === 29)) lit = -0.15;
      frame(x, y, lit);
    });
    if (upper) {
      // The window: four clear panes in a frame with a cross of glazing bars.
      for (let y = 6; y <= 25; y++) for (let x = 6; x <= 25; x++) {
        const edge = x === 6 || x === 25 || y === 6 || y === 25, bar = x === 15 || x === 16 || y === 15 || y === 16;
        if (edge || bar) frame(x, y, edge && y === 25 ? 0.12 : edge && y === 6 ? -0.2 : 0);
        else set(x, y, [0, 0, 0], 0);
      }
    } else {
      // A raised panel: lit along its top, in shadow along its bottom, the same on both sides.
      for (let y = 7; y <= 24; y++) for (let x = 7; x <= 24; x++) {
        const e = Math.min(x - 7, 24 - x, y - 7, 24 - y);
        if (e === 0) scale(x, y, y === 7 ? 1.18 : y === 24 ? 0.66 : 0.82);
        else if (e === 1) scale(x, y, y === 8 ? 1.08 : y === 23 ? 0.8 : 0.92);
      }
      // The pull, centred on the lock rail: a dark iron bar on two posts.
      for (let x = 12; x <= 19; x++) put(x, 1, grain(ramp(MP.iron, x === 12 || x === 19 ? 0.3 : 0.15 + (x - 12) * 0.02), 3));
      for (const x of [12, 19]) { put(x, 0, grain(ramp(MP.iron, 0.4), 3)); put(x, 2, grain(ramp(MP.iron, 0.05), 3)); }
    }
  };
  const doorIron = (s, upper) => {
    each((x, y, px, py) => {
      // Plate brushed across, darker towards its edges.
      const e = Math.min(x, 31 - x, upper ? y : 99, upper ? 99 : 31 - y);
      let f = 0.5 + (fbm(px * 0.25, py * 3, 4, 2, s) - 0.5) * 0.18 + rnd() * 0.05;
      if (e === 0) f = 0.12; else if (e === 1) f -= 0.12;
      if (upper ? y === 31 : y === 0) f = 0.2; // the seam between the halves
      set(x, y, grain(ramp(MP.iron, clamp(f)), 3));
    });
    const rivet = (x, y) => { put(x, y, grain(ramp(MP.iron, 0.9), 3)); put(x, y + 1, grain(ramp(MP.iron, 0.18), 3)); };
    for (let y = 4; y < 30; y += 6) { rivet(3, y); rivet(28, y); }
    if (upper) {
      // A slit window with two bars.
      for (let y = 7; y <= 18; y++) for (let x = 8; x <= 23; x++) {
        const e = Math.min(x - 8, 23 - x, y - 7, 18 - y);
        if (e === 0) put(x, y, grain(ramp(MP.iron, y === 18 ? 0.8 : 0.15), 3));
        else if (x === 13 || x === 18) put(x, y, grain(ramp(MP.iron, 0.45), 3));
        else set(x, y, [0, 0, 0], 0);
      }
    } else {
      // Two raised ribs and the centred pull.
      for (const ry of [11, 21]) for (let x = 6; x <= 25; x++) {
        put(x, ry, grain(ramp(MP.iron, 0.82), 3)); put(x, ry + 1, grain(ramp(MP.iron, 0.6), 3)); put(x, ry + 2, grain(ramp(MP.iron, 0.22), 3));
      }
      for (let x = 12; x <= 19; x++) put(x, 3, grain(ramp(MP.iron, 0.08), 3));
      for (const x of [12, 19]) { put(x, 2, grain(ramp(MP.iron, 0.3), 3)); put(x, 4, grain(ramp(MP.iron, 0.05), 3)); }
    }
  };
  for (const w of WOODS) {
    const pal = w.key === 'OAK' ? P.planks : WOOD[w.key].planks, o = w.key === 'OAK' ? {} : WOOD[w.key].o;
    tile(T[`${w.key}_DOOR_UPPER`], (s) => doorWood(s, pal, o, true));
    tile(T[`${w.key}_DOOR_LOWER`], (s) => doorWood(s, pal, o, false));
  }
  tile(T.IRON_DOOR_UPPER, (s) => doorIron(s, true));
  tile(T.IRON_DOOR_LOWER, (s) => doorIron(s, false));

  // ---------- trapdoors and the ladder (section 5, task 5) ----------
  // A trapdoor: boards across inside a darker frame, two iron straps over them and two small clear
  // spy-holes between the straps (cut out, so you see through). Symmetric both ways, as the boxed
  // mesh may show it mirrored or turned.
  const trapdoor = (s, pal, o) => {
    planks(s, shade(pal, 0.94), { ...o, vertical: false });
    const FRAME = shade(pal, 0.68);
    each((x, y) => {
      const e = Math.min(x, y, 31 - x, 31 - y);
      if (e > 2) return;
      const lit = e === 0 ? -0.3 : e === 2 ? (x <= 2 || y <= 2 ? 0.12 : -0.15) : 0;
      set(x, y, grain(ramp(FRAME, clamp(0.45 + lit + (fbm(x + 0.5, y + 0.5, 4, 2, s + 9) - 0.5) * 0.3 + rnd() * 0.08)), 4));
    });
    // The straps: dark iron, lit along the top row, a rivet near each end and at the middle.
    for (const sy of [6, 24]) {
      for (let x = 3; x <= 28; x++) {
        put(x, sy, grain(ramp(MP.iron, 0.55), 3));
        put(x, sy + 1, grain(ramp(MP.iron, 0.3), 3));
      }
      for (const rx of [5, 15, 16, 26]) put(rx, sy, grain(ramp(MP.iron, 0.9), 3));
    }
    // The spy-holes: 4 x 4, each framed by a rim one pixel wide, darkened all round.
    for (const hx of [9, 19]) {
      for (let y = 13; y <= 18; y++) for (let x = hx - 1; x <= hx + 4; x++) {
        const inner = x >= hx && x <= hx + 3 && y >= 14 && y <= 17;
        if (inner) set(x, y, [0, 0, 0], 0);
        else scale(x, y, 0.62);
      }
    }
  };
  for (const w of WOODS) {
    const pal = w.key === 'OAK' ? P.planks : WOOD[w.key].planks, o = w.key === 'OAK' ? {} : WOOD[w.key].o;
    tile(T[`${w.key}_TRAPDOOR`], (s) => trapdoor(s, pal, o));
  }
  // The ladder: two rails and four rungs on a clear tile (the wall shows between them). Rails are
  // lit on their left and shaded on their right; rungs lit on top; a dark peg where each rung meets
  // a rail.
  tile(T.LADDER, (s) => {
    clear();
    const pal = shade(P.planks, 0.92);
    const wood = (x, y, f) => set(x, y, grain(ramp(pal, clamp(f + (fbm(x * 0.4 + 0.5, y + 0.5, 3, 2, s) - 0.5) * 0.35 + rnd() * 0.06)), 4));
    for (const [r0, r1] of [[4, 7], [24, 27]]) {
      for (let y = 0; y < N; y++) for (let x = r0; x <= r1; x++) wood(x, y, x === r0 ? 0.62 : x === r1 ? 0.2 : 0.45);
    }
    for (const ry of [2, 10, 18, 26]) {
      for (let x = 8; x <= 23; x++) for (let y = ry; y <= ry + 2; y++) wood(x, y, y === ry ? 0.66 : y === ry + 2 ? 0.18 : 0.46);
      for (const px of [6, 25]) put(px, ry + 1, ramp(shade(pal, 0.5), 0.1));
    }
  });

  // Other players' figures (multiplayer). Drawn last, so the random stream of every tile above
  // stays as it was. Cloth is a light woven grey the game tints with each player's colour.
  tile(T.FIGURE_CLOTH, (s) => {
    each((x, y, px, py) => {
      const weave = ((x + y) % 4 < 2 ? 0.04 : -0.04) + (y % 2 ? 0.02 : -0.02);
      const v = 0.78 + (fbm(px, py, 4, 2, s) - 0.5) * 0.12 + weave + (rnd() - 0.5) * 0.05;
      set(x, y, grain([232 * v, 232 * v, 232 * v], 3));
    });
    for (let x = 0; x < N; x++) { scale(x, 0, 0.82); scale(x, N - 1, 0.86); }
  });
  const skin = (s) => each((x, y, px, py) => set(x, y, grain(mix3([206, 158, 118], [186, 136, 98], fbm(px, py, 3, 2, s) * 0.6 + rnd() * 0.15), 3)));
  tile(T.FIGURE_SKIN, (s) => skin(s));
  tile(T.FIGURE_FACE, (s) => {
    skin(s);
    // Round eyes with a light catch, soft cheeks and a small smile.
    for (const ex of [9, 21]) {
      for (let y = 12; y < 18; y++) for (let x = ex - 3; x < ex + 3; x++) {
        if (Math.hypot(x + 0.5 - ex, y + 0.5 - 15) < 2.8) set(x, y, [44, 34, 40]);
      }
      set(ex - 1, 13, [236, 232, 226]);
      for (let x = ex - 3; x < ex + 3; x++) tint(x, 20, [214, 120, 104], 0.35);
    }
    for (let x = 12; x < 20; x++) set(x, 23 + (x === 12 || x === 19 ? -1 : 0), [116, 62, 58]);
  });

  // ---------- the Lamplighters (2.7) ----------
  // Pale trimmed bricks, their worn form, a carved lamp niche, paving, blackened metal and a cold lamp.
  const PALE = [[132, 120, 100], [160, 147, 124], [184, 171, 147], [204, 192, 168], [222, 212, 190]];
  const DARK = [[24, 25, 29], [38, 39, 44], [54, 55, 61], [74, 75, 81], [98, 98, 103]];
  const paleBricks = (s) => {
    bricks(s, PALE, { h: 8, w: 16, mortar: [[104, 94, 78], [120, 109, 91], [134, 122, 102]] });
    // A lighter trim line along the top of every second course.
    each((x, y) => { if (y % 16 === 0) tint(x, y, [236, 228, 208], 0.45); });
  };
  tile(T.LAMPLIGHTER_BRICKS, paleBricks);
  tile(T.LAMPLIGHTER_BRICKS_WORN, (s) => {
    paleBricks(s);
    each((x, y, px, py) => {
      const m = fbm(px, py, 3, 3, s + 9);
      if (m > 0.6) set(x, y, grain(ramp(NP.moss, (m - 0.6) * 2 + rnd() * 0.35), 5));   // moss
      else if (m < 0.36) scale(x, y, 0.8);                                                  // damp
    });
    for (let k = 0; k < 6; k++) walk(ri(N), ri(N), 7 + ri(9), rnd() < 0.5 ? 0.7 : -0.7, 0.8, (x, y) => { scale(x, y, 0.55); scale(x + 1, y, 1.08); });
  });
  tile(T.LAMPLIGHTER_NICHE, (s) => {
    polished(s, PALE);
    each((x, y, px, py) => {
      const arch = py < 14 ? Math.hypot(px - 16, py - 14) : Math.abs(px - 16);
      if (py > 26 || arch > 9) return;
      if (arch > 7.4 || py > 24.6) { set(x, y, grain(ramp(PALE, 0.95), 4)); return; }       // the rim
      set(x, y, grain(ramp(PALE, 0.02 + (py - 5) * 0.012), 4));                               // the dark hollow
    });
    for (let y = 15; y < 24; y++) for (let x = 13; x < 19; x++) {                              // a small dead lamp
      const rim = y === 15 || y === 23 || x === 13 || x === 18;
      set(x, y, grain(ramp(DARK, rim ? 0.7 : 0.25), 4));
    }
  });
  tile(T.LAMPLIGHTER_PAVING, (s) => {
    cobbled(s, PALE.map((c) => mul3(c, 0.86)), 7);
    each((x, y, px, py) => { if (fbm(px, py, 4, 2, s + 4) > 0.66) tint(x, y, [96, 88, 66], 0.35); });
  });
  tile(T.BLACKENED_METAL, (s) => {
    polished(s, DARK, { inset: 5 });
    for (const [x, y] of [[3, 3], [28, 3], [3, 28], [28, 28]]) { set(x, y, [128, 126, 124]); scale(x, y + 1, 0.6); }   // rivets
    for (let k = 0; k < 14; k++) tint(ri(N), ri(N), [112, 66, 40], 0.35);                                              // rust
  });
  tile(T.OLD_LAMP, () => lanternSide(DARK, [[30, 34, 42], [44, 50, 60], [58, 66, 78], [76, 86, 98], [98, 110, 122]]));
  tile(T.OLD_LAMP_TOP, () => lanternTop(DARK));

  // Tiles supplied by mods: 32x32 RGBA pixel arrays keyed by tile index.
  for (const [i, px] of EXTRA_TILES) {
    const tx = tileX(i), ty = tileY(i);
    for (let y = 0; y < N; y++) d.set(px.subarray(y * N * 4, (y + 1) * N * 4), ((ty + y) * S + tx) * 4);
  }

  ctx.putImageData(img, 0, 0);
  canvas.mips = buildMips(img);
  return canvas;
}

// Per-tile mip chain: tiles are powers of two, so 2x2 boxes never straddle a
// tile edge and distant terrain stays clean instead of shimmering.
function buildMips(level0) {
  const out = [level0];
  let src = level0, size = level0.width, tile = N;
  while (tile > 2) {
    const ns = size >> 1;
    const dst = new ImageData(ns, ns);
    const a = src.data, b = dst.data;
    for (let y = 0; y < ns; y++) for (let x = 0; x < ns; x++) {
      let r = 0, g = 0, bl = 0, al = 0;
      for (let k = 0; k < 4; k++) {
        const i = ((y * 2 + (k >> 1)) * size + x * 2 + (k & 1)) * 4, w = a[i + 3];
        r += a[i] * w; g += a[i + 1] * w; bl += a[i + 2] * w; al += w;
      }
      const o = (y * ns + x) * 4;
      if (al > 0) { b[o] = r / al; b[o + 1] = g / al; b[o + 2] = bl / al; }
      b[o + 3] = Math.min(255, (al / 4) * 1.6); // keep foliage coverage from thinning out
    }
    out.push(dst);
    src = dst; size = ns; tile >>= 1;
  }
  return out;
}

// ---------- Icons ----------
// Icons are drawn from the atlas, where grass and leaves are neutral grey-green, so they get a
// fixed biome colour: the Plains grass and the Forest leaf.
export const ICON_TINT = Object.freeze({ grass: BIOMES[BIOME.PLAINS].grass, leaf: BIOMES[BIOME.FOREST].leaf });
function tileCanvas(atlas, tile, shade, tint) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const src = atlas.getContext('2d').getImageData(tileX(tile), tileY(tile), N, N);
  const m = ICON_TINT[tint] || [255, 255, 255];
  for (let i = 0; i < src.data.length; i += 4) {
    src.data[i] *= shade * m[0] / 255; src.data[i + 1] *= shade * m[1] / 255; src.data[i + 2] *= shade * m[2] / 255;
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
  if (isBlockId(id) && (BLOCKS[id].shape === 'cube' || BLOCKS[id].shape === 'fluid')) {
    const def = BLOCKS[id];
    const s = size, k = s / 2 / N;
    const face = (tile, shade, a, b, cc, dd, e, f, tint) => {
      g.setTransform(a, b, cc, dd, e, f);
      g.drawImage(tileCanvas(atlas, tile, shade, tint), 0, 0);
    };
    // Grass tints its top only; leaves tint every face. A furnace or chest shows its front on the left.
    face(def.front ?? def.side, 0.74, k, k / 2, 0, k, 0, s / 4, def.tint === 'leaf' ? 'leaf' : undefined);
    face(def.side, 0.56, k, -k / 2, 0, k, s / 2, s / 2, def.tint === 'leaf' ? 'leaf' : undefined);
    face(def.top, 1.0, k, -k / 2, k, k / 2, 0, s / 4, def.tint);
  } else if (isBlockId(id) && (BLOCKS[id].shape === 'slab' || BLOCKS[id].shape === 'stairs')) {
    // Slabs and stairs: their boxes, back to front, each with the part of the tile it covers.
    const def = BLOCKS[id], s = size, k = s / 2 / N, tint = def.tint === 'leaf' ? 'leaf' : undefined;
    const tiles = { top: tileCanvas(atlas, def.top, 1.0, def.tint), left: tileCanvas(atlas, def.side, 0.74, tint), right: tileCanvas(atlas, def.side, 0.56, tint) };
    // A part of a face: the tile rectangle (u, v, w, h) drawn through the face's transform.
    const part = (img, t, u, v, w, h) => { g.setTransform(...t); if (w > 0 && h > 0) g.drawImage(img, u, v, w, h, u, v, w, h); };
    const boxes = [...BOXES[id]].sort((a, b) => a[0][1] - b[0][1] || b[0][0] - a[0][0] || a[0][2] - b[0][2]);
    for (const [[x0, y0, z0], [x1, y1, z1]] of boxes) {
      // Seen from -x, +z, above: the left face is at x0, the right face at z1, the top at y1.
      part(tiles.left, [k, k / 2, 0, k, s / 2 * x0, s / 4 - s / 4 * x0], z0 * N, (1 - y1) * N, (z1 - z0) * N, (y1 - y0) * N);
      part(tiles.right, [k, -k / 2, 0, k, s / 2 * z1, s / 4 + s / 4 * z1], x0 * N, (1 - y1) * N, (x1 - x0) * N, (y1 - y0) * N);
      part(tiles.top, [k, -k / 2, k, k / 2, 0, s / 4 + s / 2 * (1 - y1)], x0 * N, z0 * N, (x1 - x0) * N, (z1 - z0) * N);
    }
  } else if (isBlockId(id) && BLOCKS[id].icon !== undefined) {
    // A door: flat, its upper tile (def.icon) over its lower tile (def.side), half as wide as tall.
    const def = BLOCKS[id];
    g.drawImage(tileCanvas(atlas, def.icon, 1), size / 4, 0, size / 2, size / 2);
    g.drawImage(tileCanvas(atlas, def.side, 1), size / 4, size / 2, size / 2, size / 2);
  } else {
    const tile = isBlockId(id) ? BLOCKS[id].side : ITEMS[id].tile;
    g.drawImage(tileCanvas(atlas, tile, 1, isBlockId(id) ? BLOCKS[id].tint : undefined), 0, 0, size, size);
  }
  const url = c.toDataURL();
  iconCache.set(id, url);
  return url;
}

// Small vector HUD icons (health, hunger, air, armor).
const HUD_STYLE = {
  heart: { fill: ['#d8675c', '#a63a33'] },
  food: { fill: ['#d9a066', '#9c6234'] },
  air: { fill: ['rgba(190,222,245,.9)', 'rgba(110,160,205,.9)'] },
  shield: { fill: ['#d6dde4', '#7f8c99'] },
};
function hudPath(g, kind) {
  g.beginPath();
  if (kind === 'heart') {
    g.moveTo(16, 28);
    g.bezierCurveTo(4, 20, 3, 13, 3, 10.5);
    g.bezierCurveTo(3, 6, 6.5, 3.5, 10, 3.5);
    g.bezierCurveTo(13, 3.5, 15, 5.5, 16, 7.5);
    g.bezierCurveTo(17, 5.5, 19, 3.5, 22, 3.5);
    g.bezierCurveTo(25.5, 3.5, 29, 6, 29, 10.5);
    g.bezierCurveTo(29, 13, 28, 20, 16, 28);
  } else if (kind === 'food') {
    // a rustic loaf: domed top, flat base
    g.moveTo(4, 24);
    g.bezierCurveTo(3, 15, 8, 8, 16, 8);
    g.bezierCurveTo(24, 8, 29, 15, 28, 24);
    g.quadraticCurveTo(28, 26, 26, 26);
    g.lineTo(6, 26);
    g.quadraticCurveTo(4, 26, 4, 24);
  } else if (kind === 'shield') {
    // a heater shield: flat top with rounded corners, sides curving to a point
    g.moveTo(16, 3.5);
    g.lineTo(26, 5.5);
    g.quadraticCurveTo(28, 6, 28, 8.5);
    g.bezierCurveTo(28, 18, 23, 24.5, 16, 29);
    g.bezierCurveTo(9, 24.5, 4, 18, 4, 8.5);
    g.quadraticCurveTo(4, 6, 6, 5.5);
  } else {
    g.arc(16, 16, 11, 0, Math.PI * 2);
  }
  g.closePath();
}
export function hudIcon(kind, fill) {
  // fill: 'full' | 'half' | 'empty'
  const key = 'hud-' + kind + fill;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const st = HUD_STYLE[kind];
  hudPath(g, kind);
  g.fillStyle = 'rgba(10,10,12,.45)';
  g.fill();
  if (fill !== 'empty') {
    g.save();
    if (fill === 'half') { g.beginPath(); g.rect(0, 0, 16, 32); g.clip(); hudPath(g, kind); }
    const grad = g.createLinearGradient(0, 4, 0, 28);
    grad.addColorStop(0, st.fill[0]); grad.addColorStop(1, st.fill[1]);
    g.fillStyle = grad;
    g.fill();
    if (kind === 'food') {
      g.strokeStyle = 'rgba(90,50,20,.55)'; g.lineWidth = 1.6;
      for (const x of [11, 16, 21]) { g.beginPath(); g.moveTo(x - 2, 13); g.lineTo(x + 2, 18); g.stroke(); }
    }
    if (kind === 'shield') {
      g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(16, 7); g.lineTo(16, 24); g.stroke();
    }
    if (kind === 'air') {
      g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2;
      g.beginPath(); g.arc(16, 16, 7, Math.PI * 1.1, Math.PI * 1.45); g.stroke();
    }
    g.restore();
  }
  hudPath(g, kind);
  g.lineWidth = 1.5;
  g.strokeStyle = fill === 'empty' ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.45)';
  g.stroke();
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}

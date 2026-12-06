// The terrain sampler: for any column (x, z) of a world, its surface height, biome,
// climate, river, 3D-detail strength and sky island, from 2D noise fields. Pure and
// deterministic for (seed, settings); imports nothing that touches the DOM or the World,
// so it runs in a worker and under Node. The column generator and the spawn search use it.
import { Noise } from './noise.js';
import { BIOME, BIOMES, BIOME_KEYS, UNDER } from './biomes.js';
import { WH } from './consts.js';
import { normalizeGen } from './gensettings.js';

const CAP = WH - 16 - 24;   // nothing reported above this
const SOFT = 400;           // heights above this are eased toward CAP
const RIVER_CUT = 46;       // deepest a river valley cuts into the land
const SNOW_MARGIN = 2;      // weather turns to snow this far below the snow line (the ground's 3D detail)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Arithmetic-only curves (no exp/log/tanh, whose last bit differs between engines):
// a smooth max(0, u) that is exact outside +-k, and an easing toward a ceiling.
const smoothPos = (u, k) => (u >= k ? u : u <= -k ? 0 : (u + k) * (u + k) / (4 * k));
const ease = (u) => u / Math.sqrt(1 + u * u);

// Continental curve: continentalness -> height offset from sea level. Offsets below the
// sea are for sea level 192 and scale with the world's sea level.
const CONT = [[-1.6, -76], [-0.6, -64], [-0.42, -42], [-0.3, -18], [-0.21, -3], [-0.15, 2],
  [0.05, 6], [0.35, 16], [0.7, 32], [1.6, 46]];
const COAST = -0.18;  // continentalness where land starts
const LAKE = -0.12;   // water this far inland is a lake, not sea
function contCurve(c) {
  if (c <= CONT[0][0]) return CONT[0][1];
  for (let i = 1; i < CONT.length; i++) {
    const [c1, h1] = CONT[i];
    if (c <= c1) { const [c0, h0] = CONT[i - 1]; return h0 + (h1 - h0) * (c - c0) / (c1 - c0); }
  }
  return CONT[CONT.length - 1][1];
}

// Depth of a warm sea floor (for sea level 192) from its depth before: shallow shelves are
// lifted to 2-6 below the surface, the slope easing from 0.22 back to 1 between depths 20 and
// 50; deeper than that, the floor is 25 above where it was.
const W20 = 2.5 + 0.22 * 18, W50 = W20 + 0.22 * 30 + 0.013 * 900;
function warmDepth(d) {
  if (d <= 20) return 2.5 + 0.22 * (d - 2);
  if (d <= 50) { const u = d - 20; return W20 + 0.22 * u + 0.013 * u * u; }
  return W50 + d - 50;
}

const B = BIOME;
const OCEANS = [B.OCEAN, B.DEEP_OCEAN, B.WARM_REEF, B.FROZEN_OCEAN];
const WATER = new Set([...OCEANS, B.RIVER]);
const WATER_ORDER = [B.OCEAN, B.DEEP_OCEAN, B.WARM_REEF, B.FROZEN_OCEAN, B.RIVER];

// Ideal (temperature, humidity) of the ordinary land biomes, and of the invented ones that
// take over where weirdness is high.
const NORMAL = [
  [B.GLACIER, -0.9, 0.2], [B.TUNDRA, -0.72, -0.4], [B.TAIGA, -0.48, 0.15],
  [B.BIRCH, -0.18, -0.05], [B.REDWOOD_RAINFOREST, -0.25, 0.7], [B.PLAINS, 0.08, -0.25],
  [B.MEADOW, 0.12, 0.1], [B.FOREST, 0.1, 0.42], [B.SWAMP, 0.4, 0.75],
  [B.SHRUBLAND, 0.38, -0.2], [B.SAVANNA, 0.62, -0.32], [B.BADLANDS, 0.55, -0.72],
  [B.DESERT, 0.85, -0.45], [B.SALT_FLATS, 0.8, -0.9], [B.RAINFOREST, 0.82, 0.45],
  // dry temperate ground, so cold and hot biomes never meet
  [B.PLAINS, -0.2, -0.85], [B.SHRUBLAND, 0.22, -0.7],
];
const INVENTED = [
  [B.SKYGLASS_SPIRES, -0.6, 0.0], [B.AMBER_WOODS, -0.05, 0.2], [B.PETRIFIED_FOREST, 0.35, -0.35],
  [B.GLOWCAP_HOLLOW, 0.35, 0.6], [B.ASHLANDS, 0.8, -0.5],
];
// Every land biome's ideal point, for replacing a biome a world does not allow.
const IDEAL = [...NORMAL, ...INVENTED,
  [B.BEACH, 0.25, 0.0], [B.MANGROVE_COAST, 0.75, 0.55], [B.MOUNTAINS, -0.3, 0.0],
  [B.ALPINE_PEAKS, -0.7, 0.1], [B.HIGHLAND_STEPPE, 0.15, -0.45], [B.SKYREACH, 0.0, 0.3]];
const WEIRD = 0.62;  // weirdness above which the invented table is used

// Nearest entry of a table to (t, h). Returns its biome; out.margin gets the gap between the
// nearest and second-nearest distances (0 on a border), used to blend height offsets.
function nearest(table, t, h, out) {
  let b1 = table[0][0], d1 = Infinity, d2 = Infinity;
  for (let i = 0; i < table.length; i++) {
    const e = table[i], dt = t - e[1], dh = h - e[2];
    const d = dt * dt + dh * dh;
    if (d < d1) { d2 = d1; d1 = d; b1 = e[0]; } else if (d < d2) d2 = d;
  }
  out.margin = Math.sqrt(d2) - Math.sqrt(d1);
  return b1;
}

const pack565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);

/** Height of the snow line at a temperature (-1..1): the generator's snow cover and the weather's snow both use it. */
export const snowLine = (sea, temp) => sea + 110 + 80 * temp;

export class Terrain {
  constructor(seed, settings) {
    const s = normalizeGen(settings, BIOME_KEYS);
    this.settings = s;
    this.sea = s.sea;
    this.seed = seed >>> 0;
    const sub = (k) => (Math.imul((this.seed ^ Math.imul(k, 0x632be5ab)) >>> 0, 0x9e3779b1) ^ (k * 0x85ebca6b)) >>> 0;
    this.nCont = new Noise(sub(1)); this.nEro = new Noise(sub(2)); this.nPv = new Noise(sub(3));
    this.nTemp = new Noise(sub(4)); this.nHum = new Noise(sub(5)); this.nWeird = new Noise(sub(6));
    this.nRiver = new Noise(sub(7)); this.nDet = new Noise(sub(8)); this.nIsle = new Noise(sub(9));
    this.nUnder = new Noise(sub(10));
    // Horizontal zoom: frequencies are divided by biomeSize. Terrain shape (continents,
    // mountains, rivers, islands) is never zoomed in past Standard, so small biomes do not
    // make the ground steeper: climate and weirdness use z, terrain uses zt.
    this.z = 1 / s.biomeSize;
    this.zt = 1 / Math.max(1, s.biomeSize);
    // Taller worlds get wider mountains and ridges so their slopes stay walkable.
    this.wide = Math.sqrt(Math.sqrt(Math.max(1, s.heightScale)));
    this.ridgeK = 2.4 / this.wide;
    this.sharp = 0.7 * clamp(s.heightScale - 1, 0, 1);
    this.seaScale = s.sea / 192;
    // Allowed biomes.
    this.allowed = null;
    this.noWater = false; this.noLand = false;
    if (s.biomes) {
      const ids = s.biomes.map((k) => BIOME_KEYS.indexOf(k)).filter((i) => i >= 0);
      this.allowed = new Uint8Array(31);
      for (const i of ids) this.allowed[i] = 1;
      this.allowedWater = WATER_ORDER.filter((b) => this.allowed[b]);
      this.allowedLand = IDEAL.filter((e) => this.allowed[e[0]]);
      this.noWater = this.allowedWater.length === 0;
      this.noLand = this.allowedLand.length === 0;
    }
    this.islands = s.skyIslands && (!this.allowed || this.allowed[B.SKYREACH] === 1);
    this.tmp = { margin: 0 };
    this.cache = new Map();
    this.ux = NaN; this.uz = NaN; this.uh = 0;
  }

  // Temperature and humidity after bias, -1..1.
  climate(x, z) {
    const f = this.z, s = this.settings;
    const t = this.nTemp.fbm2(x * f / 2100 + 31.7, z * f / 2100 - 12.3, 3) * 1.75 + s.tempBias;
    const h = this.nHum.fbm2(x * f / 1800 - 7.1, z * f / 1800 + 44.9, 3) * 1.75 + s.humBias;
    return [clamp(t, -1, 1), clamp(h, -1, 1)];
  }

  sample(x, z) {
    const s = this.settings, sea = this.sea, f = this.zt, fb = this.z;
    const [temp, hum] = this.climate(x, z);
    if (s.flat) return { height: sea, biome: B.PLAINS, temp, hum, river: 0, amp: 0, island: null };
    const hs = s.heightScale;

    // Continentalness (landBias shifts it; a negative bias also breaks land into islands).
    // cLow and eLow are the two lowest octaves: the smooth fields that place mountains
    // and rivers, so those change gently from column to column.
    const cx = x * f / 1900 + 3.3, cz = z * f / 1900 - 8.8, nc = this.nCont;
    const c2 = nc.fbm2(cx, cz, 2);
    let c = (1.5 * c2 + 0.25 * nc.noise2(cx * 4, cz * 4) + 0.125 * nc.noise2(cx * 8, cz * 8)) / 1.875 * 1.9 + 0.08;
    let cLow = c2 * 1.9 + 0.08;
    if (s.landBias) {
      c += s.landBias * 1.4; cLow += s.landBias * 1.4;
      if (s.landBias < 0) c += -s.landBias * 1.4 * nc.fbm2(x * f / 380 - 61.5, z * f / 380 + 17.2, 3);
    }
    const ex = x * f / 1150 - 21.4, ez = z * f / 1150 + 5.6, ne = this.nEro;
    const e2 = ne.fbm2(ex, ez, 2);
    const e = (1.5 * e2 + 0.25 * ne.noise2(ex * 4, ez * 4)) / 1.75 * 1.75;
    const eLow = e2 * 1.75;
    const r = this.nPv.fbm2(x * f / 1300 + 14.1, z * f / 1300 + 70.3, 2);
    const ridge = 1 - Math.min(1, (Math.sqrt(r * r + 0.0016) - 0.04) * this.ridgeK);
    // Taller worlds get sharper ridges (deeper valleys between them), not just higher land.
    const peaks = ridge * ridge * (1 - this.sharp + this.sharp * ridge);
    const det = this.nDet.fbm2(x / 120 + 0.5, z / 120 - 0.5, 3);

    // Height from continuous fields.
    let off = contCurve(c);
    // Mountain mask from the smooth fields. In taller worlds (heightScale > 1) it is read
    // from a wider-spread copy of them, so ranges grow wider as they grow taller.
    let cm = cLow, em = eLow;
    if (this.wide > 1) {
      const w = f / (this.wide * 1900), v = f / (this.wide * 1150);
      cm = nc.fbm2(x * w + 3.3, z * w - 8.8, 2) * 1.9 + 0.08 + s.landBias * 1.4;
      em = ne.fbm2(x * v - 21.4, z * v + 5.6, 2) * 1.75;
    }
    const mask = smooth(-0.15, 0.55, cm) * smooth(0.45, -0.45, em);
    const inland = smooth(COAST - 0.05, COAST + 0.25, c);
    // Land rises with continentalness (less where erosion is high); mountains and hills
    // rise from wherever the smooth fields put them, so a range can meet the sea in cliffs.
    let up = (off > 0 ? off * (1 - 0.4 * smooth(0.2, 0.8, e)) : 0) + mask * (20 + 175 * peaks) + inland * (1 - mask) * 14 * (ridge - 0.45);
    up *= hs;
    if (off < 0) off *= this.seaScale;
    let h = sea + Math.min(off, 0) + up + det * s.roughness * (1.5 + 3.5 * inland + 4 * mask);
    if (h > SOFT) h = SOFT + (CAP - SOFT) * ease((h - SOFT) / (CAP - SOFT));
    const hl = h;  // land height before rivers and biome offsets

    // Rivers: a channel along the zero line of the river noise, narrowing with altitude.
    let river = 0;
    if (!this.noWater && !this.noLand && hl > sea) {
      // How fully a river carves here, from low-frequency fields only (no rivers in
      // mountains or on high plateaus). The cut is at most RIVER_CUT deep and the valley
      // widens with its depth, so its sides and its upper end stay walkable.
      const fade = (1 - smooth(0.2, 0.8, mask)) * (1 - smooth(sea + 30, sea + 85, sea + Math.max(0, off) * hs));
      if (fade > 0) {
        const a = Math.abs(this.nRiver.fbm2(x * f / 850 - 3.9, z * f / 850 + 9.4, 2));
        const rw = 0.03 * (1 - 0.6 * smooth(sea + 5, sea + 60, hl));
        const floor = sea - 3 + 4 * smooth(0, rw, a);
        const diff = Math.max(0, h - floor);
        const cut = Math.max(0, diff - smoothPos(diff - RIVER_CUT, 4)) * fade;
        const vw = 0.015 + 0.006 * cut;
        if (a < rw + vw) {
          h -= cut * (1 - smooth(rw, rw + vw, a));
          river = clamp(1 - a / rw, 0, 1) * fade * (1 - smooth(sea + 75, sea + 90, hl));
        }
      }
    }

    // Biome.
    const water = this.noLand || (!this.noWater && hl < sea);
    let biome, margin = 0, nearWeird = 0;
    if (water) {
      const depth = (sea - h) / this.seaScale;
      if (!this.noLand && c > LAKE) {
        // Well inland, below the sea: an enclosed lake, not an ocean. River-like (sand, clay floor).
        biome = B.RIVER;
      } else {
        // Warm seas are shallow, so coral can be seen from above: most of the reef floor lies
        // 2-8 below the surface. The depth is remapped by a curve whose slope rises from 0.22
        // to 1 (so floors never get steeper than they were), and blended in by temperature.
        let d = depth;
        const w = smooth(0.4, 0.5, temp);
        if (w > 0) {
          d += (warmDepth(depth) - depth) * w;
          h = sea - d * this.seaScale;
        }
        biome = d > 34 ? B.DEEP_OCEAN : temp < -0.5 ? B.FROZEN_OCEAN : temp > 0.42 && d <= 14 ? B.WARM_REEF : B.OCEAN;
      }
    } else if (river > 0.5 && h < sea) biome = B.RIVER;
    else if (h > sea + 150) biome = B.ALPINE_PEAKS;
    else if (h > sea + 85) biome = B.MOUNTAINS;
    else if (h > sea + 45 && e < -0.15 && peaks < 0.3 && hum < 0.35 && temp > -0.45) biome = B.HIGHLAND_STEPPE;
    else if (hl < sea + 3.5 && c < COAST + 0.1 && river < 0.2) {
      biome = temp > 0.33 && hum > 0.05 ? B.MANGROVE_COAST : B.BEACH;
    } else {
      const weird = this.nWeird.fbm2(x * fb / 950 + 88.1, z * fb / 950 - 41.7, 2) * 1.75;
      nearWeird = smooth(WEIRD - 0.1, WEIRD, weird);
      biome = nearest(weird > WEIRD ? INVENTED : NORMAL, temp, hum, this.tmp);
      margin = this.tmp.margin;
    }

    // Per-biome height character, blended by a weight that falls to 0 at the biome's border,
    // near the weirdness switch, on low coast (where Beach begins) and toward river channels.
    if (margin > 0 && (biome === B.SWAMP || biome === B.SALT_FLATS || biome === B.BADLANDS)) {
      const w = smooth(0, 0.25, margin) * (1 - smooth(sea + 8, sea + 40, hl)) * (1 - nearWeird) *
        smooth(sea + 3.5, sea + 9, hl) * (1 - smooth(0, 0.2, river));
      if (w > 0) {
        if (biome === B.BADLANDS) {
          const q = h / 7, fl = Math.floor(q);
          h += ((fl + smooth(0.25, 0.75, q - fl)) * 7 - h) * w;
        } else {
          // Flatten downward only, so a channel or hollow is never filled in.
          const target = sea + 1 + det * (biome === B.SWAMP ? 1.5 : 0.4);
          if (h > target) h += (target - h) * w;
        }
      }
    }

    // Worlds without water or without land.
    if (this.noWater) h = sea + 4 + smoothPos(h - sea - 4, 4) + det;
    else if (this.noLand) { const t = sea - 8 * this.seaScale; h = t - smoothPos(t - h, 4) + det; }
    h = clamp(h, 2, CAP);

    // Sky island over land.
    let island = null;
    if (this.islands && !water && biome !== B.RIVER) {
      const v = this.nIsle.fbm2(x * f / 260 + 5.5, z * f / 260 - 9.1, 2) * 1.2 + this.nIsle.fbm2(x * f / 1500 - 77.7, z * f / 1500 + 33.3, 2) * 2.6;
      const T = 1.8;
      if (v > T) {
        const k = Math.min(1, (v - T) / 0.35);
        const center = Math.min(sea + 150 + 16 * this.nIsle.noise2(x / 600 + 1.1, z / 600 + 2.2), WH - 17 - 10);
        const base = Math.round(center - 1 - 30 * k), top = Math.round(center + 1 + 7 * Math.sqrt(k));
        if (base >= h + 40) { island = { base, top }; biome = B.SKYREACH; }
      }
    }

    if (this.allowed && !this.allowed[biome]) biome = this.replace(biome, temp, hum);
    const amp = 2 + 12 * mask * (0.4 + peaks) + 3 * inland * (1 - smooth(0, 0.8, e)) - 1.5 * river;
    return { height: h, biome, temp, hum, river, amp: Math.max(0.5, amp), island };
  }

  // A biome the world does not allow: water stays water while any water biome is allowed
  // (first of WATER_ORDER); land becomes the nearest allowed land biome in (temp, hum).
  replace(b, temp, hum) {
    if ((WATER.has(b) || this.noLand) && this.allowedWater.length) return this.allowedWater[0];
    return nearest(this.allowedLand, temp, hum, this.tmp);
  }

  // Biome of a column, cached (the tint stencils of neighbouring columns overlap).

  biomeAt(x, z) {
    const ok = Number.isInteger(x) && Number.isInteger(z) && Math.abs(x) < 33554432 && Math.abs(z) < 33554432;
    const key = x * 67108864 + z;
    if (ok) { const v = this.cache.get(key); if (v !== undefined) return v; }
    const b = this.sample(x, z).biome;
    if (ok) { if (this.cache.size > 16384) this.cache.clear(); this.cache.set(key, b); }
    return b;
  }

  /** Grass and leaf tints (RGB565), averaged over a 9-point stencil at +-4 blocks. */
  tint(x, z) {
    let gr = 0, gg = 0, gb = 0, lr = 0, lg = 0, lb = 0;
    for (let dz = -4; dz <= 4; dz += 4) for (let dx = -4; dx <= 4; dx += 4) {
      const d = BIOMES[this.biomeAt(x + dx, z + dz)];
      gr += d.grass[0]; gg += d.grass[1]; gb += d.grass[2];
      lr += d.leaf[0]; lg += d.leaf[1]; lb += d.leaf[2];
    }
    return { grass: pack565(Math.round(gr / 9), Math.round(gg / 9), Math.round(gb / 9)),
      leaf: pack565(Math.round(lr / 9), Math.round(lg / 9), Math.round(lb / 9)) };
  }

  /**
   * The weather a column gets when it rains: 'snow', 'rain' or null (dry). Snow wherever the
   * generator puts snow on the ground (above the snow line), else the biome's own weather.
   */
  precipitation(x, z) {
    const s = this.sample(x, z);
    if (!s.island && s.height > snowLine(this.sea, s.temp) - SNOW_MARGIN) return 'snow';
    const p = BIOMES[s.biome].precip;
    return p === 'none' ? null : p;
  }

  /** Underground biome at a cell: by depth (for sea 192, scaled) and the column's humidity. */
  under(x, y, z) {
    const ys = y / this.seaScale;
    if (ys >= 150) return UNDER.NONE;
    if (x !== this.ux || z !== this.uz) { this.ux = x; this.uz = z; this.uh = this.climate(x, z)[1]; }
    const n = this.nUnder.noise3(x / 80, y / 40, z / 80) + 0.4 * this.nUnder.noise3(x / 30 + 9.5, y / 18, z / 30 - 3.5);
    if (ys < 30) return n > 0.05 - 0.3 * (1 - ys / 30) ? UNDER.EMBER_DEPTHS : UNDER.NONE;
    const hum = this.uh;
    if (ys >= 45 && ys < 140 && hum > 0.15 && n > 0.25) return UNDER.MOSSY_HOLLOWS;
    if (ys >= 30 && ys < 125 && hum < -0.1 && n > 0.25) return UNDER.CRYSTAL_CAVERNS;
    return UNDER.NONE;
  }

  /** A spawn column: spiral out from the origin in steps of 8. */
  findSpawn() {
    const sea = this.sea;
    let x = 0, z = 0, dx = 1, dz = 0, run = 1, left = 1, turns = 0;
    let best = [0, 0], bestH = -Infinity, land = null;
    for (let i = 0; i < 8000; i++) {
      const s = this.sample(x * 8, z * 8);
      if (BIOMES[s.biome].spawnable && s.river === 0 && s.height >= sea + 2 && s.height <= sea + 40) return [x * 8, z * 8];
      // Failing a spawnable biome (a desert world), the first dry, low-lying column will do.
      if (!land && s.river === 0 && !s.island && s.height >= sea + 2 && s.height <= sea + 40 && !WATER.has(s.biome)) land = [x * 8, z * 8];
      if (s.height > bestH) { bestH = s.height; best = [x * 8, z * 8]; }
      x += dx; z += dz;
      if (--left === 0) {
        [dx, dz] = [-dz, dx];
        if (++turns % 2 === 0) run++;
        left = run;
      }
    }
    return land || best;
  }
}

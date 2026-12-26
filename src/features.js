// Decoration features placed on generated columns: eight tree species, giant glowcaps,
// petrified trunks, plants, wild crops, coral and four small structures. Pure: a feature gets a
// `place` callback and a hash, and never reads the world, so what it writes depends only
// on its anchor. Imports only data modules, so it runs under Node and in a worker.
// Arithmetic only (round shapes come from squared distances): no trig, exp, log or pow.
import { B, BLOCKS, isWater, waterLevel } from './blocks.js';
import { BIOME } from './biomes.js';

const { floor, abs } = Math;

// ---------- ground tests ----------
const of = (...ids) => { const s = new Set(ids); return (g) => s.has(g); };
const SOIL = of(B.GRASS, B.SNOW, B.DIRT, B.COARSE_DIRT, B.MOSS, B.MUD);
const GRASSY = of(B.GRASS);
const SANDY = of(B.SAND, B.RED_SAND);
const SOLID_GROUND = (g) => BLOCKS[g].solid && !BLOCKS[g].cutout;

// A per-cell hash key for feature-local randomness, from a cell's offset.
const cell = (dx, dy, dz) => 4096 + ((dy + 64) * 64 + dx + 32) * 64 + dz + 32;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Hanging Vines under the leaves of trees in these biomes (a vine hangs from the leaf above it).
const VINE_BIOMES = new Set([BIOME.RAINFOREST, BIOME.MANGROVE_COAST]);
// Vines under leaf cells (dx, dz) of the layer at dy: one or two blocks long, by hash.
function vines(place, h, dy, cells) {
  for (const [dx, dz] of cells) {
    if (h(cell(dx, dy - 1, dz) + 11) >= 0.3) continue;
    const n = h(cell(dx, dy - 2, dz) + 13) < 0.4 ? 2 : 1;
    for (let k = 1; k <= n && dy - k >= 0; k++) place(dx, dy - k, dz, B.VINE_TUFT, false);
  }
}
const OAK_RING = [];
for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if ((abs(dx) === 2) !== (abs(dz) === 2)) OAK_RING.push([dx, dz]);
const MANGROVE_RING = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// ---------- trees ----------
// Shapes of the 2.4 oak, birch and pine (unchanged; dy 0 is the block above the ground).
function oak(place, h, ctx) {
  const th = 4 + floor(h(2) * 3);
  if (ctx && VINE_BIOMES.has(ctx.biome)) vines(place, h, th - 3, OAK_RING);
  for (let y = 0; y < th; y++) place(0, y, 0, B.LOG, true);
  for (let dy = th - 3; dy <= th; dy++) {
    const rad = dy >= th - 1 ? 1 : 2;
    for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
      if (dx === 0 && dz === 0 && dy < th) continue;
      if (rad === 2 && abs(dx) === 2 && abs(dz) === 2 && h(cell(dx, dy, dz)) < 0.6) continue;
      if (dy === th && abs(dx) + abs(dz) === 2) continue;
      place(dx, dy, dz, B.LEAVES, false);
    }
  }
}

function birch(place, h) {
  const th = 5 + floor(h(2) * 3);
  for (let y = 0; y < th; y++) place(0, y, 0, B.BIRCH_LOG, true);
  for (let dy = th - 4; dy <= th; dy++) {
    const rad = dy >= th - 1 ? 1 : 2;
    for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
      if (dx === 0 && dz === 0 && dy < th) continue;
      if (abs(dx) === rad && abs(dz) === rad && (rad === 1 || h(cell(dx, dy, dz)) < 0.7)) continue;
      place(dx, dy, dz, B.BIRCH_LEAVES, false);
    }
  }
}

function pine(place, h) {
  const th = 6 + floor(h(2) * 5);
  for (let y = 0; y < th; y++) place(0, y, 0, B.PINE_LOG, true);
  for (let dy = 2; dy <= th; dy++) {
    const k = th - dy;
    const rad = k === 0 ? 0 : k <= 2 ? 1 : k % 2 === 0 ? 2 : 1;
    for (let dx = -rad; dx <= rad; dx++) for (let dz = -rad; dz <= rad; dz++) {
      if (abs(dx) + abs(dz) > rad + (rad === 2 ? 1 : 0)) continue;
      if (dx === 0 && dz === 0 && dy < th) continue;
      place(dx, dy, dz, B.PINE_LEAVES, false);
    }
  }
}

// A round layer of leaves of radius r around (cx, dy, cz); edge cells drop out by hash.
function disc(place, h, cx, dy, cz, r, id, ragged = 0.35, hole = null) {
  const R = floor(r), r2 = r * r, inner = (r - 0.8) * (r - 0.8);
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
    const d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    if (hole && hole(cx + dx, cz + dz)) continue;
    if (d2 > inner && h(cell(cx + dx, dy, cz + dz)) < ragged) continue;
    place(cx + dx, dy, cz + dz, id, false);
  }
}

// Amber maple: an oak with a wider, rounder crown.
function maple(place, h) {
  const th = 5 + floor(h(2) * 3);
  for (let y = 0; y < th; y++) place(0, y, 0, B.MAPLE_LOG, true);
  const radii = [2.3, 3.2, 3.2, 2.5, 1.5]; // from th - 4 up to th
  const trunk = (x, z) => x === 0 && z === 0;
  for (let i = 0; i < radii.length; i++) {
    const dy = th - 4 + i;
    disc(place, h, 0, dy, 0, radii[i], B.MAPLE_LEAVES, 0.4, dy < th ? trunk : null);
  }
}

// Redwood: a 2 x 2 trunk (this column and +x, +z) 18-30 tall; a dense tiered crown over the
// top two fifths, widening downwards, so a stand of redwoods reads as one canopy from above.
function redwood(place, h) {
  const H = 18 + floor(h(2) * 13);
  for (let y = 0; y < H; y++) for (let k = 0; k < 4; k++) place(k & 1, y, k >> 1, B.REDWOOD_LOG, true);
  const start = H - floor(H * 2 / 5), span = H + 1 - start;
  for (let dy = start; dy <= H + 1; dy++) {
    const t = H + 1 - dy;                 // 0 at the very top
    const rmax = 1.7 + 1.3 * t / span;    // the crown widens downwards
    const r = t <= 1 ? 1.2 : t % 3 === 2 ? rmax * 0.78 : rmax;
    const lim = 4 * r * r;
    for (let dx = -2; dx <= 3; dx++) for (let dz = -2; dz <= 3; dz++) {
      const ex = 2 * dx - 1, ez = 2 * dz - 1; // doubled offsets from the trunk's centre
      const d2 = ex * ex + ez * ez;
      if (d2 > lim) continue;
      if (dy < H && (dx === 0 || dx === 1) && (dz === 0 || dz === 1)) continue;
      if (d2 > lim - 8 && h(cell(dx, dy, dz)) < 0.15) continue;
      place(dx, dy, dz, B.REDWOOD_LEAVES, false);
    }
  }
}

// Redwood grown from one sapling: a single trunk 12-20 tall under the same tiered crown, centred on it.
function redwoodSingle(place, h) {
  const H = 12 + floor(h(2) * 9);
  for (let y = 0; y < H; y++) place(0, y, 0, B.REDWOOD_LOG, true);
  const start = H - floor(H * 2 / 5), span = H + 1 - start;
  for (let dy = start; dy <= H + 1; dy++) {
    const t = H + 1 - dy;
    const rmax = 1.4 + 1.2 * t / span;
    const r = t <= 1 ? 1 : t % 3 === 2 ? rmax * 0.78 : rmax;
    const lim = r * r;
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > lim) continue;
      if (dy < H && dx === 0 && dz === 0) continue;
      if (d2 > lim - 2 && h(cell(dx, dy, dz)) < 0.15) continue;
      place(dx, dy, dz, B.REDWOOD_LEAVES, false);
    }
  }
}

// Acacia: a trunk that bends out by two, a flat wide crown, and a side branch with a small one.
function acacia(place, h) {
  const th = 5 + floor(h(2) * 3);
  const [ax, az] = DIRS[floor(h(3) * 4)];
  const bend = 2 + floor(h(4) * 2);
  let x = 0, z = 0;
  for (let y = 0; y < th; y++) {
    if (y >= bend && y < bend + 2) { x += ax; z += az; }
    place(x, y, z, B.ACACIA_LOG, true);
  }
  disc(place, h, x, th, z, 3.2, B.ACACIA_LEAVES, 0.3);
  disc(place, h, x, th + 1, z, 1.5, B.ACACIA_LEAVES, 0);
  if (h(5) < 0.6) {
    place(-ax, bend, -az, B.ACACIA_LOG, true);
    place(-2 * ax, bend + 1, -2 * az, B.ACACIA_LOG, true);
    disc(place, h, -2 * ax, bend + 2, -2 * az, 2.2, B.ACACIA_LEAVES, 0.3);
  }
}

// Palm: a leaning trunk 6-9 tall and a star of drooping fronds.
function palm(place, h) {
  const th = 6 + floor(h(2) * 4);
  const [ax, az] = DIRS[floor(h(3) * 4)];
  const lean = 1 + floor(h(4) * 2), n2 = (th - 1) * (th - 1);
  let x = 0, z = 0;
  for (let i = 0; i < th; i++) {
    const o = floor(i * i * lean / n2 + 0.5);
    x = ax * o; z = az * o;
    place(x, i, z, B.PALM_LOG, true);
  }
  place(x, th, z, B.PALM_LEAVES, false);
  for (let ux = -1; ux <= 1; ux++) for (let uz = -1; uz <= 1; uz++) {
    if (!ux && !uz) continue;
    const len = ux && uz ? 2 : 3;
    for (let s = 1; s <= len; s++) place(x + ux * s, s < len ? th : th - 1, z + uz * s, B.PALM_LEAVES, false);
  }
}

// Mangrove: a trunk on 3-4 stilt roots that arch out and reach 4 blocks down into water or mud.
function mangrove(place, h, ctx) {
  const th = 5 + floor(h(2) * 3);
  if (ctx && VINE_BIOMES.has(ctx.biome)) vines(place, h, th - 1, MANGROVE_RING);
  for (let y = 0; y < th; y++) place(0, y, 0, B.MANGROVE_LOG, true);
  const skip = h(3) < 0.5 ? floor(h(4) * 4) : -1;
  for (let d = 0; d < 4; d++) {
    if (d === skip) continue;
    const [ux, uz] = DIRS[d];
    place(ux, 2, uz, B.MANGROVE_LOG, true);
    for (let y = 1; y >= -4; y--) place(2 * ux, y, 2 * uz, B.MANGROVE_LOG, true);
  }
  const trunk = (x, z) => x === 0 && z === 0;
  const radii = [2.5, 3.1, 2.6, 1.5]; // th - 1 .. th + 2
  for (let i = 0; i < radii.length; i++) {
    const dy = th - 1 + i;
    disc(place, h, 0, dy, 0, radii[i], B.MANGROVE_LEAVES, 0.35, dy < th ? trunk : null);
  }
}

// Glowcap: a pale stem 5-9 tall under a glowing domed cap of radius 3-4 with a drooping rim.
function glowcap(place, h) {
  const S = 5 + floor(h(2) * 5), R = 3 + floor(h(3) * 2), Hc = R - 1;
  for (let y = 0; y < S; y++) place(0, y, 0, B.GLOWCAP_STEM, true);
  const R2 = R * R, Hc2 = Hc * Hc;
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
    const d2 = dx * dx + dz * dz;
    if (d2 > R2 + 0.5) continue;
    if (d2 > (R - 0.6) * (R - 0.6)) place(dx, S - 1, dz, B.GLOWCAP_CAP, false); // rim
    for (let j = 0; j <= Hc; j++) {
      if (d2 * Hc2 + j * j * R2 > (R2 + 0.5) * Hc2) break;
      place(dx, S + j, dz, B.GLOWCAP_CAP, false);
    }
  }
}

// Petrified trunk: a broken stone trunk 2-6 tall, sometimes a stub and a fossil at its foot.
function petrified(place, h) {
  const th = 2 + floor(h(2) * 5);
  for (let y = 0; y < th; y++) place(0, y, 0, B.PETRIFIED_LOG, true);
  const [ux, uz] = DIRS[floor(h(3) * 4)];
  if (h(4) < 0.4) place(ux, 0, uz, B.FOSSIL_STONE, true);
  if (th >= 4 && h(5) < 0.5) place(-ux, th - 2, -uz, B.PETRIFIED_LOG, true);
}

// ---------- plants and coral ----------
const plant = (id) => (place) => place(0, 0, 0, id, false);

// Cactus: 1-3 tall, sometimes a Cactus Bloom on top.
function cactus(place, h) {
  const n = 1 + floor(h(2) * 3);
  for (let y = 0; y < n; y++) place(0, y, 0, B.CACTUS, true);
  if (h(3) < 0.3) place(0, n, 0, B.CACTUS_FLOWER, false);
}

const CORALS = [B.CORAL_ROSE, B.CORAL_AZURE, B.CORAL_GOLD, B.CORAL_VIOLET];
// Coral: a mound of radius 1-2 on the sea floor, mixed colours, sometimes with a stem of
// 1-3 on top; always leaves water above.
function coral(place, h, ctx) {
  const roof = ctx.sea - ctx.top - 2; // highest dy that still has water above it
  const R = 1 + floor(h(2) * 2), lim = R * R + 0.6, base = floor(h(3) * 4);
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) for (let dy = 0; dy <= R && dy <= roof; dy++) {
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > lim || (d2 > R * R - 1 && h(cell(dx, dy, dz)) < 0.35)) continue;
    place(dx, dy, dz, CORALS[(base + floor(h(cell(dx, dy, dz) + 7) * 1.6)) % 4], true);
  }
  place(0, 0, 0, CORALS[base], true);
  const stem = h(4) < 0.5 ? 1 + floor(h(5) * 3) : 0;
  for (let y = R + 1; y <= R + stem && y <= roof; y++) place(0, y, 0, CORALS[(base + 2) % 4], true);
}

// ---------- structures ----------
// Boulder: a rough blob of radius 1-2 of stone or granite, half sunk into the ground.
function boulder(place, h, ctx) {
  const R = 1 + floor(h(2) * 2);
  const id = ctx.biome === BIOME.SAVANNA || ctx.biome === BIOME.HIGHLAND_STEPPE || h(3) < 0.5 ? B.GRANITE : B.STONE;
  const lim = R * R + 0.6;
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) {
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > lim) continue;
    if (d2 > R * R - 1 && dy > 0 && h(cell(dx, dy, dz)) < 0.4) continue;
    place(dx, dy, dz, id, true);
  }
}
const boulderFoot = (h) => {
  const R = 1 + floor(h(2) * 2), o = [];
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) if (dx * dx + dz * dz <= R * R) o.push([dx, dz]);
  return o;
};

// The main tree of a biome, for fallen logs.
const MAIN_LOG = {
  [BIOME.BIRCH]: B.BIRCH_LOG, [BIOME.TAIGA]: B.PINE_LOG, [BIOME.REDWOOD_RAINFOREST]: B.REDWOOD_LOG,
  [BIOME.AMBER_WOODS]: B.MAPLE_LOG, [BIOME.PETRIFIED_FOREST]: B.PETRIFIED_LOG, [BIOME.SAVANNA]: B.ACACIA_LOG,
};
// Fallen log: 3-6 logs lying along x or z, sometimes with a mushroom on top.
const logLine = (h) => { const [ux, uz] = DIRS[floor(h(2) * 4)]; return [ux, uz, 3 + floor(h(3) * 4)]; };
function fallenLog(place, h, ctx) {
  const id = MAIN_LOG[ctx.biome] ?? B.LOG;
  const [ux, uz, n] = logLine(h);
  for (let i = 0; i < n; i++) place(ux * i, 0, uz * i, id, true);
  if (h(4) < 0.5 && id !== B.PETRIFIED_LOG) { const i = floor(h(5) * n); place(ux * i, 1, uz * i, B.MUSHROOM_TAN, false); }
}
const logFoot = (h) => { const [ux, uz, n] = logLine(h); return Array.from({ length: n }, (_, i) => [ux * i, uz * i]); };

// Desert well: a 3 x 3 sandstone ring lining a shaft of water 3 deep, four posts and a roof.
function well(place) {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    if (dx || dz) {
      for (let dy = -3; dy <= 0; dy++) place(dx, dy, dz, B.SANDSTONE, true);
      if (dx && dz) { place(dx, 1, dz, B.SANDSTONE, true); place(dx, 2, dz, B.SANDSTONE, true); }
    } else {
      place(0, -3, 0, B.SANDSTONE, true);
      for (let dy = -2; dy <= 0; dy++) place(0, dy, 0, B.WATER, true);
    }
    place(dx, 3, dz, B.SANDSTONE, true);
  }
}

// Ruined tower: a 7 x 7 ring of cobble and stone, 5-11 tall, with a doorway, windows,
// broken tops and rubble inside.
function tower(place, h) {
  const ht = 5 + floor(h(2) * 7);
  const door = floor(h(3) * 4);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    const edge = abs(dx) === 3 || abs(dz) === 3;
    if (!edge) {
      if (h(cell(dx, 0, dz)) < 0.1) place(dx, 0, dz, B.COBBLE, true);
      continue;
    }
    const q = h(cell(dx, 99, dz));
    const top = ht - floor(q * q * q * ht);   // most of the wall stands, some has fallen
    const mid = (dx === 0 || dz === 0) && (abs(dx) === 3) !== (abs(dz) === 3);
    const [ux, uz] = DIRS[door];
    const isDoor = mid && dx === 3 * ux && dz === 3 * uz;
    for (let dy = -2; dy < top; dy++) {
      if (isDoor && dy >= 0 && dy <= 1) continue;
      if (mid && !isDoor && (dy === 3 || dy === 7)) continue;
      place(dx, dy, dz, h(cell(dx, dy, dz)) < 0.3 ? B.STONE : B.COBBLE, true);
    }
  }
}
const square = (r) => { const o = []; for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) o.push([dx, dz]); return o; };
const WELL_FOOT = square(1), TOWER_FOOT = square(3), REDWOOD_FOOT = [[0, 0], [1, 0], [0, 1], [1, 1]];

// ---------- the table ----------
// reach: largest |dx| or |dz| written. on(ground): may it stand on this block.
// water: where it may be anchored relative to the sea ('reef': floor at least 2 deep;
// 'shallow': land or up to 2 deep; 'shore': top at sea level beside water; default: land).
// foot(h): columns (in the anchor's chunk) whose top must lie within tol = [below, above]
// of the anchor's top and above the sea (and, with footGround, satisfy on()).
const F = (reach, on, build, extra = {}) => Object.freeze({ reach, on, build, ...extra });
export const FEATURES = Object.freeze({
  oak: F(2, SOIL, oak),
  birch: F(2, SOIL, birch),
  pine: F(2, SOIL, pine),
  redwood: F(3, SOIL, redwood, { foot: () => REDWOOD_FOOT, tol: [0, 2], footGround: true }),
  redwood_single: F(2, SOIL, redwoodSingle),
  acacia: F(5, of(B.GRASS, B.DIRT, B.COARSE_DIRT), acacia),
  palm: F(5, of(B.SAND, B.GRASS, B.DIRT, B.MUD), palm),
  mangrove: F(3, of(B.MUD, B.GRASS, B.DIRT, B.SAND, B.CLAY), mangrove, { water: 'shallow' }),
  maple: F(3, SOIL, maple),
  glowcap: F(4, of(B.MOSS, B.GRASS, B.DIRT, B.MUD), glowcap),
  petrified: F(1, of(B.COARSE_DIRT, B.DIRT, B.GRASS, B.SAND, B.RED_SAND, B.GRAVEL), petrified),
  grass: F(0, GRASSY, plant(B.TALL_GRASS)),
  fern: F(0, of(B.GRASS, B.MOSS, B.DIRT, B.MUD, B.COARSE_DIRT), plant(B.FERN)),
  shrub: F(0, of(B.GRASS, B.COARSE_DIRT, B.DIRT, B.SAND), plant(B.SHRUB)),
  dry_grass: F(0, of(B.GRASS, B.COARSE_DIRT, B.DIRT, B.SAND, B.RED_SAND, B.SNOW), plant(B.DRY_GRASS)),
  reeds: F(0, of(B.SAND, B.MUD, B.GRASS, B.DIRT, B.CLAY, B.GRAVEL), plant(B.REEDS), { water: 'shore' }),
  cactus: F(0, SANDY, cactus),
  deadbush: F(0, of(B.SAND, B.RED_SAND, B.COARSE_DIRT, B.SALT_BLOCK, B.ASH, B.BLACK_SAND), plant(B.DEAD_BUSH)),
  flower_r: F(0, GRASSY, plant(B.FLOWER_RED)),
  flower_y: F(0, GRASSY, plant(B.FLOWER_YELLOW)),
  flower_b: F(0, GRASSY, plant(B.FLOWER_BLUE)),
  flower_w: F(0, GRASSY, plant(B.FLOWER_WHITE)),
  flower_v: F(0, GRASSY, plant(B.FLOWER_VIOLET)),
  flower_o: F(0, GRASSY, plant(B.FLOWER_ORANGE)),
  mushroom_t: F(0, of(B.GRASS, B.MOSS, B.DIRT, B.MUD, B.COARSE_DIRT), plant(B.MUSHROOM_TAN)),
  mushroom_s: F(0, of(B.GRASS, B.MOSS, B.DIRT, B.MUD, B.COARSE_DIRT), plant(B.MUSHROOM_SPOTTED)),
  flower_p: F(0, GRASSY, plant(B.FLOWER_PINK)),
  tidebloom: F(0, of(B.SAND, B.GRASS, B.MUD), plant(B.FLOWER_CYAN)),
  tall_fern: F(0, of(B.GRASS, B.MOSS, B.DIRT, B.MUD, B.COARSE_DIRT), plant(B.TALL_FERN)),
  cattail: F(0, of(B.MUD, B.GRASS, B.DIRT, B.CLAY, B.SAND), plant(B.CATTAIL)),
  cactus_bloom: F(0, of(B.SAND, B.RED_SAND, B.COARSE_DIRT, B.GRASS), plant(B.CACTUS_FLOWER)),
  barrel_cactus: F(0, of(B.SAND, B.RED_SAND, B.COARSE_DIRT, B.GRASS), (place) => place(0, 0, 0, B.BARREL_CACTUS, true)),
  mushroom_r: F(0, of(B.GRASS, B.MOSS, B.DIRT, B.MUD, B.COARSE_DIRT), plant(B.MUSHROOM_RED)),
  // Wild crops (section 5).
  wild_wheat: F(0, GRASSY, plant(B.WILD_WHEAT)),
  wild_carrot: F(0, GRASSY, plant(B.WILD_CARROT)),
  wild_potato: F(0, of(B.GRASS, B.SNOW), plant(B.WILD_POTATO)),
  wild_tomato: F(0, GRASSY, plant(B.WILD_TOMATO)),
  wild_flax: F(0, GRASSY, plant(B.WILD_FLAX)),
  wild_pumpkin: F(0, GRASSY, (place) => place(0, 0, 0, B.PUMPKIN, true)),
  coral: F(2, of(B.SAND), coral, { water: 'reef' }),
  boulder: F(2, SOLID_GROUND, boulder, { foot: boulderFoot, tol: [2, 2] }),
  fallen_log: F(5, SOIL, fallenLog, { foot: logFoot, tol: [0, 0], footGround: true }),
  well: F(1, of(B.SAND, B.SANDSTONE, B.SALT_BLOCK, B.CLAY, B.RED_SAND), well, { foot: () => WELL_FOOT, tol: [2, 2] }),
  tower: F(3, SOLID_GROUND, tower, { foot: () => TOWER_FOOT, tol: [2, 2] }),
});

/** The tree a sapling grows into, by WOODS key (one redwood sapling grows the single-trunk variant). */
export const SAPLING_TREES = Object.freeze({
  OAK: 'oak', BIRCH: 'birch', PINE: 'pine', REDWOOD: 'redwood_single', ACACIA: 'acacia', PALM: 'palm', MANGROVE: 'mangrove', MAPLE: 'maple',
});

/** Features whose chance is multiplied by the world's treeDensity. */
export const TREES = new Set(['oak', 'birch', 'pine', 'redwood', 'redwood_single', 'acacia', 'palm', 'mangrove', 'maple', 'glowcap', 'petrified']);
export const STRUCTURES = new Set(['boulder', 'fallen_log', 'well', 'tower']);

// ---------- structure anchors ----------
const OCEANS = new Set([BIOME.OCEAN, BIOME.DEEP_OCEAN, BIOME.WARM_REEF, BIOME.FROZEN_OCEAN, BIOME.RIVER, BIOME.GLACIER]);
const ROCKY_GRASSY = new Set([BIOME.PLAINS, BIOME.MEADOW, BIOME.SHRUBLAND, BIOME.HIGHLAND_STEPPE, BIOME.MOUNTAINS,
  BIOME.ALPINE_PEAKS, BIOME.TUNDRA, BIOME.SAVANNA, BIOME.SKYGLASS_SPIRES, BIOME.SKYREACH, BIOME.BADLANDS]);
const FORESTS = new Set([BIOME.FOREST, BIOME.BIRCH, BIOME.TAIGA, BIOME.REDWOOD_RAINFOREST, BIOME.RAINFOREST,
  BIOME.SWAMP, BIOME.AMBER_WOODS, BIOME.PETRIFIED_FOREST, BIOME.GLOWCAP_HOLLOW]);
const DRY = new Set([BIOME.DESERT, BIOME.SALT_FLATS]);

// A structure's footprint must lie inside its anchor's chunk, so only columns at least
// `margin` from the chunk edge can be anchors; their chance is raised to make up for it,
// keeping the rate per column of the world at 1 in N.
const inner = (margin) => 256 / ((16 - 2 * margin) * (16 - 2 * margin));
const P_TOWER = inner(3) / 60000, P_WELL = inner(1) / 40000, P_LOG = 1 / 700, P_BOULDER = inner(2) / 900;
const MARGIN = { tower: 3, well: 1, boulder: 2, fallen_log: 0 };

/**
 * The structure anchored at a column, if any (before its footprint is checked).
 * r: the column's structure hash in 0..1; lx, lz: the column in its chunk. old: a world from before
 * 2.7, which keeps its small towers and wells (since 2.7 those are ruins: see ruins/surface.js).
 */
export function structureAt(r, biome, lx, lz, treeDensity, old = true) {
  let name = null;
  if (r < P_TOWER) { if (old && !OCEANS.has(biome)) name = 'tower'; } else {
    r -= P_TOWER;
    if (r < P_WELL) { if (old && DRY.has(biome)) name = 'well'; } else {
      r -= P_WELL;
      if (r < P_LOG * treeDensity) { if (FORESTS.has(biome)) name = 'fallen_log'; } else {
        r -= P_LOG * treeDensity;
        if (r < P_BOULDER && ROCKY_GRASSY.has(biome)) name = 'boulder';
      }
    }
  }
  if (!name) return null;
  const m = MARGIN[name];
  return lx >= m && lx <= 15 - m && lz >= m && lz <= 15 - m ? name : null;
}

/** The feature a biome table picks for a column hash r in 0..1 (tree chances times treeDensity). */
export function pickFeature(table, r, treeDensity) {
  for (const [f, ch] of table) {
    const p = TREES.has(f) ? ch * treeDensity : ch;
    if (r < p) return f;
    r -= p;
  }
  return null;
}

// ---------- which write wins ----------
// Decoration resolves overlaps by a fixed order of block ids, so a cell ends up the same
// whichever feature (or chunk) writes first: a write lands only if its block ranks above
// the cell's. Air < plants < leaves and caps < logs, stems and other tree parts < water <
// mangrove wood and coral < everything else (terrain), the last ordered by id. So trees
// never replace terrain or water, and mangrove trunks, roots and coral replace only water,
// air, plants, leaves and logs. Structures are not ranked: they own the cells they claim
// (see World.structuresOf) and replace whatever was generated there.
const LEAF_IDS = new Set([B.LEAVES, B.BIRCH_LEAVES, B.PINE_LEAVES, B.REDWOOD_LEAVES, B.ACACIA_LEAVES, B.PALM_LEAVES,
  B.MANGROVE_LEAVES, B.MAPLE_LEAVES, B.GLOWCAP_CAP]);
const LOG_IDS = new Set([B.LOG, B.BIRCH_LOG, B.PINE_LOG, B.REDWOOD_LOG, B.ACACIA_LOG, B.PALM_LOG, B.MAPLE_LOG,
  B.GLOWCAP_STEM, B.PETRIFIED_LOG, B.FOSSIL_STONE, B.CACTUS, B.BARREL_CACTUS, B.PUMPKIN]);
const WET_IDS = new Set([B.MANGROVE_LOG, B.CORAL_ROSE, B.CORAL_AZURE, B.CORAL_GOLD, B.CORAL_VIOLET]);
const rank = (tier, key, sub = 0) => ((tier * 65536 + key) * 16) + sub;
/** The rank of a block for decoration overlaps (see above): higher replaces lower. */
export function decorRank(id) {
  if (id === B.AIR) return 0;
  if (isWater(id)) return rank(4, 0, 9 - waterLevel(id));
  if (LEAF_IDS.has(id)) return rank(2, id);
  if (LOG_IDS.has(id)) return rank(3, id);
  if (WET_IDS.has(id)) return rank(5, id);
  if (BLOCKS[id].replaceable) return rank(1, id);
  return rank(6, id);
}

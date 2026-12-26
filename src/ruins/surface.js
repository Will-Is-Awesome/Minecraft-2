// The seven kinds of ruin on the surface, drawn on a Kit (kit.js): each by hand, with its own
// damage, wood and stone every time. Pure. y 0 is the first cell above the floor, -1 the floor.
//
// A kind: key, name; every: its grid (one at most in each every x every blocks); chance: how many
// grid cells try; biomes; half: [x, z] half sizes of everything it writes; foot: half sizes of what
// must be level, within tol; above: least height above the sea; deep: how far its foundations reach
// down; build(kit, { biome, sea, y }).
import { B, BLOCKS, withState } from '../blocks.js';
import { WOODS, planksKey } from '../content.js';
import { BIOME } from '../biomes.js';

const { floor, abs, min, max } = Math;
const stairs = (key, f) => B[`${key}_STAIRS_${f.toUpperCase()}`];
const SIDES = [['n', 0, -1], ['e', 1, 0], ['s', 0, 1], ['w', -1, 0]];

// ---------- materials ----------
const WOOD_OF = {
  [BIOME.BIRCH]: 'BIRCH', [BIOME.TAIGA]: 'PINE', [BIOME.TUNDRA]: 'PINE', [BIOME.GLACIER]: 'PINE', [BIOME.MOUNTAINS]: 'PINE',
  [BIOME.ALPINE_PEAKS]: 'PINE', [BIOME.HIGHLAND_STEPPE]: 'PINE', [BIOME.REDWOOD_RAINFOREST]: 'REDWOOD', [BIOME.SAVANNA]: 'ACACIA',
  [BIOME.SHRUBLAND]: 'ACACIA', [BIOME.BADLANDS]: 'ACACIA', [BIOME.RAINFOREST]: 'PALM', [BIOME.MANGROVE_COAST]: 'MANGROVE',
  [BIOME.AMBER_WOODS]: 'MAPLE',
};
/** The wood people used in a biome: { log, planks (key), leaves, door, trapdoor }. */
function woodOf(biome) {
  const w = WOODS.find((e) => e.key === (WOOD_OF[biome] ?? 'OAK'));
  return { log: B[w.log], leaves: B[w.leaves], planks: planksKey(w), door: B[`${w.key}_DOOR`], trapdoor: B[`${w.key}_TRAPDOOR`] };
}
const DAMP = new Set([BIOME.SWAMP, BIOME.RAINFOREST, BIOME.REDWOOD_RAINFOREST, BIOME.MANGROVE_COAST, BIOME.GLOWCAP_HOLLOW, BIOME.FOREST]);

const DRY = new Set([BIOME.DESERT, BIOME.SALT_FLATS, BIOME.BADLANDS, BIOME.SAVANNA, BIOME.SHRUBLAND, BIOME.BEACH]);

/** Lamplighter brickwork: whole and worn bricks mixed. */
const pale = (kit, worn = 0.4) => (x, y, z) => (kit.rnd(x, y, z, 1) < worn ? B.LAMPLIGHTER_BRICKS_WORN : B.LAMPLIGHTER_BRICKS);
/** Rough stonework, mossy where it is damp. */
const rough = (kit, biome) => {
  const moss = DAMP.has(biome) ? 0.45 : DRY.has(biome) ? 0.03 : 0.15;
  return (x, y, z) => { const r = kit.rnd(x, y, z, 1); return r < moss ? B.MOSSY_COBBLE : r < moss + 0.2 ? B.STONE_BRICKS : B.COBBLE; };
};

// How high a wall still stands at each place along it: `full`, dropping toward a broken corner
// (bx, bz) and ragged by a block here and there.
const standing = (kit, full, bx, bz, reach, low = 0) => (x, z) => {
  const d = max(abs(x - bx), abs(z - bz)), k = min(1, d / reach);
  return max(low, floor(low + (full - low) * k + (kit.rnd(x, 40, z, 2) - 0.5) * (k < 1 ? 2.4 : 0.8) + 0.5));
};

// Loose stones on the ground around a ruin, at places picked by hash.
function rubble(kit, n, rx, rz, salt, ids) {
  for (let i = 0; i < n; i++) {
    const x = floor(kit.hash(salt + 3 * i) * (2 * rx + 1)) - rx, z = floor(kit.hash(salt + 3 * i + 1) * (2 * rz + 1)) - rz;
    if (abs(x) <= 2 && z < 0) continue; // the way in stays open
    const y = kit.groundAt(x, z) + 1;
    if (kit.get(x, y, z) !== undefined || kit.get(x, y - 1, z) !== undefined) continue;
    kit.set(x, y, z, ids[floor(kit.hash(salt + 3 * i + 2) * ids.length)]);
  }
}

// A cold lamp on a post of dark metal: two blocks and the lamp, or the lamp alone.
function lampPost(kit, x, y, z, tall = 2) {
  for (let i = 0; i < tall; i++) kit.set(x, y + i, z, B.BLACKENED_METAL);
  kit.set(x, y + tall, z, B.OLD_LAMP);
}

// ---------- Wayside Shelter ----------
function shelter(kit, { biome }) {
  const dry = DRY.has(biome), w = woodOf(biome), brick = pale(kit, dry ? 0.06 : 0.4);
  // A scrap of the old road runs past the front, following the ground.
  for (let x = -12; x <= 12; x++) for (let z = -7; z <= -4; z++) {
    const wander = kit.rnd(floor(x / 5), 0, 9, 3) < 0.5 ? 0 : 1, edge = z === -7 || z === -4;
    if (z === (wander ? -7 : -4) || kit.rnd(x, 0, z, 4) < (edge ? 0.45 : 0.18) + max(0, abs(x) - 7) * 0.09) continue;
    kit.set(x, kit.groundAt(x, z), z, B.LAMPLIGHTER_PAVING);
  }
  kit.clear(-4, 0, -3, 4, 5, 2);
  kit.box(-4, -1, -3, 4, -1, 3, (x, y, z) => (kit.rnd(x, y, z, 5) >= 0.12 ? B.LAMPLIGHTER_PAVING : dry ? B.COARSE_DIRT : B.MOSS));
  // The back wall whole at one end, the side walls stepping down to the front.
  const broken = kit.hash(1) < 0.5 ? -4 : 4;
  const back = standing(kit, 4, broken, 3, 5, 1);
  for (let x = -4; x <= 4; x++) kit.box(x, 0, 3, x, back(x, 3) - 1, 3, brick);
  for (const x of [-4, 4]) for (let z = -2; z <= 2; z++) kit.box(x, 0, z, x, min(back(x, 3), x === broken ? 1 : z + 3) - 1, z, brick);
  kit.set(-broken / 2, 2, 3, B.LAMPLIGHTER_NICHE);
  // Posts and what is left of the roof, over the whole end.
  const whole = -broken / 4; // -1 or 1: the side that still stands
  for (const x of [4 * whole, 0]) kit.box(x, 0, -3, x, 3, -3, w.log);
  for (let x = -4; x <= 4; x++) for (let z = -3; z <= 3; z++) {
    const over = x * whole; // 4 at the whole end, -4 at the broken one
    if (over < 0 || kit.rnd(x, 4, z, 6) < 0.05 + (4 - over) * 0.1) continue;
    kit.set(x, 4, z, B[`${w.planks}_SLAB`]);
  }
  // The bench along the back wall, a lamp and a chest at its ends.
  for (let i = 0; i <= 2; i++) kit.set((1 - i) * 1, 0, 2, stairs(w.planks, 's'));
  kit.chest(3 * whole, 0, 2, 'n', 1);
  lampPost(kit, -3 * whole, 0, -3, 2);
  rubble(kit, 9, 6, 6, 200, [dry ? B.LAMPLIGHTER_BRICKS : B.LAMPLIGHTER_BRICKS_WORN, B.COBBLE, B.LAMPLIGHTER_BRICKS_SLAB]);
}

// ---------- Fallen Cottage ----------
function cottage(kit, { biome }) {
  const w = woodOf(biome), stone = rough(kit, biome), planks = B[w.planks];
  const X = 5, Z = 4;
  const cx = kit.hash(1) < 0.5 ? -X : X, cz = Z; // the corner that fell in
  const wall = standing(kit, 4, cx, cz, 7, 1);
  kit.clear(-X, 0, -Z, X, 7, Z);
  kit.box(-X, -1, -Z, X, -1, Z, (x, y, z) => (abs(x) === X || abs(z) === Z ? stone(x, y, z)
    : kit.rnd(x, y, z, 3) < 0.16 ? B.COARSE_DIRT : planks));
  for (let x = -X; x <= X; x++) for (let z = -Z; z <= Z; z++) {
    if (abs(x) !== X && abs(z) !== Z) continue;
    const corner = abs(x) === X && abs(z) === Z, top = wall(x, z);
    for (let y = 0; y < top; y++) kit.set(x, y, z, corner ? w.log : y < 2 ? stone(x, y, z) : planks);
  }
  // The door in the front, and windows with a pane left here and there.
  const door = -cx / X; // on the standing side
  kit.clear(door, 0, -Z, door, 1, -Z);
  if (wall(door, -Z) >= 3) kit.set(door, 2, -Z, planks);
  if (kit.hash(2) < 0.6 && kit.get(door - 1, 0, -Z) !== B.AIR) {
    kit.set(door, 0, -Z, withState(w.door, { half: 'lower', facing: 'n', open: true }));
    kit.set(door, 1, -Z, withState(w.door, { half: 'upper', facing: 'n', open: true }));
  }
  for (const [x, z] of [[door * 3, -Z], [-cx, 0], [-cx, 1], [cx, -2]]) {
    if (wall(x, z) < 3) continue;
    kit.set(x, 1, z, kit.rnd(x, 1, z, 7) < 0.4 ? B.GLASS : B.AIR);
  }
  kit.steps(-Z, door, door, 2, 'COBBLE');
  // The hearth and its chimney, the last thing to fall.
  const hx = -cx;
  kit.box(hx, 0, 2, hx, 6 + floor(kit.hash(3) * 2), 3, (x, y, z) => (y > 5 && z === 2 ? null : B.BRICK));
  kit.set(hx - Math.sign(hx), 0, 2, stairs('STONE_BRICKS', hx > 0 ? 'e' : 'w'));
  kit.set(hx, 0, 2, B.ASH);
  kit.clear(hx, 1, 2, hx, 1, 2);
  // The roof still leans on the gable by the hearth.
  for (let i = 0; i <= Z; i++) for (const s of [-1, 1]) {
    const z = s * (Z - i), y = 4 + i;
    if (i === Z && s === 1) continue;
    for (let k = 0; k < 6; k++) {
      const x = hx - Math.sign(hx) * k;
      if (kit.get(x, y, z) === B.BRICK || kit.rnd(x, y, z, 8) < 0.03 + k * k * 0.03) continue;
      kit.set(x, y, z, i === Z ? B[`${w.planks}_SLAB`] : stairs(w.planks, s < 0 ? 's' : 'n'));
    }
    // The gable's boards under it.
    if (i > 0) for (let q = 4; q < y; q++) if (kit.get(hx, q, z) !== B.BRICK) kit.set(hx, q, z, planks);
  }
  // A table, a bed of straw, and the chest: in the cellar if there is one.
  kit.set(-door * 2, 0, -2, B.CRAFTING_TABLE);
  const ix = hx - Math.sign(hx) * 2;
  if (kit.hash(4) < 0.5) {
    kit.box(-3, -5, -2, 3, -2, 3, (x, y, z) => (abs(x) === 3 || z === -2 || z === 3 || y === -5 ? stone(x, y, z) : B.AIR));
    const lx = 2 * Math.sign(hx);
    for (let y = -4; y <= -2; y++) kit.ladder(lx, y, 2, 's');
    kit.set(lx, -1, 2, withState(w.trapdoor, { half: 'top', facing: 's', open: kit.hash(5) < 0.5 }));
    kit.chest(-lx, -4, 0, hx > 0 ? 'e' : 'w', 1);
    kit.set(-lx, -4, -1, B.PUMPKIN);
    kit.set(-lx, -4, 1, w.log);
    kit.set(0, -4, -1, B.OLD_LAMP);
  } else kit.chest(ix, 0, 3, 'n', 1);
  rubble(kit, 14, 8, 7, 300, [B.COBBLE, B.MOSSY_COBBLE, B[`${w.planks}_SLAB`], B.COBBLE_SLAB]);
}

// ---------- round towers ----------
// Is a cell of a round tower of radius r outside (0), in its wall (1) or inside (2)?
const ringAt = (x, z, r) => { const d = 4 * (x * x + z * z); return d > (2 * r + 1) * (2 * r + 1) ? 0 : d > (2 * r - 1) * (2 * r - 1) ? 1 : 2; };

// ---------- Broken Watchtower ----------
function watchtower(kit, { biome }) {
  const w = woodOf(biome), stone = rough(kit, biome), brick = pale(kit, DRY.has(biome) ? 0.05 : 0.4), R = 4;
  const floors = kit.hash(1) < 0.5 ? 2 : 3, STEP = 5, topFloor = floors * STEP - 1;
  // Which side of the top has fallen.
  const [, fx, fz] = SIDES[1 + 2 * floor(kit.hash(2) * 2)];
  kit.clear(-R, 0, -R, R, topFloor + 4, R);
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
    const at = ringAt(x, z, R);
    if (!at) continue;
    if (at === 2) {
      kit.set(x, -1, z, kit.rnd(x, 0, z, 3) < 0.5 ? B.STONE_BRICKS : B.COBBLE);
      for (let f = 1; f <= floors; f++) {
        const lean = x * fx + z * fz; // toward the fallen side
        if (kit.rnd(x, f, z, 4) < (f === floors ? 0.04 : 0.1) + (f === floors && lean > 1 ? 0.35 : 0)) continue;
        kit.set(x, f * STEP - 1, z, B[w.planks]);
      }
      continue;
    }
    const lean = x * fx + z * fz;
    const h = topFloor + 2 - max(0, lean) * 1.6 + (kit.rnd(x, 41, z, 5) - 0.5) * (lean > 0 ? 3 : 1);
    kit.set(x, -1, z, stone(x, -1, z));
    for (let y = 0; y <= h; y++) kit.set(x, y, z, y % STEP === STEP - 1 ? brick(x, y, z) : stone(x, y, z));
    // Battlements on the side that stands.
    if (lean <= 0 && ((x + z) & 1)) kit.set(x, floor(h) + 1, z, brick(x, 50, z));
  }
  // The doorway (north), slits on every floor, and a ladder up the south wall, which stands whole.
  kit.clear(0, 0, -R, 0, 1, -R);
  kit.set(0, 2, -R, B.LAMPLIGHTER_NICHE);
  kit.steps(-R, 0, 0, 4, 'COBBLE');
  for (let f = 0; f < floors; f++) for (const [s, dx, dz] of SIDES) if (s !== 's' && (f || s !== 'n')) kit.set(dx * R, f * STEP + 2, dz * R, B.AIR);
  for (let y = 0; y <= topFloor; y++) { kit.set(0, y, R, y % STEP === STEP - 1 ? B.LAMPLIGHTER_BRICKS : B.STONE_BRICKS); kit.ladder(0, y, R - 1, 's'); }
  // The lookout: its cold lamp and the watch's chest, on boards that hold.
  for (const [x, z] of [[0, 2], [1, 2], [-1, 2], [-2, 2], [1, 1], [0, 1], [-1, 1], [2, 2]]) kit.set(x, topFloor, z, B[w.planks]);
  kit.chest(-2, topFloor + 1, 2, 'n', 1);
  kit.set(2, topFloor + 1, 2, B.OLD_LAMP);
  // Life on the ground floor.
  kit.set(-2, 0, 1, w.log);
  if (kit.hash(6) < 0.6) kit.set(2, 0, -1, B.CRAFTING_TABLE);
  // Where the fallen side lies.
  for (let i = 0; i < 26; i++) {
    const d = R + 1 + floor(kit.hash(400 + 3 * i) * 5), side = floor(kit.hash(401 + 3 * i) * 9) - 4;
    const x = fx ? fx * d : side, z = fx ? side : fz * d, y = kit.groundAt(x, z) + 1;
    if (kit.get(x, y, z) === undefined) kit.set(x, y, z, stone(x, y, z));
    else if (kit.get(x, y + 1, z) === undefined && d < R + 4) kit.set(x, y + 1, z, stone(x, y + 1, z));
  }
}

// ---------- Old Well ----------
function well(kit, { biome }) {
  const salt = biome === BIOME.SALT_FLATS, S = salt ? B.LIMESTONE : B.SANDSTONE, BR = salt ? 'LIMESTONE_BRICKS' : 'SANDSTONE_BRICKS';
  const bricks = (x, y, z) => (kit.rnd(x, y, z, 1) < 0.3 ? S : B[BR]);
  const DEEP = 9;
  // The worn apron, the shaft and its lining, water at the bottom.
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) if (kit.rnd(x, 0, z, 2) < 1.25 - max(abs(x), abs(z)) * 0.2) kit.set(x, -1, z, bricks(x, -1, z));
  kit.clear(-2, 0, -2, 2, 4, 2);
  kit.box(-2, -DEEP - 1, -2, 2, -1, 2, (x, y, z) => (abs(x) === 2 || abs(z) === 2 || y === -DEEP - 1 ? bricks(x, y, z) : y <= -DEEP + 1 ? B.WATER : B.AIR));
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
    if (abs(x) !== 2 && abs(z) !== 2) continue;
    if (abs(x) === 2 && abs(z) === 2) kit.box(x, 0, z, x, 2, z, S);
    else if (kit.rnd(x, 0, z, 3) > 0.12) kit.set(x, 0, z, B[`${BR}_SLAB`]);
  }
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (kit.rnd(x, 3, z, 4) > 0.14 || (abs(x) === 2 && abs(z) === 2)) kit.set(x, 3, z, abs(x) < 2 && abs(z) < 2 ? B[BR] : B[`${BR}_SLAB`]);
  kit.set(0, 2, 0, B.OLD_LAMP);
  kit.clear(0, 0, 2, 0, 0, 2); // the gap in the rim over the ladder
  for (let y = -DEEP + 2; y <= -1; y++) kit.ladder(0, y, 1, 's');
  if (kit.hash(1) < 0.65) {
    // A hidden room off the shaft, just above the water, behind a gap in the lining.
    const F = -DEEP + 2; // its floor's first free cell
    const brick = pale(kit, 0.05);
    kit.box(3, F - 1, -3, 10, F + 3, 3, (x, y, z) => (x === 3 || x === 10 || abs(z) === 3 || y === F - 1 || y === F + 3 ? brick(x, y, z) : B.AIR));
    kit.clear(2, F, 0, 3, F + 1, 0);
    for (const z of [0, 1]) kit.set(1, F - 1, z, B[BR]); // a ledge over the water, from the ladder to the gap
    kit.box(4, F - 1, -2, 9, F - 1, 2, (x, y, z) => ((x + z) & 1 ? B.LAMPLIGHTER_PAVING : B.LAMPLIGHTER_BRICKS));
    for (const [x, z] of [[4, -2], [4, 2], [9, -2], [9, 2]]) kit.box(x, F, z, x, F + 2, z, B.LAMPLIGHTER_BRICKS);
    for (const z of [-1, 1]) kit.set(10, F + 1, z, B.LAMPLIGHTER_NICHE);
    for (let x = 5; x <= 8; x++) if (kit.rnd(x, F, 3, 5) < 0.6) kit.set(x, F + 1, 3, B.LAMPLIGHTER_NICHE);
    lampPost(kit, 7, F, 0, 1);
    kit.chest(9, F, 0, 'w', 2);
    kit.set(8, F, -2, B[`${BR}_SLAB`]);
    kit.set(6, F, 2, B.SAND);
    kit.set(5, F, 2, B.SAND);
  }
}

// ---------- Overgrown Hall ----------
function hall(kit, { biome }) {
  const w = woodOf(biome), brick = pale(kit, 0.6), X = 7, Z = 13, H = 7;
  const swamp = biome === BIOME.SWAMP;
  kit.clear(-X, 0, -Z, X, H + 1, Z);
  kit.box(-X, -1, -Z, X, -1, Z, (x, y, z) => {
    const r = kit.rnd(x, y, z, 2);
    return abs(x) === X || abs(z) === Z ? brick(x, y, z) : r < 0.2 ? B.MOSS : r < 0.26 ? (swamp ? B.MUD : B.DIRT) : B.LAMPLIGHTER_PAVING;
  });
  // The long walls, broken down in two places; tall windows between the pillars.
  const b1 = floor(kit.hash(1) * 16) - 10, b2 = floor(kit.hash(2) * 14) - 2;
  const height = (x, z) => {
    const d = x < 0 ? abs(z - b1) : abs(z - b2), k = min(1, d / 7);
    return max(1, floor(H * (0.15 + 0.85 * k) + (kit.rnd(x, 40, z, 3) - 0.5) * 2 + 0.5));
  };
  for (let z = -Z; z <= Z; z++) for (const x of [-X, X]) {
    const t = min(H, height(x, z)), bay = ((z + Z) % 5 === 2 || (z + Z) % 5 === 3) && abs(z) < Z - 1;
    for (let y = 0; y < t; y++) if (!(bay && y >= 2 && y <= 4)) kit.set(x, y, z, brick(x, y, z));
    if (t === H && kit.rnd(x, 41, z, 3) < 0.7) kit.set(x, H, z, B.LAMPLIGHTER_BRICKS_SLAB);
  }
  // The far end stands with its great niche; the front is a wide open arch.
  for (let x = -X; x <= X; x++) {
    kit.box(x, 0, Z, x, H + 1 - floor(abs(x) / 3), Z, brick);
    if (abs(x) >= 3) kit.box(x, 0, -Z, x, H - 1 - floor(kit.rnd(x, 42, 0, 3) * 2.4), -Z, brick);
    else if (kit.rnd(x, 43, 0, 3) < 0.6 && kit.hash(3) < 0.6) kit.box(x, H - 2, -Z, x, H - 1, -Z, brick);
  }
  kit.box(-1, 3, Z, 1, 4, Z, B.LAMPLIGHTER_NICHE);
  kit.steps(-Z, -2, 2, 2, 'LAMPLIGHTER_BRICKS');
  // Two rows of pillars, and the ribs of the roof between those that stand.
  const stands = (i, s) => kit.hash(20 + i * 2 + (s > 0 ? 1 : 0)) > 0.22;
  for (let i = 0; i < 5; i++) {
    const z = -Z + 3 + i * 5;
    for (const s of [-1, 1]) {
      const x = 3 * s, t = stands(i, s) ? H : 1 + floor(kit.rnd(x, 44, z, 3) * 3);
      kit.set(x, 0, z, B.LAMPLIGHTER_NICHE);
      for (let y = 1; y < t; y++) kit.set(x, y, z, brick(x, y, z));
      if (t < H) {
        // A fallen pillar lies across the aisle in drums.
        for (let k = 1; k <= H - t - 1; k++) if (abs(x - s * k) < X && k !== 3) kit.set(x - s * k, 0, z + 1, brick(x - s * k, 0, z));
        continue;
      }
      kit.set(x - s, H - 1, z, stairs('LAMPLIGHTER_BRICKS', s > 0 ? 'e' : 'w'));
    }
    if (stands(i, -1) && stands(i, 1)) kit.box(-X + 1, H, z, X - 1, H, z, (x, y) => (kit.rnd(x, y, z, 5) < 0.12 ? null : brick(x, y, z)));
    if (stands(i, -1) && stands(i, 1)) for (let x = -5; x <= 5; x++) if (abs(x) !== 3 && kit.get(x, H, z) && kit.rnd(x, 45, z, 5) < 0.45 && kit.get(x, H - 1, z) === B.AIR) {
      const n = 1 + floor(kit.rnd(x, 46, z, 5) * 3);
      for (let k = 1; k <= n; k++) kit.set(x, H - k, z, B.VINE_TUFT);
    }
  }
  // The dais: steps, the cold lamp and a chest on each side of it.
  kit.box(-4, 0, Z - 4, 4, 0, Z - 1, B.LAMPLIGHTER_BRICKS);
  for (let x = -4; x <= 4; x++) if (kit.rnd(x, 0, 7, 6) > 0.15) kit.set(x, 0, Z - 5, stairs('LAMPLIGHTER_BRICKS', 's'));
  lampPost(kit, 0, 1, Z - 2, 1);
  kit.chest(-3, 1, Z - 1, 'n', 2);
  if (kit.hash(4) < 0.45) kit.chest(3, 1, Z - 1, 'n', 1);
  // The tree that split the wall: its roots run in over the floor, its crown fills the breach.
  const tz = max(-8, min(5, b1)), tx = -X;
  const th = H + 3 + floor(kit.hash(5) * 3);
  kit.box(tx - 1, -1, tz, tx, th, tz + 1, w.log);
  for (let i = 0; i < 5; i++) {
    let x = tx + 1, z = tz + floor(kit.hash(60 + i) * 6) - 2;
    const n = 3 + floor(kit.hash(70 + i) * 5);
    for (let k = 0; k < n && x < X; k++) {
      const under = kit.get(x, 0, z);
      if (under === B.AIR) kit.set(x, k < 2 ? 0 : -1, z, w.log);
      if (kit.hash(80 + i * 9 + k) < 0.4) z += kit.hash(81 + i * 9 + k) < 0.5 ? -1 : 1; else x++;
    }
  }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
    const r = 4 * (1 - abs(dy) * 0.18), d2 = dx * dx + dz * dz;
    if (d2 > r * r || (d2 > (r - 1.2) * (r - 1.2) && kit.rnd(dx, dy + 60, dz, 7) < 0.4)) continue;
    const x = tx + dx, y = th + dy, z = tz + dz, had = kit.get(x, y, z);
    if (had === undefined || had === B.AIR) kit.set(x, y, z, w.leaves);
  }
  // Green things in the cracks.
  for (let x = -X + 1; x < X; x++) for (let z = -Z + 1; z < Z - 5; z++) {
    if (kit.get(x, 0, z) !== B.AIR) continue;
    const g = kit.get(x, -1, z), r = kit.rnd(x, 0, z, 8);
    if (g === B.MOSS && r < 0.55) kit.set(x, 0, z, r < 0.25 ? B.FERN : r < 0.33 ? B.MUSHROOM_SPOTTED : B.CAVE_MOSS_TUFT);
    else if (g === B.DIRT && r < 0.5) kit.set(x, 0, z, B.TALL_FERN);
  }
  rubble(kit, 24, 9, 15, 500, [B.LAMPLIGHTER_BRICKS_WORN, B.LAMPLIGHTER_BRICKS_SLAB, B.MOSSY_COBBLE]);
}

// ---------- Frost Cairn ----------
function cairn(kit, { biome }) {
  const R = 8, icy = biome === BIOME.GLACIER;
  const stone = (x, y, z) => { const r = kit.rnd(x, y, z, 1); return r < 0.5 ? B.COBBLE : r < 0.8 ? B.STONE : B.COBBLED_SLATE; };
  const brick = pale(kit, 0.3);
  // The mound: a low dome of field stones, snow lying on top.
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
    const d2 = x * x + z * z;
    if (d2 > R * R + 4) continue;
    const h = floor(6.4 * (1 - d2 / (R * R + 6)) + kit.rnd(x, 40, z, 2) * 0.9);
    for (let y = min(-1, kit.groundAt(x, z)); y <= h; y++) kit.set(x, y, z, stone(x, y, z));
    if (kit.rnd(x, 41, z, 2) < 0.3 + h * 0.15) kit.set(x, h, z, icy ? B.PACKED_ICE : B.SNOW_BLOCK);
  }
  // The burial room, a step below the ground, and the low tunnel into it from the north.
  kit.box(-3, -3, -2, 3, 2, 4, brick);
  kit.clear(-2, -2, -1, 2, 1, 3);
  kit.box(-2, -3, -1, 2, -3, 3, (x, y, z) => ((x + z) & 1 ? B.LAMPLIGHTER_PAVING : B.POLISHED_SLATE));
  for (let z = -R - 1; z <= -2; z++) {
    const down = z > -4 ? -2 : z > -5 ? -1 : 0; // two steps down inside
    const step = z === -4 || z === -3 ? 1 : 0; // room for the head above each step
    kit.box(-1, down - 1, z, 1, down + 2 + step, z, (x, y) => (z < -R + 1 && y > down - 1 && kit.get(x, y, z) === undefined ? null : brick(x, y, z)));
    kit.clear(0, down, z, 0, down + 1 + step, z);
  }
  // The one who lies here, under slate; the lamp at the head, gifts at the foot.
  for (let z = 1; z <= 2; z++) { kit.set(0, -2, z, B.SLATE_BRICKS); kit.set(0, -1, z, B.SLATE_SLAB); }
  kit.set(0, -2, 3, B.OLD_LAMP);
  kit.set(-3, 0, 1, B.LAMPLIGHTER_NICHE);
  kit.set(3, 0, 1, B.LAMPLIGHTER_NICHE);
  kit.set(0, 0, 4, B.LAMPLIGHTER_NICHE);
  kit.chest(2, -2, 3, 'n', 2);
  kit.set(-2, -2, 3, icy ? B.ICE_BRICKS : B.SNOW_BRICKS);
  // Standing stones around it, one or two fallen.
  for (const [i, [x, z]] of [[-7, -9], [7, -9], [-10, -2], [10, -2], [-9, 6], [9, 6], [0, 11]].entries()) {
    const y = kit.groundAt(x, z), t = 2 + floor(kit.hash(30 + i) * 3);
    if (kit.hash(40 + i) < 0.25) { for (let k = 0; k < 3 && abs(x + k) <= 11; k++) kit.set(x + k, kit.groundAt(x + k, z) + 1, z, B.SLATE); continue; }
    for (let k = 0; k <= t; k++) kit.set(x, y + k, z, B.SLATE);
    if (t > 3) kit.set(x, y + t + 1, z, B.SNOW_BLOCK);
  }
}

// ---------- Lamplighter Observatory ----------
function observatory(kit) {
  const R = 8, brick = pale(kit, 0.25), WALL = 8, D = 7; // the tower's radius and height, the dome's radius
  kit.clear(-R, 0, -R, R, WALL + D + 2, R);
  for (let x = -R - 1; x <= R + 1; x++) for (let z = -R - 1; z <= R + 1; z++) {
    const at = ringAt(x, z, R);
    if (at === 2) kit.set(x, -1, z, (abs(x) + abs(z)) % 4 === 0 ? B.LAMPLIGHTER_BRICKS : B.LAMPLIGHTER_PAVING);
    if (at === 1) for (let y = -1; y <= WALL; y++) kit.set(x, y, z, y < 1 || y === WALL ? B.LAMPLIGHTER_BRICKS : brick(x, y, z));
    // A cornice of dark metal rounds the top of the wall, broken here and there.
    if (!at && ringAt(x, z, R + 1) && kit.rnd(floor(x / 2), WALL, floor(z / 2), 2) > 0.12) kit.set(x, WALL, z, B.BLACKENED_METAL);
  }
  // Eight buttresses, a niche in the wall between them and tall windows over the niches.
  for (const [x, z] of [[5, 7], [7, 5]]) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kit.box(x * sx, -1, z * sz, x * sx, 5, z * sz, B.LAMPLIGHTER_BRICKS);
    kit.set(x * sx, 6, z * sz, B.LAMPLIGHTER_BRICKS_SLAB);
  }
  for (const [s, dx, dz] of SIDES) for (const o of [-2, 0, 2]) {
    const x = dx * R + abs(dz) * o, z = dz * R + abs(dx) * o;
    if (s !== 's' || o) kit.box(x, 5, z, x, 6, z, (a, y, c) => (kit.rnd(a, y, c, 3) < 0.4 ? B.GLASS_CYAN : B.AIR));
    if (s !== 's' && (o || s !== 'n')) kit.set(x, 1, z, B.LAMPLIGHTER_NICHE);
  }
  // The dome, set in from the wall: ribs of dark metal, a slit open to the front, one shoulder fallen.
  const side = kit.hash(1) < 0.5 ? -1 : 1, out = (D + 0.45) * (D + 0.45), within = (D - 0.75) * (D - 0.75);
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) if (ringAt(x, z, R) === 2 && x * x + z * z > within) kit.set(x, WALL, z, B.LAMPLIGHTER_BRICKS);
  for (let y = 0; y <= D; y++) for (let x = -D; x <= D; x++) for (let z = -D; z <= D; z++) {
    const d2 = x * x + y * y + z * z;
    if (d2 > out || d2 <= within || (abs(x) <= 1 && z < 3)) continue;
    // The break: a ragged line across the shoulder, the same for cells beside each other.
    if (x * side + y * 0.7 - z * 0.3 > 5.2 + (kit.rnd(0, y >> 1, z >> 1, 4) - 0.5) * 3) continue;
    const rib = abs(x) === 2 && z < 3 ? true : x === 0 || z === 0 || abs(x) === abs(z);
    kit.set(x, WALL + 1 + y, z, rib ? B.BLACKENED_METAL : brick(x, y, z));
  }
  // The door, its steps down the slope, and lamps beside it.
  kit.clear(0, 0, -R, 0, 2, -R);
  kit.set(0, 3, -R, B.LAMPLIGHTER_NICHE);
  kit.steps(-R, -1, 1, 3, 'LAMPLIGHTER_BRICKS');
  for (const x of [-2, 2]) { kit.set(x, -1, -R - 1, B.LAMPLIGHTER_BRICKS); lampPost(kit, x, 0, -R - 1, 1); }
  // The gallery the watchers stood on: a ring of boards round the lens, reached by a ladder.
  const G = 5;
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
    if (ringAt(x, z, R) !== 2 || x * x + z * z < 26 || (kit.rnd(x, G, z, 5) < 0.07 && z < 4)) continue;
    kit.set(x, G - 1, z, B.PINE_PLANKS);
  }
  for (let y = 0; y < G; y++) kit.ladder(0, y, R - 1, 's');
  // The great lens, held between two arms and tilted at the sky, cracked across.
  const C = 10; // its middle
  kit.box(-1, 0, -1, 1, 0, 1, B.BLACKENED_METAL);
  kit.box(0, 1, 0, 0, C - 5, 0, B.BLACKENED_METAL);
  kit.box(-4, C - 5, 0, 4, C - 5, 0, B.BLACKENED_METAL);
  for (const x of [-4, 4]) kit.box(x, C - 5, 0, x, C, 0, B.BLACKENED_METAL);
  for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) {
    const d2 = u * u + v * v;
    if (d2 > 13) continue;
    // The disc leans back: its top is further from the slit than its foot.
    const y = C + v, z = floor(v / 2 + 0.5);
    if (d2 > 8) kit.set(u, y, z, B.BLACKENED_METAL);
    else if (u - v !== 1 || abs(u) > 1) kit.set(u, y, z, B.GLASS_CYAN);
  }
  // The keeper's desk and stores.
  kit.box(4, 0, 3, 5, 0, 3, B.PINE_PLANKS_SLAB_TOP);
  kit.set(5, 0, 2, stairs('PINE_PLANKS', 'n'));
  kit.set(-5, 0, 3, B.CRAFTING_TABLE);
  kit.set(-5, 0, 2, B.OLD_LAMP);
  kit.chest(3, G, 5, 'n', 3);
  kit.chest(-3, G, 5, 'n', 2);
  kit.set(6, G, 2, B.OLD_LAMP);
  rubble(kit, 16, 10, 10, 600, [B.LAMPLIGHTER_BRICKS_WORN, B.LAMPLIGHTER_BRICKS, B.LAMPLIGHTER_BRICKS_SLAB]);
}

// ---------- the table, the rarest first ----------
const LAND = [BIOME.PLAINS, BIOME.FOREST, BIOME.BIRCH, BIOME.TAIGA, BIOME.MEADOW, BIOME.SAVANNA, BIOME.SHRUBLAND, BIOME.HIGHLAND_STEPPE,
  BIOME.AMBER_WOODS, BIOME.PETRIFIED_FOREST];
const kind = (row) => Object.freeze({ deep: 12, ...row, biomes: new Set(row.biomes) });
export const SURFACE = Object.freeze([
  kind({ key: 'observatory', name: 'Lamplighter Observatory', every: 900, chance: 1, biomes: [BIOME.MOUNTAINS, BIOME.ALPINE_PEAKS],
    half: [11, 11], foot: [7, 7], tol: 9, above: 60, deep: 20, build: observatory }),
  kind({ key: 'hall', name: 'Overgrown Hall', every: 420, chance: 1, biomes: [BIOME.RAINFOREST, BIOME.REDWOOD_RAINFOREST, BIOME.SWAMP],
    half: [11, 15], foot: [7, 13], tol: 6, build: hall }),
  kind({ key: 'cairn', name: 'Frost Cairn', every: 420, chance: 1, biomes: [BIOME.TUNDRA, BIOME.TAIGA, BIOME.GLACIER],
    half: [11, 11], foot: [8, 8], tol: 5, build: cairn }),
  kind({ key: 'well', name: 'Old Well', every: 420, chance: 1, biomes: [BIOME.DESERT, BIOME.SALT_FLATS],
    half: [10, 4], foot: [4, 4], tol: 3, build: well }),
  kind({ key: 'watchtower', name: 'Broken Watchtower', every: 400, chance: 0.9,
    biomes: [...LAND, BIOME.TUNDRA, BIOME.BADLANDS, BIOME.MOUNTAINS], half: [9, 9], foot: [4, 4], tol: 5, build: watchtower }),
  kind({ key: 'cottage', name: 'Fallen Cottage', every: 380, chance: 0.9,
    biomes: [BIOME.PLAINS, BIOME.MEADOW, BIOME.FOREST, BIOME.BIRCH, BIOME.AMBER_WOODS, BIOME.TAIGA], half: [8, 7], foot: [5, 4], tol: 3, build: cottage }),
  kind({ key: 'shelter', name: 'Wayside Shelter', every: 380, chance: 0.9,
    biomes: [...LAND, BIOME.TUNDRA, BIOME.BADLANDS, BIOME.DESERT, BIOME.BEACH, BIOME.SWAMP, BIOME.REDWOOD_RAINFOREST, BIOME.RAINFOREST],
    half: [12, 7], foot: [5, 4], tol: 3, build: shelter }),
]);

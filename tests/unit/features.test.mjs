import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, TREES, STRUCTURES, decorRank } from '../../src/features.js';
import { World, GEN_HOOKS, POPULATED, WH } from '../../src/world.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { BIOME } from '../../src/biomes.js';
import { hash3 } from '../../src/noise.js';
import { CS, idx, ckey } from '../../src/consts.js';

const NAMES = ['oak', 'birch', 'pine', 'redwood', 'acacia', 'palm', 'mangrove', 'maple', 'glowcap', 'petrified',
  'grass', 'fern', 'shrub', 'dry_grass', 'reeds', 'cactus', 'deadbush', 'flower_r', 'flower_y', 'flower_b', 'flower_w',
  'flower_v', 'flower_o', 'mushroom_t', 'mushroom_s', 'coral', 'boulder', 'fallen_log', 'well', 'tower'];
const LEAFY = new Set([B.LEAVES, B.BIRCH_LEAVES, B.PINE_LEAVES, B.REDWOOD_LEAVES, B.ACACIA_LEAVES, B.PALM_LEAVES,
  B.MANGROVE_LEAVES, B.MAPLE_LEAVES, B.GLOWCAP_CAP]);

// Runs a feature for anchor n with a recording `place`.
function record(name, n, ctx) {
  const out = [];
  const h = (k) => hash3(n, k, 17, 4242);
  const c = ctx || (name === 'coral' ? { sea: 192, top: 184, biome: BIOME.WARM_REEF } : { sea: 192, top: 200, biome: BIOME.FOREST });
  FEATURES[name].build((dx, dy, dz, id, trunk) => out.push([dx, dy, dz, id, !!trunk]), h, c);
  return out;
}

test('features: every name exists with reach, on() and build()', () => {
  assert.deepEqual(Object.keys(FEATURES).sort(), [...NAMES].sort());
  for (const n of NAMES) {
    const f = FEATURES[n];
    assert.ok(Number.isInteger(f.reach) && f.reach >= 0 && f.reach <= 15, `${n}.reach`);
    assert.equal(typeof f.on, 'function');
    assert.equal(typeof f.build, 'function');
  }
  assert.deepEqual([...TREES].sort(), ['acacia', 'birch', 'glowcap', 'mangrove', 'maple', 'oak', 'palm', 'petrified', 'pine', 'redwood']);
  assert.deepEqual([...STRUCTURES].sort(), ['boulder', 'fallen_log', 'tower', 'well']);
});

test('features: writes stay within reach, are deterministic and use real blocks', () => {
  for (const n of NAMES) {
    const f = FEATURES[n];
    let maxReach = 0;
    for (let a = 0; a < 200; a++) {
      const w = record(n, a);
      assert.ok(w.length > 0, `${n} #${a} writes nothing`);
      assert.deepEqual(record(n, a), w, `${n} #${a} not deterministic`);
      for (const [dx, dy, dz, id] of w) {
        assert.ok(Math.abs(dx) <= f.reach && Math.abs(dz) <= f.reach, `${n} #${a} writes at ${dx},${dz} beyond reach ${f.reach}`);
        assert.ok(Number.isInteger(dx) && Number.isInteger(dy) && Number.isInteger(dz));
        assert.ok(id === B.WATER || BLOCKS[id].name !== 'Air', `${n} #${a} writes unknown block ${id}`);
        maxReach = Math.max(maxReach, Math.abs(dx), Math.abs(dz));
      }
    }
    assert.equal(maxReach, f.reach, `${n}: reach ${f.reach} but the widest write is ${maxReach}`);
  }
});

test('features: trees have trunks from dy 0 and canopies', () => {
  for (const n of ['oak', 'birch', 'pine', 'redwood', 'acacia', 'palm', 'mangrove', 'maple', 'glowcap']) {
    for (let a = 0; a < 200; a++) {
      const w = record(n, a);
      const trunk = w.filter((e) => e[4]);
      const leaves = w.filter((e) => LEAFY.has(e[3]));
      assert.ok(trunk.length >= 4, `${n} #${a}: ${trunk.length} trunk blocks`);
      assert.ok(leaves.length >= 10, `${n} #${a}: ${leaves.length} leaf blocks`);
      const own = trunk.filter((e) => e[0] === 0 && e[2] === 0);
      assert.equal(Math.min(...own.map((e) => e[1])), 0, `${n} #${a}: trunk does not start at dy 0`);
      if (n !== 'mangrove') assert.equal(Math.min(...trunk.map((e) => e[1])), 0, `${n} #${a}: trunk below dy 0`);
      else assert.ok(Math.min(...trunk.map((e) => e[1])) >= -4, `${n} #${a}: roots deeper than 4`);
    }
  }
  for (let a = 0; a < 200; a++) {
    const p = record('petrified', a).filter((e) => e[3] === B.PETRIFIED_LOG && e[0] === 0 && e[2] === 0);
    assert.ok(p.length >= 2 && p.length <= 6, `petrified #${a}: ${p.length}`);
    assert.ok(!record('petrified', a).some((e) => LEAFY.has(e[3])));
  }
});

test('features: redwood 18-30 tall on a 2 x 2 trunk, palm trunk 6-9', () => {
  const heights = new Set(), palms = new Set();
  for (let a = 0; a < 200; a++) {
    const w = record('redwood', a).filter((e) => e[3] === B.REDWOOD_LOG);
    const hgt = w.filter((e) => e[0] === 0 && e[2] === 0).length;
    assert.ok(hgt >= 18 && hgt <= 30, `redwood #${a}: ${hgt}`);
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1]]) assert.equal(w.filter((e) => e[0] === dx && e[2] === dz).length, hgt);
    heights.add(hgt);
    const p = record('palm', a).filter((e) => e[3] === B.PALM_LOG).length;
    assert.ok(p >= 6 && p <= 9, `palm #${a}: ${p}`);
    palms.add(p);
  }
  assert.ok(heights.size >= 8 && palms.size === 4, 'heights vary');
});

test('features: tower inside 7 x 7, well with water and a sandstone ring', () => {
  for (let a = 0; a < 200; a++) {
    const t = record('tower', a);
    assert.ok(t.every(([dx, , dz]) => Math.abs(dx) <= 3 && Math.abs(dz) <= 3), `tower #${a}`);
    const top = Math.max(...t.map((e) => e[1])) + 1;
    assert.ok(top >= 5 && top <= 11, `tower #${a} is ${top} tall`);
    assert.ok(t.every((e) => e[3] === B.COBBLE || e[3] === B.STONE));
    const w = record('well', a);
    assert.ok(w.filter((e) => e[3] === B.WATER).length >= 3, `well #${a} water`);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      assert.ok(w.some((e) => e[0] === dx && e[1] === 0 && e[2] === dz && e[3] === B.SANDSTONE), `well #${a} ring at ${dx},${dz}`);
    }
  }
});

test('features: coral stays under water; plants are one block', () => {
  for (let a = 0; a < 200; a++) {
    for (const top of [189, 186, 170]) {
      const w = record('coral', a, { sea: 192, top, biome: BIOME.WARM_REEF });
      assert.ok(w.every((e) => top + 1 + e[1] < 192), `coral #${a} reaches the surface from ${top}`);
      assert.ok(w.every((e) => e[1] >= 0), `coral #${a} below the floor`);
    }
  }
  for (const n of ['grass', 'fern', 'shrub', 'dry_grass', 'reeds', 'deadbush', 'flower_r', 'flower_o', 'mushroom_t', 'mushroom_s']) {
    assert.deepEqual(record(n, 3).map((e) => e.slice(0, 3)), [[0, 0, 0]], n);
  }
});

test('decorRank: decoration never replaces terrain with a tree, and water only with roots or coral', () => {
  const beats = (a, b) => decorRank(a) > decorRank(b);
  assert.ok(beats(B.LEAVES, B.AIR) && beats(B.LEAVES, B.TALL_GRASS) && beats(B.LOG, B.LEAVES) && beats(B.REDWOOD_LOG, B.FERN));
  for (const t of [B.DIRT, B.GRASS, B.STONE, B.SAND, B.WATER, B.MUD, B.SKYGLASS_CRYSTAL]) {
    for (const d of [B.LOG, B.PINE_LOG, B.REDWOOD_LOG, B.MAPLE_LOG, B.LEAVES, B.MAPLE_LEAVES, B.GLOWCAP_CAP, B.TALL_GRASS, B.REEDS]) {
      assert.ok(!beats(d, t), `${BLOCKS[d].name} replaces ${BLOCKS[t].name}`);
    }
  }
  assert.ok(beats(B.MANGROVE_LOG, B.WATER) && beats(B.CORAL_ROSE, B.WATER) && beats(B.WATER, B.SAND));
  assert.ok(!beats(B.LEAVES, B.WATER) && !beats(B.TALL_GRASS, B.WATER));
  // A total order: distinct ids never tie.
  const ids = [0, 1, 2, 3, 4, 5, 6, 7, 9, 41, 47, ...Array.from({ length: 48 }, (_, i) => 16384 + i)];
  assert.equal(new Set(ids.map(decorRank)).size, ids.length);
});

// ---------- world level ----------

const SEED = 1;
const FOREST = [-46, 4]; // seed 1: Forest, Redwood Rainforest and Amber Woods nearby
// A Swamp chunk at seed 1 with a ruined tower anchored in it (found by scanning with World.anchorsOf).
const TOWER_PIN = [25, 25];
const AREA_KEYS = (cx, cz, r) => { const o = []; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) o.push([cx + dx, cz + dz]); return o; };

function snapshot(world, list) {
  const out = new Map();
  for (const [cx, cz] of list) {
    const c = world.getChunk(cx, cz);
    const a = new Uint16Array(CS * CS * WH);
    for (let i = 0; i < a.length; i++) a[i] = c.blocks.get(i);
    out.set(ckey(cx, cz), a);
  }
  return out;
}
function spiral(cx, cz, r) {
  const o = [[cx, cz]];
  for (let k = 1; k <= r; k++) {
    for (let x = -k; x <= k; x++) o.push([cx + x, cz - k]);
    for (let z = -k + 1; z <= k; z++) o.push([cx + k, cz + z]);
    for (let x = k - 1; x >= -k; x--) o.push([cx + x, cz + k]);
    for (let z = k - 1; z > -k; z--) o.push([cx - k, cz + z]);
  }
  return o;
}
// Populates the 5 x 5 chunks around (cx, cz) in the given order; `reload` chunks are then dropped and loaded again.
function populateIn(order, reload = [], gen) {
  const w = new World(SEED, {}, gen);
  for (const [x, z] of order) w.ensure(x, z, POPULATED);
  for (const [x, z] of reload) w.chunks.delete(ckey(x, z));
  for (const [x, z] of reload) w.ensure(x, z, POPULATED);
  return w;
}

for (const [label, centre] of [['forest', FOREST], ['structure', TOWER_PIN]]) {
  test(`border order: a 5 x 5 ${label} area decorates the same in three orders`, { timeout: 120000 }, () => {
    const [cx, cz] = centre;
    const area = AREA_KEYS(cx, cz, 2);
    const a = populateIn(area);
    const b = populateIn([...area].reverse().sort((p, q) => p[0] - q[0] || q[1] - p[1]));
    const s = populateIn(spiral(cx, cz, 2), [[cx, cz], [cx + 2, cz - 1], [cx - 1, cz + 1]]);
    const A = snapshot(a, area), Bs = snapshot(b, area), S = snapshot(s, area);
    let logs = 0;
    for (const [k, arr] of A) {
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== Bs.get(k)[i] || arr[i] !== S.get(k)[i]) {
          assert.fail(`chunk ${k} cell ${i}: ${arr[i]} / ${Bs.get(k)[i]} / ${S.get(k)[i]}`);
        }
        if (BLOCKS[arr[i]].sound === 'wood' && arr[i] !== B.GLOWCAP_CAP) logs++;
      }
    }
    assert.ok(logs > 100, `the area has trees (${logs} log blocks)`);
    if (label === 'structure') assert.ok([...A.values()].some((arr) => arr.includes(B.COBBLE)), 'the tower is there');
  });
}

test('decoration stays between y 1 and WH - 2, and trees that would not fit are skipped whole', () => {
  const w = new World(SEED, {}, { type: 'towering' });
  const ys = [];
  const orig = w.decor.bind(w);
  w.decor = (x, y, z, id, trunk, only) => { ys.push(y); return orig(x, y, z, id, trunk, only); };
  for (const [x, z] of AREA_KEYS(FOREST[0], FOREST[1], 1)) w.ensure(x, z, POPULATED);
  assert.ok(ys.length > 1000);
  assert.ok(ys.every((y) => y >= 1 && y <= WH - 2), `writes at ${Math.min(...ys)}..${Math.max(...ys)}`);

  // A forest floor just under the top of the world: no tree fits, so no log is written at all.
  const v = new World(SEED, {}, { type: 'standard' });
  for (const [x, z] of AREA_KEYS(FOREST[0], FOREST[1], 1)) v.generate(x, z);
  const c = v.getChunk(FOREST[0], FOREST[1]);
  c.surf = new Int16Array(CS * CS).fill(WH - 6);
  c.ground = new Uint16Array(CS * CS).fill(B.GRASS);
  c.biome = new Uint8Array(CS * CS).fill(BIOME.FOREST);
  for (let i = 0; i < CS * CS; i++) c.blocks.set(idx(i & 15, WH - 6, i >> 4), B.GRASS);
  v.populate(c);
  let logs = 0, high = 0;
  for (let i = 0; i < CS * CS; i++) for (let y = WH - 5; y < WH; y++) {
    const id = c.blocks.get(idx(i & 15, y, i >> 4));
    if (id === B.LOG || id === B.BIRCH_LOG) logs++;
    if (id !== B.AIR && y >= WH - 1) high++;
  }
  assert.equal(logs, 0, 'trunks of trees that do not fit');
  assert.equal(high, 0, 'blocks in the top layer');
});

function countIn(gen, list, ids) {
  const w = new World(SEED, {}, gen);
  for (const [x, z] of list) w.ensure(x, z, POPULATED);
  const n = new Map(ids.map((id) => [id, 0]));
  for (const [x, z] of list) {
    const c = w.getChunk(x, z);
    for (let i = 0; i < CS * CS * WH; i++) { const id = c.blocks.get(i); if (n.has(id)) n.set(id, n.get(id) + 1); }
  }
  return { n, w };
}

const LOGS = [B.LOG, B.BIRCH_LOG, B.PINE_LOG, B.REDWOOD_LOG, B.ACACIA_LOG, B.PALM_LOG, B.MANGROVE_LOG, B.MAPLE_LOG, B.PETRIFIED_LOG];

test('a 16 x 16 chunk area with forest has three kinds of log; treeDensity 0 has none', { timeout: 300000 }, () => {
  const list = [];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) list.push([FOREST[0] - 8 + x, FOREST[1] - 2 + z]);
  const on = countIn({ type: 'standard' }, list, LOGS).n;
  const kinds = LOGS.filter((id) => on.get(id) > 0);
  assert.ok(kinds.length >= 3, `log kinds: ${kinds.map((id) => BLOCKS[id].name).join(', ')}`);
  const off = countIn({ type: 'custom', treeDensity: 0 }, list, LOGS).n;
  assert.deepEqual(LOGS.filter((id) => off.get(id) > 0), []);
});

test('structures: false removes the tower', { timeout: 120000 }, () => {
  const list = AREA_KEYS(TOWER_PIN[0], TOWER_PIN[1], 1);
  const on = countIn({ type: 'standard' }, list, [B.COBBLE]);
  const anchors = (w) => w.anchorsOf(w.getChunk(...TOWER_PIN)).filter((a) => STRUCTURES.has(a.name)).map((a) => a.name);
  assert.ok(anchors(on.w).includes('tower'));
  assert.ok(on.n.get(B.COBBLE) > 20);
  const off = countIn({ type: 'custom', structures: false }, list, [B.COBBLE]);
  assert.deepEqual(anchors(off.w), []);
  assert.equal(off.n.get(B.COBBLE), 0);
});

test('a mod gen hook runs after decoration and sees the trees', () => {
  let seen = -1;
  const hook = (ctx) => {
    seen = 0;
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) for (let y = 1; y < WH; y++) {
      const id = ctx.getBlock(ctx.x0 + lx, y, ctx.z0 + lz);
      if (LOGS.includes(id)) seen++;
    }
  };
  GEN_HOOKS.push(hook);
  try {
    const w = new World(SEED, {}, { type: 'standard' });
    w.ensure(FOREST[0], FOREST[1], POPULATED);
  } finally { GEN_HOOKS.splice(GEN_HOOKS.indexOf(hook), 1); }
  assert.ok(seen > 10, `hook saw ${seen} log blocks`);
});

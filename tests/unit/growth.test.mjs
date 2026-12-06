// Saplings grow into their species' trees on random ticks: in light, on soil, with room for the
// trunk, never replacing blocks other than air and plants; random ticks reach 6 chunks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { WOODS } from '../../src/content.js';

// Flat world: grass at y 192, plants cleared around the sapling. Saplings stand at Y.
const Y = 193, X = 8, Z = 8;
function flatWorld() {
  const w = new World(5, {}, { type: 'flat' });
  w.ensure(0, 0, LIT);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) w.setBlock(x, Y, z, B.AIR);
  return w;
}
// A small seeded generator, so a failing run can be repeated.
function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Random ticks (0.05 s each) until the sapling cell changes or `max` ticks pass; returns the ticks taken.
function tickUntilGrown(w, sap, max, rnd) {
  for (let n = 1; n <= max; n++) {
    w.randomTicks(0.05, 0, 0, rnd);
    if (w.getBlock(X, Y, Z) !== sap) return n;
  }
  return Infinity;
}
const MAX = 60000; // ticks; the mean is about 5900 in good conditions

for (const wood of WOODS) {
  test(`the ${wood.name} sapling on soil under open sky grows into its tree`, () => {
    const w = flatWorld(), sap = B[`${wood.key}_SAPLING`];
    if (wood.key === 'MANGROVE') w.setBlock(X, Y - 1, Z, B.MUD);
    w.setBlock(X, Y, Z, sap);
    const n = tickUntilGrown(w, sap, MAX, mulberry(wood.key.length * 7919));
    assert.ok(n < MAX, `grew after ${n} ticks`);
    assert.equal(w.getBlock(X, Y, Z), B[wood.log], 'the trunk starts in the sapling\'s cell');
    let logs = 0, leaves = 0;
    for (let y = Y; y < Y + 32; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const id = w.getBlock(x, y, z);
      if (id === B[wood.log]) logs++;
      if (id === B[wood.leaves]) leaves++;
    }
    assert.ok(logs >= 4 && leaves >= 8, `${logs} logs, ${leaves} leaves`);
    if (wood.key === 'REDWOOD') {
      // One sapling: the single-trunk variant (nothing beside the trunk at its foot).
      for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]]) assert.equal(w.getBlock(X + dx, Y, Z + dz), B.AIR);
    }
    // The tree is an edit: saved with the world.
    assert.equal(w.mods.get('0,0').get((Y * 16 + Z) * 16 + X), B[wood.log]);
  });
}

test('a sapling in darkness (light 4) never grows', () => {
  const w = flatWorld();
  // A sealed stone room 11 x 11 x 12 inside, lit only by a torch 10 steps from the cell above the sapling.
  for (let y = Y; y <= Y + 12; y++) for (let z = 2; z <= 14; z++) for (let x = 2; x <= 14; x++) {
    const wall = x === 2 || x === 14 || z === 2 || z === 14 || y === Y + 12;
    if (wall) w.setBlock(x, y, z, B.STONE);
  }
  w.setBlock(3, Y, 4, B.TORCH);
  w.setBlock(X, Y, Z, B.OAK_SAPLING);
  const l = w.getLight(X, Y + 1, Z);
  assert.equal(l.sky, 0);
  assert.equal(l.block, 4);
  assert.equal(tickUntilGrown(w, B.OAK_SAPLING, MAX, mulberry(4)), Infinity);
});

test('a sapling under a stone ceiling 2 above stays a sapling', () => {
  const w = flatWorld();
  for (let z = Z - 3; z <= Z + 3; z++) for (let x = X - 3; x <= X + 3; x++) w.setBlock(x, Y + 2, z, B.STONE);
  w.setBlock(X, Y, Z, B.OAK_SAPLING);
  const l = w.getLight(X, Y + 1, Z);
  assert.ok(Math.max(l.sky, l.block) >= 9, 'light enough: only the room is missing');
  assert.equal(tickUntilGrown(w, B.OAK_SAPLING, MAX, mulberry(2)), Infinity);
  // Once the ceiling is gone it grows.
  for (let z = Z - 3; z <= Z + 3; z++) for (let x = X - 3; x <= X + 3; x++) w.setBlock(x, Y + 2, z, B.AIR);
  assert.ok(tickUntilGrown(w, B.OAK_SAPLING, MAX, mulberry(3)) < MAX);
});

test('growth never replaces a block that is not air or a plant', () => {
  const w = flatWorld();
  // Glass fills the space around the trunk's column, where the crown would go.
  for (let y = Y; y <= Y + 9; y++) for (let z = Z - 2; z <= Z + 2; z++) for (let x = X - 2; x <= X + 2; x++) {
    if (x !== X || z !== Z) w.setBlock(x, y, z, B.GLASS);
  }
  w.setBlock(X + 3, Y, Z, B.TALL_GRASS);
  w.setBlock(X, Y, Z, B.OAK_SAPLING);
  const read = () => { const o = []; for (let y = Y - 1; y <= Y + 12; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) o.push(w.getBlock(x, y, z)); return o; };
  const before = read();
  assert.ok(tickUntilGrown(w, B.OAK_SAPLING, MAX, mulberry(9)) < MAX);
  const after = read();
  let changed = 0;
  for (let i = 0; i < before.length; i++) {
    if (before[i] === after[i]) continue;
    changed++;
    const was = BLOCKS[before[i]];
    assert.ok(before[i] === B.AIR || (was.replaceable && was.shape === 'cross'), `replaced ${was.name}`);
    assert.ok(after[i] === B.LOG || after[i] === B.LEAVES, `wrote ${BLOCKS[after[i]].name}`);
  }
  assert.ok(changed >= 4, `${changed} cells grew`);
  assert.equal(w.getBlock(X, Y + 2, Z), B.LOG);
});

test('random ticks reach every lit chunk within 6 of the centre and none beyond', () => {
  const w = new World(5, {}, { type: 'flat' });
  const lit = [[0, 0], [6, 0], [-6, 6], [0, -6], [7, 0], [0, 7], [-7, -7], [6, -7]];
  for (const [cx, cz] of lit) w.ensure(cx, cz, LIT);
  const seen = new Set();
  const orig = w.randomTickChunk.bind(w);
  w.randomTickChunk = (c, rnd) => { seen.add(`${c.cx},${c.cz}`); return orig(c, rnd); };
  for (let i = 0; i < 20; i++) w.randomTicks(0.05, 0, 0, Math.random);
  assert.deepEqual([...seen].sort(), ['-6,6', '0,-6', '0,0', '6,0']);
  // Only lit chunks tick: generated and populated neighbours do not.
  assert.ok(w.chunks.size > 4);
  // The game ticks every 0.05 s: a 0.02 s frame alone does not tick, the third one does.
  const v = new World(5, {}, { type: 'flat' });
  v.ensure(0, 0, LIT);
  let calls = 0;
  v.randomTickChunk = () => { calls++; };
  v.randomTicks(0.02, 0, 0); v.randomTicks(0.02, 0, 0);
  assert.equal(calls, 0);
  v.randomTicks(0.02, 0, 0);
  assert.equal(calls, 1);
});

test('Hanging Vines hang from leaves or rock (and vines) and fall when what holds them goes', () => {
  const w = flatWorld();
  w.setBlock(X, Y + 5, Z, B.LEAVES);
  w.setBlock(X, Y + 4, Z, B.VINE_TUFT);
  w.setBlock(X, Y + 3, Z, B.VINE_TUFT);
  w.setBlock(X + 2, Y + 5, Z, B.STONE);
  w.setBlock(X + 2, Y + 4, Z, B.VINE_TUFT);
  const broken = [];
  w.onBlockBroken = (x, y, z, id) => broken.push(id);
  for (let i = 0; i < 10; i++) w.tick(0.05);
  assert.equal(w.getBlock(X, Y + 3, Z), B.VINE_TUFT, 'vines hold on: no ground under them is needed');
  assert.equal(w.getBlock(X + 2, Y + 4, Z), B.VINE_TUFT);
  w.setBlock(X, Y + 5, Z, B.AIR);
  for (let i = 0; i < 10; i++) w.tick(0.05);
  assert.equal(w.getBlock(X, Y + 4, Z), B.AIR);
  assert.equal(w.getBlock(X, Y + 3, Z), B.AIR, 'the vine below falls with it');
  assert.deepEqual(broken, [B.VINE_TUFT, B.VINE_TUFT]);
  w.setBlock(X + 2, Y + 5, Z, B.AIR);
  for (let i = 0; i < 4; i++) w.tick(0.05);
  assert.equal(w.getBlock(X + 2, Y + 4, Z), B.AIR);
});

test('sapling stages survive a save', () => {
  const w = flatWorld();
  w.setBlock(X, Y, Z, B.OAK_SAPLING);
  const always = () => 0;     // every random tick that reaches the sapling advances it
  w.tickSapling(X, Y, Z, 'OAK', always);
  w.tickSapling(X, Y, Z, 'OAK', always);
  assert.deepEqual(w.serializeGrowth(), { [`${X},${Y},${Z}`]: 2 });
  // A world built from the saved edits and growth: one more advance grows the tree.
  const saved = JSON.parse(JSON.stringify({ mods: w.serializeMods(), growth: w.serializeGrowth() }));
  const v = new World(5, saved.mods, { type: 'flat' });
  v.loadGrowth(saved.growth);
  v.ensure(0, 0, LIT);
  assert.equal(v.getBlock(X, Y, Z), B.OAK_SAPLING);
  v.tickSapling(X, Y, Z, 'OAK', always);
  assert.equal(v.getBlock(X, Y, Z), B.LOG, 'the third advance grew the tree');
  // Without the saved stage the same advance only moves it to stage 1.
  const u = new World(5, saved.mods, { type: 'flat' });
  u.ensure(0, 0, LIT);
  u.tickSapling(X, Y, Z, 'OAK', always);
  assert.equal(u.getBlock(X, Y, Z), B.OAK_SAPLING);
  // Entries that are not a sapling's, or whose stage is not 1 or 2, are dropped; older saves have none.
  const bad = new World(5, saved.mods, { type: 'flat' });
  bad.loadGrowth({
    [`${X + 1},${Y},${Z}`]: 1, [`${X},${Y - 1},${Z}`]: 1, // cells that hold no sapling
    [`${X},${Y},${Z}`]: 0, 'nonsense': 1, '1,2': 1,
  });
  bad.loadGrowth({ [`${X},${Y},${Z}`]: 3 });
  bad.loadGrowth({ [`${X},${Y},${Z}`]: 'x' });
  bad.loadGrowth({ [`${X},${Y},${Z}`]: 1.5 });
  bad.loadGrowth(undefined);
  bad.loadGrowth(null);
  bad.loadGrowth('growth');
  assert.equal(bad.saplingStages.size, 0);
  bad.loadGrowth({ [`${X},${Y},${Z}`]: 2 });
  assert.deepEqual(bad.serializeGrowth(), { [`${X},${Y},${Z}`]: 2 });
});

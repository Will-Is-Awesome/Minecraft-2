// Buckets: scooping only sources (Review Focus 4: never from a flowing block, never through a
// block), pouring a source where a block would go, fluids that never delete each other, and the
// bucket items and what `returns` gives back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, isWater, isLava, waterLevel, lavaLevel } from '../../src/blocks.js';
import { I, ITEMS, Inventory, stackLimit } from '../../src/items.js';
import { raycastSource } from '../../src/physics.js';
import { scoop, pour } from '../../src/buckets.js';

// Flat world: grass at G = 192, cleared above. Things stand on the grass at Y.
const G = 192, Y = 193;
function flatWorld() {
  const w = new World(5, {}, { type: 'flat' });
  w.ensure(0, 0, LIT);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) w.setBlock(x, Y, z, B.AIR);
  settle(w);
  return w;
}
function settle(w, max = 60) {
  let t = 0;
  while ((w.lavaQueue.size || w.waterQueue.size) && t < max) { w.tick(0.05); t += 0.05; }
  return t;
}
const snap = (w) => {
  const out = new Uint16Array(16 * 16 * 3);
  let i = 0;
  for (let y = G; y <= Y + 1; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) out[i++] = w.getBlock(x, y, z);
  return Buffer.from(out.buffer);
};
const DOWN = [0, -1, 0], WEST = [-1, 0, 0];
// A ray cast hit on the top of the block at x, G, z.
const top = (w, x, z) => ({ hit: [x, G, z], normal: [0, 1, 0], id: w.getBlock(x, G, z) });

test('the bucket items', () => {
  assert.deepEqual([I.BUCKET, I.WATER_BUCKET, I.LAVA_BUCKET], [363, 364, 365]);
  assert.equal(ITEMS[I.BUCKET].name, 'Iron Bucket');
  assert.equal(ITEMS[I.WATER_BUCKET].name, 'Water Bucket');
  assert.equal(ITEMS[I.LAVA_BUCKET].name, 'Lava Bucket');
  assert.equal(ITEMS[I.BUCKET].scoops, true);
  assert.equal(ITEMS[I.WATER_BUCKET].pours, B.WATER);
  assert.equal(ITEMS[I.LAVA_BUCKET].pours, B.LAVA);
  assert.equal(ITEMS[I.WATER_BUCKET].returns, I.BUCKET);
  assert.equal(ITEMS[I.LAVA_BUCKET].returns, I.BUCKET);
  assert.deepEqual([I.BUCKET, I.WATER_BUCKET, I.LAVA_BUCKET].map(stackLimit), [16, 1, 1]);
});

for (const [name, fluid, filled, reach] of [['water', B.WATER, I.WATER_BUCKET, 7], ['lava', B.LAVA, I.LAVA_BUCKET, 3]]) {
  test(`a source is scooped and a flowing block is not (${name})`, () => {
    const pool = () => {
      const w = flatWorld();
      w.setBlock(8, Y, 8, fluid);
      settle(w);
      const level = fluid === B.WATER ? waterLevel : lavaLevel;
      assert.ok(level(w.getBlock(9, Y, 8)) > 0 && level(w.getBlock(8 + reach, Y, 8)) > 0, 'the source has its flow');
      return w;
    };
    // Straight down at the source.
    let w = pool();
    const got = scoop(w, [8.5, Y + 3, 8.5], DOWN, 6);
    assert.deepEqual(got, { x: 8, y: Y, z: 8, filled });
    assert.equal(w.getBlock(8, Y, 8), B.AIR);
    // Straight down at flowing fluid only: nothing.
    w = pool();
    let before = snap(w);
    assert.equal(raycastSource(w, [10.5, Y + 3, 8.5], DOWN, 6), null);
    assert.equal(scoop(w, [10.5, Y + 3, 8.5], DOWN, 6), null);
    assert.ok(snap(w).equals(before), 'no block changed');
    // Through flowing fluid, sideways, at the source behind it.
    const from = [8 + Math.min(reach, 3) + 0.5, Y + 0.5, 8.5];
    assert.deepEqual(scoop(w, from, WEST, 6), { x: 8, y: Y, z: 8, filled });
    // A stone block in front of the source: nothing.
    w = pool();
    w.setBlock(9, Y, 8, B.STONE);
    before = snap(w);
    assert.equal(scoop(w, from, WEST, 6), null);
    assert.ok(snap(w).equals(before), 'no block changed');
    // Out of reach: nothing.
    assert.equal(scoop(w, [8.5, Y + 8, 8.5], DOWN, 6), null);
  });
}

test('pouring makes a source', () => {
  const w = flatWorld();
  w.setBlock(3, G, 3, B.STONE);
  assert.deepEqual(pour(w, top(w, 3, 3), B.WATER), [3, Y, 3]);
  assert.equal(w.getBlock(3, Y, 3), B.WATER);
  settle(w);
  // Into flowing water: a source.
  assert.ok(isWater(w.getBlock(5, Y, 3)) && w.getBlock(5, Y, 3) !== B.WATER);
  assert.deepEqual(pour(w, top(w, 5, 3), B.WATER), [5, Y, 3]);
  assert.equal(w.getBlock(5, Y, 3), B.WATER);
  // Onto tall grass: the grass is reported once and replaced.
  w.setBlock(12, Y, 12, B.TALL_GRASS);
  const broken = [];
  w.onBlockBroken = (x, y, z, id) => broken.push([x, y, z, id]);
  assert.deepEqual(pour(w, { hit: [12, Y, 12], normal: [0, 1, 0], id: B.TALL_GRASS }, B.WATER), [12, Y, 12]);
  assert.deepEqual(broken, [[12, Y, 12, B.TALL_GRASS]]);
  assert.equal(w.getBlock(12, Y, 12), B.WATER);
  // Lava burns a plant: nothing reported.
  const w2 = flatWorld();
  w2.setBlock(12, Y, 12, B.TALL_GRASS);
  const broken2 = [];
  w2.onBlockBroken = (x, y, z, id) => broken2.push([x, y, z, id]);
  assert.deepEqual(pour(w2, { hit: [12, Y, 12], normal: [0, 1, 0], id: B.TALL_GRASS }, B.LAVA), [12, Y, 12]);
  assert.equal(w2.getBlock(12, Y, 12), B.LAVA);
  assert.deepEqual(broken2, []);
  // Lava into flowing lava: a source.
  settle(w2);
  assert.ok(isLava(w2.getBlock(13, Y, 12)) && w2.getBlock(13, Y, 12) !== B.LAVA);
  assert.deepEqual(pour(w2, top(w2, 13, 12), B.LAVA), [13, Y, 12]);
  assert.equal(w2.getBlock(13, Y, 12), B.LAVA);
  // Against a solid block in the way, or with no hit: nothing.
  w2.setBlock(2, Y, 2, B.STONE);
  assert.equal(pour(w2, top(w2, 2, 2), B.WATER), null);
  assert.equal(w2.getBlock(2, Y, 2), B.STONE);
  assert.equal(pour(w2, null, B.WATER), null);
  assert.equal(pour(w2, top(w2, 4, 4), B.STONE), null);
});

// A one-cell pit at x, G, z holding a source of `fluid` that cannot spread.
function pit(w, x, z, fluid) {
  w.setBlock(x, G, z, fluid);
  settle(w);
  assert.equal(w.getBlock(x, G, z), fluid);
}

test('fluids do not delete each other', () => {
  const w = flatWorld();
  // A water source and its flow; a lava source and its flow.
  w.setBlock(3, Y, 3, B.WATER);
  w.setBlock(12, Y, 12, B.LAVA);
  settle(w);
  w.setBlock(3, G, 3, B.STONE); w.setBlock(4, G, 3, B.STONE); w.setBlock(12, G, 12, B.STONE); w.setBlock(13, G, 12, B.STONE);
  settle(w);
  const before = snap(w);
  // Water into a lava source and into flowing lava; lava into a water source and into flowing water.
  assert.equal(pour(w, top(w, 12, 12), B.WATER), null);
  assert.equal(pour(w, top(w, 13, 12), B.WATER), null);
  assert.equal(pour(w, top(w, 3, 3), B.LAVA), null);
  assert.equal(pour(w, top(w, 4, 3), B.LAVA), null);
  assert.ok(snap(w).equals(before), 'nothing changed');
  // Lava poured beside (above) water hardens by the existing rule.
  const w2 = flatWorld();
  pit(w2, 3, 3, B.WATER);
  w2.setBlock(2, Y, 3, B.STONE);
  assert.deepEqual(pour(w2, { hit: [2, Y, 3], normal: [1, 0, 0], id: B.STONE }, B.LAVA), [3, Y, 3]);
  settle(w2);
  assert.equal(w2.getBlock(3, Y, 3), B.EMBERGLASS);
  assert.equal(w2.getBlock(3, G, 3), B.WATER, 'the water stays');
  // Water poured beside a lava source hardens it the same way.
  const w3 = flatWorld();
  pit(w3, 3, 3, B.LAVA);
  w3.setBlock(2, Y, 3, B.STONE);
  assert.deepEqual(pour(w3, { hit: [2, Y, 3], normal: [1, 0, 0], id: B.STONE }, B.WATER), [3, Y, 3]);
  settle(w3);
  assert.equal(w3.getBlock(3, G, 3), B.EMBERGLASS);
  assert.ok(isWater(w3.getBlock(3, Y, 3)));
});

test('pouring into a source of the same fluid does nothing', () => {
  for (const fluid of [B.WATER, B.LAVA]) {
    const w = flatWorld();
    pit(w, 3, 3, fluid);
    const before = snap(w);
    // Aimed at the side of the pit, so the cell is the source itself.
    assert.equal(pour(w, { hit: [2, G, 3], normal: [1, 0, 0], id: B.GRASS }, fluid), null);
    assert.ok(snap(w).equals(before));
  }
});

test('a scooped source\'s neighbours settle', () => {
  for (const fluid of [B.WATER, B.LAVA]) {
    const w = flatWorld();
    w.setBlock(8, Y, 8, fluid);
    settle(w);
    assert.ok(scoop(w, [8.5, Y + 3, 8.5], DOWN, 6));
    settle(w);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) assert.equal(w.getBlock(x, Y, z), B.AIR, `${x},${z}`);
  }
});

test('useUp gives back a full bucket\'s empty one; a block id comes back as that block; an unknown id or a block used gives nothing', () => {
  const inv = new Inventory();
  inv.slots[0] = { id: I.WATER_BUCKET, count: 1 };
  assert.equal(inv.useUp(0), null);
  assert.deepEqual(inv.slots[0], { id: I.BUCKET, count: 1 });
  const soup = ITEMS[I.TOMATO_SOUP], was = soup.returns;
  try {
    soup.returns = B.DIRT;
    inv.slots[1] = { id: I.TOMATO_SOUP, count: 1 };
    assert.equal(inv.useUp(1), null);
    assert.deepEqual(inv.slots[1], { id: B.DIRT, count: 1 });
    soup.returns = 1023; // no such item
    inv.slots[2] = { id: I.TOMATO_SOUP, count: 2 };
    assert.equal(inv.useUp(2), null);
    assert.deepEqual(inv.slots[2], { id: I.TOMATO_SOUP, count: 1 });
    assert.equal(inv.useUp(2), null);
    assert.equal(inv.slots[2], null);
  } finally { soup.returns = was; }
  inv.slots[3] = { id: B.DIRT, count: 2 };
  assert.equal(inv.useUp(3), null);
  assert.deepEqual(inv.slots[3], { id: B.DIRT, count: 1 });
});

// Farming: hoeing grass and dirt into farmland, farmland wet near water, crops that grow in light
// on farmland, what crops drop, and crops that pop off when their farmland goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS, blockDrops, flowId, wallTorchFacing, refreshBlockTables } from '../../src/blocks.js';
import { I, pickItem } from '../../src/items.js';
import { CROPS } from '../../src/content.js';
import { scoop, pour } from '../../src/buckets.js';
import {
  WET_RANGE, CROP_LIGHT, CROP_CHANCE_WET, CROP_CHANCE_DRY, TRAMPLE_FALL, isFarmland, isWet, tillAt, TILL_THROUGH, tickFarmland, tickCrop, trample,
} from '../../src/farming.js';

// Flat world: grass at y 192 (G), plants cleared above it. Everything happens inside chunk 0, 0.
const G = 192, Y = 193, X = 8, Z = 8;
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
const broken = (w) => { const out = []; w.onBlockBroken = (x, y, z, id) => out.push([x, y, z, id]); return out; };
const ticks = (w, n) => { for (let i = 0; i < n; i++) w.tick(0.05); };

test('the constants are as planned', () => {
  assert.deepEqual([WET_RANGE, CROP_LIGHT, CROP_CHANCE_WET, CROP_CHANCE_DRY, TRAMPLE_FALL], [4, 9, 0.6, 0.2, 1.1]);
  assert.ok(isFarmland(B.FARMLAND) && isFarmland(B.FARMLAND_WET));
  assert.ok(!isFarmland(B.DIRT) && !isFarmland(B.GRASS) && !isFarmland(B.AIR));
  const f = BLOCKS[B.FARMLAND], fw = BLOCKS[B.FARMLAND_WET];
  assert.deepEqual([f.shape, f.hardness, f.tool, f.sound, f.drop, f.creative, f.side, f.bottom], ['cube', 0.6, 'shovel', 'dirt', B.DIRT, false, BLOCKS[B.DIRT].side, BLOCKS[B.DIRT].bottom]);
  assert.equal(fw.wet, true);
  assert.notEqual(f.top, fw.top);
  const p = BLOCKS[B.PUMPKIN];
  assert.deepEqual([p.shape, p.hardness, p.tool, p.sound, p.category, p.drop], ['cube', 1, 'axe', 'wood', 'plants', undefined]);
  assert.notEqual(p.top, p.side);
  for (const c of CROPS) {
    for (let s = 0; s < c.stages; s++) {
      const b = BLOCKS[B[`${c.block}_${s}`]];
      assert.deepEqual([b.shape, b.replaceable, b.creative, b.crop.key, b.crop.stage], ['cross', false, false, c.key, s], `${c.block}_${s}`);
    }
    if (c.wild !== 'PUMPKIN') assert.deepEqual([BLOCKS[B[c.wild]].shape, BLOCKS[B[c.wild]].category], ['cross', 'plants'], c.wild);
  }
  assert.equal(BLOCKS[B.WHEAT_CROP_3].crop.next, null);
  assert.equal(BLOCKS[B.PUMPKIN_VINE_2].crop.next, B.PUMPKIN);
  assert.equal(BLOCKS[B.WHEAT_CROP_1].crop.next, B.WHEAT_CROP_2);
});

test('a hoe target becomes farmland', () => {
  const w = flatWorld();
  assert.equal(w.getBlock(X, G, Z), B.GRASS);
  assert.equal(tillAt(w, X, G, Z), true);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
  w.setBlock(X + 1, G, Z, B.DIRT);
  assert.equal(tillAt(w, X + 1, G, Z), true);
  assert.equal(w.getBlock(X + 1, G, Z), B.FARMLAND);
  for (const id of [B.STONE, B.SAND, B.COARSE_DIRT]) {
    w.setBlock(X + 2, G, Z, id);
    assert.equal(tillAt(w, X + 2, G, Z), false, BLOCKS[id].name);
    assert.equal(w.getBlock(X + 2, G, Z), id);
  }
  // Farmland is not tilled again.
  assert.equal(tillAt(w, X, G, Z), false);
  // A block on top stops it.
  w.setBlock(X + 3, Y, Z, B.STONE);
  assert.equal(tillAt(w, X + 3, G, Z), false);
  assert.equal(w.getBlock(X + 3, G, Z), B.GRASS);
  // A plant on top is removed first, once, for its drops.
  const out = broken(w);
  w.setBlock(X + 4, Y, Z, B.TALL_GRASS);
  assert.equal(tillAt(w, X + 4, G, Z), true);
  assert.equal(w.getBlock(X + 4, Y, Z), B.AIR);
  assert.equal(w.getBlock(X + 4, G, Z), B.FARMLAND);
  assert.deepEqual(out, [[X + 4, Y, Z, B.TALL_GRASS]]);
  // Water on top is not a plant: it stays, and the soil is not tilled.
  w.setBlock(X + 5, Y, Z, B.WATER);
  assert.equal(tillAt(w, X + 5, G, Z), false);
  assert.equal(w.getBlock(X + 5, Y, Z), B.WATER);
});

test('a hoe tills through tall grass, flowers and wild crops only', () => {
  const w = flatWorld();
  const through = [B.TALL_GRASS, B.FERN, B.TALL_FERN, B.DRY_GRASS, B.FLOWER_RED, B.FLOWER_PINK, B.CACTUS_FLOWER, B.WILD_WHEAT, B.WILD_FLAX];
  const stays = [B.OAK_SAPLING, B.REDWOOD_SAPLING, B.MUSHROOM_TAN, B.SHRUB, B.DEAD_BUSH, B.REEDS, B.WHEAT_CROP_0, B.TORCH];
  for (const id of through) assert.ok(TILL_THROUGH.has(id), BLOCKS[id].name);
  for (const id of stays) assert.ok(!TILL_THROUGH.has(id), BLOCKS[id].name);
  // A sapling stays where it is, and the grass under it is not tilled.
  const out = broken(w);
  w.setBlock(X, Y, Z, B.OAK_SAPLING);
  assert.equal(tillAt(w, X, G, Z), false);
  assert.equal(w.getBlock(X, Y, Z), B.OAK_SAPLING);
  assert.equal(w.getBlock(X, G, Z), B.GRASS);
  // Tall grass goes, once, and the soil is tilled.
  w.setBlock(X + 1, Y, Z, B.TALL_GRASS);
  assert.equal(tillAt(w, X + 1, G, Z), true);
  assert.equal(w.getBlock(X + 1, Y, Z), B.AIR);
  assert.equal(w.getBlock(X + 1, G, Z), B.FARMLAND);
  assert.deepEqual(out, [[X + 1, Y, Z, B.TALL_GRASS]]);
});

test('a hoe clears a mod\'s plant', () => {
  const was = [BLOCKS[200], BLOCKS[201]];
  try {
    BLOCKS[200] = { ...BLOCKS[B.TALL_GRASS], name: 'Mod Grass', mod: 'test' };
    BLOCKS[201] = { ...BLOCKS[B.STONE], mod: 'test' };
    refreshBlockTables();
    const w = flatWorld();
    const out = broken(w);
    w.setBlock(X, Y, Z, 200);
    assert.equal(tillAt(w, X, G, Z), true);
    assert.equal(w.getBlock(X, Y, Z), B.AIR);
    assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
    assert.deepEqual(out, [[X, Y, Z, 200]]);
    w.setBlock(X + 1, Y, Z, 201);
    assert.equal(tillAt(w, X + 1, G, Z), false);
    assert.equal(w.getBlock(X + 1, Y, Z), 201);
    assert.equal(w.getBlock(X + 1, G, Z), B.GRASS);
  } finally {
    [BLOCKS[200], BLOCKS[201]] = was;
    refreshBlockTables();
  }
});

test('water within 4 blocks wets farmland', () => {
  const at = (setup) => {
    const w = flatWorld();
    setup(w);
    tillAt(w, X, G, Z);
    return w.getBlock(X, G, Z);
  };
  assert.equal(at((w) => w.setBlock(X + 4, G, Z, B.WATER)), B.FARMLAND_WET);
  assert.equal(at((w) => w.setBlock(X - 4, G, Z + 4, B.WATER)), B.FARMLAND_WET, 'the corner of the square');
  assert.equal(at((w) => w.setBlock(X + 5, G, Z, B.WATER)), B.FARMLAND);
  assert.equal(at((w) => w.setBlock(X, G, Z - 5, B.WATER)), B.FARMLAND);
  assert.equal(at((w) => w.setBlock(X + 2, G, Z, flowId(3))), B.FARMLAND_WET, 'flowing water counts');
  assert.equal(at((w) => w.setBlock(X + 1, Y, Z, B.WATER)), B.FARMLAND_WET, 'water one block up counts');
  assert.equal(at((w) => w.setBlock(X + 1, Y + 1, Z, B.WATER)), B.FARMLAND, 'two blocks up does not');
  assert.equal(at((w) => w.setBlock(X + 1, G - 1, Z, B.WATER)), B.FARMLAND, 'below does not');
  // Wetness follows the water on the farmland's random ticks.
  const w = flatWorld();
  w.setBlock(X + 3, G, Z, B.WATER);
  tillAt(w, X, G, Z);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND_WET);
  assert.ok(isWet(w, X, G, Z));
  w.setBlock(X + 3, G, Z, B.DIRT);
  tickFarmland(w, X, G, Z);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
  w.setBlock(X + 3, G, Z, B.WATER);
  tickFarmland(w, X, G, Z);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND_WET);
  // The random tick on farmland is tickFarmland.
  w.setBlock(X + 3, G, Z, B.DIRT);
  BLOCKS[B.FARMLAND_WET].onRandomTick(w, X, G, Z, () => 0);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
});

test('a crop advances on wet farmland faster than on dry', () => {
  // Wheat at X on wet farmland (water beside it), at X + 6 on dry farmland (water 6 away).
  const w = flatWorld();
  w.setBlock(X - 1, G, Z, B.WATER);
  w.setBlock(X, G, Z, B.FARMLAND_WET);
  w.setBlock(X + 6, G, Z, B.FARMLAND);
  const plant = () => { w.setBlock(X, Y, Z, B.WHEAT_CROP_0); w.setBlock(X + 6, Y, Z, B.WHEAT_CROP_0); };
  const tickBoth = (rnd) => { tickCrop(w, X, Y, Z, rnd); tickCrop(w, X + 6, Y, Z, rnd); return [w.getBlock(X, Y, Z), w.getBlock(X + 6, Y, Z)]; };
  plant();
  assert.deepEqual(tickBoth(() => 0.5), [B.WHEAT_CROP_1, B.WHEAT_CROP_0]);
  plant();
  assert.deepEqual(tickBoth(() => 0.1), [B.WHEAT_CROP_1, B.WHEAT_CROP_1]);
  // A stone roof over most of the chunk: light 8 in the crop's cell (sky light from 7 blocks away).
  const v = flatWorld();
  v.setBlock(X, G, Z, B.FARMLAND_WET);
  v.setBlock(X, Y, Z, B.WHEAT_CROP_0);
  for (let z = 0; z < 16; z++) for (let x = 0; x <= 14; x++) v.setBlock(x, Y + 1, z, B.STONE);
  const l = v.getLight(X, Y, Z);
  assert.deepEqual([l.sky, l.block], [8, 0]);
  tickCrop(v, X, Y, Z, () => 0.1);
  assert.equal(v.getBlock(X, Y, Z), B.WHEAT_CROP_0, 'light 8: no growth');
  // A torch beside it lights it enough (block light 13).
  v.setBlock(X - 1, Y, Z, B.TORCH);
  assert.ok(v.getLight(X, Y, Z).block >= CROP_LIGHT);
  tickCrop(v, X, Y, Z, () => 0.1);
  assert.equal(v.getBlock(X, Y, Z), B.WHEAT_CROP_1);
  // Without farmland below it does not grow (it would pop off on the next fall update).
  const u = flatWorld();
  u.setBlock(X, Y, Z, B.WHEAT_CROP_0);
  tickCrop(u, X, Y, Z, () => 0);
  assert.equal(u.getBlock(X, Y, Z), B.WHEAT_CROP_0);
});

test('every crop reaches its last stage and stops', () => {
  for (const c of CROPS) {
    const w = flatWorld();
    w.setBlock(X, G, Z, B.FARMLAND);
    w.setBlock(X, Y, Z, B[`${c.block}_0`]);
    for (let i = 0; i < 3; i++) BLOCKS[w.getBlock(X, Y, Z)].onRandomTick(w, X, Y, Z, () => 0);
    const last = c.key === 'PUMPKIN' ? B.PUMPKIN : B[`${c.block}_3`];
    assert.equal(w.getBlock(X, Y, Z), last, c.key);
    const tick = BLOCKS[last].onRandomTick;
    if (tick) tick(w, X, Y, Z, () => 0);
    tickCrop(w, X, Y, Z, () => 0);
    assert.equal(w.getBlock(X, Y, Z), last, `${c.key}: a fourth tick changes nothing`);
  }
});

test('crops grow through random ticks', () => {
  const w = flatWorld();
  w.setBlock(X, G, Z, B.WATER);
  const cells = [];
  for (const dz of [-2, -1, 1, 2]) for (const dx of [-2, -1, 1, 2]) {
    w.setBlock(X + dx, G, Z + dz, B.FARMLAND_WET);
    w.setBlock(X + dx, Y, Z + dz, B.WHEAT_CROP_0);
    cells.push([X + dx, Y, Z + dz]);
  }
  const rnd = mulberry(17);
  let n = 0;
  const ripe = () => cells.every(([x, y, z]) => w.getBlock(x, y, z) === B.WHEAT_CROP_3);
  while (n < 60000 && !ripe()) { w.randomTicks(0.05, 0, 0, rnd); n++; }
  assert.ok(ripe(), `all 16 ripe after ${n} ticks`);
  assert.equal(w.getBlock(X + 1, G, Z + 1), B.FARMLAND_WET, 'the farmland stayed wet');
});

test('drops', () => {
  const both = (id) => [blockDrops(id, () => 0), blockDrops(id, () => 0.999)];
  const ripe = {
    WHEAT: [[[I.WHEAT, 1], [I.WHEAT_SEEDS, 1]], [[I.WHEAT, 1], [I.WHEAT_SEEDS, 3]]],
    CARROT: [[[I.CARROT, 2]], [[I.CARROT, 4]]],
    POTATO: [[[I.POTATO, 2]], [[I.POTATO, 4]]],
    TOMATO: [[[I.TOMATO, 2], [I.TOMATO_SEEDS, 1]], [[I.TOMATO, 3], [I.TOMATO_SEEDS, 2]]],
    FLAX: [[[I.FLAX_FIBRE, 1], [I.FLAX_SEEDS, 1]], [[I.FLAX_FIBRE, 2], [I.FLAX_SEEDS, 3]]],
    PUMPKIN: [[[B.PUMPKIN, 1]], [[B.PUMPKIN, 1]]],
  };
  const young = { WHEAT: I.WHEAT_SEEDS, CARROT: I.CARROT, POTATO: I.POTATO, TOMATO: I.TOMATO_SEEDS, FLAX: I.FLAX_SEEDS, PUMPKIN: I.PUMPKIN_SEEDS };
  const wild = {
    WHEAT: [[[I.WHEAT_SEEDS, 1]], [[I.WHEAT_SEEDS, 2]]],
    CARROT: [[[I.CARROT, 1]], [[I.CARROT, 2]]],
    POTATO: [[[I.POTATO, 1]], [[I.POTATO, 2]]],
    TOMATO: [[[I.TOMATO, 1], [I.TOMATO_SEEDS, 1]], [[I.TOMATO, 1], [I.TOMATO_SEEDS, 2]]],
    FLAX: [[[I.FLAX_SEEDS, 1]], [[I.FLAX_SEEDS, 2]]],
    PUMPKIN: [[[B.PUMPKIN, 1]], [[B.PUMPKIN, 1]]],
  };
  for (const c of CROPS) {
    const last = c.key === 'PUMPKIN' ? B.PUMPKIN : B[`${c.block}_3`];
    assert.deepEqual(both(last), ripe[c.key], `${c.key} ripe`);
    for (let s = 0; s < 3; s++) {                      // stages 0..2: the four-stage crops' young ones, and all three vines
      assert.deepEqual(both(B[`${c.block}_${s}`]), [[[young[c.key], 1]], [[young[c.key], 1]]], `${c.block}_${s}`);
    }
    assert.deepEqual(both(B[c.wild]), wild[c.key], c.wild);
  }
  // Tall grass now and then gives a wheat seed.
  assert.deepEqual(blockDrops(B.TALL_GRASS, () => 0.11), [[I.WHEAT_SEEDS, 1]]);
  assert.deepEqual(blockDrops(B.TALL_GRASS, () => 0.12), []);
  // A roll that comes to 0 is left out.
  const was = BLOCKS[B.DRY_GRASS];
  try {
    BLOCKS[B.DRY_GRASS] = { ...was, drop: { rolls: [[I.WHEAT, 0, 2], [I.WHEAT_SEEDS, 1, 1, 0.5]] } };
    assert.deepEqual(blockDrops(B.DRY_GRASS, () => 0), [[I.WHEAT_SEEDS, 1]]);
    assert.deepEqual(blockDrops(B.DRY_GRASS, () => 0.999), [[I.WHEAT, 2]]);
  } finally {
    BLOCKS[B.DRY_GRASS] = was;
  }
});

test('a crop whose farmland goes pops off once', () => {
  const setup = () => {
    const w = flatWorld();
    w.setBlock(X, G, Z, B.FARMLAND);
    w.setBlock(X, Y, Z, B.WHEAT_CROP_3);
    ticks(w, 4);
    return w;
  };
  // (a) Jumped on.
  let w = setup();
  let out = broken(w);
  assert.equal(trample(w, X, G, Z, 1.26), true);
  ticks(w, 1);
  assert.equal(w.getBlock(X, G, Z), B.DIRT);
  assert.equal(w.getBlock(X, Y, Z), B.AIR);
  assert.deepEqual(out, [[X, Y, Z, B.WHEAT_CROP_3]]);
  ticks(w, 6);
  assert.equal(out.length, 1, 'once');
  // (b) Dug out from under it, (c) replaced.
  for (const id of [B.AIR, B.STONE]) {
    w = setup();
    out = broken(w);
    w.setBlock(X, G, Z, id);
    ticks(w, 6);
    assert.equal(w.getBlock(X, Y, Z), B.AIR, BLOCKS[id].name);
    assert.deepEqual(out, [[X, Y, Z, B.WHEAT_CROP_3]], BLOCKS[id].name);
  }
  // Wet farmland swapped for dry keeps it.
  w = setup();
  out = broken(w);
  w.setBlock(X, G, Z, B.FARMLAND_WET);
  ticks(w, 6);
  assert.equal(w.getBlock(X, Y, Z), B.WHEAT_CROP_3);
  assert.deepEqual(out, []);
  // Stepping down one block (a fall of 1.0) does not trample.
  w = setup();
  out = broken(w);
  assert.equal(trample(w, X, G, Z, 1.0), false);
  assert.equal(trample(w, X, G, Z, TRAMPLE_FALL), false);
  ticks(w, 6);
  assert.deepEqual([w.getBlock(X, G, Z), w.getBlock(X, Y, Z), out.length], [B.FARMLAND, B.WHEAT_CROP_3, 0]);
  // Only farmland is trampled.
  assert.equal(trample(w, X + 1, G, Z, 5), false);
  assert.equal(w.getBlock(X + 1, G, Z), B.GRASS);
});

test('a crop cannot stand on dirt', () => {
  const w = flatWorld();
  const out = broken(w);
  w.setBlock(X, Y, Z, B.CARROT_CROP_1);
  w.setBlock(X + 1, G, Z, B.DIRT);
  w.setBlock(X + 1, Y, Z, B.PUMPKIN_VINE_0);
  ticks(w, 2);
  assert.equal(w.getBlock(X, Y, Z), B.AIR);
  assert.equal(w.getBlock(X + 1, Y, Z), B.AIR);
  assert.deepEqual(out.map((e) => e[3]).sort(), [B.CARROT_CROP_1, B.PUMPKIN_VINE_0].sort());
  // Wild crops are ordinary plants: they stand on grass.
  w.setBlock(X + 2, Y, Z, B.WILD_WHEAT);
  ticks(w, 2);
  assert.equal(w.getBlock(X + 2, Y, Z), B.WILD_WHEAT);
});

test('stages survive a save', () => {
  const w = flatWorld();
  w.setBlock(X, G, Z, B.FARMLAND_WET);
  w.setBlock(X, Y, Z, B.WHEAT_CROP_2);
  const v = new World(5, JSON.parse(JSON.stringify(w.serializeMods())), { type: 'flat' });
  v.ensure(0, 0, LIT);
  assert.equal(v.getBlock(X, G, Z), B.FARMLAND_WET);
  assert.equal(v.getBlock(X, Y, Z), B.WHEAT_CROP_2);
});

test('bucket water wets farmland', () => {
  const w = flatWorld();
  assert.ok(tillAt(w, X, G, Z));
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
  // A source poured on the grass 4 blocks away.
  assert.deepEqual(pour(w, { hit: [X + 4, G, Z], normal: [0, 1, 0], id: B.GRASS }, B.WATER), [X + 4, Y, Z]);
  tickFarmland(w, X, G, Z);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND_WET);
  // Scooped up again, its flow drains away, and the farmland dries.
  ticks(w, 40);
  assert.deepEqual(scoop(w, [X + 4.5, Y + 3, Z + 0.5], [0, -1, 0], 6), { x: X + 4, y: Y, z: Z, filled: I.WATER_BUCKET });
  for (let i = 0; i < 1200 && (w.waterQueue.size || w.lavaQueue.size); i++) w.tick(0.05);
  tickFarmland(w, X, G, Z);
  assert.equal(w.getBlock(X, G, Z), B.FARMLAND);
});

test('picking a crop stage gives its seed item', () => {
  for (const c of CROPS) {
    for (let s = 0; s < c.stages; s++) assert.equal(pickItem(B[`${c.block}_${s}`], true), I[c.seed], `${c.block}_${s}`);
  }
  // Other blocks as before: grass gives dirt in Survival, a door half the door, a wall torch the torch.
  assert.equal(pickItem(B.GRASS, true), B.DIRT);
  assert.equal(pickItem(B.GRASS, false), B.GRASS);
  assert.equal(pickItem(B.STONE, true), B.STONE);
  assert.equal(pickItem(B.WILD_WHEAT, true), B.WILD_WHEAT);
  assert.equal(pickItem(B.OAK_DOOR_UNRO, true), B.OAK_DOOR);
  assert.equal(pickItem(wallTorchFacing(1, 0), true), B.TORCH);
});

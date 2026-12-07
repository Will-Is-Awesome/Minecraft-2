// Furnace and chest contents that live in the world: smelting, the lit/unlit swap, contents
// handed back whenever the block goes (by any path), and saving and loading them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT, GEN_HOOKS } from '../../src/world.js';
import { BlockData, stepFurnace, smeltOf, MAX_FURNACE_STEP } from '../../src/blockdata.js';
import * as screens from '../../src/screens.js';
import { B, BLOCKS, litFurnace } from '../../src/blocks.js';
import { I, ITEMS, loadStack } from '../../src/items.js';

const Y = 193; // flat world: grass at 192, things stand on it at Y
function flatWorld() {
  const w = new World(5, {}, { type: 'flat' });
  w.ensure(0, 0, LIT);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) w.setBlock(x, Y, z, B.AIR);
  w.waterTimer = w.lavaTimer = w.fallTimer = 0;
  return w;
}
const furnace = (o = {}) => ({ type: 'furnace', input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0, ...o });
const run = (f, seconds, dt = 1) => { let lit = false; for (let t = 0; t < seconds - 1e-9; t += dt) lit = stepFurnace(f, dt); return lit; };
// Collects every onDataRemoved call.
function watch(w) {
  const calls = [];
  w.onDataRemoved = (x, y, z, stacks) => calls.push({ x, y, z, stacks });
  return calls;
}
const sortStacks = (a) => [...a].sort((p, q) => p.id - q.id || p.count - q.count);

test('a furnace smelts one item in 8 s and uses fuel', () => {
  const f = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.COAL, count: 1 } });
  assert.equal(run(f, 7), true);
  assert.equal(f.output, null);
  assert.equal(f.fuel, null);
  run(f, 1);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 1 });
  assert.equal(f.input, null);
  assert.equal(f.fuel, null);
  assert.equal(f.burn, 56);
  assert.equal(f.burnMax, 64);
  assert.equal(f.cook, 0);
});

test('one coal smelts 8 items', () => {
  const f = furnace({ input: { id: I.RAW_IRON, count: 10 }, fuel: { id: I.COAL, count: 1 } });
  run(f, 64);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 8 });
  assert.equal(f.input.count, 2);
  assert.equal(f.burn, 0);
  assert.equal(run(f, 10), false);
  assert.equal(f.output.count, 8);
  // Smaller frames give the same result.
  const g = furnace({ input: { id: I.RAW_IRON, count: 10 }, fuel: { id: I.COAL, count: 1 } });
  run(g, 64, 0.05);
  assert.deepEqual(g.output, { id: I.IRON_INGOT, count: 8 });
});

test('a stick smelts a quarter of an item and progress is lost when fuel runs out', () => {
  const f = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.STICK, count: 1 } });
  run(f, 2);
  assert.equal(f.cook, 2);
  assert.equal(f.cook / 8, 0.25);
  assert.equal(f.fuel, null);
  assert.equal(f.burn, 0);
  assert.equal(stepFurnace(f, 1), false);
  assert.equal(f.cook, 0);
  assert.equal(f.output, null);
  assert.deepEqual(f.input, { id: I.RAW_IRON, count: 1 });
});

test('no fuel is lit when nothing can smelt', () => {
  for (const input of [null, { id: B.STONE, count: 5 }, { id: I.STICK, count: 3 }]) {
    const f = furnace({ input, fuel: { id: I.COAL, count: 2 } });
    assert.equal(run(f, 20), false);
    assert.deepEqual(f.fuel, { id: I.COAL, count: 2 });
    assert.equal(f.burn, 0); assert.equal(f.cook, 0);
  }
  // Something that burns but is not fuel at all.
  const g = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: B.STONE, count: 2 } });
  assert.equal(run(g, 10), false);
  assert.deepEqual(g.fuel, { id: B.STONE, count: 2 });
});

test('when the output is full or holds a different item', () => {
  const full = furnace({ input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.COAL, count: 1 }, output: { id: I.IRON_INGOT, count: 64 } });
  assert.equal(run(full, 20), false);
  assert.deepEqual(full.fuel, { id: I.COAL, count: 1 });
  assert.equal(full.output.count, 64);
  const other = furnace({ input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.COAL, count: 1 }, output: { id: I.GOLD_INGOT, count: 1 } });
  assert.equal(run(other, 20), false);
  assert.deepEqual(other.fuel, { id: I.COAL, count: 1 });
  // Burning already: it burns on, but cook falls back to 0 and nothing is made.
  const burning = furnace({ input: { id: I.RAW_IRON, count: 3 }, output: { id: I.GOLD_INGOT, count: 1 }, burn: 10, burnMax: 64, cook: 5 });
  assert.equal(stepFurnace(burning, 1), true);
  assert.equal(burning.cook, 0);
  assert.equal(burning.burn, 9);
  // The output fills up mid-run: it stops at 64.
  const filling = furnace({ input: { id: I.RAW_IRON, count: 5 }, fuel: { id: I.COAL, count: 4 }, output: { id: I.IRON_INGOT, count: 62 } });
  run(filling, 200);
  assert.equal(filling.output.count, 64);
  assert.equal(filling.input.count, 3);
  assert.deepEqual(filling.fuel, { id: I.COAL, count: 3 });
});

test('a 60 s step equals sixty 1 s steps', () => {
  const make = () => furnace({ input: { id: I.RAW_IRON, count: 20 }, fuel: { id: I.STICK, count: 50 } });
  const a = make(), b = make();
  stepFurnace(a, 60);
  run(b, 60);
  assert.deepEqual(a, b);
  assert.ok(a.output.count > 0);
  const c = make(), d = make();
  stepFurnace(c, 7.5);
  run(d, 7.5, 0.5);
  assert.deepEqual(c, d);
});

// Fuel boundaries: the next fuel item lights inside the same step, so the furnace never shows
// unlit for a frame between two fuel items. The totals are pinned to the numbers from before.
const sticksRun = (input, sticks, steps, dt = 1 / 60) => {
  const f = furnace({ input: { id: I.RAW_IRON, count: input }, fuel: { id: I.STICK, count: sticks } });
  let unlitEdges = 0, prev = false, lastLit = -1;
  for (let i = 0; i < steps; i++) {
    const lit = stepFurnace(f, dt);
    if (prev && !lit) unlitEdges++;
    if (lit) lastLit = i;
    prev = lit;
  }
  return { f, unlitEdges, lastLit };
};

test('lit stays true across stick boundaries at 60 steps/s while smelting several items', () => {
  // 5 raw iron, 20 sticks (40 s of fuel = 5 items): lit every step until the last item is done.
  const { f, unlitEdges, lastLit } = sticksRun(5, 20, 60 * 50);
  assert.equal(unlitEdges, 1); // once, at the end
  assert.ok(lastLit >= 60 * 40 - 2 && lastLit <= 60 * 40, String(lastLit));
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 5 });
  assert.equal(f.input, null);
  assert.equal(f.fuel, null);
  // Every step of the first 40 s is lit.
  const g = furnace({ input: { id: I.RAW_IRON, count: 5 }, fuel: { id: I.STICK, count: 20 } });
  for (let i = 0; i < 60 * 40 - 2; i++) assert.equal(stepFurnace(g, 1 / 60), true, `step ${i}`);
});

test('items smelted and fuel used across fuel boundaries are the same as before the fix', () => {
  // Pinned from the code before the fix: [input, sticks, dt] -> output, input left, sticks left.
  for (const [input, sticks, dt, out, inLeft, fuelLeft] of [
    [3, 20, 1 / 60, 3, 0, 8],
    [5, 40, 1 / 60, 5, 0, 20],
    [10, 20, 1 / 60, 5, 5, 0],
    [4, 16, 1 / 60, 4, 0, 0],
    [3, 20, 0.05, 3, 0, 8],
    [4, 30, 1 / 60, 4, 0, 14],
  ]) {
    const { f, unlitEdges } = sticksRun(input, sticks, Math.round(120 / dt), dt);
    const what = `${input} in, ${sticks} sticks, dt ${dt}`;
    assert.equal(f.output.count, out, what);
    assert.equal(f.input ? f.input.count : 0, inLeft, what);
    assert.equal(f.fuel ? f.fuel.count : 0, fuelLeft, what);
    assert.equal(unlitEdges, 1, what);
  }
});

test('at a fuel boundary it goes unlit when the input has run out', () => {
  // The last item finishes as the stick burns out: no next stick is lit for nothing.
  const f = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.STICK, count: 9 }, cook: 6, burn: 2, burnMax: 2 });
  assert.equal(stepFurnace(f, 2), false);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 1 });
  assert.equal(f.input, null);
  assert.deepEqual(f.fuel, { id: I.STICK, count: 9 });
  assert.equal(f.burn, 0);
});

test('at a fuel boundary it does not light fuel when the output is full', () => {
  // Burning with a blocked output: the current fuel burns out and no new one is taken.
  const f = furnace({ input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.STICK, count: 4 }, output: { id: I.IRON_INGOT, count: 64 }, burn: 1, burnMax: 2 });
  assert.equal(stepFurnace(f, 0.5), true);
  assert.equal(stepFurnace(f, 1), false);
  assert.deepEqual(f.fuel, { id: I.STICK, count: 4 });
  // The last item fills the output as the fuel runs out.
  const g = furnace({ input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.STICK, count: 4 }, output: { id: I.IRON_INGOT, count: 63 }, burn: 2, burnMax: 2, cook: 6 });
  assert.equal(stepFurnace(g, 2.5), false);
  assert.equal(g.output.count, 64);
  assert.deepEqual(g.fuel, { id: I.STICK, count: 4 });
  assert.equal(g.input.count, 2);
});

test('a fuel boundary in the middle of a step carries the rest of the step to the next fuel', () => {
  // 1.5 s left on a stick, a 2 s step: 0.5 s goes on the next stick, cooking all 2 s.
  const f = furnace({ input: { id: I.RAW_IRON, count: 2 }, fuel: { id: I.STICK, count: 2 }, burn: 1.5, burnMax: 2, cook: 1 });
  assert.equal(stepFurnace(f, 2), true);
  assert.equal(f.cook, 3);
  assert.equal(f.burn, 1.5);
  assert.deepEqual(f.fuel, { id: I.STICK, count: 1 });
});

test('the block is lit while burning and unlit after', () => {
  const w = flatWorld();
  const calls = watch(w);
  w.setBlock(8, Y, 8, B.FURNACE_E);
  assert.equal(w.getLight(9, Y, 8).block, 0);
  const f = w.dataAt(8, Y, 8);
  assert.equal(f.type, 'furnace');
  f.input = { id: I.RAW_IRON, count: 4 };
  f.fuel = { id: I.STICK, count: 1 };
  w.tickFurnaces(0.5);
  assert.equal(w.getBlock(8, Y, 8), B.FURNACE_LIT_E);
  assert.ok(w.getLight(9, Y, 8).block >= 11);
  for (let i = 0; i < 40; i++) w.tickFurnaces(0.05);
  assert.equal(w.getBlock(8, Y, 8), B.FURNACE_E);
  assert.equal(w.getLight(9, Y, 8).block, 0);
  assert.equal(calls.length, 0);
  assert.equal(w.data.get(8, Y, 8), f);
});

test('the lit/unlit swap keeps contents and calls onDataRemoved zero times', () => {
  const w = flatWorld();
  const calls = watch(w);
  w.setBlock(4, Y, 4, B.FURNACE);
  const f = w.dataAt(4, Y, 4);
  f.input = { id: I.RAW_IRON, count: 3 };
  f.fuel = { id: I.COAL, count: 2 };
  f.output = { id: I.IRON_INGOT, count: 5 };
  // Swapped directly, as a mod might, and by ticking.
  assert.ok(w.setBlock(4, Y, 4, litFurnace(B.FURNACE, true)));
  assert.equal(w.data.get(4, Y, 4), f);
  assert.ok(w.setBlock(4, Y, 4, B.FURNACE));
  assert.equal(w.data.get(4, Y, 4), f);
  w.tickFurnaces(1);
  assert.equal(w.getBlock(4, Y, 4), B.FURNACE_LIT);
  // A furnace turned to another facing keeps its contents too.
  assert.ok(w.setBlock(4, Y, 4, B.FURNACE_LIT_S));
  w.tickFurnaces(1);
  assert.equal(w.data.get(4, Y, 4), f);
  assert.deepEqual(f.input, { id: I.RAW_IRON, count: 3 });
  assert.deepEqual(f.fuel, { id: I.COAL, count: 1 });
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 5 });
  assert.equal(calls.length, 0);
});

test('breaking a furnace or chest hands back every stack once', () => {
  const w = flatWorld();
  const calls = watch(w);
  w.setBlock(2, Y, 2, B.FURNACE);
  Object.assign(w.dataAt(2, Y, 2), { input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.COAL, count: 2 }, output: { id: I.IRON_INGOT, count: 5 } });
  w.tickFurnaces(1); // lit now: breaking the lit block hands back the same
  assert.equal(w.getBlock(2, Y, 2), B.FURNACE_LIT);
  assert.ok(w.setBlock(2, Y, 2, B.AIR));
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0], stacks: sortStacks(calls[0].stacks) },
    { x: 2, y: Y, z: 2, stacks: sortStacks([{ id: I.RAW_IRON, count: 3 }, { id: I.COAL, count: 1 }, { id: I.IRON_INGOT, count: 5 }]) });
  assert.equal(w.data.get(2, Y, 2), undefined);

  w.setBlock(6, Y, 6, B.CHEST_W);
  const chest = w.dataAt(6, Y, 6);
  assert.equal(chest.type, 'chest');
  assert.equal(chest.slots.length, 27);
  chest.slots[0] = { id: B.DIRT, count: 64 };
  chest.slots[13] = { id: I.STICK, count: 7 };
  chest.slots[26] = { id: I.IRON_INGOT, count: 2 };
  assert.ok(w.setBlock(6, Y, 6, B.AIR));
  assert.equal(calls.length, 2);
  assert.deepEqual(sortStacks(calls[1].stacks), sortStacks([{ id: B.DIRT, count: 64 }, { id: I.STICK, count: 7 }, { id: I.IRON_INGOT, count: 2 }]));
  assert.equal(w.data.get(6, Y, 6), undefined);
  // Nothing more to hand back: a later edit there, and a new chest, start empty.
  w.setBlock(6, Y, 6, B.CHEST);
  assert.deepEqual(w.dataAt(6, Y, 6).slots, new Array(27).fill(null));
  w.setBlock(6, Y, 6, B.AIR);
  assert.equal(calls.length, 2); // an empty chest hands back nothing
});

test('lava or water flowing next to a chest, and a falling block above it, cannot replace it', () => {
  const w = flatWorld();
  const calls = watch(w);
  for (const [x, id] of [[3, B.CHEST], [9, B.FURNACE]]) {
    w.setBlock(x, Y, 8, id);
    const d = w.dataAt(x, Y, 8);
    if (d.type === 'chest') d.slots[0] = { id: B.DIRT, count: 1 }; else d.input = { id: I.RAW_IRON, count: 1 };
  }
  w.setBlock(4, Y, 8, B.LAVA);
  w.setBlock(2, Y + 1, 8, B.LAVA); // flows down beside it and over its top
  w.setBlock(8, Y, 8, B.WATER);
  w.setBlock(9, Y + 1, 8, B.WATER); // water on top of the furnace
  w.setBlock(3, Y + 3, 8, B.SAND);
  w.setBlock(9, Y + 4, 8, B.GRAVEL);
  for (let t = 0; t < 20; t += 0.05) { w.tick(0.05); w.tickFurnaces(0.05); }
  assert.equal(w.getBlock(3, Y, 8), B.CHEST);
  assert.equal(w.getBlock(9, Y, 8), B.FURNACE);
  assert.equal(w.getBlock(3, Y + 1, 8), B.SAND, 'the sand lands on the chest');
  assert.equal(calls.length, 0);
  assert.deepEqual(w.data.get(3, Y, 8).slots[0], { id: B.DIRT, count: 1 });
  assert.deepEqual(w.data.get(9, Y, 8).input, { id: I.RAW_IRON, count: 1 });
  // The fluid and falling paths only ever replace replaceable cells, which never hold data.
  for (const id of [B.FURNACE, B.FURNACE_LIT, B.CHEST]) for (const f of Object.values(BLOCKS[id].facings)) {
    assert.ok(!BLOCKS[f].replaceable && !BLOCKS[f].gravity && !BLOCKS[f].support && !BLOCKS[f].hang && !BLOCKS[f].attach);
  }
  // But lava set straight over it (by a mod) does take it: its contents are handed back.
  w.setBlock(3, Y, 8, B.LAVA);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].stacks, [{ id: B.DIRT, count: 1 }]);
});

test('a mod-style setBlock over a chest drops its contents', () => {
  const w = flatWorld();
  const calls = watch(w);
  w.setBlock(5, Y, 5, B.CHEST);
  w.dataAt(5, Y, 5).slots[3] = { id: B.COBBLE, count: 12 };
  // Turning the chest keeps its contents.
  assert.ok(w.setBlock(5, Y, 5, B.CHEST_E));
  assert.equal(calls.length, 0);
  // Replacing it with a furnace or stone does not.
  assert.ok(w.setBlock(5, Y, 5, B.FURNACE));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].stacks, [{ id: B.COBBLE, count: 12 }]);
  assert.equal(w.dataAt(5, Y, 5).type, 'furnace');
  w.dataAt(5, Y, 5).fuel = { id: I.COAL, count: 3 };
  assert.ok(w.setBlock(5, Y, 5, B.STONE));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].stacks, [{ id: I.COAL, count: 3 }]);
  assert.equal(w.dataAt(5, Y, 5), undefined);
});

test('a chunk generated again keeps its furnace and contents (generation never writes over it)', () => {
  const w = flatWorld();
  w.setBlock(7, Y, 7, B.FURNACE);
  w.dataAt(7, Y, 7).fuel = { id: I.COAL, count: 9 };
  const hook = (ctx) => { ctx.setBlock(7, Y, 7, B.STONE); };
  GEN_HOOKS.push(hook);
  try {
    for (const [k, c] of w.chunks) if (c.cx === 0 && c.cz === 0) w.chunks.delete(k);
    w.ensure(0, 0, LIT);
  } finally { GEN_HOOKS.splice(GEN_HOOKS.indexOf(hook), 1); }
  assert.equal(w.getBlock(7, Y, 7), B.FURNACE);
  assert.deepEqual(w.data.get(7, Y, 7).fuel, { id: I.COAL, count: 9 });
});

test('serialize and load round-trip mid-smelt', () => {
  const w = flatWorld();
  w.setBlock(3, Y, 3, B.FURNACE_S);
  const f = w.dataAt(3, Y, 3);
  Object.assign(f, { input: { id: I.RAW_IRON, count: 5 }, fuel: { id: I.COAL, count: 2 }, output: { id: I.IRON_INGOT, count: 1 } });
  w.tickFurnaces(1); w.tickFurnaces(1); w.tickFurnaces(1.5);
  assert.equal(w.getBlock(3, Y, 3), B.FURNACE_LIT_S);
  w.setBlock(10, Y, 10, B.CHEST_N);
  const chest = w.dataAt(10, Y, 10);
  for (let i = 0; i < 27; i++) chest.slots[i] = { id: i % 2 ? B.DIRT : I.STICK, count: i + 1 };
  chest.slots[5] = { id: I.PICK_WOOD, count: 1, dur: 17 };

  const tiles = JSON.parse(JSON.stringify(w.data.serialize()));
  const w2 = new World(5, JSON.parse(JSON.stringify(w.serializeMods())), { type: 'flat' }, tiles);
  w2.ensure(0, 0, LIT);
  const f2 = w2.data.get(3, Y, 3);
  assert.deepEqual(f2, f);
  assert.equal(f2.burn, 60.5); assert.equal(f2.burnMax, 64); assert.equal(f2.cook, 3.5);
  assert.deepEqual(w2.data.get(10, Y, 10), chest);
  assert.equal(w2.getBlock(3, Y, 3), B.FURNACE_LIT_S);
  // Smelting resumes where it was.
  w2.tickFurnaces(4.5);
  assert.deepEqual(f2.output, { id: I.IRON_INGOT, count: 2 });
  assert.equal(f2.cook, 0);
  assert.equal(f2.burn, 56);
  // A save from before this snapshot has no tiles.
  assert.deepEqual(new World(5, {}, { type: 'flat' }).data.serialize(), {});
  assert.deepEqual(new BlockData(undefined).serialize(), {});
  assert.deepEqual(new BlockData(null).serialize(), {});
});

test('loading drops unknown item ids and entries whose block is gone', () => {
  const w = flatWorld();
  w.setBlock(1, Y, 1, B.FURNACE);
  w.setBlock(2, Y, 1, B.CHEST);
  w.setBlock(3, Y, 1, B.STONE);
  const mods = JSON.parse(JSON.stringify(w.serializeMods()));
  const tiles = {
    [`1,${Y},1`]: { type: 'furnace', input: { id: 99999, count: 3 }, fuel: { id: I.COAL, count: 2 }, output: { id: 1e6, count: 1 }, burn: 3, burnMax: 64, cook: 2 },
    [`2,${Y},1`]: { type: 'chest', slots: [{ id: 99999, count: 1 }, { id: B.DIRT, count: 4 }, null, { id: B.DIRT, count: 0 }, 'junk'] },
    [`3,${Y},1`]: { type: 'chest', slots: [{ id: B.DIRT, count: 4 }] },                    // the block is stone now
    [`4,${Y},1`]: { type: 'furnace', input: { id: B.SAND, count: 1 } },                     // no edit there at all
    [`2,${Y},1x`]: { type: 'chest', slots: [] },                                             // not a position
    [`1,${Y},2`]: { type: 'barrel', slots: [] },                                             // not a type
    [`5,${Y},5`]: null,
  };
  const w2 = new World(5, mods, { type: 'flat' }, tiles);
  const f = w2.data.get(1, Y, 1);
  assert.deepEqual(f, { type: 'furnace', input: null, fuel: { id: I.COAL, count: 2 }, output: null, burn: 3, burnMax: 64, cook: 2 });
  const c = w2.data.get(2, Y, 1);
  assert.equal(c.slots.length, 27);
  assert.deepEqual(c.slots.slice(0, 5), [null, { id: B.DIRT, count: 4 }, null, null, null]);
  assert.equal(w2.data.get(3, Y, 1), undefined);
  assert.equal(w2.data.get(4, Y, 1), undefined);
  assert.equal(w2.data.get(1, Y, 2), undefined);
  assert.deepEqual(Object.keys(w2.data.serialize()).sort(), [`1,${Y},1`, `2,${Y},1`]);
  // A furnace whose fields are missing or broken loads idle.
  const w3 = new World(5, mods, { type: 'flat' }, { [`1,${Y},1`]: { type: 'furnace', burn: 'x', cook: -4 } });
  assert.deepEqual(w3.data.get(1, Y, 1), { type: 'furnace', input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0 });
});

test('furnaces in unloaded chunks do not tick', () => {
  const w = flatWorld();
  w.ensure(2, 0, LIT);
  w.setBlock(40, Y, 8, B.FURNACE);
  const f = w.dataAt(40, Y, 8);
  Object.assign(f, { input: { id: I.RAW_IRON, count: 2 }, fuel: { id: I.COAL, count: 1 } });
  w.tickFurnaces(1);
  assert.equal(f.burn, 63);
  for (const [k, c] of w.chunks) if (c.cx === 2 && c.cz === 0) w.chunks.delete(k);
  w.tickFurnaces(30);
  assert.equal(f.burn, 63); assert.equal(f.cook, 1); assert.equal(f.output, null);
  w.ensure(2, 0, LIT);
  w.tickFurnaces(7);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 1 });
});

test('dataAt only makes data for furnace and chest blocks in loaded chunks', () => {
  const w = flatWorld();
  w.setBlock(1, Y, 9, B.STONE);
  assert.equal(w.dataAt(1, Y, 9), undefined);
  assert.equal(w.dataAt(200, Y, 200), undefined);
  assert.deepEqual(w.data.serialize(), {});
  // A furnace generation put there (not a player edit) is pinned as an edit once it holds data,
  // so the save keeps it.
  const c = w.getChunk(0, 0);
  w.getChunk(0, 0).blocks.set((Y * 16 + 9) * 16 + 2, B.FURNACE);
  assert.equal(w.getBlock(2, Y, 9), B.FURNACE);
  assert.ok(w.dataAt(2, Y, 9));
  assert.equal(w.mods.get(c.cx + ',' + c.cz).get((Y * 16 + 9) * 16 + 2), B.FURNACE);
});

test('ticking furnaces steps only those in loaded chunks, once each per tick', () => {
  const d = new BlockData();
  for (let i = 0; i < 2000; i++) d.ensure(i, Y, 0, 'furnace');
  const w = flatWorld(); // only chunk 0,0 is loaded: x 0..15
  let stepped = 0;
  for (let k = 0; k < 100; k++) stepped += d.tickFurnaces(0.016, w);
  assert.equal(stepped, 100 * 16);
});

test('stepFurnace returns at once for a time that is not finite or is negative', () => {
  for (const dt of [Infinity, -Infinity, NaN, -5, undefined, '3']) {
    const f = furnace({ input: { id: I.RAW_IRON, count: 4 }, fuel: { id: I.COAL, count: 2 }, burn: 10, burnMax: 64, cook: 2 });
    const before = JSON.stringify(f);
    assert.equal(stepFurnace(f, dt), true, String(dt));
    assert.equal(JSON.stringify(f), before, String(dt));
  }
  assert.equal(stepFurnace(furnace(), Infinity), false);
});

test('one stepFurnace call processes at most MAX_FURNACE_STEP seconds', () => {
  assert.ok(MAX_FURNACE_STEP >= 60);
  const make = () => furnace({ input: { id: I.RAW_IRON, count: 64 }, fuel: { id: B.COAL_BLOCK, count: 2 } });
  const a = make(), b = make();
  stepFurnace(a, 1e12);
  stepFurnace(b, MAX_FURNACE_STEP);
  assert.deepEqual(a, b);
  assert.ok(a.output.count > 0);
});

test('a block output is limited by its stack without building an item definition each step', () => {
  // The smelt lookup is cached: the same object every call, with the output's stack limit.
  const g = smeltOf(B.SAND);
  assert.equal(smeltOf(B.SAND), g);
  assert.deepEqual([g.id, g.n, g.max], [B.GLASS, 1, 64]);
  assert.equal(smeltOf(I.RAW_IRON).max, 64);
  assert.equal(smeltOf(B.STONE), null);
  assert.equal(smeltOf(B.STONE), null);
  const f = furnace({ input: { id: B.SAND, count: 5 }, fuel: { id: I.COAL, count: 1 }, output: { id: B.GLASS, count: 62 } });
  run(f, 64);
  assert.deepEqual(f.output, { id: B.GLASS, count: 64 });
  assert.equal(f.input.count, 3);
});

test('stack counts from a save become positive integers; bad counts are dropped', () => {
  assert.equal('loadStack' in screens, false, 'loadStack comes from items.js only');
  assert.deepEqual(loadStack({ id: I.COAL, count: '3' }), { id: I.COAL, count: 3 });
  assert.deepEqual(loadStack({ id: I.COAL, count: 2.7 }), { id: I.COAL, count: 2 });
  assert.deepEqual(loadStack({ id: I.PICK_WOOD, count: 1, dur: 5 }), { id: I.PICK_WOOD, count: 1, dur: 5 });
  for (const count of [0, -1, 0.5, 'x', '', null, undefined, NaN, Infinity, [], {}]) {
    assert.equal(loadStack({ id: I.COAL, count }), null, JSON.stringify(count));
  }
  for (const s of [null, undefined, 'junk', 7, { id: 99999, count: 1 }, { count: 1 }]) assert.equal(loadStack(s), null);
  // A furnace loaded with string counts smelts with numbers, not strings.
  const w = flatWorld();
  w.setBlock(1, Y, 1, B.FURNACE);
  w.setBlock(2, Y, 1, B.CHEST);
  const mods = JSON.parse(JSON.stringify(w.serializeMods()));
  const tiles = { [`1,${Y},1`]: { type: 'furnace', input: { id: I.RAW_IRON, count: '2' }, fuel: { id: I.COAL, count: '1' }, output: { id: I.IRON_INGOT, count: '3' } } };
  const w2 = new World(5, mods, { type: 'flat' }, tiles);
  const f = w2.data.get(1, Y, 1);
  stepFurnace(f, 8);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 4 });
  assert.deepEqual(f.input, { id: I.RAW_IRON, count: 1 });
  // A chest's bad stacks are dropped.
  const w3 = new World(5, mods, { type: 'flat' }, { [`2,${Y},1`]: { type: 'chest', slots: [{ id: B.DIRT, count: '5' }, { id: B.DIRT, count: 'many' }, { id: B.DIRT, count: -2 }] } });
  assert.deepEqual(w3.data.get(2, Y, 1).slots.slice(0, 3), [{ id: B.DIRT, count: 5 }, null, null]);
});

test('serialize leaves out containers that hold nothing and furnaces that are idle', () => {
  const d = new BlockData();
  d.ensure(0, Y, 0, 'chest');
  d.ensure(1, Y, 0, 'furnace');
  d.ensure(2, Y, 0, 'chest').slots[4] = { id: B.DIRT, count: 1 };
  d.ensure(3, Y, 0, 'furnace').fuel = { id: I.COAL, count: 1 };
  Object.assign(d.ensure(4, Y, 0, 'furnace'), { burn: 5, burnMax: 64 }); // burning, nothing in it
  d.ensure(5, Y, 0, 'furnace').cook = 3;
  assert.deepEqual(Object.keys(d.serialize()).sort(), [`2,${Y},0`, `3,${Y},0`, `4,${Y},0`, `5,${Y},0`]);
  assert.deepEqual(d.serialize()[`4,${Y},0`].burn, 5);
});

test('a lava bucket burns 800 s and leaves the bucket', () => {
  const f = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.LAVA_BUCKET, count: 1 } });
  run(f, 8);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 1 });
  assert.deepEqual(f.fuel, { id: I.BUCKET, count: 1 });
  assert.equal(f.burn, 792);
  assert.equal(f.burnMax, 800);
  // The bucket is not a fuel: once the burn runs out it stays in the fuel slot, once.
  f.input = { id: I.RAW_IRON, count: 1 };
  run(f, 800);
  assert.deepEqual(f.fuel, { id: I.BUCKET, count: 1 });
  assert.equal(f.burn, 0);
  // Removing the furnace hands back the bucket once.
  const w = flatWorld();
  const calls = watch(w);
  w.setBlock(3, Y, 3, B.FURNACE_S);
  Object.assign(w.dataAt(3, Y, 3), { input: { id: I.RAW_IRON, count: 3 }, fuel: { id: I.LAVA_BUCKET, count: 1 } });
  w.tickFurnaces(1); w.tickFurnaces(1);
  assert.equal(w.getBlock(3, Y, 3), B.FURNACE_LIT_S);
  w.setBlock(3, Y, 3, B.AIR);
  assert.equal(calls.length, 1);
  assert.deepEqual(sortStacks(calls[0].stacks), sortStacks([{ id: I.RAW_IRON, count: 3 }, { id: I.BUCKET, count: 1 }]));
  // A furnace with nothing to smelt does not light the bucket; with a full output neither.
  const idle = furnace({ fuel: { id: I.LAVA_BUCKET, count: 1 } });
  assert.equal(run(idle, 20), false);
  assert.deepEqual(idle.fuel, { id: I.LAVA_BUCKET, count: 1 });
  const full = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.LAVA_BUCKET, count: 1 }, output: { id: I.IRON_INGOT, count: 64 } });
  assert.equal(run(full, 20), false);
  assert.deepEqual(full.fuel, { id: I.LAVA_BUCKET, count: 1 });
  // A stack of more than one (only from a save or a mod) is not lit: no bucket is made or lost.
  const two = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.LAVA_BUCKET, count: 2 } });
  assert.equal(run(two, 10), false);
  assert.deepEqual(two.fuel, { id: I.LAVA_BUCKET, count: 2 });
});

test('a lava bucket burning: serialize and load mid-burn keep the bucket and the burn', () => {
  const w = flatWorld();
  w.setBlock(3, Y, 3, B.FURNACE_S);
  const f = w.dataAt(3, Y, 3);
  Object.assign(f, { input: { id: I.RAW_IRON, count: 5 }, fuel: { id: I.LAVA_BUCKET, count: 1 } });
  w.tickFurnaces(1); w.tickFurnaces(1); w.tickFurnaces(1.5);
  const w2 = new World(5, JSON.parse(JSON.stringify(w.serializeMods())), { type: 'flat' }, JSON.parse(JSON.stringify(w.data.serialize())));
  w2.ensure(0, 0, LIT);
  const f2 = w2.data.get(3, Y, 3);
  assert.deepEqual(f2, f);
  assert.deepEqual(f2.fuel, { id: I.BUCKET, count: 1 });
  assert.equal(f2.burn, 796.5); assert.equal(f2.burnMax, 800); assert.equal(f2.cook, 3.5);
  assert.equal(w2.getBlock(3, Y, 3), B.FURNACE_LIT_S);
  w2.tickFurnaces(4.5);
  assert.deepEqual(f2.output, { id: I.IRON_INGOT, count: 1 });
  assert.equal(f2.burn, 792);
  assert.deepEqual(f2.fuel, { id: I.BUCKET, count: 1 });
});

test('one lava bucket smelts 100 items', () => {
  const f = furnace({ input: { id: I.RAW_IRON, count: 64 }, fuel: { id: I.LAVA_BUCKET, count: 1 } });
  run(f, 512);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 64 });
  assert.equal(f.input, null);
  assert.equal(f.burn, 288);
  f.output = null;
  f.input = { id: I.RAW_IRON, count: 36 };
  run(f, 288);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 36 });
  assert.equal(f.input, null);
  assert.equal(f.burn, 0);
  assert.deepEqual(f.fuel, { id: I.BUCKET, count: 1 });
  // One more would need more fuel.
  f.input = { id: I.RAW_IRON, count: 1 };
  assert.equal(run(f, 8), false);
  assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 36 });
});

test('a lava bucket whose container is not a real item burns like any fuel', () => {
  const was = ITEMS[I.LAVA_BUCKET].returns;
  try {
    ITEMS[I.LAVA_BUCKET].returns = 99999;
    const f = furnace({ input: { id: I.RAW_IRON, count: 1 }, fuel: { id: I.LAVA_BUCKET, count: 1 } });
    for (let t = 0; t < 10; t++) {
      const lit = stepFurnace(f, 1);
      if (t === 0) assert.equal(lit, true, 'lit');
      assert.notEqual(f.fuel?.id, 99999);
    }
    assert.equal(f.fuel, null);
    assert.deepEqual(f.output, { id: I.IRON_INGOT, count: 1 });
  } finally {
    ITEMS[I.LAVA_BUCKET].returns = was;
  }
});

test('furnaceSlots(f, onTake): taking from the output reports the id and how many were taken', () => {
  const calls = [];
  const f = furnace({ output: { id: I.IRON_INGOT, count: 5 } });
  const slots = screens.furnaceSlots(f, (id, n) => calls.push([id, n]));
  let cur = screens.clickSlot(slots.output, null, false);
  assert.deepEqual(cur, { id: I.IRON_INGOT, count: 5 });
  assert.deepEqual(calls, [[I.IRON_INGOT, 5]]);
  calls.length = 0;
  // A right-click takes the whole output too (it only gives whole stacks); any take that leaves
  // some behind reports what went.
  f.output = { id: I.IRON_INGOT, count: 5 };
  cur = screens.clickSlot(slots.output, null, true);
  assert.deepEqual(cur, { id: I.IRON_INGOT, count: 5 });
  assert.deepEqual(calls, [[I.IRON_INGOT, 5]]);
  calls.length = 0;
  f.output = { id: I.IRON_INGOT, count: 5 };
  slots.output.set({ id: I.IRON_INGOT, count: 2 });
  assert.deepEqual(calls, [[I.IRON_INGOT, 3]]);
  calls.length = 0;
  slots.output.set({ id: I.IRON_INGOT, count: 4 }); // the furnace adding to it is not a take
  assert.deepEqual(calls, []);
  // Putting something in: the output only gives.
  f.output = null;
  screens.clickSlot(slots.output, { id: I.IRON_INGOT, count: 2 }, false);
  screens.clickSlot(slots.output, { id: I.IRON_INGOT, count: 2 }, true);
  assert.equal(f.output, null);
  assert.deepEqual(calls, []);
  // Without onTake nothing is called and taking still works.
  f.output = { id: I.IRON_INGOT, count: 1 };
  assert.deepEqual(screens.clickSlot(screens.furnaceSlots(f).output, null, false), { id: I.IRON_INGOT, count: 1 });
});

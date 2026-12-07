import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { I, ITEMS, Inventory } from '../../src/items.js';
import { RECIPES } from '../../src/recipes.js';
import { CraftGrid, clickSlot, quickMove, furnaceSlots, furnaceTargets, chestSlots, slotRefs } from '../../src/screens.js';

const find = (id) => RECIPES.find((r) => r.out[0] === id);
const P = B.PLANKS, S = I.STICK;
// Every item in an inventory, a grid and any loose stacks, as id → count.
function tally(...sources) {
  const m = new Map();
  const put = (s) => { if (s) m.set(s.id, (m.get(s.id) || 0) + s.count); };
  for (const src of sources) {
    if (!src) continue;
    if (src instanceof Inventory) src.slots.forEach(put);
    else if (src instanceof CraftGrid) src.cells.forEach(put);
    else if (Array.isArray(src)) src.forEach(put);
    else put(src);
  }
  return [...m].sort((a, b) => a[0] - b[0]);
}
const fillWith = (inv, id) => { for (let i = 0; i < 36; i++) if (!inv.slots[i]) inv.slots[i] = { id, count: 64 }; };

test('taking the output uses one of each cell', () => {
  const g = new CraftGrid(2);
  g.cells[0] = { id: P, count: 3 };
  g.cells[2] = { id: P, count: 1 };
  assert.deepEqual(g.result()?.out, [S, 4]);
  assert.equal(g.result().recipe, find(S));
  assert.deepEqual(g.take(), { id: S, count: 4 });
  assert.deepEqual(g.cells, [{ id: P, count: 2 }, null, null, null]);
  assert.equal(g.result(), null);
  assert.equal(g.take(), null);
});

test('a tool keeps full durability when crafted', () => {
  const g = new CraftGrid(3);
  [P, P, P, null, S, null, null, S, null].forEach((id, i) => { if (id) g.cells[i] = { id, count: 1 }; });
  const out = g.take();
  assert.deepEqual(out, { id: I.PICK_WOOD, count: 1, dur: ITEMS[I.PICK_WOOD].tool.dur });
  assert.ok(g.cells.every((c) => c === null));
});

test('takeAll stops when ingredients run out, and when the inventory is full without losing items', () => {
  // Runs out: 3 planks in one cell, 5 in the other → 3 crafts.
  let inv = new Inventory();
  let g = new CraftGrid(2);
  g.cells[0] = { id: P, count: 3 };
  g.cells[2] = { id: P, count: 5 };
  assert.equal(g.takeAll(inv), 3);
  assert.equal(inv.countOf(S), 12);
  assert.deepEqual(g.cells[2], { id: P, count: 2 });
  // Inventory full: one slot with room for 6 sticks → 1 craft (4), the next would not fit.
  inv = new Inventory();
  fillWith(inv, B.DIRT);
  inv.slots[5] = { id: S, count: 58 };
  g = new CraftGrid(2);
  g.cells[1] = { id: P, count: 10 };
  g.cells[3] = { id: P, count: 10 };
  const before = tally(inv, g);
  assert.equal(g.takeAll(inv), 1);
  assert.equal(inv.countOf(S), 62);
  const after = tally(inv, g);
  // Planks used became sticks: 2 planks → 4 sticks; nothing else changed.
  const get = (t, id) => t.find(([k]) => k === id)?.[1] ?? 0;
  assert.equal(get(after, P), get(before, P) - 2);
  assert.equal(get(after, S), get(before, S) + 4);
  assert.equal(get(after, B.DIRT), get(before, B.DIRT));
});

test('fill pulls one set, prefers what is held for any-of, and fails cleanly when short', () => {
  const inv = new Inventory();
  inv.add(B.BIRCH_PLANKS, 5);
  inv.add(P, 1);
  const g = new CraftGrid(2);
  assert.equal(g.fill(find(S), inv), true);
  // Sticks need two planks: both come from the kind the inventory holds most of.
  assert.deepEqual(g.cells.filter(Boolean).map((c) => [c.id, c.count]), [[B.BIRCH_PLANKS, 1], [B.BIRCH_PLANKS, 1]]);
  assert.equal(inv.countOf(B.BIRCH_PLANKS), 3);
  assert.equal(g.result()?.recipe, find(S));
  // Filling again first gives the grid back.
  assert.equal(g.fill(find(B.CRAFTING_TABLE), inv), true);
  assert.equal(inv.countOf(B.BIRCH_PLANKS) + inv.countOf(P), 2);
  assert.equal(g.result()?.recipe, find(B.CRAFTING_TABLE));
  // Short: torches need coal. The grid is emptied back into the inventory and stays empty.
  const before = tally(inv, g);
  assert.equal(g.fill(find(B.TORCH), inv), false);
  assert.ok(g.cells.every((c) => c === null));
  assert.deepEqual(tally(inv, g), before);
  assert.equal(inv.countOf(B.BIRCH_PLANKS) + inv.countOf(P), 6);
});

test('a recipe laid out from the book wins over an earlier one with the same layout', () => {
  // Like a mod recipe that turns one log into something other than planks.
  const mine = { out: [B.STONE, 1], in: [[B.LOG, 1]], mod: 'test' };
  RECIPES.push(mine);
  try {
    const inv = new Inventory();
    inv.add(B.LOG, 3);
    const g = new CraftGrid(2);
    assert.equal(g.fill(mine, inv), true);
    assert.equal(g.result()?.recipe, mine);
    g.cells[0].count = 2; // more of the same: still the chosen recipe
    assert.equal(g.takeAll(inv), 2);
    assert.equal(inv.countOf(B.STONE), 2);
    // Laid out by hand, the first recipe (planks) is made.
    g.cells[3] = { id: B.LOG, count: 1 };
    assert.equal(g.result()?.recipe, find(P));
  } finally {
    RECIPES.splice(RECIPES.indexOf(mine), 1);
  }
});

test('fill refuses a 3×3 recipe in a 2×2 grid', () => {
  const inv = new Inventory();
  inv.add(P, 10); inv.add(S, 10);
  const g = new CraftGrid(2);
  assert.equal(g.fill(find(I.PICK_WOOD), inv), false);
  assert.ok(g.cells.every((c) => c === null));
  assert.equal(inv.countOf(P), 10);
  assert.equal(inv.countOf(S), 10);
  const g3 = new CraftGrid(3);
  assert.equal(g3.fill(find(I.PICK_WOOD), inv), true);
  assert.equal(g3.result()?.recipe, find(I.PICK_WOOD));
});

test('returnTo gives everything back and reports what did not fit', () => {
  let inv = new Inventory();
  let g = new CraftGrid(2);
  g.cells[0] = { id: P, count: 3 };
  g.cells[3] = { id: I.PICK_WOOD, count: 1, dur: 7 };
  assert.deepEqual(g.returnTo(inv), []);
  assert.ok(g.cells.every((c) => c === null));
  assert.equal(inv.countOf(P), 3);
  assert.equal(inv.slots.find((s) => s?.id === I.PICK_WOOD).dur, 7);
  inv = new Inventory();
  fillWith(inv, B.DIRT);
  inv.slots[0] = { id: P, count: 62 };
  g = new CraftGrid(2);
  g.cells[1] = { id: P, count: 5 };
  g.cells[2] = { id: B.STONE, count: 1 };
  const left = g.returnTo(inv);
  assert.deepEqual(left, [{ id: P, count: 3 }, { id: B.STONE, count: 1 }]);
  assert.equal(inv.slots[0].count, 64);
  assert.ok(g.cells.every((c) => c === null));
});

// A slot holding one stack.
const slot = (stack, extra = {}) => { let s = stack; return { get: () => s, set: (v) => { s = v; }, ...extra }; };
const D = B.DIRT, T = I.PICK_WOOD;

test('clickSlot follows the inventory rules', () => {
  const cases = [
    // [name, slot, cursor, right, slot after, cursor after]
    ['left, empty cursor picks up', { id: D, count: 5 }, null, false, null, { id: D, count: 5 }],
    ['left places into an empty slot', null, { id: D, count: 5 }, false, { id: D, count: 5 }, null],
    ['left merges the same item', { id: D, count: 60 }, { id: D, count: 10 }, false, { id: D, count: 64 }, { id: D, count: 6 }],
    ['left merges all when there is room', { id: D, count: 3 }, { id: D, count: 4 }, false, { id: D, count: 7 }, null],
    ['left swaps different items', { id: D, count: 5 }, { id: P, count: 2 }, false, { id: P, count: 2 }, { id: D, count: 5 }],
    ['left swaps tools (they do not stack)', { id: T, count: 1, dur: 3 }, { id: T, count: 1, dur: 9 }, false, { id: T, count: 1, dur: 9 }, { id: T, count: 1, dur: 3 }],
    ['right, empty cursor takes half', { id: D, count: 5 }, null, true, { id: D, count: 2 }, { id: D, count: 3 }],
    ['right takes a single item whole', { id: D, count: 1 }, null, true, null, { id: D, count: 1 }],
    ['right places one into an empty slot', null, { id: D, count: 5 }, true, { id: D, count: 1 }, { id: D, count: 4 }],
    ['right places one on the same item', { id: D, count: 2 }, { id: D, count: 1 }, true, { id: D, count: 3 }, null],
    ['right does nothing on a full stack', { id: D, count: 64 }, { id: D, count: 1 }, true, { id: D, count: 64 }, { id: D, count: 1 }],
    ['right does nothing on a different item', { id: D, count: 2 }, { id: P, count: 1 }, true, { id: D, count: 2 }, { id: P, count: 1 }],
  ];
  for (const [name, s, c, right, s2, c2] of cases) {
    const ref = slot(s && { ...s });
    const cur = clickSlot(ref, c && { ...c }, right);
    assert.deepEqual(ref.get(), s2, name + ' (slot)');
    assert.deepEqual(cur, c2, name + ' (cursor)');
  }
});

test('clickSlot: an output slot only gives, and accepts() limits what goes in', () => {
  const out = () => slot({ id: S, count: 4 }, { takeOnly: true });
  let ref = out();
  assert.deepEqual(clickSlot(ref, null, false), { id: S, count: 4 });
  assert.equal(ref.get(), null);
  ref = out();
  assert.deepEqual(clickSlot(ref, { id: S, count: 10 }, false), { id: S, count: 14 });
  assert.equal(ref.get(), null);
  ref = out();
  assert.deepEqual(clickSlot(ref, { id: S, count: 62 }, false), { id: S, count: 62 }, 'no room: nothing taken');
  assert.deepEqual(ref.get(), { id: S, count: 4 });
  ref = out();
  assert.deepEqual(clickSlot(ref, { id: D, count: 1 }, false), { id: D, count: 1 }, 'other item: nothing');
  assert.deepEqual(ref.get(), { id: S, count: 4 });
  ref = out();
  assert.deepEqual(clickSlot(ref, null, true), { id: S, count: 4 }, 'right-click takes it all too');
  ref = slot({ id: S, count: 4 }, { takeOnly: true });
  ref.get = () => null;
  assert.deepEqual(clickSlot(ref, { id: S, count: 1 }, false), { id: S, count: 1 }, 'nothing placed into an output');
  // accepts(): a slot that takes only coal.
  ref = slot(null, { accepts: (s) => s.id === I.COAL });
  assert.deepEqual(clickSlot(ref, { id: D, count: 3 }, false), { id: D, count: 3 });
  assert.equal(ref.get(), null);
  assert.deepEqual(clickSlot(ref, { id: D, count: 3 }, true), { id: D, count: 3 });
  assert.equal(clickSlot(ref, { id: I.COAL, count: 3 }, false), null);
  assert.deepEqual(ref.get(), { id: I.COAL, count: 3 });
  assert.deepEqual(clickSlot(ref, { id: D, count: 1 }, false), { id: D, count: 1 }, 'no swap for a refused item');
  assert.deepEqual(ref.get(), { id: I.COAL, count: 3 });
});

test('quickMove merges before using empty slots', () => {
  const from = slot({ id: D, count: 30 });
  const targets = [slot(null), slot({ id: P, count: 1 }), slot({ id: D, count: 50 }), slot(null), slot({ id: D, count: 60 })];
  quickMove(from, targets);
  assert.equal(from.get(), null);
  assert.deepEqual(targets.map((t) => t.get()), [{ id: D, count: 12 }, { id: P, count: 1 }, { id: D, count: 64 }, null, { id: D, count: 64 }]);
  // Not enough room: the rest stays.
  const from2 = slot({ id: D, count: 30 });
  const t2 = [slot({ id: D, count: 54 }), slot({ id: P, count: 1 })];
  quickMove(from2, t2);
  assert.deepEqual(from2.get(), { id: D, count: 20 });
  assert.deepEqual(t2[0].get(), { id: D, count: 64 });
  // A tool goes to an empty slot whole, with its durability.
  const from3 = slot({ id: T, count: 1, dur: 5 });
  const t3 = [slot({ id: T, count: 1, dur: 60 }), slot(null)];
  quickMove(from3, t3);
  assert.equal(from3.get(), null);
  assert.deepEqual(t3[1].get(), { id: T, count: 1, dur: 5 });
  // accepts() is honoured.
  const from4 = slot({ id: D, count: 3 });
  const t4 = [slot(null, { accepts: () => false })];
  quickMove(from4, t4);
  assert.deepEqual(from4.get(), { id: D, count: 3 });
  assert.equal(t4[0].get(), null);
});

test('seen grows on add and survives save and load', () => {
  const inv = new Inventory();
  assert.equal(inv.seen.size, 0);
  inv.add(B.LOG, 1);
  inv.add(I.COAL, 3);
  assert.ok(inv.seen.has(B.LOG) && inv.seen.has(I.COAL));
  inv.remove(I.COAL, 3);
  assert.ok(inv.seen.has(I.COAL), 'still seen after it is used up');
  // Saved separately; serialize() is unchanged.
  assert.ok(Array.isArray(inv.serialize()) && inv.serialize().length === 36);
  const save = JSON.parse(JSON.stringify({ inv: inv.serialize(), seen: [...inv.seen, 99999] }));
  const back = new Inventory(save.inv, save.seen);
  assert.deepEqual([...back.seen].sort((a, b) => a - b), [B.LOG, I.COAL].sort((a, b) => a - b), 'unknown ids dropped');
  // An old save has no seen: it is seeded from what the inventory holds.
  const old = new Inventory([{ id: P, count: 2 }, null, { id: S, count: 1 }]);
  assert.deepEqual([...old.seen].sort((a, b) => a - b), [P, S].sort((a, b) => a - b));
});

test('a saved grid comes back', () => {
  const g = new CraftGrid(2);
  g.cells[1] = { id: P, count: 3 };
  g.cells[2] = { id: T, count: 1, dur: 4 };
  const saved = JSON.parse(JSON.stringify(g.serialize()));
  const g2 = new CraftGrid(2);
  g2.load(saved);
  assert.deepEqual(g2.cells, g.cells);
  g2.cells[1].count = 9;
  assert.equal(g.cells[1].count, 3, 'a copy, not shared');
  g2.load(null);
  assert.ok(g2.cells.every((c) => c === null), 'no saved grid → empty');
});

test('unknown item ids in a saved grid are dropped', () => {
  const g = new CraftGrid(2);
  g.load([{ id: 99999, count: 3 }, { id: P, count: 2 }, { id: 0, count: 1 }, { id: S, count: 1 }, { id: P, count: 1 }]);
  assert.deepEqual(g.cells, [null, { id: P, count: 2 }, null, { id: S, count: 1 }]);
});

test('a recipe chosen from the book is forgotten once the grid is emptied', () => {
  // A mod recipe with the same layout as Planks: chosen from the book it wins, but once the grid
  // is emptied the same items laid by hand make the ordinary first match again.
  const mine = { out: [B.STONE, 1], in: [[B.LOG, 1]], mod: 'test' };
  RECIPES.push(mine);
  try {
    const inv = new Inventory();
    inv.add(B.LOG, 5);
    const g = new CraftGrid(2);
    // Emptied with returnTo.
    assert.equal(g.fill(mine, inv), true);
    assert.equal(g.result()?.recipe, mine);
    g.returnTo(inv);
    assert.equal(g.chosen, null, 'returnTo clears the choice');
    g.cells[0] = inv.take(B.LOG, 1);
    assert.equal(g.result()?.recipe, find(P));
    g.returnTo(inv);
    // Emptied by taking the output until nothing is left.
    assert.equal(g.fill(mine, inv), true);
    g.cells.find(Boolean).count = 2;
    inv.take(B.LOG, 1);
    assert.deepEqual(g.take(), { id: B.STONE, count: 1 });
    assert.equal(g.chosen, mine, 'still chosen while cells remain');
    assert.deepEqual(g.take(), { id: B.STONE, count: 1 });
    assert.equal(g.chosen, null, 'take clears the choice when the grid is left empty');
    g.cells[3] = inv.take(B.LOG, 1);
    assert.equal(g.result()?.recipe, find(P));
    // load() starts afresh too.
    g.returnTo(inv);
    assert.equal(g.fill(mine, inv), true);
    g.load([null, { id: B.LOG, count: 1 }, null, null]);
    assert.equal(g.chosen, null, 'load clears the choice');
    assert.equal(g.result()?.recipe, find(P));
  } finally {
    RECIPES.splice(RECIPES.indexOf(mine), 1);
  }
});

const newFurnace = () => ({ type: 'furnace', input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0 });

test('furnace slots: the fuel slot takes only fuels, the output only gives', () => {
  const f = newFurnace();
  const slots = furnaceSlots(f);
  assert.deepEqual(clickSlot(slots.fuel, { id: B.STONE, count: 2 }, false), { id: B.STONE, count: 2 });
  assert.equal(f.fuel, null);
  assert.equal(clickSlot(slots.fuel, { id: I.COAL, count: 2 }, false), null);
  assert.deepEqual(f.fuel, { id: I.COAL, count: 2 });
  assert.equal(clickSlot(slots.input, { id: B.STONE, count: 2 }, false), null, 'the input takes anything');
  assert.deepEqual(f.input, { id: B.STONE, count: 2 });
  f.output = { id: I.IRON_INGOT, count: 3 };
  assert.deepEqual(clickSlot(slots.output, { id: B.DIRT, count: 1 }, false), { id: B.DIRT, count: 1 });
  assert.deepEqual(clickSlot(slots.output, null, false), { id: I.IRON_INGOT, count: 3 });
  assert.equal(f.output, null);
  // A different input starts the cooking over.
  f.input = { id: I.RAW_IRON, count: 1 }; f.cook = 5;
  clickSlot(slots.input, { id: I.RAW_GOLD, count: 1 }, false);
  assert.equal(f.cook, 0);
});

test('furnace shift-click routing from the inventory', () => {
  const route = (stack, f = newFurnace()) => {
    const slots = furnaceSlots(f);
    const from = slot({ ...stack });
    quickMove(from, furnaceTargets(from.get(), slots));
    return { f, left: from.get() };
  };
  // Coal with an empty input goes to the fuel slot.
  let r = route({ id: I.COAL, count: 5 });
  assert.deepEqual(r.f.fuel, { id: I.COAL, count: 5 });
  assert.equal(r.f.input, null);
  assert.equal(r.left, null);
  // Raw iron goes to the input.
  r = route({ id: I.RAW_IRON, count: 3 });
  assert.deepEqual(r.f.input, { id: I.RAW_IRON, count: 3 });
  assert.equal(r.f.fuel, null);
  // Stone neither smelts nor burns: it stays.
  r = route({ id: B.STONE, count: 7 });
  assert.deepEqual(r.left, { id: B.STONE, count: 7 });
  assert.equal(r.f.input, null);
  assert.equal(r.f.fuel, null);
  // A log smelts (to charcoal) and burns: input first, then fuel once the input holds something else.
  r = route({ id: B.LOG, count: 4 });
  assert.deepEqual(r.f.input, { id: B.LOG, count: 4 });
  const f = newFurnace();
  f.input = { id: I.RAW_IRON, count: 1 };
  r = route({ id: B.LOG, count: 4 }, f);
  assert.deepEqual(r.f.fuel, { id: B.LOG, count: 4 });
  assert.deepEqual(r.f.input, { id: I.RAW_IRON, count: 1 });
  // Raw iron onto raw iron merges.
  r = route({ id: I.RAW_IRON, count: 2 }, f);
  assert.deepEqual(r.f.input, { id: I.RAW_IRON, count: 3 });
});

test('chest shift-click moves both ways, merging first', () => {
  const chest = { type: 'chest', slots: new Array(27).fill(null) };
  const cs = chestSlots(chest);
  const inv = new Inventory();
  const is = slotRefs(inv.slots);
  chest.slots[4] = { id: D, count: 60 };
  inv.slots[10] = { id: D, count: 10 };
  // Inventory → chest: tops up the 60 first, the rest in the first empty slot.
  quickMove(is[10], cs);
  assert.equal(inv.slots[10], null);
  assert.deepEqual(chest.slots[4], { id: D, count: 64 });
  assert.deepEqual(chest.slots[0], { id: D, count: 6 });
  // Chest → inventory: merges onto what the inventory has.
  inv.slots[20] = { id: D, count: 50 };
  quickMove(cs[4], is);
  assert.equal(chest.slots[4], null);
  assert.deepEqual(inv.slots[20], { id: D, count: 64 });
  assert.equal(inv.countOf(D), 64 + 50);
  assert.equal(chest.slots.filter(Boolean).length, 1);
});

// ---------- useUp (section 5, task 2) ----------

test('useUp: the last soup leaves its bowl in the slot', () => {
  const inv = new Inventory();
  inv.slots[4] = { id: I.TOMATO_SOUP, count: 1 };
  assert.equal(inv.useUp(4), null);
  assert.deepEqual(inv.slots[4], { id: I.BOWL, count: 1 });
  assert.ok(inv.seen.has(I.BOWL));
});

test('useUp: soup from a stack puts the bowl elsewhere', () => {
  const inv = new Inventory();
  inv.slots[0] = { id: I.TOMATO_SOUP, count: 3 };
  assert.equal(inv.useUp(0), null);
  assert.deepEqual(inv.slots[0], { id: I.TOMATO_SOUP, count: 2 });
  assert.deepEqual(tally(inv), [[I.BOWL, 1], [I.TOMATO_SOUP, 2]].sort((a, b) => a[0] - b[0]));
  // A second bowl joins the first.
  inv.useUp(0);
  assert.equal(inv.countOf(I.BOWL), 2);
  assert.equal(inv.slots.filter((s) => s?.id === I.BOWL).length, 1);
});

test('useUp: with no room the bowl is given back', () => {
  const inv = new Inventory();
  inv.slots[0] = { id: I.TOMATO_SOUP, count: 3 };
  fillWith(inv, B.DIRT);
  assert.deepEqual(inv.useUp(0), { id: I.BOWL, count: 1 });
  assert.deepEqual(inv.slots[0], { id: I.TOMATO_SOUP, count: 2 });
  assert.equal(inv.countOf(I.BOWL), 0);
});

test('useUp: an apple leaves nothing behind, and an empty slot gives nothing', () => {
  const inv = new Inventory();
  inv.slots[2] = { id: I.APPLE, count: 1 };
  assert.equal(inv.useUp(2), null);
  assert.equal(inv.slots[2], null);
  assert.deepEqual(tally(inv), []);
  inv.slots[3] = { id: I.APPLE, count: 5 };
  assert.equal(inv.useUp(3), null);
  assert.deepEqual(inv.slots[3], { id: I.APPLE, count: 4 });
  assert.equal(inv.useUp(9), null);
});

test('a crafted or added armor piece comes at full durability; a worn one keeps its own', () => {
  const g = new CraftGrid(3);
  for (const i of [0, 2, 3, 5]) g.cells[i] = { id: I.IRON_INGOT, count: 2 };
  assert.deepEqual(g.result()?.out, [I.BOOTS_IRON, 1]);
  const inv = new Inventory();
  assert.equal(g.takeAll(inv), 2);
  assert.deepEqual(inv.slots.filter(Boolean), [{ id: I.BOOTS_IRON, count: 1, dur: 220 }, { id: I.BOOTS_IRON, count: 1, dur: 220 }]);
  inv.add(I.HELMET_SKY, 1, 5);
  assert.deepEqual(inv.slots.filter(Boolean)[2], { id: I.HELMET_SKY, count: 1, dur: 5 });
});

// ---------- achievement hooks (section 6, task 4) ----------

test('onCraft: called with the output stack by take(), once per set by takeAll, never for no match', () => {
  const g = new CraftGrid(2);
  const got = [];
  g.onCraft = (s) => got.push(s);
  g.cells[0] = { id: P, count: 1 };
  g.cells[2] = { id: P, count: 1 };
  const s = g.take();
  assert.deepEqual(got, [s]);
  assert.deepEqual(s, { id: S, count: 4 });
  got.length = 0;
  g.cells[0] = { id: P, count: 3 };
  g.cells[2] = { id: P, count: 3 };
  assert.equal(g.takeAll(new Inventory()), 3);
  assert.equal(got.length, 3);
  assert.ok(got.every((x) => x.id === S && x.count === 4));
  got.length = 0;
  g.cells[0] = { id: I.STICK, count: 1 };
  assert.equal(g.take(), null);
  assert.equal(g.takeAll(new Inventory()), 0);
  assert.deepEqual(got, []);
});

test('onHeld: add when something went in, not when nothing fitted; useUp with the bowl; noteHeld for each held id', () => {
  const inv = new Inventory();
  const got = [];
  inv.onHeld = (id) => got.push(id);
  inv.add(B.DIRT, 3);
  assert.deepEqual(got, [B.DIRT]);
  got.length = 0;
  const full = new Inventory();
  fillWith(full, B.STONE);
  full.onHeld = (id) => got.push(id);
  assert.equal(full.add(B.DIRT, 1), 1);
  assert.deepEqual(got, []);
  inv.slots[5] = { id: I.TOMATO_SOUP, count: 1 };
  inv.useUp(5);
  assert.deepEqual(got, [I.BOWL]);
  got.length = 0;
  inv.slots[6] = { id: I.TOMATO_SOUP, count: 2 };
  inv.useUp(6);
  assert.deepEqual(got, [I.BOWL]);
  got.length = 0;
  inv.noteHeld();
  assert.deepEqual(new Set(got), new Set([B.DIRT, I.BOWL, I.TOMATO_SOUP]));
  assert.equal(got.length, inv.slots.filter(Boolean).length);
});

test('onHeld is not set while the constructor notes what a save held', () => {
  const inv = new Inventory([{ id: B.DIRT, count: 1 }]);
  assert.equal(inv.onHeld, null);
  assert.ok(inv.seen.has(B.DIRT));
});

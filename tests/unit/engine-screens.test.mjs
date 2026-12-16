// Screens and inventories in the engine (multiplayer step 1): the player's game names a slot
// ({ area, i }) and the engine does the click, the shift-move, the recipe book and the checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';
import { RECIPES } from '../../src/recipes.js';

const Y = 193;
function setup(mode = 'survival') {
  const events = [];
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode, sink: (id, type, data) => events.push({ type, data }) });
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, events };
}
const click = (e, area, i, right = false, shift = false) => e.act(LOCAL, { t: 'slot', ref: { area, i }, right, shift });

test('click picks up and puts down', () => {
  const { e, ps } = setup();
  ps.inv.slots[10] = { id: B.DIRT, count: 7 };
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  click(e, 'inv', 10);
  assert.deepEqual(ps.cursor, { id: B.DIRT, count: 7 });
  click(e, 'inv', 12);
  assert.equal(ps.cursor, null);
  assert.deepEqual(ps.inv.slots[12], { id: B.DIRT, count: 7 });
});

test('right click splits', () => {
  const { e, ps } = setup();
  ps.inv.slots[10] = { id: B.DIRT, count: 7 };
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  click(e, 'inv', 10, true);
  assert.equal(ps.cursor.count, 4);
  assert.equal(ps.inv.slots[10].count, 3);
});

test('a click with no screen open does nothing', () => {
  const { e, ps } = setup();
  ps.inv.slots[10] = { id: B.DIRT, count: 7 };
  click(e, 'inv', 10);
  assert.equal(ps.cursor, null);
});

test('shift-click from the inventory to a chest', () => {
  const { e, ps } = setup();
  e.world.setBlock(8, Y, 7, B.CHEST);
  ps.inv.slots[10] = { id: B.DIRT, count: 7 };
  assert.equal(e.act(LOCAL, { t: 'screen.open', kind: 'chest', pos: [8, Y, 7] }), true);
  click(e, 'inv', 10, false, true);
  assert.equal(ps.inv.slots[10], null);
  assert.deepEqual(e.world.dataAt(8, Y, 7).slots[0], { id: B.DIRT, count: 7 });
});

test('armor slot refuses a sword', () => {
  const { e, ps } = setup();
  ps.inv.slots[10] = { id: I.SWORD_STONE, count: 1, dur: 10 };
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  click(e, 'inv', 10);
  click(e, 'armor', 0);
  assert.equal(ps.inv.armor[0], null);
  assert.equal(ps.cursor.id, I.SWORD_STONE);
});

test('recipe book fills the grid; taking the result fires craft once per take', async () => {
  globalThis.__crafts = [];
  const r = await loadMod('t_engine_screens', `export default (api) => { api.events.on('craft', (p) => globalThis.__crafts.push(p.count)); }`);
  assert.equal(r.ok, true);
  const { e, ps } = setup();
  ps.inv.slots[0] = { id: B.LOG, count: 1 };
  ps.inv.noteHeld();
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  const planks = RECIPES.findIndex((rc) => rc.in.length === 1 && rc.out[0] === B.PLANKS);
  assert.ok(planks >= 0);
  assert.equal(e.act(LOCAL, { t: 'book', recipe: planks, all: false }), true);
  assert.equal(ps.grid.result().out[0], B.PLANKS);
  click(e, 'out', 0);
  assert.equal(ps.cursor.id, B.PLANKS);
  await new Promise((res) => setTimeout(res, 0));
  assert.deepEqual(globalThis.__crafts, [4]);
});

test('closing a screen returns the cursor and grid', () => {
  const { e, ps } = setup();
  ps.inv.slots[10] = { id: B.DIRT, count: 7 };
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  click(e, 'inv', 10);
  click(e, 'grid', 0, true);
  e.act(LOCAL, { t: 'screen.close' });
  assert.equal(ps.cursor, null);
  assert.ok(ps.grid.isEmpty());
  assert.equal(ps.inv.countOf(B.DIRT), 7);
  assert.equal(ps.screen, null);
});

test('a chest broken while open closes the screen and drops its items', () => {
  const { e, ps, events } = setup('creative');
  e.world.setBlock(8, Y, 7, B.CHEST);
  e.act(LOCAL, { t: 'screen.open', kind: 'chest', pos: [8, Y, 7] });
  e.world.dataAt(8, Y, 7).slots[3] = { id: B.DIRT, count: 5 };
  e.world.setBlock(8, Y, 7, B.AIR);
  assert.equal(ps.screen, null);
  assert.ok(events.some((v) => v.type === EV.SCREEN && v.data.kind === null));
  assert.ok(e.entities.items.some((it) => it.id === B.DIRT && it.count === 5));
});

test('walking out of reach closes a furnace screen', () => {
  const { e, ps } = setup();
  e.world.setBlock(8, Y, 7, B.FURNACE);
  e.act(LOCAL, { t: 'screen.open', kind: 'furnace', pos: [8, Y, 7] });
  ps.body.pos = [8.5, Y, 30.5];
  e.checkScreens();
  assert.equal(ps.screen, null);
});

test('creative take puts a full stack in the selected slot', () => {
  const { e, ps } = setup('creative');
  e.act(LOCAL, { t: 'screen.open', kind: 'inventory' });
  e.act(LOCAL, { t: 'creative.take', id: B.BRICK });
  assert.deepEqual(ps.inv.slots[ps.selected], { id: B.BRICK, count: 64 });
});

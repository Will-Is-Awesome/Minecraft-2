// Breaking and placing in the engine (multiplayer step 1): the player's game sends `dig`, `break`
// and `place`; the engine checks reach, timing and what is there, and changes the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { I } from '../../src/items.js';

// Flat world: grass top at y 192, the player stands at (8.5, 193, 8.5) looking along -z.
const Y = 193;
function setup(mode = 'survival') {
  const events = [];
  let now = 100;
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode, sink: (id, type, data) => events.push({ id, type, data }), clock: () => now });
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  ps.body.yaw = 0; ps.body.pitch = 0;
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, events, wait: (s) => { now += s; } };
}
// A look hit on the block at x, y, z, from its +z side.
const hitAt = (e, x, y, z, normal = [0, 0, 1]) => ({ x, y, z, id: e.world.getBlock(x, y, z), normal, point: null, box: null });

test('break with a stone pickaxe drops cobble', () => {
  const { e, ps, wait } = setup();
  e.world.setBlock(8, Y, 6, B.STONE);
  ps.inv.slots[0] = { id: I.PICK_STONE, count: 1, dur: 100 };
  const h = hitAt(e, 8, Y, 6);
  e.act(LOCAL, { t: 'dig', hit: h });
  wait(5);
  assert.equal(e.act(LOCAL, { t: 'break', hit: h }), true);
  assert.equal(e.world.getBlock(8, Y, 6), B.AIR);
  assert.ok(e.entities.items.some((it) => it.id === B.COBBLE));
});

test('break out of reach is refused', () => {
  const { e, wait } = setup();
  e.world.setBlock(8, Y, 0, B.DIRT);
  const h = hitAt(e, 8, Y, 0);
  e.act(LOCAL, { t: 'dig', hit: h });
  wait(5);
  assert.equal(e.act(LOCAL, { t: 'break', hit: h }), false);
  assert.equal(e.world.getBlock(8, Y, 0), B.DIRT);
});

test('survival break too soon is refused', () => {
  const { e } = setup();
  e.world.setBlock(8, Y, 6, B.STONE);
  const h = hitAt(e, 8, Y, 6);
  e.act(LOCAL, { t: 'dig', hit: h });
  assert.equal(e.act(LOCAL, { t: 'break', hit: h }), false);
  assert.equal(e.world.getBlock(8, Y, 6), B.STONE);
});

test('a break of a block that changed is refused', () => {
  const { e, wait } = setup();
  e.world.setBlock(8, Y, 6, B.DIRT);
  const h = hitAt(e, 8, Y, 6);
  e.act(LOCAL, { t: 'dig', hit: h });
  e.world.setBlock(8, Y, 6, B.STONE);
  wait(30);
  assert.equal(e.act(LOCAL, { t: 'break', hit: h }), false);
  assert.equal(e.world.getBlock(8, Y, 6), B.STONE);
});

test('creative break drops nothing', () => {
  const { e } = setup('creative');
  e.world.setBlock(8, Y, 6, B.STONE);
  assert.equal(e.act(LOCAL, { t: 'break', hit: hitAt(e, 8, Y, 6) }), true);
  assert.equal(e.entities.items.length, 0);
});

test('tool wears and breaks', () => {
  const { e, ps, events, wait } = setup();
  e.world.setBlock(8, Y, 6, B.STONE);
  ps.inv.slots[0] = { id: I.PICK_STONE, count: 1, dur: 1 };
  const h = hitAt(e, 8, Y, 6);
  e.act(LOCAL, { t: 'dig', hit: h });
  wait(5);
  assert.equal(e.act(LOCAL, { t: 'break', hit: h }), true);
  assert.equal(ps.inv.slots[0], null);
  assert.ok(events.some((v) => v.type === EV.TOAST && v.data.text === 'Your tool broke!'));
  assert.ok(events.some((v) => v.type === EV.SOUND && v.data.name === 'break'));
  assert.ok(events.some((v) => v.type === EV.INVENTORY));
});

test('harvest hint toasts once', () => {
  const { e, events, wait } = setup();
  for (const z of [6, 5]) {
    e.world.setBlock(8, Y, z, B.STONE);
    const h = hitAt(e, 8, Y, z);
    e.act(LOCAL, { t: 'dig', hit: h });
    wait(30);
    assert.equal(e.act(LOCAL, { t: 'break', hit: h }), true);
  }
  assert.equal(events.filter((v) => v.type === EV.TOAST && /needs a pickaxe/.test(v.data.text)).length, 1);
});

test('placing a slab on a slab merges', () => {
  const { e, ps } = setup();
  e.world.setBlock(8, Y, 5, B.STONE_SLAB);
  ps.inv.slots[0] = { id: B.STONE_SLAB, count: 2 };
  const h = { ...hitAt(e, 8, Y, 5), normal: [0, 1, 0] };
  assert.equal(e.act(LOCAL, { t: 'place', hit: h }), true);
  assert.equal(e.world.getBlock(8, Y, 5), BLOCKS[B.STONE_SLAB].base);
  assert.equal(ps.inv.slots[0].count, 1);
});

test('placing into the player is refused', () => {
  const { e, ps } = setup();
  e.world.setBlock(8, Y - 1, 8, B.STONE);
  ps.inv.slots[0] = { id: B.STONE, count: 2 };
  const h = { ...hitAt(e, 8, Y - 1, 8), normal: [0, 1, 0] };
  assert.equal(e.act(LOCAL, { t: 'place', hit: h }), false);
  assert.equal(e.world.getBlock(8, Y, 8), B.AIR);
});

test('select changes the held slot', () => {
  const { e, ps } = setup();
  e.act(LOCAL, { t: 'select', slot: 4 });
  assert.equal(ps.selected, 4);
  e.act(LOCAL, { t: 'select', slot: 11 });
  assert.equal(ps.selected, 2);
});

test('blockBroken and blockPlaced reach mods with by null', async () => {
  globalThis.__heard = [];
  const r = await loadMod('t_engine_blocks', `export default (api) => {
    api.events.on('blockBroken', (p) => globalThis.__heard.push(['broken', p.by]));
    api.events.on('blockPlaced', (p) => globalThis.__heard.push(['placed', p.by]));
  }`);
  assert.equal(r.ok, true);
  const { e, ps } = setup('creative');
  e.world.setBlock(8, Y, 6, B.STONE);
  e.act(LOCAL, { t: 'break', hit: hitAt(e, 8, Y, 6) });
  ps.inv.slots[0] = { id: B.DIRT, count: 1 };
  e.world.setBlock(8, Y - 1, 6, B.STONE);
  e.act(LOCAL, { t: 'place', hit: { ...hitAt(e, 8, Y - 1, 6), normal: [0, 1, 0] } });
  assert.deepEqual(globalThis.__heard, [['broken', null], ['placed', null]]);
});

// Right-click in the engine (multiplayer step 1): one press (`use`) does what a right-click press
// did in the page: mods' useItem, open a block's screen, open or close a door, scoop or pour; a held
// right-click places or tills (`place`); eating takes 1.4 s of holding (`eatStart`, `eat`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { I, ITEMS } from '../../src/items.js';

const Y = 193;
function setup(mode = 'survival') {
  let now = 100;
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode, clock: () => now });
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  ps.body.yaw = 0; ps.body.pitch = 0;
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, wait: (s) => { now += s; } };
}
const hitAt = (e, x, y, z, normal = [0, 0, 1]) => ({ x, y, z, id: e.world.getBlock(x, y, z), normal, point: null, box: null });

test('use on a furnace opens it, not when sneaking', () => {
  const { e } = setup();
  e.world.setBlock(8, Y, 6, B.FURNACE);
  const h = hitAt(e, 8, Y, 6);
  assert.deepEqual(e.act(LOCAL, { t: 'use', hit: h }), { spent: true, screen: { kind: 'furnace', pos: [8, Y, 6] } });
  assert.deepEqual(e.act(LOCAL, { t: 'use', hit: h, sneaking: true }), { spent: false, screen: null });
});

test('use on a door toggles it and is spent', () => {
  const { e } = setup();
  const door = Object.keys(B).find((k) => BLOCKS[B[k]]?.door && BLOCKS[B[k]]?.toggle);
  const id = B[door];
  e.world.setBlock(8, Y - 1, 6, B.STONE);
  const ps = e.players.get(LOCAL);
  ps.inv.slots[0] = { id, count: 1 };
  assert.equal(e.act(LOCAL, { t: 'place', hit: hitAt(e, 8, Y - 1, 6, [0, 1, 0]) }), true);
  const before = e.world.getBlock(8, Y, 6);
  const r = e.act(LOCAL, { t: 'use', hit: hitAt(e, 8, Y, 6) });
  assert.equal(r.spent, true);
  assert.notEqual(e.world.getBlock(8, Y, 6), before);
});

test('an empty bucket scoops and is spent; with nothing in reach it is not', () => {
  const { e, ps } = setup();
  ps.inv.slots[0] = { id: I.BUCKET, count: 1 };
  assert.equal(e.act(LOCAL, { t: 'use', hit: null }).spent, false);
  e.world.setBlock(8, Y, 7, B.WATER);
  ps.body.pitch = -0.6;
  assert.equal(e.act(LOCAL, { t: 'use', hit: null }).spent, true);
  assert.equal(ps.inv.slots[0].id, I.WATER_BUCKET);
});

test('eating before 1.4 s is refused; after, hunger rises', () => {
  const { e, ps, wait } = setup();
  ps.body.hunger = 10;
  ps.inv.slots[0] = { id: I.BREAD, count: 2 };
  e.act(LOCAL, { t: 'eatStart' });
  wait(0.5);
  assert.equal(e.act(LOCAL, { t: 'eat' }), false);
  assert.equal(ps.body.hunger, 10);
  wait(1);
  assert.equal(e.act(LOCAL, { t: 'eat' }), true);
  assert.ok(ps.body.hunger > 10);
  assert.equal(ps.inv.slots[0].count, 1);
});

test('a hoe tills grass', () => {
  const { e, ps } = setup();
  ps.inv.slots[0] = { id: Object.values(I).find((v) => ITEMS[v]?.tool?.type === 'hoe'), count: 1, dur: 50 };
  assert.equal(e.act(LOCAL, { t: 'place', hit: hitAt(e, 8, Y - 1, 6, [0, 1, 0]) }), true);
  assert.notEqual(e.world.getBlock(8, Y - 1, 6), B.GRASS);
});

test('seeds plant only on farmland', () => {
  const { e, ps } = setup();
  const seed = Object.values(I).find((v) => ITEMS[v]?.plants !== undefined && !ITEMS[v]?.food);
  ps.inv.slots[0] = { id: seed, count: 4 };
  assert.equal(e.act(LOCAL, { t: 'place', hit: hitAt(e, 8, Y - 1, 6, [0, 1, 0]) }), false);
});

test('pick in creative fills the slot with 64', () => {
  const { e, ps } = setup('creative');
  e.world.setBlock(8, Y, 6, B.BRICK);
  e.act(LOCAL, { t: 'pick', hit: hitAt(e, 8, Y, 6) });
  assert.deepEqual(ps.inv.slots[ps.selected], { id: B.BRICK, count: 64 });
});

test('throw drops one from the held stack, or all', () => {
  const { e, ps } = setup();
  ps.inv.slots[0] = { id: B.DIRT, count: 5 };
  e.act(LOCAL, { t: 'throw', all: false });
  assert.equal(ps.inv.slots[0].count, 4);
  e.act(LOCAL, { t: 'throw', all: true });
  assert.equal(ps.inv.slots[0], null);
  assert.equal(e.entities.items.reduce((n, it) => n + it.count, 0), 5);
});

test("a mod's preventDefault stops the use", async () => {
  const r = await loadMod('t_engine_use', `export default (api) => {
    api.events.on('useItem', (ev) => { if (ev.hit && ev.hit.id === api.id('FURNACE')) ev.preventDefault(); });
  }`);
  assert.equal(r.ok, true);
  const { e } = setup();
  e.world.setBlock(8, Y, 6, B.FURNACE);
  assert.deepEqual(e.act(LOCAL, { t: 'use', hit: hitAt(e, 8, Y, 6) }), { spent: true, prevented: true, screen: null });
});

test('a player on a server (no client) sneaks as their last right-click said', () => {
  const { e } = setup();
  const g = e.modGame(LOCAL); // a server's player game has no client
  assert.equal(g.sneaking(), false);
  e.act(LOCAL, { t: 'use', hit: null, sneaking: true });
  assert.equal(g.sneaking(), true);
  e.act(LOCAL, { t: 'use', hit: null });
  assert.equal(g.sneaking(), false);
});

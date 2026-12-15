// The rules a server can set (multiplayer step 5): the day and weather cycles, creatures appearing,
// and whether a player who dies keeps what they carry. Single-player never changes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { LIT } from '../../src/world.js';
import { B } from '../../src/blocks.js';

function setup() {
  const events = [];
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', sink: (id, type, data) => events.push({ id, type, data }) });
  const a = e.addPlayer(LOCAL, null);
  const p = a.body.pos;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) e.world.ensure((Math.floor(p[0]) >> 4) + dx, (Math.floor(p[2]) >> 4) + dz, LIT);
  a.inv.slots.fill(null);
  return { e, a, events };
}

test('the rules start as single-player has always played', () => {
  const { e } = setup();
  assert.deepEqual(e.rules, { pvp: false, keepInventory: true, mobSpawning: true, dayCycle: true, weatherCycle: true });
});

test('with the day cycle off, time stands still', () => {
  const { e } = setup();
  e.time = 0.25;
  e.tick(1);
  assert.ok(e.time > 0.25, 'time passes by default');
  e.rules.dayCycle = false;
  const t = e.time;
  for (let i = 0; i < 20; i++) e.tick(1);
  assert.equal(e.time, t);
});

test('with the weather cycle off, the weather stays as it is', () => {
  const { e } = setup();
  e.weather.type = 'clear';
  e.weather.timer = 0.01;
  e.rules.weatherCycle = false;
  for (let i = 0; i < 2000; i++) e.tick(0.05);
  assert.equal(e.weather.type, 'clear');
  assert.equal(e.weather.timer, 0.01);
  e.rules.weatherCycle = true;
  e.tick(0.05);
  assert.notEqual(e.weather.type, 'clear', 'with the cycle on it turns');
});

test('with mob spawning off, no creature is brought into the world', () => {
  const { e } = setup();
  let tries = 0;
  const real = e.entities.trySpawn.bind(e.entities);
  e.entities.trySpawn = (...args) => { tries++; return real(...args); };
  for (let i = 0; i < 100; i++) e.tick(0.05);
  assert.ok(tries >= 4, `spawning is tried about once a second (${tries})`);
  tries = 0;
  e.rules.mobSpawning = false;
  for (let i = 0; i < 100; i++) e.tick(0.05);
  assert.equal(tries, 0);
});

const kill = (ps) => { ps.body.invuln = 0; ps.body.damage(1000, null, 'void'); };

test('a player who dies keeps everything while inventories are kept', () => {
  const { e, a } = setup();
  a.inv.slots[0] = { id: B.DIRT, count: 12 };
  a.inv.slots[20] = { id: B.GLASS, count: 3 };
  kill(a);
  assert.ok(a.body.dead);
  assert.deepEqual(a.inv.slots[0], { id: B.DIRT, count: 12 });
  assert.deepEqual(a.inv.slots[20], { id: B.GLASS, count: 3 });
  assert.equal(e.entities.items.length, 0);
});

test('with inventories not kept, a player who dies drops what they carry and wear where they died', () => {
  const { e, a, events } = setup();
  e.rules.keepInventory = false;
  a.inv.slots[0] = { id: B.DIRT, count: 12 };
  a.inv.slots[20] = { id: B.GLASS, count: 3 };
  a.inv.armor[0] = { id: 300, count: 1, dur: 17 };
  a.cursor = { id: B.COBBLE, count: 2 };
  const at = [...a.body.pos];
  events.length = 0;
  kill(a);
  assert.ok(a.inv.slots.every((s) => s === null));
  assert.ok(a.inv.armor.every((s) => s === null));
  assert.equal(a.cursor, null);
  const dropped = e.entities.items.map((it) => [it.id, it.count, it.dur]).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(dropped, [[B.DIRT, 12, undefined], [B.GLASS, 3, undefined], [B.COBBLE, 2, undefined], [300, 1, 17]].sort((x, y) => x[0] - y[0]));
  for (const it of e.entities.items) assert.ok(Math.hypot(it.body.pos[0] - at[0], it.body.pos[2] - at[2]) < 1.5, 'where they died');
  assert.ok(events.some((ev) => ev.type === EV.INVENTORY));
  // Dead, they do not pick their own things straight back up.
  for (let i = 0; i < 40; i++) e.tick(0.05);
  assert.ok(a.inv.slots.every((s) => s === null));
});

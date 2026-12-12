// Movement and survival (multiplayer step 1): a player's game moves the body (Player.walk) and
// reports it with `move`; the engine checks the speed and runs hunger, air and damage
// (Player.survive) from the report. Death and respawn are the engine's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { Player } from '../../src/player.js';
import { World, LIT } from '../../src/world.js';
import { B } from '../../src/blocks.js';

const Y = 193;
function setup(mode = 'survival') {
  const events = [];
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode, sink: (id, type, data) => events.push({ type, data }) });
  const ps = e.addPlayer(LOCAL, null);
  ps.body.pos = [8.5, Y, 8.5];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, events };
}
// One frame: the game moves the body, then reports it.
function frame(e, ps, input, dt = 0.05) {
  const r = ps.body.walk(dt, input);
  return e.act(LOCAL, { t: 'move', dt, pos: ps.body.pos, vel: ps.body.vel, yaw: ps.body.yaw, pitch: ps.body.pitch, fly: ps.body.fly, ...r });
}
const still = { forward: false, back: false, left: false, right: false, jump: false, down: false, sprint: false };

test('move then survive equals update', () => {
  const mk = () => {
    const w = new World(9, {}, { type: 'flat' });
    w.ensure(0, 0, LIT);
    for (let y = 150; y < 240; y++) w.setBlock(4, y, 4, y < 150 ? B.STONE : B.AIR);
    const p = new Player(w);
    p.pos = [4.5, 230, 4.5];
    p.hunger = 15;
    return p;
  };
  const a = mk(), b = mk();
  for (let i = 0; i < 200; i++) {
    const inp = { ...still, forward: i % 3 === 0, jump: i % 7 === 0, sprint: i % 2 === 0 };
    a.update(0.05, inp);
    b.survive(0.05, b.walk(0.05, inp));
  }
  assert.deepEqual([b.pos, b.health, b.hunger, b.saturation, b.air], [a.pos, a.health, a.hunger, a.saturation, a.air]);
});

test('a too-fast move is snapped back', () => {
  const { e, ps } = setup();
  frame(e, ps, still);
  const before = [...ps.body.pos];
  const r = e.act(LOCAL, { t: 'move', dt: 0.05, pos: [before[0] + 20, before[1], before[2]], moved: 20, landedFall: 0 });
  assert.deepEqual(r.pos, before);
  assert.deepEqual(ps.body.pos, before);
});

test('a teleport between moves is not snapped back', () => {
  const { e, ps } = setup();
  frame(e, ps, still);
  ps.body.pos = [100.5, 200, 100.5];
  const r = frame(e, ps, still);
  assert.equal(r.pos, undefined);
  assert.ok(Math.abs(ps.body.pos[0] - 100.5) < 0.01);
});

test('fall damage comes from the reported landedFall', () => {
  const { e, ps } = setup();
  frame(e, ps, still);
  e.act(LOCAL, { t: 'move', dt: 0.05, pos: ps.body.pos, moved: 0, landedFall: 10 });
  assert.equal(ps.body.health, 13);
});

test('dying emits DEATH with the cause', () => {
  const { e, ps, events } = setup();
  frame(e, ps, still);
  ps.body.health = 2;
  e.act(LOCAL, { t: 'move', dt: 0.05, pos: ps.body.pos, moved: 0, landedFall: 10 });
  assert.equal(ps.body.dead, true);
  assert.deepEqual(events.filter((v) => v.type === EV.DEATH).map((v) => v.data), [{ cause: 'fall' }]);
});

test('respawn puts the body at the spawn with full health', () => {
  const { e, ps, events } = setup();
  ps.body.health = 0; ps.body.dead = true;
  e.act(LOCAL, { t: 'respawn' });
  assert.equal(ps.body.dead, false);
  assert.equal(ps.body.health, 20);
  assert.deepEqual([ps.body.pos[0], ps.body.pos[2]], e.spawn);
  assert.ok(events.some((v) => v.type === EV.RESPAWN));
});

test('peaceful refills hunger', () => {
  const { e, ps } = setup();
  e.difficulty = 'peaceful';
  ps.body.hunger = 10;
  for (let i = 0; i < 40; i++) frame(e, ps, still);
  assert.ok(ps.body.hunger > 10);
});

test('a step is measured from where the game says it started', () => {
  const { e, ps } = setup();
  frame(e, ps, still);
  ps.body.pos[0] += 30; // moved in place, between steps (as a test or a mod may)
  const from = [...ps.body.pos];
  const r = ps.body.walk(0.05, still);
  assert.equal(e.act(LOCAL, { t: 'move', dt: 0.05, from, pos: ps.body.pos, ...r }).pos, undefined);
});

test('flying a game reports is kept, in Survival too (as 2.5.3 does; step 2 checks it for other computers)', () => {
  const { e, ps } = setup('survival');
  ps.body.fly = true;
  for (let i = 0; i < 10; i++) frame(e, ps, still);
  assert.equal(ps.body.fly, true);
  assert.ok(ps.body.pos[1] > Y - 0.5, `stayed up: ${ps.body.pos[1]}`);
});

test('a step after flying stops, still gliding fast, is not refused at 30 fps', () => {
  const { e, ps } = setup('creative');
  ps.body.fly = true;
  frame(e, ps, still);
  const from = [...ps.body.pos];
  const pos = [from[0] + 0.67, from[1], from[2]];
  const r = e.act(LOCAL, { t: 'move', dt: 1 / 30, from, pos, vel: [20, 0, 0], yaw: 0, pitch: 0, fly: false, moved: 0.67, landedFall: 0 });
  assert.equal(r.pos, undefined, 'not sent back');
  assert.ok(Math.abs(ps.body.pos[0] - pos[0]) < 1e-9);
});

test('a step pushed by a knockback is not refused at 20 fps', () => {
  const { e, ps } = setup('survival');
  frame(e, ps, still);
  const from = [...ps.body.pos];
  const pos = [from[0] + 0.58, from[1], from[2]];
  const r = e.act(LOCAL, { t: 'move', dt: 0.05, from, pos, vel: [11.6, 0, 0], yaw: 0, pitch: 0, fly: false, moved: 0.58, landedFall: 0 });
  assert.equal(r.pos, undefined, 'not sent back');
});

test('a step far faster than anyone moves is still refused', () => {
  const { e, ps } = setup('survival');
  frame(e, ps, still);
  const from = [...ps.body.pos];
  const r = e.act(LOCAL, { t: 'move', dt: 0.05, from, pos: [from[0] + 5, from[1], from[2]], vel: [100, 0, 0], yaw: 0, pitch: 0, fly: false, moved: 5, landedFall: 0 });
  assert.deepEqual(r.pos, from);
});

test('dying with a table open closes it, drops the cursor and grid, and respawns at the spawn', () => {
  const { e, ps, events } = setup('survival');
  e.world.setBlock(8, Y, 7, B.CRAFTING_TABLE);
  assert.ok(e.act(LOCAL, { t: 'screen.open', kind: 'table', pos: [8, Y, 7] }));
  for (let i = 0; i < ps.inv.slots.length; i++) ps.inv.slots[i] = { id: B.COBBLE, count: 64 }; // nowhere to put things back
  ps.cursor = { id: B.DIRT, count: 5 };
  ps.tableGrid.cells[0] = { id: B.PLANKS, count: 3 };
  const before = e.entities.items.length;
  ps.body.damage(1000, null, 'void');
  assert.equal(ps.screen, null);
  assert.equal(ps.cursor, null);
  assert.ok(ps.tableGrid.cells.every((c) => !c));
  const dropped = e.entities.items.slice(before).map((it) => it.id);
  assert.ok(dropped.includes(B.DIRT) && dropped.includes(B.PLANKS), JSON.stringify(dropped));
  assert.ok(events.some((v) => v.type === 'death'));
  e.act(LOCAL, { t: 'respawn' });
  assert.equal(ps.body.dead, false);
  assert.equal(ps.body.health, 20);
  assert.equal(ps.body.pos[0], e.spawn[0]);
  assert.equal(ps.body.pos[2], e.spawn[1]);
});

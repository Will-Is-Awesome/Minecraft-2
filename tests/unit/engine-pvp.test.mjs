// Players hitting players (multiplayer step 5): only where the server's PvP rule is on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { LIT } from '../../src/world.js';
import { I, ITEMS } from '../../src/items.js';

function setup({ pvp = true } = {}) {
  const events = [];
  let now = 100;
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', sink: (id, type, data) => events.push({ id, type, data }), clock: () => now });
  e.rules.pvp = pvp;
  const a = e.addPlayer(LOCAL, null, { name: 'Ada' });
  const b = e.addPlayer('bo', null, { name: 'Bo' });
  const p = a.body.pos;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) e.world.ensure((Math.floor(p[0]) >> 4) + dx, (Math.floor(p[2]) >> 4) + dz, LIT);
  for (const ps of [a, b]) { ps.inv.slots.fill(null); ps.body.vel = [0, 0, 0]; ps.body.invuln = 0; }
  b.body.pos = [p[0] + 2, p[1], p[2]];
  return { e, a, b, events, wait: (s) => { now += s; } };
}
const hit = (e) => e.act(LOCAL, { t: 'attack', playerId: 'bo' });

test('with PvP off a player\'s hit does nothing to another player', () => {
  const { e, b } = setup({ pvp: false });
  assert.equal(hit(e), false);
  assert.equal(b.body.health, 20);
});

test('with PvP on a bare hand takes 1, a sword its damage, and the hit pushes away from the attacker', () => {
  const { e, a, b, events, wait } = setup();
  assert.equal(hit(e), true);
  assert.equal(b.body.health, 19);
  assert.ok(b.body.vel[0] > 0, 'pushed away');
  assert.ok(events.some((ev) => ev.id === 'bo' && ev.type === EV.HURT));
  wait(1); b.body.invuln = 0;
  a.inv.slots[a.selected] = { id: I.SWORD_WOOD, count: 1, dur: 20 };
  assert.equal(hit(e), true);
  assert.equal(b.body.health, 19 - ITEMS[I.SWORD_WOOD].tool.dmg);
  assert.equal(a.inv.slots[a.selected].dur, 19, 'the sword wears');
});

test('armor takes its share of a player\'s hit', () => {
  const { e, a, b } = setup();
  a.inv.slots[a.selected] = { id: I.SWORD_WOOD, count: 1, dur: 20 };
  const armor = Object.entries(ITEMS).filter(([, d]) => d?.armor).sort((x, y) => y[1].armor.points - x[1].armor.points)[0];
  b.inv.armor[armor[1].armor.slot ?? 1] = { id: Number(armor[0]), count: 1, dur: 50 };
  hit(e);
  const lost = 20 - b.body.health;
  assert.ok(lost > 0 && lost < ITEMS[I.SWORD_WOOD].tool.dmg, `armor reduced it (${lost})`);
});

test('no hit out of reach, during the cooldown, from the dead, on the dead, on Creative players or on oneself', () => {
  const far = setup();
  far.b.body.pos = [far.a.body.pos[0] + 9, far.a.body.pos[1], far.a.body.pos[2]];
  assert.equal(hit(far.e), false);
  assert.equal(far.b.body.health, 20);

  const cd = setup();
  assert.equal(hit(cd.e), true);
  cd.b.body.invuln = 0;
  assert.equal(hit(cd.e), false, 'too soon');
  assert.equal(cd.b.body.health, 19);

  const dead = setup();
  dead.a.body.dead = true;
  assert.equal(hit(dead.e), false);
  assert.equal(dead.b.body.health, 20);

  const gone = setup();
  gone.b.body.dead = true;
  assert.equal(hit(gone.e), false);

  const creative = setup();
  creative.e.act('bo', { t: 'mode', mode: 'creative' });
  assert.equal(hit(creative.e), false);
  assert.equal(creative.b.body.health, 20);

  const self = setup();
  assert.equal(self.e.act(LOCAL, { t: 'attack', playerId: LOCAL }), false);
  assert.equal(self.e.act(LOCAL, { t: 'attack', playerId: 'nobody' }), false);
  assert.equal(self.e.act(LOCAL, { t: 'attack', playerId: { x: 1 } }), false);
  assert.equal(self.a.body.health, 20);
});

test('a player struck down by another is told by whom', () => {
  const { e, b, events } = setup();
  b.body.health = 1;
  hit(e);
  assert.ok(b.body.dead);
  assert.deepEqual(events.find((ev) => ev.type === EV.DEATH).data, { cause: 'player', by: 'Ada' });
});

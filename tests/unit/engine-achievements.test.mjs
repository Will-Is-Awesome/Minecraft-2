// Achievements in the engine (multiplayer step 1): each player has their own tracker; the engine
// earns achievements from what that player does, in Survival only, and reports each unlock with
// an ACHIEVEMENT event to that player and asks its host to save soon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import * as achievements from '../../src/engine/achievements.js';
import { EV } from '../../src/engine/events.js';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';

const Y = 193;
function setup(mode = 'survival') {
  const events = [];
  let now = 100, saves = 0;
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode, sink: (id, type, data) => events.push({ id, type, data }), clock: () => now });
  e.onSaveSoon = () => { saves++; };
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  ps.body.yaw = 0; ps.body.pitch = 0;
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, events, wait: (s) => { now += s; }, saves: () => saves };
}
const hitAt = (e, x, y, z) => ({ x, y, z, id: e.world.getBlock(x, y, z), normal: [0, 0, 1], point: null, box: null });
function breakLog(e, ps, wait, id = LOCAL) {
  e.world.setBlock(8, Y, 6, B.LOG);
  const h = hitAt(e, 8, Y, 6);
  e.act(id, { t: 'dig', hit: h });
  wait(10);
  return e.act(id, { t: 'break', hit: h });
}
const unlocks = (events, id = LOCAL) => events.filter((v) => v.type === EV.ACHIEVEMENT && v.id === id).map((v) => v.data.id);

test('breaking a log earns the first achievement in survival only', () => {
  const s = setup('survival');
  assert.equal(breakLog(s.e, s.ps, s.wait), true);
  assert.deepEqual(unlocks(s.events), ['first_timber']);
  assert.ok(s.ps.tracker.has('first_timber'));
  assert.ok(s.saves() >= 1, 'asks for a save');

  const c = setup('creative');
  assert.equal(breakLog(c.e, c.ps, c.wait), true);
  assert.deepEqual(unlocks(c.events), []);
  assert.equal(c.ps.tracker.has('first_timber'), false);
});

test('achievements are per player', () => {
  const { e, ps, events, wait } = setup();
  const other = e.addPlayer('friend', null);
  other.body.pos = [8.5, Y, 12.5];
  assert.equal(breakLog(e, ps, wait), true);
  assert.ok(ps.tracker.has('first_timber'));
  assert.equal(other.tracker.has('first_timber'), false);
  assert.deepEqual(unlocks(events, 'friend'), []);
});

test('a mod grant in creative is refused', () => {
  const id = 't_ach_eng:won';
  return import('../../src/achievements.js').then(({ registerAchievement, achievementById }) => {
    if (!achievementById(id)) registerAchievement({ key: 'won', name: 'Won', hint: 'Win.' }, 't_ach_eng');
    const c = setup('creative');
    assert.equal(achievements.grant(c.e, c.ps, id), false);
    assert.equal(c.ps.tracker.has(id), false);
    const s = setup('survival');
    assert.equal(achievements.grant(s.e, s.ps, id), true);
    assert.deepEqual(unlocks(s.events), [id]);
    assert.equal(achievements.grant(s.e, s.ps, id), false, 'only once');
  });
});

test('armorChanged reaches mods when the worn pieces change', async () => {
  const r = await loadMod('t_ach_armor', `export default (api) => { api.events.on('armorChanged', (a) => { globalThis.__armorSeen = (globalThis.__armorSeen || []).concat([a]); }); }`, { modApi: '^1.4.0' });
  assert.equal(r.ok, true, r.error);
  const { e, ps } = setup();
  globalThis.__armorSeen = [];
  achievements.armorCheck(e, ps); // first look: remembers, says nothing
  achievements.armorCheck(e, ps);
  assert.equal(globalThis.__armorSeen.length, 0);
  ps.inv.armor[0] = { id: I.HELMET_IRON, count: 1, dur: 50 };
  achievements.armorCheck(e, ps);
  assert.equal(globalThis.__armorSeen.length, 1);
  achievements.armorCheck(e, ps);
  assert.equal(globalThis.__armorSeen.length, 1, 'no change, no event');
});

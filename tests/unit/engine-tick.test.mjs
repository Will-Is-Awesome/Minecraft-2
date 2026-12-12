// The engine's tick (multiplayer step 1): one simulation step for every player in the world.
// Random ticks reach the chunks near each player (a chunk near two players ticks once); creatures
// chase the nearest player in Survival; a dropped item goes to the player who touches it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { LIT, RANDOM_TICK } from '../../src/world.js';
import { B } from '../../src/blocks.js';

const Y = 193;
function setup() {
  const events = [];
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', sink: (id, type, data) => events.push({ id, type, data }) });
  const a = e.addPlayer(LOCAL, null);
  const b = e.addPlayer('friend', null);
  for (const ps of [a, b]) { ps.inv.slots.fill(null); ps.body.vel = [0, 0, 0]; }
  return { e, a, b, events };
}
const put = (e, ps, x, z) => {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) e.world.ensure((x >> 4) + dx, (z >> 4) + dz, LIT);
  ps.body.pos = [x + 0.5, Y, z + 0.5];
};
// Chunks given a random tick during one step, with how often.
function ticked(e, fn) {
  const seen = new Map();
  const real = e.world.randomTickChunk.bind(e.world);
  e.world.randomTickChunk = (c, rnd) => { const k = `${c.cx},${c.cz}`; seen.set(k, (seen.get(k) || 0) + 1); return real(c, rnd); };
  fn();
  e.world.randomTickChunk = real;
  return seen;
}

test('random ticks reach chunks near each of two players', () => {
  const { e, a, b } = setup();
  put(e, a, 8, 8);
  put(e, b, 8 + 16 * 20, 8);
  const seen = ticked(e, () => e.tick(RANDOM_TICK));
  assert.ok(seen.has('0,0'), 'near the first');
  assert.ok(seen.has('20,0'), 'near the second');
});

test('a chunk shared by two players ticks once', () => {
  const { e, a, b } = setup();
  put(e, a, 8, 8);
  put(e, b, 9, 9);
  const seen = ticked(e, () => e.tick(RANDOM_TICK));
  assert.ok(seen.size > 0);
  for (const [k, n] of seen) assert.equal(n, 1, `chunk ${k}`);
});

test('a mob targets the nearest survival player', () => {
  const { e, a, b } = setup();
  put(e, a, 8, 8);
  put(e, b, 8, 8);
  a.body.pos = [4.5, Y, 8.5];
  b.body.pos = [14.5, Y, 8.5];
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = Y; y < Y + 4; y++) e.world.setBlock(x, y, z, B.AIR);
  e.time = 0.75; // night: hollows stay
  const m = e.entities.spawnMob('hollow', 11.5, Y, 8.5); // 3 from b, 7 from a
  for (let i = 0; i < 10; i++) e.tick(0.05);
  assert.ok(m.pos[0] > 11.5, `towards the friend: ${m.pos[0]}`);
  // A nearer player in Creative is not chased.
  b.mode = 'creative';
  const m2 = e.entities.spawnMob('hollow', 11.5, Y, 8.5);
  for (let i = 0; i < 10; i++) e.tick(0.05);
  assert.ok(m2.pos[0] < 11.5, `towards the survival player: ${m2.pos[0]}`);
});

test('an item is picked up by the player who touches it', () => {
  const { e, a, b, events } = setup();
  put(e, a, 8, 8);
  put(e, b, 8, 8);
  a.body.pos = [2.5, Y, 2.5];
  b.body.pos = [12.5, Y, 12.5];
  e.entities.spawnItem(B.DIRT, 3, 12.5, Y + 0.3, 12.5);
  e.entities.items[e.entities.items.length - 1].age = 1;
  e.entities.items[e.entities.items.length - 1].body.vel = [0, 0, 0];
  e.tick(0.05);
  const n = (ps) => ps.inv.slots.reduce((t, s) => t + (s && s.id === B.DIRT ? s.count : 0), 0);
  assert.equal(n(b), 3);
  assert.equal(n(a), 0);
  assert.ok(events.some((v) => v.id === 'friend' && v.type === EV.INVENTORY));
});

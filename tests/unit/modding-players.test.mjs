// Mod API 2.0 players: on the server side every event about a player carries that player as a
// handle the mod can act on; api.players lists them; on a client api.player is you, read-only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { connectServer, connectClient } from '../../src/modding.js';
import { Engine } from '../../src/engine/engine.js';
import * as rules from '../../src/engine/blocks-rules.js';
import { B } from '../../src/blocks.js';

const Y = 193;
const r = await loadMod('t_players', `export default (api) => {
  (globalThis.__pl ||= {})[api.side] = api;
  if (api.side === 'server') {
    api.achievements.register('hi', { name: 'Hi', hint: 'Say hi' });
    api.events.on('blockBroken', (e) => { globalThis.__broke = e.player; });
  }
}`, { sides: ['server', 'client'] });
const S = () => globalThis.__pl.server, C = () => globalThis.__pl.client;

function setup() {
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', sink: () => {} });
  const a = e.addPlayer('a', null, { name: 'Ada' }), b = e.addPlayer('b', null, { name: 'Bo' });
  for (const ps of [a, b]) { ps.inv.slots.fill(null); ps.body.pos = [8.5, Y, 8.5]; }
  connectServer(e.modServer());
  connectClient(e.modGame('a', {}));
  return { e, a, b };
}
const count = (ps, id) => ps.inv.slots.reduce((t, s) => t + (s && s.id === id ? s.count : 0), 0);

test('the test mod loaded', () => assert.equal(r.ok, true, r.error));

test('events carry the player who did it', () => {
  const { e, b } = setup();
  e.world.setBlock(9, Y, 9, B.DIRT);
  rules.breakBlock(e, b, { hit: [9, Y, 9], id: B.DIRT, normal: [0, 1, 0] });
  assert.equal(globalThis.__broke?.name, 'Bo');
});

test('a handle acts on its own player', () => {
  const { a, b } = setup();
  const bo = S().players.byName('Bo');
  bo.give('DIRT', 3);
  assert.equal(count(b, B.DIRT), 3);
  assert.equal(count(a, B.DIRT), 0);
  assert.deepEqual(S().players.list().map((p) => p.name).sort(), ['Ada', 'Bo']);
  assert.equal(S().players.byName('Bo'), bo, 'the same handle every time');
});

test('a handle of a player who left says so', () => {
  const { e } = setup();
  const bo = S().players.byName('Bo');
  e.removePlayer('b');
  assert.equal(bo.online, false);
  assert.throws(() => bo.give('DIRT', 1), { message: 't_players: player Bo is not online' });
  assert.equal(S().players.byName('Bo'), null);
});

test('achievements are each player\'s own', () => {
  setup();
  const ada = S().players.byName('Ada'), bo = S().players.byName('Bo');
  assert.equal(ada.achievements.grant('hi'), true);
  assert.equal(ada.achievements.has('hi'), true);
  assert.equal(bo.achievements.has('hi'), false);
  assert.throws(() => S().achievements.grant('hi'), /t_players: achievements\.grant: use the player's achievements \(player\.achievements\.grant\)/);
});

test('api.player is the client\'s own player, read-only; the server has none', () => {
  const { a } = setup();
  assert.deepEqual(C().player.position(), a.body.pos);
  assert.throws(() => C().player.give('DIRT', 1), { message: "t_players: player.give works only on the server side (use the event's player there)" });
  assert.throws(() => S().player.position(), { message: "t_players: api.player is the client's own player; on the server use the event's player or api.players" });
});

test('an event\'s player works with the server api of a mod on both sides', () => {
  const { e, b } = setup();
  e.world.setBlock(9, Y, 9, B.DIRT);
  rules.breakBlock(e, b, { hit: [9, Y, 9], id: B.DIRT, normal: [0, 1, 0] });
  e.world.setBlock(10, Y, 9, B.DIRT);
  assert.equal(S().world.breakBlock(10, Y, 9, { tool: 'held', player: globalThis.__broke }), true);
});

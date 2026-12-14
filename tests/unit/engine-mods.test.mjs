// Mods connect to the engine: the server side's connection is engine.modServer, the client side's
// engine.modGame (single-player).
// The world, player, inventory and achievement API calls go to the engine (the player is that
// player's state); a panel, tile colours and keys stay with the player's own game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { connectServer, connectClient } from '../../src/modding.js';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { B } from '../../src/blocks.js';

const Y = 193;
const r = await loadMod('t_engine_mods', `export default (api) => { (globalThis.__engineModApi ||= {})[api.side] = api; }`, { sides: ['server', 'client'] });
const api = () => globalThis.__engineModApi.server;
const capi = () => globalThis.__engineModApi.client;

function setup() {
  const events = [];
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', sink: (id, type, data) => events.push({ id, type, data }) });
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  connectServer(e.modServer());
  connectClient(e.modGame(LOCAL, {}));
  return { e, ps, events };
}

test('the test mod loaded', () => assert.equal(r.ok, true, r.error));

test('a mod placing into the player\'s cell is refused', () => {
  const { e } = setup();
  assert.equal(api().world.placeBlock(8, Y, 8, 'STONE'), false);
  assert.equal(e.world.getBlock(8, Y, 8), B.AIR);
  assert.equal(api().world.placeBlock(10, Y, 8, 'STONE'), true);
  assert.equal(e.world.getBlock(10, Y, 8), B.STONE);
});

test('a player handle\'s give reaches the engine inventory and emits INVENTORY', () => {
  const { ps, events } = setup();
  api().players.list()[0].give('DIRT', 5);
  assert.equal(ps.inv.slots.reduce((t, s) => t + (s && s.id === B.DIRT ? s.count : 0), 0), 5);
  assert.ok(events.some((v) => v.id === LOCAL && v.type === EV.INVENTORY));
});

test('api.ui.toast reaches the player as an event', () => {
  const { events } = setup();
  capi().ui.toast('hello');
  assert.ok(events.some((v) => v.id === LOCAL && v.type === EV.TOAST && v.data.text === 'hello'));
});

// The host (multiplayer step 2): sessions over the engine. Each test runs a Host over an engine and
// joins players through an in-memory connection with the real handshake and messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';
import { EV } from '../../src/engine/events.js';
import { setup, join, ticks, until, pair } from './hosthelp.mjs';
import { makeIdentity } from '../../src/net/secure.js';
import { readInvite } from '../../src/net/invite.js';
import { loadMod } from './modhelp.mjs';
import { connectServer, connectNet } from '../../src/modding.js';

const settle = () => new Promise((r) => setTimeout(r, 20));
const send = (c, a) => c.sc.send({ m: 'act', a });

function underFeet(engine, id) {
  const p = engine.players.get(id).body.pos;
  const x = Math.floor(p[0]), z = Math.floor(p[2]);
  let y = Math.floor(p[1]) - 1;
  while (y > 0 && engine.world.getBlock(x, y, z) === B.AIR) y--;
  return [x, y, z];
}

test('two players see each other\'s block changes', async () => {
  const h = await setup();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  assert.ok(a.you && b.you && a.you !== b.you);
  await ticks(h, 30);
  h.engine.act(a.you, { t: 'mode', mode: 'creative' });
  const [x, y, z] = underFeet(h.engine, a.you);
  const id = h.engine.world.getBlock(x, y, z);
  assert.notEqual(id, B.AIR);
  send(a, { t: 'break', hit: { hit: [x, y, z], id, normal: [0, 1, 0] } });
  await settle();
  assert.equal(h.engine.world.getBlock(x, y, z), B.AIR);
  for (const c of [a, b]) assert.ok(c.of('block').some((m) => m.x === x && m.y === y && m.z === z && m.id === B.AIR), 'both hear the change');
});

test('a chunk\'s edits are sent once, before its block changes', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const [x, y, z] = underFeet(h.engine, a.you);
  h.engine.world.setBlock(x, y, z, B.GLASS); // an edit before the chunk is sent
  await ticks(h, 30);
  const counts = new Map();
  for (const m of a.of('edits')) counts.set(`${m.cx},${m.cz}`, (counts.get(`${m.cx},${m.cz}`) || 0) + 1);
  assert.ok(counts.size >= 9, `edits for ${counts.size} chunks`);
  assert.ok([...counts.values()].every((n) => n === 1), 'each chunk once');
  const key = `${x >> 4},${z >> 4}`;
  const edits = a.of('edits').find((m) => `${m.cx},${m.cz}` === key);
  assert.ok(edits.list.some(([, bid]) => bid === B.GLASS), 'the earlier edit is in the chunk\'s edits');
  assert.equal(a.of('block').length, 0, 'no block message for a change the edits carry');
  h.engine.world.setBlock(x, y, z, B.STONE);
  await settle();
  const iEdits = a.msgs.indexOf(edits), iBlock = a.msgs.findIndex((m) => m.m === 'block' && m.id === B.STONE);
  assert.ok(iEdits >= 0 && iBlock > iEdits);
  // A change far away is not sent; the edits carry it once the player comes near.
  h.engine.world.ensure(40, 40, 3);
  h.engine.world.setBlock(40 * 16 + 1, y, 40 * 16 + 1, B.GLASS);
  await settle();
  assert.ok(!a.of('block').some((m) => m.x === 40 * 16 + 1));
  h.engine.players.get(a.you).body.pos = [40 * 16 + 2, y + 1, 40 * 16 + 2];
  await ticks(h, 30);
  const far = a.of('edits').find((m) => m.cx === 40 && m.cz === 40);
  assert.ok(far && far.list.some(([, bid]) => bid === B.GLASS));
});

test('the last chest stack taken by two players at once goes to one', async () => {
  const h = await setup();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  const pa = h.engine.players.get(a.you), pb = h.engine.players.get(b.you);
  const [x, y, z] = underFeet(h.engine, a.you);
  const cy = y + 1, cx = x + 2;
  h.engine.world.setBlock(cx, cy, z, B.CHEST);
  h.engine.world.dataAt(cx, cy, z).slots[0] = { id: B.DIRT, count: 5 };
  pb.body.pos = [...pa.body.pos];
  send(a, { t: 'screen.open', kind: 'chest', pos: [cx, cy, z] });
  send(b, { t: 'screen.open', kind: 'chest', pos: [cx, cy, z] });
  await settle();
  assert.equal(pa.screen?.kind, 'chest');
  assert.equal(pb.screen?.kind, 'chest');
  send(a, { t: 'slot', ref: { area: 'block', i: 0 } });
  send(b, { t: 'slot', ref: { area: 'block', i: 0 } });
  await settle();
  const held = [pa.cursor, pb.cursor].filter(Boolean);
  assert.equal(held.length, 1, 'one player holds it');
  assert.equal(held[0].count, 5);
  assert.equal(h.engine.world.dataAt(cx, cy, z).slots[0], null);
});

test('a player leaving with a chest open, a cursor stack and grid items gets them back on rejoin', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const identity = a.identity, id = a.you;
  const ps = h.engine.players.get(id);
  ps.inv.slots.fill(null);
  const [x, y, z] = underFeet(h.engine, id);
  h.engine.world.setBlock(x + 2, y + 1, z, B.CHEST);
  h.engine.world.dataAt(x + 2, y + 1, z).slots[3] = { id: B.GLASS, count: 2 };
  send(a, { t: 'screen.open', kind: 'chest', pos: [x + 2, y + 1, z] });
  await settle();
  assert.equal(ps.screen?.kind, 'chest');
  ps.cursor = { id: B.DIRT, count: 3 };
  ps.grid.cells[0] = { id: B.PLANKS, count: 2 };
  ps.tableGrid.cells[4] = { id: B.COBBLE, count: 1 };
  a.raw.close();
  await until(() => !h.engine.players.has(id));
  const back = await join(h, 'Ada', { identity, invite: false });
  assert.equal(back.you, id, 'the same player');
  const again = h.engine.players.get(id);
  const count = (bid) => again.inv.slots.reduce((n, s) => n + (s && s.id === bid ? s.count : 0), 0);
  assert.equal(count(B.DIRT), 3);
  assert.equal(count(B.PLANKS), 2);
  assert.equal(count(B.COBBLE), 1);
  assert.equal(again.cursor, null);
  assert.ok(again.grid.isEmpty());
  assert.equal(again.screen, null);
  assert.deepEqual(h.engine.world.dataAt(x + 2, y + 1, z).slots[3], { id: B.GLASS, count: 2 }, 'the chest keeps its own');
});

test('a player leaving with a full inventory keeps the cursor and grid items (none drop)', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const identity = a.identity, id = a.you;
  const ps = h.engine.players.get(id);
  ps.inv.slots.fill(null);
  for (let i = 0; i < ps.inv.slots.length; i++) ps.inv.slots[i] = { id: B.COBBLE, count: 64 };
  ps.cursor = { id: B.DIRT, count: 3 };
  ps.grid.cells[0] = { id: B.PLANKS, count: 2 };
  const before = h.engine.entities.items.length;
  a.raw.close();
  await until(() => !h.engine.players.has(id));
  assert.equal(h.engine.entities.items.length, before, 'nothing dropped on the ground');
  const back = await join(h, 'Ada', { identity, invite: false });
  const again = h.engine.players.get(back.you);
  const held = [again.cursor, ...again.grid.cells, ...again.inv.slots].filter(Boolean);
  const count = (bid) => held.reduce((n, s) => n + (s.id === bid ? s.count : 0), 0);
  assert.equal(count(B.DIRT), 3);
  assert.equal(count(B.PLANKS), 2);
});

test('a far player does not hear a near player\'s block breaking', async () => {
  const h = await setup();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo'), c = await join(h, 'Cy');
  const p = h.engine.players.get(a.you).body.pos;
  h.engine.players.get(b.you).body.pos = [p[0] + 3, p[1], p[2]];
  h.engine.players.get(c.you).body.pos = [p[0] + 100, p[1], p[2]];
  await ticks(h, 5);
  h.engine.act(a.you, { t: 'mode', mode: 'creative' });
  const [x, y, z] = underFeet(h.engine, a.you);
  send(a, { t: 'break', hit: { hit: [x, y, z], id: h.engine.world.getBlock(x, y, z), normal: [0, 1, 0] } });
  await settle();
  const heard = (cl) => cl.of('ev').some((m) => m.type === 'sound' && m.data.name === 'break');
  assert.ok(heard(a), 'the player who broke it');
  assert.ok(heard(b), 'a player 3 blocks away');
  assert.ok(!heard(c), 'not a player 100 blocks away');
  assert.ok(c.of('ev').every((m) => m.type !== 'particles'));
});

test('entities near a player are in their ents, far ones are not', async () => {
  const h = await setup();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  const p = h.engine.players.get(a.you).body.pos;
  h.engine.players.get(b.you).body.pos = [p[0] + 200, p[1], p[2]];
  h.engine.world.ensure(Math.floor(p[0] + 200) >> 4, Math.floor(p[2]) >> 4, 3);
  const mob = h.engine.entities.spawnMob('buck', p[0] + 3, p[1] + 1, p[2]);
  assert.ok(mob);
  h.engine.entities.spawnItem(B.DIRT, 1, p[0] - 3, p[1] + 1, p[2]);
  await ticks(h, 3);
  const ents = a.last('ents');
  assert.ok(ents.mobs.some((m) => m[0] === mob.id && m[1] === 'buck'));
  assert.ok(ents.items.some((it) => it[1] === B.DIRT));
  assert.ok(ents.players.some((pl) => pl[0] === b.you) === false, 'a player 200 blocks away is not near');
  const far = b.last('ents');
  assert.ok(!far || !far.mobs.some((m) => m[0] === mob.id));
  // Near each other, players see each other (never themselves).
  h.engine.players.get(b.you).body.pos = [p[0] + 2, p[1], p[2]];
  await ticks(h, 2);
  assert.ok(a.last('ents').players.some((pl) => pl[0] === b.you));
  assert.ok(!a.last('ents').players.some((pl) => pl[0] === a.you));
});

test('a joined player stays in the player list until they leave', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const b = await join(h, 'Bo');
  assert.deepEqual(b.welcome.players.map((p) => p.name).sort(), ['Ada', 'Bo']);
  assert.ok(a.of('joined').some((m) => m.id === b.you && m.name === 'Bo'));
  await ticks(h, 40);
  assert.deepEqual(h.host.online().map((p) => p.name).sort(), ['Ada', 'Bo']);
  b.sc.send({ m: 'bye' });
  await until(() => a.of('left').length > 0);
  assert.equal(a.last('left').id, b.you);
  assert.deepEqual(h.host.online().map((p) => p.name), ['Ada']);
  assert.equal(h.engine.players.has(b.you), false);
});

test('a player\'s own state reaches them when it changes; a refused move is corrected', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  await ticks(h, 4);
  const before = a.of('self').length;
  assert.ok(before >= 1);
  h.engine.players.get(a.you).inv.slots[5] = { id: B.GLASS, count: 9 };
  await ticks(h, 4);
  assert.ok(a.of('self').length > before);
  assert.deepEqual(a.last('self').inv[5], { id: B.GLASS, count: 9 });
  await ticks(h, 4);
  const n = a.of('self').length;
  await ticks(h, 6);
  assert.equal(a.of('self').length, n, 'nothing changed, nothing sent');
  const p = [...h.engine.players.get(a.you).body.pos];
  send(a, { t: 'move', dt: 0.05, pos: [p[0] + 50, p[1], p[2]], vel: [0, 0, 0], yaw: 0, pitch: 0 });
  await settle();
  assert.deepEqual(a.last('pos').pos, p);
});

test('a move cannot start a flight in Survival or name where it started', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const ps = h.engine.players.get(a.you);
  const p = [...ps.body.pos];
  send(a, { t: 'move', dt: 0.05, from: [p[0] + 40, p[1], p[2]], pos: [p[0] + 40.2, p[1], p[2]], vel: [0, 0, 0], fly: true });
  await settle();
  assert.equal(ps.body.fly, false);
  assert.deepEqual(ps.body.pos, p, 'the step is measured from where the server has the player');
});

test('an action the network may not send, or one that is not an action, changes nothing', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  send(a, { t: 'mode', mode: 'creative' });
  send(a, { t: 'difficulty', difficulty: 'peaceful' });
  send(a, { t: 'no such thing' });
  a.sc.send({ m: 'act', a: 'nonsense' });
  await settle();
  assert.equal(h.engine.players.get(a.you).mode, 'survival');
  assert.equal(h.engine.difficulty, 'normal');
  assert.ok(h.engine.players.has(a.you), 'still playing');
});

test('a step into a block the game did not know of yet is refused', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const body = h.engine.players.get(a.you).body;
  const start = [...body.pos];
  const bx = Math.floor(start[0]) + 1, by = Math.floor(start[1]), bz = Math.floor(start[2]);
  h.engine.world.setBlock(bx, by, bz, B.STONE);
  send(a, { t: 'move', dt: 0.1, pos: [bx + 0.5, start[1], start[2]], vel: [4, 0, 0] });
  await settle();
  assert.deepEqual(body.pos, start);
  assert.deepEqual(a.last('pos').pos, start);
  // A player already stuck in a block (sand fell on them) can still move out.
  h.engine.world.setBlock(bx, by, bz, B.AIR);
  h.engine.world.setBlock(Math.floor(start[0]), by, bz, B.SAND);
  const n = a.of('pos').length;
  send(a, { t: 'move', dt: 0.1, pos: [start[0], start[1] + 0.3, start[2]], vel: [0, 3, 0] });
  await settle();
  assert.equal(a.of('pos').length, n, 'not refused');
});

test('a move made before the game heard it was put elsewhere does not undo that', async () => {
  // A mod teleports a player (a lift, a waystone) while their game's movement is still arriving.
  const h = await setup();
  const a = await join(h, 'Ada');
  const body = h.engine.players.get(a.you).body;
  const old = [...body.pos];
  const there = [old[0], old[1] + 12, old[2]]; // straight up: no step is too fast across
  h.host.teleport(a.you, there);
  send(a, { t: 'move', dt: 0.05, pos: old, vel: [0, 0, 0] }); // walked before the game knew
  await settle();
  assert.deepEqual([...body.pos], there);
  const told = a.last('pos');
  assert.deepEqual(told.pos, there);
  assert.ok(Number.isInteger(told.n) && told.n > 0, 'the placement is numbered');
  send(a, { t: 'move', dt: 0.05, pos: old, vel: [0, 0, 0], at: told.n - 1 }); // another late one
  await settle();
  assert.deepEqual([...body.pos], there);
  // Once the game has heard (its moves name the placement), it moves on from there.
  send(a, { t: 'move', dt: 0.05, pos: [there[0] + 0.1, there[1], there[2]], vel: [2, 0, 0], at: told.n });
  await settle();
  assert.ok(Math.abs(body.pos[0] - (there[0] + 0.1)) < 1e-9);
});

// ---------- Invite rules (Task 8) ----------

const helloWith = (secret, extra = {}) => ({ invite: false, hello: { invite: secret, ...extra } });

test('an expired invite is refused', async () => {
  let now = 1e12;
  const h = await setup({ clock: () => now });
  const secret = readInvite(h.host.makeInvite({ name: 'Ada', days: 7 })).secret;
  now += 8 * 24 * 3600 * 1000;
  const a = await join(h, 'Ada', helloWith(secret));
  assert.equal(a.welcome, undefined);
  assert.match(a.last('refuse').reason, /expired/);
});

test('a used invite is refused', async () => {
  const h = await setup();
  const secret = readInvite(h.host.makeInvite({})).secret;
  const a = await join(h, 'Ada', helloWith(secret));
  assert.ok(a.welcome);
  const b = await join(h, 'Bo', helloWith(secret));
  assert.match(b.last('refuse').reason, /already used/);
});

test('a known key joins without an invite; a new key without one is refused', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  const id = a.identity;
  a.sc.send({ m: 'bye' });
  await until(() => !h.host.sessions.has(a.you));
  const again = await join(h, 'Whoever', { identity: id, invite: false });
  assert.equal(again.welcome?.you, a.you);
  assert.equal(again.welcome.name, 'Ada', 'the name is the one they first joined with');
  const stranger = await join(h, 'Zed', { identity: await makeIdentity(), invite: false });
  assert.match(stranger.last('refuse').reason, /need an invite/);
});

test('a taken name is refused', async () => {
  const h = await setup();
  const a = await join(h, 'Ada');
  assert.ok(a.welcome);
  const secret = readInvite(h.host.makeInvite({})).secret;
  const b = await join(h, 'ada', helloWith(secret));
  assert.equal(b.last('refuse')?.reason, 'That name is taken on this server.');
  const named = readInvite(h.host.makeInvite({ name: 'ADA' })).secret;
  const c = await join(h, 'Cy', helloWith(named));
  assert.equal(c.last('refuse')?.reason, 'That name is taken on this server.');
  // The refused invite was not spent: the same secret works with a free name.
  const d = await join(h, 'Dee', helloWith(secret));
  assert.equal(d.welcome?.name, 'Dee');
});

test('an invite for a name gives that name', async () => {
  const h = await setup();
  const secret = readInvite(h.host.makeInvite({ name: 'Sam' })).secret;
  const a = await join(h, 'Samuel the Great', helloWith(secret));
  assert.equal(a.welcome?.name, 'Sam');
  assert.equal(h.host.server.players[a.you].name, 'Sam');
});

test('one address cannot hold many unfinished connections; others still get in', async () => {
  const h = await setup();
  const held = [];
  for (let i = 0; i < 10; i++) {
    const [c, s] = pair();
    let closed = false;
    c.onClose(() => { closed = true; });
    h.host.connect(s, '203.0.113.9');
    held.push(() => closed);
  }
  await settle();
  const open = held.filter((closed) => !closed()).length;
  assert.ok(open <= 4, `at most 4 left waiting from one address (${open})`);
  const a = await join(h, 'Ada');
  assert.ok(a.you, 'a friend from elsewhere still joins');
});

test('playerJoined and playerLeft reach server mods', async () => {
  const heard = [];
  globalThis.__hostHeard = heard;
  const r = await loadMod('t_hostjoin', `export default (api) => {
    api.events.on('playerJoined', (e) => globalThis.__hostHeard.push(['joined', e.player.name, e.player.online]));
    api.events.on('playerLeft', (e) => globalThis.__hostHeard.push(['left', e.player.name, e.player.position().length]));
  }`);
  assert.equal(r.ok, true, r.error);
  const h = await setup();
  connectServer(h.engine.modServer());
  const a = await join(h, 'Ada');
  assert.equal(h.engine.players.get(a.you).name, 'Ada');
  a.raw.close();
  await until(() => heard.length === 2);
  assert.deepEqual(heard, [['joined', 'Ada', true], ['left', 'Ada', 3]]);
  connectServer(null);
});

// api.net over the wire: a server-side mod echoes 'ping' to the sender and tells everyone.
let netMod = null;
async function netHost() {
  globalThis.__hostNet = [];
  const r = await (netMod ||= loadMod('t_hostnet', `export default (api) => {
    api.net.on('ping', (data, player) => {
      globalThis.__hostNet.push([data, player.name]);
      api.net.send(player, 'pong', data);
      api.net.sendAll('all', player.name);
    });
  }`));
  assert.equal(r.ok, true, r.error);
  const h = await setup();
  connectServer(h.engine.modServer());
  connectNet(h.host.netLink());
  return h;
}

test('a client message reaches the server handler with its player', async () => {
  const h = await netHost();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  a.sc.send({ m: 'mod', mod: 't_hostnet', name: 'ping', data: { n: 1 } });
  await until(() => globalThis.__hostNet.length === 1);
  assert.deepEqual(globalThis.__hostNet, [[{ n: 1 }, 'Ada']]);
  await until(() => b.of('mod').length === 1);
  assert.deepEqual(a.of('mod').map((m) => [m.mod, m.name, m.data]), [['t_hostnet', 'pong', { n: 1 }], ['t_hostnet', 'all', 'Ada']]);
  assert.deepEqual(b.of('mod').map((m) => [m.mod, m.name, m.data]), [['t_hostnet', 'all', 'Ada']], 'send reaches one player, sendAll all');
  connectServer(null);
});

test('a message too big or for no mod is dropped by the server', async () => {
  const h = await netHost();
  const a = await join(h, 'Ada');
  a.sc.send({ m: 'mod', mod: 't_hostnet', name: 'ping', data: 'x'.repeat(5000) });
  a.sc.send({ m: 'mod', mod: 'nobody', name: 'ping', data: 1 });
  a.sc.send({ m: 'mod', mod: 7, name: null, data: 1 });
  a.sc.send({ m: 'mod', mod: 't_hostnet', name: 'ping', data: 2 });
  await until(() => globalThis.__hostNet.length === 1);
  assert.deepEqual(globalThis.__hostNet, [[2, 'Ada']]);
  assert.ok(h.host.sessions.has(a.you), 'still connected');
  connectServer(null);
});

test('a player with other mods is refused with what differs', async () => {
  const mods = [{ id: 'gears', name: 'Gears', version: '2.0.0', environment: 'both' }];
  const h = await setup({ info: { name: 'Test world', version: '2.6.0-test', mods } });
  const none = await join(h, 'Ada');
  assert.equal(none.last('refuse')?.reason, 'This server runs different mods. It needs Gears 2.0.0.');
  const other = await join(h, 'Bo', { hello: { mods: [{ id: 'gears', name: 'Gears', version: '2.0.1', environment: 'both' }] } });
  assert.equal(other.last('refuse')?.reason, 'This server runs different mods. It runs Gears 2.0.0; you have 2.0.1.');
});

test('a player with the same mods joins and the welcome carries the id table', async () => {
  const mods = [{ id: 'gears', name: 'Gears', version: '2.0.0', environment: 'both' }];
  const h = await setup({ info: { name: 'Test world', version: '2.6.0-test', mods } });
  h.engine.ids.blocks['gears:cog'] = 70;
  const a = await join(h, 'Ada', { hello: { mods } });
  assert.ok(a.welcome, a.last('refuse')?.reason);
  assert.deepEqual(a.welcome.ids.blocks, { 'gears:cog': 70 });
  assert.deepEqual(a.welcome.mods, mods);
});

// ---------- Settings (step 5) ----------
test('a full server refuses the next player, by its max players setting', async () => {
  const h = await setup({ settings: { maxPlayers: 1 } });
  const a = await join(h, 'Ada');
  assert.ok(a.you);
  const b = await join(h, 'Bo');
  assert.equal(b.you, undefined);
  assert.equal(b.last('refuse').reason, 'The server is full (1 players).');
});

test('a joining player is given the welcome message', async () => {
  const h = await setup({ settings: { welcome: 'Hi' } });
  const a = await join(h, 'Ada');
  await settle();
  assert.ok(a.of('chat').some((m) => m.from === null && m.text === 'Hi'));
  const plain = await setup();
  const b = await join(plain, 'Bo');
  await settle();
  assert.deepEqual(b.of('chat').map((m) => m.text), ['Bo joined']);
});

test('an invite lasts as long as the invite days setting, unless it names its own', async () => {
  let now = 1e12;
  const h = await setup({ settings: { inviteDays: 2 }, clock: () => now });
  assert.equal(readInvite(h.host.makeInvite()).expires, now + 2 * 24 * 3600 * 1000);
  assert.equal(readInvite(h.host.makeInvite({ days: 5 })).expires, now + 5 * 24 * 3600 * 1000);
});

test('settings change while people play: nobody is kicked, and what changed is named', async () => {
  const h = await setup();
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  const r = h.host.applySettings({ ...h.host.settings, maxPlayers: 1, port: 50000, viewDistance: 3 });
  assert.deepEqual(r.changed.sort(), ['maxPlayers', 'port', 'viewDistance']);
  assert.deepEqual(r.restart, ['port']);
  assert.equal(h.host.sessions.size, 2);
  assert.equal(h.host.settings.maxPlayers, 1);
  assert.equal(h.host.viewDistance, 3);
  await ticks(h, 21);
  assert.equal(a.last('world').viewDistance, 3, 'games hear the new cap');
  const c = await join(h, 'Cy');
  assert.equal(c.last('refuse').reason, 'The server is full (1 players).');
  assert.ok(b.you);
  assert.deepEqual(h.host.applySettings(h.host.settings), { changed: [], restart: [] });
  // Junk is cleaned, not trusted.
  h.host.applySettings({ maxPlayers: 'lots', viewDistance: 9999 });
  assert.equal(h.host.settings.maxPlayers, 10);
  assert.equal(h.host.viewDistance, 12);
});

test('settings are kept in server.json, and screen-only mods are let in by their setting', async () => {
  const h = await setup({ settings: { allowClientMods: true, name: 'The Den' } });
  assert.equal(h.host.serverFile().settings.allowClientMods, true);
  assert.equal(h.host.info.name, 'The Den');
  const a = await join(h, 'Ada', { hello: { mods: [{ id: 'map', name: 'Map', version: '1.0.0', environment: 'client' }] } });
  assert.ok(a.you, 'a screen-only mod is allowed');
  const strict = await setup();
  const b = await join(strict, 'Bo', { hello: { mods: [{ id: 'map', name: 'Map', version: '1.0.0', environment: 'client' }] } });
  assert.equal(b.you, undefined);
});

test('a server\'s settings are its world\'s rules: by default a death drops what the player carried', async () => {
  const h = await setup();
  assert.deepEqual(h.engine.rules, { pvp: false, keepInventory: false, mobSpawning: true, dayCycle: true, weatherCycle: true });
  h.engine.difficulty = 'easy';
  h.host.applySettings({ ...h.host.settings, pvp: true, keepInventory: true, mobSpawning: false, dayCycle: false, weatherCycle: false, difficulty: 'hard', defaultMode: 'creative' });
  assert.deepEqual(h.engine.rules, { pvp: true, keepInventory: true, mobSpawning: false, dayCycle: false, weatherCycle: false });
  assert.equal(h.engine.difficulty, 'hard');
  const a = await join(h, 'Ada');
  assert.equal(h.engine.players.get(a.you).mode, 'creative', 'new players start in the default mode');
  // With no difficulty or mode set, the world's own stay.
  h.host.applySettings({ ...h.host.settings, difficulty: null, defaultMode: null });
  assert.equal(h.engine.difficulty, 'hard');
});

// ---------- Spawn protection (step 5) ----------
async function protectedSpawn(radius = 8) {
  const h = await setup({ settings: { spawnProtection: radius } });
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  h.host.server.players[a.you].admin = true;
  for (const c of [a, b]) h.engine.act(c.you, { t: 'mode', mode: 'creative' });
  await ticks(h, 30);
  const [x, y, z] = underFeet(h.engine, b.you);
  return { h, a, b, x, y, z, id: h.engine.world.getBlock(x, y, z) };
}
const toasts = (c) => c.of('ev').filter((m) => m.type === EV.TOAST).map((m) => m.data.text);

test('near the spawn only admins break blocks; the others\' game is shown the block again and told why, not every time', async () => {
  const { h, a, b, x, y, z, id } = await protectedSpawn();
  const hit = { hit: [x, y, z], id, normal: [0, 1, 0] };
  send(b, { t: 'break', hit });
  send(b, { t: 'break', hit });
  await settle();
  assert.equal(h.engine.world.getBlock(x, y, z), id, 'the block stays');
  assert.ok(b.of('block').some((m) => m.x === x && m.y === y && m.z === z && m.id === id), 'their game is shown the block as it is');
  assert.deepEqual(toasts(b), ['Only admins can build near the spawn']);
  assert.equal(a.of('block').length, 0, 'nobody else hears of it');
  send(a, { t: 'break', hit });
  await settle();
  assert.equal(h.engine.world.getBlock(x, y, z), B.AIR, 'an admin breaks it');
});

test('near the spawn the others cannot place, pour or till either, but they open chests', async () => {
  const { h, b, x, y, z, id } = await protectedSpawn();
  const ps = h.engine.players.get(b.you);
  const top = { hit: [x + 1, y, z], id: h.engine.world.getBlock(x + 1, y, z), normal: [0, 1, 0] };
  ps.inv.slots[0] = { id: B.COBBLE, count: 5 };
  ps.selected = 0;
  send(b, { t: 'place', hit: top });
  await settle();
  assert.equal(h.engine.world.getBlock(x + 1, y + 1, z), B.AIR, 'nothing placed');
  assert.ok(b.of('block').some((m) => m.x === x + 1 && m.y === y + 1 && m.z === z && m.id === B.AIR), 'their game is shown the cell is empty');
  ps.inv.slots[0] = { id: I.WATER_BUCKET, count: 1 };
  send(b, { t: 'bucket', hit: top });
  send(b, { t: 'use', hit: top });
  await settle();
  assert.equal(h.engine.world.getBlock(x + 1, y + 1, z), B.AIR, 'nothing poured');
  h.engine.world.setBlock(x + 1, y, z, B.GRASS);
  ps.inv.slots[0] = { id: I.HOE_WOOD, count: 1, dur: 30 };
  send(b, { t: 'place', hit: { ...top, id: B.GRASS } });
  await settle();
  assert.equal(h.engine.world.getBlock(x + 1, y, z), B.GRASS, 'nothing tilled');
  h.engine.world.setBlock(x + 2, y + 1, z, B.CHEST);
  send(b, { t: 'screen.open', kind: 'chest', pos: [x + 2, y + 1, z] });
  await settle();
  assert.equal(ps.screen?.kind, 'chest');
  assert.equal(id, h.engine.world.getBlock(x, y, z));
  // The same actions as an admin do happen (so the checks above are of the protection).
  h.host.server.players[b.you].admin = true;
  send(b, { t: 'screen.close' });
  send(b, { t: 'place', hit: { ...top, id: B.GRASS } });
  await settle();
  assert.notEqual(h.engine.world.getBlock(x + 1, y, z), B.GRASS, 'an admin tills');
  ps.inv.slots[0] = { id: I.WATER_BUCKET, count: 1 };
  send(b, { t: 'bucket', hit: { hit: [x - 1, y, z], id: h.engine.world.getBlock(x - 1, y, z), normal: [0, 1, 0] } });
  await settle();
  assert.equal(h.engine.world.getBlock(x - 1, y + 1, z), B.WATER, 'an admin pours');
});

test('past the protected distance everyone builds, and with no protection the spawn is open', async () => {
  const { h, b, y } = await protectedSpawn(8);
  const ps = h.engine.players.get(b.you);
  const sx = Math.floor(h.engine.spawn[0]), sz = Math.floor(h.engine.spawn[1]);
  const at = (d) => { ps.body.pos = [sx + d + 0.5, y + 1, sz + 0.5]; return [sx + d, y, sz]; };
  const tryBreak = async (d) => {
    const [x, , z] = at(d);
    await ticks(h, 30);
    send(b, { t: 'break', hit: { hit: [x, y, z], id: h.engine.world.getBlock(x, y, z), normal: [0, 1, 0] } });
    await settle();
    return h.engine.world.getBlock(x, y, z) === B.AIR;
  };
  assert.equal(await tryBreak(8), false, '8 blocks from the spawn is protected');
  assert.equal(await tryBreak(9), true, '9 blocks is not');
  h.host.applySettings({ ...h.host.settings, spawnProtection: 0 });
  assert.equal(await tryBreak(2), true, 'no protection: the spawn is open');
});

test('a tampered game\'s odd block positions do not get around spawn protection', async () => {
  const { h, b, y } = await protectedSpawn();
  const ps = h.engine.players.get(b.you), w = h.engine.world;
  // A block standing at x = 0, two blocks from the player, with air beside it.
  w.setBlock(0, y + 1, 2, B.COBBLE);
  ps.inv.slots[0] = { id: B.COBBLE, count: 5 };
  ps.selected = 0;
  // 0 + '1' is '01': the world reads that as cell 1, a distance check as 10.5.
  send(b, { t: 'place', hit: { x: 0, y: y + 1, z: 2, id: B.COBBLE, normal: ['1', 0, 0] } });
  send(b, { t: 'place', hit: { hit: [0, y + 1, 2], id: B.COBBLE, normal: ['1', 0, 0] } });
  send(b, { t: 'place', hit: { x: 0, y: y + 1, z: 2, id: B.COBBLE, normal: [0, 0, 40] } });
  await settle();
  assert.equal(w.getBlock(1, y + 1, 2), B.AIR, 'nothing placed beside it');
  send(b, { t: 'break', hit: { x: '0', y: y + 1, z: 2, id: B.COBBLE, normal: [0, 1, 0] } });
  send(b, { t: 'break', hit: { x: 0.5, y: y + 1, z: 2, id: B.COBBLE, normal: [0, 1, 0] } });
  send(b, { t: 'break', hit: { x: 0, y: y + 1, z: 2, id: B.COBBLE, normal: 'up' } });
  send(b, { t: 'break', hit: 7 });
  ps.inv.slots[0] = { id: I.WATER_BUCKET, count: 1 };
  send(b, { t: 'bucket', hit: { x: 0, y: y + 1, z: 2, id: B.COBBLE, normal: ['1', 0, 0] } });
  send(b, { t: 'use', hit: { x: 0, y: y + 1, z: 2, id: B.COBBLE, normal: ['1', 0, 0], point: 'x', box: { a: 1 } } });
  await settle();
  assert.equal(w.getBlock(0, y + 1, 2), B.COBBLE, 'not broken');
  assert.equal(w.getBlock(1, y + 1, 2), B.AIR, 'nothing poured');
  assert.ok(h.host.sessions.has(b.you), 'and the server carries on');
});

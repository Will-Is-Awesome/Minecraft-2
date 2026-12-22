// The game's side of playing on a server (multiplayer step 2): RemoteEngine, the mirror of the
// engine that main.js plays on, joined to a Host over in-memory connections in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { LIT } from '../../src/world.js';
import { LOCAL } from '../../src/engine/engine.js';
import { EV } from '../../src/engine/events.js';
import { RemoteEngine } from '../../src/client/remote.js';
import { makeIdentity } from '../../src/net/secure.js';
import { setup, pair, until, VERSION } from './hosthelp.mjs';

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));

async function server() {
  const h = await setup();
  h.timer = setInterval(() => h.host.tick(0.05), 10);
  h.done = () => clearInterval(h.timer);
  return h;
}

async function joinRemote(h, name) {
  const [c, s] = pair();
  h.host.connect(s);
  const events = [];
  const r = await RemoteEngine.connect({
    conn: c, invite: h.host.makeInvite({ name }), identity: await makeIdentity(), version: VERSION, mods: [], name,
    sink: (id, type, data) => events.push({ type, data }),
  });
  r.events = events;
  const p = r.players.get(LOCAL).body.pos;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) r.world.ensure((Math.floor(p[0]) >> 4) + dx, (Math.floor(p[2]) >> 4) + dz, LIT);
  return r;
}

test('a remote player\'s block change appears in the other\'s world', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada'), b = await joinRemote(h, 'Bo');
    assert.ok(a.hasEdits(...chunkOf(a)), 'the chunk the player stands in has its edits');
    h.engine.act(a.you, { t: 'mode', mode: 'creative' });
    await until(() => a.players.get(LOCAL).mode === 'creative');
    const p = a.players.get(LOCAL).body.pos;
    const x = Math.floor(p[0]) + 1, y = Math.floor(p[1]) - 1, z = Math.floor(p[2]);
    const id = a.world.getBlock(x, y, z);
    assert.notEqual(id, B.AIR);
    assert.equal(b.world.getBlock(x, y, z), id);
    a.act(LOCAL, { t: 'break', hit: { x, y, z, id, normal: [0, 1, 0] } });
    await until(() => b.world.getBlock(x, y, z) === B.AIR);
    assert.equal(a.world.getBlock(x, y, z), B.AIR, 'and in the breaker\'s own world');
    assert.equal(h.engine.world.getBlock(x, y, z), B.AIR);
    a.close(); b.close();
  } finally { h.done(); }
});

function chunkOf(r) {
  const p = r.players.get(LOCAL).body.pos;
  return [Math.floor(p[0]) >> 4, Math.floor(p[2]) >> 4];
}

test('a refused move puts the client back', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const body = a.players.get(LOCAL).body;
    await settle();
    const start = [...h.engine.players.get(a.you).body.pos];
    // Another player puts a block right where this one is stepping, before the game hears of it.
    const bx = Math.floor(start[0]) + 1, by = Math.floor(start[1]), bz = Math.floor(start[2]);
    h.engine.world.setBlock(bx, by, bz, B.STONE);
    h.engine.world.setBlock(bx, by + 1, bz, B.STONE);
    body.pos = [bx + 0.5, start[1], start[2]]; // the game walked it there
    a.act(LOCAL, { t: 'move', dt: 0.1, from: [...start], pos: body.pos, vel: [4, 0, 0], yaw: 0, pitch: 0 });
    a.flush();
    await until(() => body.pos[0] === start[0] && body.pos[2] === start[2], 8000);
    assert.deepEqual(body.pos, start, 'back where the server has it');
    assert.deepEqual(body.vel, [0, 0, 0]);
    assert.equal(a.world.getBlock(bx, by, bz), B.STONE, 'and the block is in the game\'s world');
    assert.equal(body.collides(), false);
    // It keeps playing: standing still for a second does not drop it through the ground.
    for (let i = 0; i < 60; i++) body.walk(1 / 60, {});
    assert.ok(Math.abs(body.pos[1] - start[1]) < 0.1, `stood at ${body.pos[1]}, started at ${start[1]}`);
    a.close();
  } finally { h.done(); }
});

test('the mirrored inventory follows a crafting click', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const mine = a.players.get(LOCAL), theirs = h.engine.players.get(a.you);
    theirs.inv.slots.fill(null);
    theirs.inv.slots[0] = { id: B.LOG, count: 1 };
    await until(() => mine.inv.slots[0]?.id === B.LOG);
    assert.equal(a.act(LOCAL, { t: 'screen.open', kind: 'inventory' }), true);
    a.act(LOCAL, { t: 'slot', ref: { area: 'inv', i: 0 } });
    a.act(LOCAL, { t: 'slot', ref: { area: 'grid', i: 0 } });
    await until(() => mine.grid.cells[0]?.id === B.LOG);
    assert.equal(mine.cursor, null);
    const out = mine.grid.result();
    assert.ok(out, 'the game works out the recipe from the mirrored grid');
    a.act(LOCAL, { t: 'slot', ref: { area: 'out', i: 0 } });
    await until(() => mine.cursor && mine.cursor.count === out.out[1]);
    assert.deepEqual(mine.cursor, theirs.cursor);
    assert.deepEqual(mine.grid.serialize(), theirs.grid.serialize());
    assert.ok(a.events.some((e) => e.type === EV.INVENTORY), 'the game is told to redraw');
    a.close();
  } finally { h.done(); }
});

test('a chest screen shows what the chest holds and follows another player\'s change', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const p = h.engine.players.get(a.you).body.pos;
    const cx = Math.floor(p[0]) + 2, cy = Math.floor(p[1]), cz = Math.floor(p[2]);
    h.engine.world.setBlock(cx, cy, cz, B.CHEST);
    h.engine.world.dataAt(cx, cy, cz).slots[2] = { id: B.DIRT, count: 4 };
    await until(() => a.world.getBlock(cx, cy, cz) === B.CHEST);
    const r = a.act(LOCAL, { t: 'use', hit: { x: cx, y: cy, z: cz, id: B.CHEST, normal: [0, 1, 0] }, sneaking: false });
    assert.deepEqual(r.screen, { kind: 'chest', pos: [cx, cy, cz] });
    assert.equal(a.act(LOCAL, { t: 'screen.open', kind: 'chest', pos: [cx, cy, cz] }), true);
    const ps = a.players.get(LOCAL);
    const data = ps.screen.data;
    await until(() => data.slots[2]?.count === 4);
    h.engine.world.dataAt(cx, cy, cz).slots[5] = { id: B.GLASS, count: 1 };
    await until(() => data.slots[5]?.id === B.GLASS);
    assert.equal(ps.screen.data, data, 'the same object the screen holds');
    a.close();
  } finally { h.done(); }
});

test('a hit\'s knockback reaches the game\'s own body', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const body = a.players.get(LOCAL).body;
    body.vel = [0, 0, 0];
    h.engine.players.get(a.you).body.damage(2, [1, 0, 0], 'mob');
    await until(() => a.events.some((e) => e.type === EV.HURT));
    assert.ok(body.vel[0] > 3, `pushed: ${body.vel}`);
    a.close();
  } finally { h.done(); }
});

test('the server closing reaches the game with its reason', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    let reason = null;
    a.onClose = (r) => { reason = r; };
    await h.host.stop('The server closed.');
    await until(() => reason !== null);
    assert.equal(reason, 'The server closed.');
    assert.equal(a.closed, true);
  } finally { h.done(); }
});

test('a refused join throws the reason', async () => {
  const h = await server();
  try {
    const [c, s] = pair();
    h.host.connect(s);
    await assert.rejects(RemoteEngine.connect({
      conn: c, invite: h.host.makeInvite({}), identity: await makeIdentity(), version: '0.0.1', mods: [], name: 'Old', sink: () => {},
    }), /This server plays Blockhaven/);
  } finally { h.done(); }
});

test('a player\'s sneaking reaches the server with their movement', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const body = a.players.get(LOCAL).body;
    await settle();
    const g = h.engine.modGame(a.you);
    assert.equal(g.sneaking(), false);
    a.act(LOCAL, { t: 'move', dt: 0.05, pos: body.pos, vel: [0, 0, 0], yaw: 0, pitch: 0, sneaking: true });
    a.flush();
    await until(() => g.sneaking() === true, 8000);
    a.act(LOCAL, { t: 'move', dt: 0.05, pos: body.pos, vel: [0, 0, 0], yaw: 0, pitch: 0, sneaking: false });
    a.flush();
    await until(() => g.sneaking() === false, 8000);
    a.close();
  } finally { h.done(); }
});

test('after the server puts a player somewhere, their moves name that placement', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    const body = a.players.get(LOCAL).body;
    await settle();
    const ps = h.engine.players.get(a.you);
    const there = [ps.body.pos[0] + 20, ps.body.pos[1] + 12, ps.body.pos[2]];
    h.host.teleport(a.you, there);
    // Movement still on its way must not bring the player back.
    a.act(LOCAL, { t: 'move', dt: 0.05, pos: [...body.pos], vel: [0, 0, 0], yaw: 0, pitch: 0 });
    a.flush();
    await until(() => Math.abs(a.players.get(LOCAL).body.pos[0] - there[0]) < 1e-6, 8000);
    assert.deepEqual([...ps.body.pos], there);
    const b2 = a.players.get(LOCAL).body;
    const moves = [], send = a.conn.send.bind(a.conn);
    a.conn.send = (m) => { if (m.m === 'act' && m.a.t === 'move') moves.push(m.a); send(m); };
    a.act(LOCAL, { t: 'move', dt: 0.05, pos: [b2.pos[0] + 0.1, b2.pos[1], b2.pos[2]], vel: [2, 0, 0], yaw: 0, pitch: 0 });
    a.flush();
    await until(() => Math.abs(ps.body.pos[0] - (there[0] + 0.1)) < 1e-6, 8000);
    assert.ok(moves.length >= 1 && moves.every((m) => Number.isInteger(m.at) && m.at > 0), JSON.stringify(moves));
    a.close();
  } finally { h.done(); }
});

test('a view distance the server changes while playing reaches the game', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    assert.equal(a.viewDistance, 2);
    h.host.applySettings({ ...h.host.settings, viewDistance: 4 });
    await until(() => a.viewDistance === 4);
  } finally { h.done(); }
});

test('the game knows whether the server lets players hit each other, and hears when that changes', async () => {
  const h = await server();
  try {
    const a = await joinRemote(h, 'Ada');
    assert.equal(a.pvp, false);
    h.host.applySettings({ ...h.host.settings, pvp: true });
    await until(() => a.pvp === true);
    const b = await joinRemote(h, 'Bo');
    assert.equal(b.pvp, true, 'told on joining');
    // A hit goes to the server as an attack on that player.
    const pa = h.engine.players.get(a.you), pb = h.engine.players.get(b.you);
    pb.body.pos = [pa.body.pos[0] + 1.5, pa.body.pos[1], pa.body.pos[2]];
    pb.body.invuln = 0;
    assert.equal(a.act(LOCAL, { t: 'attack', playerId: b.you }), true);
    await until(() => pb.body.health === 19);
  } finally { h.done(); }
});

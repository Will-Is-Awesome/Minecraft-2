// Water and lava in a small in-memory world: how far each spreads, how fast it ticks, falling,
// draining, and lava hardening where it meets water (in either order, across chunk lines).
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { safeFromLava } from '../../src/player.js';
import { B, BLOCKS, EMIT, isLava, isWater, isFluid, lavaLevel, lavaFlowId, waterLevel } from '../../src/blocks.js';

// Flat world: grass at y 192, cleared of plants in the lit chunks. Things stand on the grass at Y.
const Y = 193;
function flatWorld(order = [[0, 0]]) {
  const w = new World(5, {}, { type: 'flat' });
  for (const [cx, cz] of order) w.ensure(cx, cz, LIT);
  for (const [cx, cz] of order) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) w.setBlock(cx * 16 + x, Y, cz * 16 + z, B.AIR);
  settle(w);
  w.waterTimer = w.lavaTimer = w.fallTimer = 0;
  return w;
}
// Ticks the simulation for `seconds` in steps of dt.
function run(w, seconds, dt = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += dt) w.tick(dt);
}
// Ticks until both fluid queues are empty (at most `max` seconds); returns the seconds taken.
function settle(w, max = 60) {
  let t = 0;
  while ((w.lavaQueue.size || w.waterQueue.size) && t < max) { w.tick(0.05); t += 0.05; }
  return t;
}
const snap = (w, x0, x1, y0, y1, z0, z1) => {
  const out = [];
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) out.push(w.getBlock(x, y, z));
  return out;
};

test('lava blocks: a source, three flowing levels and Emberglass, with their helpers', () => {
  assert.equal(lavaLevel(B.LAVA), 4);
  for (let l = 1; l <= 3; l++) {
    assert.equal(B[`LAVA_FLOW_${l}`], lavaFlowId(l));
    assert.equal(lavaLevel(lavaFlowId(l)), l);
  }
  for (const id of [B.LAVA, B.LAVA_FLOW_1, B.LAVA_FLOW_2, B.LAVA_FLOW_3]) {
    const d = BLOCKS[id];
    assert.ok(isLava(id) && isFluid(id) && !isWater(id));
    assert.equal(d.shape, 'fluid'); assert.equal(d.emit, 15); assert.equal(d.lightOp, 15);
    assert.equal(d.solid, false); assert.equal(d.replaceable, true); assert.equal(d.drop, null); assert.equal(d.hardness, -1);
    assert.equal(d.creative, false);
    assert.equal(EMIT[id], 15);
  }
  for (const id of [B.AIR, B.STONE, B.WATER, B.BASALT]) assert.equal(lavaLevel(id), 0);
  assert.ok(isFluid(B.WATER) && isFluid(41) && !isFluid(B.AIR));
  const e = BLOCKS[B.EMBERGLASS];
  assert.equal(e.name, 'Emberglass'); assert.equal(e.hardness, 12); assert.equal(e.tool, 'pickaxe'); assert.equal(e.tier, 5);
  assert.equal(e.opaque, true); assert.equal(e.category, 'natural');
  assert.equal(B.LAVA_FLOW_1, B.LAVA + 1); assert.equal(B.EMBERGLASS, B.LAVA + 4);
});

test('a lava source on flat ground spreads to exactly the cells within 3 steps, then stops', () => {
  const w = flatWorld();
  w.setBlock(8, Y, 8, B.LAVA);
  run(w, 0.7);
  assert.equal(w.getBlock(9, Y, 8), B.AIR, 'no spread before 0.75 s');
  settle(w);
  assert.equal(w.lavaQueue.size, 0);
  for (let z = 0; z <= 15; z++) for (let x = 0; x <= 15; x++) {
    const d = Math.abs(x - 8) + Math.abs(z - 8);
    assert.equal(lavaLevel(w.getBlock(x, Y, z)), Math.max(0, 4 - d), `${x},${z}`);
    assert.equal(w.getBlock(x, Y + 1, z), B.AIR);
  }
  const before = snap(w, 0, 15, Y - 1, Y + 1, 0, 15);
  run(w, 5);
  assert.ok(Buffer.from(new Uint16Array(before).buffer).equals(Buffer.from(new Uint16Array(snap(w, 0, 15, Y - 1, Y + 1, 0, 15)).buffer)), 'ticking further changes nothing');
  assert.equal(w.lavaQueue.size, 0);
});

test('lava updates every 0.75 s', () => {
  const w = flatWorld();
  w.setBlock(8, Y, 8, B.LAVA);
  run(w, 0.5, 0.25);
  assert.equal(w.getBlock(9, Y, 8), B.AIR);
  run(w, 0.25, 0.25);
  assert.equal(w.getBlock(9, Y, 8), lavaFlowId(3));
  assert.equal(w.getBlock(10, Y, 8), B.AIR);
  run(w, 0.75, 0.25);
  assert.equal(w.getBlock(10, Y, 8), lavaFlowId(2));
});

test('a lava source above a 5-deep shaft falls to the bottom and spreads there', () => {
  const w = flatWorld();
  const top = 200;
  // A stone block from top - 7 to top, with a shaft down to a chamber at top - 5.
  for (let y = top - 7; y <= top; y++) for (let z = 2; z <= 14; z++) for (let x = 2; x <= 14; x++) w.setBlock(x, y, z, B.STONE);
  for (let y = top - 4; y <= top; y++) w.setBlock(8, y, 8, B.AIR);
  for (let z = 3; z <= 13; z++) for (let x = 3; x <= 13; x++) w.setBlock(x, top - 5, z, B.AIR);
  settle(w);
  w.setBlock(8, top, 8, B.LAVA);
  settle(w);
  for (let y = top - 4; y < top; y++) assert.equal(w.getBlock(8, y, 8), lavaFlowId(3), `shaft at ${y}`);
  for (let z = 3; z <= 13; z++) for (let x = 3; x <= 13; x++) {
    const d = Math.abs(x - 8) + Math.abs(z - 8);
    assert.equal(lavaLevel(w.getBlock(x, top - 5, z)), Math.max(0, 3 - d), `chamber ${x},${z}`);
  }
});

test('removing the source drains the flow', () => {
  const w = flatWorld();
  w.setBlock(8, Y, 8, B.LAVA);
  settle(w);
  assert.equal(w.getBlock(10, Y, 8), lavaFlowId(2));
  w.setBlock(8, Y, 8, B.AIR);
  settle(w);
  for (let z = 0; z <= 15; z++) for (let x = 0; x <= 15; x++) assert.equal(w.getBlock(x, Y, z), B.AIR, `${x},${z}`);
});

// A closed 1-wide channel along x at z, from x0 to x1, on the grass.
function channel(w, x0, x1, z) {
  for (let x = x0 - 1; x <= x1 + 1; x++) for (let dz = -1; dz <= 1; dz++) for (let y = Y; y <= Y + 1; y++) {
    if (dz === 0 && x >= x0 && x <= x1) continue;
    w.setBlock(x, y, z + dz, B.STONE);
  }
  settle(w);
}

test('flowing lava next to water becomes Basalt; the source behind it stays', () => {
  const w = flatWorld();
  channel(w, 2, 13, 8);
  w.setBlock(2, Y, 8, B.LAVA);
  settle(w);
  assert.deepEqual([3, 4, 5, 6].map((x) => w.getBlock(x, Y, 8)), [lavaFlowId(3), lavaFlowId(2), lavaFlowId(1), B.AIR]);
  w.setBlock(6, Y, 8, B.WATER);
  settle(w);
  assert.deepEqual([2, 3, 4, 5, 6].map((x) => w.getBlock(x, Y, 8)), [B.LAVA, lavaFlowId(3), lavaFlowId(2), B.BASALT, B.WATER]);
  assert.equal(waterLevel(w.getBlock(7, Y, 8)), 7, 'water flows on the other side');
});

// Places `a` then `b` (each [x, id]) in a channel and lets everything settle; returns the channel.
function meet(order, a, b, x0 = 2, x1 = 13, chunks = [[0, 0]]) {
  const w = flatWorld(chunks);
  channel(w, x0, x1, 8);
  const [p, q] = order ? [a, b] : [b, a];
  w.setBlock(p[0], Y, 8, p[1]);
  w.setBlock(q[0], Y, 8, q[1]);
  settle(w);
  run(w, 3);
  return { w, cells: snap(w, x0, x1, Y, Y, 8, 8) };
}

test('a lava source next to water becomes Emberglass, whichever is placed first', () => {
  for (const order of [true, false]) {
    const { w } = meet(order, [5, B.LAVA], [6, B.WATER]);
    assert.equal(w.getBlock(5, Y, 8), B.EMBERGLASS, `order ${order}`);
    assert.equal(w.getBlock(6, Y, 8), B.WATER);
  }
  const a = meet(true, [5, B.LAVA], [6, B.WATER]).cells, b = meet(false, [5, B.LAVA], [6, B.WATER]).cells;
  assert.deepEqual(a, b);
  // With a gap: the water reaches the lava and the same blocks result either way.
  const c = meet(true, [4, B.LAVA], [6, B.WATER]).cells, d = meet(false, [4, B.LAVA], [6, B.WATER]).cells;
  assert.deepEqual(c, d);
  assert.equal(c[4 - 2], B.EMBERGLASS);
  assert.ok(!c.some(isLava), 'no lava left beside the water');
});

test('flowing lava placed next to water becomes Basalt, whichever is placed first', () => {
  const runs = [true, false].map((order) => meet(order, [5, lavaFlowId(2)], [6, B.WATER]).cells);
  assert.deepEqual(runs[0], runs[1]);
  assert.equal(runs[0][5 - 2], B.BASALT);
});

test('lava meets water across a chunk border, with the chunks ensured in either order', () => {
  const results = [];
  for (const chunks of [[[0, 0], [1, 0]], [[1, 0], [0, 0]]]) {
    for (const order of [true, false]) {
      results.push(meet(order, [15, B.LAVA], [16, B.WATER], 10, 21, chunks).cells);
      results.push(meet(order, [15, lavaFlowId(3)], [16, B.WATER], 10, 21, chunks).cells);
      results.push(meet(order, [13, B.LAVA], [16, B.WATER], 10, 21, chunks).cells);
    }
  }
  for (let i = 0; i < results.length; i += 3) {
    assert.equal(results[i][15 - 10], B.EMBERGLASS);
    assert.equal(results[i + 1][15 - 10], B.BASALT);
    assert.deepEqual(results[i], results[0]);
    assert.deepEqual(results[i + 1], results[1]);
    assert.deepEqual(results[i + 2], results[2]);
  }
  assert.ok(!results[2].some(isLava));
});

test('a lava source at the edge of the loaded chunks ticks without throwing and creates no chunks', () => {
  const w = flatWorld();
  const n = w.chunks.size;
  // Chunk (0, 0) is lit; (1, 0) is only populated, so setBlock and the flow stop at its edge.
  w.setBlock(15, Y, 8, B.LAVA);
  w.setBlock(0, Y, 8, B.LAVA);
  assert.doesNotThrow(() => run(w, 10));
  assert.equal(w.chunks.size, n);
  assert.ok(!isLava(w.getBlock(16, Y, 8)));
  assert.equal(w.getBlock(14, Y, 8), lavaFlowId(3));
  assert.ok(!isLava(w.getBlock(-1, Y, 8)));
  assert.equal(w.getBlock(1, Y, 8), lavaFlowId(3));
});

test('placing and removing lava lights and darkens the cells around it', () => {
  const w = flatWorld();
  const top = 200;
  for (let y = top - 3; y <= top + 3; y++) for (let z = 4; z <= 12; z++) for (let x = 4; x <= 12; x++) w.setBlock(x, y, z, B.STONE);
  for (let y = top - 2; y <= top + 2; y++) for (let z = 5; z <= 11; z++) for (let x = 5; x <= 11; x++) w.setBlock(x, y, z, B.AIR);
  settle(w);
  assert.equal(w.getLight(8, top, 8).block, 0);
  w.setBlock(8, top - 2, 8, B.LAVA);
  assert.equal(w.getLight(8, top - 1, 8).block, 14);
  w.setBlock(8, top - 2, 8, B.STONE);
  assert.equal(w.getLight(8, top - 1, 8).block, 0);
});

test('water is unchanged: it reaches 7 blocks and ticks every 0.25 s', () => {
  const w = flatWorld();
  w.setBlock(8, Y, 8, B.WATER);
  run(w, 0.2);
  assert.equal(w.getBlock(9, Y, 8), B.AIR, 'nothing before 0.25 s');
  run(w, 0.05);
  assert.equal(waterLevel(w.getBlock(9, Y, 8)), 7);
  settle(w);
  for (let z = 1; z <= 15; z++) for (let x = 1; x <= 15; x++) {
    const d = Math.abs(x - 8) + Math.abs(z - 8);
    assert.equal(waterLevel(w.getBlock(x, Y, z)), Math.max(0, 8 - d), `${x},${z}`);
  }
  assert.equal(waterLevel(w.getBlock(8, Y, 8)), 8);
});

test('lava meshes in the solid pass at full brightness, its surface 2/16 below the top', async () => {
  const { buildSectionMesh, blockDefsForMesher, STRIDE } = await import('../../src/mesher.js');
  const N = 18, pi = (x, y, z) => ((y + 1) * N + (z + 1)) * N + (x + 1);
  const defs = blockDefsForMesher();
  const tops = (id) => {
    const P = new Uint16Array(N * N * N), L = new Uint8Array(N * N * N).fill(0xf0);
    P[pi(7, 7, 7)] = id;
    const m = buildSectionMesh(P, L, 0, 0, 0, defs);
    assert.equal(m.water.length, 0, 'nothing in the water pass');
    assert.equal(m.solid.length, 6 * 6 * STRIDE, 'six faces');
    let hi = 0;
    for (let i = 0; i < m.solid.length; i += STRIDE) {
      assert.equal(m.solid[i + 8], 5, 'anim 5: full brightness');
      for (let k = 3; k < STRIDE; k++) if (k !== 8) assert.ok(m.solid[i + k] >= 0 && m.solid[i + k] <= 1, `value ${k} = ${m.solid[i + k]}`);
      hi = Math.max(hi, m.solid[i + 1]);
    }
    return hi - 7;
  };
  assert.equal(tops(B.LAVA), 14 / 16);
  const h3 = tops(lavaFlowId(3)), h1 = tops(lavaFlowId(1));
  assert.ok(h3 < 14 / 16 && h1 < h3 && h1 > 0, `${h3} ${h1}`);
  // Lava under lava fills its cell, and the faces between lava cells are not drawn.
  const P = new Uint16Array(N * N * N), L = new Uint8Array(N * N * N).fill(0xf0);
  P[pi(7, 7, 7)] = B.LAVA; P[pi(7, 8, 7)] = B.LAVA;
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  assert.equal(m.solid.length, 10 * 6 * STRIDE);
  // Beside lower lava, a source shows its side from the lower surface up; the lower one hides its side.
  const Q = new Uint16Array(N * N * N);
  Q[pi(7, 7, 7)] = B.LAVA; Q[pi(8, 7, 7)] = lavaFlowId(1);
  const s2 = buildSectionMesh(Q, L, 0, 0, 0, defs).solid;
  assert.equal(s2.length, 11 * 6 * STRIDE);
  let strip = 0;
  for (let f = 0; f < s2.length; f += 6 * STRIDE) {
    const ys = [];
    let atX = true;
    for (let i = f; i < f + 6 * STRIDE; i += STRIDE) { if (s2[i] !== 8) atX = false; ys.push(s2[i + 1]); }
    if (atX && Math.min(...ys) === 7 + 0.875 / 4 && Math.max(...ys) === 7.875) strip++;
  }
  assert.equal(strip, 1, 'one side strip, from the lower surface to the source\'s');
  // Water beside it stays in the water pass.
  P[pi(8, 7, 7)] = B.WATER;
  assert.ok(buildSectionMesh(P, L, 0, 0, 0, defs).water.length > 0);
});

test('touching lava costs 4 health every 0.5 s in survival; the player and creatures wade at half water speed', async () => {
  const { Player } = await import('../../src/player.js');
  const w = flatWorld();
  for (let z = 6; z <= 10; z++) for (let x = 6; x <= 10; x++) w.setBlock(x, Y, z, B.LAVA);
  const p = new Player(w);
  p.pos = [8.5, Y, 8.5];
  const input = {};
  p.update(0.05, input);
  assert.equal(p.health, 16, 'damage at once');
  assert.ok(p.inLava && p.inWater);
  for (let i = 0; i < 9; i++) { p.pos = [8.5, Y, 8.5]; p.update(0.05, input); }
  assert.equal(p.health, 16, 'no more within 0.5 s');
  p.pos = [8.5, Y, 8.5]; p.update(0.05, input);
  assert.equal(p.health, 12, 'again after 0.5 s');
  assert.equal(p.deathCause, 'lava');
  const c = new Player(w);
  c.mode = 'creative';
  c.pos = [8.5, Y, 8.5];
  c.update(0.05, input);
  assert.equal(c.health, 20, 'no damage in creative');
  // Speed: walking forward, steady state in water and in lava.
  const speed = (id) => {
    const v = flatWorld();
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y <= Y + 2; y++) v.setBlock(x, y, z, id);
    const q = new Player(v);
    q.mode = 'creative';
    q.pos = [8.5, Y + 0.5, 8.5]; q.yaw = 0;
    for (let i = 0; i < 40; i++) { q.pos = [8.5, Y + 0.5, 8.5]; q.update(0.05, { forward: true }); }
    return Math.hypot(q.vel[0], q.vel[2]);
  };
  const sw = speed(B.WATER), sl = speed(B.LAVA);
  assert.ok(Math.abs(sl - sw / 2) < 0.05, `lava ${sl.toFixed(3)}, water ${sw.toFixed(3)}`);
});

test('lava hits every 0.5 s of contact even when another hurt has just made the player invulnerable', async () => {
  const { Player } = await import('../../src/player.js');
  const w = flatWorld();
  for (let z = 6; z <= 10; z++) for (let x = 6; x <= 10; x++) w.setBlock(x, Y, z, B.LAVA);
  // A cactus beside the lava: its prick lands first whenever invulnerability runs out.
  w.setBlock(9, Y, 8, B.CACTUS);
  const p = new Player(w);
  p.health = 200; // survives the run
  let t = 0;
  const lava = [];
  p.onHurt = (n) => { if (n === 4) lava.push(Math.round(t * 100) / 100); };
  for (let i = 0; i < 40; i++) {
    t = i * 0.05;
    p.pos = [8.75, Y, 8.5];
    p.update(0.05, {});
  }
  assert.ok(p.touching(B.CACTUS));
  assert.deepEqual(lava, [0, 0.5, 1, 1.5], `lava hits at ${lava.join(', ')} s`);
});

test('dropped items touching lava are removed; creatures in it take damage', async () => {
  const { EntityManager } = await import('../../src/entities.js');
  const { Player } = await import('../../src/player.js');
  const w = flatWorld();
  for (let z = 6; z <= 10; z++) for (let x = 6; x <= 10; x++) w.setBlock(x, Y, z, B.LAVA);
  const p = new Player(w);
  p.pos = [2.5, Y, 2.5];
  p.mode = 'creative';
  const em = new EntityManager(w, p, { play() {} });
  em.spawnTimer = 1e9;
  em.spawnItem(B.DIRT, 1, 8.5, Y + 0.3, 8.5);
  em.spawnItem(B.DIRT, 1, 2.5, Y + 0.3, 13.5);
  const m = em.spawnMob('buck', 8.5, Y, 8.5);
  const hp = m.health;
  em.update(0.05, { day: 1, peaceful: true });
  assert.equal(em.items.length, 1, 'the item in lava burnt up');
  assert.equal(m.health, hp - 4);
});

test('a player loaded inside lava is lifted to the first floor above, or left for the spawn', () => {
  // A column of stone with a cave at 50..53 holding lava at 50..51, a pocket at 60..61, the
  // surface at 70. x 0, z 0; everything else is air.
  const col = new Map();
  for (let y = 1; y <= 70; y++) col.set(y, B.STONE);
  for (let y = 50; y <= 53; y++) col.set(y, y <= 51 ? B.LAVA : B.AIR);
  col.set(60, B.AIR); col.set(61, B.AIR);
  const get = (x, y, z) => (x === 0 && z === 0 ? col.get(y) ?? B.AIR : B.AIR);
  const P = (y) => [0.5, y, 0.5];
  // Clear of lava: unchanged.
  assert.deepEqual(safeFromLava(get, P(52), 0.3, 1.8, 256), P(52));
  assert.deepEqual(safeFromLava(get, P(71.01), 0.3, 1.8, 256), P(71.01));
  // Feet or head in lava: onto the floor of the pocket above.
  assert.deepEqual(safeFromLava(get, P(50.2), 0.3, 1.8, 256), [0.5, 60.01, 0.5]);
  assert.deepEqual(safeFromLava(get, P(50.2 - 1.5), 0.3, 1.8, 256), [0.5, 60.01, 0.5]);
  // Off the middle of the cell: centred in the column.
  assert.deepEqual(safeFromLava(get, [0.95, 51, 0.1], 0.3, 1.8, 256), [0.5, 60.01, 0.5]);
  // Lava beside, under the edge of the body.
  const beside = (x, y, z) => (x === 1 && y === 40 ? B.LAVA : y <= 39 ? B.STONE : B.AIR);
  assert.deepEqual(safeFromLava(beside, [0.85, 40, 0.5], 0.3, 1.8, 256), [0.5, 40.01, 0.5]);
  // No floor above: null (the caller places the player at the spawn).
  const sea = (x, y, z) => (y === 10 ? B.LAVA : y < 10 ? B.STONE : B.WATER);
  assert.equal(safeFromLava(sea, P(10), 0.3, 1.8, 64), null);
});

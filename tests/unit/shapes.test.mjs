import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeBoxes, shapeFaces, coverMask, facingFromLook } from '../../src/shapes.js';
import { B, BLOCKS, OPAQUE, SOLID, LIGHT_OP, blockBox, blockBoxes, blockDrops } from '../../src/blocks.js';
import { creativeItems } from '../../src/items.js';

const plain = (boxes) => JSON.parse(JSON.stringify(boxes));

test('slab boxes', () => {
  assert.deepEqual(plain(shapeBoxes({ shape: 'slab', half: 'bottom' })), [[[0, 0, 0], [1, 0.5, 1]]]);
  assert.deepEqual(plain(shapeBoxes({ shape: 'slab', half: 'top' })), [[[0, 0.5, 0], [1, 1, 1]]]);
  assert.equal(shapeBoxes({ shape: 'cube' }), null);
  assert.equal(shapeBoxes({ shape: 'cross' }), null);
});

test('stair boxes: the bottom half and a top box toward the facing', () => {
  const want = {
    n: [[0, 0.5, 0], [1, 1, 0.5]], e: [[0.5, 0.5, 0], [1, 1, 1]],
    s: [[0, 0.5, 0.5], [1, 1, 1]], w: [[0, 0.5, 0], [0.5, 1, 1]],
  };
  for (const [facing, top] of Object.entries(want)) {
    assert.deepEqual(plain(shapeBoxes({ shape: 'stairs', facing })), [[[0, 0, 0], [1, 0.5, 1]], top], facing);
  }
});

test('the four stair facings are quarter turns of one another', () => {
  // A quarter turn clockwise seen from above (north to east): (x, z) -> (1 - z, x).
  const turn = ([lo, hi]) => {
    const a = [1 - lo[2], lo[0]], b = [1 - hi[2], hi[0]];
    return [[Math.min(a[0], b[0]), lo[1], Math.min(a[1], b[1])], [Math.max(a[0], b[0]), hi[1], Math.max(a[1], b[1])]];
  };
  const order = ['n', 'e', 's', 'w'];
  order.forEach((f, i) => {
    const next = order[(i + 1) % 4];
    assert.deepEqual(plain(shapeBoxes({ shape: 'stairs', facing: f }).map(turn)), plain(shapeBoxes({ shape: 'stairs', facing: next })), `${f} -> ${next}`);
  });
});

test('the same def always gives the same box list', () => {
  assert.equal(shapeBoxes({ shape: 'slab', half: 'top' }), shapeBoxes({ shape: 'slab', half: 'top' }));
  assert.equal(blockBoxes(B.STONE_STAIRS_E), blockBoxes(B.STONE_STAIRS_E));
});

test('stair faces: no face drawn where the two boxes meet', () => {
  const faces = shapeFaces(shapeBoxes({ shape: 'stairs', facing: 'n' }));
  // The top box's underside is all against the bottom box; the bottom box's top is half covered.
  const up = faces.filter((f) => f[0] === 2), down = faces.filter((f) => f[0] === 3);
  assert.deepEqual(down.map((f) => f.slice(1)), [[0, 0, 0, 1, 0, 1, 1]]);
  assert.deepEqual(up.map((f) => f.slice(1)).sort(), [[0, 0.5, 0.5, 1, 0.5, 1, 0], [0, 1, 0, 1, 1, 0.5, 1]].sort());
});

test('which block sides a shape covers completely', () => {
  const bits = (...fis) => fis.reduce((m, f) => m | (1 << f), 0);
  assert.equal(coverMask(shapeBoxes({ shape: 'slab', half: 'bottom' })), bits(3));
  assert.equal(coverMask(shapeBoxes({ shape: 'slab', half: 'top' })), bits(2));
  // North stairs: the bottom and the back (north, -z) are whole.
  assert.equal(coverMask(shapeBoxes({ shape: 'stairs', facing: 'n' })), bits(3, 5));
  assert.equal(coverMask(shapeBoxes({ shape: 'stairs', facing: 'e' })), bits(3, 0));
});

test('stairs face away from the player', () => {
  assert.equal(facingFromLook(0, -1), 'n');
  assert.equal(facingFromLook(1, 0.2), 'e');
  assert.equal(facingFromLook(-0.1, 0.9), 's');
  assert.equal(facingFromLook(-0.8, 0.3), 'w');
});

test('slab and stair blocks: names, ids, fields, drops and the palette', () => {
  const ids = ['STONE_SLAB', 'STONE_SLAB_TOP', 'STONE_STAIRS_N', 'STONE_STAIRS_E', 'STONE_STAIRS_S', 'STONE_STAIRS_W',
    'PLANKS_SLAB', 'PLANKS_SLAB_TOP', 'PLANKS_STAIRS_N', 'PLANKS_STAIRS_E', 'PLANKS_STAIRS_S', 'PLANKS_STAIRS_W'].map((k) => B[k]);
  ids.forEach((id, i) => assert.equal(id, ids[0] + i, 'registered in order'));
  assert.equal(BLOCKS[B.STONE_SLAB].name, 'Stone Slab');
  assert.equal(BLOCKS[B.STONE_SLAB_TOP].name, 'Stone Slab');
  assert.equal(BLOCKS[B.PLANKS_STAIRS_W].name, 'Oak Plank Stairs');
  for (const [base, keys] of [[B.STONE, ['STONE_SLAB', 'STONE_SLAB_TOP', 'STONE_STAIRS_N', 'STONE_STAIRS_E', 'STONE_STAIRS_S', 'STONE_STAIRS_W']],
    [B.PLANKS, ['PLANKS_SLAB', 'PLANKS_SLAB_TOP', 'PLANKS_STAIRS_N', 'PLANKS_STAIRS_E', 'PLANKS_STAIRS_S', 'PLANKS_STAIRS_W']]]) {
    for (const k of keys) {
      const d = BLOCKS[B[k]], b = BLOCKS[base];
      assert.equal(d.base, base, k);
      for (const f of ['top', 'side', 'bottom', 'hardness', 'tool', 'tier', 'sound', 'category']) assert.equal(d[f], b[f], `${k}.${f}`);
      assert.equal(d.opaque, false);
      assert.equal(d.solid, true);
      assert.equal(d.lightOp, 15);
      assert.equal(OPAQUE[B[k]], 0, `${k} does not hide neighbour faces as a cube would`);
      assert.equal(SOLID[B[k]], 1);
      assert.equal(LIGHT_OP[B[k]], 15);
    }
  }
  assert.equal(BLOCKS[B.STONE_SLAB].shape, 'slab');
  assert.equal(BLOCKS[B.STONE_SLAB].half, 'bottom');
  assert.equal(BLOCKS[B.STONE_SLAB_TOP].half, 'top');
  assert.equal(BLOCKS[B.STONE_STAIRS_S].shape, 'stairs');
  assert.equal(BLOCKS[B.STONE_STAIRS_S].facing, 's');
  // The hidden variants drop the item a player holds.
  assert.deepEqual(blockDrops(B.STONE_SLAB_TOP), [[B.STONE_SLAB, 1]]);
  assert.deepEqual(blockDrops(B.STONE_SLAB), [[B.STONE_SLAB, 1]]);
  for (const k of ['E', 'S', 'W']) assert.deepEqual(blockDrops(B[`PLANKS_STAIRS_${k}`]), [[B.PLANKS_STAIRS_N, 1]]);
  assert.deepEqual(blockDrops(B.PLANKS_STAIRS_N), [[B.PLANKS_STAIRS_N, 1]]);
  const pal = creativeItems().map((e) => e.id);
  for (const k of ['STONE_SLAB', 'STONE_STAIRS_N', 'PLANKS_SLAB', 'PLANKS_STAIRS_N']) assert.ok(pal.includes(B[k]), k);
  for (const k of ['STONE_SLAB_TOP', 'STONE_STAIRS_E', 'STONE_STAIRS_S', 'STONE_STAIRS_W', 'PLANKS_SLAB_TOP', 'PLANKS_STAIRS_E']) assert.ok(!pal.includes(B[k]), k);
});

test('blockBox keeps one box for torches and plants; blockBoxes lists any block', () => {
  assert.ok(Array.isArray(blockBox(B.TORCH)) && blockBox(B.TORCH).length === 2);
  assert.equal(blockBox(B.STONE), null);
  assert.equal(blockBoxes(B.STONE), null);
  assert.deepEqual(blockBoxes(B.TORCH), [blockBox(B.TORCH)]);
  assert.deepEqual(blockBoxes(B.TALL_GRASS), [blockBox(B.TALL_GRASS)]);
  assert.deepEqual(plain(blockBoxes(B.STONE_SLAB_TOP)), [[[0, 0.5, 0], [1, 1, 1]]]);
  assert.equal(blockBoxes(B.PLANKS_STAIRS_W).length, 2);
});

// ---------- collision and aiming ----------
import { Body, raycast } from '../../src/physics.js';

// A flat stone floor (y < 10) plus the given blocks: { 'x,y,z': id }.
function flatWorld(extra = {}) {
  return { getBlock: (x, y, z) => extra[`${x},${y},${z}`] ?? (y < 10 ? B.STONE : B.AIR) };
}
function walk(world, body, vx, vz, seconds) {
  for (let t = 0; t < seconds; t += 0.02) {
    body.vel[0] = vx; body.vel[2] = vz;
    body.vel[1] -= 28 * 0.02;
    body.move(0.02);
  }
}

test('a body rests on a bottom slab and under a top slab', () => {
  const w = flatWorld({ '0,10,0': B.STONE_SLAB, '0,12,0': B.STONE_SLAB_TOP });
  const b = new Body(w, 0.3, 0.6);
  b.pos = [0.5, 11, 0.5];
  walk(w, b, 0, 0, 1);
  assert.ok(Math.abs(b.pos[1] - 10.5) < 0.01 && b.onGround, `y ${b.pos[1]}`);
  // Jumping from there, the head stops under the top slab's lower side at 12.5.
  b.vel[1] = 10;
  b.move(0.1);
  assert.ok(b.pos[1] + 0.6 <= 12.5 + 1e-6, `head ${b.pos[1] + 0.6}`);
});

test('walking into a half-high step climbs it; a full block stops the body', () => {
  const slabs = Object.fromEntries([3, 4, 5, 6, 7, 8, 9].map((x) => [`${x},10,0`, B.STONE_SLAB]));
  const w = flatWorld({ ...slabs, '3,10,2': B.STONE });
  const a = new Body(w, 0.3, 1.8);
  a.stepHeight = 0.5;
  a.pos = [0.5, 10, 0.5];
  walk(w, a, 4, 0, 1.5);
  assert.ok(a.pos[0] > 3.5 && Math.abs(a.pos[1] - 10.5) < 0.01, `stepped onto the slab: ${a.pos}`);
  const b = new Body(w, 0.3, 1.8);
  b.stepHeight = 0.5;
  b.pos = [0.5, 10, 2.5];
  walk(w, b, 4, 0, 1.5);
  assert.ok(b.pos[0] < 3 && Math.abs(b.pos[1] - 10) < 0.01 && b.hitWall, `stopped at the block: ${b.pos}`);
  // Without a step height (items), the slab stops it too.
  const c = new Body(w, 0.3, 1.8);
  c.pos = [0.5, 10, 0.5];
  walk(w, c, 4, 0, 1.5);
  assert.ok(c.pos[0] < 3, `${c.pos}`);
});

test('the ray cast hits the nearest box of a stair and reports it', () => {
  const w = flatWorld({ '0,10,0': B.STONE_STAIRS_N });
  // From the south, level with the upper half: past the low front step, onto the high back box.
  const hi = raycast(w, [0.5, 10.75, 3], [0, 0, -1], 6);
  assert.deepEqual(hi.hit, [0, 10, 0]);
  assert.deepEqual(hi.normal, [0, 0, 1]);
  assert.equal(hi.box, blockBoxes(B.STONE_STAIRS_N)[1]);
  assert.ok(Math.abs(hi.point[2] - 0.5) < 1e-9);
  // Level with the lower half: the bottom box's front.
  const lo = raycast(w, [0.5, 10.25, 3], [0, 0, -1], 6);
  assert.equal(lo.box, blockBoxes(B.STONE_STAIRS_N)[0]);
  assert.ok(Math.abs(lo.point[2] - 1) < 1e-9);
  // Over a bottom slab, the ray passes the empty upper half and hits what is behind.
  const w2 = flatWorld({ '0,10,0': B.STONE_SLAB, '0,10,-1': B.STONE });
  const past = raycast(w2, [0.5, 10.75, 3], [0, 0, -1], 6);
  assert.deepEqual(past.hit, [0, 10, -1]);
  assert.equal(past.box, undefined);
});

test('a slab or stairs with an unknown half or facing fails when it is defined', () => {
  assert.throws(() => shapeBoxes({ name: 'Odd Stairs', shape: 'stairs', facing: 'up' }), /facing/);
  assert.throws(() => shapeBoxes({ name: 'Odd Slab', shape: 'slab' }), /half/);
});

test('torches and plants need a whole face to stand on or hang from', async () => {
  const { solidFace } = await import('../../src/blocks.js');
  assert.equal(solidFace(B.STONE, 2), true);
  assert.equal(solidFace(B.GLASS, 2), true, 'non-opaque full blocks still hold torches');
  assert.equal(solidFace(B.STONE_SLAB, 2), false);
  assert.equal(solidFace(B.STONE_SLAB, 0), false, 'the half-high side of a slab');
  assert.equal(solidFace(B.STONE_SLAB_TOP, 2), true);
  assert.equal(solidFace(B.STONE_STAIRS_N, 5), true, 'the back of stairs');
  assert.equal(solidFace(B.STONE_STAIRS_N, 2), false);
  assert.equal(solidFace(B.TORCH, 2), false);
});

// ---------- thin panels: doors (section 5, task 4) ----------

test('door boxes: a 3/16 panel on the side it faces when closed, turned by its hinge when open', async () => {
  const { PANEL, THIN } = await import('../../src/shapes.js');
  const { COVER, solidFace } = await import('../../src/blocks.js');
  const door = (facing, hinge, open) => plain(shapeBoxes({ shape: 'door', state: { half: 'lower', facing, hinge, open } }));
  assert.deepEqual([...THIN].sort(), ['door', 'ladder', 'trapdoor']);
  assert.deepEqual(door('n', 'l', false), [[[0, 0, 0], [1, 1, 3 / 16]]]);
  assert.deepEqual(door('n', 'l', true), [[[13 / 16, 0, 0], [1, 1, 1]]], 'hinge left (east, seen from the north): the east panel');
  assert.deepEqual(door('n', 'r', true), [[[0, 0, 0], [3 / 16, 1, 1]]], 'hinge right: the west panel');
  assert.deepEqual(plain(PANEL.e), [[13 / 16, 0, 0], [1, 1, 1]]);
  const left = { n: 'e', e: 's', s: 'w', w: 'n' }, right = { n: 'w', e: 'n', s: 'e', w: 's' };
  for (const facing of ['n', 'e', 's', 'w']) for (const hinge of ['l', 'r']) for (const open of [false, true]) {
    const boxes = shapeBoxes({ shape: 'door', state: { half: 'upper', facing, hinge, open } });
    const side = open ? (hinge === 'l' ? left : right)[facing] : facing;
    assert.equal(boxes.length, 1);
    assert.equal(boxes[0], PANEL[side], `${facing} ${hinge} ${open}: the shared ${side} panel`);
    const [lo, hi] = boxes[0];
    const size = [0, 1, 2].map((a) => hi[a] - lo[a]);
    // Full height and width, 3/16 thick along one horizontal axis, against a cell edge.
    assert.equal(size[1], 1);
    const thin = size[0] < 1 ? 0 : 2;
    assert.equal(size[thin], 3 / 16, `${facing} ${hinge} ${open}`);
    assert.equal(size[2 - thin], 1);
    assert.ok(lo[thin] === 0 || hi[thin] === 1, 'on a cell edge');
  }
  // Nothing attaches to a door, and it never counts as a whole face.
  assert.equal(COVER[B.OAK_DOOR], 0);
  for (let fi = 0; fi < 6; fi++) assert.equal(solidFace(B.OAK_DOOR, fi), false, `face ${fi}`);
  assert.throws(() => shapeBoxes({ name: 'Odd Door', shape: 'door', state: { facing: 'up', hinge: 'l', open: false } }), /facing/);
});

// ---------- thin panels: trapdoors and ladders (section 5, task 5) ----------

test('trapdoor boxes: a 3 px hatch on the bottom or top of the cell, the door panel of its facing when open', async () => {
  const { PANEL } = await import('../../src/shapes.js');
  const { COVER, solidFace } = await import('../../src/blocks.js');
  const trap = (half, facing, open) => shapeBoxes({ shape: 'trapdoor', state: { half, facing, open } });
  for (const facing of ['n', 'e', 's', 'w']) {
    assert.deepEqual(plain(trap('bottom', facing, false)), [[[0, 0, 0], [1, 3 / 16, 1]]], `bottom ${facing}`);
    assert.deepEqual(plain(trap('top', facing, false)), [[[0, 13 / 16, 0], [1, 1, 1]]], `top ${facing}`);
    for (const half of ['bottom', 'top']) {
      const open = trap(half, facing, true);
      assert.equal(open.length, 1);
      assert.equal(open[0], PANEL[facing], `${half} ${facing} open: the door panel of its facing`);
    }
  }
  // The same def always gives the same array.
  assert.equal(trap('bottom', 'n', false), trap('bottom', 'e', false));
  // Registered blocks: their boxes, and nothing attaches to them.
  assert.deepEqual(plain(BLOCKS[B.OAK_TRAPDOOR].state), { half: 'bottom', facing: 'n', open: false });
  assert.deepEqual(plain(blockBoxes(B.OAK_TRAPDOOR)), [[[0, 0, 0], [1, 3 / 16, 1]]]);
  assert.deepEqual(plain(blockBoxes(B.MAPLE_TRAPDOOR_TEO)), plain([PANEL.e]));
  for (const id of [B.OAK_TRAPDOOR, B.OAK_TRAPDOOR_TNC, B.LADDER_N, B.LADDER_W]) {
    assert.equal(COVER[id], 0);
    for (let fi = 0; fi < 6; fi++) assert.equal(solidFace(id, fi), false, `${BLOCKS[id].name} face ${fi}`);
  }
  assert.throws(() => shapeBoxes({ name: 'Odd Trapdoor', shape: 'trapdoor', state: { half: 'middle', facing: 'n', open: false } }), /half/);
  assert.throws(() => shapeBoxes({ name: 'Odd Trapdoor', shape: 'trapdoor', state: { half: 'top', facing: 'up', open: true } }), /facing/);
});

test('ladder boxes: a 3 px panel against the side its wall is on (an open trapdoor\'s thickness)', () => {
  const want = {
    n: [[0, 0, 0], [1, 1, 3 / 16]], e: [[13 / 16, 0, 0], [1, 1, 1]],
    s: [[0, 0, 13 / 16], [1, 1, 1]], w: [[0, 0, 0], [3 / 16, 1, 1]],
  };
  for (const [f, box] of Object.entries(want)) {
    assert.deepEqual(plain(shapeBoxes({ shape: 'ladder', facing: f })), [box], f);
    const id = B[`LADDER_${f.toUpperCase()}`];
    assert.deepEqual(plain(blockBoxes(id)), [box], `LADDER_${f.toUpperCase()}`);
    assert.equal(SOLID[id], 1, 'a real panel: bodies stop at it');
    assert.equal(OPAQUE[id], 0);
    assert.equal(LIGHT_OP[id], 0);
  }
  assert.throws(() => shapeBoxes({ name: 'Odd Ladder', shape: 'ladder', facing: 'up' }), /facing/);
});

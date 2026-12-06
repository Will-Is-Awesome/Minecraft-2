// Doors (section 5, task 4): two blocks placed together, a hinge that follows the aim point or
// pairs with a neighbour, both halves going together with exactly one door dropped, toggling that
// moves both halves and is saved, never closing on a body, collision and water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS, BOXES, blockDrops, withState, isWater } from '../../src/blocks.js';
import { WH } from '../../src/consts.js';
import { Body } from '../../src/physics.js';
import { doorPlacement, toggleAt } from '../../src/doors.js';

// Flat world: grass at y 192 (G), plants cleared above it, chunks -1..1 loaded.
const G = 192, Y = 193, X = 8, Z = 8;
function flatWorld() {
  const w = new World(5, {}, { type: 'flat' });
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) w.ensure(cx, cz, LIT);
  for (let z = -16; z < 32; z++) for (let x = -16; x < 32; x++) w.setBlock(x, Y, z, B.AIR);
  return w;
}
// A click on the top of the ground at (x, z), at the aim point (ax, az) inside that cell.
const onGround = (w, x, z, ax = 0.5, az = 0.5, y = G) => ({ hit: [x, y, z], normal: [0, 1, 0], id: w.getBlock(x, y, z), point: [x + ax, y + 1, z + az] });
const SOUTH = [0, -0.6, 0.8]; // looking south, from the north
const broken = (w) => { const out = []; w.onBlockBroken = (x, y, z, id) => out.push([x, y, z, id]); return out; };
// Sets both halves of a placement.
const put = (w, pl) => { w.setBlock(...pl.lower.p, pl.lower.id); w.setBlock(...pl.upper.p, pl.upper.id); };
const state = (id) => BLOCKS[id].state;

test('a door is two blocks', () => {
  const w = flatWorld();
  const pl = doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, SOUTH);
  assert.deepEqual(pl.lower.p, [X, Y, Z]);
  assert.deepEqual(pl.upper.p, [X, Y + 1, Z]);
  const lo = BLOCKS[pl.lower.id], up = BLOCKS[pl.upper.id];
  assert.equal(lo.variants, BLOCKS[B.OAK_DOOR].variants);
  assert.equal(up.variants, lo.variants);
  assert.equal(lo.state.half, 'lower');
  assert.equal(up.state.half, 'upper');
  assert.equal(lo.state.facing, 'n', 'the side the player placed it from');
  assert.equal(up.state.facing, 'n');
  assert.equal(up.state.hinge, lo.state.hinge);
  assert.equal(lo.state.open, false);
  assert.equal(up.state.open, false);
  // The other three ways.
  assert.equal(state(doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, [0, -0.6, -0.8]).lower.id).facing, 's');
  assert.equal(state(doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, [0.8, -0.6, 0]).lower.id).facing, 'w');
  assert.equal(state(doorPlacement(w, onGround(w, X, Z), B.IRON_DOOR, [-0.8, -0.6, 0]).lower.id).facing, 'e');
  // Lower halves drop the door; upper halves drop nothing.
  assert.deepEqual(blockDrops(pl.lower.id), [[B.OAK_DOOR, 1]]);
  assert.deepEqual(blockDrops(pl.upper.id), []);
  assert.equal(doorPlacement(w, onGround(w, X, Z), B.STONE, SOUTH), null, 'only doors');
});

test('the hinge follows the aim point, and pairs with a neighbour', () => {
  const w = flatWorld();
  // Facing north, seen from the north: left is east (+x), right is west.
  assert.equal(state(doorPlacement(w, onGround(w, X, Z, 0.8), B.OAK_DOOR, SOUTH).lower.id).hinge, 'l');
  assert.equal(state(doorPlacement(w, onGround(w, X, Z, 0.2), B.OAK_DOOR, SOUTH).lower.id).hinge, 'r');
  // Facing east (placed from the east, looking west): left is south (+z).
  assert.equal(state(doorPlacement(w, onGround(w, X, Z, 0.5, 0.8), B.OAK_DOOR, [-0.8, -0.6, 0]).lower.id).hinge, 'l');
  assert.equal(state(doorPlacement(w, onGround(w, X, Z, 0.5, 0.2), B.OAK_DOOR, [-0.8, -0.6, 0]).lower.id).hinge, 'r');
  // A first door hinged on its west side, then one east of it: whatever the aim, the second's hinge
  // goes on the far side from the first (east, its left), so the pair opens from the middle.
  const a = doorPlacement(w, onGround(w, X, Z, 0.2), B.OAK_DOOR, SOUTH);
  assert.equal(state(a.lower.id).hinge, 'r');
  put(w, a);
  const b = doorPlacement(w, onGround(w, X + 1, Z, 0.2), B.OAK_DOOR, SOUTH);
  assert.equal(state(b.lower.id).hinge, 'l');
  // West of the first: hinge on the west (its right).
  assert.equal(state(doorPlacement(w, onGround(w, X - 1, Z, 0.8), B.OAK_DOOR, SOUTH).lower.id).hinge, 'r');
  // A neighbour facing another way does not count: the aim decides.
  assert.equal(state(doorPlacement(w, onGround(w, X + 1, Z, 0.2), B.OAK_DOOR, [0, -0.6, -0.8]).lower.id).hinge, 'l',
    'facing south, left is west: the aim at x + 0.2 is the left half');
  // Doors on both sides: the aim decides.
  put(w, doorPlacement(w, onGround(w, X + 2, Z, 0.2), B.OAK_DOOR, SOUTH));
  assert.ok(BLOCKS[w.getBlock(X + 2, Y, Z)].door);
  assert.equal(state(doorPlacement(w, onGround(w, X + 1, Z, 0.8), B.OAK_DOOR, SOUTH).lower.id).hinge, 'l');
  assert.equal(state(doorPlacement(w, onGround(w, X + 1, Z, 0.2), B.OAK_DOOR, SOUTH).lower.id).hinge, 'r');
  // A cell already holding a door takes no other.
  put(w, b);
  assert.equal(doorPlacement(w, onGround(w, X + 1, Z), B.OAK_DOOR, SOUTH), null);
});

test('a door that cannot be whole is not placed', () => {
  const w = flatWorld();
  // A block in the upper cell.
  w.setBlock(X, Y + 1, Z, B.STONE);
  assert.equal(doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, SOUTH), null);
  // At the world top: the upper half would be outside the world.
  w.setBlock(X + 2, WH - 2, Z, B.STONE);
  assert.equal(doorPlacement(w, onGround(w, X + 2, Z, 0.5, 0.5, WH - 2), B.OAK_DOOR, SOUTH), null);
  w.setBlock(X + 2, WH - 3, Z, B.STONE);
  w.setBlock(X + 2, WH - 2, Z, B.AIR);
  assert.ok(doorPlacement(w, onGround(w, X + 2, Z, 0.5, 0.5, WH - 3), B.OAK_DOOR, SOUTH), 'one lower, it fits');
  // On a bottom slab: its top is not whole.
  w.setBlock(X + 4, G, Z, B.STONE_SLAB);
  assert.equal(doorPlacement(w, onGround(w, X + 4, Z), B.OAK_DOOR, SOUTH), null);
  // Water in the lower cell is replaceable: the door goes in.
  w.setBlock(X + 6, Y, Z, B.WATER);
  const pl = doorPlacement(w, onGround(w, X + 6, Z), B.OAK_DOOR, SOUTH);
  assert.ok(pl);
  assert.deepEqual(pl.lower.p, [X + 6, Y, Z]);
  // Clicking a plant places in its cell, as for any block.
  w.setBlock(X + 8, Y, Z, B.TALL_GRASS);
  assert.deepEqual(doorPlacement(w, { hit: [X + 8, Y, Z], normal: [0, 0, -1], id: B.TALL_GRASS, point: [X + 8.5, Y + 0.5, Z] }, B.OAK_DOOR, SOUTH).lower.p, [X + 8, Y, Z]);
});

test('one door drops however it goes', () => {
  const doors = (drops) => drops.reduce((n, [id, c]) => n + (id === B.OAK_DOOR ? c : 0), 0);
  const cases = [
    ['break the lower half', (w) => { w.setBlock(X, Y, Z, B.AIR); return blockDrops(w.lowerId); }, 1],
    ['break the upper half', (w) => { w.setBlock(X, Y + 1, Z, B.AIR); return blockDrops(w.upperId); }, 1],
    ['remove the block below', (w) => { w.setBlock(X, G, Z, B.AIR); return []; }, 1],
    ['stone over the upper half', (w) => { w.setBlock(X, Y + 1, Z, B.STONE); return []; }, 1],
    ['stone over the lower half (replaced, not broken)', (w) => { w.setBlock(X, Y, Z, B.STONE); return []; }, 0],
  ];
  for (const [name, act, want] of cases) {
    const w = flatWorld();
    const pl = doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, SOUTH);
    put(w, pl);
    w.tick(0.05);
    w.lowerId = pl.lower.id; w.upperId = pl.upper.id;
    const out = broken(w);
    const own = act(w);
    w.tick(0.05);
    const left = [w.getBlock(X, Y, Z), w.getBlock(X, Y + 1, Z)].filter((id) => BLOCKS[id].door);
    assert.deepEqual(left, [], `${name}: no half is left`);
    const total = doors(own) + doors(out.flatMap(([, , , id]) => blockDrops(id)));
    assert.equal(total, want, `${name}: ${total} doors`);
    // Nothing more happens later.
    for (let i = 0; i < 5; i++) w.tick(0.05);
    assert.equal(doors(out.flatMap(([, , , id]) => blockDrops(id))) + doors(own), want, `${name}: still ${want}`);
  }
});

test('a door stays while it is whole', () => {
  const w = flatWorld();
  put(w, doorPlacement(w, onGround(w, X, Z), B.PINE_DOOR, SOUTH));
  const out = broken(w);
  // Its neighbours change: nothing happens to it.
  w.setBlock(X + 1, Y, Z, B.STONE);
  w.setBlock(X, Y + 2, Z, B.STONE);
  w.setBlock(X, Y + 2, Z, B.AIR);
  for (let i = 0; i < 5; i++) w.tick(0.05);
  assert.ok(BLOCKS[w.getBlock(X, Y, Z)].door && BLOCKS[w.getBlock(X, Y + 1, Z)].door);
  assert.deepEqual(out, []);
  // Two doors of different kinds stacked do not make one door: each lower half needs its own upper.
  const w2 = flatWorld();
  w2.setBlock(X, Y, Z, B.OAK_DOOR);
  w2.setBlock(X, Y + 1, Z, withState(B.BIRCH_DOOR, { half: 'upper' }));
  w2.tick(0.05);
  assert.equal(w2.getBlock(X, Y, Z), B.AIR);
  assert.equal(w2.getBlock(X, Y + 1, Z), B.AIR);
});

test('toggling moves both halves and is saved', () => {
  const w = flatWorld();
  const pl = doorPlacement(w, onGround(w, X, Z, 0.8), B.OAK_DOOR, SOUTH);
  put(w, pl);
  assert.deepEqual(toggleAt(w, X, Y + 1, Z, () => false), { open: true });
  assert.equal(w.getBlock(X, Y, Z), withState(pl.lower.id, { open: true }));
  assert.equal(w.getBlock(X, Y + 1, Z), withState(pl.upper.id, { open: true }));
  for (let i = 0; i < 3; i++) w.tick(0.05);
  // A world rebuilt from the save has the open door.
  const w2 = new World(5, JSON.parse(JSON.stringify(w.serializeMods())), { type: 'flat' });
  w2.ensure(0, 0, LIT);
  assert.equal(w2.getBlock(X, Y, Z), withState(pl.lower.id, { open: true }));
  assert.equal(w2.getBlock(X, Y + 1, Z), withState(pl.upper.id, { open: true }));
  // Toggling the lower half closes both.
  assert.deepEqual(toggleAt(w2, X, Y, Z, () => false), { open: false });
  assert.equal(w2.getBlock(X, Y, Z), pl.lower.id);
  assert.equal(w2.getBlock(X, Y + 1, Z), pl.upper.id);
  // Not a toggling block: nothing.
  assert.equal(toggleAt(w2, X, G, Z, () => false), null);
  assert.equal(toggleAt(w2, X + 3, Y, Z, () => false), null);
});

test('a panel does not close on a body', () => {
  const w = flatWorld();
  const pl = doorPlacement(w, onGround(w, X, Z, 0.8), B.OAK_DOOR, SOUTH);
  put(w, pl);
  const asked = [];
  assert.equal(toggleAt(w, X, Y, Z, (p, boxes) => { asked.push([p, boxes]); return true; }), null);
  assert.equal(w.getBlock(X, Y, Z), pl.lower.id);
  assert.equal(w.getBlock(X, Y + 1, Z), pl.upper.id);
  // It asked about the new (open) panel of a half.
  assert.ok(asked.length >= 1);
  assert.equal(asked[0][1], BOXES[withState(pl.lower.id, { open: true })]);
  // Only the upper half's new panel overlaps (a body higher up): still nothing moves.
  assert.equal(toggleAt(w, X, Y, Z, (p) => p[1] === Y + 1), null);
  assert.equal(w.getBlock(X, Y, Z), pl.lower.id);
  assert.equal(w.getBlock(X, Y + 1, Z), pl.upper.id);
  // A real body standing in the doorway, where the open panel would swing to (the east side).
  const body = new Body(w, 0.3, 1.8);
  body.pos = [X + 0.85, Y, Z + 0.5];
  const blocked = (p, boxes) => body.overlapsBlock(...p, boxes);
  assert.equal(toggleAt(w, X, Y, Z, blocked), null);
  body.pos = [X + 0.5, Y, Z + 0.5]; // in the middle of the cell: clear of both panels
  assert.deepEqual(toggleAt(w, X, Y, Z, blocked), { open: true });
  body.pos = [X + 0.5, Y, Z + 0.1]; // on the closed panel's line
  assert.equal(toggleAt(w, X, Y, Z, blocked), null, 'it does not close on the body');
  assert.equal(state(w.getBlock(X, Y, Z)).open, true);
});

function walk(body, vx, vz, seconds) {
  for (let t = 0; t < seconds; t += 0.02) {
    body.vel[0] = vx; body.vel[2] = vz;
    body.vel[1] -= 28 * 0.02;
    body.move(0.02);
  }
}

test('a closed door blocks and an open one lets through', () => {
  const w = flatWorld();
  // A wall with a doorway at X, the door closed on its north side.
  for (const dx of [-1, 1]) for (const dy of [0, 1, 2]) w.setBlock(X + dx, Y + dy, Z, B.STONE);
  w.setBlock(X, Y + 2, Z, B.STONE);
  put(w, doorPlacement(w, onGround(w, X, Z, 0.8), B.OAK_DOOR, SOUTH));
  const body = () => { const b = new Body(w, 0.3, 1.8); b.stepHeight = 0.5; b.pos = [X + 0.5, Y, Z - 1.5]; return b; };
  const a = body();
  walk(a, 0, 4, 2);
  assert.ok(Math.abs(a.pos[2] - (Z - 0.3)) < 0.01 && a.hitWall, `stopped at the panel: ${a.pos}`);
  toggleAt(w, X, Y, Z, () => false);
  const b = body();
  walk(b, 0, 4, 2);
  assert.ok(b.pos[2] > Z + 2, `walked through: ${b.pos}`);
  // At a chunk border: a door at x = 15 closed on its east side, and one at x = 16 closed on its west.
  for (const [dx, look] of [[15, [-0.8, -0.6, 0]], [16, [0.8, -0.6, 0]]]) {
    const v = flatWorld();
    const pl = doorPlacement(v, onGround(v, dx, Z), B.IRON_DOOR, look);
    put(v, pl);
    const c = new Body(v, 0.3, 1.8);
    c.stepHeight = 0.5;
    c.pos = [13.5, Y, Z + 0.5];
    walk(c, 4, 0, 2);
    const face = dx === 15 ? 15 + 13 / 16 : 16;
    assert.ok(Math.abs(c.pos[0] + 0.3 - face) < 0.01, `x ${dx}: stopped at ${c.pos[0] + 0.3}, the panel at ${face}`);
    // From the other side too.
    const d = new Body(v, 0.3, 1.8);
    d.stepHeight = 0.5;
    d.pos = [18.5, Y, Z + 0.5];
    walk(d, -4, 0, 2);
    const back = dx === 15 ? 16 : 16 + 3 / 16;
    assert.ok(Math.abs(d.pos[0] - 0.3 - back) < 0.01, `x ${dx} from the east: stopped at ${d.pos[0] - 0.3}, the panel at ${back}`);
  }
});

test('water flows around a door, not through its cell', () => {
  const w = flatWorld();
  put(w, doorPlacement(w, onGround(w, X, Z), B.OAK_DOOR, SOUTH));
  w.setBlock(X, Y, Z - 1, B.WATER);
  for (let i = 0; i < 80; i++) w.tick(0.25);
  assert.ok(BLOCKS[w.getBlock(X, Y, Z)].door && BLOCKS[w.getBlock(X, Y + 1, Z)].door, 'the door stands');
  assert.ok(isWater(w.getBlock(X + 1, Y, Z)) && isWater(w.getBlock(X - 1, Y, Z)), 'water beside it');
  assert.ok(isWater(w.getBlock(X, Y, Z + 1)), 'and round behind it');
  // In a wall too long to go round, nothing gets behind it.
  const v = flatWorld();
  for (let dx = -9; dx <= 9; dx++) if (dx) v.setBlock(X + dx, Y, Z, B.STONE);
  put(v, doorPlacement(v, onGround(v, X, Z), B.OAK_DOOR, SOUTH));
  v.setBlock(X, Y, Z - 1, B.WATER);
  for (let i = 0; i < 80; i++) v.tick(0.25);
  assert.ok(BLOCKS[v.getBlock(X, Y, Z)].door);
  assert.ok(isWater(v.getBlock(X + 3, Y, Z - 1)), 'the water spread along the wall');
  for (let dx = -3; dx <= 3; dx++) assert.equal(v.getBlock(X + dx, Y, Z + 1), B.AIR, `no water behind the door at ${dx}`);
});

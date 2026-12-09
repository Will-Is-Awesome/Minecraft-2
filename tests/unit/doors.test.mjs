// Doors (section 5, task 4): two blocks placed together, a hinge that follows the aim point or
// pairs with a neighbour, both halves going together with exactly one door dropped, toggling that
// moves both halves and is saved, never closing on a body, collision and water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS, BOXES, blockDrops, withState, isWater } from '../../src/blocks.js';
import { WH } from '../../src/consts.js';
import { Body } from '../../src/physics.js';
import { doorPlacement, toggleAt, trapdoorPlacement, isOtherHalf } from '../../src/doors.js';
import { PANEL } from '../../src/shapes.js';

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

test('isOtherHalf: the same kind of door in the other half, any facing or state', () => {
  const lower = BLOCKS[B.OAK_DOOR_LNLC];
  assert.ok(isOtherHalf(B.OAK_DOOR_UNLC, lower));
  assert.ok(isOtherHalf(B.OAK_DOOR_UERO, lower), 'states need not match');
  assert.ok(!isOtherHalf(B.OAK_DOOR_LNLC, lower), 'same half');
  assert.ok(!isOtherHalf(B.BIRCH_DOOR_UNLC, lower), 'another kind');
  assert.ok(!isOtherHalf(B.AIR, lower));
  assert.ok(isOtherHalf(B.OAK_DOOR_LSRO, BLOCKS[B.OAK_DOOR_UNLC]));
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

// ---------- trapdoors (section 5, task 5) ----------

const plainBoxes = (boxes) => JSON.parse(JSON.stringify(boxes));

test('toggling a trapdoor stands it against its facing side and lays it back down', () => {
  const w = flatWorld();
  const id = withState(B.OAK_TRAPDOOR, { facing: 'e' });
  w.setBlock(X, Y, Z, id);
  assert.deepEqual(plainBoxes(BOXES[id]), [[[0, 0, 0], [1, 3 / 16, 1]]]);
  assert.deepEqual(toggleAt(w, X, Y, Z, () => false), { open: true });
  const open = w.getBlock(X, Y, Z);
  assert.equal(open, withState(id, { open: true }));
  assert.deepEqual(state(open), { half: 'bottom', facing: 'e', open: true });
  assert.equal(BOXES[open][0], PANEL.e, 'against the east side');
  // Only its own cell changes.
  assert.equal(w.getBlock(X, Y + 1, Z), B.AIR);
  assert.deepEqual(toggleAt(w, X, Y, Z, () => false), { open: false });
  assert.equal(w.getBlock(X, Y, Z), id);
  // A top trapdoor opens against the same side.
  const top = withState(B.BIRCH_TRAPDOOR, { half: 'top', facing: 's' });
  w.setBlock(X + 2, Y, Z, top);
  toggleAt(w, X + 2, Y, Z, () => false);
  assert.equal(BOXES[w.getBlock(X + 2, Y, Z)][0], PANEL.s);
});

test('a trapdoor does not open or close on a body', () => {
  const w = flatWorld();
  const id = withState(B.OAK_TRAPDOOR, { facing: 'e' });
  w.setBlock(X, Y, Z, id);
  // Standing by the east side of the cell, where the open hatch would stand.
  const body = new Body(w, 0.3, 1.8);
  body.pos = [X + 1.2, Y + 3 / 16, Z + 0.5];
  const blocked = (p, boxes) => body.overlapsBlock(...p, boxes);
  assert.equal(toggleAt(w, X, Y, Z, blocked), null);
  assert.equal(w.getBlock(X, Y, Z), id, 'unchanged');
  // Clear of the east side: it opens; then a body standing in the cell keeps it from closing on it.
  body.pos = [X + 2, Y, Z + 0.5];
  assert.deepEqual(toggleAt(w, X, Y, Z, blocked), { open: true });
  body.pos = [X + 0.4, Y, Z + 0.5];
  assert.equal(toggleAt(w, X, Y, Z, blocked), null);
  assert.equal(state(w.getBlock(X, Y, Z)).open, true, 'still open');
});

test('bodies walk over a closed bottom trapdoor, stand on a closed top one and fall through an open one', () => {
  const w = flatWorld();
  // A bottom hatch on the ground: a 3 px step.
  w.setBlock(X, Y, Z, B.OAK_TRAPDOOR);
  const a = new Body(w, 0.3, 1.8);
  a.stepHeight = 0.5;
  a.pos = [X - 1.5, Y, Z + 0.5];
  let highest = 0;
  for (let t = 0; t < 2; t += 0.02) {
    a.vel[0] = 3; a.vel[2] = 0; a.vel[1] -= 28 * 0.02;
    a.move(0.02);
    if (Math.floor(a.pos[0]) === X && Math.abs(a.pos[0] - X - 0.5) < 0.2) highest = Math.max(highest, a.pos[1]);
  }
  assert.ok(a.pos[0] > X + 2, `walked over: ${a.pos}`);
  assert.ok(Math.abs(highest - (Y + 3 / 16)) < 0.01, `on the hatch at ${highest}`);
  // A top hatch over a two-deep hole, flush with the ground.
  w.setBlock(X + 4, G, Z, B.AIR);
  w.setBlock(X + 4, G - 1, Z, B.AIR);
  const top = withState(B.OAK_TRAPDOOR, { half: 'top' });
  w.setBlock(X + 4, G, Z, top);
  const b = new Body(w, 0.3, 1.8);
  b.pos = [X + 4.5, Y + 1, Z + 0.5];
  for (let i = 0; i < 60; i++) { b.vel[1] -= 28 / 60; b.move(1 / 60); }
  assert.ok(b.onGround && Math.abs(b.pos[1] - Y) < 0.01, `stands on it: ${b.pos}`);
  // Open (the hatch stands against the north side): the body falls through.
  toggleAt(w, X + 4, G, Z, (p, boxes) => b.overlapsBlock(...p, boxes));
  assert.equal(state(w.getBlock(X + 4, G, Z)).open, true);
  for (let i = 0; i < 60; i++) { b.vel[1] -= 28 / 60; b.move(1 / 60); }
  assert.ok(Math.abs(b.pos[1] - (G - 1)) < 0.01, `fell to the bottom of the hole: ${b.pos}`);
});

test('a trapdoor keeps its state in the save, needs no support and drops one trapdoor', () => {
  const w = flatWorld();
  const id = withState(B.PINE_TRAPDOOR, { half: 'top', facing: 'w', open: true });
  w.setBlock(X, Y + 1, Z, id); // hanging in the air
  const out = broken(w);
  for (let i = 0; i < 3; i++) w.tick(0.05);
  const w2 = new World(5, JSON.parse(JSON.stringify(w.serializeMods())), { type: 'flat' });
  w2.ensure(0, 0, LIT);
  assert.equal(w2.getBlock(X, Y + 1, Z), id);
  // The blocks round it go: it stays.
  w.setBlock(X + 1, Y + 1, Z, B.STONE);
  w.setBlock(X + 1, Y + 1, Z, B.AIR);
  w.setBlock(X, G, Z, B.AIR);
  for (let i = 0; i < 5; i++) w.tick(0.05);
  assert.equal(w.getBlock(X, Y + 1, Z), id);
  assert.deepEqual(out, []);
  // Every state drops the trapdoor item, once.
  for (const v of BLOCKS[B.PINE_TRAPDOOR].variants.ids) assert.deepEqual(blockDrops(v), [[B.PINE_TRAPDOOR, 1]]);
  assert.equal(BLOCKS[B.PINE_TRAPDOOR].variants.ids.length, 16);
});

test('trapdoor placement: the top half from an underside or a side\'s upper half; facing the clicked side or away from the player', () => {
  const w = flatWorld();
  w.setBlock(X, Y, Z, B.STONE);
  const pl = (hit, look = SOUTH) => trapdoorPlacement(w, hit, B.OAK_TRAPDOOR, look);
  // On top of the ground: bottom half, facing away from the player (looking south: s).
  let r = pl(onGround(w, X + 2, Z));
  assert.deepEqual(r.p, [X + 2, Y, Z]);
  assert.deepEqual(state(r.id), { half: 'bottom', facing: 's', open: false });
  assert.equal(state(pl(onGround(w, X + 2, Z), [-0.8, -0.6, 0]).id).facing, 'w');
  // The east side of the stone, low: bottom half against the stone (west of the new cell).
  r = pl({ hit: [X, Y, Z], normal: [1, 0, 0], id: B.STONE, point: [X + 1, Y + 0.3, Z + 0.5] });
  assert.deepEqual(r.p, [X + 1, Y, Z]);
  assert.deepEqual(state(r.id), { half: 'bottom', facing: 'w', open: false });
  // High on the north side: top half, facing s (the stone is south of the new cell).
  r = pl({ hit: [X, Y, Z], normal: [0, 0, -1], id: B.STONE, point: [X + 0.5, Y + 0.7, Z] });
  assert.deepEqual(r.p, [X, Y, Z - 1]);
  assert.deepEqual(state(r.id), { half: 'top', facing: 's', open: false });
  // The underside of a block: top half.
  w.setBlock(X + 4, Y + 2, Z, B.STONE);
  r = pl({ hit: [X + 4, Y + 2, Z], normal: [0, -1, 0], id: B.STONE, point: [X + 4.5, Y + 2, Z + 0.5] }, [0.8, 0.6, 0]);
  assert.deepEqual(r.p, [X + 4, Y + 1, Z]);
  assert.deepEqual(state(r.id), { half: 'top', facing: 'e', open: false });
  // Into a cell that is taken: nothing. Only trapdoors.
  w.setBlock(X + 2, Y, Z, B.DIRT);
  assert.equal(pl(onGround(w, X + 2, Z)), null);
  assert.equal(trapdoorPlacement(w, onGround(w, X + 6, Z), B.STONE, SOUTH), null);
});

// ---------- light (2.5.2) ----------

test('closed doors and trapdoors block light; open ones, and ladders, let it through', async () => {
  const { LIGHT_OP } = await import('../../src/blocks.js');
  for (const key of ['OAK_DOOR', 'IRON_DOOR', 'OAK_TRAPDOOR']) {
    for (const id of BLOCKS[B[key]].variants.ids) assert.equal(LIGHT_OP[id], BLOCKS[id].state.open ? 0 : 15, `${key} ${JSON.stringify(BLOCKS[id].state)}`);
  }
  assert.equal(LIGHT_OP[B.LADDER_N], 0);
});

test('a stone hut with a closed door is dark inside; opening the door lets light in', () => {
  const w = flatWorld();
  // A hut: walls and roof of stone around a 3 x 3 x 2 room (x 7..9, y Y..Y+1, z 7..9), the door in
  // the north wall at (8, Y, 6), a hatch in the roof at (8, Y+2, 8).
  for (let x = 6; x <= 10; x++) for (let z = 6; z <= 10; z++) for (let y = Y; y <= Y + 2; y++) {
    const inside = x >= 7 && x <= 9 && z >= 7 && z <= 9 && y <= Y + 1;
    if (!inside) w.setBlock(x, y, z, B.STONE);
  }
  w.setBlock(8, Y, 6, B.AIR); w.setBlock(8, Y + 1, 6, B.AIR); w.setBlock(8, Y + 2, 8, B.AIR);
  const pl = doorPlacement(w, onGround(w, 8, 6, 0.5, 0.5, G), B.OAK_DOOR, SOUTH);
  put(w, pl);
  const tp = trapdoorPlacement(w, { hit: [8, Y + 3, 8], normal: [0, -1, 0], id: B.AIR, point: [8.5, Y + 3, 8.5] }, B.OAK_TRAPDOOR, SOUTH)
    || { p: [8, Y + 2, 8], id: B.OAK_TRAPDOOR_TNC };
  w.setBlock(...tp.p, tp.id);
  assert.equal(BLOCKS[w.getBlock(8, Y, 6)].state.open, false);
  assert.equal(BLOCKS[w.getBlock(...tp.p)].state.open, false);
  const inside = () => { let sky = 0; for (let x = 7; x <= 9; x++) for (let z = 7; z <= 9; z++) for (let y = Y; y <= Y + 1; y++) sky = Math.max(sky, w.getLight(x, y, z).sky); return sky; };
  assert.equal(inside(), 0, 'closed: no light inside');
  toggleAt(w, 8, Y, 6, () => false);
  assert.ok(inside() >= 12, `door open: sky ${inside()}`);
  toggleAt(w, 8, Y, 6, () => false);
  assert.equal(inside(), 0, 'closed again: dark again');
  toggleAt(w, ...tp.p, () => false);
  assert.equal(inside(), 15, 'hatch open: sunlight falls straight in');
});

test('something lying in a slab or closed-trapdoor cell is drawn with the light around it, not black', () => {
  const w = flatWorld();
  w.setBlock(X, Y, Z, B.STONE_SLAB);
  w.setBlock(X + 2, Y, Z, B.OAK_TRAPDOOR);
  for (const x of [X, X + 2]) {
    assert.equal(w.getLight(x, Y, Z).sky, 0, 'the cell itself is dark');
    assert.equal(w.shownLight(x, Y, Z).sky, 15, 'drawn with the daylight above it');
  }
  assert.deepEqual(w.shownLight(X + 4, Y, Z), w.getLight(X + 4, Y, Z), 'an open cell keeps its own light');
  assert.deepEqual(w.shownLight(X, G, Z), w.getLight(X, G, Z), 'a full block keeps its own');
});

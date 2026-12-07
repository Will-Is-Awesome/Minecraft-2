// Ladders (section 5, task 5): a real World and Player stepped at 1/60 s. Climbing at
// CLIMB_SPEED, holding still while sneaking, sliding down without fall damage, ladders that need
// their wall (and wait while the wall's chunk is not loaded), and where a ladder cannot go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS, withState } from '../../src/blocks.js';
import { Player, CLIMB_SPEED } from '../../src/player.js';
import { ladderPlacement, doorPlacement } from '../../src/doors.js';

// Flat world: grass at y 192 (G), plants cleared above it, chunks -1..1 loaded.
const G = 192, Y = 193, Z = 8;
const DT = 1 / 60;
function flatWorld() {
  const w = new World(5, {}, { type: 'flat' });
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) w.ensure(cx, cz, LIT);
  for (let z = -16; z < 32; z++) for (let x = -16; x < 32; x++) w.setBlock(x, Y, z, B.AIR);
  return w;
}
// A wall of `height` stone at x = wx, z = Z, and (unless `ladder` is false) ladders on its west
// side, at x = wx - 1, hung on it (LADDER_E: the wall is east of the ladder).
function wallWithLadder(w, wx, height, ladder = true) {
  for (let y = Y; y < Y + height; y++) {
    w.setBlock(wx, y, Z, B.STONE);
    if (ladder) w.setBlock(wx - 1, y, Z, B.LADDER_E);
  }
}
const input = (o = {}) => ({ forward: false, back: false, left: false, right: false, jump: false, down: false, sprint: false, ...o });
// A survival player at the foot of the ladder at x = wx - 1, facing east (yaw -pi/2 looks along +x).
function climber(w, wx) {
  const p = new Player(w);
  p.pos = [wx - 0.5, Y, Z + 0.5];
  p.yaw = -Math.PI / 2;
  return p;
}
function run(p, w, seconds, inp, until = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    p.update(DT, inp);
    w.tick(DT);
    if (until()) return true;
  }
  return false;
}

test('CLIMB_SPEED is 3 blocks a second', () => {
  assert.equal(CLIMB_SPEED, 3);
});

test('holding forward climbs a five-block ladder onto the wall', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 5);
  const p = climber(w, 8);
  p.update(DT, input());
  assert.equal(p.onLadder, true, 'in the ladder\'s cell');
  const done = run(p, w, 5, input({ forward: true }), () => p.onGround && p.pos[1] > Y + 4.9 && p.pos[0] > 8);
  assert.ok(done, `on top of the wall: ${p.pos}`);
  assert.ok(Math.abs(p.pos[1] - (Y + 5)) < 0.01, `feet on the wall top: ${p.pos[1]}`);
  assert.equal(p.onLadder, false);
  assert.equal(p.health, 20);
});

test('the climb is 3 blocks a second', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 8);
  const p = climber(w, 8);
  // Against the ladder first, then one second of climbing (by jump, then by pushing forward).
  run(p, w, 0.3, input({ forward: true }));
  for (const inp of [input({ forward: true }), input({ jump: true })]) {
    const y0 = p.pos[1];
    run(p, w, 1, inp);
    assert.ok(Math.abs(p.pos[1] - y0 - 3) < 0.2, `${JSON.stringify(inp)}: rose ${p.pos[1] - y0}`);
  }
  assert.equal(p.fallDist, 0);
});

test('sneaking holds still; letting go slides down at 3 blocks a second and does not hurt', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 14);
  const p = climber(w, 8);
  // Up 12 blocks or so.
  run(p, w, 10, input({ forward: true }), () => p.pos[1] >= Y + 12);
  assert.ok(p.pos[1] >= Y + 12, `climbed: ${p.pos[1]}`);
  const top = p.pos[1];
  // Sneaking: no movement up or down.
  run(p, w, 1, input({ down: true }));
  assert.ok(Math.abs(p.pos[1] - top) < 0.01, `held at ${p.pos[1]}, from ${top}`);
  assert.equal(p.onLadder, true);
  // Letting go: down at 3 a second.
  const y0 = p.pos[1];
  run(p, w, 1, input());
  assert.ok(Math.abs(y0 - p.pos[1] - 3) < 0.2, `slid ${y0 - p.pos[1]}`);
  // All the way to the ground: no damage in Survival.
  run(p, w, 5, input(), () => p.onGround);
  assert.ok(p.onGround && Math.abs(p.pos[1] - Y) < 0.01, `at the bottom: ${p.pos}`);
  run(p, w, 0.5, input());
  assert.equal(p.mode, 'survival');
  assert.equal(p.health, 20);
});

test('a body beside a ladder does not climb', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 5);
  const p = new Player(w);
  p.pos = [6.8, Y, Z + 0.5]; // the body reaches 0.1 into the ladder's cell; its centre is in the next
  p.yaw = -Math.PI / 2;
  let top = p.pos[1];
  for (let t = 0; t < 2; t += DT) {
    p.update(DT, input({ jump: true }));
    w.tick(DT);
    assert.equal(p.onLadder, false, `at ${p.pos}`);
    top = Math.max(top, p.pos[1]);
  }
  // A plain jump peaks at 1.33 at 60 steps a second: no higher than that.
  assert.ok(top <= Y + 1.35, `rose to ${top}`);
});

test('sneaking on the floor of a ladder cell stays on the ground', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 5);
  const p = climber(w, 8);
  run(p, w, 0.2, input()); // standing
  assert.ok(p.onGround, 'standing');
  for (let t = 0; t < 0.5; t += DT) {
    p.update(DT, input({ down: true }));
    w.tick(DT);
    assert.equal(p.onLadder, true);
    assert.equal(p.onGround, true, `on the ground at ${t}`);
    assert.ok(Math.abs(p.pos[1] - Y) < 0.01, `feet at ${p.pos[1]}`);
  }
});

test('sneaking does not walk off an edge inside a ladder cell', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 5);
  // A pit 3 deep south of the ladder's cell.
  for (let x = 6; x <= 8; x++) for (let y = G - 2; y <= G; y++) w.setBlock(x, y, Z + 1, B.AIR);
  const p = climber(w, 8);
  run(p, w, 0.2, input());
  p.yaw = Math.PI; // facing south (+z)
  run(p, w, 2, input({ forward: true, down: true }));
  assert.ok(p.pos[2] < Z + 1.3, `over the floor: ${p.pos}`);
  assert.ok(Math.abs(p.pos[1] - Y) < 0.01, `feet at ${p.pos[1]}`);
});

test('sneaking half way up still holds still', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 8);
  const p = climber(w, 8);
  run(p, w, 5, input({ forward: true }), () => p.pos[1] >= Y + 2);
  assert.ok(p.pos[1] >= Y + 2, `climbed: ${p.pos[1]}`);
  const y0 = p.pos[1];
  run(p, w, 1, input({ down: true }));
  assert.ok(Math.abs(p.pos[1] - y0) < 0.01, `held at ${p.pos[1]}, from ${y0}`);
  assert.equal(p.onLadder, true);
});

test('no ladder, no climb', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 5, false);
  const p = climber(w, 8);
  run(p, w, 5, input({ forward: true }));
  assert.equal(p.onLadder, false);
  assert.ok(p.pos[1] < Y + 0.01, `stayed on the ground: ${p.pos}`);
  assert.ok(p.pos[0] < 8, 'stopped at the wall');
});

// A roof hatch: a wall 4 high, ladders on its first 3 blocks, and in the cell above the top ladder
// (the hatch in the roof) a trapdoor, open or closed, or nothing.
function hatch(w, top) {
  wallWithLadder(w, 8, 4);
  w.setBlock(7, Y + 3, Z, top);
}
const trapdoor = (open, facing = 'e') => withState(B.OAK_TRAPDOOR, { half: 'top', facing, open });

test('an open trapdoor over a ladder is climbed through onto the roof', () => {
  // Hung on the ladder's wall (e) or on the far side of the hatch (w).
  for (const facing of ['e', 'w']) {
    const w = flatWorld();
    hatch(w, trapdoor(true, facing));
    const p = climber(w, 8);
    const done = run(p, w, 5, input({ forward: true }), () => p.onGround && p.pos[1] > Y + 3.9 && p.pos[0] > 8);
    assert.ok(done, `facing ${facing}: on the roof: ${p.pos}`);
    assert.equal(p.health, 20);
  }
});

test('an open trapdoor with no ladder under it, or a closed one, is not climbed', () => {
  // The hatch with nothing in it: the top ladder ends a block short of the roof, so the climb stops.
  for (const [what, top, ladderTop] of [['an empty hatch', B.AIR, true], ['a closed trapdoor', trapdoor(false), true], ['an open trapdoor over air', trapdoor(true), false]]) {
    const w = flatWorld();
    hatch(w, top);
    if (!ladderTop) w.setBlock(7, Y + 2, Z, B.AIR);
    const p = climber(w, 8);
    p.pos = [7.5, Y + 3.2, Z + 0.5];
    p.update(DT, input());
    assert.equal(p.onLadder, false, `${what}: not climbing in the hatch cell`);
  }
  const w = flatWorld();
  hatch(w, B.AIR);
  const p = climber(w, 8);
  run(p, w, 5, input({ forward: true }));
  assert.ok(p.pos[1] < Y + 3.9, `an empty hatch: not on the roof: ${p.pos}`);
});

test('a fall onto the ground beside a ladder still hurts; into its cell it does not', () => {
  for (const [x, hurt] of [[6.5, true], [7.5, false]]) {
    const w = flatWorld();
    wallWithLadder(w, 8, 14);
    const p = new Player(w);
    p.pos = [x, Y + 13, Z + 0.5];
    run(p, w, 7, input(), () => p.onGround);
    assert.ok(p.onGround, `x ${x}: landed`);
    run(p, w, 0.2, input());
    assert.equal(p.health < 20, hurt, `x ${x}: health ${p.health}`);
  }
});

test('flying in Creative ignores ladders', () => {
  const w = flatWorld();
  wallWithLadder(w, 8, 16);
  const p = climber(w, 8);
  p.mode = 'creative';
  p.fly = true;
  p.pos[1] = Y + 3;
  run(p, w, 1, input());
  assert.equal(p.onLadder, false);
  assert.ok(Math.abs(p.pos[1] - (Y + 3)) < 0.05, `hovers: ${p.pos[1]}`);
  // Flying up goes faster than climbing.
  const y0 = p.pos[1];
  run(p, w, 0.5, input({ jump: true }));
  assert.ok(p.pos[1] - y0 > 3, `flew up ${p.pos[1] - y0}`);
  // Not flying, a Creative player climbs like anyone.
  p.fly = false;
  run(p, w, 0.3, input({ forward: true })); // against the ladder
  const y1 = p.pos[1];
  run(p, w, 1, input({ forward: true }));
  assert.equal(p.onLadder, true);
  assert.ok(Math.abs(p.pos[1] - y1 - 3) < 0.2, `climbed ${p.pos[1] - y1}`);
});

test('in water a ladder does nothing: the player swims', () => {
  // A ladder hung one block up, over a cell of water (or air) at its foot.
  for (const water of [false, true]) {
    const w = flatWorld();
    w.setBlock(8, Y, Z, B.STONE);
    w.setBlock(8, Y + 1, Z, B.STONE);
    w.setBlock(7, Y + 1, Z, B.LADDER_E);
    if (water) w.setBlock(7, Y, Z, B.WATER);
    const p = climber(w, 8);
    p.update(DT, input());
    assert.equal(p.inWater, water);
    assert.equal(p.onLadder, !water, water ? 'swimming: no climbing' : 'the body reaches the ladder');
  }
});

test('a ladder drops once when its wall goes', () => {
  const w = flatWorld();
  w.setBlock(8, Y, Z, B.STONE);
  w.setBlock(7, Y, Z, B.LADDER_E);
  w.tick(0.05);
  const broken = [];
  w.onBlockBroken = (x, y, z, id) => broken.push([x, y, z, id]);
  w.setBlock(8, Y, Z, B.AIR);
  w.tick(0.05);
  assert.equal(w.getBlock(7, Y, Z), B.AIR);
  assert.equal(broken.length, 1);
  assert.deepEqual(broken[0].slice(0, 3), [7, Y, Z]);
  assert.equal(BLOCKS[broken[0][3]].climb, true, 'a ladder id');
  for (let i = 0; i < 5; i++) w.tick(0.05);
  assert.equal(broken.length, 1, 'once');
  // Its neighbours changing otherwise leaves it alone.
  const v = flatWorld();
  v.setBlock(8, Y, Z, B.STONE);
  v.setBlock(7, Y, Z, B.LADDER_E);
  v.onBlockBroken = () => assert.fail('nothing breaks');
  v.setBlock(7, Y + 1, Z, B.STONE);
  v.setBlock(6, Y, Z, B.STONE);
  v.setBlock(7, G, Z, B.AIR);
  for (let i = 0; i < 5; i++) v.tick(0.05);
  assert.equal(v.getBlock(7, Y, Z), B.LADDER_E);
});

test('a ladder at a chunk border', () => {
  // Climbed: a ladder at x = 15 on a wall at x = 16 (the next chunk).
  {
    const w = flatWorld();
    wallWithLadder(w, 16, 5);
    const p = climber(w, 16);
    assert.ok(run(p, w, 5, input({ forward: true }), () => p.onGround && p.pos[1] > Y + 4.9 && p.pos[0] > 16), `on top: ${p.pos}`);
  }
  // Chunk (1, 0) never loaded (populated only, so state < LIT): the ladder waits for its wall.
  const w = new World(5, {}, { type: 'flat' });
  w.ensure(0, 0, LIT);
  assert.ok(w.getChunk(1, 0).state < LIT, 'chunk (1, 0) is not loaded');
  for (let y = Y; y < Y + 3; y++) w.setBlock(15, y, Z, B.AIR);
  const broken = [];
  w.onBlockBroken = (x, y, z, id) => broken.push([x, y, z, id]);
  assert.ok(w.setBlock(15, Y, Z, B.LADDER_E));
  w.tick(0.05);
  assert.equal(w.getBlock(15, Y, Z), B.LADDER_E, 'placed: it stays');
  w.setBlock(15, Y + 1, Z, B.STONE);
  w.setBlock(14, Y, Z, B.STONE);
  for (let i = 0; i < 3; i++) w.tick(0.05);
  assert.equal(w.getBlock(15, Y, Z), B.LADDER_E, 'a change next to it: it stays');
  assert.deepEqual(broken, []);
  // A wall torch on the same border waits too.
  assert.ok(w.setBlock(15, Y + 2, Z, B.WALL_TORCH_E));
  for (let i = 0; i < 3; i++) w.tick(0.05);
  assert.equal(w.getBlock(15, Y + 2, Z), B.WALL_TORCH_E);
  // Loaded, with air where the wall would be: the next update removes it, once.
  w.ensure(1, 0, LIT);
  for (const y of [Y, Y + 2]) assert.ok(!BLOCKS[w.getBlock(16, y, Z)].solid, 'no wall');
  w.setBlock(14, Y, Z, B.AIR);
  w.setBlock(14, Y + 2, Z, B.STONE);
  for (let i = 0; i < 3; i++) w.tick(0.05);
  assert.equal(w.getBlock(15, Y, Z), B.AIR);
  assert.equal(w.getBlock(15, Y + 2, Z), B.AIR);
  assert.deepEqual(broken.map(([x, y, , id]) => [x, y, id]).sort((a, b) => a[1] - b[1]), [[15, Y, B.LADDER_E], [15, Y + 2, B.WALL_TORCH_E]]);
});

test('a ladder cannot hang on a door, a slab\'s open side or air', () => {
  const w = flatWorld();
  const side = (x, y, z, id, normal = [-1, 0, 0]) => ({ hit: [x, y, z], normal, id, point: [x + (normal[0] > 0 ? 1 : 0), y + 0.5, z + 0.5] });
  // A whole side: the ladder goes in front of it, its wall on the side clicked.
  w.setBlock(8, Y, Z, B.STONE);
  const ok = ladderPlacement(w, side(8, Y, Z, B.STONE), B.LADDER);
  assert.deepEqual(ok, { p: [7, Y, Z], id: B.LADDER_E });
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE, [1, 0, 0]), B.LADDER).id, B.LADDER_W);
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE, [0, 0, -1]), B.LADDER).id, B.LADDER_S);
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE, [0, 0, 1]), B.LADDER).id, B.LADDER_N);
  // Tops and undersides: nothing.
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE, [0, 1, 0]), B.LADDER), null);
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE, [0, -1, 0]), B.LADDER), null);
  // A door.
  const door = doorPlacement(w, { hit: [12, G, Z], normal: [0, 1, 0], id: B.GRASS, point: [12.5, Y, Z + 0.5] }, B.OAK_DOOR, [0, -0.6, 0.8]);
  w.setBlock(...door.lower.p, door.lower.id);
  w.setBlock(...door.upper.p, door.upper.id);
  assert.equal(ladderPlacement(w, side(12, Y, Z, door.lower.id), B.LADDER), null);
  // A bottom slab's side (half open) and a top slab's.
  w.setBlock(16, Y, Z, B.STONE_SLAB);
  assert.equal(ladderPlacement(w, side(16, Y, Z, B.STONE_SLAB), B.LADDER), null);
  const topSlab = BLOCKS[B.STONE_SLAB].slabs.top;
  w.setBlock(18, Y, Z, topSlab);
  assert.equal(ladderPlacement(w, side(18, Y, Z, topSlab), B.LADDER), null);
  // Air (a click that hit nothing solid), another ladder, a trapdoor, a plant.
  assert.equal(ladderPlacement(w, side(20, Y, Z, B.AIR), B.LADDER), null);
  w.setBlock(7, Y, Z, B.LADDER_E);
  assert.equal(ladderPlacement(w, side(7, Y, Z, B.LADDER_E), B.LADDER), null);
  w.setBlock(22, Y, Z, B.OAK_TRAPDOOR);
  assert.equal(ladderPlacement(w, side(22, Y, Z, B.OAK_TRAPDOOR), B.LADDER), null);
  w.setBlock(24, Y, Z, B.TALL_GRASS);
  assert.equal(ladderPlacement(w, side(24, Y, Z, B.TALL_GRASS), B.LADDER), null);
  // The cell in front taken: nothing. Not a ladder: nothing.
  w.setBlock(26, Y, Z, B.STONE);
  w.setBlock(25, Y, Z, B.DIRT);
  assert.equal(ladderPlacement(w, side(26, Y, Z, B.STONE), B.LADDER), null);
  assert.equal(ladderPlacement(w, side(8, Y, Z, B.STONE), B.STONE), null);
  // Any facing of the ladder item places the same way.
  assert.deepEqual(ladderPlacement(w, side(8, Y, Z, B.STONE, [0, 0, -1]), B.LADDER_W), { p: [8, Y, Z - 1], id: B.LADDER_S });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { fromFrame, fromFrameInto, toFrame, dirFromFrame, dirToFrame, boxCorners, axisNormal } from '../../src/tilt.js';
import { B, BLOCKS, blockBox, blockBoxes, wallTorchTilt } from '../../src/blocks.js';
import { buildSectionMesh, blockDefsForMesher, STRIDE } from '../../src/mesher.js';
import { raycast } from '../../src/physics.js';
import { outlineLines } from '../../src/renderer.js';

const px = (n) => n / 16;
const near = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const WALL_TORCHES = [B.WALL_TORCH_E, B.WALL_TORCH_W, B.WALL_TORCH_S, B.WALL_TORCH_N];

// ---------- the maths ----------
test('a tilt maps points and directions out of its frame and back', () => {
  for (const tilt of [{ axis: 'x', angle: 0.7, pivot: [0.5, 0, 0.5] }, { axis: 'z', angle: -1.1, pivot: [0.2, 0.3, 0.4], at: [0.9, -0.2, 0.1] }]) {
    for (const p of [[0, 0, 0], [1, 2, 3], [-0.4, 0.25, 0.75]]) {
      assert.ok(near(toFrame(tilt, fromFrame(tilt, p)), p), `${p}`);
      assert.ok(near(fromFrame(tilt, toFrame(tilt, p)), p), `${p}`);
      assert.ok(near(dirToFrame(tilt, dirFromFrame(tilt, p)), p), `${p}`);
    }
    assert.ok(near(fromFrame(tilt, tilt.pivot), tilt.at || tilt.pivot), 'the pivot goes to `at`');
  }
  // Right-handed: about z, +x turns towards +y; about x, +y towards +z.
  assert.ok(near(dirFromFrame({ axis: 'z', angle: Math.PI / 2 }, [1, 0, 0]), [0, 1, 0]));
  assert.ok(near(dirFromFrame({ axis: 'x', angle: Math.PI / 2 }, [0, 1, 0]), [0, 0, 1]));
});

test('boxCorners of a plain box are its corners; of a tilted box, the turned corners', () => {
  const plain = [[0.1, 0.2, 0.3], [0.4, 0.5, 0.6]];
  const c = boxCorners(plain);
  assert.equal(c.length, 8);
  assert.deepEqual(c[0], [0.1, 0.2, 0.3]);
  assert.deepEqual(c[6], [0.4, 0.5, 0.6]);
  const tilt = { axis: 'z', angle: 0.3, pivot: [0.5, 0, 0.5], at: [0, 0.2, 0.5] };
  const t = boxCorners([plain[0], plain[1], tilt]);
  for (let i = 0; i < 8; i++) assert.ok(near(t[i], fromFrame(tilt, c[i])));
});

test('axisNormal keeps the largest component', () => {
  assert.deepEqual(axisNormal([0.3, -0.9, 0.1]), [0, -1, 0]);
  assert.deepEqual(axisNormal([-0.92, 0.39, 0]), [-1, 0, 0]);
  assert.deepEqual(axisNormal([0, 0.2, 0.5]), [0, 0, 1]);
});

// ---------- torch boxes fit the torch mesh ----------
const defs = blockDefsForMesher();
const N = 18;
const pi = (x, y, z) => ((y + 1) * N + (z + 1)) * N + (x + 1);
// The vertex positions of one block alone at (7, 7, 7), block-local.
function meshOf(id) {
  const P = new Uint16Array(N * N * N), L = new Uint8Array(N * N * N).fill(0xf0);
  P[pi(7, 7, 7)] = id;
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  const out = [];
  for (let i = 0; i < m.solid.length; i += STRIDE) out.push([m.solid[i] - 7, m.solid[i + 1] - 7, m.solid[i + 2] - 7]);
  return out;
}
// Vertices in the box's own frame.
const inFrame = (box, verts) => (box[2] ? verts.map((v) => toFrame(box[2], v)) : verts);

test('the standing torch box is the stick plus half a pixel', () => {
  assert.deepEqual(blockBox(B.TORCH), [[px(6.5), 0, px(6.5)], [px(9.5), px(10.5), px(9.5)]]);
});

test('every torch vertex is inside its aim box, and the box is within a pixel of the mesh', () => {
  for (const id of [B.TORCH, ...WALL_TORCHES]) {
    const box = blockBox(id), verts = inFrame(box, meshOf(id));
    assert.ok(verts.length >= 30, BLOCKS[id].name);
    for (let a = 0; a < 3; a++) {
      const lo = Math.min(...verts.map((v) => v[a])), hi = Math.max(...verts.map((v) => v[a]));
      assert.ok(lo >= box[0][a] - 1e-6 && hi <= box[1][a] + 1e-6, `${BLOCKS[id].name} axis ${a}: mesh ${lo}..${hi} box ${box[0][a]}..${box[1][a]}`);
      assert.ok(lo - box[0][a] <= px(1) && box[1][a] - hi <= px(1), `${BLOCKS[id].name} axis ${a} is tight`);
    }
  }
});

test('a wall torch box is tilted like the mesh, 3 x 3 px across its own frame', () => {
  for (const id of WALL_TORCHES) {
    const box = blockBox(id);
    assert.equal(box.length, 3, BLOCKS[id].name);
    assert.deepEqual(box[2], wallTorchTilt(BLOCKS[id].attach));
    assert.ok(Math.abs(box[1][0] - box[0][0] - px(3)) < 1e-9 && Math.abs(box[1][2] - box[0][2] - px(3)) < 1e-9);
    const h = (box[1][1] - box[0][1]) * 16;
    assert.ok(h >= 10.5 - 1e-9 && h <= 11 + 1e-9, `height ${h} px`);
    assert.deepEqual(blockBoxes(id), [box]);
  }
});

test('a wall torch foot reaches into the wall, its far edge on or just behind the wall plane', () => {
  for (const id of WALL_TORCHES) {
    const [dx, dz] = BLOCKS[id].attach, box = blockBox(id);
    // Distance in front of the wall (the wall plane is the cell side towards the holding block).
    const out = (v) => (dx ? (dx > 0 ? 1 - v[0] : v[0]) : (dz > 0 ? 1 - v[2] : v[2]));
    const verts = meshOf(id);
    // The foot: the vertices at the bottom of the stick, in the torch's own frame.
    const foot = verts.filter((v) => Math.abs(toFrame(box[2], v)[1]) < 1e-6);
    assert.ok(foot.length >= 6, `${BLOCKS[id].name}: the foot face`);
    const d = foot.map(out);
    assert.ok(Math.max(...d) <= 0.01, `${BLOCKS[id].name}: foot up to ${Math.max(...d)} in front of the wall`);
    assert.ok(Math.min(...d) <= 0, `${BLOCKS[id].name}: part of the foot is in the wall`);
    // And the top leans out of the wall.
    assert.ok(Math.max(...verts.map(out)) > px(3), BLOCKS[id].name);
  }
});

// ---------- aiming at a wall torch ----------
// The east-facing wall torch at (0, 10, 0) on stone at (1, 10, 0); more stone where given.
function torchWorld(extra = {}) {
  const blocks = { '0,10,0': B.WALL_TORCH_E, '1,10,0': B.STONE, ...extra };
  return { getBlock: (x, y, z) => blocks[`${x},${y},${z}`] ?? B.AIR };
}

test('a ray at the middle of a wall torch stick hits it with an axis-aligned normal', () => {
  const box = blockBox(B.WALL_TORCH_E);
  const mid = fromFrame(box[2], [0.5, px(5), 0.5]);
  const r = raycast(torchWorld(), [-3, 10 + mid[1], mid[2]], [1, 0, 0], 8);
  assert.ok(r, 'it hits');
  assert.deepEqual(r.hit, [0, 10, 0]);
  assert.equal(r.id, B.WALL_TORCH_E);
  assert.equal(r.box, box);
  assert.deepEqual(r.normal, [-1, 0, 0]);
  assert.ok(r.point[0] < mid[0], 'the point is in front of the stick middle');
  // From above, the top of the box (tilted) reads as the top face.
  const top = fromFrame(box[2], [0.5, px(10), 0.5]);
  const down = raycast(torchWorld(), [top[0], 14, top[2]], [0, -1, 0], 8);
  assert.equal(down.id, B.WALL_TORCH_E);
  assert.deepEqual(down.normal, [0, 1, 0]);
});

test('a ray through the empty corners of the old upright box misses the torch', () => {
  // The old box was x 10..16 px, y 3..13 px, z 5.5..10.5 px. High up close to the wall and low
  // down away from it there is no stick now: a ray along -z there goes on to the block behind.
  for (const [x, y] of [[px(15.5), px(12.5)], [px(10.5), px(3.5)]]) {
    const r = raycast(torchWorld({ '0,10,-1': B.STONE }), [x, 10 + y, 3], [0, 0, -1], 8);
    assert.deepEqual(r.hit, [0, 10, -1], `at ${x * 16}, ${y * 16} px`);
  }
});

test('the part of a wall torch box inside the wall is not aimed at through the wall cell', () => {
  // From under the torch, close to the wall, up into the wall: the ray crosses the torch's cell
  // without touching the stick and meets the box only inside the stone, so it hits the stone.
  const r = raycast(torchWorld(), [0.97, 10 + px(1), 0.5], [Math.SQRT1_2, Math.SQRT1_2, 0], 8);
  assert.deepEqual(r.hit, [1, 10, 0]);
  assert.equal(r.id, B.STONE);
});

// ---------- outline ----------
test('outlineLines draws the 12 edges through a tilted box corners', () => {
  const box = blockBox(B.WALL_TORCH_N);
  const lines = outlineLines(box);
  assert.equal(lines.length, 24 * 3);
  const corners = boxCorners(box, 0.003);
  const pts = [];
  for (let i = 0; i < lines.length; i += 3) pts.push([lines[i], lines[i + 1], lines[i + 2]]);
  for (const p of pts) assert.ok(corners.some((c) => near(c, p, 1e-6)), `${p} is a corner`);
  for (const c of corners) assert.equal(pts.filter((p) => near(c, p, 1e-6)).length, 3, 'each corner meets three edges');
  // A plain box keeps its upright outline.
  const plain = outlineLines(blockBox(B.TORCH));
  assert.ok(Math.abs(plain[0] - (px(6.5) - 0.003)) < 1e-6);
});

test('fromFrameInto writes fromFrame\'s point into the array it is given', () => {
  const out = [9, 9, 9];
  for (const tilt of [{ axis: 'x', angle: 0.7, pivot: [0.5, 0, 0.5] }, { axis: 'z', angle: -1.1, pivot: [0.2, 0.3, 0.4], at: [0.9, -0.2, 0.1] }]) {
    for (const p of [[0, 0, 0], [1, 2, 3], [-0.4, 0.25, 0.75]]) {
      assert.equal(fromFrameInto(out, tilt, p[0], p[1], p[2]), out);
      assert.deepEqual(out, fromFrame(tilt, p));
    }
  }
});

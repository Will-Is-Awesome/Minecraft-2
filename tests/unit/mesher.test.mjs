import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSectionMesh, blockDefsForMesher, STRIDE } from '../../src/mesher.js';
import { B } from '../../src/blocks.js';

const N = 18;
const pi = (x, y, z) => ((y + 1) * N + (z + 1)) * N + (x + 1); // x, y, z in -1..16
const defs = blockDefsForMesher();

// An 18³ block of `fill` (borders included), sky-lit everywhere.
function box(fill = B.AIR) {
  return { P: new Uint16Array(N * N * N).fill(fill), L: new Uint8Array(N * N * N).fill(0xf0) };
}
function fillInner(P, id) {
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) P[pi(x, y, z)] = id;
}

test('one stone block alone draws six faces', () => {
  const { P, L } = box();
  P[pi(7, 7, 7)] = B.STONE;
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  assert.equal(m.solid.length, 6 * 6 * STRIDE);
  assert.equal(m.water.length, 0);
});

test('a full section buried in stone draws nothing', () => {
  const { P, L } = box(B.STONE);
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  assert.equal(m.solid.length, 0);
  assert.equal(m.water.length, 0);
});

test('a full section with air above draws only its top layer', () => {
  const { P, L } = box(B.STONE);
  for (let z = -1; z <= 16; z++) for (let x = -1; x <= 16; x++) P[pi(x, 16, z)] = B.AIR;
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  assert.equal(m.solid.length, 16 * 16 * 6 * STRIDE);
});

test('a block in the corner reads the border cells', () => {
  const { P, L } = box();
  P[pi(0, 0, 0)] = B.STONE;
  const m = buildSectionMesh(P, L, 32, 64, -16, defs);
  assert.equal(m.solid.length, 6 * 6 * STRIDE);
  // Every vertex lies on the block's world-space cube.
  for (let i = 0; i < m.solid.length; i += STRIDE) {
    const [x, y, z] = [m.solid[i], m.solid[i + 1], m.solid[i + 2]];
    assert.ok(x >= 32 && x <= 33 && y >= 64 && y <= 65 && z >= -16 && z <= -15, `${x},${y},${z}`);
  }
});

test('a full section of stone in open air draws every outer face', () => {
  const { P, L } = box(B.AIR);
  fillInner(P, B.STONE);
  const m = buildSectionMesh(P, L, 0, 0, 0, defs);
  assert.equal(m.solid.length, 16 * 16 * 6 * 6 * STRIDE);
});

test('block defs are structured-cloneable', () => {
  const copy = structuredClone(defs);
  const { P, L } = box();
  P[pi(3, 3, 3)] = B.TALL_GRASS;
  P[pi(5, 3, 3)] = B.WATER;
  P[pi(8, 3, 3)] = B.TORCH;
  const a = buildSectionMesh(P, L, 0, 0, 0, defs), b = buildSectionMesh(P, L, 0, 0, 0, copy);
  assert.deepEqual(a.solid, b.solid);
  assert.deepEqual(a.water, b.water);
  assert.ok(a.solid.length > 0 && a.water.length > 0);
});

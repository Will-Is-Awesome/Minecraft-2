import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSectionMesh, blockDefsForMesher, packSection, STRIDE } from '../../src/mesher.js';
import { B } from '../../src/blocks.js';
import { ColumnStore } from '../../src/sections.js';
import { NS, WH, idx } from '../../src/consts.js';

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

// ---------- packSection ----------
// A stub world: chunks keyed "cx,cz", each with block and light stores.
function stubWorld(chunks) {
  return { getChunk: (cx, cz) => chunks.get(cx + ',' + cz) };
}
function stubChunk() {
  return { blocks: new ColumnStore('block'), lights: new ColumnStore('light', 0) };
}
// Section s of a store holding v everywhere, as a uniform value or as a raw array.
function fillSec(store, s, v, raw) {
  if (!raw) store.fillSection(s, v);
  else store.sections[s] = (store.kind === 'light' ? new Uint8Array(4096) : new Uint16Array(4096)).fill(v);
}
// A 3x3 of chunks around (0, 0): sections 3..5 of stone, dirt and air, with one
// torch in the centre chunk's section 4.
function layered(raw) {
  const chunks = new Map();
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) {
    const c = stubChunk();
    fillSec(c.blocks, 3, B.STONE, raw); fillSec(c.lights, 3, 0x00, raw);
    fillSec(c.blocks, 4, B.DIRT, raw); fillSec(c.lights, 4, 0x5a, raw);
    fillSec(c.blocks, 5, B.AIR, raw); fillSec(c.lights, 5, 0xf0, raw);
    chunks.set(cx + ',' + cz, c);
  }
  const mid = chunks.get('0,0');
  mid.blocks.set(idx(7, 4 * 16 + 7, 7), B.TORCH);
  mid.lights.set(idx(7, 4 * 16 + 7, 7), 0x5e);
  return stubWorld(chunks);
}
const copy = (p) => ({ P: p.P.slice(), L: p.L.slice() });

test('packSection: uniform sections pack the same as per-cell sections', () => {
  const fast = copy(packSection(layered(false), 0, 4, 0));
  const slow = copy(packSection(layered(true), 0, 4, 0));
  assert.deepEqual(fast.P, slow.P);
  assert.deepEqual(fast.L, slow.L);
  // Spot checks: the border rows come from the sections above and below.
  assert.equal(fast.P[pi(3, -1, 3)], B.STONE);
  assert.equal(fast.P[pi(-1, 16, 16)], B.AIR);
  assert.equal(fast.L[pi(-1, 16, 16)], 0xf0);
  assert.equal(fast.P[pi(7, 7, 7)], B.TORCH);
  assert.equal(fast.L[pi(7, 7, 7)], 0x5e);
  assert.equal(fast.P[pi(16, 3, -1)], B.DIRT);
  assert.equal(fast.L[pi(16, 3, -1)], 0x5a);
});

test('packSection: a missing neighbour chunk reads as stone in the dark', () => {
  const c = stubChunk();
  fillSec(c.blocks, 4, B.DIRT, false); fillSec(c.lights, 4, 0x5a, false);
  const w = stubWorld(new Map([['0,0', c]]));
  const { P, L } = packSection(w, 0, 4, 0);
  for (const [x, z] of [[-1, 5], [16, 5], [5, -1], [5, 16], [-1, -1], [16, 16]]) {
    for (const y of [0, 8, 15]) {
      assert.equal(P[pi(x, y, z)], B.STONE, `${x},${y},${z}`);
      assert.equal(L[pi(x, y, z)], 0, `${x},${y},${z}`);
    }
  }
  assert.equal(P[pi(5, 5, 5)], B.DIRT);
});

test('packSection: bedrock below the world and sky-lit air above it', () => {
  const c = stubChunk();
  fillSec(c.blocks, 0, B.STONE, false);
  fillSec(c.blocks, NS - 1, B.STONE, false);
  const w = stubWorld(new Map([['0,0', c]]));
  const low = copy(packSection(w, 0, 0, 0));
  for (const [x, z] of [[-1, -1], [5, 5], [16, 0]]) {
    assert.equal(low.P[pi(x, -1, z)], B.BEDROCK);
    assert.equal(low.L[pi(x, -1, z)], 0);
  }
  const high = packSection(w, 0, NS - 1, 0);
  assert.equal((NS - 1) * 16 + 16, WH);
  for (const [x, z] of [[-1, -1], [5, 5], [16, 0]]) {
    assert.equal(high.P[pi(x, 16, z)], B.AIR);
    assert.equal(high.L[pi(x, 16, z)], 0xf0);
  }
});

test('packSection: an all-air section has nothing to draw', () => {
  const c = stubChunk();
  fillSec(c.blocks, 3, B.STONE, false);
  const w = stubWorld(new Map([['0,0', c]]));
  assert.equal(packSection(w, 0, 4, 0), null);
  assert.equal(packSection(w, 1, 4, 0), null); // a chunk that is not loaded
});

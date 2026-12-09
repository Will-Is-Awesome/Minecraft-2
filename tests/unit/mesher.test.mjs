import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSectionMesh, blockDefsForMesher, packSection, STRIDE } from '../../src/mesher.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { ColumnStore } from '../../src/sections.js';
import { NS, WH, idx } from '../../src/consts.js';
import { shapeBoxes } from '../../src/shapes.js';
import { ATLAS_TILES } from '../../src/textures.js';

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
  return { blocks: new ColumnStore('block'), lights: new ColumnStore('light', 0), grassTint: new Uint16Array(256), leafTint: new Uint16Array(256) };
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
const copy = (p) => ({ P: p.P.slice(), L: p.L.slice(), G: p.G.slice(), F: p.F.slice() });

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

// ---------- tints ----------
const c565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
const un565 = (c) => [((c >> 11) & 31) / 31, ((c >> 5) & 63) / 63, (c & 31) / 31];
const near = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const tintsOf = (m, j = STRIDE) => {
  // [normal-ish key by vertex y/x/z extent, rgb] for every vertex
  const out = [];
  for (let i = 0; i < m.length; i += STRIDE) out.push({ pos: [m[i], m[i + 1], m[i + 2]], rgb: [m[i + 9], m[i + 10], m[i + 11]], shade: m[i + 5] });
  return out;
};
const grid = (v) => new Uint16Array(18 * 18).fill(v);
const cube = (id) => { const b = box(); b.P[pi(7, 7, 7)] = id; return b; };
const PURPLE = c565(200, 40, 240), LIMEG = c565(40, 220, 60);

test('STRIDE is 12', () => assert.equal(STRIDE, 12));

test('a grass cube: top vertices carry the grass tint, sides and bottom are white', () => {
  const { P, L } = cube(B.GRASS);
  const m = buildSectionMesh(P, L, 0, 0, 0, defs, grid(PURPLE), grid(LIMEG));
  const vs = tintsOf(m.solid);
  assert.equal(vs.length, 36);
  let top = 0;
  for (let f = 0; f < 6; f++) {
    const face = vs.slice(f * 6, f * 6 + 6);
    const isTop = face.every((v) => v.pos[1] === 8); // the top face lies in the plane y = 8
    for (const v of face) {
      if (isTop) { top++; assert.ok(near(v.rgb, un565(PURPLE)), `top ${v.rgb}`); } else assert.deepEqual(v.rgb, [1, 1, 1]);
    }
  }
  assert.equal(top, 6);
});

test('a leaves cube carries the leaf tint on all faces', () => {
  const { P, L } = cube(B.LEAVES);
  const m = buildSectionMesh(P, L, 0, 0, 0, defs, grid(PURPLE), grid(LIMEG));
  const vs = tintsOf(m.solid);
  assert.equal(vs.length, 36);
  for (const v of vs) assert.ok(near(v.rgb, un565(LIMEG)), `${v.rgb}`);
});

test('stone is white everywhere, and everything is white without tints', () => {
  const s = buildSectionMesh(...Object.values(cube(B.STONE)).concat([0, 0, 0, defs, grid(PURPLE), grid(LIMEG)]));
  for (const v of tintsOf(s.solid)) assert.deepEqual(v.rgb, [1, 1, 1]);
  const g = cube(B.GRASS), l = cube(B.LEAVES);
  for (const { P, L } of [g, l]) for (const v of tintsOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid)) assert.deepEqual(v.rgb, [1, 1, 1]);
});

test('plants take the grass tint; torches and water stay white', () => {
  for (const id of [B.TALL_GRASS, B.FERN, B.SHRUB]) {
    const { P, L } = cube(id);
    const vs = tintsOf(buildSectionMesh(P, L, 0, 0, 0, defs, grid(PURPLE), grid(LIMEG)).solid);
    assert.ok(vs.length > 0);
    for (const v of vs) assert.ok(near(v.rgb, un565(PURPLE)), `${id}: ${v.rgb}`);
  }
  const t = cube(B.TORCH), w = cube(B.WATER);
  const mt = buildSectionMesh(t.P, t.L, 0, 0, 0, defs, grid(PURPLE), grid(LIMEG));
  const mw = buildSectionMesh(w.P, w.L, 0, 0, 0, defs, grid(PURPLE), grid(LIMEG));
  for (const v of [...tintsOf(mt.solid), ...tintsOf(mw.water)]) assert.deepEqual(v.rgb, [1, 1, 1]);
  assert.ok(mt.solid.length > 0 && mw.water.length > 0);
});

test('the shared top corner of two grass columns carries the average tint', () => {
  const b = box();
  b.P[pi(7, 7, 7)] = B.GRASS; b.P[pi(8, 7, 7)] = B.GRASS;
  const G = grid(0);
  // columns are indexed (z+1)*18 + (x+1); block columns 7 and 8 at z 7, and every other column as given
  const A = c565(240, 0, 0), C = c565(0, 0, 248);
  for (let z = 0; z < 18; z++) for (let x = 0; x < 18; x++) G[z * 18 + x] = x <= 8 ? A : C; // x index 8 is column 7; 9 is column 8
  const m = buildSectionMesh(b.P, b.L, 0, 0, 0, defs, G, grid(0));
  const vs = tintsOf(m.solid);
  // Top-face vertex at world x = 8 (between the two blocks), y = 8: left columns A, right columns C.
  const mid = vs.filter((v) => v.pos[0] === 8 && v.pos[1] === 8 && v.rgb[0] + v.rgb[2] < 2 && v.rgb[0] !== 1);
  assert.ok(mid.length > 0);
  const want = [(un565(A)[0] + un565(C)[0]) / 2, 0, (un565(A)[2] + un565(C)[2]) / 2];
  for (const v of mid) assert.ok(near(v.rgb, want, 1e-5), `${v.rgb} vs ${want}`);
  // The outer corner at x = 7 sees only A, at x = 9 only C.
  const lo = vs.filter((v) => v.pos[0] === 7 && v.pos[1] === 8 && v.rgb[1] === 0 && v.rgb[0] !== 1);
  for (const v of lo) assert.ok(near(v.rgb, un565(A)));
  const hi = vs.filter((v) => v.pos[0] === 9 && v.pos[1] === 8 && v.rgb[1] === 0 && v.rgb[0] !== 1);
  for (const v of hi) assert.ok(near(v.rgb, un565(C)));
});

test('packSection returns G and F, with neighbour values in the border and the edge value where a chunk is missing', () => {
  const a = stubChunk(), b = stubChunk();
  a.blocks.set(idx(1, 70, 1), B.STONE);
  for (let i = 0; i < 256; i++) { a.grassTint[i] = 1000 + i; a.leafTint[i] = 2000 + i; b.grassTint[i] = 3000 + i; b.leafTint[i] = 4000 + i; }
  const r = packSection(stubWorld(new Map([['0,0', a], ['1,0', b]])), 0, 4, 0);
  assert.equal(r.G.length, 324);
  assert.equal(r.F.length, 324);
  const at = (arr, x, z) => arr[(z + 1) * 18 + (x + 1)];
  assert.equal(at(r.G, 3, 5), 1000 + 5 * 16 + 3);
  assert.equal(at(r.F, 3, 5), 2000 + 5 * 16 + 3);
  assert.equal(at(r.G, 16, 5), 3000 + 5 * 16 + 0); // the +x neighbour's first column
  assert.equal(at(r.F, 16, 5), 4000 + 5 * 16 + 0);
  assert.equal(at(r.G, -1, 5), 1000 + 5 * 16 + 0); // missing: the centre chunk's edge value
  assert.equal(at(r.G, 4, -1), 1000 + 0 * 16 + 4);
  assert.equal(at(r.G, -1, -1), 1000);
  assert.equal(at(r.F, 16, 16), 2000 + 15 * 16 + 15);
});

test('the worker job and the inline build produce identical vertex data', async () => {
  const { runJob } = await import('../../src/workers.js');
  const a = stubChunk();
  a.grassTint = new Uint16Array(256).map((_, i) => c565(80 + i % 16 * 8, 150 + (i >> 4) * 4, 60));
  a.leafTint = new Uint16Array(256).map((_, i) => c565(60, 140 + i % 16 * 5, 70 + (i >> 4) * 3));
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    a.blocks.set(idx(x, 64, z), B.GRASS);
    if ((x + z) % 3 === 0) a.blocks.set(idx(x, 65, z), B.TALL_GRASS);
    if ((x + z) % 5 === 0) a.blocks.set(idx(x, 65, z), B.LEAVES);
  }
  for (let i = 0; i < 4096; i++) a.lights.set(i + 4 * 4096, 0xf0);
  const world = stubWorld(new Map([['0,0', a]]));
  const packed = packSection(world, 0, 4, 0);
  const inline = buildSectionMesh(packed.P, packed.L, 0, 64, 0, defs, packed.G, packed.F);
  const job = runJob({ defs }, { type: 'mesh', P: packed.P.slice(), L: packed.L.slice(), G: packed.G.slice(), F: packed.F.slice(), ox: 0, oy: 64, oz: 0 });
  assert.ok(inline.solid.length > 0);
  // The job answers in the packed GPU format (meshpack.js).
  const { packSectionMesh } = await import('../../src/meshpack.js');
  const want = packSectionMesh(inline);
  assert.ok(Buffer.from(job.reply.solid).equals(Buffer.from(want.solid)));
  assert.ok(Buffer.from(job.reply.water).equals(Buffer.from(want.water)));
  assert.equal(job.reply.lit, true);
  assert.ok(inline.solid.some((v, i) => i % STRIDE >= 9 && v !== 1), 'some vertex is tinted');
});

test('a glowing block lights its own faces even in the dark; others take the light beside them', () => {
  for (const [id, glow] of [[B.CAVE_CRYSTAL, true], [B.MAGMA, true], [B.GLOWSHROOM, true], [B.STONE, false]]) {
    const { P, L } = box();
    L.fill(0); // no sky light, no block light anywhere
    P[pi(7, 7, 7)] = id;
    const m = buildSectionMesh(P, L, 0, 0, 0, defs);
    assert.ok(m.solid.length > 0);
    const emit = BLOCKS[id].emit;
    for (let v = 0; v < m.solid.length; v += STRIDE) {
      const blk = m.solid[v + 7];
      if (glow) assert.ok(Math.abs(blk - emit / 15) < 1e-6, `${BLOCKS[id].name}: block light ${blk}, want ${emit / 15}`);
      else assert.equal(blk, 0);
    }
  }
});

test('top-corner tints blend the four columns around each corner, in z as well as in x', () => {
  // A 2 x 2 patch of grass (columns 7-8 in x and z); the tint's red changes across x and its
  // green across z, so every top corner sees its own mix.
  const b = box();
  for (const [x, z] of [[7, 7], [8, 7], [7, 8], [8, 8]]) b.P[pi(x, 7, z)] = B.GRASS;
  const G = grid(0);
  // Grid index x + 1 is block column x; columns 7 and below are low in x, 8 and above high.
  for (let z = 0; z < 18; z++) for (let x = 0; x < 18; x++) G[z * 18 + x] = c565(x <= 8 ? 248 : 0, z <= 8 ? 0 : 252, 0);
  const vs = tintsOf(buildSectionMesh(b.P, b.L, 0, 0, 0, defs, G, grid(0)).solid).filter((v) => v.pos[1] === 8 && v.rgb[2] === 0);
  const R = un565(c565(248, 0, 0))[0], Gn = un565(c565(0, 252, 0))[1];
  const want = (x, z) => [x === 8 ? R / 2 : x < 8 ? R : 0, z === 8 ? Gn / 2 : z < 8 ? 0 : Gn, 0];
  let seen = 0;
  for (const v of vs) {
    const [x, , z] = v.pos;
    assert.ok(near(v.rgb, want(x, z), 1e-5), `corner ${x},${z}: ${v.rgb} vs ${want(x, z)}`);
    seen++;
  }
  // 4 faces x 6 vertices; the centre corner (8, 8) mixes all four columns.
  assert.equal(seen, 24);
  assert.ok(vs.some((v) => v.pos[0] === 8 && v.pos[2] === 8));
});

// ---------- slabs and stairs ----------

// The faces of a mesh, one per 6 vertices: the axis it is flat along, its plane, its rectangle
// on the other two axes, and its vertices.
function facesOf(arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += 6 * STRIDE) {
    const vs = [];
    for (let k = 0; k < 6; k++) vs.push(Array.from(arr.subarray(i + k * STRIDE, i + (k + 1) * STRIDE)));
    const lo = [0, 1, 2].map((a) => Math.min(...vs.map((v) => v[a]))), hi = [0, 1, 2].map((a) => Math.max(...vs.map((v) => v[a])));
    const axis = [0, 1, 2].find((a) => hi[a] - lo[a] < 1e-9);
    const [u, w] = [0, 1, 2].filter((a) => a !== axis);
    out.push({ axis, plane: lo[axis], lo, hi, u, w, area: (hi[u] - lo[u]) * (hi[w] - lo[w]), vs });
  }
  return out;
}
const boxArea = ([a, b]) => 2 * ((b[0] - a[0]) * (b[1] - a[1]) + (b[1] - a[1]) * (b[2] - a[2]) + (b[0] - a[0]) * (b[2] - a[2]));

test('a lone bottom slab draws six faces in the lower half of its cell', () => {
  const { P, L } = box();
  P[pi(7, 7, 7)] = B.STONE_SLAB;
  L[pi(7, 7, 7)] = 0;
  const m = buildSectionMesh(P, L, 0, 16, 0, defs);
  assert.equal(m.solid.length, 36 * STRIDE);
  for (let i = 0; i < m.solid.length; i += STRIDE) {
    const y = m.solid[i + 1];
    assert.ok(y >= 23 && y <= 23.5, `y ${y}`);
  }
  // A half-height side shows half the tile: its v range is half the top face's.
  const f = facesOf(m.solid);
  const vSpan = (face) => Math.max(...face.vs.map((v) => v[4])) - Math.min(...face.vs.map((v) => v[4]));
  const top = f.find((x) => x.axis === 1 && x.plane === 23.5), side = f.find((x) => x.axis === 0);
  assert.ok(Math.abs(vSpan(side) * 2 - vSpan(top)) < 1e-4, `${vSpan(side)} vs ${vSpan(top)}`);
});

test('a lone stair draws its outline once: no overlaps, the area of the union of its boxes', () => {
  for (const facing of ['n', 'e', 's', 'w']) {
    const { P, L } = box();
    P[pi(7, 7, 7)] = B[`STONE_STAIRS_${facing.toUpperCase()}`];
    L[pi(7, 7, 7)] = 0;
    const faces = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
      const a = faces[i], b = faces[j];
      if (a.axis !== b.axis || Math.abs(a.plane - b.plane) > 1e-9) continue;
      const ou = Math.min(a.hi[a.u], b.hi[a.u]) - Math.max(a.lo[a.u], b.lo[a.u]);
      const ow = Math.min(a.hi[a.w], b.hi[a.w]) - Math.max(a.lo[a.w], b.lo[a.w]);
      assert.ok(ou <= 1e-9 || ow <= 1e-9, `${facing}: faces ${i} and ${j} overlap`);
    }
    const [lower, upper] = shapeBoxes({ shape: 'stairs', facing });
    // The face they share: the top box's underside lies on the bottom box's top.
    const shared = (upper[1][0] - upper[0][0]) * (upper[1][2] - upper[0][2]);
    const want = boxArea(lower) + boxArea(upper) - 2 * shared;
    const got = faces.reduce((s, f) => s + f.area, 0);
    assert.ok(Math.abs(got - want) < 1e-6, `${facing}: area ${got}, want ${want}`);
  }
});

test('a slab on a cube hides the faces between them; beside or under a top slab the cube keeps its face', () => {
  {
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE;
    P[pi(7, 8, 7)] = B.STONE_SLAB;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 1 && x.plane === 8).length, 0, 'nothing drawn between the cube and the slab');
    assert.equal(f.length, 5 + 5);
  }
  {
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE;
    P[pi(8, 7, 7)] = B.STONE_SLAB;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    const between = f.filter((x) => x.axis === 0 && x.plane === 8);
    assert.equal(between.length, 1, 'only the cube\'s side, the slab\'s side against the cube is hidden');
    assert.equal(between[0].lo[1], 7);
    assert.equal(between[0].hi[1], 8);
  }
  {
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE;
    P[pi(7, 8, 7)] = B.STONE_SLAB_TOP;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 1 && x.plane === 8).length, 1, 'the cube\'s top');
    assert.equal(f.filter((x) => x.axis === 1 && x.plane === 8.5).length, 1, 'the top slab\'s underside');
  }
  {
    // A cube behind a stair's back and under its bottom hides both faces.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE_STAIRS_N;
    P[pi(7, 7, 6)] = B.STONE;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 2 && x.plane === 7).length, 0);
  }
  {
    // Two bottom slabs side by side draw nothing between them.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE_SLAB;
    P[pi(8, 7, 7)] = B.PLANKS_SLAB;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 0 && x.plane === 8).length, 0);
  }
});

test('slab tops: a top slab takes the light above it, a bottom slab the brightest cell around it', () => {
  const topFace = (m, y) => facesOf(m.solid).find((x) => x.axis === 1 && x.plane === y && x.vs[0][5] === 1);
  {
    // Under open sky, the slab's own (dark) cell does not darken its top.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE_SLAB;
    L[pi(7, 7, 7)] = 0;
    const f = topFace(buildSectionMesh(P, L, 0, 0, 0, defs), 7.5);
    assert.ok(f, 'top face drawn');
    for (const v of f.vs) assert.equal(v[6], 1, `sky ${v[6]}`);
  }
  {
    const { P, L } = box();
    L.fill(0);
    P[pi(7, 7, 7)] = B.STONE_SLAB;
    L[pi(8, 7, 7)] = 0xc3; // the brightest neighbour: east
    L[pi(7, 8, 7)] = 0x51;
    const f = topFace(buildSectionMesh(P, L, 0, 0, 0, defs), 7.5);
    for (const v of f.vs) { assert.ok(Math.abs(v[6] - 12 / 15) < 1e-6, `sky ${v[6]}`); assert.ok(Math.abs(v[7] - 3 / 15) < 1e-6, `block ${v[7]}`); }
  }
  {
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.STONE_SLAB_TOP;
    L[pi(7, 7, 7)] = 0;
    L[pi(7, 8, 7)] = 0x90;
    const f = topFace(buildSectionMesh(P, L, 0, 0, 0, defs), 8);
    for (const v of f.vs) assert.ok(Math.abs(v[6] - 9 / 15) < 1e-6, `sky ${v[6]}`);
  }
});

test('the worker job and the inline build agree on stairs and slabs', async () => {
  const { runJob } = await import('../../src/workers.js');
  const { packSectionMesh } = await import('../../src/meshpack.js');
  const a = stubChunk();
  const kinds = [B.STONE_STAIRS_N, B.STONE_STAIRS_E, B.PLANKS_STAIRS_S, B.PLANKS_STAIRS_W, B.STONE_SLAB, B.PLANKS_SLAB_TOP, B.GRASS];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    a.blocks.set(idx(x, 64, z), B.GRASS);
    a.blocks.set(idx(x, 65, z), kinds[(x * 3 + z) % kinds.length]);
  }
  for (let i = 0; i < 4096; i++) a.lights.set(i + 4 * 4096, 0xf0);
  const packed = packSection(stubWorld(new Map([['0,0', a]])), 0, 4, 0);
  const inline = buildSectionMesh(packed.P, packed.L, 0, 64, 0, defs, packed.G, packed.F);
  const job = runJob({ defs: structuredClone(defs) }, { type: 'mesh', P: packed.P.slice(), L: packed.L.slice(), G: packed.G.slice(), F: packed.F.slice(), ox: 0, oy: 64, oz: 0 });
  const want = packSectionMesh(inline);
  assert.ok(inline.solid.length > 0);
  assert.equal(job.reply.solid.length, want.solid.length);
  assert.ok(Buffer.from(job.reply.solid).equals(Buffer.from(want.solid)));
  // Packed values stay in range: every float the packer clamps is within 0..1.
  for (let i = 0; i < inline.solid.length; i += STRIDE) for (const k of [3, 4, 5, 6, 7, 9, 10, 11]) {
    const v = inline.solid[i + k];
    assert.ok(v >= 0 && v <= 1, `field ${k} = ${v}`);
  }
});

test('a wall lined with slabs at its foot is lit like the slabs, not dark; a bare wall is unchanged', () => {
  // A stone floor (y 6), a wall at x = 8 (y 7..9, z 4..10) and, when asked, bottom slabs along its
  // west foot (x = 7, y 7). Open sky; solid and slab cells are dark, as the light engine leaves them.
  const build = (slabs) => {
    const { P, L } = box();
    for (let z = -1; z <= 16; z++) for (let x = -1; x <= 16; x++) { P[pi(x, 6, z)] = B.STONE; L[pi(x, 6, z)] = 0; }
    for (let z = 4; z <= 10; z++) {
      for (let y = 7; y <= 9; y++) { P[pi(8, y, z)] = B.STONE; L[pi(8, y, z)] = 0; }
      if (slabs) { P[pi(7, 7, z)] = B.STONE_SLAB; L[pi(7, 7, z)] = 0; }
    }
    // The wall's west face in the cell beside the slabs (x = 8 plane, y 7..8, z 7..8).
    return facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid)
      .find((f) => f.axis === 0 && f.plane === 8 && f.lo[1] === 7 && f.hi[1] === 8 && f.lo[2] === 7);
  };
  const lined = build(true), bare = build(false);
  assert.ok(lined && bare);
  for (const v of lined.vs) assert.ok(v[6] > 0.5, `sky ${v[6]} at y ${v[1]}`);
  for (const v of bare.vs) assert.equal(v[6], 1, `bare wall sky ${v[6]} at y ${v[1]}`);
});

// ---------- blocks with a front (section 4) ----------

test('a furnace or chest draws its front tile on the side it faces, the side tile elsewhere', () => {
  // The tile a face samples, from the middle of its uv range.
  const tileOf = (face) => {
    const u = face.vs.reduce((a, v) => a + v[3], 0) / 6, v = face.vs.reduce((a, x) => a + x[4], 0) / 6;
    return Math.floor(v * ATLAS_TILES) * ATLAS_TILES + Math.floor(u * ATLAS_TILES);
  };
  // Faces in the mesher's order (+x, -x, +y, -y, +z, -z) and where each lies for a block at 7, 7, 7.
  const where = [[0, 8], [0, 7], [1, 8], [1, 7], [2, 8], [2, 7]];
  const frontFace = { e: 0, w: 1, s: 4, n: 5 };
  for (const key of ['FURNACE', 'FURNACE_LIT', 'CHEST']) {
    for (const f of ['n', 'e', 's', 'w']) {
      const id = B[`${key}_${f.toUpperCase()}`], b = BLOCKS[id];
      const { P, L } = box();
      P[pi(7, 7, 7)] = id;
      const faces = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
      assert.equal(faces.length, 6);
      where.forEach(([axis, plane], fi) => {
        const face = faces.find((x) => x.axis === axis && x.plane === plane);
        const want = fi === frontFace[f] ? b.front : fi === 2 ? b.top : fi === 3 ? b.bottom : b.side;
        assert.equal(tileOf(face), want, `${key}_${f} face ${fi}`);
      });
    }
  }
});

// ---------- thin panels: doors (section 5, task 4) ----------

test('a closed door never hides a neighbour\'s face; alone it draws its six faces', async () => {
  const { withState } = await import('../../src/blocks.js');
  assert.equal(defs.hides[B.OAK_DOOR], 0);
  assert.equal(defs.cover[B.OAK_DOOR], 0);
  {
    // A stone cube north of a door closed on its north side: the cube's south face is still drawn.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.OAK_DOOR; // lower half, facing n, closed: the panel at z 0..3/16
    P[pi(7, 7, 6)] = B.STONE;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    const stoneSouth = f.filter((x) => x.axis === 2 && x.plane === 7 && x.area === 1);
    assert.equal(stoneSouth.length, 1, 'the cube keeps its face against the door');
    // The cube on the other side of the cell (south), and the door's own panel drawn whole on its open side.
    const { P: P2, L: L2 } = box();
    P2[pi(7, 7, 7)] = withState(B.OAK_DOOR, { facing: 's' });
    P2[pi(7, 7, 8)] = B.STONE;
    const f2 = facesOf(buildSectionMesh(P2, L2, 0, 0, 0, defs).solid);
    assert.equal(f2.filter((x) => x.axis === 2 && x.plane === 8 && x.area === 1).length, 1);
  }
  for (const id of [B.OAK_DOOR, withState(B.IRON_DOOR, { half: 'upper', open: true, hinge: 'r' })]) {
    const { P, L } = box();
    P[pi(7, 7, 7)] = id;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.length, 6, BLOCKS[id].name);
    const area = f.reduce((s, x) => s + x.area, 0);
    assert.ok(Math.abs(area - 2 * (1 + 3 / 16 + 3 / 16)) < 1e-9, `area ${area}`);
  }
});

test('a door on a section border meshes both halves, in the section of each', async () => {
  const { World, LIT } = await import('../../src/world.js');
  const { withState } = await import('../../src/blocks.js');
  const w = new World(5, {}, { type: 'flat' });
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) w.ensure(cx, cz, LIT);
  // Lower half at y = 175 (the top of section 10), upper half at 176 (the bottom of section 11),
  // at x = 15 (the chunk's east edge), on a stone floor.
  const x = 15, z = 8, y = 175;
  for (let yy = y; yy < y + 4; yy++) w.setBlock(x, yy, z, B.AIR);
  w.setBlock(x, y - 1, z, B.STONE);
  const lower = withState(B.BIRCH_DOOR, { facing: 'e' }), upper = withState(lower, { half: 'upper' });
  w.setBlock(x, y, z, lower);
  w.setBlock(x, y + 1, z, upper);
  const panelFaces = (sy) => {
    const p = packSection(w, 0, sy, 0);
    const f = facesOf(buildSectionMesh(p.P, p.L, 0, sy * 16, 0, defs, p.G, p.F).solid);
    // The east panel: its west face lies on x = 15 + 13/16.
    return f.filter((q) => q.axis === 0 && Math.abs(q.plane - (x + 13 / 16)) < 1e-9);
  };
  const a = panelFaces(10), b = panelFaces(11);
  assert.equal(a.length, 1, 'the lower half in section 10');
  assert.equal(b.length, 1, 'the upper half in section 11');
  assert.equal(a[0].lo[1], y);
  assert.equal(b[0].lo[1], y + 1);
});

// ---------- thin panels: trapdoors and ladders (section 5, task 5) ----------

test('a stone cube behind a ladder or under a closed trapdoor keeps its face', async () => {
  for (const id of [B.LADDER_N, B.OAK_TRAPDOOR, B.LADDER_E, B.OAK_TRAPDOOR_TNC]) {
    assert.equal(defs.hides[id], 0, BLOCKS[id].name);
    assert.equal(defs.cover[id], 0, BLOCKS[id].name);
  }
  {
    // A ladder hung on the stone north of it: the stone's south face shows through the rungs.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.LADDER_N;
    P[pi(7, 7, 6)] = B.STONE;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 2 && x.plane === 7 && x.area === 1).length, 1, 'the wall keeps its face');
    // The ladder itself: its panel's front (at z 7 + 3/16) is drawn; its back against the opaque wall is not.
    assert.equal(f.filter((x) => x.axis === 2 && Math.abs(x.plane - (7 + 3 / 16)) < 1e-9 && x.area === 1).length, 1, 'the rungs');
  }
  {
    // A closed bottom trapdoor on stone: the stone's top face is still drawn.
    const { P, L } = box();
    P[pi(7, 7, 7)] = B.OAK_TRAPDOOR;
    P[pi(7, 6, 7)] = B.STONE;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.filter((x) => x.axis === 1 && x.plane === 7 && x.area === 1).length, 1, 'the stone top under the hatch');
    assert.equal(f.filter((x) => x.axis === 1 && Math.abs(x.plane - (7 + 3 / 16)) < 1e-9 && x.area === 1).length, 1, 'the hatch top');
  }
  // Alone, a ladder and a hatch draw their six faces.
  for (const [id, thick] of [[B.LADDER_W, 3 / 16], [B.OAK_TRAPDOOR_TEC, 3 / 16]]) {
    const { P, L } = box();
    P[pi(7, 7, 7)] = id;
    const f = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid);
    assert.equal(f.length, 6, BLOCKS[id].name);
    const area = f.reduce((s, x) => s + x.area, 0);
    assert.ok(Math.abs(area - 2 * (1 + 2 * thick)) < 1e-9, `area ${area}`);
  }
});

test('a pillar lying along x (mod API 1.4): its ends on the x faces, the side grain along x', () => {
  // The crafting table has three different tiles; drawn here as if it were a pillar along x.
  const id = B.CRAFTING_TABLE, d = { ...defs, axis: new Uint8Array(defs.axis) };
  d.axis[id] = 1;
  const { P, L } = box();
  P[pi(7, 7, 7)] = id;
  const m = buildSectionMesh(P, L, 0, 0, 0, d);
  const f = facesOf(m.solid);
  assert.equal(f.length, 6);
  const tileOf = (face) => {
    const u = Math.min(...face.vs.map((v) => v[3])), v = Math.min(...face.vs.map((v) => v[4]));
    return Math.round(u * ATLAS_TILES - 0.4) + Math.round(v * ATLAS_TILES - 0.4) * ATLAS_TILES;
  };
  for (const face of f) {
    if (face.axis === 0) {
      assert.equal(tileOf(face), face.plane > 7 ? defs.top[id] : defs.bottom[id], `x face at ${face.plane}`);
      continue;
    }
    assert.equal(tileOf(face), defs.side[id], `face across axis ${face.axis}`);
    // Grain along x: corners at the same x have the same v.
    for (const a of face.vs) for (const b of face.vs) if (a[0] === b[0]) assert.ok(Math.abs(a[4] - b[4]) < 1e-9, `axis ${face.axis}: v differs at one x`);
  }
});

test('a closed door is lit from each of its own sides, not from the other (2.5.2)', () => {
  // A closed door on the north side of its cell (z 7 .. 7 3/16): daylight to the north, a dark room
  // to the south. The cell itself is dark, as the light engine leaves a block that stops light.
  const { P, L } = box();
  const id = B.OAK_DOOR_LNLC;
  assert.equal(BLOCKS[id].state.open, false);
  P[pi(7, 7, 7)] = id;
  L[pi(7, 7, 7)] = 0;
  L[pi(7, 7, 8)] = 0x02; // the room: no sky, a little block light
  const faces = facesOf(buildSectionMesh(P, L, 0, 0, 0, defs).solid).filter((f) => f.axis === 2);
  const outer = faces.find((f) => Math.abs(f.plane - 7) < 1e-6), inner = faces.find((f) => Math.abs(f.plane - (7 + 3 / 16)) < 1e-6);
  assert.ok(outer && inner, 'both broad faces drawn');
  for (const v of outer.vs) assert.equal(v[6], 1, `outer sky ${v[6]}`);
  for (const v of inner.vs) { assert.equal(v[6], 0, `inner sky ${v[6]}`); assert.ok(Math.abs(v[7] - 2 / 15) < 1e-6, `inner block ${v[7]}`); }
});

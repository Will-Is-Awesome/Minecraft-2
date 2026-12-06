import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer, farKeepSection, chunkLayout, FLUSH_MAX } from '../../src/renderer.js';
import { packSectionMesh, PACKED_BYTES } from '../../src/meshpack.js';
import { buildSectionMesh, blockDefsForMesher, packSection } from '../../src/mesher.js';
import { World, LIT } from '../../src/world.js';
import { NS } from '../../src/consts.js';

const STD = { type: 'standard' };
const defs = blockDefsForMesher();

// The renderer's per-section records for a lit chunk, built as the game builds them.
function sectionRecords(w, cx, cz) {
  for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) w.ensure(cx + x, cz + z, LIT);
  const ms = new Array(NS).fill(null);
  for (let sy = 0; sy < NS; sy++) {
    const p = packSection(w, cx, sy, cz);
    if (!p) continue;
    const m = packSectionMesh(buildSectionMesh(p.P, p.L, cx * 16, sy * 16, cz * 16, defs, p.G, p.F));
    const sn = m.solid.length / PACKED_BYTES, wn = m.water.length / PACKED_BYTES;
    if (sn || wn) ms[sy] = { solid: sn ? { count: sn } : null, water: wn ? { count: wn } : null, lit: m.lit };
  }
  return ms;
}
const min = (a) => a.reduce((m, v) => Math.min(m, v), Infinity);

test('far away, a chunk under a sky island keeps the ground and the island drawn', () => {
  // Seed 4, chunk (10, -1): an island covers the whole chunk, high above shaded ground.
  const w = new World(4, [], STD), cx = 10, cz = -1;
  const ms = sectionRecords(w, cx, cz), c = w.getChunk(cx, cz);
  const isl = w.terrain.sample(cx * 16 + 8, cz * 16 + 8).island;
  assert.ok(isl, 'the chunk is under an island');
  for (let i = 0; i < 256; i++) assert.ok(c.surf[i] >= isl.base - 2, `column ${i} has the island on top`);
  const groundSy = Math.floor(min(c.land) / 16), islandSy = Math.floor(isl.base / 16);
  assert.ok(groundSy < islandSy - 2, `ground section ${groundSy}, island from section ${islandSy}`);
  // The surface alone would cut the ground and the island's underside.
  assert.ok(farKeepSection(c.surf) > groundSy, 'the island top is above the ground');

  const L = chunkLayout(ms, farKeepSection(c.land));
  assert.ok(L.litY <= groundSy * 16, `drawn from ${L.litY}, ground section starts at ${groundSy * 16}`);
  let solid = 0, water = 0;
  for (let sy = NS - 1; sy >= groundSy; sy--) if (ms[sy]) { solid += ms[sy].solid ? ms[sy].solid.count : 0; water += ms[sy].water ? ms[sy].water.count : 0; }
  assert.ok(L.litSolid >= solid && L.litWater >= water, 'every section from the ground up is in the drawn part');
  for (let sy = islandSy; sy < NS; sy++) if (ms[sy]) assert.ok(sy * 16 >= L.litY, `island section ${sy} drawn`);
});

test('far away, an ordinary chunk is cut as before', () => {
  const w = new World(77, [], STD);
  const ms = sectionRecords(w, 0, 0), c = w.getChunk(0, 0);
  assert.ok(Buffer.from(c.land.buffer).equals(Buffer.from(c.surf.buffer)), 'no island: land is the surface');
  const keep = farKeepSection(c.land);
  assert.equal(keep, Math.floor((min(c.surf) - 1) / 16));
  const L = chunkLayout(ms, keep);
  let dark = 0;
  for (let sy = 0; sy < keep; sy++) if (ms[sy] && !ms[sy].lit) dark++;
  assert.ok(dark > 0, 'there are unlit sections under the surface');
  assert.ok(L.litSolid < L.sb / PACKED_BYTES, 'the cave sections below are cut');
  // The lowest section drawn is the lowest that is lit or at the surface or above.
  let low = NS;
  for (let sy = 0; sy < NS; sy++) if (ms[sy] && (ms[sy].lit || sy >= keep)) { low = sy; break; }
  assert.equal(L.litY, low * 16);
});

test('flush uploads at most FLUSH_MAX chunks a frame, edited chunks always', () => {
  const r = Object.create(Renderer.prototype);
  const built = [];
  r.rebuildChunk = (c) => built.push(c);
  r.pendingChunks = new Set();
  const chunk = (i, urgent) => ({ i, gpuDirty: 1, gpuUrgent: urgent, meshJobs: 0 });
  for (let i = 0; i < 20; i++) r.pendingChunks.add(chunk(i, false));
  for (let i = 20; i < 23; i++) r.pendingChunks.add(chunk(i, true));
  assert.equal(FLUSH_MAX, 8);
  r.flush(1000);
  assert.equal(built.length, FLUSH_MAX + 3);
  assert.equal(built.filter((c) => c.gpuUrgent === false && c.i >= 20).length, 3, 'every edited chunk is uploaded');
  assert.equal(r.pendingChunks.size, 20 - FLUSH_MAX);
  for (const c of built) assert.equal(c.gpuDirty, 0);
  r.flush(1001);
  assert.equal(built.length, 2 * FLUSH_MAX + 3);
  r.flush(1002);
  assert.equal(built.length, 23);
  assert.equal(r.pendingChunks.size, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateColumn, oreY } from '../../src/gen.js';
import { B } from '../../src/blocks.js';
import { idx, NS, SEA, WH } from '../../src/consts.js';
import { ColumnStore } from '../../src/sections.js';
import { blockDefsForMesher } from '../../src/mesher.js';
import { Worker } from 'node:worker_threads';

test('generation is deterministic', () => {
  const a = generateColumn(1234, 0, 0, []).blocks, b = generateColumn(1234, 0, 0, []).blocks;
  const sa = new Uint16Array(4096), sb = new Uint16Array(4096);
  for (let s = 0; s < NS; s++) {
    a.readSection(s, sa); b.readSection(s, sb);
    assert.deepEqual(sa, sb, `section ${s}`);
  }
});

test('bedrock only at y = 0', () => {
  const { blocks } = generateColumn(1234, 0, 0, []);
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) assert.equal(blocks.get(idx(lx, 0, lz)), B.BEDROCK);
  assert.notEqual(blocks.get(idx(0, 1, 0)), B.BEDROCK);
});

test('surface stays near sea level and sections above it are left empty', () => {
  for (let cz = -2; cz < 2; cz++) for (let cx = -2; cx < 2; cx++) {
    const { blocks, surf } = generateColumn(1234, cx, cz, []);
    let max = 0;
    for (const s of surf) {
      assert.ok(s >= SEA - 40 && s <= SEA + 110, `surf ${s} in ${cx},${cz}`);
      if (s > max) max = s;
    }
    assert.ok(blocks.top <= ((max + 24) >> 4), `top ${blocks.top}, max surf ${max} in ${cx},${cz}`);
    assert.ok(blocks.top < NS - 1 && WH === NS * 16);
    assert.ok(blocks.bytes() < 120_000, `bytes ${blocks.bytes()} in ${cx},${cz}`);
  }
});

test('mod ore ranges are moved up with sea level', () => {
  const lo = oreY(4) - 4, hi = oreY(40) + 4;
  let found = 0;
  for (let cx = 0; cx < 2; cx++) {
    const { blocks } = generateColumn(1234, cx, 0, [{ block: 200, count: 40, minY: 4, maxY: 40, size: 4 }]);
    for (let y = 0; y < WH; y++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      if (blocks.get(idx(lx, y, lz)) !== 200) continue;
      found++;
      assert.ok(y >= lo && y <= hi, `ore at y ${y}`);
    }
  }
  assert.ok(found > 0, 'ore block 200 appears');
});

// Runs src/jobs-worker.js in a node:worker_threads Worker. A small shim gives it
// the Web Worker globals it uses: self.onmessage and self.postMessage.
function startJobsWorker() {
  const url = new URL('../../src/jobs-worker.js', import.meta.url).href;
  const shim = `
    import { parentPort } from 'node:worker_threads';
    globalThis.self = globalThis;
    self.postMessage = (m, transfer) => parentPort.postMessage(m, transfer);
    await import(${JSON.stringify(url)});
    parentPort.on('message', (data) => self.onmessage({ data }));
  `;
  return new Worker(new URL('data:text/javascript,' + encodeURIComponent(shim)));
}

test('a column generated in the worker equals the same column generated inline', async () => {
  const seed = 4321;
  const ores = [{ block: 200, count: 30, minY: 4, maxY: 40, size: 4 }];
  const w = startJobsWorker();
  try {
    const reply = new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject); });
    w.postMessage({ type: 'init', seed, extraOres: ores, defs: blockDefsForMesher() });
    w.postMessage({ type: 'gen', id: 7, cx: 3, cz: -2 });
    const r = await reply;
    assert.equal(r.id, 7);
    assert.equal(r.error, undefined);
    const got = ColumnStore.fromTransfer(r.blocks);
    const want = generateColumn(seed, 3, -2, ores);
    const sa = new Uint16Array(4096), sb = new Uint16Array(4096);
    let ore = 0;
    for (let s = 0; s < NS; s++) {
      got.readSection(s, sa); want.blocks.readSection(s, sb);
      assert.deepEqual(sa, sb, `section ${s}`);
      ore += sa.filter((id) => id === 200).length;
    }
    assert.ok(ore > 0, 'the extra ore reached the worker');
    assert.equal(got.top, want.blocks.top);
    assert.deepEqual(r.surf, want.surf);
    assert.deepEqual(r.ground, want.ground);
    assert.deepEqual(r.biome, want.biome);
  } finally {
    await w.terminate();
  }
});

test('64 columns have no NaN surface and no holes in the bottom rows', () => {
  let carved = 0;
  for (let cz = -4; cz < 4; cz++) for (let cx = -4; cx < 4; cx++) {
    const { blocks, surf, ground } = generateColumn(99, cx, cz, []);
    for (const s of surf) assert.ok(Number.isFinite(s) && s > 0, `surf ${s} in ${cx},${cz}`);
    for (const g of ground) assert.ok(Number.isFinite(g) && g !== B.AIR, `ground ${g} in ${cx},${cz}`);
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      assert.equal(blocks.get(idx(lx, 0, lz)), B.BEDROCK);
      // Caves start at y = 4, so y = 1..3 is always solid; 4..8 is solid except where carved.
      for (let y = 1; y <= 3; y++) assert.equal(blocks.get(idx(lx, y, lz)), B.STONE, `y ${y} at ${cx},${cz}`);
      for (let y = 4; y <= 8; y++) {
        const b = blocks.get(idx(lx, y, lz));
        if (b === B.AIR) carved++; else assert.ok(b === B.STONE || b === B.BEDROCK, `block ${b} at y ${y}`);
      }
    }
  }
  assert.ok(carved < 64 * 256 * 5 / 3, `carved ${carved}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerPool } from '../../src/workers.js';
import { packSectionMesh } from '../../src/meshpack.js';
import { buildSectionMesh, blockDefsForMesher } from '../../src/mesher.js';
import { B } from '../../src/blocks.js';
import { generateColumn } from '../../src/gen.js';

// A stand-in for a Web Worker that takes jobs (and their transferred buffers)
// but never answers; fail() makes it emit `error`.
class SilentWorker extends EventTarget {
  static all = [];
  constructor() { super(); this.got = []; SilentWorker.all.push(this); }
  postMessage(msg, transfer = []) {
    this.got.push(msg.type);
    for (const b of transfer) structuredClone(b, { transfer: [b] }); // detach, as a real worker would
  }
  terminate() {}
  fail() { this.dispatchEvent(new Event('error')); }
}

test('a mesh job posted to a worker that fails is re-run inline', async () => {
  const realWorker = globalThis.Worker, realWarn = console.warn;
  const warned = [];
  globalThis.Worker = SilentWorker;
  console.warn = (m) => warned.push(m);
  try {
    const defs = blockDefsForMesher();
    const pool = new WorkerPool({ size: 1, url: 'about:blank', init: { seed: 1, extraOres: [], defs, settings: { type: 'standard' } } });
    const P = new Uint16Array(18 ** 3), L = new Uint8Array(18 ** 3).fill(0xf0);
    P[((8 * 18) + 8) * 18 + 8] = B.STONE;
    const want = packSectionMesh(buildSectionMesh(P, L, 16, 32, 48, defs));
    const sent = { P: P.slice(), L: L.slice() };
    const job = pool.run('mesh', { ...sent, ox: 16, oy: 32, oz: 48 }, [sent.P.buffer, sent.L.buffer]);
    const w = SilentWorker.all.at(-1);
    assert.deepEqual(w.got, ['init', 'mesh']);
    assert.equal(sent.P.byteLength, 0, 'the inputs went to the worker');
    assert.equal(pool.pending, 1);
    w.fail();
    assert.equal(pool.inline, true);
    const r = await job;
    assert.ok(Buffer.from(r.solid).equals(Buffer.from(want.solid)));
    assert.ok(Buffer.from(r.water).equals(Buffer.from(want.water)));
    assert.ok(r.solid.length > 0);
    assert.equal(pool.pending, 0);
    assert.deepEqual(warned, ['Background threads unavailable; loading chunks on the main thread']);
    pool.dispose();
  } finally {
    globalThis.Worker = realWorker;
    console.warn = realWarn;
  }
});

test('the pool sends the generation settings to its workers and re-runs a gen job inline with them', async () => {
  const realWorker = globalThis.Worker, realWarn = console.warn;
  const inits = [];
  class InitWorker extends SilentWorker {
    postMessage(msg, transfer) { if (msg.type === 'init') inits.push(msg); super.postMessage(msg, transfer); }
  }
  globalThis.Worker = InitWorker;
  console.warn = () => {};
  try {
    const settings = { type: 'custom', sea: 120, heightScale: 1.5 };
    const pool = new WorkerPool({ size: 1, url: 'about:blank', init: { seed: 9, extraOres: [], defs: blockDefsForMesher(), settings } });
    assert.deepEqual(inits.map((m) => m.settings), [settings]);
    const job = pool.run('gen', { cx: 1, cz: -1 });
    SilentWorker.all.at(-1).fail();
    const r = await job;
    const want = generateColumn(9, 1, -1, [], settings);
    for (const k of ['surf', 'land', 'ground', 'biome', 'grassTint', 'leafTint']) assert.deepEqual(r[k], want[k], k);
    assert.notDeepEqual(r.surf, generateColumn(9, 1, -1, [], { type: 'standard' }).surf);
    pool.dispose();
  } finally {
    globalThis.Worker = realWorker;
    console.warn = realWarn;
  }
});

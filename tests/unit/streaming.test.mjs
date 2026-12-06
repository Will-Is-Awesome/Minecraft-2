import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT, keepDistance } from '../../src/world.js';
import { runJob } from '../../src/workers.js';
import { ckey } from '../../src/consts.js';

const SEED = 7;
// Generation settings other than the default, so a test sees them reach the generator.
const GEN = { type: 'custom', sea: 150, caveDensity: 1.5 };

// A pool that answers like a worker, one tick later; `failFor(cx, cz, n)` makes the nth try fail.
function stubPool({ size = 4, failFor = () => false } = {}) {
  const jobs = [];
  const tries = new Map();
  return {
    size, inline: false, jobs, tries,
    run(type, p) {
      const k = ckey(p.cx, p.cz);
      const n = (tries.get(k) || 0) + 1;
      tries.set(k, n);
      jobs.push(k);
      return new Promise((res, rej) => setTimeout(() => {
        if (failFor(p.cx, p.cz, n)) rej(new Error('boom'));
        else res(runJob({ seed: SEED, extraOres: [], settings: GEN }, { type, ...p }).reply);
      }, 0));
    },
  };
}

// Plays the main loop's streaming while the player stands in chunk (0, 0).
async function stream(dist, maxFrames) {
  const pool = stubPool();
  const world = new World(SEED, {}, GEN);
  world.attachPool(pool);
  world.wanted = (cx, cz) => Math.hypot(cx, cz) <= keepDistance(dist);
  const disc = [];
  for (let dz = -dist; dz <= dist; dz++) for (let dx = -dist; dx <= dist; dx++) if (Math.hypot(dx, dz) <= dist) disc.push([dx, dz]);
  disc.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  let frames = 0;
  for (; frames < maxFrames; frames++) {
    for (const [dx, dz] of disc) {
      for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) world.advance(dx + ox, dz + oz);
    }
    for (const [k, c] of world.chunks) if (!world.wanted(c.cx, c.cz)) world.chunks.delete(k); // unload pass
    if (disc.every(([dx, dz]) => world.neighborsLit(dx, dz))) break;
    await new Promise((r) => setTimeout(r, 1));
  }
  return { world, pool, disc, frames };
}

for (const dist of [3, 5, 8, 12]) {
  test(`every chunk within render distance ${dist} becomes meshable and no column is generated twice`, { timeout: 120000 }, async () => {
    const { world, pool, disc, frames } = await stream(dist, 600);
    const unlit = disc.filter(([dx, dz]) => !world.neighborsLit(dx, dz));
    assert.deepEqual(unlit, [], `${unlit.length} chunks not meshable after ${frames} frames`);
    const twice = [...new Set(pool.jobs.filter((k, i) => pool.jobs.indexOf(k) !== i))];
    assert.deepEqual(twice, [], 'columns generated more than once');
    assert.ok(world.getChunk(0, 0).state >= LIT);
  });
}

test('a column whose worker job failed twice is generated on the main thread, with one extra warning', async () => {
  const realWarn = console.warn, warned = [];
  console.warn = (m) => warned.push(String(m));
  try {
    const pool = stubPool({ failFor: (cx, cz) => cx === 2 && cz === 1 });
    const world = new World(SEED, {}, GEN);
    world.attachPool(pool);
    for (let i = 0; i < 20 && !world.getChunk(2, 1); i++) {
      world.request(2, 1);
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.ok(world.getChunk(2, 1), 'the column exists');
    assert.equal(pool.tries.get(ckey(2, 1)), 2, 'the pool was asked twice, then not again');
    assert.equal(warned.length, 2, 'one warning per failure stage');
    const inline = new World(SEED, {}, GEN).generate(2, 1);
    for (const k of ['surf', 'land', 'ground', 'biome', 'grassTint', 'leafTint']) assert.deepEqual(world.getChunk(2, 1)[k], inline[k], k);
    assert.notDeepEqual(new World(SEED).generate(2, 1).surf, inline.surf, 'the settings changed the terrain');
  } finally { console.warn = realWarn; }
});

test('a World keeps its normalised settings, sea level and terrain', () => {
  const w = new World(SEED, {}, GEN);
  assert.equal(w.settings.sea, 150);
  assert.equal(w.sea, 150);
  assert.equal(w.terrain.sea, 150);
  const s = w.climate(100, -40);
  assert.equal(typeof s.height, 'number');
  assert.equal(w.biomeAt(100, -40), s.biome);
  // Old entries hold only { type: 'standard' }; nothing at all means Standard too.
  assert.equal(new World(SEED, {}, { type: 'standard' }).sea, 192);
  assert.equal(new World(SEED).settings.type, 'standard');
});

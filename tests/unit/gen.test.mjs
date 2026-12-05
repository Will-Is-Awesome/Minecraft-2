import test from 'node:test';
import assert from 'node:assert/strict';
import { generateColumn, oreY, scaleY } from '../../src/gen.js';
import { runJob, WorkerPool } from '../../src/workers.js';
import { Terrain } from '../../src/terrain.js';
import { BIOME, UNDER } from '../../src/biomes.js';
import { B, isWater, STONE_FAMILY } from '../../src/blocks.js';
import { idx, NS, WH } from '../../src/consts.js';
import { ColumnStore } from '../../src/sections.js';
import { blockDefsForMesher } from '../../src/mesher.js';
import { Worker } from 'node:worker_threads';

const SEED = 12345;
const STD = { type: 'standard' };
const custom = (o) => ({ type: 'custom', ...o });

// Every cell of a column as one array, indexed like idx().
function cells(blocks) {
  const out = new Uint16Array(WH * 256), sec = new Uint16Array(4096);
  for (let s = 0; s < NS; s++) { blocks.readSection(s, sec); out.set(sec, s * 4096); }
  return out;
}

function gen(cx, cz, settings = STD, ores = [], seed = SEED) {
  const c = generateColumn(seed, cx, cz, ores, settings);
  c.cells = cells(c.blocks);
  c.cx = cx; c.cz = cz;
  return c;
}

// An 8 x 8 chunk area of Standard terrain around the spawn of SEED, generated once.
const [SX, SZ] = new Terrain(SEED, STD).findSpawn();
const AX = (SX >> 4) - 4, AZ = (SZ >> 4) - 4;
let areaCache = null;
function area() {
  if (!areaCache) {
    areaCache = [];
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) areaCache.push(gen(AX + i, AZ + j));
  }
  return areaCache;
}
const at = (i, j) => area()[j * 8 + i];

function checkInvariants(c, label, sea = 192) {
  const d = c.cells;
  // Sections above the highest block (or the sea) are left uniform air.
  assert.ok(c.blocks.top <= Math.max(sea, ...c.surf) >> 4, `${label}: top section ${c.blocks.top}`);
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    assert.equal(d[idx(lx, 0, lz)], B.BEDROCK, `${label}: bedrock at ${lx},${lz}`);
    for (let y = WH - 16; y < WH; y++) assert.equal(d[idx(lx, y, lz)], B.AIR, `${label}: y ${y} not air`);
    let top = 0;
    for (let y = WH - 1; y > 0; y--) { const b = d[idx(lx, y, lz)]; if (b !== B.AIR && !isWater(b)) { top = y; break; } }
    const ci = lz * 16 + lx;
    assert.equal(c.surf[ci], top, `${label}: surf at ${lx},${lz}`);
    assert.equal(c.ground[ci], d[idx(lx, top, lz)], `${label}: ground at ${lx},${lz}`);
  }
}

function sameColumn(a, b, label) {
  const sa = new Uint16Array(4096), sb = new Uint16Array(4096);
  for (let s = 0; s < NS; s++) {
    a.blocks.readSection(s, sa); b.blocks.readSection(s, sb);
    assert.deepEqual(sa, sb, `${label}: section ${s}`);
  }
  assert.equal(a.blocks.top, b.blocks.top);
  for (const k of ['surf', 'ground', 'biome', 'grassTint', 'leafTint']) assert.deepEqual(a[k], b[k], `${label}: ${k}`);
}

test('scaleY and oreY', () => {
  assert.equal(scaleY(48, 192), 48);
  assert.equal(scaleY(48, 96), 24);
  assert.equal(scaleY(0, 64), 1);
  assert.equal(oreY(6, 192), 150);
  assert.equal(oreY(10, 96), 77);
});

test('generation is deterministic, and the column shape is as documented', () => {
  const a = generateColumn(SEED, 3, -2, [], STD), b = generateColumn(SEED, 3, -2, [], STD);
  sameColumn(a, b, 'twice');
  assert.ok(a.blocks instanceof ColumnStore);
  assert.ok(a.surf instanceof Int16Array && a.surf.length === 256);
  assert.ok(a.ground instanceof Uint16Array && a.biome instanceof Uint8Array);
  assert.ok(a.grassTint instanceof Uint16Array && a.grassTint.length === 256);
  assert.ok(a.leafTint instanceof Uint16Array && a.leafTint.length === 256);
  assert.ok(a.grassTint.some((v) => v !== 0));
});

test('runJob and the pool\'s inline path give the same column as generateColumn', async () => {
  const settings = custom({ caveDensity: 1.5 });
  const init = { seed: SEED, extraOres: [{ block: 200, count: 8, minY: 10, maxY: 40, size: 5 }], settings };
  const want = generateColumn(SEED, -5, 7, init.extraOres, settings);
  const r = runJob(init, { type: 'gen', cx: -5, cz: 7 }).reply;
  sameColumn({ ...r, blocks: ColumnStore.fromTransfer(r.blocks) }, want, 'runJob');
  const warn = console.warn;
  console.warn = () => {};
  try {
    const pool = new WorkerPool({ size: 1, init });
    assert.equal(pool.inline, true);
    const p = await pool.run('gen', { cx: -5, cz: 7 });
    sameColumn({ ...p, blocks: ColumnStore.fromTransfer(p.blocks) }, want, 'inline pool');
    pool.dispose();
  } finally { console.warn = warn; }
});

test('surface heights match across chunk edges', () => {
  let n = 0, ok = 0, pairs = 0;
  for (let j = 0; j < 8 && pairs < 40; j++) for (let i = 0; i < 7 && pairs < 40; i++) {
    const a = at(i, j), b = at(i + 1, j);   // a's x = 15 meets b's x = 0
    for (let lz = 0; lz < 16; lz++) { n++; if (Math.abs(a.surf[lz * 16 + 15] - b.surf[lz * 16]) <= 8) ok++; }
    pairs++;
    if (j < 7 && pairs < 40) {
      const c = at(i, j + 1);
      for (let lx = 0; lx < 16; lx++) { n++; if (Math.abs(a.surf[15 * 16 + lx] - c.surf[lx]) <= 8) ok++; }
      pairs++;
    }
  }
  assert.equal(pairs, 40);
  assert.ok(ok / n >= 0.95, `${ok}/${n} edge columns within 8`);
});

test('bedrock at y 0, nothing above WH - 16, surf is the top block', () => {
  for (const c of area().slice(0, 16)) checkInvariants(c, `${c.cx},${c.cz}`);
});

test('stone layers by depth', () => {
  let rockLow = 0, deep = 0, stoneLow = 0, rockMid = 0, slate = 0;
  for (const c of area()) {
    const d = c.cells;
    for (let y = 1; y < 100; y++) for (let i = 0; i < 256; i++) {
      const b = d[y * 256 + i];
      if (!STONE_FAMILY[b]) continue;
      if (y < 40) { rockLow++; if (b === B.DEEPSTONE) deep++; if (b === B.STONE) stoneLow++; }
      else if (y >= 60) { rockMid++; if (b === B.SLATE) slate++; }
    }
  }
  assert.ok(deep / rockLow > 0.8, `deepstone ${(deep / rockLow).toFixed(3)} below 40`);
  assert.ok(slate / rockMid > 0.6, `slate ${(slate / rockMid).toFixed(3)} in 60..100`);
  assert.ok(stoneLow / rockLow < 0.05, `stone ${(stoneLow / rockLow).toFixed(3)} below 40`);
  // Pockets of the other rocks exist.
  const all = new Set();
  for (const c of area()) for (const b of c.cells) all.add(b);
  for (const id of [B.GRANITE, B.LIMESTONE, B.BASALT, B.MARBLE]) assert.ok(all.has(id), `rock ${id} occurs`);
});

// Air below surf - 8 in land columns (not under sky islands), as a share of that volume.
function caveShare(cols) {
  let air = 0, vol = 0, land = 0;
  for (const c of cols) {
    for (let i = 0; i < 256; i++) {
      const s = c.surf[i];
      if (s <= c.sea + 2 || c.biome[i] === BIOME.SKYREACH) continue;
      land++;
      for (let y = 1; y < s - 8; y++) { vol++; if (c.cells[y * 256 + i] === B.AIR) air++; }
    }
  }
  return { share: air / vol, land };
}

test('caves fill 2-18% of the ground, and none with caveDensity 0', () => {
  for (const c of area()) c.sea = 192;
  const std = caveShare(area());
  assert.ok(std.land >= 64 * 16, `${std.land} land columns`);
  assert.ok(std.share > 0.02 && std.share < 0.18, `cave share ${std.share.toFixed(4)}`);
  const none = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) { const c = gen(AX + i, AZ + j, custom({ caveDensity: 0 })); c.sea = 192; none.push(c); }
  const z = caveShare(none);
  assert.ok(z.share < 0.001, `cave share without caves ${z.share.toFixed(5)}`);
});

test('no flooded caves: no water cell has air beside or below it underground', () => {
  let bad = 0, water = 0;
  for (const c of area()) {
    const d = c.cells;
    for (let y = 2; y < 192 - 8; y++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      if (!isWater(d[idx(lx, y, lz)])) continue;
      water++;
      if (d[idx(lx, y - 1, lz)] === B.AIR) bad++;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = lx + dx, z = lz + dz;
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && d[idx(x, y, z)] === B.AIR) bad++;
      }
    }
  }
  assert.ok(water > 1000, `${water} deep water cells checked`);
  assert.equal(bad, 0);
});

test('no flooded caves across chunk edges: no air beside water in the neighbouring chunk', () => {
  let bad = 0, pairs = 0, edgeWater = 0;
  const isAir = (b) => b === B.AIR;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const a = at(i, j).cells;
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (i + di > 7 || j + dj > 7) continue;
      const b = at(i + di, j + dj).cells;
      pairs++;
      for (let y = 2; y < 192 - 8; y++) for (let k = 0; k < 16; k++) {
        // a's x = 15 (or z = 15) meets b's x = 0 (or z = 0).
        const ia = di ? idx(15, y, k) : idx(k, y, 15), ib = di ? idx(0, y, k) : idx(k, y, 0);
        if (isWater(a[ia])) { edgeWater++; if (isAir(b[ib])) bad++; }
        if (isWater(b[ib])) { edgeWater++; if (isAir(a[ia])) bad++; }
      }
    }
  }
  assert.equal(pairs, 112);
  assert.ok(edgeWater > 100, `${edgeWater} deep water cells on chunk edges`);
  assert.equal(bad, 0);
});

const count = (cols, id) => { let n = 0; for (const c of cols) for (const b of c.cells) if (b === id) n++; return n; };

test('ores follow oreRichness', () => {
  const cols = area().slice(0, 32);
  const coal = count(cols, B.COAL_ORE), sky = count(cols, B.ORE);
  assert.ok(coal > 0 && sky > 0, `coal ${coal}, skyglass ore ${sky}`);
  const none = [], rich = [];
  for (const c of cols) {
    none.push(gen(c.cx, c.cz, custom({ oreRichness: 0 })));
    rich.push(gen(c.cx, c.cz, custom({ oreRichness: 3 })));
  }
  assert.equal(count(none, B.COAL_ORE) + count(none, B.ORE), 0);
  const ratio = count(rich, B.COAL_ORE) / coal;
  assert.ok(ratio >= 2.4 && ratio <= 3.6, `coal ratio ${ratio.toFixed(2)}`);
});

test('mod ores stay inside their scaled band', () => {
  const ore = [{ block: 200, count: 8, minY: 10, maxY: 40, size: 5 }];
  for (const sea of [192, 96]) {
    const lo = oreY(10, sea), hi = oreY(40, sea);
    let found = 0;
    for (let cx = 0; cx < 4; cx++) {
      const c = gen(AX + cx, AZ, sea === 192 ? STD : custom({ sea }), ore);
      for (let y = 0; y < WH; y++) for (let i = 0; i < 256; i++) {
        if (c.cells[y * 256 + i] !== 200) continue;
        found++;
        assert.ok(y >= lo && y <= hi, `sea ${sea}: ore at y ${y}, band ${lo}..${hi}`);
      }
    }
    assert.ok(found > 0, `sea ${sea}: ore appears`);
  }
});

test('flat worlds: bedrock, stone, 3 dirt, grass at 192', () => {
  for (const [cx, cz] of [[0, 0], [7, -3], [-40, 12]]) {
    const c = gen(cx, cz, { type: 'flat' });
    for (let i = 0; i < 256; i++) {
      const col = (y) => c.cells[y * 256 + i];
      assert.equal(col(0), B.BEDROCK);
      for (let y = 1; y <= 188; y++) assert.equal(col(y), B.STONE, `y ${y}`);
      for (let y = 189; y <= 191; y++) assert.equal(col(y), B.DIRT, `y ${y}`);
      assert.equal(col(192), B.GRASS);
      for (let y = 193; y < WH; y++) assert.equal(col(y), B.AIR, `y ${y}`);
      assert.equal(c.surf[i], 192);
    }
  }
});

test('extreme sea levels with doubled height keep the invariants', () => {
  for (const sea of [64, 320]) {
    for (const [cx, cz] of [[0, 0], [5, 5], [-20, 9], [AX, AZ]]) checkInvariants(gen(cx, cz, custom({ sea, heightScale: 2 })), `sea ${sea} ${cx},${cz}`, sea);
  }
});

test('a chunk far from the origin generates', () => {
  checkInvariants(gen(125000, -125000), 'far');
});

test('each underground biome dresses its caves', () => {
  // Pinned: chunks of SEED's world where each marker occurs below the surface.
  const where = { [B.CAVE_CRYSTAL]: CRYSTAL_AT, [B.MOSS]: MOSS_AT };
  for (const id of [B.CAVE_CRYSTAL, B.MOSS]) {
    const [cx, cz] = where[id];
    const c = gen(cx, cz);
    let n = 0;
    for (let i = 0; i < 256; i++) for (let y = 1; y < c.surf[i] - 8; y++) if (c.cells[y * 256 + i] === id) n++;
    assert.ok(n > 0, `block ${id} under the surface in ${cx},${cz}`);
  }
});
// Found by searching chunks -12..11 around the origin (crystal, magma) and a humid area
// near (1800, -4000) for Mossy Hollows, which the dry land around the origin lacks.
const CRYSTAL_AT = [-11, 5], MOSS_AT = [114, -253], MAGMA_AT = [6, -2];

test('Ember Depths turn the rock around their caves to basalt and magma', () => {
  // Rock beside carved cave air below y 30: in Ember Depths nearly all of it is basalt or
  // magma; at the same depth outside them only pockets and chamber floors are.
  const T = new Terrain(SEED, STD);
  const stat = { in: [0, 0], out: [0, 0] };
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const [cx, cz] = [MAGMA_AT[0] + dx, MAGMA_AT[1] + dz];
    const c = gen(cx, cz), d = c.cells;
    for (let y = 9; y < 29; y++) for (let lz = 1; lz < 15; lz++) for (let lx = 1; lx < 15; lx++) {
      if (d[idx(lx, y, lz)] !== B.AIR) continue;
      const s = T.under(cx * 16 + lx, y, cz * 16 + lz) === UNDER.EMBER_DEPTHS ? stat.in : stat.out;
      for (const [ax, ay, az] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const b = d[idx(lx + ax, y + ay, lz + az)];
        if (!STONE_FAMILY[b] && b !== B.MAGMA) continue;
        s[0]++;
        if (b === B.BASALT || b === B.MAGMA) s[1]++;
      }
    }
  }
  const fin = stat.in[1] / stat.in[0], fout = stat.out[1] / stat.out[0];
  assert.ok(stat.in[0] > 200 && stat.out[0] > 200, `rock cells beside caves: ${stat.in[0]} in, ${stat.out[0]} out`);
  assert.ok(fin > 0.9, `basalt or magma beside Ember Depths caves ${fin.toFixed(3)}`);
  assert.ok(fout < 0.5, `basalt or magma beside other caves at that depth ${fout.toFixed(3)}`);
});

// A sky island: Standard seed 12345 has one over column (-5526, 5088), whose sample's island
// top is not at any lattice point of its chunk. ISLE_AREA is the middle of a large island.
const ISLE = [-5526, 5088], ISLE_AREA = [-2048, 3024];
test('sky islands are whole, also where the column is sampled directly', () => {
  const [ix, iz] = ISLE, T = new Terrain(SEED, STD);
  const pin = T.sample(ix, iz);
  assert.ok(pin.island, 'the pinned column has an island');
  const c = gen(ix >> 4, iz >> 4), ci = (iz & 15) * 16 + (ix & 15);
  assert.equal(c.surf[ci], pin.island.top);
  assert.equal(c.ground[ci], B.GRASS);
  checkInvariants(c, 'pinned island chunk');
  let cols = 0;
  const [ax, az] = [ISLE_AREA[0] >> 4, ISLE_AREA[1] >> 4];
  for (let cz = az - 3; cz <= az + 3; cz++) for (let cx = ax - 3; cx <= ax + 3; cx++) {
    const k = gen(cx, cz);
    checkInvariants(k, `island area ${cx},${cz}`);
    for (let i = 0; i < 256; i++) {
      const isl = T.sample(cx * 16 + (i & 15), cz * 16 + (i >> 4)).island;
      if (!isl) continue;
      cols++;
      // Islands where all four lattice corners have one are interpolated, so allow a block.
      assert.ok(Math.abs(k.surf[i] - isl.top) <= 1, `${cx},${cz} #${i}: surf ${k.surf[i]}, island top ${isl.top}`);
      let solid = 0;
      for (let y = isl.base; y <= isl.top; y++) if (k.cells[y * 256 + i] !== B.AIR) solid++;
      assert.ok(solid > 0, `${cx},${cz} #${i}: island ${isl.base}..${isl.top} is empty`);
    }
  }
  assert.ok(cols > 100, `${cols} island columns`);
});

test('a column generated in the worker equals the same column generated inline', async () => {
  const ores = [{ block: 200, count: 30, minY: 4, maxY: 40, size: 4 }];
  const settings = custom({ sea: 150, heightScale: 1.4 });
  const url = new URL('../../src/jobs-worker.js', import.meta.url).href;
  const shim = `
    import { parentPort } from 'node:worker_threads';
    globalThis.self = globalThis;
    self.postMessage = (m, transfer) => parentPort.postMessage(m, transfer);
    await import(${JSON.stringify(url)});
    parentPort.on('message', (data) => self.onmessage({ data }));
  `;
  const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(shim)));
  try {
    const reply = new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject); });
    w.postMessage({ type: 'init', seed: 4321, extraOres: ores, defs: blockDefsForMesher(), settings });
    w.postMessage({ type: 'gen', id: 7, cx: 3, cz: -2 });
    const r = await reply;
    assert.equal(r.id, 7);
    assert.equal(r.error, undefined);
    sameColumn({ ...r, blocks: ColumnStore.fromTransfer(r.blocks) }, generateColumn(4321, 3, -2, ores, settings), 'worker');
  } finally {
    await w.terminate();
  }
});

test('a column generates in under 40 ms on average', () => {
  const t0 = performance.now();
  for (let j = 0; j < 8; j++) for (let i = 0; i < 16; i++) generateColumn(SEED, AX + 20 + i, AZ + j, [], STD);
  const ms = (performance.now() - t0) / 128;
  console.log(`# mean column generation ${ms.toFixed(1)} ms`);
  assert.ok(ms < 40, `${ms.toFixed(1)} ms per column`);
});

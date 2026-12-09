import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generateColumn, oreY, scaleY } from '../../src/gen.js';
import { runJob, WorkerPool } from '../../src/workers.js';
import { Terrain, snowLine } from '../../src/terrain.js';
import { BIOME, UNDER } from '../../src/biomes.js';
import { B, EMIT, isWater, isLava, STONE_FAMILY } from '../../src/blocks.js';
import { World, LIT } from '../../src/world.js';
import { idx, NS, WH } from '../../src/consts.js';
import { ColumnStore } from '../../src/sections.js';
import { blockDefsForMesher } from '../../src/mesher.js';
import { Worker } from 'node:worker_threads';
import { ORES, GEM_TEMP } from '../../src/content.js';
import { normalizeGen } from '../../src/gensettings.js';
import { SURFACE_BIOME_KEYS } from '../../src/biomes.js';

const SEED = 12345;
const STD = { type: 'standard' };
const custom = (o) => ({ type: 'custom', ...o });
// Each ore's block ids, mapped back to their ORES row.
const ORE_OF = new Map();
for (const o of ORES) for (const k of [o.block, o.deep]) if (k) ORE_OF.set(B[k], o);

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
  for (const k of ['surf', 'land', 'ground', 'biome', 'grassTint', 'leafTint']) assert.deepEqual(a[k], b[k], `${label}: ${k}`);
}

test('scaleY and oreY', () => {
  assert.equal(scaleY(48, 192), 48);
  assert.equal(scaleY(48, 96), 24);
  assert.equal(scaleY(0, 64), 1);
  assert.equal(oreY(6, 192), 150);
  assert.equal(oreY(10, 96), 77);
});

// Mod ore rows hold heights for sea level 192 (mod API 1.3); a mod written for an older API
// has 144 added to its heights when it registers. These hashes were taken before that change,
// from the old heights 4..40, so older mods' ores stay exactly where they were.
// Column (0, 0) of seed 7 has no stone in the band; (3, 3) holds 15 ore blocks.
test('mod ore heights keep their place', () => {
  const ores = [{ block: 200, count: 8, minY: 148, maxY: 184, size: 5 }];
  for (const [cx, cz, want, n] of [[0, 0, '41510fce0fea2ceed2e372b17515e3fd0f206fbc', 0], [3, 3, 'a1b6495cabd661f731c3abe8f4b8613d1ec407fb', 15]]) {
    const c = gen(cx, cz, STD, ores, 7);
    assert.equal(c.cells.filter((v) => v === 200).length, n, `${cx},${cz} ore blocks`);
    assert.equal(createHash('sha1').update(Buffer.from(c.cells.buffer)).digest('hex'), want, `${cx},${cz}`);
  }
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
  const init = { seed: SEED, extraOres: [{ block: 200, count: 8, minY: 154, maxY: 184, size: 5 }], settings };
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
  for (const id of ORE_OF.keys()) assert.equal(count(none, id), 0, `ore ${id} with oreRichness 0`);
  const ratio = count(rich, B.COAL_ORE) / coal;
  assert.ok(ratio >= 2.4 && ratio <= 3.6, `coal ratio ${ratio.toFixed(2)}`);
});

test('ore is as common along chunk lines as inside chunks (veins turn back at the sides)', () => {
  // Cells per column ring: the outer ring (x or z is 0 or 15) against the ring just inside it.
  let edge = 0, edgeCols = 0, inner = 0, innerCols = 0;
  for (const c of area()) {
    for (let i = 0; i < 256; i++) {
      const lx = i & 15, lz = i >> 4, ring = Math.min(lx, lz, 15 - lx, 15 - lz);
      if (ring > 1) continue;
      let n = 0;
      for (let y = 1; y < 330; y++) if (ORE_OF.has(c.cells[y * 256 + i])) n++;
      if (ring === 0) { edge += n; edgeCols++; } else { inner += n; innerCols++; }
    }
  }
  const ratio = (edge / edgeCols) / (inner / innerCols);
  assert.ok(ratio > 0.85 && ratio < 1.25, `outer ring has ${ratio.toFixed(2)} times the ore of the next ring`);
});

test('oreRichness 0 also removes mod ores', () => {
  const ore = [{ block: 200, count: 8, minY: 154, maxY: 184, size: 5 }];
  let on = 0, off = 0;
  for (let cx = 0; cx < 4; cx++) {
    on += count([gen(AX + cx, AZ, custom({}), ore)], 200);
    off += count([gen(AX + cx, AZ, custom({ oreRichness: 0 }), ore)], 200);
  }
  assert.ok(on > 0, `${on} mod ore blocks at richness 1`);
  assert.equal(off, 0);
});

test('mod ores stay inside their scaled band', () => {
  const ore = [{ block: 200, count: 8, minY: 154, maxY: 184, size: 5 }];
  for (const sea of [192, 96]) {
    const lo = scaleY(154, sea), hi = scaleY(184, sea);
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

// ---------- ores (section 3, task 4) ----------
// 64 chunks spread 52 chunks apart: temperature changes over thousands of blocks.
const SPREAD = [];
for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) SPREAD.push([(i - 4) * 52 + 3, (j - 4) * 52 - 5]);

// Generates the spread with and without ores and checks every ore block against its row.
function oreSurvey(settings) {
  const s = normalizeGen(settings, SURFACE_BIOME_KEYS), sea = s.sea;
  const T = new Terrain(SEED, s);
  const counts = new Map(ORES.map((o) => [o.key, 0])), deep = new Map(ORES.map((o) => [o.key, 0]));
  const bad = [];
  for (const [cx, cz] of SPREAD) {
    const c = gen(cx, cz, settings), base = cells(generateColumn(SEED, cx, cz, [], { ...s, type: 'custom', oreRichness: 0 }).blocks);
    for (let y = 0; y < WH; y++) for (let i = 0; i < 256; i++) {
      const k = y * 256 + i, id = c.cells[k], o = ORE_OF.get(id);
      if (!o) {
        if (id !== base[k] && bad.length < 5) bad.push(`${cx},${cz} y ${y}: ${base[k]} became ${id} without an ore`);
        continue;
      }
      if (base[k] === id) continue;   // a block of the same kind generated as terrain (none today)
      counts.set(o.key, counts.get(o.key) + 1);
      const wx = cx * 16 + (i & 15), wz = cz * 16 + (i >> 4), was = base[k];
      // Gold rises higher only under Badlands columns.
      const top = o.badlands && c.biome[i] === BIOME.BADLANDS ? o.badlands.top : o.y[1];
      const lo = scaleY(o.y[0], sea) - 1, hi = scaleY(top, sea) + 1;
      const fail = (why) => { if (bad.length < 5) bad.push(`${o.key} at ${wx},${y},${wz}: ${why}`); };
      if (y < lo || y > hi) fail(`y outside ${lo}..${hi}`);
      if (o.where === 'ember') {
        if (T.under(wx, y, wz) !== UNDER.EMBER_DEPTHS) fail('outside Ember Depths');
        if (was !== B.BASALT && was !== B.MAGMA) fail(`replaced ${was}`);
      } else {
        if (!STONE_FAMILY[was]) fail(`replaced ${was}`);
        if ((id === B[o.deep]) !== (was === B.DEEPSTONE)) fail(`${id === B[o.deep] ? 'deep form' : 'stone form'} in ${was}`);
        if (id === B[o.deep]) deep.set(o.key, deep.get(o.key) + 1);
      }
      const temp = T.climate(wx, wz)[0];
      if (o.where === 'warm' && !(temp > GEM_TEMP)) fail(`temp ${temp.toFixed(2)}`);
      if (o.where === 'cold' && !(temp < -GEM_TEMP)) fail(`temp ${temp.toFixed(2)}`);
      if (o.where === 'temperate' && !(temp >= -GEM_TEMP && temp <= GEM_TEMP)) fail(`temp ${temp.toFixed(2)}`);
    }
  }
  return { counts, deep, bad };
}

for (const [label, settings] of [['Standard', STD], ['sea 64', custom({ sea: 64 })], ['sea 320', custom({ sea: 320 })]]) {
  test(`every ore occurs in its scaled band, only in rock, deep forms exactly in Deepstone (${label})`, () => {
    const { counts, deep, bad } = oreSurvey(settings);
    assert.deepEqual(bad, []);
    for (const o of ORES) assert.ok(counts.get(o.key) > 0, `${label}: no ${o.key} in 64 chunks (${[...counts].join(' ')})`);
    // Deep forms of the ores whose band reaches the Deepstone layer.
    for (const k of ['COAL', 'IRON', 'GOLD', 'RUBY', 'SKYGLASS']) assert.ok(deep.get(k) > 0, `${label}: no deep ${k}`);
  });
}

// A Badlands border: chunks around (52, -52) of SEED's world are part Badlands, part not.
const BADLANDS_AT = [52, -52];
test('gold above its normal band lies only under Badlands columns, also across chunk lines', () => {
  const gold = ORES.find((o) => o.key === 'GOLD'), normalTop = scaleY(gold.y[1], 192);
  const ids = new Set([B.GOLD_ORE, B.DEEP_GOLD_ORE]);
  let high = 0, badCols = 0, otherCols = 0, mixed = 0;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const c = gen(BADLANDS_AT[0] + dx, BADLANDS_AT[1] + dz);
    let nb = 0;
    for (let i = 0; i < 256; i++) {
      const bad = c.biome[i] === BIOME.BADLANDS;
      if (bad) { badCols++; nb++; } else otherCols++;
      for (let y = normalTop + 2; y < WH; y++) {
        if (!ids.has(c.cells[y * 256 + i])) continue;
        high++;
        assert.ok(bad, `gold at y ${y} under ${c.biome[i]} in ${c.cx},${c.cz} #${i}`);
      }
    }
    if (nb > 0 && nb < 256) mixed++;
  }
  assert.ok(badCols > 1000 && otherCols > 1000 && mixed >= 3, `${badCols} Badlands columns, ${otherCols} others, ${mixed} mixed chunks`);
  assert.ok(high > 0, 'high gold under Badlands');
});

test('mod ores do not move the vanilla ores', () => {
  const ores = [{ block: 200, count: 30, minY: 4, maxY: 344, size: 8 }];
  for (const [cx, cz] of [[AX, AZ], [AX + 3, AZ - 2], [-40, 17]]) {
    const plain = gen(cx, cz), modded = gen(cx, cz, STD, ores);
    let mod = 0;
    for (let k = 0; k < plain.cells.length; k++) {
      const a = plain.cells[k], b = modded.cells[k];
      if (b === 200) { mod++; assert.ok(STONE_FAMILY[a], `mod ore replaced ${a}`); continue; }
      if (a !== b) assert.fail(`${cx},${cz} cell ${k}: ${a} became ${b}`);
    }
    assert.ok(mod > 0, 'the mod ore appears');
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

test('lava fills Ember Depths cave air at or below the scaled level, and nowhere else', () => {
  for (const [settings, sea] of [[STD, 192], [custom({ sea: 64 }), 64], [custom({ sea: 320 }), 320]]) {
    const T = new Terrain(SEED, normalizeGen(settings, SURFACE_BIOME_KEYS));
    const yLava = scaleY(14, sea);
    let lava = 0, emberAir = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const [cx, cz] = [MAGMA_AT[0] + dx, MAGMA_AT[1] + dz];
      const c = gen(cx, cz, settings), d = c.cells;
      for (let y = 1; y < WH; y++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
        const b = d[idx(lx, y, lz)];
        if (b === B.LAVA) {
          lava++;
          assert.ok(y <= yLava, `sea ${sea}: lava at y ${y} above ${yLava}`);
          assert.equal(T.under(cx * 16 + lx, y, cz * 16 + lz), UNDER.EMBER_DEPTHS, `sea ${sea}: lava outside Ember Depths`);
        } else assert.ok(!isLava(b), `sea ${sea}: flowing lava generated`);
        if (b === B.AIR && y <= yLava && y < c.surf[lz * 16 + lx] - 8 && T.under(cx * 16 + lx, y, cz * 16 + lz) === UNDER.EMBER_DEPTHS) emberAir++;
      }
    }
    assert.ok(lava > 100, `sea ${sea}: ${lava} lava cells`);
    assert.equal(emberAir, 0, `sea ${sea}: air left in Ember Depths caves below the lava level`);
  }
});

test('near spawn, lava lies only under Ember Depths and Emberstone ore still forms there', () => {
  // The 8 x 8 area around spawn: lava only under Ember Depths; Emberstone ore sits in basalt and
  // magma there, never where lava is (ore veins only replace rock).
  let lava = 0, ember = 0;
  const T = new Terrain(SEED, STD), yLava = scaleY(14, 192);
  for (const c of area()) {
    for (let y = 1; y < 64; y++) for (let i = 0; i < 256; i++) {
      const b = c.cells[y * 256 + i];
      if (b === B.LAVA) {
        lava++;
        assert.equal(T.under(c.cx * 16 + (i & 15), y, c.cz * 16 + (i >> 4)), UNDER.EMBER_DEPTHS);
      }
      if (b === B.EMBERSTONE_ORE) ember++;
    }
  }
  assert.ok(lava > 0, `${lava} lava cells near spawn`);
  assert.ok(ember > 0, `${ember} Emberstone ore cells near spawn`);
  // Enough to find: 4-8 blocks per chunk, in most chunks (all 64 have Ember Depths below).
  const per = area().map((c) => c.cells.subarray(0, 64 * 256).reduce((n, b) => n + (b === B.EMBERSTONE_ORE), 0));
  const mean = per.reduce((a, b) => a + b, 0) / per.length, found = per.filter((n) => n > 0).length / per.length;
  assert.ok(mean >= 4 && mean <= 9, `${mean.toFixed(2)} Emberstone ore per chunk`);
  assert.ok(found >= 0.7, `Emberstone in ${Math.round(found * 100)}% of chunks`);
});

test('generated lava is at rest: a lit chunk queues no fluid updates and ticking changes nothing', () => {
  const w = new World(SEED, {}, STD);
  const c = w.ensure(MAGMA_AT[0], MAGMA_AT[1], LIT);
  let lava = 0;
  for (let y = 1; y < 40; y++) for (let i = 0; i < 256; i++) if (c.blocks.get(y * 256 + i) === B.LAVA) lava++;
  assert.ok(lava > 0, 'the chunk has lava');
  assert.equal(w.lavaQueue.size, 0);
  assert.equal(w.waterQueue.size, 0);
  const before = Uint16Array.from({ length: 40 * 256 }, (_, i) => c.blocks.get(i));
  for (let i = 0; i < 40; i++) w.tick(0.25);
  const after = Uint16Array.from({ length: 40 * 256 }, (_, i) => c.blocks.get(i));
  assert.ok(Buffer.from(before.buffer).equals(Buffer.from(after.buffer)));
  // Lava lights the cave air above it when the chunk is first lit.
  let lit = 0;
  for (let y = 2; y < 40; y++) for (let i = 0; i < 256; i++) {
    if (c.blocks.get(y * 256 + i) !== B.LAVA || c.blocks.get((y + 1) * 256 + i) !== B.AIR) continue;
    assert.equal(c.lights.get((y + 1) * 256 + i) & 15, 14);
    lit++;
  }
  assert.ok(lit > 0);
});

// About 2% of generated lava sources touch ordinary cave air at the edge of Ember Depths. That is
// intended: they rest until something changes beside them, then spill. Seed 12345 has one at
// (7, 14, 17), with open air to its west.
test('generated lava beside open cave air stays put until a neighbouring block changes, then flows', () => {
  const w = new World(SEED, {}, STD);
  w.ensure(0, 1, LIT);
  const [x, y, z] = [7, 14, 17];
  assert.equal(w.getBlock(x, y, z), B.LAVA);
  assert.equal(w.getBlock(x - 1, y, z), B.AIR, 'open air beside the lava');
  assert.equal(w.lavaQueue.size, 0);
  for (let i = 0; i < 20; i++) w.tick(0.25);
  assert.equal(w.getBlock(x - 1, y, z), B.AIR, 'at rest without a block update');
  // A block beside the lava changes: the player mines the basalt above it.
  assert.equal(w.getBlock(x, y + 1, z), B.BASALT);
  w.setBlock(x, y + 1, z, B.AIR);
  for (let i = 0; i < 8; i++) w.tick(0.25);
  assert.ok(isLava(w.getBlock(x - 1, y, z)), 'the lava spills into the open air');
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

test('land is the ground under sky islands and the surface everywhere else', () => {
  const T = new Terrain(SEED, STD);
  const [ax, az] = [ISLE_AREA[0] >> 4, ISLE_AREA[1] >> 4];
  let under = 0;
  for (const [cx, cz] of [[ax, az], [ax + 1, az], [ISLE[0] >> 4, ISLE[1] >> 4], [AX, AZ]]) {
    const k = gen(cx, cz);
    assert.ok(k.land instanceof Int16Array && k.land.length === 256);
    for (let i = 0; i < 256; i++) {
      const isl = T.sample(cx * 16 + (i & 15), cz * 16 + (i >> 4)).island;
      if (!isl || k.surf[i] < isl.base) { assert.equal(k.land[i], k.surf[i], `${cx},${cz} #${i}: land of a column without an island`); continue; }
      under++;
      // Down from the island's top through its body, then the land is the first ground below.
      const solid = (y) => { const c = k.cells[y * 256 + i]; return c !== B.AIR && !isWater(c); };
      let bottom = k.surf[i];
      while (bottom > 1 && solid(bottom - 1)) bottom--;
      const y = k.land[i];
      assert.ok(y < bottom && y <= isl.base, `${cx},${cz} #${i}: land ${y} under the island (bottom ${bottom}, base ${isl.base})`);
      assert.ok(solid(y), `${cx},${cz} #${i}: land ${y} is ground`);
      for (let a = y + 1; a < bottom; a++) assert.ok(!solid(a), `${cx},${cz} #${i}: ground at ${a} above land ${y}`);
    }
  }
  assert.ok(under > 100, `${under} columns under an island`);
});

test('a column generated in the worker equals the same column generated inline', async () => {
  const ores = [{ block: 200, count: 30, minY: 148, maxY: 184, size: 4 }];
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

// ---------- tuning checks ----------

test('generated light sources light the cave air beside them when a chunk is first lit', () => {
  const w = new World(SEED, {}, STD);
  for (const [[cx, cz], id] of [[CRYSTAL_AT, B.CAVE_CRYSTAL], [MAGMA_AT, B.MAGMA]]) {
    const c = w.ensure(cx, cz, LIT);
    let checked = 0;
    for (let y = 2; y < WH - 2 && checked < 50; y++) for (let lz = 1; lz < 15; lz++) for (let lx = 1; lx < 15; lx++) {
      if (c.blocks.get(idx(lx, y, lz)) !== id) continue;
      for (const [ax, ay, az] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const j = idx(lx + ax, y + ay, lz + az);
        if (c.blocks.get(j) !== B.AIR) continue;
        checked++;
        assert.ok((c.lights.get(j) & 15) >= EMIT[id] - 1, `air beside ${id} at ${lx},${y},${lz} has block light ${c.lights.get(j) & 15}`);
      }
    }
    assert.ok(checked > 0, `no air beside block ${id} in ${cx},${cz}`);
  }
});

// The first Ashlands sample of SEED's world on a 64-block grid, scanning out from the origin.
function findBiome(T, b, ok = () => true) {
  for (let r = 0; r < 64; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    const s = T.sample(i * 64, j * 64);
    if (s.biome === b && ok(s)) return [i * 64, j * 64];
  }
  return null;
}

test('surface blocks fray across biome borders by at most 3 blocks; heights are unchanged by it', () => {
  const T = new Terrain(SEED, STD);
  const p = findBiome(T, BIOME.ASHLANDS);
  assert.ok(p, 'ashlands in the world');
  // Walk east to the border and take the chunks around it.
  let x = p[0];
  while (T.biomeAt(x, p[1]) === BIOME.ASHLANDS) x++;
  let frayed = 0, inside = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const cx = (x >> 4) + dx, cz = (p[1] >> 4) + dz, c = gen(cx, cz);
    for (let i = 0; i < 256; i++) {
      const wx = cx * 16 + (i & 15), wz = cz * 16 + (i >> 4);
      const ashy = c.ground[i] === B.ASH || c.ground[i] === B.BLACK_SAND;
      if (c.biome[i] === BIOME.ASHLANDS) { if (!ashy && c.ground[i] !== B.BASALT && c.ground[i] !== B.MAGMA) inside++; continue; }
      if (!ashy) continue;
      frayed++;
      let near = false;
      for (let oz = -3; oz <= 3 && !near; oz++) for (let ox = -3; ox <= 3 && !near; ox++) near = T.biomeAt(wx + ox, wz + oz) === BIOME.ASHLANDS;
      assert.ok(near, `ash at ${wx},${wz} more than 3 blocks from Ashlands`);
    }
  }
  assert.ok(frayed > 0 && inside > 0, `${frayed} ash columns outside Ashlands, ${inside} other columns inside`);
});

test('Ashlands basalt columns are sparse and stand in clusters', () => {
  const T = new Terrain(SEED, STD);
  const p = findBiome(T, BIOME.ASHLANDS);
  const pillars = new Set();
  let cols = 0;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const cx = (p[0] >> 4) + dx, cz = (p[1] >> 4) + dz, c = gen(cx, cz);
    for (let i = 0; i < 256; i++) {
      if (c.biome[i] !== BIOME.ASHLANDS || c.surf[i] < 192) continue;
      cols++;
      if (c.ground[i] === B.BASALT) pillars.add((cx * 16 + (i & 15)) + ',' + (cz * 16 + (i >> 4)));
    }
  }
  assert.ok(cols > 1000, `${cols} Ashlands columns`);
  assert.ok(pillars.size > 0 && pillars.size / cols <= 0.025, `basalt columns on ${(100 * pillars.size / cols).toFixed(2)}% of Ashlands`);
  let clustered = 0;
  for (const k of pillars) {
    const [px, pz] = k.split(',').map(Number);
    let n = 0;
    for (let oz = -3; oz <= 3; oz++) for (let ox = -3; ox <= 3; ox++) if ((ox || oz) && pillars.has((px + ox) + ',' + (pz + oz))) n++;
    if (n >= 2) clustered++;
  }
  assert.ok(clustered / pillars.size >= 0.6, `${clustered} of ${pillars.size} basalt columns have two others within 3 blocks`);
});

test('the height is used: high land, deep caves and sky islands well above the ground (Standard)', () => {
  const T = new Terrain(SEED, STD);
  // Over the 8192 x 8192 sample area: at least 3% of land columns above y 300.
  let land = 0, high = 0;
  for (let z = -4096; z < 4096; z += 32) for (let x = -4096; x < 4096; x += 32) {
    const h = T.sample(x, z).height;
    if (h < 192) continue;
    land++;
    if (h > 300) high++;
  }
  assert.ok(high / land >= 0.03, `${(100 * high / land).toFixed(2)}% of land above y 300`);
  // Caves below y 48: carved air in the deepstone of the area around the spawn.
  let deep = 0;
  for (const c of area()) for (let i = 0; i < 256; i++) for (let y = 9; y < 48; y++) if (c.cells[y * 256 + i] === B.AIR) deep++;
  assert.ok(deep > 500, `${deep} cave cells below y 48`);
  // Sky islands: the lowest island block is at least 40 above the ground under it.
  const [ax, az] = [ISLE_AREA[0] >> 4, ISLE_AREA[1] >> 4];
  let isles = 0;
  for (let cz = az - 2; cz <= az + 2; cz++) for (let cx = ax - 2; cx <= ax + 2; cx++) {
    const k = gen(cx, cz);
    for (let i = 0; i < 256; i++) {
      const s = T.sample(cx * 16 + (i & 15), cz * 16 + (i >> 4));
      if (!s.island) continue;
      let y = k.surf[i];
      while (y > 0 && k.cells[y * 256 + i] !== B.AIR) y--;  // down through the island
      const gap = y;
      while (y > 0 && k.cells[y * 256 + i] === B.AIR) y--;  // down through the air under it
      if (y === 0) continue;
      isles++;
      assert.ok(gap - y >= 39, `island over ${cx * 16 + (i & 15)},${cz * 16 + (i >> 4)}: ${gap - y} air cells under it`);
    }
  }
  assert.ok(isles > 100, `${isles} island columns`);
});

test('weather agrees with the ground: snow falls where the generator put snow, rain on green mountain slopes', () => {
  const T = new Terrain(SEED, STD);
  // Mountains low and warm enough to be green, so the area has both snowy and green slopes.
  const p = findBiome(T, BIOME.MOUNTAINS, (s) => s.height < 192 + 95 && s.height < snowLine(192, s.temp) - 15);
  assert.ok(p, 'green mountains in the world');
  let snowy = 0, snowAgree = 0, green = 0, rainAgree = 0;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const cx = (p[0] >> 4) + dx, cz = (p[1] >> 4) + dz, c = gen(cx, cz);
    for (let i = 0; i < 256; i++) {
      const w = T.precipitation(cx * 16 + (i & 15), cz * 16 + (i >> 4));
      if (c.ground[i] === B.SNOW || c.ground[i] === B.SNOW_BLOCK) { snowy++; if (w === 'snow') snowAgree++; }
      if (c.ground[i] === B.GRASS && c.biome[i] === BIOME.MOUNTAINS) { green++; if (w === 'rain') rainAgree++; }
    }
  }
  assert.ok(snowy > 100 && green > 100, `${snowy} snowy and ${green} green mountain columns`);
  assert.ok(snowAgree / snowy >= 0.97, `snow falls on ${snowAgree} of ${snowy} snowy columns`);
  assert.ok(rainAgree / green >= 0.9, `rain falls on ${rainAgree} of ${green} green mountain columns`);
});

test('a mod ore with a deep form (1.4) takes it where it replaces Deepstone', () => {
  const row = { block: B.GLASS, count: 64, minY: 1, maxY: 300, size: 12 };
  let deepSeen = 0, plainSeen = 0;
  for (const [cx, cz] of [[AX, AZ], [AX + 3, AZ + 1]]) {
    const none = gen(cx, cz).cells, plain = gen(cx, cz, STD, [row]).cells, deep = gen(cx, cz, STD, [{ ...row, deep: B.LAMP }]).cells;
    for (let i = 0; i < none.length; i++) {
      if (plain[i] === none[i]) { assert.equal(deep[i], none[i], `cell ${i}: no vein, no change`); continue; }
      assert.equal(plain[i], B.GLASS);
      if (none[i] === B.DEEPSTONE) { assert.equal(deep[i], B.LAMP, `cell ${i}`); deepSeen++; } else { assert.equal(deep[i], B.GLASS, `cell ${i}`); plainSeen++; }
    }
  }
  assert.ok(deepSeen > 0 && plainSeen > 0, `${deepSeen} deep, ${plainSeen} plain`);
});

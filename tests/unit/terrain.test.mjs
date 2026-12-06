import test from 'node:test';
import assert from 'node:assert/strict';
import { Terrain, snowLine } from '../../src/terrain.js';
import { BIOME, BIOMES, BIOME_KEYS, UNDER } from '../../src/biomes.js';
import { normalizeGen } from '../../src/gensettings.js';
import { mulberry32 } from '../../src/noise.js';
import { WH } from '../../src/consts.js';
import { readFileSync } from 'node:fs';

const SEED = 12345;
const OCEANS = new Set([BIOME.OCEAN, BIOME.DEEP_OCEAN, BIOME.WARM_REEF, BIOME.FROZEN_OCEAN]);
const make = (input, seed = SEED) => new Terrain(seed, normalizeGen(input, BIOME_KEYS));

// The sample area: an 8192 x 8192 square centred on the origin, step 16.
const HALF = 4096, STEP = 16, N = (2 * HALF) / STEP;
function scan(t) {
  const height = new Float32Array(N * N), biome = new Uint8Array(N * N);
  const river = new Float32Array(N * N), island = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const s = t.sample(-HALF + i * STEP, -HALF + j * STEP);
    const k = j * N + i;
    height[k] = s.height; biome[k] = s.biome; river[k] = s.river; island[k] = s.island ? 1 : 0;
  }
  return { height, biome, river, island };
}
const cache = new Map();
function area(type, input = { type }) {
  if (!cache.has(type)) cache.set(type, scan(make(input)));
  return cache.get(type);
}
function counts(biome) {
  const c = new Array(31).fill(0);
  for (const b of biome) c[b]++;
  return c;
}
const oceanShare = (biome) => { let o = 0; for (const b of biome) if (OCEANS.has(b)) o++; return o / biome.length; };
function landHeights(a, sea = 192) {
  const out = [];
  for (let k = 0; k < a.height.length; k++) if (a.height[k] >= sea) out.push(a.height[k]);
  return out.sort((x, y) => x - y);
}
function meanRun(biome) {
  let runs = 0, total = 0;
  for (let l = 0; l < 50; l++) {
    const j = Math.floor((l + 0.5) * N / 50);
    let prev = -1;
    for (let i = 0; i < N; i++) { const b = biome[j * N + i]; if (b !== prev) runs++; prev = b; total++; }
  }
  return total / runs;
}
const sameSample = (a, b) => a.height === b.height && a.biome === b.biome && a.temp === b.temp && a.hum === b.hum &&
  a.river === b.river && a.amp === b.amp && JSON.stringify(a.island) === JSON.stringify(b.island);

test('terrain: deterministic for a seed; another seed differs', () => {
  const a = make({ type: 'standard' }), b = make({ type: 'standard' }), c = make({ type: 'standard' }, 999);
  const rnd = mulberry32(7);
  let differ = 0, heightDiffer = 0, biomeDiffer = 0;
  for (let i = 0; i < 500; i++) {
    const x = Math.floor((rnd() - 0.5) * 20000), z = Math.floor((rnd() - 0.5) * 20000);
    const sa = a.sample(x, z);
    assert.ok(sa.temp >= -1 && sa.temp <= 1 && sa.hum >= -1 && sa.hum <= 1, `climate ${sa.temp}, ${sa.hum}`);
    assert.ok(sa.river >= 0 && sa.river <= 1 && sa.amp >= 0 && Number.isFinite(sa.height), JSON.stringify(sa));
    assert.ok(sa.biome >= 0 && sa.biome < 31 && Number.isInteger(sa.biome));
    assert.ok(sameSample(sa, b.sample(x, z)), `sample differs at ${x},${z}`);
    assert.deepEqual(a.tint(x, z), b.tint(x, z));
    const sc = c.sample(x, z);
    if (!sameSample(sa, sc)) differ++;
    if (sa.height !== sc.height) heightDiffer++;
    if (sa.biome !== sc.biome) biomeDiffer++;
  }
  assert.ok(differ > 450, `only ${differ}/500 differ between seeds`);
  assert.ok(heightDiffer > 450, `only ${heightDiffer}/500 heights differ between seeds`);
  assert.ok(biomeDiffer > 250, `only ${biomeDiffer}/500 biomes differ between seeds`);
});

test('terrain: Standard has all 31 biomes in sensible shares', () => {
  const a = area('standard');
  const c = counts(a.biome), n = a.biome.length;
  const missing = c.map((v, i) => (v ? null : BIOME_KEYS[i])).filter(Boolean);
  assert.deepEqual(missing, [], 'biomes missing');
  for (let b = 0; b < 31; b++) {
    if (OCEANS.has(b)) continue;
    assert.ok(c[b] / n <= 0.2, `${BIOME_KEYS[b]} is ${(100 * c[b] / n).toFixed(2)}%`);
    assert.ok(c[b] / n >= 0.0015, `${BIOME_KEYS[b]} is only ${(100 * c[b] / n).toFixed(3)}%`);
  }
  const o = oceanShare(a.biome);
  assert.ok(o >= 0.2 && o <= 0.45, `ocean kinds ${(100 * o).toFixed(1)}%`);
});

test('terrain: Standard heights', () => {
  const a = area('standard');
  let max = -Infinity, min = Infinity;
  for (const h of a.height) { if (h > max) max = h; if (h < min) min = h; }
  assert.ok(max >= 380 && max <= 470, `max height ${max}`);
  assert.ok(min >= 40, `min height ${min}`);
  const land = landHeights(a);
  const high = land.filter((h) => h > 192 + 85).length;
  assert.ok(high / land.length >= 0.05, `only ${(100 * high / land.length).toFixed(1)}% of land above sea + 85`);
});

test('terrain: height is continuous, near and far', () => {
  const t = make({ type: 'standard' });
  const rnd = mulberry32(99);
  let worst = 0;
  for (let i = 0; i < 20000; i++) {
    const r = i % 4 === 0 ? 2000000 : i % 4 === 1 ? 100000 : 6000;
    const x = Math.floor((rnd() * 2 - 1) * r), z = Math.floor((rnd() * 2 - 1) * r);
    const d = Math.abs(t.sample(x + 1, z).height - t.sample(x, z).height);
    if (d > worst) worst = d;
    assert.ok(d <= 6, `height jumps ${d.toFixed(2)} at ${x},${z}`);
  }
  assert.ok(worst > 0);
});

test('terrain: rivers exist and are under water', () => {
  const a = area('standard');
  let rivers = 0;
  for (let k = 0; k < a.biome.length; k++) {
    if (a.biome[k] !== BIOME.RIVER) continue;
    rivers++;
    assert.ok(a.height[k] < 192, `river at height ${a.height[k]}`);
  }
  assert.ok(rivers / a.biome.length >= 0.005, `rivers ${(100 * rivers / a.biome.length).toFixed(2)}%`);
});

test('terrain: Large Biomes makes wider biomes', () => {
  const r = meanRun(area('large_biomes').biome) / meanRun(area('standard').biome);
  assert.ok(r >= 1.6 && r <= 2.4, `run length ratio ${r.toFixed(2)}`);
});

test('terrain: Towering is taller but stays under the cap', () => {
  const s = landHeights(area('standard')), t = landHeights(area('towering'));
  const p95 = (v) => v[Math.floor(0.95 * (v.length - 1))];
  assert.ok(p95(t) >= p95(s) + 60, `towering p95 ${p95(t).toFixed(1)} vs standard ${p95(s).toFixed(1)}`);
  assert.ok(t[t.length - 1] <= WH - 40, `towering max ${t[t.length - 1]}`);
});

test('terrain: Archipelago is mostly sea with land', () => {
  const a = area('archipelago');
  const o = oceanShare(a.biome);
  assert.ok(o >= 0.7 && o <= 0.92, `ocean kinds ${(100 * o).toFixed(1)}%`);
  assert.ok(landHeights(a).length > 0, 'no land');
});

test('terrain: Flat', () => {
  const t = make({ type: 'flat' });
  for (let z = -HALF; z < HALF; z += 64) for (let x = -HALF; x < HALF; x += 64) {
    const s = t.sample(x, z);
    assert.deepEqual({ height: s.height, biome: s.biome, river: s.river, island: s.island },
      { height: 192, biome: BIOME.PLAINS, river: 0, island: null });
  }
});

test('terrain: Single Biome desert is all desert', () => {
  const t = make({ type: 'single_biome', biomes: ['desert'] });
  for (let z = -HALF; z < HALF; z += 32) for (let x = -HALF; x < HALF; x += 32) {
    const s = t.sample(x, z);
    assert.equal(s.biome, BIOME.DESERT, `${BIOME_KEYS[s.biome]} at ${x},${z}`);
    assert.ok(s.height >= 192, `desert below sea at ${x},${z}`);
  }
});

test('terrain: Single Biome deep ocean is all deep ocean, floor under the sea', () => {
  const t = make({ type: 'single_biome', biomes: ['deep_ocean'] });
  for (let z = -HALF; z < HALF; z += 64) for (let x = -HALF; x < HALF; x += 64) {
    const s = t.sample(x, z);
    assert.equal(s.biome, BIOME.DEEP_OCEAN);
    assert.ok(s.height < 192 && s.height >= 1, `floor ${s.height} at ${x},${z}`);
  }
  const [x, z] = t.findSpawn();
  assert.ok(Number.isFinite(x) && Number.isFinite(z));
});

test('terrain: Custom allowed biomes', () => {
  const t = make({ type: 'custom', biomes: ['taiga', 'ocean'] });
  const seen = new Set();
  for (let z = -HALF; z < HALF; z += 32) for (let x = -HALF; x < HALF; x += 32) seen.add(t.sample(x, z).biome);
  assert.deepEqual([...seen].sort((a, b) => a - b), [BIOME.OCEAN, BIOME.TAIGA]);
});

test('terrain: extreme sea levels with doubled height', () => {
  for (const sea of [64, 320]) {
    const t = make({ type: 'custom', sea, heightScale: 2 });
    assert.equal(t.sea, sea);
    for (let z = -HALF; z < HALF; z += 32) for (let x = -HALF; x < HALF; x += 32) {
      const h = t.sample(x, z).height;
      assert.ok(h >= 1 && h <= WH - 40, `sea ${sea}: height ${h} at ${x},${z}`);
    }
    const [x, z] = t.findSpawn();
    assert.ok(Number.isFinite(x) && Number.isFinite(z), `sea ${sea} spawn`);
  }
});

test('terrain: sky islands', () => {
  const a = area('standard');
  let islands = 0;
  for (let k = 0; k < a.biome.length; k++) if (a.island[k]) { islands++; assert.equal(a.biome[k], BIOME.SKYREACH); }
  assert.ok(islands > 0);
  const t = make({ type: 'custom', skyIslands: false });
  for (let z = -HALF; z < HALF; z += 16) for (let x = -HALF; x < HALF; x += 16) {
    const s = t.sample(x, z);
    assert.notEqual(s.biome, BIOME.SKYREACH);
    assert.equal(s.island, null);
  }
});

test('terrain: island ranges sit above the ground and under the cap', () => {
  const t = make({ type: 'standard' });
  let n = 0;
  for (let z = -HALF; z < HALF; z += 16) for (let x = -HALF; x < HALF; x += 16) {
    const s = t.sample(x, z);
    if (!s.island) continue;
    n++;
    assert.ok(s.island.base < s.island.top && s.island.top <= WH - 17, JSON.stringify(s.island));
    assert.ok(s.island.base >= s.height + 40, `island ${s.island.base} over ground ${s.height}`);
  }
  assert.ok(n > 0);
});

test('terrain: findSpawn', () => {
  const t = make({ type: 'standard' });
  const [x, z] = t.findSpawn();
  const s = t.sample(x, z);
  assert.ok(BIOMES[s.biome].spawnable, BIOME_KEYS[s.biome]);
  assert.ok(s.height >= 192 + 2 && s.height <= 192 + 40, `spawn height ${s.height}`);
  assert.equal(s.river, 0);
});

test('terrain: tint', () => {
  const pack = ([r, g, b]) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  for (const key of ['desert', 'forest', 'swamp']) {
    const t = make({ type: 'single_biome', biomes: [key] });
    const b = BIOME[key === 'forest' ? 'FOREST' : key.toUpperCase()];
    assert.deepEqual(t.tint(200, -200), { grass: pack(BIOMES[b].grass), leaf: pack(BIOMES[b].leaf) });
  }
  const t = make({ type: 'standard' });
  const rnd = mulberry32(3);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const x = Math.floor((rnd() - 0.5) * 8000), z = Math.floor((rnd() - 0.5) * 8000);
    const { grass, leaf } = t.tint(x, z);
    for (const v of [grass, leaf]) assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffff, `tint ${v}`);
    seen.add(grass);
  }
  assert.ok(seen.size > 20, 'tints should vary and blend');
});

test('terrain: underground biomes', () => {
  const t = make({ type: 'standard' });
  const c = [0, 0, 0, 0];
  for (let z = -HALF; z < HALF; z += 64) for (let x = -HALF; x < HALF; x += 64) {
    for (let y = 2; y < 190; y += 6) c[t.under(x, y, z)]++;
  }
  const total = c.reduce((a, b) => a + b, 0);
  assert.ok(c[UNDER.CRYSTAL_CAVERNS] > 0 && c[UNDER.MOSSY_HOLLOWS] > 0 && c[UNDER.EMBER_DEPTHS] > 0, JSON.stringify(c));
  assert.ok(c[UNDER.NONE] / total > 0.5, JSON.stringify(c));
  // Ember Depths only near the bottom (scaled y under about 30).
  for (let z = -HALF; z < HALF; z += 128) for (let x = -HALF; x < HALF; x += 128) {
    for (let y = 40; y < 190; y += 10) assert.notEqual(t.under(x, y, z), UNDER.EMBER_DEPTHS);
  }
  const deep = make({ type: 'custom', sea: 320 });
  let e = 0;
  for (let z = -HALF; z < HALF; z += 64) for (let x = -HALF; x < HALF; x += 64) if (deep.under(x, 40, z) === UNDER.EMBER_DEPTHS) e++;
  assert.ok(e > 0, 'ember depths scale with sea level');
});

test('terrain: results do not depend on call order or caches', () => {
  const rnd = mulberry32(21);
  const pts = Array.from({ length: 300 }, () => [Math.floor((rnd() - 0.5) * 30000), Math.floor((rnd() - 0.5) * 30000), Math.floor(rnd() * 200)]);
  const warm = make({ type: 'standard' });
  const first = pts.map(([x, z, y]) => [warm.sample(x, z), warm.tint(x, z), warm.under(x, y, z)]);
  // warm the caches further, out of order
  for (const [x, z, y] of pts) { warm.tint(z, x); warm.under(x + 1, y, z); }
  const fresh = make({ type: 'standard' });
  for (let i = pts.length - 1; i >= 0; i--) {
    const [x, z, y] = pts[i];
    assert.deepEqual([fresh.under(x, y, z), fresh.tint(x, z), fresh.sample(x, z)], [first[i][2], first[i][1], first[i][0]]);
    assert.deepEqual(warm.sample(x, z), first[i][0]);
    assert.deepEqual(warm.tint(x, z), first[i][1]);
    assert.equal(warm.under(x, y, z), first[i][2]);
  }
});

test('terrain: neighbouring columns differ by at most 8 in every world type and at the custom limits', () => {
  const configs = [{ type: 'standard' }, { type: 'large_biomes' }, { type: 'towering' }, { type: 'archipelago' },
    { type: 'single_biome', biomes: ['desert'] }, { type: 'single_biome', biomes: ['deep_ocean'] },
    { type: 'custom', biomeSize: 0.25 }, { type: 'custom', biomeSize: 4 }, { type: 'custom', heightScale: 2 },
    { type: 'custom', sea: 64, heightScale: 2 }, { type: 'custom', sea: 320, heightScale: 2 },
    { type: 'custom', heightScale: 2, roughness: 2, biomeSize: 0.25 }];
  for (const cfg of configs) {
    const t = make(cfg);
    const rnd = mulberry32(17);
    for (let i = 0; i < 3000; i++) {
      const x = Math.floor((rnd() * 2 - 1) * 200000), z = Math.floor((rnd() * 2 - 1) * 200000);
      const h = t.sample(x, z).height;
      const d = Math.max(Math.abs(t.sample(x + 1, z).height - h), Math.abs(t.sample(x, z + 1).height - h));
      assert.ok(d <= 8, `${JSON.stringify(cfg)}: step ${d.toFixed(2)} at ${x},${z}`);
    }
  }
});

test('terrain: generation maths uses only exactly specified Math functions', () => {
  // exp, log, pow, trig and friends may differ in the last bit between engines; sqrt,
  // floor, abs, min, max, round, imul, fround, sign and trunc are exact.
  const NAMES = 'exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|random';
  const banned = new RegExp(`Math\\s*(\\.\\s*|\\[\\s*['"\`])(${NAMES})\\b`);
  const bannedName = new RegExp(`^(${NAMES})$`);
  for (const f of ['terrain.js', 'noise.js', 'gen.js', 'features.js']) {
    const src = readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
    const m = src.match(banned);
    assert.equal(m, null, `${f} calls ${m && m[0]}`);
    // Destructured (const { pow, floor: f } = Math) and aliased (const M = Math) forms.
    for (const d of src.matchAll(/\{([^{}]*)\}\s*=\s*Math\b/g)) {
      for (const part of d[1].split(',')) {
        const name = part.split(':')[0].trim();
        assert.ok(!bannedName.test(name), `${f} destructures Math.${name}`);
      }
    }
    assert.ok(!/(const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*Math\s*[;,\n]/.test(src), `${f} aliases Math`);
    assert.ok(!/[^*]\*\*[^*]/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), `${f} uses the ** operator`);
  }
});

test('snowLine rises with temperature and with the sea level, and the generator uses it', () => {
  assert.equal(snowLine(192, 0), 302);
  assert.ok(snowLine(192, 0.5) > snowLine(192, -0.5));
  assert.equal(snowLine(64, 0.25), 64 + 110 + 20);
  assert.match(readFileSync(new URL('../../src/gen.js', import.meta.url), 'utf8'), /snowLine\(sea, temp\)/);
});

test('terrain: findSpawn in a desert world is low dry land, not the highest peak', () => {
  const t = make({ type: 'single_biome', biomes: ['desert'] });
  const [x, z] = t.findSpawn();
  const s = t.sample(x, z);
  assert.ok(s.height >= 192 + 2 && s.height <= 192 + 40, `spawn height ${s.height}`);
});

test('terrain: warm reefs are shallow, so coral shows from above', () => {
  const a = area('standard');
  let reef = 0, shallow = 0;
  for (let k = 0; k < a.biome.length; k++) {
    if (a.biome[k] !== BIOME.WARM_REEF) continue;
    reef++;
    const d = 192 - a.height[k];
    if (d >= 2 && d <= 8) shallow++;
  }
  assert.ok(reef > 1000, `${reef} reef samples`);
  assert.ok(shallow / reef >= 0.6, `${(100 * shallow / reef).toFixed(1)}% of reef floor 2-8 below the surface`);
});

test('terrain: small water enclosed by land is a lake (River), never Deep Ocean', () => {
  const t = make({ type: 'standard' });
  const WATERS = new Set([...OCEANS, BIOME.RIVER]);
  let enclosed = 0, lakes = 0, deep = 0;
  for (let z = -HALF; z < HALF; z += 16) for (let x = -HALF; x < HALF; x += 16) {
    const s = t.sample(x, z);
    if (!WATERS.has(s.biome) || s.height >= 192 || s.river >= 0.5) continue;
    let land = 0;
    for (let a = 0; a < 8; a++) {
      const o = t.sample(x + Math.round(48 * Math.cos(a * Math.PI / 4)), z + Math.round(48 * Math.sin(a * Math.PI / 4)));
      if (o.height >= 192) land++;
    }
    if (land < 8) continue;
    enclosed++;
    if (s.biome === BIOME.RIVER) lakes++;
    if (s.biome === BIOME.DEEP_OCEAN) deep++;
  }
  assert.ok(enclosed > 30, `${enclosed} enclosed water samples`);
  assert.equal(deep, 0);
  assert.ok(lakes / enclosed >= 0.8, `${lakes} of ${enclosed} enclosed water samples are lakes`);
});

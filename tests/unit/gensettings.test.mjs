import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_TYPES, DEFAULT_GEN, GEN_RANGES, normalizeGen, genLabel } from '../../src/gensettings.js';

const KEYS = ['ocean', 'plains', 'forest', 'desert', 'tundra'];
const def = (over = {}) => ({ ...DEFAULT_GEN, ...over });

test('world types are ordered with exact labels', () => {
  assert.deepEqual(WORLD_TYPES.map((t) => t.key), ['standard', 'large_biomes', 'towering', 'archipelago', 'flat', 'single_biome', 'custom']);
  assert.deepEqual(WORLD_TYPES.map((t) => t.label), ['Standard', 'Large Biomes', 'Towering', 'Archipelago', 'Flat', 'Single Biome', 'Custom']);
  assert.ok(WORLD_TYPES.every((t) => typeof t.hint === 'string'));
});

test('defaults', () => {
  assert.ok(Object.isFrozen(DEFAULT_GEN));
  assert.equal(DEFAULT_GEN.sea, 192);
  for (const bad of [undefined, null, 'x', { type: 'nope' }, { type: 'standard' }]) {
    assert.deepEqual(normalizeGen(bad, KEYS), DEFAULT_GEN);
  }
});

test('presets', () => {
  assert.deepEqual(normalizeGen({ type: 'large_biomes' }, KEYS), def({ type: 'large_biomes', biomeSize: 2 }));
  assert.deepEqual(normalizeGen({ type: 'towering' }, KEYS), def({ type: 'towering', heightScale: 1.8, roughness: 1.6 }));
  assert.deepEqual(normalizeGen({ type: 'archipelago' }, KEYS), def({ type: 'archipelago', landBias: -0.55 }));
  assert.deepEqual(normalizeGen({ type: 'flat' }, KEYS), def({ type: 'flat', flat: true, structures: false, skyIslands: false, treeDensity: 0, caveDensity: 0 }));
  assert.deepEqual(normalizeGen({ type: 'single_biome', biomes: ['desert'] }, KEYS).biomes, ['desert']);
  assert.deepEqual(normalizeGen({ type: 'single_biome', biomes: ['desert', 'forest'] }, KEYS).biomes, ['desert']);
  assert.deepEqual(normalizeGen({ type: 'single_biome' }, KEYS).biomes, ['plains']);
  assert.deepEqual(normalizeGen({ type: 'single_biome', biomes: ['nope'] }, KEYS).biomes, ['plains']);
});

test('a preset ignores other fields', () => {
  assert.equal(normalizeGen({ type: 'towering', sea: 100 }, KEYS).sea, 192);
});

test('custom clamps and filters', () => {
  const n = (o) => normalizeGen({ type: 'custom', ...o }, KEYS);
  assert.equal(n({ sea: 9999 }).sea, 320);
  assert.equal(n({ sea: 1 }).sea, 64);
  assert.equal(n({ sea: 'abc' }).sea, 192);
  assert.equal(n({ sea: 100.6 }).sea, 101);
  assert.equal(n({ heightScale: NaN }).heightScale, 1);
  assert.equal(n({ heightScale: 5 }).heightScale, GEN_RANGES.heightScale[1]);
  assert.equal(n({ tempBias: -3 }).tempBias, -1);
  assert.deepEqual(n({ biomes: ['desert', 'nope', 'tundra'] }).biomes, ['desert', 'tundra']);
  assert.equal(n({ biomes: ['nope'] }).biomes, null);
  assert.equal(n({ biomes: [] }).biomes, null);
  assert.equal(n({ structures: false }).structures, false);
  assert.equal(n({ structures: 'no' }).structures, true);
  assert.equal(n({ skyIslands: 0 }).skyIslands, true);
  assert.equal(n({ landBias: 0.5, flat: true }).landBias, 0);
  assert.equal(n({ landBias: 0.5, flat: true }).flat, false);
});

test('result is frozen and complete', () => {
  for (const t of WORLD_TYPES) {
    const g = normalizeGen({ type: t.key }, KEYS);
    assert.ok(Object.isFrozen(g));
    assert.deepEqual(Object.keys(g).sort(), Object.keys(DEFAULT_GEN).sort());
  }
});

test('genLabel', () => {
  assert.equal(genLabel(normalizeGen(null, KEYS)), 'Standard');
  assert.equal(genLabel(normalizeGen({ type: 'single_biome', biomes: ['desert'] }, KEYS), 'Desert'), 'Single Biome: Desert');
  assert.equal(genLabel(normalizeGen({ type: 'custom' }, KEYS)), 'Custom');
});

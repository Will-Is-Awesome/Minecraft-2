import test from 'node:test';
import assert from 'node:assert/strict';
import { EntityManager, itemTint } from '../../src/entities.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { BIOME, BIOMES } from '../../src/biomes.js';

const W = [1, 1, 1];
const GRASS = BIOMES[BIOME.PLAINS].grass.map((v) => v / 255), LEAF = BIOMES[BIOME.FOREST].leaf.map((v) => v / 255);

test('items and particles of grass and leaves take the icons\' fixed tints', () => {
  assert.deepEqual(itemTint(B.LEAVES), [LEAF, LEAF]);
  assert.deepEqual(itemTint(B.PINE_LEAVES), [LEAF, LEAF]);
  assert.deepEqual(itemTint(B.GRASS), [W, GRASS], 'a grass cube: top only');
  assert.deepEqual(itemTint(B.TALL_GRASS), [GRASS, GRASS]);
  assert.deepEqual(itemTint(B.FERN), [GRASS, GRASS]);
  for (const id of [B.STONE, B.DIRT, B.MAPLE_LEAVES, B.TORCH]) assert.deepEqual(itemTint(id), [W, W], BLOCKS[id].name);
});

test('the entity mesh carries the tint: 12 floats a vertex, leaf particles and items tinted', () => {
  const world = { getLight: () => ({ sky: 15, block: 0 }), shownLight: () => ({ sky: 15, block: 0 }), getBlock: () => B.AIR };
  const em = new EntityManager(world);
  em.spawnParticles(B.LEAVES, 0, 70, 0, 3);
  em.spawnItem(B.LEAVES, 1, 0, 70, 0);
  em.spawnItem(B.TALL_GRASS, 1, 0, 70, 0);
  const m = em.buildMesh(0);
  assert.ok(m.length > 0 && m.length % 12 === 0, `${m.length} floats`);
  let leaf = 0, grass = 0;
  for (let i = 0; i < m.length; i += 12) {
    const t = [m[i + 9], m[i + 10], m[i + 11]];
    if (t.every((v, k) => Math.abs(v - LEAF[k]) < 1e-6)) leaf++;
    else if (t.every((v, k) => Math.abs(v - GRASS[k]) < 1e-6)) grass++;
  }
  assert.ok(leaf >= 3 * 6 + 36, `${leaf} leaf-tinted vertices`);
  assert.ok(grass >= 6, `${grass} grass-tinted vertices`);
});

test('a Bramblebuck drops 1 or 2 Hide as well as its meat', async () => {
  const { I } = await import('../../src/items.js');
  const world = { getLight: () => ({ sky: 15, block: 0 }), shownLight: () => ({ sky: 15, block: 0 }), getBlock: () => B.AIR };
  const em = new EntityManager(world);
  const seen = new Set();
  for (let k = 0; k < 200; k++) {
    em.items.length = 0;
    const m = { type: 'buck', pos: [0, 70, 0] };
    em.mobs.push(m);
    em.killMob(m);
    const hide = em.items.filter((it) => it.id === I.HIDE).reduce((n, it) => n + it.count, 0);
    const meat = em.items.filter((it) => it.id === I.MEAT_RAW).reduce((n, it) => n + it.count, 0);
    assert.ok(hide === 1 || hide === 2, `kill ${k}: ${hide} hide`);
    assert.ok(meat === 1 || meat === 2, `kill ${k}: ${meat} meat`);
    seen.add(hide);
  }
  assert.deepEqual([...seen].sort(), [1, 2]);
  assert.equal(em.mobs.length, 0);
});

test('onMobKilled: hurtMob that kills reports the type once; killMob alone does not', () => {
  const world = { getLight: () => ({ sky: 15, block: 0 }), shownLight: () => ({ sky: 15, block: 0 }), getBlock: () => B.AIR };
  const em = new EntityManager(world, null, { play() {} });
  const got = [];
  em.onMobKilled = (type) => got.push(type);
  const mk = () => ({ type: 'hollow', def: { hostile: true }, pos: [0, 70, 0], vel: [0, 0, 0], health: 5 });
  const m = mk();
  em.mobs.push(m);
  em.hurtMob(m, 3, [1, 70, 0]);
  assert.deepEqual(got, []);
  em.hurtMob(m, 3, [1, 70, 0]);
  assert.deepEqual(got, ['hollow']);
  const m2 = mk();
  em.mobs.push(m2);
  em.killMob(m2);
  assert.deepEqual(got, ['hollow']);
  assert.equal(em.mobs.length, 0);
});

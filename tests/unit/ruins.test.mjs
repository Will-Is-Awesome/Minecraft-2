import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT } from '../../src/world.js';
import { B, BLOCKS, SOLID, isWater } from '../../src/blocks.js';
import { Terrain } from '../../src/terrain.js';
import { normalizeGen } from '../../src/gensettings.js';
import { SURFACE_BIOME_KEYS, BIOME } from '../../src/biomes.js';
import { generateColumn } from '../../src/gen.js';
import { Ground } from '../../src/ruins/ground.js';
import { RuinPlan, RUINS, GUARD_CHUNKS } from '../../src/ruins/plan.js';
import { Kit, turnBlock } from '../../src/ruins/kit.js';
import { LOOT, rollLoot } from '../../src/ruins/loot.js';
import { Engine } from '../../src/engine/engine.js';
import { split, join } from '../../src/save/format3.js';
import { ruinsOf } from '../../src/ruins/guard.js';

const gen = (g = {}) => normalizeGen(g, SURFACE_BIOME_KEYS);
const planOf = (seed, g, ruins) => { const s = gen(g); return new RuinPlan(seed, s, new Terrain(seed, s), ruins); };
const HOME = new Map(); // the nearest ruin of each kind at seed 7
const plan7 = planOf(7);
for (const r of RUINS) HOME.set(r.key, plan7.nearest(r.key, 0, 0, 20));
const chunksOf = (p) => {
  const out = [];
  for (let cx = p.x0 >> 4; cx <= p.x1 >> 4; cx++) for (let cz = p.z0 >> 4; cz <= p.z1 >> 4; cz++) out.push([cx, cz]);
  return out;
};
const chestsOf = (plan, p) => [...plan.build(p).chests.keys()].map((k) => k.split(',').map(Number));

test('the ground is worked out as the generator makes it, before caves', () => {
  for (const [seed, g] of [[1, {}], [99, { roughness: 1.6, heightScale: 1.8 }]]) {
    const s = gen({ type: 'custom', caveDensity: 0, skyIslands: false, ...g }), ground = new Ground(seed, s, new Terrain(seed, s));
    let land = 0;
    for (let c = 0; c < 16; c++) {
      const cx = c * 37 - 300, cz = c * 53 - 400, col = generateColumn(seed, cx, cz, [], s);
      for (let i = 0; i < 256; i += 5) {
        if (col.surf[i] <= s.sea || col.biome[i] === BIOME.SKYGLASS_SPIRES) continue; // deep oceans report their water
        land++;
        assert.equal(ground.at(cx * 16 + (i & 15), cz * 16 + (i >> 4)), col.surf[i], `seed ${seed} chunk ${cx},${cz} column ${i}`);
      }
    }
    assert.ok(land > 200);
  }
});

test('turning a ruin turns its blocks the same way as its cells', () => {
  // North is -z; one quarter turn clockwise from above takes north to east (+x).
  assert.deepEqual(Kit.turnXZ(0, -1, 1), [1, 0]);
  assert.equal(turnBlock(B.STONE_STAIRS_N, 1), B.STONE_STAIRS_E);
  assert.equal(turnBlock(BLOCKS[B.CHEST].facings.w, 1), BLOCKS[B.CHEST].facings.n);
  assert.equal(turnBlock(B.STONE, 3), B.STONE);
  const door = turnBlock(B.OAK_DOOR, 2);
  assert.equal(BLOCKS[door].state.half, BLOCKS[B.OAK_DOOR].state.half);
});

test('every kind of ruin is found, in its own biomes, dry and with its chests', () => {
  for (const r of RUINS) {
    const p = HOME.get(r.key);
    assert.ok(p, `no ${r.key} within reach`);
    assert.ok(r.biomes.has(p.biome));
    assert.ok(p.y > plan7.sea);
  }
  // Every one in a wide area draws, whatever its turn and damage.
  RUINS.forEach((r, k) => {
    const all = plan7.inBox(k, -2500, -2500, 2500, 2500);
    assert.ok(all.length > 0);
    for (const p of all) {
      const b = plan7.build(p);
      if (r.key !== 'well') assert.ok(b.chests.size >= 1, `${r.key} at ${p.x},${p.z} has no chest`);
      for (const level of b.chests.values()) assert.ok(LOOT[level]);
    }
  });
});

test('every Lamplighter block is found in ruins', () => {
  const seen = new Set();
  for (const p of HOME.values()) for (const cells of plan7.build(p).chunks.values()) for (let i = 3; i < cells.length; i += 4) seen.add(cells[i]);
  for (const k of ['LAMPLIGHTER_BRICKS', 'LAMPLIGHTER_BRICKS_WORN', 'LAMPLIGHTER_NICHE', 'LAMPLIGHTER_PAVING', 'BLACKENED_METAL', 'OLD_LAMP']) assert.ok(seen.has(B[k]), k);
});

// Can a player on foot get from outside a ruin to beside each of its chests, without breaking a block?
function unreachedChests(plan, p) {
  const b = plan.build(p), at = new Map();
  for (const cells of b.chunks.values()) for (let i = 0; i < cells.length; i += 4) at.set(`${cells[i]},${cells[i + 1]},${cells[i + 2]}`, cells[i + 3]);
  const block = (x, y, z) => at.get(`${x},${y},${z}`) ?? (y <= plan.ground.at(x, z) ? B.STONE : B.AIR);
  const ladder = (x, y, z) => block(x, y, z) >= 0 && (BLOCKS[block(x, y, z)].climb === true || isWater(block(x, y, z))); // climbed or swum up
  // Doors and trapdoors open; plants are walked through.
  const free = (x, y, z) => { const id = block(x, y, z); return !SOLID[id] || Boolean(BLOCKS[id].state) || ladder(x, y, z); };
  const stands = (x, y, z) => free(x, y, z) && free(x, y + 1, z);
  const seen = new Set(), queue = [];
  const go = (x, y, z) => { const k = `${x},${y},${z}`; if (!seen.has(k) && stands(x, y, z)) { seen.add(k); queue.push([x, y, z]); } };
  for (let x = p.x0 - 2; x <= p.x1 + 2; x++) for (const z of [p.z0 - 2, p.z1 + 2]) go(x, plan.ground.at(x, z) + 1, z);
  for (let z = p.z0 - 2; z <= p.z1 + 2; z++) for (const x of [p.x0 - 2, p.x1 + 2]) go(x, plan.ground.at(x, z) + 1, z);
  while (queue.length) {
    const [x, y, z] = queue.pop();
    if (ladder(x, y, z)) go(x, y + 1, z);
    if (free(x, y - 1, z)) { go(x, y - 1, z); if (!ladder(x, y, z) && !ladder(x, y - 1, z)) continue; } // falling
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < p.x0 - 2 || nx > p.x1 + 2 || nz < p.z0 - 2 || nz > p.z1 + 2) continue;
      if (stands(nx, y, nz)) go(nx, y, nz);
      else if (free(x, y + 2, z)) go(nx, y + 1, nz);
    }
  }
  return chestsOf(plan, p).filter(([x, y, z]) => ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => seen.has(`${x + dx},${y},${z + dz}`)));
}

test('every chest can be walked to', () => {
  const lost = [];
  RUINS.forEach((r, k) => {
    for (const p of plan7.inBox(k, -2500, -2500, 2500, 2500)) for (const c of unreachedChests(plan7, p)) lost.push(`${r.key} ${p.x},${p.y},${p.z} turn ${p.turn}: ${c}`);
  });
  assert.deepEqual(lost, []);
});

test('ruins never overlap', () => {
  const all = RUINS.flatMap((r, k) => plan7.inBox(k, -3000, -3000, 3000, 3000));
  assert.ok(all.length > 50);
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
    const a = all[i], b = all[j];
    assert.ok(a.x0 > b.x1 || b.x0 > a.x1 || a.z0 > b.z1 || b.z0 > a.z1, `${a.kind.key} ${a.x},${a.z} meets ${b.kind.key} ${b.x},${b.z}`);
  }
});

test('a ruin is the same whichever chunk is made first', () => {
  for (const key of ['hall', 'watchtower']) {
    const p = HOME.get(key), list = chunksOf(p);
    assert.ok(list.length > 1);
    const read = (order) => {
      const w = new World(7);
      for (const [cx, cz] of order) w.ensure(cx, cz, LIT);
      const out = [];
      for (let x = p.x0 - 3; x <= p.x1 + 3; x++) for (let z = p.z0 - 3; z <= p.z1 + 3; z++) {
        if (!w.getChunk(x >> 4, z >> 4) || w.getChunk(x >> 4, z >> 4).state < LIT) continue;
        for (let y = p.y - 14; y < p.y + 24; y++) out.push(w.getBlock(x, y, z));
      }
      return out;
    };
    const a = read(list), b = read([...list].reverse());
    assert.equal(a.length, b.length);
    let differ = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
    assert.equal(differ, 0, key);
  }
});

test('what the plan draws is what stands in the world, on solid footing', () => {
  for (const r of RUINS) {
    const p = HOME.get(r.key), w = new World(7), b = w.ruins.build(w.ruins.nearest(r.key, p.x, p.z, 1));
    for (const [cx, cz] of chunksOf(p)) w.ensure(cx, cz, LIT);
    let wrong = 0, hanging = 0;
    for (const cells of b.chunks.values()) for (let i = 0; i < cells.length; i += 4) if (w.getBlock(cells[i], cells[i + 1], cells[i + 2]) !== cells[i + 3]) wrong++;
    for (const [key, cols] of b.columns) for (const [ci, [, , foot]] of cols) {
      if (foot === null) continue;
      const c = w.chunks.get(key);
      if (!SOLID[c.blocks.get((foot - 1) * 256 + ci)]) hanging++;
    }
    assert.equal(wrong, 0, `${r.key}: cells`);
    assert.equal(hanging, 0, `${r.key}: footing`);
  }
});

test("a ruin's chest gets its loot once, and never refills", () => {
  const p = HOME.get('hall'), [[x, y, z]] = chestsOf(plan7, p);
  const open = () => { const w = new World(7); w.ensure(x >> 4, z >> 4, LIT); return w; };
  const w = open(), d = w.dataAt(x, y, z);
  assert.ok(d.slots.some(Boolean));
  assert.deepEqual(open().dataAt(x, y, z).slots, d.slots, 'the same loot for everyone');
  for (let i = 0; i < d.slots.length; i++) d.slots[i] = null;
  assert.ok(w.dataAt(x, y, z).slots.every((s) => !s));
  const again = new World(7, w.serializeMods(), undefined, w.data.serialize());
  again.ensure(x >> 4, z >> 4, LIT);
  assert.ok(again.dataAt(x, y, z).slots.every((s) => !s), 'still empty after saving and loading');
});

test("a ruin's chest broken unopened drops its loot; a chest put in its place is empty", () => {
  const p = HOME.get('hall'), [[x, y, z]] = chestsOf(plan7, p), w = new World(7);
  w.ensure(x >> 4, z >> 4, LIT);
  let dropped = null;
  w.onDataRemoved = (bx, by, bz, stacks) => { dropped = stacks; };
  w.setBlock(x, y, z, B.AIR);
  assert.ok(dropped && dropped.length >= 4);
  w.setBlock(x, y, z, B.CHEST);
  assert.ok(w.dataAt(x, y, z).slots.every((s) => !s));
});

test('loot: every level gives known items in stacks a slot can hold', () => {
  for (const level of Object.keys(LOOT)) for (let n = 0; n < 200; n++) {
    let r = n * 7919 + 1;
    const slots = rollLoot(Number(level), () => { r = (r * 48271) % 2147483647; return r / 2147483647; });
    const full = slots.filter(Boolean);
    assert.equal(slots.length, 27);
    assert.ok(full.length >= LOOT[level].rolls[0]);
    for (const s of full) assert.ok(Number.isInteger(s.id) && s.count >= 1 && s.count <= 64, JSON.stringify(s));
  }
});

test('a world from before 2.7 keeps ruins away from what was changed', () => {
  assert.deepEqual(ruinsOf(null), { v: 1 });
  const p = HOME.get('cottage'), cx = p.x >> 4, cz = p.z >> 4;
  const save = { mods: { [`${cx + 2},${cz}`]: [[5, 1]], '900,900': [] }, spawn: [8, 8], player: { x: -40, y: 200, z: 3 } };
  const info = ruinsOf(save);
  assert.equal(info.old, true);
  assert.deepEqual(info.guard, [cx + 2, cz, 0, 0, -3, 0]);
  // Kept as it was once saved, whatever is built later.
  assert.deepEqual(ruinsOf({ ...save, ruins: info, mods: {} }), info);
  const old = planOf(7, {}, info);
  for (const [k] of RUINS.entries()) for (const q of old.inBox(k, p.x - 200, p.z - 200, p.x + 200, p.z + 200)) {
    const near = Math.max((q.x0 >> 4) - (cx + 2), (cx + 2) - (q.x1 >> 4), (q.z0 >> 4) - cz, cz - (q.z1 >> 4));
    assert.ok(near > GUARD_CHUNKS, `${q.kind.key} ${near} chunks from a build`);
  }
});

test('a save carries what it says about ruins, in one piece and in parts', () => {
  const fresh = new Engine({ seed: 7 });
  assert.deepEqual(fresh.serialize().ruins, { v: 1 });
  const { ruins: _, ...save } = fresh.serialize(); // as 2.6 wrote it
  save.mods = { '40,40': [[70000, B.STONE]] };
  const old = new Engine({ seed: 7, save }), info = old.serialize().ruins;
  assert.equal(info.old, true);
  assert.deepEqual(info.guard.slice(0, 2), [40, 40]);
  assert.deepEqual(join(split(old.serialize())).ruins, info);
  assert.deepEqual(old.serializeParts().world.ruins, info);
  assert.deepEqual(new Engine({ seed: 7, save: old.serialize() }).world.ruinInfo, info);
});

test('a new world never starts a player in a ruin', () => {
  // Some of these seeds would start in one (the last check says so).
  let moved = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const world = { terrain: new Terrain(seed, gen()), sea: gen().sea };
    world.ruins = new RuinPlan(seed, gen(), world.terrain);
    if (!world.ruins.at(...world.terrain.findSpawn())) continue;
    moved++;
    const [x, z] = Engine.prototype.findSpawn.call({ world });
    assert.equal(world.ruins.at(Math.floor(x), Math.floor(z)), null, `seed ${seed}`);
  }
  assert.ok(moved > 0);
});

test('no ruins in flat worlds or with structures off', () => {
  for (const g of [{ type: 'flat' }, { type: 'custom', structures: false }]) {
    const plan = planOf(7, g);
    for (let cx = -20; cx < 20; cx++) for (let cz = -20; cz < 20; cz++) assert.equal(plan.touching(cx, cz).length, 0);
  }
});

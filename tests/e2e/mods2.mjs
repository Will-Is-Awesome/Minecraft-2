// The 2.x Haven Unbound mods in the real game.
// BLOCKHAVEN_MODS=/path/to/mods node tests/e2e/mods2.mjs
// Takes the mods in that folder whose version is 2.x (the published 1.0.0 ones have mods.mjs).
//
// How to add a section (one per task; append it above the summary() call at the bottom):
//
//   // ---------- <mod id>: <what it proves> ----------
//   if (MODS2.includes('<mod id>')) {
//     await withMods(['<mod id>'], async (g, ids) => {
//       const r = await g.page.evaluate(async (ids) => {
//         const { world, player, inv } = window.game;        // the running game, as in the other e2e files
//         // ... use ids['<mod id>:<key>'] and ids.STONE ...
//         return { ok: true };
//       }, ids);
//       check('<mod id>: <what it proves>', r.ok, JSON.stringify(r));
//       check('<mod id>: no problems after the section', noProblems(g), problems(g).join('; '));
//     });
//   }
//
// The helpers:
//   MODS2           ids of the 2.x mods in the folder, sorted.
//   loadSet(ids)    the ids plus their required dependencies, in load order (optional dependencies
//                   are not added; ones already in the set load before the mods that name them).
//   withMods(ids, fn)  starts the game with loadSet(ids) and calls fn(g, idsMap); closes the game
//                   afterwards and returns what fn returned. g is lib.mjs's startGame result
//                   ({ page, errors, logs, ... }); idsMap maps every vanilla name (STONE, STICK) and
//                   every mod:key to its number.
//   noProblems(g)   true when every mod of the load set loaded ok and the game logged no mod warning
//                   and no error; problems(g) lists what is wrong (for check's info).
// Each withMods starts its own browser: one at a time, never two at once.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, check, summary } from './lib.mjs';

const MODS = process.env.BLOCKHAVEN_MODS;
if (!MODS) { console.log('BLOCKHAVEN_MODS is not set; skipping the 2.x mods check'); process.exit(0); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const man = {};
for (const id of fs.readdirSync(MODS).sort()) {
  const f = path.join(MODS, id, 'blockhaven.mod.json');
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (/^2\./.test(String(m.version))) man[id] = m;
}
const MODS2 = Object.keys(man).sort();
if (!MODS2.length) { console.log('no 2.x mods yet'); process.exit(0); }
console.log(`game ${VERSION}: ${MODS2.length} 2.x mods: ${MODS2.join(', ')}`);

/** The ids plus their required dependencies, in load order (dependencies first). */
function loadSet(ids) {
  const set = new Set();
  const need = (id, by) => {
    if (set.has(id)) return;
    if (!man[id]) throw new Error(`${id}${by ? ` (needed by ${by})` : ''} is not a 2.x mod in ${MODS}`);
    set.add(id);
    for (const d of Object.keys(man[id].dependencies || {})) need(d, id);
  };
  ids.forEach((id) => need(id, null));
  const order = [], seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !set.has(id)) return;
    seen.add(id);
    for (const d of Object.keys({ ...man[id].dependencies, ...man[id].optionalDependencies })) visit(d);
    order.push(id);
  };
  [...set].sort().forEach(visit);
  return order;
}

/** Starts the game with loadSet(ids), calls fn(g, idsMap), closes the game; returns fn's result. */
async function withMods(ids, fn) {
  const order = loadSet(ids);
  const host = (base) => ({
    // As the desktop game passes them: modApi read from each mod's blockhaven.mod.json.
    mods: order.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, base: `${base}_mods/${id}/`, entrypoints: man[id].entrypoints })),
    playerName: 'Tester',
    gameVersion: VERSION,
  });
  const g = await startGame({ query: '?seed=e2e', host, modsDir: path.resolve(MODS) });
  try {
    g.order = order;
    g.loaded = await g.page.evaluate(async () => (await import('/src/modding.js')).loadedMods.map((m) => ({ id: m.id, ok: m.ok, error: m.error })));
    const idsMap = await g.page.evaluate(async () => {
      const { B, BLOCKS } = await import('/src/blocks.js');
      const { I, ITEMS } = await import('/src/items.js');
      const map = { ...I, ...B }; // a name in both is the block, as api.id resolves it
      BLOCKS.forEach((b, i) => { if (b && b.mod && b.key && map[b.key] === undefined) map[b.key] = i; });
      for (const it of Object.values(ITEMS)) if (it && it.mod && it.key) map[it.key] = it.id;
      return map;
    });
    return await fn(g, idsMap);
  } finally { await g.close(); }
}

/** What is wrong with the mods in this game: a mod that failed, a mod warning, or an error. */
function problems(g) {
  const out = [];
  for (const id of g.order) {
    const rec = g.loaded.find((m) => m.id === id);
    if (!rec) out.push(`${id}: not loaded`);
    else if (!rec.ok) out.push(`${id}: ${rec.error}`);
  }
  // Mod warnings are console.warn lines starting "[<mod id>]" (src/modding.js: the game's own
  // warnings about a mod's content, and api.warn).
  const tags = g.order.map((id) => `[${id}]`);
  for (const l of g.logs) if (l.type === 'warning' && tags.some((t) => l.text.startsWith(t))) out.push(`warning: ${l.text}`);
  for (const e of g.errors) out.push(`error: ${e}`);
  return out;
}
/** True when every loaded mod is ok and the game logged no mod warning (and no error). */
const noProblems = (g) => problems(g).length === 0;

// ---------- base: every 2.x mod loads alone (smallest set) and all load together ----------
for (const id of MODS2) {
  await withMods([id], async (g) => {
    await g.page.waitForTimeout(500); // let the first events (ready, chunkGenerated) run
    check(`${id} loads alone`, noProblems(g), [`set ${g.order.join(', ')}`, ...problems(g)].join('; '));
  });
}
await withMods(MODS2, async (g) => {
  await g.page.waitForTimeout(500);
  check(`all ${MODS2.length} 2.x mods load together`, noProblems(g), problems(g).join('; '));
});

// ---------- deepvein_ores: zinc ore in the world, its tier, smelting, brass, storage, no game metals ----------
if (MODS2.includes('deepvein_ores')) {
  await withMods(['deepvein_ores'], async (g, ids) => {
    const D = (k) => ids[`deepvein_ores:${k}`];
    const page = g.page;
    // Every zinc ore (and deep zinc ore) in the chunks within 3 of the player's, against its ore row.
    const gen = await page.evaluate(async (ids) => {
      const { EXTRA_ORES } = await import('/src/world.js');
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const { WH } = await import('/src/consts.js');
      const { world, player } = window.game;
      const zinc = ids['deepvein_ores:zinc_ore'], deep = ids['deepvein_ores:deep_zinc_ore'];
      const row = (id) => { const o = EXTRA_ORES.find((r) => r.block === id); return o ? [o.minY, o.maxY] : null; };
      const rows = { zinc: row(zinc), deep: row(deep) };
      const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
      const found = { zinc: 0, deep: 0 }, outside = { zinc: [], deep: [] };
      let chunks = 0;
      for (const c of world.chunks.values()) {
        if (Math.abs(c.cx - pcx) > 3 || Math.abs(c.cz - pcz) > 3) continue;
        chunks++;
        for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < WH; y++) {
          const b = world.getBlock(c.cx * 16 + x, y, c.cz * 16 + z);
          const k = b === zinc ? 'zinc' : b === deep ? 'deep' : null;
          if (!k) continue;
          found[k]++;
          if (!rows[k] || y < rows[k][0] || y > rows[k][1]) outside[k].push(y);
        }
      }
      // What the mod registers: no copper, tin, silver or bronze of its own.
      const names = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'deepvein_ores') names.push(b.key); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'deepvein_ores') names.push(it.key);
      const tiers = [BLOCKS[zinc]?.tier, BLOCKS[deep]?.tier];
      return { rows, found, outside: { zinc: outside.zinc.slice(0, 5), deep: outside.deep.slice(0, 5) }, chunks, names, tiers, sea: world.sea };
    }, ids);
    check('deepvein_ores: zinc ore\'s row sits in the game\'s copper and tin band (110 to 200)', !!gen.rows.zinc && gen.rows.zinc[0] >= 110 && gen.rows.zinc[1] <= 200 && gen.sea === 192,
      JSON.stringify({ rows: gen.rows, sea: gen.sea }));
    check('deepvein_ores: zinc ore generates round the spawn, only between its declared heights', gen.found.zinc > 0 && gen.outside.zinc.length === 0,
      `${gen.found.zinc} in ${gen.chunks} chunks, row ${JSON.stringify(gen.rows.zinc)}; outside: ${gen.outside.zinc.join(',')}`);
    check('deepvein_ores: deep zinc ore generates round the spawn, only between its declared heights', gen.found.deep > 0 && gen.outside.deep.length === 0,
      `${gen.found.deep} in ${gen.chunks} chunks, row ${JSON.stringify(gen.rows.deep)}; outside: ${gen.outside.deep.join(',')}`);
    check('deepvein_ores: zinc ore and deep zinc ore need harvest tier 3', JSON.stringify(gen.tiers) === '[3,3]', JSON.stringify(gen.tiers));
    const metals = gen.names.filter((k) => /copper|tin|silver|bronze/.test(k));
    check('deepvein_ores: registers none of copper, tin, silver or bronze', gen.names.length > 0 && metals.length === 0, `${metals.join(', ')} (of ${gen.names.length})`);

    // Breaking zinc ore in Survival with a stone (tier 2) and a copper (tier 3) pickaxe.
    const mine = await page.evaluate((ids) => {
      const { world, player, inv, entities, breakBlock } = window.game;
      player.mode = 'survival';
      const p = [Math.floor(player.pos[0]) + 2, Math.floor(player.pos[1]) + 6, Math.floor(player.pos[2])];
      const raw = ids['deepvein_ores:raw_zinc'];
      const dig = (ore, pick) => {
        inv.slots.fill(null);
        for (let i = 0; i < 9; i++) inv.slots[i] = { id: pick, count: 1, dur: 100 };
        entities.items.length = 0;
        world.setBlock(...p, ore);
        breakBlock({ hit: p, id: ore, normal: [0, 1, 0] });
        const gone = world.getBlock(...p) === 0;
        const drops = entities.items.map((it) => [it.id, it.count]);
        entities.items.length = 0;
        return { gone, drops, raw: drops.filter(([id]) => id === raw).reduce((n, [, k]) => n + k, 0) };
      };
      return {
        stone: dig(ids['deepvein_ores:zinc_ore'], ids.PICK_STONE),
        copper: dig(ids['deepvein_ores:zinc_ore'], ids.PICK_COPPER),
        deepStone: dig(ids['deepvein_ores:deep_zinc_ore'], ids.PICK_STONE),
        deepCopper: dig(ids['deepvein_ores:deep_zinc_ore'], ids.PICK_COPPER),
      };
    }, ids);
    check('deepvein_ores: a stone (tier 2) pickaxe breaks zinc ore and deep zinc ore but gets no drop', mine.stone.gone && mine.stone.drops.length === 0
      && mine.deepStone.gone && mine.deepStone.drops.length === 0, JSON.stringify([mine.stone, mine.deepStone]));
    check('deepvein_ores: a copper (tier 3) pickaxe gets one raw zinc from each', mine.copper.raw === 1 && mine.copper.drops.length === 1
      && mine.deepCopper.raw === 1 && mine.deepCopper.drops.length === 1, JSON.stringify([mine.copper, mine.deepCopper]));

    // A furnace smelts raw zinc into a zinc ingot.
    const smelt = await page.evaluate((ids) => {
      const { world, player } = window.game;
      const p = [Math.floor(player.pos[0]) - 2, Math.floor(player.pos[1]) + 6, Math.floor(player.pos[2])];
      world.setBlock(...p, ids.FURNACE);
      const d = world.dataAt(...p);
      d.input = { id: ids['deepvein_ores:raw_zinc'], count: 1 };
      d.fuel = { id: ids.CHARCOAL, count: 1 };
      world.tickFurnaces(9);
      return { input: d.input, output: d.output && [d.output.id, d.output.count] };
    }, ids);
    check('deepvein_ores: a furnace (charcoal) smelts raw zinc into a zinc ingot', !smelt.input && JSON.stringify(smelt.output) === JSON.stringify([D('zinc_ingot'), 1]), JSON.stringify(smelt));

    // Grids: brass from the game's copper ingots, and block <-> 9 ingots for zinc and brass.
    const grids = await page.evaluate(async (ids) => {
      const { CraftGrid } = await import('/src/screens.js');
      const make = (w, cells) => {
        const grid = new CraftGrid(w);
        cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
        const r = grid.result();
        return r ? r.out : null;
      };
      const C = ids.COPPER_INGOT, Z = ids['deepvein_ores:zinc_ingot'], BR = ids['deepvein_ores:brass_ingot'];
      return {
        brass: make(2, [C, Z, Z, C]),
        brassRow: make(3, [C, C, Z, Z, null, null, null, null, null]),
        zincBlock: make(3, new Array(9).fill(Z)),
        zincBack: make(2, [ids['deepvein_ores:zinc_block'], null, null, null]),
        brassBlock: make(3, new Array(9).fill(BR)),
        brassBack: make(2, [null, ids['deepvein_ores:brass_block'], null, null]),
        bronze: make(2, [C, C, C, ids.TIN_INGOT]),
      };
    }, ids);
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    check('deepvein_ores: 2 game Copper Ingots and 2 zinc ingots make 4 brass ingots, laid out any way', eq(grids.brass, [D('brass_ingot'), 4]) && eq(grids.brassRow, [D('brass_ingot'), 4]),
      JSON.stringify([grids.brass, grids.brassRow]));
    check('deepvein_ores: 9 zinc ingots make a zinc block and it gives 9 back', eq(grids.zincBlock, [D('zinc_block'), 1]) && eq(grids.zincBack, [D('zinc_ingot'), 9]),
      JSON.stringify([grids.zincBlock, grids.zincBack]));
    check('deepvein_ores: 9 brass ingots make a brass block and it gives 9 back', eq(grids.brassBlock, [D('brass_block'), 1]) && eq(grids.brassBack, [D('brass_ingot'), 9]),
      JSON.stringify([grids.brassBlock, grids.brassBack]));
    check('deepvein_ores: the game\'s bronze recipe still makes the game\'s Bronze Ingot', eq(grids.bronze, [ids.BRONZE_INGOT, 4]), JSON.stringify(grids.bronze));

    // The achievement: craft brass at a crafting table, through its screen, in Survival.
    const T = await page.evaluate((ids) => {
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      inv.slots.fill(null);
      const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2]) + 1];
      world.setBlock(...p, ids.CRAFTING_TABLE);
      return p;
    }, ids);
    await page.evaluate((p) => { document.getElementById('menu').hidden = true; window.game.openBlock(...p); }, T);
    await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
    const before = await page.evaluate(() => window.game.achievements.tracker.has('deepvein_ores:brass_tacks'));
    await page.evaluate((ids) => {
      const { ui } = window.game;
      [ids.COPPER_INGOT, ids['deepvein_ores:zinc_ingot'], null, ids.COPPER_INGOT, ids['deepvein_ores:zinc_ingot']]
        .forEach((id, i) => { ui.tableGrid.cells[i] = id ? { id, count: 1 } : null; });
      ui.afterChange();
    }, ids);
    await page.click('#bs-out .slot', { modifiers: ['Shift'] });
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('deepvein_ores:brass_tacks'), null, { timeout: 10000 }).then(() => true, () => false);
    const got = await page.evaluate((id) => window.game.inv.countOf(id), D('brass_ingot'));
    check('deepvein_ores: crafting the first brass ingot earns Brass Tacks', !before && earned && got === 4, JSON.stringify({ before, earned, got }));
    await page.keyboard.press('KeyE');
    check('deepvein_ores: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- compact_blocks: each compressed block crafts and uncrafts; nine coal make the game's block ----------
if (MODS2.includes('compact_blocks')) {
  await withMods(['compact_blocks'], async (g, ids) => {
    const r = await g.page.evaluate(async (ids) => {
      const { CraftGrid } = await import('/src/screens.js');
      const { BLOCKS } = await import('/src/blocks.js');
      const make = (w, cells) => {
        const grid = new CraftGrid(w);
        cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
        const res = grid.result();
        return res ? res.out : null;
      };
      const C = (k) => ids[`compact_blocks:${k}`];
      const pairs = [
        ['compressed_cobble', ids.COBBLE], ['double_compressed_cobble', C('compressed_cobble')], ['compressed_dirt', ids.DIRT],
        ['compressed_sand', ids.SAND], ['compressed_gravel', ids.GRAVEL], ['compressed_cobbled_slate', ids.COBBLED_SLATE],
        ['compressed_cobbled_deepstone', ids.COBBLED_DEEPSTONE], ['compressed_red_sand', ids.RED_SAND], ['compressed_black_sand', ids.BLACK_SAND],
      ];
      const bad = [];
      for (const [k, src] of pairs) {
        const up = make(3, new Array(9).fill(src)), down = make(2, [C(k), null, null, null]);
        if (C(k) === undefined || JSON.stringify(up) !== JSON.stringify([C(k), 1]) || JSON.stringify(down) !== JSON.stringify([src, 9])) bad.push(`${k}: ${JSON.stringify([up, down])}`);
      }
      const own = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'compact_blocks') own.push(b.key); });
      return { n: pairs.length, bad, coal: make(3, new Array(9).fill(ids.COAL)), coalBack: make(2, [ids.COAL_BLOCK, null, null, null]), own };
    }, ids);
    check(`compact_blocks: each of the ${r.n} compressed blocks crafts from 9 and uncrafts to 9`, r.bad.length === 0, r.bad.join('; '));
    check('compact_blocks: 9 Coal make the game\'s Block of Coal (and it gives 9 Coal back)', JSON.stringify(r.coal) === JSON.stringify([ids.COAL_BLOCK, 1])
      && JSON.stringify(r.coalBack) === JSON.stringify([ids.COAL, 9]), JSON.stringify([r.coal, r.coalBack]));
    check('compact_blocks: registers no coal block of its own, and exactly the 9 compressed blocks', !r.own.some((k) => /coal/.test(k)) && r.own.length === 9, r.own.join(', '));
    check('compact_blocks: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

summary();

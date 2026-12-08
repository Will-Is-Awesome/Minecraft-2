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

// ---------- forgewright: brass and silver tools and armor craft, harvest, wear, till; a full set earns the achievement ----------
if (MODS2.includes('forgewright')) {
  await withMods(['forgewright'], async (g, ids) => {
    const page = g.page;
    const F = (k) => ids[`forgewright:${k}`];
    const J = (x) => JSON.stringify(x);
    const TOOLS = ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'], PIECES = ['helmet', 'chestplate', 'leggings', 'boots'];
    const METALS = { brass: ids['deepvein_ores:brass_ingot'], silver: ids.SILVER_INGOT };
    // The game's tool and armor shapes (src/recipes.js TOOL_SHAPES, ARMOR_SHAPES), padded to 3x3.
    const SHAPES = {
      pickaxe: ['MMM', ' S ', ' S '], axe: ['MM ', 'MS ', ' S '], shovel: ['M  ', 'S  ', 'S  '], sword: ['M  ', 'M  ', 'S  '], hoe: ['MM ', ' S ', ' S '],
      helmet: ['MMM', 'M M', '   '], chestplate: ['M M', 'MMM', 'MMM'], leggings: ['MMM', 'M M', 'M M'], boots: ['M M', 'M M', '   '],
    };

    // Every tool and armor piece from its recipe, in a 3x3 grid.
    const crafted = await page.evaluate(async ({ ids, metals, shapes }) => {
      const { CraftGrid } = await import('/src/screens.js');
      const out = {};
      for (const [m, ingot] of Object.entries(metals)) for (const [k, shape] of Object.entries(shapes)) {
        const grid = new CraftGrid(3);
        shape.join('').split('').forEach((c, i) => { grid.cells[i] = c === 'M' ? { id: ingot, count: 1 } : c === 'S' ? { id: ids.STICK, count: 1 } : null; });
        const r = grid.result();
        out[`${m}_${k}`] = r ? r.out : null;
      }
      return out;
    }, { ids, metals: METALS, shapes: SHAPES });
    const wrong = Object.entries(crafted).filter(([k, out]) => F(k) === undefined || J(out) !== J([F(k), 1]));
    check(`forgewright: all ${TOOLS.length * 2} tools and ${PIECES.length * 2} armor pieces craft from brass or silver ingots (and sticks) in the game's shapes`,
      Object.keys(crafted).length === 18 && wrong.length === 0, wrong.map(([k, o]) => `${k}: ${J(o)}`).join('; '));

    // The numbers: tiers 4 and 5, no tool or armor set equal to a game set, nothing above skyglass.
    const stats = await page.evaluate(async ({ tools, pieces }) => {
      const { ITEMS } = await import('/src/items.js');
      const { TIERS, ARMOR_SETS, TOOL_TYPES, toolStats, armorStats } = await import('/src/content.js');
      const own = Object.values(ITEMS).filter((it) => it && it.mod === 'forgewright');
      const by = Object.fromEntries(own.map((it) => [it.key.split(':')[1], it]));
      const set = (m) => tools.map((t) => { const x = by[`${m}_${t}`]?.tool; return x ? [x.tier, x.speed, x.dur, x.dmg] : null; });
      if (JSON.stringify(tools) !== JSON.stringify(TOOL_TYPES)) throw new Error(`tool types differ from the game's: ${TOOL_TYPES}`);
      const gameSet = (t) => TOOL_TYPES.map((type) => { const x = toolStats(type, t); return [x.tier, x.speed, x.dur, x.dmg]; });
      const armor = (m) => pieces.map((p) => { const a = by[`${m}_${p}`]?.armor; return a ? [a.points, a.dur] : null; });
      const gameArmor = (s) => [0, 1, 2, 3].map((i) => { const a = armorStats(i, s); return [a.points, a.dur]; });
      return {
        keys: own.map((it) => it.key), brass: set('brass'), silver: set('silver'), brassArmor: armor('brass'), silverArmor: armor('silver'),
        gameTools: TIERS.map(gameSet), gameArmor: ARMOR_SETS.map(gameArmor),
        sky: gameSet(TIERS.find((t) => t.key === 'sky')), skyArmor: gameArmor(ARMOR_SETS.find((s) => s.key === 'SKY')),
      };
    }, { tools: TOOLS, pieces: PIECES });
    check('forgewright: brass tools are tier 4 and silver tools tier 5', stats.brass.every((s) => s && s[0] === 4) && stats.silver.every((s) => s && s[0] === 5),
      J({ brass: stats.brass, silver: stats.silver }));
    const sets = [stats.brass, stats.silver, stats.brassArmor, stats.silverArmor];
    const equalGame = sets.filter((s, i) => (i < 2 ? stats.gameTools : stats.gameArmor).some((gs) => J(gs) === J(s)));
    check('forgewright: no brass or silver tool set or armor set equals a game set', sets.every((s) => s.every(Boolean)) && equalGame.length === 0, J({ equalGame, sets }));
    const above = [];
    for (const s of [stats.brass, stats.silver]) s.forEach((row, i) => row && row.forEach((v, j) => { if (v > stats.sky[i][j]) above.push(`${J(row)} > sky ${J(stats.sky[i])}`); }));
    for (const s of [stats.brassArmor, stats.silverArmor]) s.forEach((row, i) => row && row.forEach((v, j) => { if (v > stats.skyArmor[i][j]) above.push(`${J(row)} > sky ${J(stats.skyArmor[i])}`); }));
    check('forgewright: no brass or silver number beats skyglass', above.length === 0, above.join('; '));
    const metals = stats.keys.filter((k) => /copper|bronze/.test(k));
    check('forgewright: no forgewright item key contains copper or bronze', stats.keys.length === 18 && metals.length === 0, `${metals.join(', ')} (of ${stats.keys.length})`);

    // Harvesting in Survival: iron ore and skyglass ore (ORE) with a brass and a silver pickaxe, against the game's ore table.
    const mined = await page.evaluate(async (ids) => {
      const { ORES } = await import('/src/content.js');
      const { world, player, inv, entities, breakBlock } = window.game;
      player.mode = 'survival';
      const p = [Math.floor(player.pos[0]) + 2, Math.floor(player.pos[1]) + 6, Math.floor(player.pos[2])];
      const dig = (ore, pick) => {
        inv.slots.fill(null);
        for (let i = 0; i < 9; i++) inv.slots[i] = { id: pick, count: 1, dur: 100 };
        entities.items.length = 0;
        world.setBlock(...p, ore);
        breakBlock({ hit: p, id: ore, normal: [0, 1, 0] });
        const gone = world.getBlock(...p) === 0;
        const drops = entities.items.map((it) => [it.id, it.count]);
        entities.items.length = 0;
        return { gone, drops };
      };
      const tier = (block) => ORES.find((o) => o.block === block)?.tier;
      return {
        ironTier: tier('IRON_ORE'), skyTier: tier('ORE'),
        brassIron: dig(ids.IRON_ORE, ids['forgewright:brass_pickaxe']), brassSky: dig(ids.ORE, ids['forgewright:brass_pickaxe']),
        silverSky: dig(ids.ORE, ids['forgewright:silver_pickaxe']),
      };
    }, ids);
    check('forgewright: a brass pickaxe (tier 4) harvests the game\'s iron ore', mined.ironTier <= 4 && mined.brassIron.gone && J(mined.brassIron.drops) === J([[ids.RAW_IRON, 1]]), J(mined));
    check('forgewright: the game\'s ore table puts skyglass ore at tier 5; a brass pickaxe breaks it with no drop', mined.skyTier === 5 && mined.brassSky.gone && mined.brassSky.drops.length === 0, J(mined));
    check('forgewright: a silver pickaxe (tier 5) harvests the game\'s skyglass ore', mined.silverSky.gone && mined.silverSky.drops.length > 0 && mined.silverSky.drops.every(([id]) => id === ids.SHARD), J(mined));

    // Wearing the four brass pieces: the armor points they declare, on the player and in the HUD.
    const worn = await page.evaluate(async ({ ids, pieces }) => {
      const { ITEMS } = await import('/src/items.js');
      const { inv, player } = window.game;
      player.mode = 'survival';
      const declared = pieces.reduce((n, p) => n + (ITEMS[ids[`forgewright:brass_${p}`]]?.armor?.points || 0), 0);
      pieces.forEach((p, i) => { const id = ids[`forgewright:brass_${p}`]; inv.armor[i] = id ? { id, count: 1, dur: ITEMS[id].armor?.dur ?? 1 } : null; });
      await new Promise((r) => { let k = 0; const f = () => (++k >= 5 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      const el = document.getElementById('armor');
      const shields = [...el.querySelectorAll('img')].reduce((n, img) => n + (img.dataset.fill === 'full' ? 2 : img.dataset.fill === 'half' ? 1 : 0), 0);
      const points = player.armor.points();
      inv.armor.fill(null);
      return { declared, points, shields, hudShown: !el.hidden };
    }, { ids, pieces: PIECES });
    check('forgewright: wearing the four brass pieces gives the armor points they declare (player and HUD)',
      worn.declared > 0 && worn.points === worn.declared && worn.hudShown && worn.shields === worn.declared, J(worn));

    // The brass hoe tills dirt.
    const till = await page.evaluate((ids) => {
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      const p = player.pos.map(Math.floor);
      const ox = p[0] + 40, oy = p[1] + 30, oz = p[2];
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = -2; y <= 3; y++) world.setBlock(ox + x, oy + y, oz + z, y < 0 ? ids.DIRT : ids.AIR);
      player.pos = [ox + 0.5, oy + 0.01, oz + 2.5]; player.vel = [0, 0, 0]; player.flying = true;
      const sel = window.game.ui.game.getSelected();
      inv.slots.fill(null);
      inv.slots[sel] = ids['forgewright:brass_hoe'] ? { id: ids['forgewright:brass_hoe'], count: 1, dur: 100 } : null;
      const q = [ox, oy - 1, oz];
      const used = window.game.useHeld({ hit: q, normal: [0, 1, 0], id: world.getBlock(...q), point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
      return { used, block: world.getBlock(...q), dur: inv.slots[sel]?.dur };
    }, ids);
    check('forgewright: the brass hoe tills dirt into farmland', till.used === true && [ids.FARMLAND, ids.FARMLAND_WET].includes(till.block), J(till));

    // The achievement: craft the four brass armor pieces at a crafting table, through its screen, in Survival.
    const T = await page.evaluate((ids) => {
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      player.flying = false;
      inv.slots.fill(null);
      const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2]) + 1];
      world.setBlock(...p, ids.CRAFTING_TABLE);
      return p;
    }, ids);
    await page.evaluate((p) => { document.getElementById('menu').hidden = true; window.game.openBlock(...p); }, T);
    await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
    // Silver boots first, then brass helmet, chestplate, leggings: a mixed set of four (3 brass + 1 silver) earns nothing.
    // Then the brass boots complete the brass set.
    const steps = [['silver', 'boots'], ['brass', 'helmet'], ['brass', 'chestplate'], ['brass', 'leggings'], ['brass', 'boots']];
    const earnedAfter = [];
    for (const [metal, piece] of steps) {
      await page.evaluate(({ shape, ingot }) => {
        const { ui } = window.game;
        shape.join('').split('').forEach((c, i) => { ui.tableGrid.cells[i] = c === 'M' ? { id: ingot, count: 1 } : null; });
        ui.afterChange();
      }, { shape: SHAPES[piece], ingot: METALS[metal] });
      await page.click('#bs-out .slot', { modifiers: ['Shift'], timeout: 5000 }).catch(() => {});
      const last = metal === 'brass' && piece === 'boots';
      if (!last) await page.waitForFunction((id) => window.game.inv.countOf(id) === 1, F(`${metal}_${piece}`), { timeout: 5000 }).catch(() => {});
      earnedAfter.push(last
        ? await page.waitForFunction(() => window.game.achievements.tracker.has('forgewright:full_kit'), null, { timeout: 10000 }).then(() => true, () => false)
        : await page.evaluate(() => window.game.achievements.tracker.has('forgewright:full_kit')));
    }
    const got = await page.evaluate(({ ids, steps }) => steps.map(([m, p]) => window.game.inv.countOf(ids[`forgewright:${m}_${p}`])), { ids, steps });
    check('forgewright: a mixed set (3 brass + 1 silver) does not earn Fully Fitted', J(earnedAfter.slice(0, 4)) === J([false, false, false, false]) && J(got.slice(0, 4)) === J([1, 1, 1, 1]),
      J({ earnedAfter, got }));
    check('forgewright: crafting the fourth piece of a brass armor set earns Fully Fitted', earnedAfter[4] === true && got[4] === 1, J({ earnedAfter, got }));
    await page.keyboard.press('KeyE');
    check('forgewright: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

/**
 * Crafts once at a crafting table through its screen, in Survival: lays `cells` (9 ids or nulls,
 * row-major) in the table grid, shift-clicks the output, waits for `achievement` ('mod:key').
 * Returns { before, earned }. Closes the screen.
 */
async function tableCraft(page, ids, cells, achievement) {
  const T = await page.evaluate((ids) => {
    const { world, player, inv } = window.game;
    player.mode = 'survival';
    player.flying = false;
    inv.slots.fill(null);
    const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2]) + 1];
    world.setBlock(...p, ids.CRAFTING_TABLE);
    return p;
  }, ids);
  await page.evaluate((p) => { document.getElementById('menu').hidden = true; window.game.openBlock(...p); }, T);
  await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
  const before = await page.evaluate((a) => window.game.achievements.tracker.has(a), achievement);
  await page.evaluate((cells) => {
    const { ui } = window.game;
    cells.forEach((id, i) => { ui.tableGrid.cells[i] = id ? { id, count: 1 } : null; });
    ui.afterChange();
  }, cells);
  await page.click('#bs-out .slot', { modifiers: ['Shift'], timeout: 5000 }).catch(() => {});
  const earned = await page.waitForFunction((a) => window.game.achievements.tracker.has(a), achievement, { timeout: 10000 }).then(() => true, () => false);
  await page.keyboard.press('KeyE');
  return { before, earned };
}

/**
 * In the page: places each id through the game's placing code on top of its own floor cell, the
 * player standing clear and looking north. Returns [{ id, placed, got, shape, half, facing, joined }]
 * per id; for the ids in `again` it places the same block a second time on the first and `joined`
 * is what the cell holds after that.
 */
const placeEachSrc = `async (ids, list, again) => {
  const { BLOCKS } = await import('/src/blocks.js');
  const game = window.game, { world, player } = game;
  player.mode = 'creative'; player.flying = true; player.vel = [0, 0, 0];
  const start = player.pos.slice(), p0 = start.map(Math.floor);
  const ox = p0[0] - 6, oy = p0[1] + 40, oz = p0[2] - 12;
  const out = [];
  list.forEach((id, n) => {
    if (!BLOCKS[id]) { out.push({ id, placed: false }); return; }
    const x = ox + (n % 7) * 2, z = oz + Math.floor(n / 7) * 6; // rows of 7, inside the loaded chunks
    for (let y = -1; y <= 2; y++) world.setBlock(x, oy + y, z, y < 0 ? ids.STONE : ids.AIR);
    player.pos = [x + 0.5, oy + 0.01, z + 4.5]; player.yaw = 0; player.pitch = -0.3; // looking north (-z)
    const hit = (h) => ({ hit: h, normal: [0, 1, 0], id: world.getBlock(...h), point: [h[0] + 0.5, h[1] + 1, h[2] + 0.5] });
    const placed = game.placeBlock(hit([x, oy - 1, z]), id);
    let got = world.getBlock(x, oy, z);
    let joined = null;
    if (again.includes(id)) { game.placeBlock(hit([x, oy, z]), id); joined = world.getBlock(x, oy, z); }
    out.push({ id, placed, got, shape: BLOCKS[got]?.shape, half: BLOCKS[got]?.half, facing: BLOCKS[got]?.facing, joined });
  });
  player.pos = start; player.vel = [0, 0, 0];
  return out;
}`;

// ---------- masons_palette: chiseled, tile and pillar forms of five game stones craft and place; tile slabs and stairs ----------
if (MODS2.includes('masons_palette')) {
  await withMods(['masons_palette'], async (g, ids) => {
    const page = g.page;
    const M = (k) => ids[`masons_palette:${k}`];
    const J = (x) => JSON.stringify(x);
    // The five families: the game's raw, polished and bricks of each.
    const FAMILIES = {
      stone: ['STONE', 'POLISHED_STONE', 'STONE_BRICKS'], slate: ['SLATE', 'POLISHED_SLATE', 'SLATE_BRICKS'],
      granite: ['GRANITE', 'POLISHED_GRANITE', 'GRANITE_BRICKS'], marble: ['MARBLE', 'POLISHED_MARBLE', 'MARBLE_BRICKS'],
      basalt: ['BASALT', 'POLISHED_BASALT', 'BASALT_BRICKS'],
    };
    // What each recipe is: [mod key, grid width, cells as letters, output count]. P polished, K bricks, T tiles.
    const recipes = [];
    for (const [f, [, P, K]] of Object.entries(FAMILIES)) {
      const L = { P: ids[P], K: ids[K], T: M(`${f}_tiles`) };
      const cells = (s) => [...s].map((c) => (c === '.' ? null : L[c]));
      recipes.push([`chiseled_${f}`, 3, cells('K..K.....'), 2], [`chiseled_${f}`, 2, cells('.K.K'), 2]);
      recipes.push([`${f}_tiles`, 2, cells('PKKP'), 4]);
      recipes.push([`${f}_pillar`, 3, cells('.P..P..P.'), 3]);
      recipes.push([`${f}_tile_slab`, 3, cells('......TTT'), 6]);
      recipes.push([`${f}_tile_stairs`, 3, cells('T..TT.TTT'), 4]);
    }
    const r = await page.evaluate(async ({ ids, recipes }) => {
      const { CraftGrid } = await import('/src/screens.js');
      const { BLOCKS } = await import('/src/blocks.js');
      const { EXTRA_ORES } = await import('/src/world.js');
      const make = (w, cells) => {
        const grid = new CraftGrid(w);
        cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
        const res = grid.result();
        return res ? res.out : null;
      };
      const made = recipes.map(([k, w, cells]) => make(w, cells));
      const own = [];
      BLOCKS.forEach((b, i) => { if (b && b.mod === 'masons_palette' && !b.key.includes('~')) own.push([b.key.split(':')[1], b.shape, b.base === undefined ? null : BLOCKS[b.base].key]); });
      return {
        made, own,
        ores: EXTRA_ORES.filter((o) => BLOCKS[o.block]?.mod === 'masons_palette').length,
        stoneSquare: make(2, [ids.STONE, ids.STONE, ids.STONE, ids.STONE]),
      };
    }, { ids, recipes });
    const wrong = recipes.map(([k, w, , n], i) => (M(k) !== undefined && J(r.made[i]) === J([M(k), n]) ? null : `${k} (${w}x${w}): ${J(r.made[i])}`)).filter(Boolean);
    check(`masons_palette: all ${recipes.length} recipes (chiseled, tiles, pillar, tile slab, tile stairs of 5 families) craft from the family's game stone`,
      wrong.length === 0, wrong.join('; '));
    const full = r.own.filter(([, shape]) => shape === 'cube');
    check('masons_palette: 15 full blocks (chiseled, tiles, pillar of 5 families) and a slab and stairs of each tile block; no ores',
      full.length === 15 && r.own.length === 25 && r.ores === 0, J(r));
    check('masons_palette: tile slabs join into their tile block (full)', Object.keys(FAMILIES).every((f) => r.own.some(([k, , base]) => k === `${f}_tile_slab` && base === `masons_palette:${f}_tiles`)), J(r.own));
    check('masons_palette: 4 game Stone in a square still make 4 of the game\'s Polished Stone', J(r.stoneSquare) === J([ids.POLISHED_STONE, 4]), J(r.stoneSquare));
    const names = r.own.map(([k]) => k);
    const gameStones = names.filter((k) => /^(polished_|cobble|mossy|sandstone|limestone|stone_bricks)|_bricks$/.test(k) || Object.keys(FAMILIES).includes(k));
    check('masons_palette: registers none of the game\'s stones, polished or brick forms', gameStones.length === 0, gameStones.join(', '));

    // Each block places through the game's placing code; slabs and stairs report their shape.
    const fulls = full.map(([k]) => M(k));
    const slabs = Object.keys(FAMILIES).map((f) => M(`${f}_tile_slab`)), stairs = Object.keys(FAMILIES).map((f) => M(`${f}_tile_stairs`));
    const placed = await page.evaluate(`(${placeEachSrc})(${J(ids)}, ${J([...fulls, ...slabs, ...stairs])}, ${J(slabs)})`);
    const at = (id) => placed.find((p) => p.id === id);
    const badFull = fulls.filter((id) => !(at(id)?.placed && at(id).got === id && at(id).shape === 'cube'));
    check('masons_palette: each of the 15 full blocks places', fulls.length === 15 && badFull.length === 0, J(badFull.map(at)));
    const badSlab = Object.keys(FAMILIES).filter((f, i) => {
      const p = at(slabs[i]);
      return !(p?.placed && p.got === slabs[i] && p.shape === 'slab' && p.half === 'bottom' && p.joined === M(`${f}_tiles`));
    });
    check('masons_palette: each tile slab places as a bottom slab (shape slab) and a second one joins it into the tile block', badSlab.length === 0, J(slabs.map(at)));
    const badStairs = stairs.filter((id) => !(at(id)?.placed && at(id).shape === 'stairs' && at(id).facing === 'n' && at(id).got === id));
    check('masons_palette: each tile stairs places facing north (shape stairs)', badStairs.length === 0, J(stairs.map(at)));

    // The achievement: craft a pillar at a crafting table, in Survival.
    const cells = [null, ids.POLISHED_MARBLE, null, null, ids.POLISHED_MARBLE, null, null, ids.POLISHED_MARBLE, null];
    const a = await tableCraft(page, ids, cells, 'masons_palette:raised_in_stone');
    const got = await page.evaluate((id) => (id == null ? 0 : window.game.inv.countOf(id)), M('marble_pillar'));
    check('masons_palette: crafting a pillar at a crafting table earns Raised in Stone', !a.before && a.earned && got === 3, J({ ...a, got }));
    check('masons_palette: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- timberwright: parquet, shingles, crate, bookshelf, lattice from any wood; shingle slab and stairs ----------
if (MODS2.includes('timberwright')) {
  await withMods(['timberwright'], async (g, ids) => {
    const page = g.page;
    const W = (k) => ids[`timberwright:${k}`];
    const J = (x) => JSON.stringify(x);
    // [mod key, grid width, cells as letters, output count]. P planks, L leaves, S stick, C coal, H charcoal, Q shingles.
    const recipes = [];
    for (const wood of ['MAPLE', 'MANGROVE']) {
      const L = { P: ids[`${wood}_PLANKS`], L: ids[`${wood}_LEAVES`], S: ids.STICK, C: ids.COAL, H: ids.CHARCOAL };
      const cells = (s) => [...s].map((c) => (c === '.' ? null : L[c]));
      recipes.push(
        [wood, 'parquet', 3, cells('PP..PP...'), 4],
        [wood, 'shingles', 2, cells('PPPC'), 4], [wood, 'shingles', 2, cells('PPHP'), 4],
        [wood, 'crate', 3, cells('PSPP.PPSP'), 1],
        [wood, 'bookshelf', 3, cells('PPPLLLPPP'), 1],
        [wood, 'lattice', 3, cells('S.S.P.S.S'), 4],
      );
    }
    const r = await page.evaluate(async ({ ids, recipes, Q }) => {
      const { CraftGrid } = await import('/src/screens.js');
      const { BLOCKS } = await import('/src/blocks.js');
      const make = (w, cells) => {
        const grid = new CraftGrid(w);
        cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
        const res = grid.result();
        return res ? res.out : null;
      };
      const own = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'timberwright' && !b.key.includes('~')) own.push([b.key.split(':')[1], b.shape, b.base === undefined ? null : BLOCKS[b.base].key]); });
      return {
        made: recipes.map(([, , w, cells]) => make(w, cells)), own,
        birchSquare: make(2, [ids.BIRCH_PLANKS, ids.BIRCH_PLANKS, ids.BIRCH_PLANKS, ids.BIRCH_PLANKS]),
        mapleSquare: make(2, [ids.MAPLE_PLANKS, ids.MANGROVE_PLANKS, ids.MAPLE_PLANKS, ids.MANGROVE_PLANKS]),
        slab: make(3, [null, null, null, null, null, null, Q, Q, Q]),
        stairs: make(3, [Q, null, null, Q, Q, null, Q, Q, Q]),
      };
    }, { ids, recipes, Q: W('shingles') });
    for (const wood of ['MAPLE', 'MANGROVE']) {
      const wrong = recipes.map(([w, k, , , n], i) => (w !== wood || (W(k) !== undefined && J(r.made[i]) === J([W(k), n])) ? null : `${k}: ${J(r.made[i])}`)).filter(Boolean);
      check(`timberwright: parquet, shingles (coal and charcoal), crate, bookshelf and lattice each craft from ${wood} planks`, wrong.length === 0, wrong.join('; '));
    }
    check('timberwright: 4 Birch Planks in a square make the game\'s Crafting Table (and mixed planks too)',
      J(r.birchSquare) === J([ids.CRAFTING_TABLE, 1]) && J(r.mapleSquare) === J([ids.CRAFTING_TABLE, 1]), J([r.birchSquare, r.mapleSquare]));
    check('timberwright: shingles make 6 shingle slabs and 4 shingle stairs', J(r.slab) === J([W('shingle_slab'), 6]) && J(r.stairs) === J([W('shingle_stairs'), 4]), J([r.slab, r.stairs]));
    const keys = r.own.map(([k]) => k).sort();
    check('timberwright: registers the five wooden blocks and a shingle slab and stairs, no planks',
      J(keys) === J(['bookshelf', 'crate', 'lattice', 'parquet', 'shingle_slab', 'shingle_stairs', 'shingles']) && r.own.some(([k, , base]) => k === 'shingle_slab' && base === 'timberwright:shingles'),
      J(r.own));

    // The shingle slab and stairs place and report their shape.
    const list = [W('shingle_slab'), W('shingle_stairs'), W('parquet'), W('lattice')];
    const placed = await page.evaluate(`(${placeEachSrc})(${J(ids)}, ${J(list)}, ${J([W('shingle_slab')])})`);
    const [slab, stairs, parquet, lattice] = placed;
    check('timberwright: a shingle slab places as a bottom slab (shape slab) and a second one joins it into shingles',
      slab.placed && slab.got === W('shingle_slab') && slab.shape === 'slab' && slab.half === 'bottom' && slab.joined === W('shingles'), J(slab));
    check('timberwright: shingle stairs place facing north (shape stairs)', stairs.placed && stairs.got === W('shingle_stairs') && stairs.shape === 'stairs' && stairs.facing === 'n', J(stairs));
    check('timberwright: parquet and lattice place', parquet.placed && parquet.got === W('parquet') && lattice.placed && lattice.got === W('lattice'), J([parquet, lattice]));

    // The achievement: craft shingle stairs at a crafting table, in Survival.
    const Q = W('shingles');
    const a = await tableCraft(page, ids, [Q, null, null, Q, Q, null, Q, Q, Q], 'timberwright:raise_the_roof');
    const got = await page.evaluate((id) => (id == null ? 0 : window.game.inv.countOf(id)), W('shingle_stairs'));
    check('timberwright: crafting shingle stairs at a crafting table earns Raise the Roof', !a.before && a.earned && got === 4, J({ ...a, got }));
    check('timberwright: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

summary();

// The Haven Unbound mods (3.x, mod API 2.0) in the real game, single-player: both sides of every
// mod run in the page. With two players on a server: mods2online.mjs.
// BLOCKHAVEN_MODS=/path/to/mods node tests/e2e/mods2.mjs
// Takes the mods in that folder whose version is 3.x (the published 1.x and 2.x files have mods.mjs).
//
// How to add a section (one per task; append it above the summary() call at the bottom):
//
//   // ---------- <mod id>: <what it proves> ----------
//   if (want('<mod id>')) {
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
//   withMods(ids, fn, { init })  starts the game with loadSet(ids) and calls fn(g, idsMap); closes the game
//                   afterwards and returns what fn returned. g is lib.mjs's startGame result
//                   ({ page, errors, logs, ... }); idsMap maps every vanilla name (STONE, STICK) and
//                   every mod:key to its number.
//   noProblems(g)   true when every mod of the load set loaded ok and the game logged no mod warning
//                   and no error; problems(g) lists what is wrong (for check's info).
//   want(id)        whether a section runs: the mod is in the folder, and MODS2_ONLY (a comma list of
//                   section ids, 'base' and 'all' included) is unset or names it.
// Each withMods starts its own browser: one at a time, never two at once.
// MODS2_ONLY=brassworks,base runs just those sections, for working on one mod.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  if (/^3\./.test(String(m.version))) man[id] = m;
}
const MODS2 = Object.keys(man).sort();
if (!MODS2.length) { console.log('no 3.x mods yet'); process.exit(0); }
console.log(`game ${VERSION}: ${MODS2.length} 3.x mods: ${MODS2.join(', ')}`);
const ONLY = process.env.MODS2_ONLY ? process.env.MODS2_ONLY.split(',').map((s) => s.trim()) : null;
const want = (id) => (id === 'base' || id === 'all' || id === 'oldworld' || MODS2.includes(id)) && (!ONLY || ONLY.includes(id));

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
async function withMods(ids, fn, { init = null } = {}) {
  const order = loadSet(ids);
  const host = (base) => ({
    // As the desktop game passes them: modApi read from each mod's blockhaven.mod.json.
    mods: order.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, environment: man[id].environment, base: `${base}_mods/${id}/`, entrypoints: man[id].entrypoints })),
    playerName: 'Tester',
    gameVersion: VERSION,
  });
  const g = await startGame({ query: '?seed=e2e', host, modsDir: path.resolve(MODS), init });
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

/**
 * Waits `s` seconds of game time: frames' dt as the game's loop takes it (at most 0.05 s a frame,
 * src/main.js), since a headless browser can draw far fewer frames than real time needs. With
 * `until` (an expression evaluated in the page after each frame) it resolves as soon as that is
 * true. Resolves true, or false when `until` never became true in `s` game seconds.
 */
function gameWait(page, s, until = null) {
  return page.evaluate(`new Promise((done) => {
    let acc = 0, last = performance.now();
    const f = (now) => {
      acc += Math.min(0.05, (now - last) / 1000); last = now;
      ${until ? `if (${until}) { done(true); return; }` : ''}
      if (acc >= ${Number(s)}) done(${until ? 'false' : 'true'}); else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  })`);
}

// ---------- base: every 2.x mod loads alone (smallest set) and all load together ----------
if (want('base')) {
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
}

// ---------- deepvein_ores: zinc ore in the world, its tier, smelting, brass, storage, no game metals ----------
if (want('deepvein_ores')) {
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
      // Zinc ore has two rows (its own band, and the Deepstone layer where its deep form takes over in
      // Deepstone, mod API 1.4); deep zinc ore lies only in a row that names it as `deep`.
      const rowsOf = (match) => EXTRA_ORES.filter(match).map((o) => [o.minY, o.maxY]);
      const all = { zinc: rowsOf((r) => r.block === zinc), deep: rowsOf((r) => r.deep === deep) };
      const rows = { zinc: all.zinc[0] || null, deep: all.deep[0] || null, deepRows: EXTRA_ORES.filter((r) => r.deep === deep).map((r) => ({ block: r.block, minY: r.minY, maxY: r.maxY })) };
      const inside = (k, y) => all[k].some(([lo, hi]) => y >= lo && y <= hi);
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
          if (!inside(k, y)) outside[k].push(y);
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
    check('deepvein_ores: deep zinc ore is the deep form (mod API 1.4 `deep`) of a zinc ore row in the Deepstone layer (y 12 to 44), not a row of its own',
      JSON.stringify(gen.rows.deepRows) === JSON.stringify([{ block: ids['deepvein_ores:zinc_ore'], minY: 12, maxY: 44 }]), JSON.stringify(gen.rows.deepRows));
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
    // 2.1.1: taking a brass block apart into nine ingots does not earn it.
    await page.evaluate((ids) => {
      const { ui } = window.game;
      ui.tableGrid.cells.fill(null);
      ui.tableGrid.cells[4] = { id: ids['deepvein_ores:brass_block'], count: 1 };
      ui.afterChange();
    }, ids);
    await page.click('#bs-out .slot', { modifiers: ['Shift'] });
    await page.waitForTimeout(500);
    const fromBlock = await page.evaluate(({ id }) => [window.game.inv.countOf(id), window.game.achievements.tracker.has('deepvein_ores:brass_tacks')], { id: D('brass_ingot') });
    check('deepvein_ores 2.1.1: taking a brass block apart gives 9 ingots and does not earn Brass Tacks', JSON.stringify(fromBlock) === '[9,false]', JSON.stringify(fromBlock));
    await page.evaluate((ids) => {
      const { ui } = window.game;
      [ids.COPPER_INGOT, ids['deepvein_ores:zinc_ingot'], null, ids.COPPER_INGOT, ids['deepvein_ores:zinc_ingot']]
        .forEach((id, i) => { ui.tableGrid.cells[i] = id ? { id, count: 1 } : null; });
      ui.afterChange();
    }, ids);
    await page.click('#bs-out .slot', { modifiers: ['Shift'] });
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('deepvein_ores:brass_tacks'), null, { timeout: 10000 }).then(() => true, () => false);
    const got = await page.evaluate((id) => window.game.inv.countOf(id), D('brass_ingot'));
    check('deepvein_ores: alloying the first brass ingots earns Brass Tacks', !before && earned && got === 9 + 4, JSON.stringify({ before, earned, got }));
    await page.keyboard.press('KeyE');
    check('deepvein_ores: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- compact_blocks: each compressed block crafts and uncrafts; nine coal make the game's block ----------
if (want('compact_blocks')) {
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
    // The achievement: craft Double Compressed Cobblestone at a crafting table, through its screen, in Survival.
    const cc = ids['compact_blocks:compressed_cobble'];
    const packed = await tableCraft(g.page, ids, new Array(9).fill(cc), 'compact_blocks:packed_tight');
    const doubles = await g.page.evaluate((id) => window.game.inv.countOf(id), ids['compact_blocks:double_compressed_cobble']);
    check('compact_blocks: crafting Double Compressed Cobblestone earns Packed Tight', !packed.before && packed.earned && doubles === 1, JSON.stringify({ ...packed, doubles }));
    check('compact_blocks: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- forgewright: brass and silver tools and armor craft, harvest, wear, till; a full set earns the achievement ----------
if (want('forgewright')) {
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
    // Fully Fitted (mod API 1.4: api.player.armor and armorChanged) is earned by wearing a full set of
    // one metal in Survival: not in Creative, not for a mixed set.
    const worn = await page.evaluate(async ({ ids, pieces }) => {
      const { ITEMS } = await import('/src/items.js');
      const { inv, player, achievements } = window.game;
      const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      const stack = (id) => (id ? { id, count: 1, dur: ITEMS[id].armor?.dur ?? 1 } : null);
      const wear = (metals) => pieces.forEach((p, i) => { inv.armor[i] = stack(ids[`forgewright:${metals[i]}_${p}`]); });
      const has = () => achievements.tracker.has('forgewright:full_kit');
      const before = has();
      player.mode = 'creative';
      wear(['brass', 'brass', 'brass', 'brass']);
      await frames(10);
      const creative = has();
      inv.armor.fill(null);
      await frames(3);
      player.mode = 'survival';
      wear(['brass', 'brass', 'brass', 'silver']);
      await frames(10);
      const mixed = has();
      const declared = pieces.reduce((n, p) => n + (ITEMS[ids[`forgewright:brass_${p}`]]?.armor?.points || 0), 0);
      wear(['brass', 'brass', 'brass', 'brass']);
      await frames(5);
      const el = document.getElementById('armor');
      const shields = [...el.querySelectorAll('img')].reduce((n, img) => n + (img.dataset.fill === 'full' ? 2 : img.dataset.fill === 'half' ? 1 : 0), 0);
      const points = player.armor.points();
      const full = has();
      inv.armor.fill(null);
      return { declared, points, shields, hudShown: !el.hidden, before, creative, mixed, full };
    }, { ids, pieces: PIECES });
    check('forgewright: wearing the four brass pieces gives the armor points they declare (player and HUD)',
      worn.declared > 0 && worn.points === worn.declared && worn.hudShown && worn.shields === worn.declared, J(worn));
    check('forgewright: a full brass set worn in Creative, or a mixed set (3 brass + 1 silver) worn in Survival, does not earn Fully Fitted',
      worn.before === false && worn.creative === false && worn.mixed === false, J(worn));
    check('forgewright: wearing a full brass set in Survival earns Fully Fitted', worn.full === true, J(worn));

    // The brass hoe tills dirt.
    const till = await page.evaluate((ids) => {
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      const p = player.pos.map(Math.floor);
      const ox = p[0] + 40, oy = p[1] + 30, oz = p[2];
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = -2; y <= 3; y++) world.setBlock(ox + x, oy + y, oz + z, y < 0 ? ids.DIRT : ids.AIR);
      player.pos = [ox + 0.5, oy + 0.01, oz + 2.5]; player.vel = [0, 0, 0]; player.fly = true;
      const sel = window.game.ui.game.getSelected();
      inv.slots.fill(null);
      inv.slots[sel] = ids['forgewright:brass_hoe'] ? { id: ids['forgewright:brass_hoe'], count: 1, dur: 100 } : null;
      const q = [ox, oy - 1, oz];
      const used = window.game.useHeld({ hit: q, normal: [0, 1, 0], id: world.getBlock(...q), point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
      return { used, block: world.getBlock(...q), dur: inv.slots[sel]?.dur };
    }, ids);
    check('forgewright: the brass hoe tills dirt into farmland', till.used === true && [ids.FARMLAND, ids.FARMLAND_WET].includes(till.block), J(till));

    // The armor pieces craft at a crafting table, through its screen, in Survival.
    const T = await page.evaluate((ids) => {
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      player.fly = false;
      inv.slots.fill(null);
      const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2]) + 1];
      world.setBlock(...p, ids.CRAFTING_TABLE);
      return p;
    }, ids);
    await page.evaluate((p) => { document.getElementById('menu').hidden = true; window.game.openBlock(...p); }, T);
    await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
    const steps = [['silver', 'boots'], ['brass', 'helmet'], ['brass', 'chestplate'], ['brass', 'leggings'], ['brass', 'boots']];
    const stepErrors = [];
    for (const [metal, piece] of steps) {
      await page.evaluate(({ shape, ingot }) => {
        const { ui } = window.game;
        shape.join('').split('').forEach((c, i) => { ui.tableGrid.cells[i] = c === 'M' ? { id: ingot, count: 1 } : null; });
        ui.afterChange();
      }, { shape: SHAPES[piece], ingot: METALS[metal] });
      await page.click('#bs-out .slot', { modifiers: ['Shift'], timeout: 5000 }).catch((e) => stepErrors.push(`${metal} ${piece}: click on the output failed: ${e.message.split('\n')[0]}`));
      await page.waitForFunction((id) => window.game.inv.countOf(id) === 1, F(`${metal}_${piece}`), { timeout: 5000 })
        .catch((e) => stepErrors.push(`${metal} ${piece}: not in the inventory: ${e.message.split('\n')[0]}`));
    }
    const got = await page.evaluate(({ ids, steps }) => steps.map(([m, p]) => window.game.inv.countOf(ids[`forgewright:${m}_${p}`])), { ids, steps });
    check('forgewright: silver boots and the four brass armor pieces craft at a crafting table', J(got) === J([1, 1, 1, 1, 1]) && stepErrors.length === 0, J({ got, stepErrors }));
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
    player.fly = false;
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
  let clickError = null;
  await page.click('#bs-out .slot', { modifiers: ['Shift'], timeout: 5000 }).catch((e) => { clickError = `click on the table output failed: ${e.message.split('\n')[0]}`; });
  const earned = await page.waitForFunction((a) => window.game.achievements.tracker.has(a), achievement, { timeout: 10000 }).then(() => true, () => false);
  await page.keyboard.press('KeyE');
  return { before, earned, ...(clickError ? { clickError } : {}) };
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
  player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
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
if (want('masons_palette')) {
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

    // Pillars (mod API 1.4 shape pillar) lie along the side they are placed against: on the ground
    // upright, against an east or west face east-west (~x), against a north or south face north-south (~z).
    const lie = await page.evaluate(({ ids, keys }) => {
      const game = window.game, { world, player } = game;
      player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
      const p0 = player.pos.map(Math.floor);
      const out = [];
      keys.forEach((k, n) => {
        const x = p0[0] + 4 + n * 4, y = p0[1] + 45, z = p0[2] + 8;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) world.setBlock(x + dx, y + dy, z + dz, ids.AIR);
        world.setBlock(x, y, z, ids.STONE);
        player.pos = [x + 0.5, y + 3, z + 3.5];
        const put = (normal) => {
          const t = [x + normal[0], y + normal[1], z + normal[2]];
          game.placeBlock({ hit: [x, y, z], normal, id: ids.STONE, point: [x + 0.5 + normal[0] * 0.5, y + 0.5 + normal[1] * 0.5, z + 0.5 + normal[2] * 0.5] }, ids[`masons_palette:${k}`]);
          return world.getBlock(...t);
        };
        out.push({ k, up: put([0, 1, 0]), east: put([1, 0, 0]), south: put([0, 0, 1]) });
      });
      return out;
    }, { ids, keys: Object.keys(FAMILIES).map((f) => `${f}_pillar`) });
    const badLie = lie.filter((l) => l.up !== M(l.k) || l.east !== M(`${l.k}~x`) || l.south !== M(`${l.k}~z`));
    check('masons_palette: each pillar stands upright on the ground and lies east-west or north-south against a wall (forms ~x, ~z)',
      lie.length === 5 && badLie.length === 0, J({ badLie, lie }));

    // The achievement: craft a pillar at a crafting table, in Survival.
    const cells = [null, ids.POLISHED_MARBLE, null, null, ids.POLISHED_MARBLE, null, null, ids.POLISHED_MARBLE, null];
    const a = await tableCraft(page, ids, cells, 'masons_palette:raised_in_stone');
    const got = await page.evaluate((id) => (id == null ? 0 : window.game.inv.countOf(id)), M('marble_pillar'));
    check('masons_palette: crafting a pillar at a crafting table earns Raised in Stone', !a.before && a.earned && got === 3, J({ ...a, got }));
    check('masons_palette: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- timberwright: parquet, shingles, crate, bookshelf, lattice from any wood; shingle slab and stairs ----------
if (want('timberwright')) {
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

    // The crate (mod API 1.4 storage) opens the game's chest screen, keeps what is put in it, and
    // drops it when broken.
    const crate = await page.evaluate(async (ids) => {
      const game = window.game, { world, player, inv, entities, breakBlock } = game;
      player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
      const p0 = player.pos.map(Math.floor);
      const q = [p0[0] - 4, p0[1] + 50, p0[2] + 6];
      for (let dy = -1; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) world.setBlock(q[0] + dx, q[1] + dy, q[2] + dz, dy < 0 ? ids.STONE : ids.AIR);
      player.pos = [q[0] + 0.5, q[1], q[2] + 2.5];
      const placed = game.placeBlock({ hit: [q[0], q[1] - 1, q[2]], normal: [0, 1, 0], id: ids.STONE, point: [q[0] + 0.5, q[1], q[2] + 0.5] }, ids['timberwright:crate']);
      const d = world.dataAt(...q);
      if (d && d.slots) d.slots[3] = { id: ids.APPLE, count: 7 };
      inv.slots.fill(null);
      const used = game.useHeld({ hit: q, normal: [0, 1, 0], id: world.getBlock(...q), point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
      const screen = game.ui.screen;
      if (game.ui.screen) game.ui.closeScreen();
      player.mode = 'survival';
      for (let i = 0; i < 9; i++) inv.slots[i] = { id: ids.AXE_IRON, count: 1, dur: 200 };
      entities.items.length = 0;
      breakBlock({ hit: q, id: ids['timberwright:crate'], normal: [0, 1, 0] });
      const drops = {};
      for (const it of entities.items) drops[it.id] = (drops[it.id] || 0) + it.count;
      entities.items.length = 0;
      return { placed, slots: d && Array.isArray(d.slots) ? d.slots.length : null, used, screen, drops };
    }, ids);
    check('timberwright: the crate holds 27 stacks, opens the game\'s chest screen, and drops what it holds when broken',
      crate.placed && crate.slots === 27 && crate.screen === 'chest' && crate.drops[ids.APPLE] === 7 && crate.drops[W('crate')] === 1, J(crate));

    // The achievement: craft shingle stairs at a crafting table, in Survival.
    const Q = W('shingles');
    const a = await tableCraft(page, ids, [Q, null, null, Q, Q, null, Q, Q, Q], 'timberwright:raise_the_roof');
    const got = await page.evaluate((id) => (id == null ? 0 : window.game.inv.countOf(id)), W('shingle_stairs'));
    check('timberwright: crafting shingle stairs at a crafting table earns Raise the Roof', !a.before && a.earned && got === 4, J({ ...a, got }));
    check('timberwright: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

/**
 * In the page: generates fresh chunks far from the player whose centre column is in one of the
 * biomes asked for (`want`: { biomeKey: how many }), found on a fixed grid of chunk coordinates
 * (so the same chunks at seed e2e every run), and records every block the mods set while each
 * chunk generates (the chunkGenerated hooks). Returns { chunks: [{ cx, cz, biome }], placed:
 * [{ x, y, z, id, before, below, biome, cx, cz }] }: `before` is the cell before the mod set it,
 * `below` the block under it, `biome` the key of its column. The new chunks are dropped afterwards.
 */
const scanChunksSrc = `async (want) => {
  const { GEN_HOOKS, POPULATED } = await import('/src/world.js');
  const { BIOME_KEYS } = await import('/src/biomes.js');
  const { world, player } = window.game;
  const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
  const left = { ...want }, picks = [];
  for (let r = 0; r <= 48 && Object.values(left).some((n) => n > 0); r++) {
    for (let i = -r; i <= r; i++) for (const [dx, dz] of [[i, -r], [i, r], [-r, i], [r, i]]) {
      if (r && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
      const cx = 24 + dx * 7, cz = -24 + dz * 7; // a grid every 7 chunks, centred away from the spawn
      if (Math.abs(cx - pcx) < 12 && Math.abs(cz - pcz) < 12) continue;
      if (picks.some((p) => p.cx === cx && p.cz === cz)) continue;
      const biome = BIOME_KEYS[world.biomeAt(cx * 16 + 8, cz * 16 + 8)];
      if (left[biome] > 0) { left[biome]--; picks.push({ cx, cz, biome }); }
    }
  }
  const hooks = GEN_HOOKS.splice(0), placed = [];
  let at = null;
  GEN_HOOKS.push((raw) => {
    const rec = { ...raw, setBlock: (x, y, z, id) => {
      const before = raw.getBlock(x, y, z), done = raw.setBlock(x, y, z, id);
      if (done) placed.push({ x, y, z, id, before, below: raw.getBlock(x, y - 1, z), biome: BIOME_KEYS[raw.biome(x, z)], cx: at.cx, cz: at.cz });
      return done;
    } };
    for (const h of hooks) h(rec);
  });
  try {
    for (const p of picks) {
      const had = new Set(world.chunks.keys());
      at = p;
      world.ensure(p.cx, p.cz, POPULATED);
      for (const [k, c] of [...world.chunks]) if (!had.has(k) && Math.abs(c.cx - p.cx) <= 1 && Math.abs(c.cz - p.cz) <= 1) world.chunks.delete(k);
    }
  } finally { GEN_HOOKS.length = 0; GEN_HOOKS.push(...hooks); }
  return { chunks: picks, placed };
}`;

// ---------- hearthside_kitchen: the berry bush crop, wild bushes in forests, flour and dishes, no game crops ----------
if (want('hearthside_kitchen')) {
  await withMods(['hearthside_kitchen'], async (g, ids) => {
    const page = g.page;
    const H = (k) => ids[`hearthside_kitchen:${k}`];
    const J = (x) => JSON.stringify(x);
    const content = JSON.parse(fs.readFileSync(path.join(MODS, 'hearthside_kitchen', 'content.json'), 'utf8'));
    const crop = content.crops.berry_bush;
    const ripeKey = `berry_bush~${crop.stages.length - 1}`;

    // What it registers: the crop's stages, berries and flour; nothing of the game's wheat or tomato.
    const reg = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'hearthside_kitchen') keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'hearthside_kitchen') keys.push(it.key.split(':')[1]);
      return { keys, global: typeof globalThis.havenCrops };
    });
    const stages = crop.stages.map((_, i) => (i ? `berry_bush~${i}` : 'berry_bush')); // keys; ids[`hearthside_kitchen:${key}`]
    check('hearthside_kitchen: the berry bush is an api.crops crop with stages berry_bush, ~1 ... (ripe last), planted from berries',
      stages.every((k) => reg.keys.includes(k)) && !reg.keys.includes(`berry_bush~${crop.stages.length}`) && crop.seed === 'hearthside_kitchen:berries'
      && H('berries') !== undefined && H('flour') !== undefined, J(reg.keys));
    const game = reg.keys.filter((k) => /wheat|tomato|bread|soup/.test(k));
    check('hearthside_kitchen: registers no wheat, tomato, bread or tomato soup, and sets no globalThis.havenCrops', game.length === 0 && reg.global === 'undefined', J({ game, global: reg.global }));

    // Planting, growing and breaking, in Survival, on a pad high in open air.
    const farm = await page.evaluate(async ({ ids, stages }) => {
      const { tickCrop } = await import('/src/farming.js');
      const { world, player, inv, entities, breakBlock } = window.game;
      player.mode = 'survival';
      const p = player.pos.map(Math.floor);
      const ox = p[0] - 40, oy = p[1] + 30, oz = p[2];
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = -2; y <= 3; y++) world.setBlock(ox + x, oy + y, oz + z, y < 0 ? ids.DIRT : ids.AIR);
      const F = [ox, oy - 1, oz], D = [ox + 2, oy - 1, oz];
      world.setBlock(...F, ids.FARMLAND);
      player.pos = [ox + 0.5, oy + 0.01, oz + 2.5]; player.vel = [0, 0, 0]; player.fly = true;
      const sel = window.game.ui.game.getSelected();
      inv.slots.fill(null);
      inv.slots[sel] = { id: ids['hearthside_kitchen:berries'], count: 3 };
      const hit = (q) => ({ hit: q, normal: [0, 1, 0], id: world.getBlock(...q), point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
      const out = {};
      out.onDirt = window.game.useHeld(hit(D));
      out.aboveDirt = world.getBlock(D[0], D[1] + 1, D[2]);
      out.planted = window.game.useHeld(hit(F));
      const C = [F[0], F[1] + 1, F[2]];
      out.stage0 = world.getBlock(...C);
      out.berriesLeft = inv.countOf(ids['hearthside_kitchen:berries']);
      // Growth: the game's random tick on the crop (farming.js tickCrop), as often as it takes.
      const seen = [world.getBlock(...C)];
      let ticks = 0;
      while (ticks < 2000 && world.getBlock(...C) !== ids[stages[stages.length - 1]]) {
        tickCrop(world, ...C);
        ticks++;
        if (world.getBlock(...C) !== seen[seen.length - 1]) seen.push(world.getBlock(...C));
      }
      for (let n = 0; n < 50; n++) tickCrop(world, ...C, () => 0);
      out.seen = seen; out.ticks = ticks; out.after = world.getBlock(...C);
      const dig = (q, id) => {
        entities.items.length = 0;
        world.setBlock(q[0], q[1] - 1, q[2], ids.FARMLAND);
        world.setBlock(...q, id);
        breakBlock({ hit: q, id, normal: [0, 1, 0] });
        const r = { gone: world.getBlock(...q) === 0, drops: entities.items.map((it) => [it.id, it.count]) };
        entities.items.length = 0;
        return r;
      };
      out.young = dig(C, ids[stages[1]]);
      out.earnedYoung = window.game.achievements.tracker.has('hearthside_kitchen:bramble_picker');
      out.ripe = dig(C, ids[stages[stages.length - 1]]);
      player.fly = false;
      return out;
    }, { ids, stages: stages.map((k) => `hearthside_kitchen:${k}`) });
    check('hearthside_kitchen: berries plant the berry bush\'s first stage on farmland (one berry used) and do nothing on dirt',
      farm.planted === true && farm.stage0 === H('berry_bush') && farm.berriesLeft === 2 && farm.onDirt === false && farm.aboveDirt === 0, J(farm));
    check('hearthside_kitchen: the game\'s crop ticks grow it stage by stage to the ripe stage, where it stays',
      J(farm.seen) === J(stages.map(H)) && farm.after === H(ripeKey), J({ seen: farm.seen, ticks: farm.ticks, after: farm.after }));
    const sum = (drops, id) => drops.filter(([i]) => i === id).reduce((n, [, c]) => n + c, 0);
    const young = crop.youngDrops.map(([k, n]) => [ids[k], n]);
    check('hearthside_kitchen: breaking a young bush drops what youngDrops says', farm.young.gone && J(farm.young.drops) === J(young), J({ young: farm.young, youngDrops: crop.youngDrops }));
    const [[, rmin, rmax]] = crop.drops, got = sum(farm.ripe.drops, H('berries'));
    check(`hearthside_kitchen: breaking a ripe bush drops ${rmin} to ${rmax} berries and nothing else`,
      farm.ripe.gone && got >= rmin && got <= rmax && farm.ripe.drops.every(([i]) => i === H('berries')), J(farm.ripe));
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('hearthside_kitchen:bramble_picker'), null, { timeout: 5000 }).then(() => true, () => false);
    check('hearthside_kitchen: breaking a ripe bush in Survival earns Bramble Picker (a young one does not)', !farm.earnedYoung && earned, J({ earnedYoung: farm.earnedYoung, earned }));

    // Wild bushes: forest chunks and desert chunks at seed e2e, every block the mod sets recorded.
    const { BUSH_BIOMES } = await import(pathToFileURL(path.join(MODS, 'hearthside_kitchen', 'main.js')).href);
    const want = Object.fromEntries([...BUSH_BIOMES.map((b) => [b, 4]), ['desert', 8]]);
    const scan = await page.evaluate(`(${scanChunksSrc})(${J(want)})`);
    const forestChunks = scan.chunks.filter((c) => c.biome !== 'desert'), desertChunks = scan.chunks.filter((c) => c.biome === 'desert');
    const inDesert = scan.placed.filter((p) => desertChunks.some((c) => c.cx === p.cx && c.cz === p.cz));
    check('hearthside_kitchen: the wild bush biomes are forests, and include forest but not desert', BUSH_BIOMES.includes('forest') && !BUSH_BIOMES.includes('desert')
      && BUSH_BIOMES.every((b) => /forest|taiga|woods|rainforest/.test(b)), J(BUSH_BIOMES));
    check(`hearthside_kitchen: wild ripe bushes generate in the ${forestChunks.length} forest chunks scanned`, forestChunks.length >= 8 && scan.placed.length > 0,
      J({ chunks: scan.chunks, placed: scan.placed.length }));
    check(`hearthside_kitchen: none in the ${desertChunks.length} desert chunks scanned`, desertChunks.length >= 4 && inDesert.length === 0, J({ desertChunks, inDesert }));
    const bad = scan.placed.filter((p) => p.id !== H('berry_bush~wild') || p.before !== ids.AIR || p.below !== ids.GRASS || !BUSH_BIOMES.includes(p.biome));
    const perChunk = {};
    for (const p of scan.placed) perChunk[`${p.cx},${p.cz}`] = (perChunk[`${p.cx},${p.cz}`] || 0) + 1;
    check('hearthside_kitchen: every block it sets in generation is a wild bush (berry_bush~wild), in an air cell, on grass, in a forest column; at most 3 a chunk',
      bad.length === 0 && Object.values(perChunk).every((n) => n <= 3), J({ bad: bad.slice(0, 5), perChunk }));

    // The wild bush (mod API 1.4 crop `wild`): a wild crop to the game, it stays when a block next to
    // it changes (the 2.0.0 workaround, a ripe stage on grass, popped off), and breaking it in Survival
    // drops a ripe bush's berries.
    const wild = await page.evaluate(async ({ ids, wildId }) => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { world, player, inv, entities, breakBlock } = window.game;
      player.mode = 'survival';
      const p0 = player.pos.map(Math.floor);
      const q = [p0[0] + 3, p0[1] + 40, p0[2] + 3];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { world.setBlock(q[0] + dx, q[1] - 1, q[2] + dz, ids.GRASS); world.setBlock(q[0] + dx, q[1], q[2] + dz, 0); }
      world.setBlock(...q, wildId);
      world.setBlock(q[0] + 1, q[1], q[2], ids.STONE); // a neighbour changes
      world.setBlock(q[0] + 1, q[1], q[2], 0);
      await new Promise((r) => { let k = 0; const f = () => (++k >= 10 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      const stays = world.getBlock(...q) === wildId;
      const crop = BLOCKS[wildId]?.wildOf ?? null;
      inv.slots.fill(null);
      entities.items.length = 0;
      breakBlock({ hit: q, id: wildId, normal: [0, 1, 0] });
      const drops = entities.items.map((it) => [it.id, it.count]);
      entities.items.length = 0;
      return { stays, crop, gone: world.getBlock(...q) === 0, drops };
    }, { ids, wildId: H('berry_bush~wild') });
    const wildBerries = sum(wild.drops, H('berries'));
    check('hearthside_kitchen: a wild bush stays when a block next to it changes, and breaking it drops a ripe bush\'s berries',
      wild.stays && wild.gone && wildBerries >= rmin && wildBerries <= rmax && wild.drops.every(([i]) => i === H('berries')), J({ wild, rmin, rmax }));

    // 2.1.1: an old wild bush from a 2.0.0 world (the ripe stage on grass) near the player becomes
    // the wild form within a 2-second step, and then stays when a block next to it changes; a ripe
    // bush planted on farmland stays a crop.
    const old = await page.evaluate(async ({ ids, ripeId, wildId }) => {
      const { emitServer: emit } = await import('/src/modding.js');
      const { world, player } = window.game;
      const p0 = player.pos.map(Math.floor);
      const q = [p0[0] + 4, p0[1] + 3, p0[2] + 4], f = [q[0] + 3, q[1], q[2]];
      for (let dx = -1; dx <= 4; dx++) for (let dz = -1; dz <= 1; dz++) { world.setBlock(q[0] + dx, q[1] - 1, q[2] + dz, ids.GRASS); world.setBlock(q[0] + dx, q[1], q[2] + dz, 0); }
      world.setBlock(f[0], f[1] - 1, f[2], ids.FARMLAND);
      world.setBlock(...f, ripeId);
      world.setBlock(...q, ripeId);
      const placed = world.getBlock(...q) === ripeId;
      emit('tick', { dt: 2.5 });
      const turned = world.getBlock(...q);
      world.setBlock(q[0] - 1, q[1], q[2], ids.STONE); // a neighbour changes
      world.setBlock(q[0] - 1, q[1], q[2], 0);
      await new Promise((r) => { let k = 0; const fr = () => (++k >= 10 ? r() : requestAnimationFrame(fr)); requestAnimationFrame(fr); });
      return { placed, turned: turned === wildId, stays: world.getBlock(...q) === wildId, farm: world.getBlock(...f) === ripeId };
    }, { ids, ripeId: H(ripeKey), wildId: H('berry_bush~wild') });
    check('hearthside_kitchen 2.1.1: an old wild bush (ripe stage on grass) near the player becomes the wild form and then stays; a planted ripe bush stays a crop',
      old.placed && old.turned && old.stays && old.farm, J(old));

    // Grids: flour from the game's wheat, each dish from its recipe, the game's bread untouched.
    const name = (r) => ids[r];
    const grids = await page.evaluate(async ({ ids, recipes }) => {
      const { CraftGrid } = await import('/src/screens.js');
      const make = (cells) => {
        const grid = new CraftGrid(cells.length > 4 ? 3 : 2);
        cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
        const r = grid.result();
        return r ? r.out : null;
      };
      return {
        made: recipes.map((cells) => make(cells)),
        bread: make([ids.WHEAT, ids.WHEAT, ids.WHEAT, null, null, null, null, null, null]),
      };
    }, { ids, recipes: content.recipes.map((r) => r.inputs.flatMap(([n, c]) => new Array(c).fill(name(n)))) });
    const wrong = content.recipes.map((r, i) => (J(grids.made[i]) === J([name(r.output[0]), r.output[1]]) ? null : `${r.output[0]}: ${J(grids.made[i])}`)).filter(Boolean);
    check(`hearthside_kitchen: flour crafts from 2 of the game's Wheat, and each of the ${content.recipes.length - 1} dishes crafts from its recipe`,
      content.recipes[0].output[0] === 'hearthside_kitchen:flour' && J(content.recipes[0].inputs) === J([['WHEAT', 2]]) && wrong.length === 0, wrong.join('; '));
    check('hearthside_kitchen: 3 Wheat in a row still make the game\'s Bread', J(grids.bread) === J([ids.BREAD, 1]), J(grids.bread));
    const usesGame = ['CARROT', 'POTATO', 'PUMPKIN'].filter((k) => content.recipes.some((r) => r.inputs.some(([n]) => n === k)));
    check('hearthside_kitchen: dishes use the game\'s Carrot, Potato and Pumpkin', usesGame.length === 3, J(usesGame));

    // Eating: each food it adds, held right-click in Survival, restores the food content.json declares.
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
    const foods = Object.entries(content.items).filter(([, it]) => it.food);
    const ate = [];
    for (const [k, it] of foods) {
      await page.evaluate((id) => {
        const { player, inv } = window.game;
        player.mode = 'survival'; player.fly = false; player.hunger = 2; player.saturation = 0; player.pitch = 1.4; // looking at the sky
        inv.slots.fill(null);
        inv.slots[window.game.ui.game.getSelected()] = { id, count: 1 };
      }, H(k));
      await page.dispatchEvent('#game', 'mousedown', { button: 2 });
      // Eating takes 1.4 s of game time (src/main.js): wait in game time, not wall-clock time.
      const eaten = await gameWait(page, 4, `window.game.inv.countOf(${H(k)}) === 0`);
      // What the game was doing when a food was not eaten.
      const why = eaten ? null : await page.evaluate(() => ({ state: window.game.state, useBlocked: window.game.useBlocked, pitch: window.game.player.pitch, held: window.game.inv.slots[window.game.ui.game.getSelected()] }));
      await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
      const hunger = await page.evaluate(() => window.game.player.hunger);
      const bowls = await page.evaluate((id) => window.game.inv.countOf(id), ids.BOWL);
      ate.push([k, it.food, hunger - 2, eaten ? 'eaten' : `not eaten in 4 game seconds: ${JSON.stringify(why)}`, bowls]);
    }
    const badFood = ate.filter(([, food, got, eaten]) => got !== food || eaten !== 'eaten');
    check(`hearthside_kitchen: eating each of its ${foods.length} foods restores the food it declares`, foods.length >= 7 && badFood.length === 0, J(ate));
    // Hearty Stew and Garden Salad (mod API 1.4 `returns`) leave a Bowl, as the game's Tomato Soup does; the others nothing.
    const bowlWrong = ate.filter(([k, , , , bowls]) => bowls !== (content.items[k].returns === 'BOWL' ? 1 : 0));
    const withBowl = Object.entries(content.items).filter(([, it]) => it.returns === 'BOWL').map(([k]) => k).sort();
    const bowlIn = content.recipes.filter((r) => r.inputs.some(([n]) => n === 'BOWL')).map((r) => r.output[0].split(':')[1]).sort();
    check('hearthside_kitchen: Hearty Stew and Garden Salad need a Bowl and give it back when eaten; no other food leaves one',
      J(withBowl) === J(['garden_salad', 'hearty_stew']) && J(bowlIn) === J(withBowl) && bowlWrong.length === 0, J({ withBowl, bowlIn, bowlWrong }));
    // The achievement for the tart: craft one at a crafting table, in Survival.
    const B_ = H('berries'), FL = H('flour');
    const a = await tableCraft(page, ids, [B_, B_, B_, B_, FL, null, null, null, null], 'hearthside_kitchen:sweet_tooth');
    const tarts = await page.evaluate((id) => window.game.inv.countOf(id), H('berry_tart'));
    check('hearthside_kitchen: crafting a Berry Tart at a crafting table earns Sweet Tooth', !a.before && a.earned && tarts === 1, J({ ...a, tarts }));

    check('hearthside_kitchen: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- verdant_wilds: each flower only in the biomes it names; no fern, cattail, moss, logs or cobble ----------
if (want('verdant_wilds')) {
  await withMods(['verdant_wilds'], async (g, ids) => {
    const page = g.page;
    const V = (k) => ids[`verdant_wilds:${k}`];
    const J = (x) => JSON.stringify(x);
    const { FLORA } = await import(pathToFileURL(path.join(MODS, 'verdant_wilds', 'main.js')).href);
    const kinds = Object.keys(FLORA);
    const own = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'verdant_wilds') keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'verdant_wilds') keys.push(it.key.split(':')[1]);
      return keys;
    });
    check('verdant_wilds: registers its seven flowers (lavender, bluebell, marigold, snowdrop and three new) and no fern, cattail or moss',
      J([...own].sort()) === J([...kinds].sort()) && kinds.length === 7 && ['lavender', 'bluebell', 'marigold', 'snowdrop'].every((k) => kinds.includes(k))
      && !own.some((k) => /fern|cattail|moss/.test(k)), J(own));
    const biomes = [...new Set(kinds.flatMap((k) => FLORA[k].biomes))];
    const added = await page.evaluate(async () => (await import('/src/biomes.js')).BIOME_KEYS.slice(9));
    const forNew = kinds.filter((k) => FLORA[k].biomes.every((b) => added.includes(b)));
    check('verdant_wilds: two or three of its flowers grow only in biomes game 2.5 added', forNew.length >= 2 && forNew.length <= 3, J(forNew));

    // Every block it sets while chunks of each named biome (and some it names none for) generate.
    const want = Object.fromEntries([...biomes.map((b) => [b, 3]), ['desert', 2], ['ocean', 2], ['ashlands', 2]]);
    const scan = await page.evaluate(`(${scanChunksSrc})(${J(want)})`);
    const keyOf = Object.fromEntries(kinds.map((k) => [V(k), k]));
    const notFlower = scan.placed.filter((p) => !keyOf[p.id]);
    const logsOrCobble = scan.placed.filter((p) => /LOG|COBBLE|MOSS/.test(Object.keys(ids).find((n) => ids[n] === p.id && !n.includes(':')) || ''));
    check('verdant_wilds: it places only its flowers in generation: no log, cobble or moss blocks', notFlower.length === 0 && logsOrCobble.length === 0,
      J({ notFlower: notFlower.slice(0, 5), logsOrCobble: logsOrCobble.length }));
    const outside = scan.placed.filter((p) => keyOf[p.id] && (!FLORA[keyOf[p.id]].biomes.includes(p.biome) || p.before !== ids.AIR
      || !FLORA[keyOf[p.id]].ground.map((n) => ids[n]).includes(p.below)));
    check(`verdant_wilds: over ${scan.chunks.length} fixed chunks, each flower is set only in biomes its row names, on its ground, in an air cell`,
      scan.placed.length > 0 && outside.length === 0, J(outside.slice(0, 5).map((p) => ({ ...p, kind: keyOf[p.id] }))));
    // Drifts differ from chunk to chunk: one fixed set of drift spots would allow at most 2 drifts x 14
    // tries = 28 cells (relative to the chunk) however many chunks are scanned.
    const cells = new Set(scan.placed.map((p) => `${p.x & 15},${p.z & 15}`));
    const flowerChunks = new Set(scan.placed.map((p) => `${p.cx},${p.cz}`));
    check('verdant_wilds: drift spots differ between chunks (more than 28 distinct cells within the chunk over the scan)',
      cells.size > 28 && flowerChunks.size >= 10, J({ cells: cells.size, chunks: flowerChunks.size }));
    const count = Object.fromEntries(kinds.map((k) => [k, scan.placed.filter((p) => p.id === V(k)).length]));
    check('verdant_wilds: each of the seven flowers appears in the scan', kinds.every((k) => count[k] > 0), J({ count, chunks: scan.chunks.map((c) => c.biome) }));

    // Field Botanist: pick each of the seven flowers in Survival.
    const picks = await page.evaluate(({ list, grass }) => {
      const { world, player, breakBlock } = window.game;
      player.mode = 'survival';
      const p = player.pos.map(Math.floor), q = [p[0] + 2, p[1] + 20, p[2]];
      world.setBlock(q[0], q[1] - 1, q[2], grass);
      const earned = [];
      for (const id of list) {
        world.setBlock(...q, id);
        breakBlock({ hit: q, id, normal: [0, 1, 0] });
        earned.push(window.game.achievements.tracker.has('verdant_wilds:field_botanist'));
      }
      return earned;
    }, { list: kinds.map(V), grass: ids.GRASS });
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('verdant_wilds:field_botanist'), null, { timeout: 5000 }).then(() => true, () => false);
    check('verdant_wilds: picking all seven flowers in Survival earns Field Botanist, not before the seventh', picks.slice(0, 6).every((e) => !e) && earned, J({ picks, earned }));
    check('verdant_wilds: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

/** In the page: the 3x3 grid's result for 9 ids or nulls (row-major), as [id, count], or null. */
const gridSrc = `async (rows) => {
  const { CraftGrid } = await import('/src/screens.js');
  return rows.map((cells) => {
    const grid = new CraftGrid(3);
    cells.forEach((id, i) => { grid.cells[i] = id ? { id, count: 1 } : null; });
    const r = grid.result();
    return r ? r.out : null;
  });
}`;

/**
 * In the page: the player, standing on the block at `p` (flying, at rest), looks straight down at
 * it holding `count` of `item` (or nothing), and right-clicks once through game.useHeld (mods'
 * useItem sees the block looked at). Returns { used, looked: id of the block lookHit finds }.
 */
const useOnSrc = `(p, item, count) => {
  const game = window.game, { player, inv } = game;
  player.fly = true; player.vel = [0, 0, 0];
  player.pos = [p[0] + 0.5, p[1] + 1, p[2] + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
  inv.slots.fill(null);
  if (item) inv.slots[game.ui.game.getSelected()] = { id: item, count };
  const h = game.lookHit();
  const looked = h && h.block ? h.block.id : null;
  const used = game.useHeld();
  return { used, looked };
}`;

// ---------- lumen_lanterns: gold, iron, paper (four colours) lanterns and the sea lamp craft, place and light a dark box ----------
if (want('lumen_lanterns')) {
  await withMods(['lumen_lanterns'], async (g, ids) => {
    const page = g.page;
    const L = (k) => ids[`lumen_lanterns:${k}`];
    const J = (x) => JSON.stringify(x);
    const LANTERNS = ['gold_lantern', 'iron_lantern', 'paper_lantern', 'yellow_paper_lantern', 'blue_paper_lantern', 'violet_paper_lantern', 'sea_lamp'];

    // What it registers: those seven blocks; no copper or silver lantern, no glowcap, no script.
    const reg = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'lumen_lanterns') keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'lumen_lanterns') keys.push(it.key.split(':')[1]);
      return keys;
    });
    check('lumen_lanterns: registers the gold, iron, paper (red, yellow, blue, violet) lanterns and the sea lamp; no copper, silver or glowcap',
      J([...reg].sort()) === J([...LANTERNS].sort()), J(reg));
    check('lumen_lanterns: has no main.js and no dependency', !man.lumen_lanterns.entrypoints.main && !Object.keys(man.lumen_lanterns.dependencies || {}).length,
      J({ entrypoints: man.lumen_lanterns.entrypoints, dependencies: man.lumen_lanterns.dependencies }));

    // Recipes, in a 3x3 grid. Gold and iron lanterns take the game's lantern shape.
    const lantern = (ingot) => [null, ingot, null, ingot, ids.TORCH, ingot, null, ingot, null];
    const paper = (flower) => [ids.STICK, flower, null, ids.TORCH, ids.STICK, null, null, null, null];
    const rows = {
      gold_lantern: [lantern(ids.GOLD_INGOT), 1], iron_lantern: [lantern(ids.IRON_INGOT), 1],
      paper_lantern: [paper(ids.FLOWER_RED), 2], yellow_paper_lantern: [paper(ids.FLOWER_YELLOW), 2],
      blue_paper_lantern: [paper(ids.FLOWER_BLUE), 2], violet_paper_lantern: [paper(ids.FLOWER_VIOLET), 2],
      sea_lamp: [[ids.TIN_INGOT, ids.GLASS, null, ids.GLASS, ids.TORCH, null, null, null, null], 2],
    };
    const oldSeaLamp = [ids.SHARD, ids.GLASS, null, ids.GLASS, ids.SHARD, null, null, null, null];
    const made = await page.evaluate(`(${gridSrc})(${J([...LANTERNS.map((k) => rows[k][0]), lantern(ids.COPPER_INGOT), lantern(ids.SILVER_INGOT), oldSeaLamp])})`);
    const wrong = LANTERNS.map((k, i) => (L(k) !== undefined && J(made[i]) === J([L(k), rows[k][1]]) ? null : `${k}: ${J(made[i])}`)).filter(Boolean);
    check('lumen_lanterns: each of the seven lanterns crafts (gold and iron from the game\'s ingots, the paper ones from the game\'s flowers)', wrong.length === 0, wrong.join('; '));
    check('lumen_lanterns: the game\'s copper and silver lantern recipes still make the game\'s lanterns',
      J(made[7]) === J([ids.LANTERN_COPPER, 1]) && J(made[8]) === J([ids.LANTERN_SILVER, 1]), J(made.slice(7)));
    check('lumen_lanterns: two sea lamps craft from a Tin Ingot, a Torch and 2 Glass; 2 Skyglass Shards and 2 Glass make nothing (made before iron)',
      J(made[6]) === J([L('sea_lamp'), 2]) && made[9] === null, J({ seaLamp: made[6], old: made[9] }));

    // Each placed through the game's placing code on the floor of a sealed stone box high in the air:
    // the cell beside it is dark before and lit after.
    const lit = await page.evaluate(async ({ ids, list }) => {
      const { BLOCKS } = await import('/src/blocks.js');
      const game = window.game, { world, player } = game;
      player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
      const start = player.pos.slice(), p0 = start.map(Math.floor);
      const out = [];
      list.forEach((id, n) => {
        if (!BLOCKS[id]) { out.push({ id, placed: false }); return; }
        const x = p0[0] - 12 + (n % 4) * 7, y = p0[1] + 40, z = p0[2] - 10 + Math.floor(n / 4) * 7;
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 4; dy++) {
          const shell = Math.abs(dx) === 2 || Math.abs(dz) === 2 || dy === 0 || dy === 4;
          world.setBlock(x + dx, y + dy, z + dz, shell ? ids.STONE : ids.AIR);
        }
        player.pos = [x + 0.5, y + 8, z + 0.5]; // clear of the box
        const before = world.getLight(x + 1, y + 1, z);
        const floor = [x, y, z];
        const placed = game.placeBlock({ hit: floor, normal: [0, 1, 0], id: world.getBlock(...floor), point: [x + 0.5, y + 1, z + 0.5] }, id);
        const after = world.getLight(x + 1, y + 1, z);
        out.push({ id, placed, got: world.getBlock(x, y + 1, z), emits: BLOCKS[id]?.emit, before, after });
      });
      player.pos = start; player.vel = [0, 0, 0];
      return out;
    }, { ids, list: LANTERNS.map(L) });
    const dark = lit.filter((r) => !(r.placed && r.got === r.id && r.before.block === 0 && r.before.sky === 0 && r.after.block > 0));
    check('lumen_lanterns: each lantern places in a dark box and lights the cell beside it (light 0 before, above 0 after)', lit.length === 7 && dark.length === 0,
      J(dark.length ? dark : lit.map((r) => [r.emits, r.after.block])));
    check('lumen_lanterns: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- survivalist_kit: recipes from any wood, the campfire cooks the game's raw foods and warms, achievement ----------
if (want('survivalist_kit')) {
  await withMods(['survivalist_kit'], async (g, ids) => {
    const page = g.page;
    const S = (k) => ids[`survivalist_kit:${k}`];
    const J = (x) => JSON.stringify(x);
    const modExports = await import(pathToFileURL(path.join(MODS, 'survivalist_kit', 'main.js')).href);

    const reg = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'survivalist_kit') keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'survivalist_kit') keys.push(it.key.split(':')[1]);
      return keys;
    });
    check('survivalist_kit: registers its five (campfire, bandage, medkit, bedroll, trail rations)',
      J([...reg].sort()) === J(['bandage', 'bedroll', 'campfire', 'medkit', 'trail_rations']), J(reg));

    // Recipes from MAPLE and MANGROVE: campfire (logs, coal or charcoal), bedroll (leaves, planks), bandage (leaves).
    const grids = [], want = [];
    for (const wood of ['MAPLE', 'MANGROVE']) {
      const Lg = ids[`${wood}_LOG`], P = ids[`${wood}_PLANKS`], Lv = ids[`${wood}_LEAVES`], T = ids.STICK;
      grids.push([null, T, null, T, ids.COAL, T, Lg, Lg, Lg]); want.push([`${wood} campfire (coal)`, [S('campfire'), 1]]);
      grids.push([null, T, null, T, ids.CHARCOAL, T, Lg, Lg, Lg]); want.push([`${wood} campfire (charcoal)`, [S('campfire'), 1]]);
      grids.push([Lv, Lv, Lv, P, P, P, null, null, null]); want.push([`${wood} bedroll`, [S('bedroll'), 1]]);
      grids.push([Lv, null, null, Lv, Lv, null, null, null, null]); want.push([`${wood} bandage`, [S('bandage'), 2]]);
    }
    grids.push([S('bandage'), S('bandage'), S('bandage'), ids.APPLE, ids.APPLE, null, null, null, null]); want.push(['medkit', [S('medkit'), 1]]);
    grids.push([ids.MEAT_COOKED, ids.APPLE, null, null, null, null, null, null, null]); want.push(['trail rations', [S('trail_rations'), 2]]);
    const made = await page.evaluate(`(${gridSrc})(${J(grids)})`);
    const wrong = want.map(([what, out], i) => (J(made[i]) === J(out) ? null : `${what}: ${J(made[i])}`)).filter(Boolean);
    check('survivalist_kit: campfire (from logs), bedroll and bandage craft from MAPLE and from MANGROVE; medkit and trail rations craft', wrong.length === 0, wrong.join('; '));

    // The mod's cooking table is every food row of the game's smelting list.
    const gameFoods = await page.evaluate(async () => {
      const { SMELTS } = await import('/src/recipes.js');
      const { ITEMS } = await import('/src/items.js');
      const { I } = await import('/src/items.js');
      const name = (id) => Object.keys(I).find((k) => I[k] === id);
      return SMELTS.filter((s) => typeof s.in === 'number' && ITEMS[s.in]?.food).map((s) => [name(s.in), name(s.out[0])]).sort();
    });
    // The campfire reads the game's smelting list (mod API 1.4 api.recipes.smeltResult): it cooks every
    // food row of it, and nothing that smelts into something other than food.
    const COOKING = Object.fromEntries(gameFoods);
    check('survivalist_kit: keeps no cooking table of its own (it reads the game\'s smelting list)', modExports.COOKING === undefined && typeof modExports.campfireResult === 'function',
      J(Object.keys(modExports)));

    // Cooking over a placed campfire, in Survival: each raw food, Potato (new in 2.5, unknown to 1.0) first.
    const fire = await page.evaluate(async (ids) => {
      const game = window.game, { world, player } = game;
      player.mode = 'creative'; player.fly = true;
      const p0 = player.pos.map(Math.floor);
      const x = p0[0] + 8, y = p0[1] + 30, z = p0[2] + 8;
      // A stone pad from 2 west to 9 east of the campfire, open air above.
      for (let dx = -2; dx <= 9; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 4; dy++) world.setBlock(x + dx, y + dy, z + dz, dy === 0 ? ids.STONE : ids.AIR);
      player.pos = [x + 3.5, y + 1, z + 0.5];
      const id = ids['survivalist_kit:campfire'];
      const placed = id !== undefined && game.placeBlock({ hit: [x, y, z], normal: [0, 1, 0], id: ids.STONE, point: [x + 0.5, y + 1, z + 0.5] }, id);
      return { placed, at: [x, y + 1, z], got: world.getBlock(x, y + 1, z) };
    }, ids);
    const order = ['POTATO', ...Object.keys(COOKING).filter((k) => k !== 'POTATO')];
    const cooked = [];
    let earnedBefore = null;
    for (const raw of order) {
      await page.evaluate(() => { window.game.player.mode = 'survival'; });
      if (earnedBefore === null) earnedBefore = await page.evaluate(() => window.game.achievements.tracker.has('survivalist_kit:camp_cook'));
      const use = await page.evaluate(`(${useOnSrc})(${J(fire.at)}, ${ids[raw]}, 3)`);
      const got = await page.evaluate(({ a, b }) => [a, b].map((id) => (id == null ? null : window.game.inv.countOf(id))), { a: ids[raw], b: ids[COOKING[raw]] });
      // The toast names the cooked food (the game's name for it), not the raw one.
      const toast = await page.evaluate(async (id) => ({ text: document.getElementById('block-name').textContent, want: `Cooked over the fire: ${(await import('/src/items.js')).itemDef(id).name} ×3` }), ids[COOKING[raw]]);
      cooked.push({ raw, use, raw_left: got[0], cooked: got[1], toast });
    }
    check('survivalist_kit: a placed campfire, right-clicked holding 3 Potatoes, gives 3 Baked Potatoes',
      fire.placed && fire.got === S('campfire') && cooked[0].use.looked === S('campfire') && cooked[0].raw_left === 0 && cooked[0].cooked === 3, J({ fire, potato: cooked[0] }));
    const bad = cooked.filter((c) => c.raw_left !== 0 || c.cooked !== 3);
    check(`survivalist_kit: the campfire cooks each of the ${order.length} raw foods of its table`, bad.length === 0, J(cooked));
    const iron = await page.evaluate(`(${useOnSrc})(${J(fire.at)}, ${ids.RAW_IRON}, 3)`);
    const ironLeft = await page.evaluate((ids) => [ids.RAW_IRON, ids.IRON_INGOT].map((id) => window.game.inv.countOf(id)), ids);
    check('survivalist_kit: the campfire does not smelt Raw Iron (it smelts in a furnace, into no food)', iron.looked === S('campfire') && J(ironLeft) === J([3, 0]), J({ iron, ironLeft }));
    const badToast = cooked.filter((c) => c.toast.text !== c.toast.want);
    check('survivalist_kit: the cooking toast names the cooked food ("Cooked over the fire: Baked Potato ×3")', badToast.length === 0, J(cooked.map((c) => c.toast)));
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('survivalist_kit:camp_cook'), null, { timeout: 5000 }).then(() => true, () => false);
    check('survivalist_kit: cooking over a campfire in Survival earns Camp Cook', earnedBefore === false && earned, J({ earnedBefore, earned }));

    // Warmth: in Survival, hungry enough that the game's own healing is off, standing on the pad 2 blocks
    // from the campfire heals; standing 8 blocks from it does not.
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
    const stand = (dx) => page.evaluate(({ at, dx }) => {
      const { player } = window.game;
      window.game.setTime(0.25);
      player.mode = 'survival'; player.fly = false; player.vel = [0, 0, 0];
      player.pos = [at[0] + dx + 0.5, at[1], at[2] + 0.5];
      player.health = 10; player.hunger = 10; player.saturation = 0;
    }, { at: fire.at, dx });
    const health = () => page.evaluate(() => window.game.player.health);
    await stand(8);
    await gameWait(page, 6);
    const far = await health();
    await stand(2);
    await gameWait(page, 6);
    const near = await health();
    check('survivalist_kit: standing by a campfire in Survival heals (6 game seconds: more than 10 health); 8 blocks away it does not',
      far === 10 && near > 10, J({ far, near }));
    check('survivalist_kit: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- wayfarer_stones: waystone from any wood, named by the game's biome names, travel, return scroll, achievement ----------
if (want('wayfarer_stones')) {
  await withMods(['wayfarer_stones'], async (g, ids) => {
    const page = g.page;
    const W = (k) => ids[`wayfarer_stones:${k}`];
    const J = (x) => JSON.stringify(x);
    const grids = [], want = [];
    for (const wood of ['ACACIA', 'MANGROVE']) {
      const Lg = ids[`${wood}_LOG`], Lv = ids[`${wood}_LEAVES`], C = ids.COBBLE;
      grids.push([null, ids.BRONZE_INGOT, null, C, Lg, C, C, C, C]); want.push([`${wood} waystone`, [W('waystone'), 1]]);
      grids.push([ids.COPPER_INGOT, ids.STICK, ids.STICK, Lv, Lv, null, null, null, null]); want.push([`${wood} return scroll`, [W('return_scroll'), 2]]);
    }
    // The 1.0 recipes with a Skyglass Shard make nothing now.
    grids.push([null, ids.SHARD, null, ids.COBBLE, ids.LOG, ids.COBBLE, ids.COBBLE, ids.COBBLE, ids.COBBLE]); want.push(['waystone with a shard', null]);
    grids.push([ids.SHARD, ids.STICK, ids.STICK, ids.LEAVES, ids.LEAVES, null, null, null, null]); want.push(['return scroll with a shard', null]);
    const made = await page.evaluate(`(${gridSrc})(${J(grids)})`);
    const wrong = want.map(([what, out], i) => (J(made[i]) === J(out) ? null : `${what}: ${J(made[i])}`)).filter(Boolean);
    check('wayfarer_stones: a waystone crafts from a Bronze Ingot with ACACIA (and MANGROVE) logs, a return scroll from a Copper Ingot with their leaves (no Skyglass Shard)', wrong.length === 0, wrong.join('; '));

    // Two waystones placed through the game's placing code, 40 blocks apart, high in the air.
    const stones = await page.evaluate(async (ids) => {
      const { BIOME_NAMES } = await import('/src/biomes.js');
      const game = window.game, { world, player } = game;
      player.mode = 'creative'; player.fly = true;
      const p0 = player.pos.map(Math.floor);
      const at = [];
      for (const dx of [-20, 20]) {
        const x = p0[0] + dx, y = p0[1] + 30, z = p0[2];
        for (let ex = -1; ex <= 1; ex++) for (let ez = -1; ez <= 1; ez++) for (let dy = 0; dy <= 4; dy++) world.setBlock(x + ex, y + dy, z + ez, dy === 0 ? ids.STONE : ids.AIR);
        player.pos = [x + 3.5, y + 1, z + 0.5];
        const id = ids['wayfarer_stones:waystone'];
        const placed = id !== undefined && game.placeBlock({ hit: [x, y, z], normal: [0, 1, 0], id: ids.STONE, point: [x + 0.5, y + 1, z + 0.5] }, id);
        at.push({ placed, p: [x, y + 1, z], got: world.getBlock(x, y + 1, z), biome: BIOME_NAMES[world.biomeAt(x, z)] });
      }
      const saved = structuredClone(window.game.engine.modData.wayfarer_stones ?? null); // what the mod keeps (2.0: with the world)
      return { at, saved };
    }, ids);
    const names = (stones.saved?.stones || []).map((s) => s.name);
    check('wayfarer_stones: two waystones place and are named after the game\'s name of their biome',
      stones.at.every((s) => s.placed && s.got === W('waystone')) && names.length === 2 && stones.at.every((s, i) => names[i] === s.biome || names[i].startsWith(`${s.biome} `)),
      J(stones));

    // Every game 2.5 biome's name is its key made readable, so the names above cannot tell where a
    // name came from: run the mod's init on a stand-in api whose biome names differ from the keys.
    const { default: initWayfarer } = await import(pathToFileURL(path.join(MODS, 'wayfarer_stones', 'main.js')).href);
    const handlers = {}, kept = {};
    initWayfarer({
      id: (n) => n, events: { on: (ev, fn) => { handlers[ev] = fn; } },
      storage: { get: (k, d) => (k in kept ? kept[k] : d), set: (k, v) => { kept[k] = v; } },
      world: { biome: () => 'amber_woods' }, biomes: { info: (k) => (k === 'amber_woods' ? { key: k, name: 'Stand-in Name' } : null) },
      side: 'server',
    });
    handlers.blockPlaced({ x: 1, y: 2, z: 3, id: 'wayfarer_stones:waystone', player: null });
    check('wayfarer_stones: a waystone takes its name from api.biomes.info (stand-in api: "Stand-in Name", not "Amber Woods")',
      kept.stones?.[0]?.name === 'Stand-in Name', J(kept));

    // Travel: in Survival, right-click the first waystone; the player arrives on the second.
    await page.evaluate(() => { window.game.player.mode = 'survival'; });
    const before = await page.evaluate(() => window.game.achievements.tracker.has('wayfarer_stones:far_wanderer'));
    const [A, Bst] = stones.at.map((s) => s.p);
    const use = await page.evaluate(`(${useOnSrc})(${J(A)}, null, 0)`);
    const pos = await page.evaluate(() => window.game.player.pos.slice());
    const arrived = Math.abs(pos[0] - (Bst[0] + 0.5)) < 0.01 && Math.abs(pos[2] - (Bst[2] + 0.5)) < 0.01 && Math.abs(pos[1] - (Bst[1] + 1)) < 0.01;
    check('wayfarer_stones: right-clicking one waystone moves the player onto the other', use.looked === W('waystone') && arrived, J({ use, pos, A, B: Bst }));
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('wayfarer_stones:far_wanderer'), null, { timeout: 5000 }).then(() => true, () => false);
    check('wayfarer_stones: travelling between waystones in Survival earns Far Wanderer', before === false && earned, J({ before, earned }));

    // A return scroll, read far away, takes the player back to the waystone last arrived at.
    const back = await page.evaluate((ids) => {
      const game = window.game, { player, inv } = game;
      player.fly = true; player.vel = [0, 0, 0];
      player.pos = [player.pos[0] + 60, player.pos[1] + 20, player.pos[2] + 60]; player.pitch = 1.4; // looking at the sky
      inv.slots.fill(null);
      inv.slots[game.ui.game.getSelected()] = { id: ids['wayfarer_stones:return_scroll'], count: 2 };
      game.useHeld();
      return { pos: player.pos.slice(), left: inv.countOf(ids['wayfarer_stones:return_scroll']) };
    }, ids);
    check('wayfarer_stones: a return scroll takes the player back to the last waystone (one scroll used)',
      Math.abs(back.pos[0] - (Bst[0] + 0.5)) < 0.01 && Math.abs(back.pos[2] - (Bst[2] + 0.5)) < 0.01 && back.left === 1, J({ back, B: Bst }));

    // The destination stone removed without a blockBroken (as another mod's script would): using the
    // first stone refuses with a message, the player stays, and the dead entry is dropped.
    const dead = await page.evaluate(async ({ A, Bst }) => {
      const game = window.game, { world, player } = game;
      world.setBlock(...Bst, 0);
      player.fly = true; player.vel = [0, 0, 0];
      player.pos = [A[0] + 0.5, A[1] + 1, A[2] + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
      game.inv.slots.fill(null);
      game.useHeld();
      const pos = player.pos.slice();
      const saved = structuredClone(window.game.engine.modData.wayfarer_stones ?? null); // what the mod keeps (2.0: with the world)
      return { pos, toast: document.getElementById('block-name').textContent, stones: (saved?.stones || []).map((s) => [s.x, s.y, s.z]) };
    }, { A, Bst });
    check('wayfarer_stones: travelling to a waystone that is gone is refused with a message; the player stays and its entry is dropped',
      Math.abs(dead.pos[0] - (A[0] + 0.5)) < 0.01 && Math.abs(dead.pos[2] - (A[2] + 0.5)) < 0.01 && /gone/.test(dead.toast)
      && J(dead.stones) === J([A]), J({ dead, A, B: Bst }));
    check('wayfarer_stones: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

/**
 * In the page: an open test bed high above the player: a 7 x 7 pad of `floor` at height y (the
 * player's + 30), air from 2 below it to 5 above it. Returns [x, y, z], the pad's centre.
 */
const padSrc = `(ids, floor, dx) => {
  const { world, player } = window.game;
  const p0 = player.pos.map(Math.floor);
  const x = p0[0] + dx, y = p0[1] + 30, z = p0[2];
  for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) for (let j = -2; j <= 5; j++) world.setBlock(x + i, y + j, z + k, j === 0 ? floor : ids.AIR);
  return [x, y, z];
}`;

/**
 * In the page: the player, in Survival, stands on `p` looking down, holding `wand` with `shards` lumina
 * shards elsewhere in the inventory, and right-clicks once (game.useHeld). Returns { looked, shards }.
 */
const wandSrc = `(p, wand, shard, shards) => {
  const game = window.game, { player, inv } = game;
  player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0];
  player.pos = [p[0] + 0.5, p[1] + 1, p[2] + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
  inv.slots.fill(null);
  const sel = game.ui.game.getSelected();
  inv.slots[sel] = { id: wand, count: 1 };
  if (shards) inv.slots[(sel + 1) % 9] = { id: shard, count: shards };
  const h = game.lookHit();
  const looked = h && h.block ? h.block.id : null;
  game.useHeld();
  return { looked, shards: inv.countOf(shard) };
}`;

// ---------- runic_arcana: lumina ore deep down, the growth wand on game and mod crops, no shard for nothing, recipes, achievements ----------
if (want('runic_arcana')) {
  await withMods(['runic_arcana', 'hearthside_kitchen'], async (g, ids) => {
    const page = g.page;
    const R = (k) => ids[`runic_arcana:${k}`];
    const J = (x) => JSON.stringify(x);

    const reg = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'runic_arcana') keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'runic_arcana') keys.push(it.key.split(':')[1]);
      return keys.sort();
    });
    check('runic_arcana: registers its nine (lumina ore, altar, wisp light, shard, three wands, two runes)',
      J(reg) === J(['arcane_altar', 'lumina_ore', 'lumina_shard', 'rune_daybreak', 'rune_healing', 'wand_blink', 'wand_growth', 'wand_light', 'wisp_light']), J(reg));

    // Lumina ore round the spawn, against its ore row, which lies below the game's iron band.
    const gen = await page.evaluate(async (ids) => {
      const { EXTRA_ORES } = await import('/src/world.js');
      const { ORES } = await import('/src/content.js');
      const { BLOCKS } = await import('/src/blocks.js');
      const { WH } = await import('/src/consts.js');
      const { world, player } = window.game;
      const ore = ids['runic_arcana:lumina_ore'];
      const o = EXTRA_ORES.find((r) => r.block === ore);
      const row = o ? [o.minY, o.maxY] : null;
      const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
      let found = 0, chunks = 0;
      const outside = [];
      for (const c of world.chunks.values()) {
        if (Math.abs(c.cx - pcx) > 3 || Math.abs(c.cz - pcz) > 3) continue;
        chunks++;
        for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < WH; y++) {
          if (world.getBlock(c.cx * 16 + x, y, c.cz * 16 + z) !== ore) continue;
          found++;
          if (!row || y < row[0] || y > row[1]) outside.push(y);
        }
      }
      return { row, found, chunks, outside: outside.slice(0, 5), iron: ORES.find((r) => r.key === 'IRON').y, tier: BLOCKS[ore]?.tier };
    }, ids);
    check('runic_arcana: lumina ore\'s row lies below the game\'s iron band', !!gen.row && gen.row[1] < gen.iron[0], J({ row: gen.row, iron: gen.iron }));
    check('runic_arcana: lumina ore generates round the spawn, only between its declared heights', gen.found > 0 && gen.outside.length === 0,
      `${gen.found} in ${gen.chunks} chunks, row ${J(gen.row)}; outside: ${gen.outside.join(',')}`);
    check('runic_arcana: lumina ore needs harvest tier 2', gen.tier === 2, J(gen.tier));

    // Recipes; the growth wand from MAPLE and from MANGROVE leaves.
    const T = ids.STICK, L = R('lumina_shard'), C = ids.COBBLE;
    const grids = [], want = [];
    for (const wood of ['MAPLE', 'MANGROVE']) {
      const V = ids[`${wood}_LEAVES`];
      grids.push([V, L, V, L, T, L, null, T, null]); want.push([`growth wand (${wood} leaves)`, [R('wand_growth'), 1]]);
    }
    grids.push([L, ids.GLASS, L, L, C, L, C, C, C]); want.push(['arcane altar', [R('arcane_altar'), 1]]);
    grids.push([L, ids.SHARD, L, L, T, L, null, T, null]); want.push(['blink wand', [R('wand_blink'), 1]]);
    grids.push([ids.TORCH, L, ids.TORCH, L, T, L, null, T, null]); want.push(['light wand', [R('wand_light'), 1]]);
    grids.push([L, L, ids.APPLE, C, null, null, null, null, null]); want.push(['rune of mending', [R('rune_healing'), 1]]);
    grids.push([L, L, L, ids.TORCH, C, null, null, null, null]); want.push(['rune of daybreak', [R('rune_daybreak'), 1]]);
    const made = await page.evaluate(`(${gridSrc})(${J(grids)})`);
    const wrong = want.map(([what, out], i) => (J(made[i]) === J(out) ? null : `${what}: ${J(made[i])}`)).filter(Boolean);
    check('runic_arcana: the growth wand crafts from MAPLE and from MANGROVE leaves; altar, wands and runes craft', wrong.length === 0, wrong.join('; '));

    // The growth wand, in Survival, on a crop on farmland in the middle of a stone pad.
    const grow = async (crop, shards) => {
      const p = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, 6)`);
      await page.evaluate(({ p, ids, crop }) => {
        const { world } = window.game;
        world.setBlock(p[0], p[1], p[2], ids.FARMLAND);
        world.setBlock(p[0], p[1] + 1, p[2], ids[crop]);
      }, { p, ids, crop });
      const use = await page.evaluate(`(${wandSrc})(${J(p)}, ${R('wand_growth')}, ${L}, ${shards})`);
      const after = await page.evaluate(({ p }) => window.game.world.getBlock(p[0], p[1] + 1, p[2]), { p });
      return { ...use, after };
    };
    const earnedBefore = await page.evaluate(() => window.game.achievements.tracker.has('runic_arcana:green_thumb'));
    const young = await grow('WHEAT_CROP_1', 3);
    check('runic_arcana: the growth wand on young game Wheat (stage 1) moves it one stage (to stage 2) and takes one shard',
      young.after === ids.WHEAT_CROP_2 && young.shards === 2, J(young));
    const ripe = await grow('WHEAT_CROP_3', 3);
    check('runic_arcana: the growth wand on ripe game Wheat changes nothing and takes no shard', ripe.after === ids.WHEAT_CROP_3 && ripe.shards === 3, J(ripe));
    const bush = await grow('hearthside_kitchen:berry_bush~1', 3);
    check('runic_arcana: the growth wand on a young Hearthside berry bush (~1) moves it one stage (~2) and takes one shard',
      bush.after === ids['hearthside_kitchen:berry_bush~2'] && bush.shards === 2, J(bush));
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('runic_arcana:green_thumb'), null, { timeout: 5000 }).then(() => true, () => false);
    check('runic_arcana: growing a crop with the wand in Survival earns Green Thumb', earnedBefore === false && earned, J({ earnedBefore, earned }));

    // 2.1.1: without Verdant Wilds the wand on grass plants the game's own flowers, and only those,
    // taking a shard for a use that planted something (a use can, rarely, plant nothing).
    const p = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.GRASS}, -6)`);
    const snap = `(p) => { const out = []; const { world } = window.game;
      for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) for (let j = -2; j <= 5; j++) out.push(world.getBlock(p[0] + i, p[1] + j, p[2] + k)); return out; }`;
    const before = await page.evaluate(`(${snap})(${J(p)})`);
    const errorsBefore = g.errors.length;
    const tries = [];
    for (let i = 0; i < 4; i++) tries.push((await page.evaluate(`(${wandSrc})(${J(p)}, ${R('wand_growth')}, ${L}, 3)`)).shards);
    const afterGrass = await page.evaluate(`(${snap})(${J(p)})`);
    const gameFlowers = ['FLOWER_RED', 'FLOWER_YELLOW', 'FLOWER_BLUE', 'FLOWER_WHITE', 'FLOWER_VIOLET', 'FLOWER_ORANGE', 'FLOWER_PINK', 'FLOWER_CYAN'].map((k) => ids[k]);
    const changes = before.map((b, i) => [b, afterGrass[i]]).filter(([b, a]) => b !== a);
    check('runic_arcana 2.1.1: without Verdant Wilds the growth wand on grass plants the game\'s flowers (only into air, only those), a shard a use, no errors',
      changes.length > 0 && changes.every(([b, a]) => b === 0 && gameFlowers.includes(a)) && tries.every((n) => n === 2 || n === 3) && tries.some((n) => n === 2) && g.errors.length === errorsBefore,
      J({ tries, errors: g.errors.slice(errorsBefore), changes: changes.slice(0, 8) }));

    // The altar turns Gloom Essence into four shards and earns Gloom to Glow.
    const ap = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, 14)`);
    await page.evaluate(({ ap, id }) => window.game.world.setBlock(ap[0], ap[1], ap[2], id), { ap, id: R('arcane_altar') });
    const altar = await page.evaluate(`(${useOnSrc})(${J(ap)}, ${ids.ESSENCE}, 1)`);
    const got = await page.evaluate((ids) => [window.game.inv.countOf(ids.ESSENCE), window.game.inv.countOf(ids['runic_arcana:lumina_shard'])], ids);
    const glow = await page.waitForFunction(() => window.game.achievements.tracker.has('runic_arcana:gloom_to_glow'), null, { timeout: 5000 }).then(() => true, () => false);
    check('runic_arcana: the arcane altar turns one Gloom Essence into 4 lumina shards and earns Gloom to Glow (Survival)',
      altar.looked === R('arcane_altar') && J(got) === J([0, 4]) && glow, J({ altar, got, glow }));
    // No crop table of its own: it reads crops from the game (mod API 1.4 api.blocks.info crop), so a
    // crop a later game adds grows too.
    const runic = await import(pathToFileURL(path.join(MODS, 'runic_arcana', 'main.js')).href);
    check('runic_arcana: keeps no crop table of its own (GAME_CROPS and GROWS_INTO are gone)', runic.GAME_CROPS === undefined && runic.GROWS_INTO === undefined, J(Object.keys(runic)));
    check('runic_arcana: no problems after the section', noProblems(g), problems(g).join('; '));
  });

  // With Verdant Wilds the wand plants its flowers too on grass, spending a shard for each try that did.
  if (want('verdant_wilds')) {
    await withMods(['runic_arcana', 'verdant_wilds'], async (g, ids) => {
      const page = g.page;
      const J = (x) => JSON.stringify(x);
      const L = ids['runic_arcana:lumina_shard'];
      const flowers = ['lavender', 'bluebell', 'marigold', 'snowdrop', 'heather', 'marsh_iris', 'fire_lily'].map((k) => ids[`verdant_wilds:${k}`]);
      const p = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.GRASS}, -6)`);
      const r = [];
      for (let i = 0; i < 6; i++) {
        const use = await page.evaluate(`(${wandSrc})(${J(p)}, ${ids['runic_arcana:wand_growth']}, ${L}, 3)`);
        const above = await page.evaluate((p) => {
          const { world } = window.game, out = [];
          for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) { const b = world.getBlock(p[0] + i, p[1] + 1, p[2] + k); if (b) out.push(b); }
          return out;
        }, p);
        r.push({ shards: use.shards, above });
      }
      const all = r[r.length - 1].above;
      const spentRight = r.every((t, i) => t.shards === (t.above.length > (i ? r[i - 1].above.length : 0) ? 2 : 3));
      // 2.1.1: the game's own flowers as well.
      const gameFlowers = ['FLOWER_RED', 'FLOWER_YELLOW', 'FLOWER_BLUE', 'FLOWER_WHITE', 'FLOWER_VIOLET', 'FLOWER_ORANGE', 'FLOWER_PINK', 'FLOWER_CYAN'].map((k) => ids[k]);
      check('runic_arcana: with Verdant Wilds the growth wand plants Verdant\'s and the game\'s flowers on grass (nothing else, some Verdant), one shard for each try that planted',
        all.length > 0 && all.every((b) => flowers.includes(b) || gameFlowers.includes(b)) && all.some((b) => flowers.includes(b)) && spentRight, J(r));
      check('runic_arcana: no problems with Verdant Wilds', noProblems(g), problems(g).join('; '));
    });
  }
}

// ---------- brassworks: machines with their own slots (mod API 1.4 storage), harvester, drill rig to below y 126, a 2.0.0 world's machines, recipes, achievement ----------
if (want('brassworks')) {
  /** In the page: what the storage block at p holds, by id ({ id: count }), or null if it holds nothing at all (no storage). */
  const boxSrc = `(p) => {
    const d = window.game.world.dataAt(...p);
    if (!d || !Array.isArray(d.slots)) return null;
    const out = {};
    for (const s of d.slots) if (s) out[s.id] = (out[s.id] || 0) + s.count;
    return out;
  }`;
  await withMods(['brassworks', 'hearthside_kitchen', ...(MODS2.includes('wayfarer_stones') ? ['wayfarer_stones'] : [])], async (g, ids) => {
    const page = g.page;
    const M = (k) => ids[`brassworks:${k}`];
    const J = (x) => JSON.stringify(x);
    const ticks = (n, dt) => page.evaluate(async ({ n, dt }) => {
      const { emitServer: emit } = await import('/src/modding.js');
      for (let i = 0; i < n; i++) emit('tick', { dt });
    }, { n, dt });
    const box = (p) => page.evaluate(`(${boxSrc})(${J(p)})`);
    const toast = () => page.evaluate(() => document.getElementById('block-name').textContent);
    // Sneak + right-click (the sneak key held around the click).
    // The game reads the sneak key only while playing, so this starts play first if needed.
    const sneakUse = async (p, item = null, count = 0) => {
      if (await page.evaluate(() => window.game.state !== 'playing')) await play(page);
      await page.keyboard.down('ShiftLeft');
      const r = await page.evaluate(`(${useOnSrc})(${J(p)}, ${item}, ${count})`);
      await page.keyboard.up('ShiftLeft');
      return r;
    };
    const closeScreen = () => page.evaluate(() => { if (window.game.ui.screen) window.game.ui.closeScreen(); });

    const reg = await page.evaluate(async () => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const keys = [];
      BLOCKS.forEach((b) => { if (b && b.mod === 'brassworks' && !/~/.test(b.key)) keys.push(b.key.split(':')[1]); });
      for (const it of Object.values(ITEMS)) if (it && it.mod === 'brassworks' && !it.isBlock) keys.push(it.key.split(':')[1]);
      return [...new Set(keys)].sort();
    });
    check('brassworks: registers its four (generator, drill rig, harvester, brass gear)',
      J(reg) === J(['brass_gear', 'cobble_generator', 'crop_harvester', 'drill_rig']), J(reg));
    check('brassworks: depends on deepvein_ores ^3.0.0 only', J(man.brassworks.dependencies) === J({ deepvein_ores: '^3.0.0' }) && !man.brassworks.optionalDependencies,
      J({ dependencies: man.brassworks.dependencies, optional: man.brassworks.optionalDependencies }));

    const BR = ids['deepvein_ores:brass_ingot'], G = M('brass_gear'), C = ids.COBBLE, N = ids.BRONZE_INGOT;
    const grids = [
      [BR, null, null, BR, null, null, null, null, null],
      [C, G, C, BR, null, BR, C, G, C],
      [G, G, G, N, ids.PICK_STONE, N, null, N, null],
      [G, ids.AXE_STONE, G, BR, null, BR, null, null, null],
    ];
    const wantOut = [['brass gear', [G, 1]], ['cobblestone generator', [M('cobble_generator'), 1]], ['drill rig (game Bronze Ingots)', [M('drill_rig'), 1]], ['crop harvester', [M('crop_harvester'), 1]]];
    const made = await page.evaluate(`(${gridSrc})(${J(grids)})`);
    const wrong = wantOut.map(([what, out], i) => (J(made[i]) === J(out) ? null : `${what}: ${J(made[i])}`)).filter(Boolean);
    check('brassworks: gear, generator, drill rig (from the game\'s Bronze Ingot) and harvester craft', wrong.length === 0, wrong.join('; '));

    // The harvester, placed through the game's placing code on a stone pad, with ripe Wheat, unripe
    // Carrot, a ripe berry bush and a grown Pumpkin on farmland 2 blocks from it, and a Pumpkin
    // standing on the stone pad (placed by a player, not grown). It works in Survival.
    const p = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, 6)`);
    const H = [p[0], p[1] + 1, p[2]];
    const set = await page.evaluate(({ p, ids }) => {
      const game = window.game, { world, player } = game;
      player.mode = 'creative';
      const [x, y, z] = p;
      const put = (dx, dz, crop) => { world.setBlock(x + dx, y, z + dz, ids.FARMLAND); world.setBlock(x + dx, y + 1, z + dz, ids[crop]); };
      put(2, 0, 'WHEAT_CROP_3'); put(-2, 0, 'CARROT_CROP_1'); put(0, 2, 'hearthside_kitchen:berry_bush~3'); put(0, -2, 'PUMPKIN');
      world.setBlock(x + 2, y + 1, z + 2, ids.PUMPKIN);
      player.pos = [x + 0.5, y + 1, z - 1.5];
      const id = ids['brassworks:crop_harvester'];
      const placed = id !== undefined && game.placeBlock({ hit: [x, y, z], normal: [0, 1, 0], id: ids.STONE, point: [x + 0.5, y + 1, z + 0.5] }, id);
      player.mode = 'survival';
      return { placed };
    }, { p, ids });
    const earnedBefore = await page.evaluate(() => window.game.achievements.tracker.has('brassworks:clockwork_harvest'));
    await ticks(2, 2.5); // one harvester step (every 4 s)
    const field = await page.evaluate(({ p }) => {
      const { world } = window.game, [x, y, z] = p;
      return { wheat: world.getBlock(x + 2, y + 1, z), carrot: world.getBlock(x - 2, y + 1, z), bush: world.getBlock(x, y + 1, z + 2),
        pumpkin: world.getBlock(x, y + 1, z - 2), padPumpkin: world.getBlock(x + 2, y + 1, z + 2) };
    }, { p });
    check('brassworks: the harvester replants ripe game Wheat at its first stage and leaves the unripe Carrot alone',
      set.placed && field.wheat === ids.WHEAT_CROP_0 && field.carrot === ids.CARROT_CROP_1, J({ set, field, want: [ids.WHEAT_CROP_0, ids.CARROT_CROP_1] }));
    check('brassworks: the harvester harvests a ripe Hearthside berry bush and replants it', field.bush === ids['hearthside_kitchen:berry_bush'], J(field));
    check('brassworks 2.1.1: the harvester picks a Pumpkin grown on farmland and replants the vine; a Pumpkin on stone stays',
      field.pumpkin === ids.PUMPKIN_VINE_0 && field.padPumpkin === ids.PUMPKIN, J({ field, vine: ids.PUMPKIN_VINE_0, pumpkin: ids.PUMPKIN }));
    const held = await box(H);
    check('brassworks: what the harvester picks goes into its own slots: wheat, berries and the pumpkin, no carrot',
      !!held && held[ids.WHEAT] >= 1 && !held[ids.CARROT] && held[ids['hearthside_kitchen:berries']] >= 1 && held[ids.PUMPKIN] === 1, J(held));
    const earned = await page.evaluate(() => window.game.achievements.tracker.has('brassworks:clockwork_harvest'));
    check('brassworks: a harvester picking a crop in Survival earns Clockwork Harvest', earnedBefore === false && earned, J({ earnedBefore, earned }));
    // Right-click opens its slots in the game's chest screen; sneak + right-click shows its status instead.
    const open = await page.evaluate(`(${useOnSrc})(${J(H)}, null, 0)`);
    const screen = await page.evaluate(() => window.game.ui.screen);
    await closeScreen();
    const status = await sneakUse(H);
    const statusScreen = await page.evaluate(() => window.game.ui.screen);
    const statusText = await toast();
    check('brassworks: right-clicking a machine opens its slots (the chest screen); sneak + right-click shows what it holds without opening it',
      open.looked === M('crop_harvester') && screen === 'chest' && status.looked === M('crop_harvester') && statusScreen === null && /^Holding .*Wheat/.test(statusText), J({ open, screen, statusScreen, statusText }));
    await closeScreen();

    // The drill rig at y 300 over a column with no fluid down to y 100, fuelled with 8 coal.
    const drill = await page.evaluate(async (ids) => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { world, player } = window.game;
      const p0 = player.pos.map(Math.floor);
      if (ids['brassworks:drill_rig'] === undefined) return null;
      for (let d = 0; d < 40; d++) {
        const x = p0[0] + 3 + d, z = p0[2] - 5;
        let ok = true;
        for (let y = 299; y >= 100 && ok; y--) if (BLOCKS[world.getBlock(x, y, z)].hardness < 0 && world.getBlock(x, y, z) !== 0) ok = false;
        if (!ok) continue;
        // Iron ore (tier 3: more than the drill's stone pickaxe) and copper ore (tier 2) on the way down.
        world.setBlock(x, 296, z, ids.IRON_ORE); world.setBlock(x, 295, z, ids.COPPER_ORE);
        // A mod ore does not stop it, and nor does a mod block with no use of its own (a block of zinc).
        world.setBlock(x, 294, z, ids['deepvein_ores:zinc_ore']);
        world.setBlock(x, 293, z, ids['deepvein_ores:zinc_block']);
        world.setBlock(x, 300, z, ids['brassworks:drill_rig']);
        return { x, z, at125: world.getBlock(x, 125, z) };
      }
      return null;
    }, ids);
    const D = drill && [drill.x, 300, drill.z];
    const fuel = D && await page.evaluate(`(${useOnSrc})(${J(D)}, ${ids.COAL}, 8)`);
    const fuelToast = await toast();
    const coalLeft = await page.evaluate((ids) => window.game.inv.countOf(ids.COAL), ids);
    await ticks(400, 2);
    const dug = D && await page.evaluate(({ x, z }) => {
      const { world } = window.game;
      let low = 300;
      while (low > 1 && world.getBlock(x, low - 1, z) === 0) low--;
      return { low, at125: world.getBlock(x, 125, z), at293: world.getBlock(x, 293, z) };
    }, drill);
    const dHeld = D ? await box(D) : null;
    check('brassworks: a drill rig at y 300, fuelled with 8 coal (16 blocks each, from the game\'s fuel list), digs its shaft through a zinc ore and a block of zinc to below y 126',
      !!drill && fuel.looked === M('drill_rig') && fuelToast === 'Drill fuel: 128 blocks' && coalLeft === 0 && dug.low < 126 && dug.at125 === 0 && dug.at293 === 0, J({ drill, fuel, fuelToast, coalLeft, dug }));
    check('brassworks: the drill keeps, in its slots, what a stone pickaxe harvests (copper ore, stone) and gets nothing from iron ore',
      !!dHeld && !dHeld[ids.RAW_IRON] && dHeld[ids.RAW_COPPER] >= 1 && dHeld[ids.COBBLE] > 0, J(dHeld));

    // A drill fuelled with a Block of Coal (144 blocks, as the game's furnace burns it nine times as long) stops at water and leaves it.
    const wp = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, -14)`);
    const wet = await page.evaluate(({ p, ids }) => {
      const { world } = window.game, [x, y, z] = [p[0], p[1] + 4, p[2]];
      if (ids['brassworks:drill_rig'] === undefined) return [x, y, z];
      world.setBlock(x, y, z, ids['brassworks:drill_rig']);
      world.setBlock(x, y - 1, z, ids.STONE); world.setBlock(x, y - 2, z, ids.WATER); world.setBlock(x, y - 3, z, ids.STONE);
      return [x, y, z];
    }, { p: wp, ids });
    await page.evaluate(`(${useOnSrc})(${J(wet)}, ${ids.COAL_BLOCK}, 1)`);
    const blockToast = await toast();
    await ticks(20, 2);
    const wetAfter = await page.evaluate(({ wet, ids }) => [1, 2, 3].map((d) => window.game.world.getBlock(wet[0], wet[1] - d, wet[2])), { wet, ids });
    await sneakUse(wet);
    const wetStatus = await toast();
    check('brassworks: a Block of Coal fuels a drill for 144 blocks', blockToast === 'Drill fuel: 144 blocks', blockToast);
    // Not fuel by hand: a Lava Bucket (one to a stack; the furnace would hand the bucket back) and
    // logs (worth under half a coal). The click opens the drill's slots and nothing is taken.
    const notFuel = [];
    for (const [k, n] of [['LAVA_BUCKET', 1], ['LOG', 3]]) {
      const u = await page.evaluate(`(${useOnSrc})(${J(wet)}, ${ids[k]}, ${n})`);
      const screen = await page.evaluate(() => window.game.ui.screen);
      await closeScreen();
      notFuel.push({ k, looked: u.looked, screen, left: await page.evaluate((id) => window.game.inv.countOf(id), ids[k]), block: await page.evaluate((w) => window.game.world.getBlock(...w), wet) });
    }
    check('brassworks: a Lava Bucket or logs in hand are not burnt by the drill: the click opens its slots and they are kept',
      notFuel.every((f) => f.looked === M('drill_rig') && f.screen === 'chest' && f.left === (f.k === 'LOG' ? 3 : 1) && f.block === M('drill_rig')), J(notFuel));
    check('brassworks: a drill digs the stone under it and stops at water, leaving it and what lies below',
      J(wetAfter) === J([0, ids.WATER, ids.STONE]) && /fuel 143 · depth 1 · finished/.test(wetStatus), J({ wetAfter, want: [0, ids.WATER, ids.STONE], wetStatus }));

    // A drill stops at another Brassworks machine in its shaft: the machine and what it holds survive.
    const gp = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, -22)`);
    const gen = [gp[0], gp[1] + 2, gp[2]], rig = [gp[0], gp[1] + 4, gp[2]];
    await page.evaluate(({ gen, ids }) => { if (ids['brassworks:cobble_generator'] !== undefined) window.game.world.setBlock(...gen, ids['brassworks:cobble_generator']); }, { gen, ids });
    await sneakUse(gen); // a machine set without an event is taken on at its first click
    await ticks(6, 3); // it makes cobblestone
    await page.evaluate(({ gen, rig, ids }) => {
      const { world } = window.game;
      world.setBlock(gen[0], gen[1] + 1, gen[2], ids.STONE);
      if (ids['brassworks:drill_rig'] !== undefined) world.setBlock(...rig, ids['brassworks:drill_rig']);
    }, { gen, rig, ids });
    await page.evaluate(`(${useOnSrc})(${J(rig)}, ${ids.COAL}, 2)`);
    await ticks(20, 2);
    const genAfter = await page.evaluate(({ gen }) => [window.game.world.getBlock(gen[0], gen[1] + 1, gen[2]), window.game.world.getBlock(...gen)], { gen });
    const genHeld = await box(gen);
    check('brassworks: a drill above a cobblestone generator digs down to it and stops; the generator and the cobblestone in its slots survive',
      genAfter[0] === 0 && genAfter[1] === M('cobble_generator') && !!genHeld && genHeld[ids.COBBLE] >= 4, J({ genAfter, genHeld }));

    // A drill stops at the game's chest: the chest and what it holds stay (2.0.0 broke it and lost them).
    const cp = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, 18)`);
    const chest = await page.evaluate(({ cp, ids }) => {
      const game = window.game, { world, player, inv } = game;
      player.mode = 'creative';
      player.pos = [cp[0] + 2.5, cp[1] + 1, cp[2] + 0.5];
      const placed = game.placeBlock({ hit: cp, normal: [0, 1, 0], id: ids.STONE, point: [cp[0] + 0.5, cp[1] + 1, cp[2] + 0.5] }, ids.CHEST);
      const at = [cp[0], cp[1] + 1, cp[2]];
      const d = world.dataAt(...at);
      if (d && d.slots) d.slots[0] = { id: ids.APPLE, count: 5 };
      world.setBlock(at[0], at[1] + 1, at[2], ids.STONE);
      const rig = [at[0], at[1] + 3, at[2]];
      world.setBlock(...rig, ids['brassworks:drill_rig']);
      player.mode = 'survival';
      return { placed, at, rig, chestId: world.getBlock(...at) };
    }, { cp, ids });
    await page.evaluate(`(${useOnSrc})(${J(chest.rig)}, ${ids.COAL}, 2)`);
    await ticks(20, 2);
    const chestAfter = await page.evaluate(({ chest }) => ({ above: window.game.world.getBlock(chest.at[0], chest.at[1] + 1, chest.at[2]), id: window.game.world.getBlock(...chest.at) }), { chest });
    const chestHeld = await box(chest.at);
    check('brassworks: a drill above the game\'s chest digs down to it and stops; the chest and its apples stay',
      chest.placed && chestAfter.above === 0 && chestAfter.id === chest.chestId && !!chestHeld && chestHeld[ids.APPLE] === 5, J({ chest, chestAfter, chestHeld }));

    // A drill stops at a block of another mod with a use of its own: a wayfarer_stones waystone placed
    // through the game's placing code stays, and so does its entry in that mod's list.
    if (ids['wayfarer_stones:waystone'] !== undefined) {
      const sp = await page.evaluate(`(${padSrc})(${J(ids)}, ${ids.STONE}, 10)`);
      const ws = await page.evaluate(({ sp, ids }) => {
        const game = window.game, { world, player } = game;
        player.mode = 'creative';
        player.pos = [sp[0] + 2.5, sp[1] + 1, sp[2] + 0.5];
        const placed = game.placeBlock({ hit: sp, normal: [0, 1, 0], id: ids.STONE, point: [sp[0] + 0.5, sp[1] + 1, sp[2] + 0.5] }, ids['wayfarer_stones:waystone']);
        const stone = [sp[0], sp[1] + 1, sp[2]], rig = [sp[0], sp[1] + 4, sp[2]];
        world.setBlock(stone[0], stone[1] + 1, stone[2], ids.STONE);
        world.setBlock(...rig, ids['brassworks:drill_rig']);
        return { placed, stone, rig };
      }, { sp, ids });
      await page.evaluate(`(${useOnSrc})(${J(ws.rig)}, ${ids.COAL}, 2)`);
      await ticks(20, 2);
      const after = await page.evaluate(({ ws }) => {
        const { world } = window.game;
        const saved = structuredClone(window.game.engine.modData.wayfarer_stones ?? null); // what the mod keeps (2.0: with the world)
        return { above: world.getBlock(ws.stone[0], ws.stone[1] + 1, ws.stone[2]), stone: world.getBlock(...ws.stone), entries: (saved?.stones || []).map((s) => [s.x, s.y, s.z]) };
      }, { ws });
      check('brassworks: a drill above a wayfarer_stones waystone digs down to it and stops; the waystone and its entry stay',
        ws.placed && after.above === 0 && after.stone === ids['wayfarer_stones:waystone'] && after.entries.some((e) => J(e) === J(ws.stone)), J({ ws, after }));
    }

    // Blocks a machine breaks are not the player's: the harvester picking a ripe berry bush above did
    // not earn Hearthside's Bramble Picker. Breaking a drill gives back its unburnt coal, and the game
    // drops what its slots hold.
    const bramble = await page.evaluate(() => window.game.achievements.tracker.has('hearthside_kitchen:bramble_picker'));
    check('brassworks: a berry bush the harvester picks does not earn Hearthside\'s Bramble Picker', bramble === false, J({ bramble }));
    const broke = await page.evaluate(({ wet, ids }) => {
      const { entities, breakBlock, player, inv } = window.game;
      player.mode = 'survival';
      inv.slots.fill(null);
      for (let i = 0; i < 9; i++) inv.slots[i] = { id: ids.PICK_IRON, count: 1, dur: 200 };
      entities.items.length = 0;
      breakBlock({ hit: wet, id: ids['brassworks:drill_rig'], normal: [0, 1, 0] });
      const out = {};
      for (const it of entities.items) out[it.id] = (out[it.id] || 0) + it.count;
      entities.items.length = 0;
      return out;
    }, { wet, ids });
    check('brassworks: breaking a drill drops the drill and gives back its unburnt fuel as coal (143 blocks: 8 coal)', broke[M('drill_rig')] === 1 && broke[ids.COAL] === 8, J(broke));

    // No crop or fuel tables of its own: it reads both from the game (mod API 1.4).
    const exp = await import(pathToFileURL(path.join(MODS, 'brassworks', 'main.js')).href);
    check('brassworks: keeps no crop or fuel table of its own (GAME_CROPS and DRILL_FUEL are gone)', exp.GAME_CROPS === undefined && exp.DRILL_FUEL === undefined, J(Object.keys(exp)));
    check('brassworks: no problems after the section', noProblems(g), problems(g).join('; '));
  });

  // A world from the 2.0.0 mod: its machines' products were kept in the mod's own storage ('buf', by
  // name). The first time such a machine's chunk is loaded they move into the machine's slots.
  const POS = { gen: [8, 430, 8], drill: [12, 430, 8] };
  const init = `(() => {
    const real = Storage.prototype.getItem;
    let done = false;
    Storage.prototype.getItem = function (key) {
      const v = real.call(this, key);
      if (done || typeof key !== 'string' || !key.startsWith('blockhaven-mod-store2:')) return v;
      done = true;
      let s = null;
      try { s = JSON.parse(v); } catch { s = null; }
      if (!s || !s.mods) s = { mods: {} };
      s.mods.brassworks = { machines: {
        '${POS.gen.join()}': { type: 'generator', buf: { COBBLE: 5, 'deepvein_ores:raw_zinc': 3 }, fuel: 0, depth: 0, t: 0, done: false },
        '${POS.drill.join()}': { type: 'drill', buf: { RAW_COPPER: 2 }, fuel: 40, depth: 3, t: 0, done: false },
      } };
      return JSON.stringify(s);
    };
  })()`;
  await withMods(['brassworks'], async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    const loaded = await page.evaluate(async ({ POS, ids }) => {
      const { world, player } = window.game;
      player.fly = true; player.vel = [0, 0, 0]; player.pos = [POS.gen[0] + 0.5, POS.gen[1] + 3, POS.gen[2] + 0.5];
      for (let i = 0; i < 600 && !world.getChunk(0, 0); i++) await new Promise((r) => requestAnimationFrame(r));
      if (!world.getChunk(0, 0)) return false;
      world.setBlock(...POS.gen, ids['brassworks:cobble_generator']);
      world.setBlock(...POS.drill, ids['brassworks:drill_rig']);
      return true;
    }, { POS, ids });
    await page.evaluate(async () => { const { emitServer: emit } = await import('/src/modding.js'); for (let i = 0; i < 2; i++) emit('tick', { dt: 2 }); });
    const r = await page.evaluate(({ POS }) => {
      const held = (p) => { const d = window.game.world.dataAt(...p); const o = {}; for (const s of d?.slots || []) if (s) o[s.id] = (o[s.id] || 0) + s.count; return o; };
      const saved = structuredClone(window.game.engine.modData.brassworks ?? null); // what the mod keeps (2.0: with the world)
      return { gen: held(POS.gen), drill: held(POS.drill), saved: saved && saved.machines };
    }, { POS });
    const gk = POS.gen.join(), dk = POS.drill.join();
    check('brassworks: a 2.0.0 generator\'s stored cobblestone and raw zinc move into its slots (it then makes more)',
      loaded && r.gen[ids.COBBLE] >= 5 && r.gen[ids['deepvein_ores:raw_zinc']] === 3, J({ loaded, gen: r.gen }));
    check('brassworks: a 2.0.0 drill\'s stored raw copper moves into its slots, and it keeps its fuel and depth',
      r.drill[ids.RAW_COPPER] === 2 && r.saved && r.saved[dk] && r.saved[dk].fuel >= 39 && r.saved[dk].depth >= 3 && J(r.saved[dk].buf) === '{}' && r.saved[gk] && J(r.saved[gk].buf) === '{}', J({ drill: r.drill, saved: r.saved }));
    check('brassworks: no problems after the 2.0.0 world', noProblems(g), problems(g).join('; '));
  }, { init });
}

/** In the page: clicks Play so the game runs as when played (ticks, keys); resolves once playing. */
async function play(page) {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
}

// ---------- builders_wand: the wand places its 3 x 3 at y 300 and at the top of the world, takes blocks in Survival, achievement ----------
if (want('builders_wand')) {
  await withMods(['builders_wand', ...['wayfarer_stones', 'masons_palette'].filter((m) => MODS2.includes(m))], async (g, ids) => {
    const page = g.page;
    const Wd = (k) => ids[`builders_wand:${k}`];
    const J = (x) => JSON.stringify(x);
    check('builders_wand: no dependencies (the game\'s Bronze and Silver Ingots)', !man.builders_wand.dependencies && !man.builders_wand.optionalDependencies, J(man.builders_wand.dependencies));
    const made = await page.evaluate(`(${gridSrc})(${J([
      [ids.BRONZE_INGOT, ids.BRONZE_INGOT, ids.COPPER_INGOT, ids.STICK, null, null, null, null, null],
      [Wd('builders_wand'), ids.SILVER_INGOT, ids.SILVER_INGOT, ids.SHARD, ids.SHARD, ids.SHARD, null, null, null],
      [ids.BRONZE_INGOT, ids.BRONZE_INGOT, ids.SHARD, ids.STICK, null, null, null, null, null],
    ])})`);
    check('builders_wand: the builder\'s wand crafts from 2 Bronze Ingots, a Copper Ingot and a Stick (no Skyglass Shard); the architect\'s from it, 2 Silver Ingots and 3 Shards',
      J(made) === J([[Wd('builders_wand'), 1], [Wd('architects_wand'), 1], null]), J(made));

    // A platform of stone (side `n`) with its top at y; the player, in `mode`, flies 3 above its centre
    // looking down holding `wand`, with `stone` Stone in the next slot, and right-clicks once.
    const use = (y, dx, n, wand, mode, stone) => page.evaluate(({ ids, y, dx, n, wand, mode, stone }) => {
      const game = window.game, { world, player, inv } = game;
      const p0 = player.pos.map(Math.floor), x0 = p0[0] + dx, z0 = p0[2];
      const r = (n - 1) / 2;
      for (let i = -r - 1; i <= r + 1; i++) for (let k = -r - 1; k <= r + 1; k++) for (let j = 0; j <= 4 && y + j < 512; j++) {
        world.setBlock(x0 + i, y + j, z0 + k, j === 0 && Math.abs(i) <= r && Math.abs(k) <= r ? ids.STONE : 0);
      }
      player.mode = mode; player.fly = true; player.vel = [0, 0, 0];
      player.pos = [x0 + 0.5, y + 3, z0 + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
      inv.slots.fill(null);
      const sel = game.ui.game.getSelected();
      inv.slots[sel] = { id: wand, count: 1 };
      if (stone) inv.slots[(sel + 1) % 9] = { id: ids.STONE, count: stone };
      const h = game.lookHit();
      game.useHeld();
      let placed = 0;
      for (let i = -r - 1; i <= r + 1; i++) for (let k = -r - 1; k <= r + 1; k++) if (world.getBlock(x0 + i, y + 1, z0 + k) === ids.STONE) placed++;
      return { looked: h && h.block ? [h.block.hit, h.block.id] : null, placed, stone: inv.countOf(ids.STONE) };
    }, { ids, y, dx, n, wand, mode, stone });

    const at300 = await use(300, 6, 3, Wd('builders_wand'), 'creative', 0);
    check('builders_wand: the builder\'s wand used on a 3 x 3 stone platform at y 300 places its 3 x 3 on top', at300.placed === 9, J(at300));
    const top = await use(510, 14, 3, Wd('builders_wand'), 'creative', 0);
    check('builders_wand: on a platform at y 510 it places its 3 x 3 at y 511, the top layer of the world', top.placed === 9, J(top));
    const arch = await use(300, 22, 5, Wd('architects_wand'), 'creative', 0);
    check('builders_wand: the architect\'s wand places 5 x 5 at y 300', arch.placed === 25, J(arch));

    await page.evaluate(() => { window.game.player.mode = 'survival'; });
    const before = await page.evaluate(() => window.game.achievements.tracker.has('builders_wand:wide_strokes'));
    const few = await use(300, -8, 3, Wd('builders_wand'), 'survival', 5);
    check('builders_wand: in Survival with 5 Stone it places 5 and takes all 5', few.placed === 5 && few.stone === 0, J(few));
    const none = await use(300, -16, 3, Wd('builders_wand'), 'survival', 0);
    check('builders_wand: in Survival with no Stone it places nothing', none.placed === 0, J(none));
    const nine = await use(300, -24, 3, Wd('builders_wand'), 'survival', 12);
    check('builders_wand: in Survival with 12 Stone it places 9 and takes 9', nine.placed === 9 && nine.stone === 3, J(nine));
    // The player standing at a cell edge (x 0.8 into the clicked block's cell: the 0.6-wide body
    // overlaps the next cell too): the 3 x 3 skips both cells the player is in, and takes only what it placed.
    const edge = await page.evaluate(({ ids, wand }) => {
      const game = window.game, { world, player, inv } = game;
      const p0 = player.pos.map(Math.floor), x0 = p0[0] - 32, y = 300, z0 = p0[2];
      for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) for (let j = 0; j <= 4; j++) world.setBlock(x0 + i, y + j, z0 + k, j === 0 && Math.abs(i) <= 1 && Math.abs(k) <= 1 ? ids.STONE : 0);
      player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0];
      player.pos = [x0 + 0.8, y + 1, z0 + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
      inv.slots.fill(null);
      const sel = game.ui.game.getSelected();
      inv.slots[sel] = { id: wand, count: 1 };
      inv.slots[(sel + 1) % 9] = { id: ids.STONE, count: 12 };
      const h = game.lookHit();
      game.useHeld();
      const at = (dx, dy) => world.getBlock(x0 + dx, y + dy, z0) === ids.STONE;
      let placed = 0;
      for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (world.getBlock(x0 + i, y + 1, z0 + k) === ids.STONE) placed++;
      return { looked: h && h.block ? h.block.hit : null, x0, placed, inPlayer: [at(0, 1), at(1, 1), at(0, 2), at(1, 2)], stone: inv.countOf(ids.STONE) };
    }, { ids, wand: Wd('builders_wand') });
    check('builders_wand: with the player at a cell edge the 3 x 3 skips both cells the player overlaps (7 placed, 7 taken)',
      !!edge.looked && edge.looked[0] === edge.x0 && edge.looked[1] === 300 && edge.placed === 7 && edge.inPlayer.every((b) => !b) && edge.stone === 5, J(edge));
    const earned = await page.waitForFunction(() => window.game.achievements.tracker.has('builders_wand:wide_strokes'), null, { timeout: 5000 }).then(() => true, () => false);
    check('builders_wand: placing nine at once in Survival earns Wide Strokes (five does not)', before === false && earned, J({ before, earned }));

    // Plants: the wand places as the player would (mod API 1.4 placeBlock): over a flower, which the
    // game lets a block replace, but not over a crop; nothing is dropped.
    const plants = await page.evaluate(({ ids, wand }) => {
      const game = window.game, { world, player, inv, entities } = game;
      const p0 = player.pos.map(Math.floor), x0 = p0[0] + 30, y = 300, z0 = p0[2];
      for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) for (let j = 0; j <= 4; j++) world.setBlock(x0 + i, y + j, z0 + k, j === 0 && Math.abs(i) <= 1 && Math.abs(k) <= 1 ? ids.STONE : 0);
      world.setBlock(x0 - 1, y + 1, z0 - 1, ids.FLOWER_RED);
      world.setBlock(x0 + 1, y + 1, z0 + 1, ids.WHEAT_CROP_3);
      player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
      player.pos = [x0 + 0.5, y + 3, z0 + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
      inv.slots.fill(null);
      inv.slots[game.ui.game.getSelected()] = { id: wand, count: 1 };
      entities.items.length = 0;
      game.useHeld();
      let placed = 0;
      for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (world.getBlock(x0 + i, y + 1, z0 + k) === ids.STONE) placed++;
      const out = { placed, flower: world.getBlock(x0 - 1, y + 1, z0 - 1), crop: world.getBlock(x0 + 1, y + 1, z0 + 1), dropped: entities.items.length };
      entities.items.length = 0;
      return out;
    }, { ids, wand: Wd('builders_wand') });
    check('builders_wand: like the player\'s placing, it builds over a flower but not over a ripe crop (8 placed, the crop stays, nothing dropped)',
      plants.placed === 8 && plants.flower === ids.STONE && plants.crop === ids.WHEAT_CROP_3 && plants.dropped === 0, J(plants));

    // A pillar lying east-west (masons_palette ~x): its copies lie the same way, and the upright pillar is what it takes in Survival.
    if (ids['masons_palette:stone_pillar~x'] !== undefined) {
      const pil = await page.evaluate(({ ids, wand }) => {
        const game = window.game, { world, player, inv } = game;
        const LYING = ids['masons_palette:stone_pillar~x'], UP = ids['masons_palette:stone_pillar'];
        const p0 = player.pos.map(Math.floor), x0 = p0[0] + 38, y = 300, z0 = p0[2];
        for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) for (let j = 0; j <= 4; j++) world.setBlock(x0 + i, y + j, z0 + k, j === 0 && Math.abs(i) <= 1 && Math.abs(k) <= 1 ? LYING : 0);
        player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0];
        player.pos = [x0 + 0.5, y + 3, z0 + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
        inv.slots.fill(null);
        const sel = game.ui.game.getSelected();
        inv.slots[sel] = { id: wand, count: 1 };
        inv.slots[(sel + 1) % 9] = { id: UP, count: 20 };
        game.useHeld();
        const got = [];
        for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) got.push(world.getBlock(x0 + i, y + 1, z0 + k));
        return { lying: got.filter((b) => b === LYING).length, other: got.filter((b) => b !== LYING), left: inv.countOf(UP) };
      }, { ids, wand: Wd('builders_wand') });
      check('builders_wand: copies of a pillar lying east-west lie east-west too, taking upright pillars from the inventory (9 placed, 9 taken)',
        pil.lying === 9 && pil.left === 11, J(pil));
    }

    // A block of another mod with a use of its own (`interactive`): the wand leaves the click to it, so
    // on a 3 x 3 of waystones it places no waystone and takes none (in Survival, holding 5).
    if (ids['wayfarer_stones:waystone'] !== undefined) {
      const ws = await page.evaluate(({ ids, wand }) => {
        const game = window.game, { world, player, inv } = game;
        const STONE = ids['wayfarer_stones:waystone'];
        const p0 = player.pos.map(Math.floor), x0 = p0[0] + 12, y = 300, z0 = p0[2];
        for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) for (let j = 0; j <= 4; j++) world.setBlock(x0 + i, y + j, z0 + k, j === 0 && Math.abs(i) <= 1 && Math.abs(k) <= 1 ? STONE : 0);
        player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0];
        player.pos = [x0 + 0.5, y + 3, z0 + 0.5]; player.yaw = 0; player.pitch = -Math.PI / 2 + 0.01;
        inv.slots.fill(null);
        const sel = game.ui.game.getSelected();
        inv.slots[sel] = { id: wand, count: 1 };
        inv.slots[(sel + 1) % 9] = { id: STONE, count: 5 };
        const h = game.lookHit();
        game.useHeld();
        let placed = 0;
        for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (world.getBlock(x0 + i, y + 1, z0 + k) !== 0) placed++;
        return { looked: h && h.block ? h.block.id : null, placed, held: inv.countOf(STONE) };
      }, { ids, wand: Wd('builders_wand') });
      check('builders_wand: used on wayfarer_stones waystones the wand places nothing and takes nothing',
        ws.looked === ids['wayfarer_stones:waystone'] && ws.placed === 0 && ws.held === 5, J(ws));
    }
    check('builders_wand: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- lift_blocks: a lift at y 300 carries the player up to one at y 340, sneaking brings them down ----------
if (want('lift_blocks')) {
  await withMods(['lift_blocks'], async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    const LIFT = ids['lift_blocks:lift'];
    const made = await page.evaluate(`(${gridSrc})(${J([
      [ids.COBBLE, ids.COBBLE, ids.COBBLE, ids.COBBLE, ids.COPPER_INGOT, ids.GLASS, null, null, null],
      [ids.COBBLE, ids.COBBLE, ids.COBBLE, ids.COBBLE, ids.SHARD, ids.GLASS, null, null, null],
    ])})`);
    check('lift_blocks: two lifts craft from 4 Cobblestone, a Copper Ingot and Glass (no Skyglass Shard: made before iron)',
      J(made) === J([[LIFT, 2], null]), J(made));

    const col = await page.evaluate(({ ids, LIFT }) => {
      const { world, player } = window.game;
      const p0 = player.pos.map(Math.floor), x = p0[0] + 5, z = p0[2] + 5;
      for (let y = 296; y <= 346; y++) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) world.setBlock(x + i, y, z + k, 0);
      if (LIFT !== undefined) { world.setBlock(x, 300, z, LIFT); world.setBlock(x, 340, z, LIFT); }
      return [x, z];
    }, { ids, LIFT });
    await play(page);
    // Standing on the lift at y 300 in Survival; wait until standing on it, then jump. Standing is
    // read from the position and the vertical speed: the game's onGround is true only on a frame
    // whose downward move collides (src/physics.js), and all waits are in game time.
    const standing = (top) => `Math.abs(window.game.player.pos[1] - ${top}) < 0.01 && Math.abs(window.game.player.vel[1]) < 0.01`;
    await page.evaluate(({ col }) => {
      const { player } = window.game;
      player.mode = 'survival'; player.fly = false; player.vel = [0, 0, 0];
      player.pos = [col[0] + 0.5, 301, col[1] + 0.5];
    }, { col });
    const grounded = await gameWait(page, 3, standing(301));
    const goingUpBefore = await page.evaluate(() => window.game.achievements.tracker.has('lift_blocks:going_up'));
    await page.keyboard.down('Space');
    const up = await gameWait(page, 3, 'window.game.player.pos[1] > 340.5 && window.game.player.pos[1] < 343');
    await page.keyboard.up('Space');
    const upPos = await page.evaluate(() => window.game.player.pos.slice());
    const goingUp = await page.waitForFunction(() => window.game.achievements.tracker.has('lift_blocks:going_up'), null, { timeout: 5000 }).then(() => true, () => false);
    check('lift_blocks: jumping on a lift at y 300 carries the player up to the lift at y 340', grounded && up, J({ grounded, upPos }));
    check('lift_blocks: riding a lift up in Survival earns Going Up', goingUpBefore === false && goingUp, J({ goingUpBefore, goingUp }));
    // Landed and standing still on the upper lift (its top is y 341), then sneak.
    const landedOk = await gameWait(page, 3, standing(341));
    const landed = await page.evaluate(() => ({ pos: window.game.player.pos.slice(), vel: window.game.player.vel.slice() }));
    await page.keyboard.down('ShiftLeft');
    const down = await gameWait(page, 3, 'window.game.player.pos[1] > 300.5 && window.game.player.pos[1] < 302');
    await page.keyboard.up('ShiftLeft');
    const downPos = await page.evaluate(() => window.game.player.pos.slice());
    check('lift_blocks: standing still on the lift at y 340 and sneaking brings the player down to the lift at y 300', up && landedOk && down, J({ up, landedOk, landed, downPos }));
    check('lift_blocks: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- cartographer_hud: the minimap names the biome with api.biomes.info, underground too; fluids drawn ----------
if (want('cartographer_hud')) {
  await withMods(['cartographer_hud'], async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    await play(page);
    // Two places of different surface biomes, high in the air; one in an underground biome under the ground.
    const places = await page.evaluate(async () => {
      const { BIOME_KEYS } = await import('/src/biomes.js');
      const { world, player } = window.game;
      const p0 = player.pos.map(Math.floor);
      const first = BIOME_KEYS[world.biomeAt(p0[0], p0[2])];
      let second = null;
      for (let d = 16; d < 4000 && !second; d += 16) {
        for (const [x, z] of [[p0[0] + d, p0[2]], [p0[0], p0[2] + d], [p0[0] - d, p0[2]], [p0[0], p0[2] - d]]) {
          const k = BIOME_KEYS[world.biomeAt(x, z)];
          if (k !== first) { second = { x, z, key: k }; break; }
        }
      }
      let under = null;
      for (let dx = -24; dx <= 24 && !under; dx += 2) for (let dz = -24; dz <= 24 && !under; dz += 2) {
        const x = p0[0] + dx, z = p0[2] + dz;
        if (!world.getChunk(x >> 4, z >> 4)) continue;
        const top = world.topSolidY(x, z);
        for (let y = 20; y < top - 4; y += 2) {
          const u = world.terrain.under(x, y, z);
          if (u) { under = { x, y, z, u }; break; }
        }
      }
      return { first: { x: p0[0], z: p0[2], key: first }, second, under };
    });
    // The text the minimap's info line shows a player at p (its biome part), after its next update.
    // The map's two text lines are drawn on its panel's canvas (mod API 1.4 api.ui.panel): read them
    // by recording what is drawn there, joined as "x, y, z · Biome · hh:mm".
    await page.evaluate(() => {
      if (window.__cartoLines) return;
      window.__cartoLines = [];
      const real = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        if (this.canvas.closest && this.canvas.closest('.mod-panel[data-mod="cartographer_hud"]')) {
          window.__cartoLines.push(String(text));
          if (window.__cartoLines.length > 2) window.__cartoLines.shift();
        }
        return real.call(this, text, ...rest);
      };
    });
    const shown = (p) => page.evaluate(async (p) => {
      const { player } = window.game;
      player.fly = true; player.vel = [0, 0, 0]; player.pos = [p[0] + 0.5, p[1], p[2] + 0.5];
      const line = () => window.__cartoLines.join(' · ');
      const want = `${p[0]}, ${p[1]}, ${p[2]} ·`;
      for (let i = 0; i < 200 && !line().startsWith(want); i++) await new Promise((r) => setTimeout(r, 25));
      player.pos = [p[0] + 0.5, p[1], p[2] + 0.5];
      return line();
    }, p);
    const biomeOf = (t) => (t.split(' · ')[1] || '');
    const gameName = (key) => page.evaluate(async (key) => {
      const { BIOME_KEYS, BIOME_NAMES } = await import('/src/biomes.js');
      return BIOME_NAMES[BIOME_KEYS.indexOf(key)];
    }, key);
    const a = await shown([places.first.x, 400, places.first.z]);
    const b = places.second && await shown([places.second.x, 400, places.second.z]);
    const names = [await gameName(places.first.key), places.second && await gameName(places.second.key)];
    check('cartographer_hud: the minimap\'s biome text is the game\'s name of the player\'s biome at two places of different biomes',
      !!places.second && biomeOf(a) === names[0] && biomeOf(b) === names[1] && names[0] !== names[1], J({ places, a, b, names }));
    const u = places.under && await shown([places.under.x, places.under.y, places.under.z]);
    const uName = places.under && await page.evaluate(async (i) => (await import('/src/biomes.js')).UNDER_NAMES[i], places.under.u);
    check('cartographer_hud: below ground in an underground biome the minimap shows that biome\'s name', !!places.under && biomeOf(u) === uName, J({ under: places.under, u, uName }));

    // The panel: in the top-right corner of the game's HUD, nothing of the mod's own on the page; M
    // (a mod key, listed in Settings > Controls) switches close view, wide view, hidden, and back.
    const panel = await page.evaluate(async () => {
      const { MOD_KEYS } = await import('/src/modding.js');
      const el = () => document.querySelector('#mod-panels [data-corner="top-right"] .mod-panel[data-mod="cartographer_hud"]');
      const key = MOD_KEYS.find((k) => k.modId === 'cartographer_hud' || (k.id || '').startsWith('cartographer_hud'));
      return { inCorner: !!el(), own: !!document.getElementById('cartographer'), size: el() ? [el().querySelector('canvas').width, el().querySelector('canvas').height] : null, key: key ? { id: key.id, label: key.label } : null };
    });
    const hiddenAfter = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('KeyM');
      hiddenAfter.push(await page.evaluate(() => document.querySelector('.mod-panel[data-mod="cartographer_hud"]')?.hidden ?? null));
    }
    check('cartographer_hud: the minimap is a HUD panel in the top-right corner (192 x 224), not an element of its own',
      panel.inCorner && !panel.own && J(panel.size) === J([192, 224]), J(panel));
    check('cartographer_hud: its key is a mod key, and M switches close view, wide view, hidden, and back', !!panel.key && J(hiddenAfter) === J([false, true, false]), J({ key: panel.key, hiddenAfter }));

    // The names come from api.biomes.info (the game's names are its keys made readable, so test with stand-ins).
    const carto = await import(pathToFileURL(path.join(MODS, 'cartographer_hud', 'main.js')).href);
    const biomeText = carto.biomeText || (() => 'no biomeText export'), column = carto.column || (() => ({ rgb: [], fluid: null }));
    const stand = (under, top) => ({
      world: { biome: () => 'amber_woods', underBiome: () => under, topY: () => top },
      biomes: { info: (k) => ({ amber_woods: { name: 'Stand-in Surface' }, mossy_hollows: { name: 'Stand-in Hollows' } })[k] || null },
    });
    const texts = [biomeText(stand(null, 200), 1, 300, 1), biomeText(stand('mossy_hollows', 200), 1, 100, 1), biomeText(stand('mossy_hollows', 200), 1, 250, 1)];
    check('cartographer_hud: the biome text comes from api.biomes.info, the underground one only below the top block (stand-in api)',
      J(texts) === J(['Stand-in Surface', 'Stand-in Hollows', 'Stand-in Surface']), J(texts));
    // Flowing water and lava over the ground are drawn (the 1.0 minimap drew only still water), with the game's blocks.
    const fluids = await page.evaluate(async () => {
      const { BLOCKS, B, FLOW_BASE } = await import('/src/blocks.js');
      return { stone: B.STONE, flow: FLOW_BASE + 3, still: B.WATER, lava: B.LAVA, info: Object.fromEntries([B.STONE, FLOW_BASE + 3, B.WATER, B.LAVA].map((id) => [id, { name: BLOCKS[id].name, shape: BLOCKS[id].shape }])) };
    });
    const colors = { [fluids.stone]: [120, 120, 120], [fluids.lava]: [230, 90, 20], [fluids.still]: [40, 60, 200], [fluids.flow]: [40, 60, 200] };
    const over = (fluid) => column({
      world: { topY: () => 10, getBlock: (x, y) => (y === 10 ? fluids.stone : y === 11 && fluid ? fluid : 0) },
      blocks: { info: (id) => fluids.info[id] || { name: 'Other', shape: 'cube' } },
    }, 0, 0, (id) => colors[id]);
    const cols = { dry: over(0), flow: over(fluids.flow), still: over(fluids.still), lava: over(fluids.lava) };
    check('cartographer_hud: flowing water is tinted like still water and lava is drawn in its own colour, not as the ground',
      J(cols.dry.rgb) === J(colors[fluids.stone]) && cols.flow.fluid === 'Water' && J(cols.flow.rgb) === J(cols.still.rgb) && J(cols.flow.rgb) !== J(cols.dry.rgb) && J(cols.lava.rgb) === J(colors[fluids.lava]),
      J(cols));
    check('cartographer_hud: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- feller_and_vein: fells every wood however tall, vein-mines every ore with the held tool's tier, achievement ----------
if (want('feller_and_vein')) {
  await withMods(['feller_and_vein', 'deepvein_ores'], async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    // Its tables are the game's: the eight woods (log, leaves) and, by name, exactly the game's ores.
    const mod = await import(pathToFileURL(path.join(MODS, 'feller_and_vein', 'main.js')).href);
    const game = await page.evaluate(async () => {
      const { WOODS, ORES } = await import('/src/content.js');
      const { B } = await import('/src/blocks.js');
      return { woods: WOODS.map((w) => [w.log, w.leaves]), ores: ORES.flatMap((o) => [o.block, o.deep]).filter(Boolean).sort(), names: Object.keys(B) };
    });
    const oreNames = game.names.filter((n) => mod.isOreName?.(n)).sort();
    check('feller_and_vein: its WOODS are the game\'s eight (log, leaves)', J(mod.WOODS) === J(game.woods), J({ mod: mod.WOODS, game: game.woods }));
    check('feller_and_vein: of the game\'s block names, exactly the game\'s ores (deep forms too) are ores to it', J(oreNames) === J(game.ores), J({ oreNames, game: game.ores }));
    check('feller_and_vein: mod blocks whose key ends in _ore are ores; others are not',
      mod.isOreName?.('deepvein_ores:zinc_ore') && mod.isOreName?.('deepvein_ores:deep_zinc_ore') && !mod.isOreName?.('brassworks:drill_rig') && !mod.isOreName?.('deepvein_ores:zinc_block'), '');

    // Its harvest rule is the game's canHarvest, for every ore (and mod ore) against every pickaxe.
    const pairs = await page.evaluate(async () => {
      const { BLOCKS, B } = await import('/src/blocks.js');
      const { ITEMS, canHarvest } = await import('/src/items.js');
      const { ORES } = await import('/src/content.js');
      const ores = ORES.flatMap((o) => [o.block, o.deep]).filter(Boolean).map((k) => B[k]);
      BLOCKS.forEach((b, i) => { if (b && b.mod && /_ore$/.test(b.key)) ores.push(i); });
      const picks = Object.values(ITEMS).filter((it) => it && it.tool && it.tool.type === 'pickaxe');
      const out = [];
      for (const o of ores) for (const t of [null, ...picks]) {
        out.push({ block: { tool: BLOCKS[o].tool, tier: BLOCKS[o].tier }, tool: t && { type: t.tool.type, tier: t.tool.tier }, game: canHarvest(BLOCKS[o], t && t.tool), what: `${BLOCKS[o].name} / ${t ? t.name : 'hand'}` });
      }
      return out;
    });
    const differ = pairs.filter((p) => mod.canHarvest?.(p.block, p.tool) !== p.game).map((p) => p.what);
    check(`feller_and_vein: its harvest rule agrees with the game's canHarvest for every ore and pickaxe (${pairs.length} pairs)`, pairs.length > 100 && differ.length === 0, differ.slice(0, 10).join('; '));

    // Builds `blocks` ([dx, dy, dz, name]) around a cleared spot at y 300 (the next spot, or spot `at`); returns the spot.
    let spot = 0;
    const build = (blocks, at) => page.evaluate(({ ids, blocks, n }) => {
      const { world, player } = window.game;
      const p0 = player.pos.map(Math.floor), x = p0[0] + 12 * n - 30, y = 300, z = p0[2] + 12;
      for (let i = -5; i <= 5; i++) for (let k = -5; k <= 5; k++) for (let j = -1; j <= 40; j++) world.setBlock(x + i, y + j, z + k, 0);
      for (const [dx, dy, dz, name] of blocks) world.setBlock(x + dx, y + dy, z + dz, ids[name]);
      return [x, y, z];
    }, { ids, blocks, n: at ?? spot++ });
    // In Survival, holding `tool` (fresh, or with `dur` uses left), breaks the block at p through the
    // game's breaking code (sneaking or not: the sneak key is held around it); returns the drops by
    // name, what is left at the `look` offsets and the held slot afterwards.
    const breakAt = async (p, tool, sneak, look, dur) => {
      if (sneak) await page.keyboard.down('ShiftLeft');
      const r = await page.evaluate(async ({ ids, p, tool, look, dur }) => {
        const { ITEMS } = await import('/src/items.js');
        const game = window.game, { world, player, inv, entities } = game;
        player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0];
        inv.slots.fill(null);
        inv.slots[game.ui.game.getSelected()] = { id: ids[tool], count: 1, dur: dur ?? ITEMS[ids[tool]].tool.dur };
        entities.items.length = 0;
        game.breakBlock({ hit: p, id: world.getBlock(...p), normal: [0, 1, 0] });
        const name = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
        const drops = {};
        for (const it of entities.items) drops[name[it.id]] = (drops[name[it.id]] || 0) + it.count;
        const left = look.map(([dx, dy, dz]) => name[world.getBlock(p[0] + dx, p[1] + dy, p[2] + dz)] || 'AIR');
        entities.items.length = 0;
        const held = inv.slots[game.ui.game.getSelected()];
        return { drops, left, held: held ? { tool: name[held.id], dur: held.dur } : null };
      }, { ids, p, tool, look, dur });
      if (sneak) await page.keyboard.up('ShiftLeft');
      return r;
    };
    await play(page);
    await page.evaluate(() => { const p = window.game.player; p.mode = 'survival'; p.fly = true; });

    // A redwood: a column of 30 logs with a crown of leaves over its top.
    const tree = (log, leaves, h) => {
      const b = [];
      for (let y = 0; y < h; y++) b.push([0, y, 0, log]);
      for (let y = h - 3; y <= h; y++) for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) if ((i || k || y === h) && Math.abs(i) + Math.abs(k) <= 3) b.push([i, y, k, leaves]);
      return b;
    };
    const trunk = (h) => Array.from({ length: h }, (_, y) => [0, y, 0]);
    const beforeTimber = await page.evaluate(() => window.game.achievements.tracker.has('feller_and_vein:timber'));
    const rp = await build(tree('REDWOOD_LOG', 'REDWOOD_LEAVES', 30));
    const red = await breakAt(rp, 'AXE_IRON', false, [...trunk(30), [1, 28, 0], [0, 30, 0]]);
    check('feller_and_vein: one axe break fells a 30-block REDWOOD column whole (and its leaves), giving 30 Redwood Logs',
      red.drops.REDWOOD_LOG === 30 && red.left.every((n) => n === 'AIR'), J(red));
    const timber = await page.waitForFunction(() => window.game.achievements.tracker.has('feller_and_vein:timber'), null, { timeout: 5000 }).then(() => true, () => false);
    check('feller_and_vein: felling the redwood in Survival earns Timber!', beforeTimber === false && timber, J({ beforeTimber, timber }));
    const mp = await build(tree('MAPLE_LOG', 'MAPLE_LEAVES', 30));
    const maple = await breakAt(mp, 'AXE_IRON', false, trunk(30));
    check('feller_and_vein: one axe break fells a 30-block MAPLE trunk whole, giving 30 Amber Maple Logs', maple.drops.MAPLE_LOG === 30 && maple.left.every((n) => n === 'AIR'), J(maple));
    // Every one of the game's eight woods: an 8-log tree with its leaves falls whole to one axe break.
    const felled = [];
    for (const [i, [log, leaves]] of game.woods.entries()) {
      const fp = await build(tree(log, leaves, 8), i % 4);
      const r = await breakAt(fp, 'AXE_IRON', false, [...trunk(8), [1, 6, 0]]);
      felled.push({ log, drops: r.drops[log] ?? 0, left: r.left.filter((n) => n !== 'AIR') });
    }
    const notFelled = felled.filter((f) => f.drops !== 8 || f.left.length);
    check(`feller_and_vein: each of the game's ${felled.length} woods is felled whole by one axe break (8 logs and their leaves)`,
      felled.length === 8 && notFelled.length === 0, J(notFelled.length ? notFelled : felled.map((f) => f.log)));
    // Wear: one axe use per extra log, stopping when the axe breaks. With 10 uses left the extra logs
    // take all 10 and the axe breaks; with the cut log that is 11 logs, and the other 19 stay. (The
    // game wears the axe for the cut log after the mods' blockBroken, when it is already gone.)
    const wp = await build(tree('REDWOOD_LOG', 'REDWOOD_LEAVES', 30));
    const worn = await breakAt(wp, 'AXE_WOOD', false, trunk(30), 10);
    const stood = worn.left.filter((n) => n === 'REDWOOD_LOG').length;
    check('feller_and_vein: felling wears the axe once per extra log and stops when it breaks (10 uses: 11 logs fall, 19 stay, no axe left)',
      worn.drops.REDWOOD_LOG === 11 && stood === 19 && worn.left.slice(0, 11).every((n) => n === 'AIR') && worn.held === null, J(worn));
    // A structure of 300 logs of one wood (10 x 10, 3 high) with leaves on top: one cut fells at most
    // 256 more logs (the cut one plus the 256 nearest it: 257); the other 43 stay.
    const big = [];
    for (let i = -5; i <= 4; i++) for (let k = -5; k <= 4; k++) { for (let y = 0; y < 3; y++) big.push([i, y, k, 'LOG']); big.push([i, 3, k, 'LEAVES']); }
    const bp = await build(big);
    const look = []; for (let i = -5; i <= 4; i++) for (let k = -5; k <= 4; k++) for (let y = 0; y < 3; y++) look.push([i, y, k]);
    const house = await breakAt(bp, 'AXE_IRON', false, look);
    const logsLeft = house.left.filter((n) => n === 'LOG').length;
    check('feller_and_vein: a 300-log structure with leaves on top is felled only up to the limit (257 logs fall, the other 43 stay)',
      house.drops.LOG === 257 && logsLeft === 43, J({ drops: house.drops, logsLeft }));
    const sp = await build(tree('MANGROVE_LOG', 'MANGROVE_LEAVES', 6));
    const single = await breakAt(sp, 'AXE_STONE', true, trunk(6).slice(1));
    check('feller_and_vein: sneaking cuts a single log', single.drops.MANGROVE_LOG === 1 && single.left.every((n) => n === 'MANGROVE_LOG'), J(single));

    // Veins of five, in a bent line.
    const vein = (name) => [[0, 0, 0, name], [1, 0, 0, name], [2, 1, 0, name], [2, 2, 1, name], [3, 3, 1, name]];
    const rest = [[1, 0, 0], [2, 1, 0], [2, 2, 1], [3, 3, 1]];
    const ip = await build(vein('DEEP_IRON_ORE'));
    const iron = await breakAt(ip, 'PICK_IRON', true, rest);
    check('feller_and_vein: sneak-mining one block of a 5-block DEEP_IRON vein with an iron pickaxe gives 5 Raw Iron', iron.drops.RAW_IRON === 5 && iron.left.every((n) => n === 'AIR'), J(iron));
    const op = await build(vein('ORE'));
    const sky = await breakAt(op, 'PICK_WOOD', true, rest);
    check('feller_and_vein: with a wooden pickaxe on a skyglass vein nothing drops and the other blocks stay', Object.keys(sky.drops).length === 0 && sky.left.every((n) => n === 'ORE'), J(sky));
    const cp = await build(vein('COPPER_ORE'));
    const plain = await breakAt(cp, 'PICK_STONE', false, rest);
    check('feller_and_vein: without sneaking a pickaxe breaks only the one ore block', plain.drops.RAW_COPPER === 1 && plain.left.every((n) => n === 'COPPER_ORE'), J(plain));
    const zp = await build(vein('deepvein_ores:zinc_ore'));
    const zinc = await breakAt(zp, 'PICK_COPPER', true, rest);
    check('feller_and_vein: a deepvein_ores:zinc_ore vein is mined whole with a copper pickaxe (5 Raw Zinc)',
      zinc.drops['deepvein_ores:raw_zinc'] === 5 && zinc.left.every((n) => n === 'AIR'), J(zinc));
    const zw = await build(vein('deepvein_ores:deep_zinc_ore'));
    const zincWeak = await breakAt(zw, 'PICK_STONE', true, rest);
    check('feller_and_vein: a stone pickaxe on a deep zinc vein (tier 3) gets nothing and leaves the vein', Object.keys(zincWeak.drops).length === 0 && zincWeak.left.every((n) => n === 'deepvein_ores:deep_zinc_ore'), J(zincWeak));
    // A log another mod's script breaks (blockBroken with `by`, mod API 1.4) fells nothing, even with
    // an axe in hand: only the player's own cut does.
    const scripted = await page.evaluate(async (ids) => {
      const { emitServer: emit } = await import('/src/modding.js');
      const { world, player, inv } = window.game;
      player.mode = 'survival';
      const p0 = player.pos.map(Math.floor), x = p0[0] + 20, y = p0[1] + 60, z = p0[2] + 20;
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = -1; dy <= 9; dy++) world.setBlock(x + dx, y + dy, z + dz, dy < 0 ? ids.STONE : 0);
      for (let dy = 1; dy <= 5; dy++) world.setBlock(x, y + dy, z, ids.LOG);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) world.setBlock(x + dx, y + 6, z + dz, ids.LEAVES);
      inv.slots.fill(null);
      for (let i = 0; i < 9; i++) inv.slots[i] = { id: ids.AXE_IRON, count: 1, dur: 200 };
      world.setBlock(x, y, z, 0);
      emit('blockBroken', { x, y, z, id: ids.LOG, by: 'some_mod', player: null });
      let logs = 0;
      for (let dy = 1; dy <= 5; dy++) if (world.getBlock(x, y + dy, z) === ids.LOG) logs++;
      return { logs };
    }, ids);
    check('feller_and_vein: a log broken by another mod\'s script fells nothing', scripted.logs === 5, J(scripted));
    check('feller_and_vein: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}


// ---------- all 16: achievements, and every block placing and every item given with all loaded ----------
if (MODS2.length === 16 && want('all')) {
  await withMods(MODS2, async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    const r = await page.evaluate(async (ids) => {
      const { BLOCKS } = await import('/src/blocks.js');
      const { ITEMS } = await import('/src/items.js');
      const { allAchievements } = await import('/src/achievements.js');
      const game = window.game, { world, player, inv } = game;
      const perMod = {};
      for (const a of allAchievements()) if (a.mod) perMod[a.mod] = (perMod[a.mod] || 0) + 1;
      // Every mod block a player can hold (not the later forms of a slab or stairs, not crop stages).
      const blocks = [];
      BLOCKS.forEach((b, id) => { if (b && b.mod && b.creative !== false && !b.crop) blocks.push(id); });
      const items = Object.values(ITEMS).filter((it) => it && it.mod).map((it) => it.id);
      player.mode = 'creative'; player.fly = true; player.vel = [0, 0, 0];
      const start = player.pos.slice(), p0 = start.map(Math.floor);
      const ox = p0[0] - 8, oy = p0[1] + 40, oz = p0[2] - 12;
      const badPlace = [];
      blocks.forEach((id, n) => {
        const x = ox + (n % 9) * 2, z = oz + Math.floor(n / 9) * 3;
        for (let y = -1; y <= 2; y++) world.setBlock(x, oy + y, z, y < 0 ? ids.GRASS : ids.AIR);
        player.pos = [x + 0.5, oy + 0.01, z + 2.5]; player.yaw = 0; player.pitch = -0.3;
        const placed = game.placeBlock({ hit: [x, oy - 1, z], normal: [0, 1, 0], id: ids.GRASS, point: [x + 0.5, oy, z + 0.5] }, id);
        const got = world.getBlock(x, oy, z);
        if (!placed || (got !== id && BLOCKS[got]?.item !== id)) badPlace.push(`${BLOCKS[id].mod}:${BLOCKS[id].key} placed=${placed} got=${BLOCKS[got]?.key ?? got}`);
      });
      player.pos = start; player.vel = [0, 0, 0];
      const badGive = [];
      for (const id of items) {
        inv.slots.fill(null);
        const left = inv.add(id, 1);
        if (left !== 0 || inv.countOf(id) !== 1) badGive.push(`${ITEMS[id].mod}:${ITEMS[id].key} left=${left}`);
      }
      inv.slots.fill(null);
      return { perMod, total: Object.values(perMod).reduce((a, b) => a + b, 0), blocks: blocks.length, items: items.length, badPlace, badGive };
    }, ids);
    check(`all 16: the mods register between 16 and 26 achievements (${r.total})`, r.total >= 16 && r.total <= 26, J(r.perMod));
    check(`all 16: each of the ${r.blocks} mod blocks places`, r.blocks > 0 && r.badPlace.length === 0, r.badPlace.join('; '));
    check(`all 16: each of the ${r.items} mod items can be given`, r.items > 0 && r.badGive.length === 0, r.badGive.join('; '));
    check('all 16: no problems after the section', noProblems(g), problems(g).join('; '));
  });
}

// ---------- oldworld: what the mods kept "for the player" in a world from before multiplayer still serves its maker ----------
// A 2.1.x world's mod store (one player, no names) is planted as the brassworks 2.0.0-world test
// does: a last waystone, six of the seven flowers picked, one wisp of credit, and a harvester
// nobody owns. Mods 3.0 keep these per player; the world's maker must not lose any of them.
if (want('oldworld') && ['runic_arcana', 'verdant_wilds', 'wayfarer_stones', 'brassworks'].every((id) => MODS2.includes(id))) {
  const STONE_AT = [8, 430, 8], HARV = [12, 430, 12], PAD = [4, 430, 4], PAD2 = [4, 430, 1];
  const SIX = ['lavender', 'bluebell', 'marigold', 'snowdrop', 'heather', 'marsh_iris'];
  const old = {
    runic_arcana: { wispCredit: 1 },
    verdant_wilds: { picked: SIX },
    wayfarer_stones: { stones: [{ x: STONE_AT[0], y: STONE_AT[1], z: STONE_AT[2], name: 'Old Stone', target: null }], last: STONE_AT.join() },
    brassworks: { machines: { [HARV.join()]: { type: 'harvester', buf: {}, fuel: 0, depth: 0, t: 0, done: false } } },
  };
  const init = `(() => {
    const real = Storage.prototype.getItem;
    let done = false;
    Storage.prototype.getItem = function (key) {
      const v = real.call(this, key);
      if (done || typeof key !== 'string' || !key.startsWith('blockhaven-mod-store2:')) return v;
      done = true;
      return JSON.stringify({ mods: ${JSON.stringify(old)} });
    };
  })()`;
  await withMods(['runic_arcana', 'verdant_wilds', 'wayfarer_stones', 'brassworks'], async (g, ids) => {
    const page = g.page;
    const J = (x) => JSON.stringify(x);
    const kept = () => page.evaluate(() => structuredClone(window.game.engine.modData));
    const name = await page.evaluate(() => window.game.engine.players.get('local').name);
    const built = await page.evaluate(async ({ ids, STONE_AT, HARV, PAD, PAD2 }) => {
      const { world, player } = window.game;
      player.mode = 'survival'; player.fly = true; player.vel = [0, 0, 0]; player.pos = [STONE_AT[0] + 0.5, STONE_AT[1] + 3, STONE_AT[2] + 0.5];
      for (let i = 0; i < 600 && !world.getChunk(0, 0); i++) await new Promise((r) => requestAnimationFrame(r));
      if (!world.getChunk(0, 0)) return false;
      world.setBlock(...STONE_AT, ids['wayfarer_stones:waystone']);
      world.setBlock(...HARV, ids['brassworks:crop_harvester']);
      world.setBlock(HARV[0] + 2, HARV[1] - 1, HARV[2], ids.FARMLAND);
      world.setBlock(HARV[0] + 2, HARV[1], HARV[2], ids.WHEAT_CROP_3);
      world.setBlock(...PAD, ids.STONE);
      world.setBlock(...PAD2, ids.STONE);
      return true;
    }, { ids, STONE_AT, HARV, PAD, PAD2 });

    // The return scroll, read far away, goes to the stone the maker last used.
    const back = await page.evaluate(({ ids }) => {
      const game = window.game, { player, inv } = game;
      player.fly = true; player.vel = [0, 0, 0];
      player.pos = [player.pos[0] + 30, player.pos[1] + 20, player.pos[2] + 30]; player.pitch = 1.4;
      inv.slots.fill(null);
      inv.slots[game.ui.game.getSelected()] = { id: ids['wayfarer_stones:return_scroll'], count: 2 };
      game.useHeld();
      return { pos: player.pos.slice(), left: inv.countOf(ids['wayfarer_stones:return_scroll']) };
    }, { ids });
    const k1 = await kept();
    check('oldworld: a return scroll takes the maker to the waystone they last used before multiplayer, and that stone is now theirs by name',
      built && Math.abs(back.pos[0] - (STONE_AT[0] + 0.5)) < 0.01 && Math.abs(back.pos[1] - (STONE_AT[1] + 1)) < 0.01 && back.left === 1 && k1.wayfarer_stones[`last:${name}`] === STONE_AT.join(),
      J({ built, back, kept: k1.wayfarer_stones }));

    // One wisp of credit from the old world: the light wand lights one wisp for nothing, and no more.
    const WISP = ids['runic_arcana:wisp_light'];
    const w1 = await page.evaluate(`(${useOnSrc})(${J(PAD)}, ${ids['runic_arcana:wand_light']}, 1)`);
    const lit1 = await page.evaluate((p) => window.game.world.getBlock(p[0], p[1] + 1, p[2]), PAD);
    const w2 = await page.evaluate(`(${useOnSrc})(${J(PAD2)}, ${ids['runic_arcana:wand_light']}, 1)`);
    const lit2 = await page.evaluate((p) => window.game.world.getBlock(p[0], p[1] + 1, p[2]), PAD2);
    const k2 = await kept();
    check('oldworld: the maker\'s one wisp of credit lights one wisp without a shard; the next needs a shard',
      lit1 === WISP && lit2 !== WISP && k2.runic_arcana.wispCredit === 0 && k2.runic_arcana[`wispCredit:${name}`] === 0, J({ w1, w2, lit1, lit2, kept: k2.runic_arcana }));

    // Six flowers picked before: the seventh earns Field Botanist, and the old list is taken over
    // (so a friend who joins later starts their own).
    const bot = await page.evaluate(({ lily, grass }) => {
      const { world, player, breakBlock } = window.game;
      player.mode = 'survival';
      const p = player.pos.map(Math.floor), q = [p[0] + 2, p[1] + 6, p[2]];
      world.setBlock(q[0], q[1] - 1, q[2], grass);
      world.setBlock(...q, lily);
      const before = window.game.achievements.tracker.has('verdant_wilds:field_botanist');
      breakBlock({ hit: q, id: lily, normal: [0, 1, 0] });
      return { before, earned: window.game.achievements.tracker.has('verdant_wilds:field_botanist') };
    }, { lily: ids['verdant_wilds:fire_lily'], grass: ids.GRASS });
    const k3 = await kept();
    check('oldworld: with six flowers picked before multiplayer, the seventh earns the maker Field Botanist; the old list becomes theirs alone',
      !bot.before && bot.earned && k3.verdant_wilds[`picked:${name}`]?.length === 7 && J(k3.verdant_wilds.picked) === '[]', J({ bot, kept: k3.verdant_wilds }));

    // A harvester from before multiplayer has no owner: alone in the world, its maker earns
    // Clockwork Harvest from it however far away they stand.
    const harv = await page.evaluate(async ({ HARV, ids }) => {
      const { emitServer } = await import('/src/modding.js');
      const { world, player } = window.game;
      player.fly = true; player.vel = [0, 0, 0]; player.pos = [HARV[0] + 40.5, HARV[1] + 3, HARV[2] + 0.5];
      const before = window.game.achievements.tracker.has('brassworks:clockwork_harvest');
      for (let i = 0; i < 2; i++) emitServer('tick', { dt: 4.5 });
      return { before, loaded: world.isLoaded?.(HARV[0], HARV[2]) ?? Boolean(world.getChunk(0, 0)), crop: world.getBlock(HARV[0] + 2, HARV[1], HARV[2]), want: ids.WHEAT_CROP_0,
        earned: window.game.achievements.tracker.has('brassworks:clockwork_harvest') };
    }, { HARV, ids });
    check('oldworld: a harvester nobody owns (from before multiplayer) earns its maker Clockwork Harvest from 40 blocks away',
      !harv.before && harv.crop === harv.want && harv.earned, J(harv));
    check('oldworld: no problems after the section', noProblems(g), problems(g).join('; '));
  }, { init });
}


summary();

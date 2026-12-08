// Mod API 1.3 end to end, with the three test mods in tests/mods: api13 (every 1.3 feature),
// api12 (written for 1.2: old meanings kept) and api13_broken (fails to load, leaving nothing).
// Loading, old and new meanings, shaped recipes and a furnace by clicks, a mod slab and stairs
// placed and broken, mod armor worn, a mod hoe and crop, a bucket, every mod-supplied name shown
// as text, the world reopened with and without the mods, and the title screen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, check, summary, shot } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODS = path.join(ROOT, 'tests/mods');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
// The broken mod first: the good one beside it must still load.
const ORDER = ['api13_broken', 'api13', 'api12'];
const man = Object.fromEntries(ORDER.map((id) => [id, JSON.parse(fs.readFileSync(path.join(MODS, id, 'blockhaven.mod.json'), 'utf8'))]));
const entries = ORDER.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, entrypoints: man[id].entrypoints }));
// The host, as the desktop game passes it, unless localStorage has 'e2e-nomods' (the same
// browser can then open the world again with no mods).
const hostInit = `(() => { if (localStorage.getItem('e2e-nomods')) return;
  const mods = ${JSON.stringify(entries)}.map((m) => ({ ...m, base: location.origin + '/_mods/' + m.id + '/' }));
  window.blockhavenHost = { mods, playerName: 'Tester', gameVersion: ${JSON.stringify(VERSION)} }; })();`;
const BROKEN_ERROR = 'api13_broken: recipes[1].key.Q: Unknown block/item "nope"';
const FAILED_LINE = `2 mods loaded · 1 failed: ${man.api13_broken.name}`;
// The loader's own console lines for the broken mod are the only errors allowed.
const strayErrors = (errors) => errors.filter((e) => !e.startsWith('Mod api13_broken failed to load:'));

const Q = '?seed=e2e-modapi&mode=survival';
const g = await startGame({ query: Q, modsDir: MODS, init: hostInit });
const { page } = g;
try {
  const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const ready = () => page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  const play = async () => {
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  };
  const backToPlay = async () => {
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 2000 }).catch(() => {});
    if (await page.evaluate(() => window.game.state !== 'playing')) await play();
  };
  const openInv = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.state === 'inventory' && !document.getElementById('inventory').hidden, null, { timeout: 10000 });
  };
  const closeScreen = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
    await backToPlay();
  };
  const openAt = async (p) => {
    // Stand two blocks south of it, within reach (a screen closes when the player is too far).
    await page.evaluate((p) => {
      const { player } = window.game;
      player.pos = [p[0] + 0.5, p[1] + 0.001, p[2] + 2.5]; player.vel = [0, 0, 0];
      window.game.openBlock(...p);
    }, p);
    await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
  };
  const invSlot = (i) => (i < 9 ? `#inv-hotbar .slot:nth-child(${i + 1})` : `#inv-grid .slot:nth-child(${i - 8})`);
  const bsSlot = (i) => (i < 9 ? `#bs-hotbar .slot:nth-child(${i + 1})` : `#bs-inv .slot:nth-child(${i - 8})`);
  const shiftClick = async (sel) => { await page.keyboard.down('Shift'); await page.click(sel); await page.keyboard.up('Shift'); };
  const freeSlot = () => page.evaluate(() => window.game.inv.slots.findIndex((s, i) => i >= 9 && !s));
  const slotOf = (id) => page.evaluate((id) => window.game.inv.slots.findIndex((s) => s && s.id === id), id);
  const count = (id) => page.evaluate((id) => window.game.inv.countOf(id), id);

  // ---------- loading ----------
  const load = await page.evaluate(async () => {
    const { loadedMods } = await import('/src/modding.js');
    const { B, BLOCKS } = await import('/src/blocks.js');
    const { ITEMS, isKnownItem } = await import('/src/items.js');
    const { RECIPES, SMELTS, FUELS, smeltResult } = await import('/src/recipes.js');
    const { allAchievements } = await import('/src/achievements.js');
    const of = 'api13_broken';
    let named = 0;
    for (const k of ['half', 'half~top', 'thing', 'seed', 'weed', 'weed~1']) { try { window.__api13.api.id(`${of}:${k}`); named++; } catch { /* gone */ } }
    const info = document.getElementById('mods-info');
    return {
      loaded: loadedMods.map((m) => ({ id: m.id, ok: m.ok, error: m.error })),
      left: {
        blocks: BLOCKS.filter((b) => b && b.mod === of).length, items: Object.values(ITEMS).filter((it) => it && it.mod === of).length,
        recipes: RECIPES.filter((r) => r.mod === of).length, smelts: SMELTS.filter((s) => s.mod === of).length,
        deadFuels: [...FUELS.keys()].filter((id) => !isKnownItem(id)).length, achievements: allAchievements().filter((a) => a.mod === of).length, named,
      },
      ash: smeltResult(B.ASH),
      info: info.textContent, infoTitle: info.title, modApi: window.blockhaven.modApi,
    };
  });
  const rec = Object.fromEntries(load.loaded.map((m) => [m.id, m]));
  check('api13 and api12 load', rec.api13?.ok === true && rec.api12?.ok === true, JSON.stringify(load.loaded));
  check('api13_broken fails with its exact message', rec.api13_broken?.ok === false && rec.api13_broken.error === BROKEN_ERROR, rec.api13_broken?.error);
  check('nothing of api13_broken is left: no block, item, recipe, smelting row, fuel, achievement or name',
    Object.values(load.left).every((n) => n === 0), JSON.stringify(load.left));
  check('Ash smelts into nothing', load.ash === null, JSON.stringify(load.ash));
  check(`#mods-info reads "${FAILED_LINE}"`, load.info === FAILED_LINE, load.info);
  check('#mods-info\'s title has each mod and the broken one\'s message', load.infoTitle.includes(`${man.api13.name} 1.0.0`) && load.infoTitle.includes(BROKEN_ERROR), load.infoTitle);
  check('window.blockhaven.modApi is 1.3.0', load.modApi === '1.3.0', load.modApi);

  // ---------- meanings ----------
  const ids = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    const api = window.__api13.api;
    const out = {};
    for (const k of ['pearl_brick', 'pearl_step', 'pearl_step~top', 'pearl_stairs', 'pearl_stairs~e', 'pearl_stairs~s', 'pearl_stairs~w', 'pearl_ore',
      'pearl', 'pearl_dust', 'reed_seed', 'reed_fibre', 'pearl_helm', 'pearl_hoe', 'tidereed', 'tidereed~1', 'tidereed~2', 'loose_step']) out[k] = api.id(`api13:${k}`);
    for (const k of ['old_rock', 'old_pick']) out[k] = api.id(`api12:${k}`);
    for (const k of ['AIR', 'STONE', 'GRASS', 'DIRT', 'WATER', 'GRAVEL', 'FARMLAND', 'FARMLAND_WET', 'STONE_SLAB', 'CRAFTING_TABLE', 'FURNACE']) out[k] = B[k];
    for (const k of ['STICK', 'BUCKET', 'WATER_BUCKET']) out[k] = I[k];
    return out;
  });
  const meanings = await page.evaluate(async (ids) => {
    const { BLOCKS } = await import('/src/blocks.js');
    const { ITEMS } = await import('/src/items.js');
    const { RECIPES, needsTable } = await import('/src/recipes.js');
    const { EXTRA_ORES } = await import('/src/world.js');
    const { WH } = await import('/src/consts.js');
    const { world, player } = window.game;
    const row = (id) => { const o = EXTRA_ORES.find((r) => r.block === id); return o && [o.minY, o.maxY]; };
    const old = RECIPES.find((r) => r.mod === 'api12' && r.out[0] === ids.old_pick);
    const steps = RECIPES.find((r) => r.mod === 'api13' && r.out[0] === ids.pearl_step);
    // Every pearl ore in the chunks within 3 of the player's, top to bottom.
    const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
    let ores = 0, chunks = 0;
    const outside = [];
    for (const c of world.chunks.values()) {
      if (Math.abs(c.cx - pcx) > 3 || Math.abs(c.cz - pcz) > 3) continue;
      chunks++;
      for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < WH; y++) {
        if (world.getBlock(c.cx * 16 + x, y, c.cz * 16 + z) !== ids.pearl_ore) continue;
        ores++;
        if (y < 150 || y > 190) outside.push(y);
      }
    }
    const api = window.__api13.api;
    const p = player.pos.map(Math.floor);
    const under = api.world.underBiome(p[0], 20, p[2]);
    const payloads = window.__api13.chunks;
    return {
      oldTiers: [BLOCKS[ids.old_rock].tier, ITEMS[ids.old_pick].tool.tier], oldRow: row(ids.old_rock),
      oldRecipe: old && { pattern: old.pattern ?? null, table: needsTable(old), n: old.in.reduce((k, [, n]) => k + n, 0) },
      steps: steps && { pattern: steps.pattern ?? null, out: steps.out, in: steps.in },
      oreTier: BLOCKS[ids.pearl_ore].tier, oreRow: row(ids.pearl_ore), ores, chunks, outside: outside.slice(0, 5),
      payloads: payloads.length, badPayloads: payloads.filter((e) => e.height !== 512 || e.seaLevel !== world.sea).length,
      height: api.world.height, sea: [api.world.seaLevel, world.sea],
      under: under === null || api.biomes.underground.includes(under), underValue: under, plains: api.biomes.info('plains')?.name,
    };
  }, ids);
  check('api12: old_rock and old_pick have tier 6 (old tier 3)', JSON.stringify(meanings.oldTiers) === '[6,6]', JSON.stringify(meanings.oldTiers));
  check('api12: the old_rock ore row is 148 to 184', JSON.stringify(meanings.oldRow) === '[148,184]', JSON.stringify(meanings.oldRow));
  check('api12: its five-item recipe has no pattern and needs a crafting table', meanings.oldRecipe?.pattern === null && meanings.oldRecipe.table && meanings.oldRecipe.n === 5,
    JSON.stringify(meanings.oldRecipe));
  check('api13: pearl_ore has tier 3 and its row is 150 to 190', meanings.oreTier === 3 && JSON.stringify(meanings.oreRow) === '[150,190]', `${meanings.oreTier} ${JSON.stringify(meanings.oreRow)}`);
  check('pearl ore is generated round the spawn, only at y 150 to 190', meanings.ores > 0 && meanings.outside.length === 0,
    `${meanings.ores} in ${meanings.chunks} chunks; outside: ${meanings.outside.join(',')}`);
  check('every chunkGenerated payload has height 512 and the world\'s sea level', meanings.payloads > 0 && meanings.badPayloads === 0, `${meanings.payloads} payloads, ${meanings.badPayloads} wrong`);
  check('api.world.height, seaLevel and underBiome; biomes.info("plains").name', meanings.height === 512 && meanings.sea[0] === meanings.sea[1] && meanings.under
    && meanings.plains === 'Plains', JSON.stringify({ h: meanings.height, sea: meanings.sea, under: meanings.underValue, plains: meanings.plains }));
  check('the shapeless pearl_step recipe: six from three pearl bricks', meanings.steps?.pattern === null && JSON.stringify(meanings.steps.out) === JSON.stringify([ids.pearl_step, 6])
    && JSON.stringify(meanings.steps.in) === JSON.stringify([[ids.pearl_brick, 3]]), JSON.stringify(meanings.steps));

  // ---------- a stone platform in the air, daytime, nothing about ----------
  const base = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player, weather, entities } = window.game;
    window.game.setTime(0.25);
    weather.type = 'clear'; weather.amount = 0;
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    let top = 0;
    for (let x = -8; x <= 8; x++) for (let z = -14; z <= 8; z++) top = Math.max(top, world.topSolidY(px + x, pz + z));
    const y0 = top + 4;
    for (let x = -8; x <= 8; x++) for (let z = -14; z <= 8; z++) {
      world.setBlock(px + x, y0, pz + z, B.STONE);
      for (let y = 1; y <= 9; y++) world.setBlock(px + x, y0 + y, pz + z, B.AIR);
    }
    player.fly = false;
    player.pos = [px + 0.5, y0 + 1.001, pz + 0.5];
    player.vel = [0, 0, 0];
    entities.items.length = 0;
    entities.mobs.length = 0;
    for (let n = 0; n < 20; n++) await new Promise((r) => requestAnimationFrame(r));
    return { px, pz, y0 };
  });
  const { px, pz, y0 } = base;
  const calm = () => page.evaluate(() => { window.game.entities.mobs.length = 0; window.game.player.invuln = 0; });
  await page.evaluate((ids) => {
    const { inv } = window.game;
    inv.slots.fill(null);
    inv.armor.fill(null);
    inv.slots[9] = { id: ids.pearl, count: 4 };
    inv.slots[15] = { id: ids.DIRT, count: 1 }; // Dirt seen: api12's left-out recipe would be listed
  }, ids);
  await play();

  // ---------- shaped recipes, by clicks ----------
  await openInv();
  // Names as text in the recipe book: the Pearl Brick row is listed now (a pearl is held).
  const book = await page.evaluate((ids) => {
    const list = document.getElementById('recipes');
    const row = list.querySelector(`.recipe[data-out="${ids.pearl_brick}"]`);
    const tags = [...list.querySelectorAll('b, i')].map((e) => e.textContent);
    return {
      row: !!row, rname: row?.querySelector('.rname')?.textContent, ingTitle: row?.querySelector('.ing')?.title,
      markup: tags.filter((t) => t === 'Pearl' || t === '1.3'), imgs: list.querySelectorAll('img[src="x"]').length,
    };
  }, ids);
  check('the recipe book lists Pearl Brick, its name as text', book.row && book.rname?.startsWith('<b>Pearl</b> Brick ×4') && book.markup.length === 0, JSON.stringify(book));
  check('its ingredient\'s title is the pearl\'s name as text, with "<img src=x"', book.ingTitle === 'Pearl <img src=x onerror="window.__xss=1">' && book.imgs === 0, JSON.stringify(book));
  // An output named with an <img onerror>: the row's name shows it letter for letter. (Wait a
  // moment so an <img> created from markup would have failed to load and run its onerror.)
  await page.waitForTimeout(500);
  const dust = await page.evaluate((ids) => {
    const row = document.querySelector(`#recipes .recipe[data-out="${ids.pearl_dust}"]`);
    return { rname: row?.querySelector('.rname')?.textContent, imgs: document.querySelectorAll('img[src="x"]').length, xss: window.__xss ?? null };
  }, ids);
  check('a recipe whose output is named "Dust <img src=x onerror=…>" shows the name as text; no img, no script', dust.rname === 'Dust <img src=x onerror="window.__xss=1"> ×2'
    && dust.imgs === 0 && dust.xss === null, JSON.stringify(dust));
  const surv = await page.evaluate((ids) => ({ rows: document.querySelectorAll('#recipes .recipe').length, slots: document.querySelectorAll('#inv-grid .slot').length,
    dirtSeen: window.game.inv.seen.has(ids.DIRT) }), ids);
  check('in Survival with Dirt seen the book renders (api12\'s recipe naming id 999999 is left out)', surv.dirtSeen && surv.rows >= 2 && surv.slots === 27 && strayErrors(g.errors).length === 0,
    JSON.stringify({ ...surv, errors: strayErrors(g.errors).slice(0, 2) }));
  await page.click(invSlot(9));
  for (const n of [1, 2, 3, 4]) await page.click(`#craft-grid .slot:nth-child(${n})`, { button: 'right' });
  const square = await page.evaluate(() => { const r = window.game.ui.grid.result(); return r && r.out; });
  check('four pearls in the 2×2 grid make 4 Pearl Brick', JSON.stringify(square) === JSON.stringify([ids.pearl_brick, 4]), JSON.stringify(square));
  await page.click('#craft-out .slot');
  await page.click(invSlot(await freeSlot()));
  const crafts = await page.evaluate((id) => window.__api13.craft.filter((e) => e.id === id), ids.pearl_brick);
  check('taking it gives 4 Pearl Brick and one craft event { id, count: 4 }', await count(ids.pearl_brick) === 4 && await count(ids.pearl) === 0
    && JSON.stringify(crafts) === JSON.stringify([{ id: ids.pearl_brick, count: 4 }]), JSON.stringify(crafts));
  await closeScreen();

  const TABLE = [px - 6, y0 + 1, pz + 6];
  await page.evaluate(([t, ids]) => {
    const { world, inv } = window.game;
    world.setBlock(...t, ids.CRAFTING_TABLE);
    inv.slots[10] = { id: ids.pearl, count: 7 };
    inv.slots[11] = { id: ids.STICK, count: 4 };
  }, [TABLE, ids]);
  await openAt(TABLE);
  // Lay pearls in cells `ps` and sticks in `ss` (1-9), each from its stack and back.
  const lay = async (ps, ss) => {
    for (const [slot, cells] of [[10, ps], [11, ss]]) {
      if (!cells.length) continue;
      await page.click(bsSlot(slot));
      for (const n of cells) await page.click(`#bs-grid .slot:nth-child(${n})`, { button: 'right' });
      await page.click(bsSlot(slot));
    }
    return page.evaluate(() => { const r = window.game.ui.tableGrid.result(); return r ? r.out : null; });
  };
  const hoe = await lay([1, 2], [5, 8]);
  check('at a table the hoe\'s pattern gives the Pearl Hoe', JSON.stringify(hoe) === JSON.stringify([ids.pearl_hoe, 1]), JSON.stringify(hoe));
  await page.click('#bs-out .slot');
  await page.click(bsSlot(await freeSlot()));
  const mirror = await lay([1, 2], [4, 7]);
  check('and its mirror gives it too', JSON.stringify(mirror) === JSON.stringify([ids.pearl_hoe, 1]), JSON.stringify(mirror));
  await page.click('#bs-out .slot');
  await page.click(bsSlot(await freeSlot()));
  const row3 = await lay([1, 2, 3], []);
  check('three pearls in a row give nothing', row3 === null, JSON.stringify(row3));
  check('two hoes taken', await count(ids.pearl_hoe) === 2);
  await closeScreen();
  check('closing the table puts the three pearls back', await count(ids.pearl) === 3);
  // In Creative the table's book lists every recipe: api12's left-out ones must not be among them.
  await page.evaluate(() => { window.game.player.mode = 'creative'; });
  const ce = g.errors.length;
  await openAt(TABLE);
  await frames(3);
  const creativeTable = await page.evaluate(() => ({
    rows: document.querySelectorAll('#bs-recipes .recipe').length, inv: document.querySelectorAll('#bs-inv .slot').length,
    hot: document.querySelectorAll('#bs-hotbar .slot').length,
  }));
  await page.click('#bs-grid .slot:nth-child(1)');
  check('in Creative a crafting table opens with api12 loaded: no error, the book has rows, the inventory slots are drawn',
    g.errors.length === ce && creativeTable.rows > 50 && creativeTable.inv === 27 && creativeTable.hot === 9, JSON.stringify({ ...creativeTable, errors: g.errors.slice(ce, ce + 2) }));
  await closeScreen();
  await page.evaluate(() => { window.game.player.mode = 'survival'; });

  // ---------- the furnace ----------
  const FURN = [px - 4, y0 + 1, pz + 6];
  await page.evaluate(([f, ids]) => {
    const { world, inv } = window.game;
    world.setBlock(...f, ids.FURNACE);
    inv.slots[12] = { id: ids.GRAVEL, count: 1 };
    inv.slots[13] = { id: ids.reed_fibre, count: 1 };
  }, [FURN, ids]);
  await openAt(FURN);
  await shiftClick(bsSlot(12));
  await shiftClick(bsSlot(13));
  const fd = () => page.evaluate((p) => {
    const d = window.game.world.data.get(...p);
    return d && { input: d.input && [d.input.id, d.input.count], fuel: d.fuel && [d.fuel.id, d.fuel.count], output: d.output && [d.output.id, d.output.count], burn: d.burn };
  }, FURN);
  let f = await fd();
  check('shift-click puts Gravel in the input and Reed Fibre in the fuel slot', JSON.stringify(f.input) === JSON.stringify([ids.GRAVEL, 1])
    && (JSON.stringify(f.fuel) === JSON.stringify([ids.reed_fibre, 1]) || f.burn > 0), JSON.stringify(f));
  await page.waitForFunction((p) => window.game.world.data.get(...p).burn > 0, FURN, { timeout: 10000 }).catch(() => {});
  const burnMax = await page.evaluate((p) => window.game.world.data.get(...p).burnMax, FURN);
  await closeScreen();
  await page.evaluate(() => window.game.world.tickFurnaces(9));
  f = await fd();
  check('Reed Fibre burns 16 s; after 9 s the Gravel is a Pearl', burnMax === 16 && !f.input && JSON.stringify(f.output) === JSON.stringify([ids.pearl, 1]), `burnMax ${burnMax} ${JSON.stringify(f)}`);
  await openAt(FURN);
  await page.click('#fu-out .slot');
  await page.click(bsSlot(await freeSlot()));
  const smelts = await page.evaluate(() => window.__api13.smelt);
  check('taking the Pearl sends one smelt event { id, count: 1 }', JSON.stringify(smelts) === JSON.stringify([{ id: ids.pearl, count: 1 }]), JSON.stringify(smelts));
  const toast = await page.waitForFunction(() => {
    const el = document.getElementById('ach-toast'), b = el.querySelector('b');
    return !el.hidden && b && b.textContent === '<i>Pearl</i> Diver' && b.childElementCount === 0;
  }, null, { timeout: 20000 }).then(() => true, () => false);
  check('the mod grants first_pearl: the toast reads "<i>Pearl</i> Diver" as text', toast,
    await page.evaluate(() => document.querySelector('#ach-toast b')?.innerHTML));
  await shot(page, 'modapi-toast.png');
  // A handler that gives an item on smelt and craft, with one free slot: shift-clicking 8 glass
  // out of the furnace (no achievement counts it), or crafting all from a log, loses nothing. The event comes once the
  // take has landed, so the handler counts it; the given stick falls at the player's feet.
  const giveSetup = (out) => page.evaluate(async ([p, out]) => {
    const { B } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    const { inv, world, entities } = window.game, rec = window.__api13;
    if (!rec.giving) {
      rec.giving = [];
      const give = (e) => { if (rec.giveOn) { rec.giving.push([e.id, e.count, rec.api.player.count(e.id)]); rec.api.player.give('STICK', 1); } };
      rec.api.events.on('smelt', give);
      rec.api.events.on('craft', give);
    }
    rec.giving.length = 0;
    rec.giveOn = true;
    rec.savedSlots = inv.slots.map((s) => (s ? { ...s } : null));
    for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = i === 20 ? null : { id: B.DIRT, count: 64 };
    entities.items.length = 0;
    if (out === 'furnace') world.data.get(...p).output = { id: B.GLASS, count: 8 };
    window.game.ui.render();
    for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r));
    return { glass: B.GLASS, stick: I.STICK };
  }, [FURN, out]);
  const giveResult = (id) => page.evaluate(async ([p, id]) => {
    for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r));
    const { inv, world, entities, ui } = window.game, rec = window.__api13;
    const { I } = await import('/src/items.js');
    const on = (list, of) => list.reduce((n, s) => n + (s && s.id === of ? s.count : 0), 0);
    const out = world.data.get(...p)?.output;
    const r = {
      inv: on(inv.slots, id), dropped: on(entities.items, id), slot: out && out.id === id ? out.count : 0, cursor: on([ui.cursor], id),
      sticks: on(inv.slots, I.STICK) + on(entities.items, I.STICK), seen: [...rec.giving],
    };
    rec.giveOn = false;
    rec.savedSlots.forEach((s, i) => { inv.slots[i] = s; });
    entities.items.length = 0;
    return r;
  }, [FURN, id]);
  const gi = await giveSetup('furnace');
  await shiftClick('#fu-out .slot');
  const gf = await giveResult(gi.glass);
  check('a giving smelt handler, one free slot: shift-clicking 8 glass out loses none, the handler counts all 8, the stick falls',
    gf.inv + gf.dropped + gf.slot + gf.cursor === 8 && gf.inv === 8 && gf.sticks === 1 && JSON.stringify(gf.seen) === JSON.stringify([[gi.glass, 8, 8]]), JSON.stringify(gf));
  await closeScreen();
  await openInv();
  await giveSetup('craft');
  const planks = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    window.game.ui.grid.cells[0] = { id: B.LOG, count: 1 };
    window.game.ui.render();
    const r = window.game.ui.grid.result();
    return r && r.out;
  });
  await shiftClick('#craft-out .slot');
  const gc = await giveResult(planks?.[0]);
  const gridLeft = await page.evaluate(() => window.game.ui.grid.isEmpty());
  check('a giving craft handler, one free slot: crafting all from a log gives every plank, the handler counts them, the stick falls',
    !!planks && gc.inv + gc.dropped + gc.cursor === planks[1] && gc.inv === planks[1] && gc.sticks === 1 && gridLeft
    && JSON.stringify(gc.seen) === JSON.stringify([[planks[0], planks[1], planks[1]]]), JSON.stringify({ planks, gc, gridLeft }));
  await closeScreen();

  // ---------- armor ----------
  await page.evaluate((ids) => { window.game.inv.slots[14] = { id: ids.pearl_helm, count: 1, dur: 80 }; }, ids);
  await openInv();
  await page.click(invSlot(14));
  await page.click('#armor-slots .slot:nth-child(1)');
  await frames(3);
  const worn = await page.evaluate(async () => {
    const { armorPoints } = await import('/src/armor.js');
    const el = document.getElementById('armor');
    const { inv } = window.game;
    return { helm: inv.armor[0]?.id, points: armorPoints(inv.armor), shown: !el.hidden && el.querySelectorAll('img').length > 0 };
  });
  check('the Pearl Helm clicked into the helmet slot: 2 armor points and the shields row shows', worn.helm === ids.pearl_helm && worn.points === 2 && worn.shown, JSON.stringify(worn));
  await closeScreen();
  await calm();
  const hit = await page.evaluate(() => {
    const { player, inv } = window.game;
    player.health = 20; player.invuln = 0;
    player.damage(5, null, 'mob');
    return { health: player.health, dur: inv.armor[0]?.dur };
  });
  check('a hit of 5 from a mob deals 4 through the helm (5 × 23/25) and wears it by 1', hit.health === 16 && hit.dur === 79, JSON.stringify(hit));

  // ---------- the name toast ----------
  await page.evaluate((id) => {
    const { inv } = window.game;
    const i = inv.slots.findIndex((s) => s && s.id === id);
    inv.slots[4] = inv.slots[i]; if (i !== 4) inv.slots[i] = null;
  }, ids.pearl_brick);
  await page.keyboard.press('Digit5');
  const nameToast = await page.evaluate(() => { const el = document.getElementById('block-name'); return { text: el.textContent, kids: el.childElementCount }; });
  check('selecting the Pearl Brick shows its name as text', nameToast.text === '<b>Pearl</b> Brick' && nameToast.kids === 0, JSON.stringify(nameToast));

  // Stand at (x, z) on the platform looking at a point; returns the look hit's block.
  const aimFn = `(x, z, at) => {
    const { player } = window.game;
    player.pos = [x, ${y0} + 1.001, z]; player.vel = [0, 0, 0];
    const e = player.eye(), d = [at[0] - e[0], at[1] - e[1], at[2] - e[2]];
    player.yaw = Math.atan2(-d[0], -d[2]);
    player.pitch = Math.asin(d[1] / Math.hypot(...d));
    const h = window.game.lookHit();
    return h && h.block;
  }`;

  // ---------- the bucket ----------
  const WATER = [px + 2, y0, pz + 4];
  const scooped = await page.evaluate(([w, ids, aimSrc]) => {
    const aim = eval(aimSrc);
    const { world, inv } = window.game;
    world.setBlock(...w, ids.WATER);
    inv.slots[0] = { id: ids.BUCKET, count: 1 };
    window.game.ui.game.setSelected(0);
    const b = aim(w[0] + 0.5, w[2] + 3.5, [w[0] + 0.5, w[1] + 0.9, w[2] + 0.5]);
    const used = window.game.useHeld();
    return { aimed: b && b.id, used, cell: world.getBlock(...w), held: inv.slots[0]?.id, events: window.__api13.bucketFilled };
  }, [WATER, ids, aimFn]);
  check('scooping a water source sends one bucketFilled { x, y, z, id, item }', scooped.used && scooped.held === ids.WATER_BUCKET
    && JSON.stringify(scooped.events) === JSON.stringify([{ x: WATER[0], y: WATER[1], z: WATER[2], id: ids.WATER, item: ids.WATER_BUCKET }]), JSON.stringify(scooped));

  // ---------- farming: the mod hoe and the mod crop ----------
  const T = [px - 2, y0, pz + 4], D = [px - 1, y0, pz + 4];
  const farm = await page.evaluate(async ([T, D, ids, aimSrc]) => {
    const aim = eval(aimSrc);
    const { tickCrop } = await import('/src/farming.js');
    const { world, inv, entities } = window.game;
    world.setBlock(...T, ids.GRASS);
    world.setBlock(...D, ids.DIRT);
    inv.slots[1] = { id: ids.pearl_hoe, count: 1, dur: 150 };
    inv.slots[2] = { id: ids.reed_seed, count: 3 };
    for (let n = 0; n < 5; n++) await new Promise((r) => requestAnimationFrame(r));
    const out = {};
    const top = (p) => [p[0] + 0.5, p[1] + 0.95, p[2] + 0.5];
    window.game.ui.game.setSelected(1);
    aim(T[0] + 0.5, T[2] + 2.5, top(T));
    out.tilled = window.game.useHeld();
    out.farmland = world.getBlock(...T);
    out.hoeDur = inv.slots[1]?.dur;
    window.game.ui.game.setSelected(2);
    aim(T[0] + 0.5, T[2] + 2.5, top(T));
    out.planted = window.game.useHeld();
    out.stage0 = world.getBlock(T[0], T[1] + 1, T[2]);
    aim(D[0] + 0.5, D[2] + 2.5, top(D));
    out.onDirt = window.game.useHeld();
    out.aboveDirt = world.getBlock(D[0], D[1] + 1, D[2]);
    out.seeds = inv.countOf(ids.reed_seed);
    for (let n = 0; n < 5; n++) await new Promise((r) => requestAnimationFrame(r));
    for (let n = 0; n < 2; n++) tickCrop(world, T[0], T[1] + 1, T[2], () => 0);
    out.grown = world.getBlock(T[0], T[1] + 1, T[2]);
    out.grownName = window.__api13.api.world.nameOf(out.grown);
    entities.items.length = 0;
    window.game.breakBlock({ hit: [T[0], T[1] + 1, T[2]], id: out.grown });
    out.broken = world.getBlock(T[0], T[1] + 1, T[2]);
    out.drops = entities.items.map((it) => [it.id, it.count]);
    return out;
  }, [T, D, ids, aimFn]);
  check('holding the Pearl Hoe, useHeld on grass makes farmland', farm.tilled && [ids.FARMLAND, ids.FARMLAND_WET].includes(farm.farmland) && farm.hoeDur === 149, JSON.stringify(farm));
  check('Tidereed Seeds plant stage 0 on farmland and are refused on dirt', farm.planted && farm.stage0 === ids.tidereed && !farm.onDirt && farm.aboveDirt === 0 && farm.seeds === 2,
    JSON.stringify(farm));
  check('tickCrop with rnd 0 twice makes it api13:tidereed~2', farm.grown === ids['tidereed~2'] && farm.grownName === 'api13:tidereed~2', farm.grownName);
  const fibre = farm.drops.filter(([i]) => i === ids.reed_fibre).reduce((n, [, c]) => n + c, 0);
  check('breaking it drops Reed Fibre (and seeds)', farm.broken === 0 && fibre >= 1 && fibre <= 2 && farm.drops.some(([i]) => i === ids.reed_seed), JSON.stringify(farm.drops));
  // A fall of three blocks onto the farmland tramples it; the crop on it pops off.
  await calm();
  await page.evaluate(([T, ids]) => {
    const { world, player, entities } = window.game;
    world.setBlock(T[0], T[1] + 1, T[2], ids['tidereed~1']);
    entities.items.length = 0;
    player.pos = [T[0] + 0.5, T[1] + 4.2, T[2] + 0.5]; player.vel = [0, 0, 0]; player.fallDist = 0;
  }, [T, ids]);
  await page.waitForFunction((T) => window.game.world.getBlock(T[0], T[1] + 1, T[2]) === 0, T, { timeout: 20000 }).catch(() => {});
  const trampled = await page.evaluate((T) => ({ farm: window.game.world.getBlock(...T), crop: window.game.world.getBlock(T[0], T[1] + 1, T[2]) }), T);
  check('trampling the farmland turns it to dirt and pops the crop off', trampled.farm === ids.DIRT && trampled.crop === 0, JSON.stringify(trampled));

  // ---------- standing on a bottom step ----------
  await calm();
  const STAND = [px - 6, y0 + 1, pz + 3];
  await page.evaluate(([s, ids]) => {
    const { world, player } = window.game;
    world.setBlock(...s, ids.pearl_step);
    player.pos = [s[0] + 0.5, s[1] + 1.2, s[2] + 0.5]; player.vel = [0, 0, 0]; player.fallDist = 0;
  }, [STAND, ids]);
  await frames(30);
  const feet = await page.evaluate((s) => ({ dy: window.game.player.pos[1] - s[1], onGround: window.game.player.onGround }), STAND);
  check('standing on a bottom Pearl Step, the feet are 0.5 above its cell\'s floor', Math.abs(feet.dy - 0.5) < 0.01 && feet.onGround, JSON.stringify(feet));

  // ---------- slabs and stairs, placed through the game's placing code ----------
  await calm();
  const shapes = await page.evaluate(async ([b, ids, aimSrc]) => {
    const aim = eval(aimSrc);
    const { px, pz, y0 } = b;
    const game = window.game, { world, inv, entities } = game;
    const place = (x, z, at, id) => { const h = aim(x, z, at); return h ? game.placeBlock(h, id) : false; };
    const get = (x, y, z) => world.getBlock(x, y, z);
    const out = {};
    // Mod slab on mod slab: its full block.
    const sx = px + 4, sz = pz - 2;
    out.first = place(px + 4.5, pz + 1.5, [sx + 0.5, y0 + 1, sz + 0.5], ids.pearl_step) && get(sx, y0 + 1, sz);
    out.joined = place(px + 4.5, pz + 1.5, [sx + 0.5, y0 + 1.5, sz + 0.5], ids.pearl_step) && get(sx, y0 + 1, sz);
    // Mod slab on the game's Stone Slab (pearl_step's full block is not Stone, but even one that
    // were would not join): it goes on top. And Stone Slab on a mod slab likewise.
    world.setBlock(px + 6, y0 + 1, pz - 2, ids.STONE_SLAB);
    out.onStone = place(px + 6.5, pz + 1.5, [px + 6.5, y0 + 1.5, pz - 1.5], ids.pearl_step) && [get(px + 6, y0 + 1, pz - 2), get(px + 6, y0 + 2, pz - 2)];
    world.setBlock(px + 2, y0 + 1, pz - 2, ids.pearl_step);
    out.stoneOn = place(px + 2.5, pz + 1.5, [px + 2.5, y0 + 1.5, pz - 1.5], ids.STONE_SLAB) && [get(px + 2, y0 + 1, pz - 2), get(px + 2, y0 + 2, pz - 2)];
    // A slab with no full block never joins.
    world.setBlock(px, y0 + 1, pz - 2, ids.loose_step);
    out.loose = place(px + 0.5, pz + 1.5, [px + 0.5, y0 + 1.5, pz - 1.5], ids.loose_step) && [get(px, y0 + 1, pz - 2), get(px, y0 + 2, pz - 2)];
    // Against the upper half of a wall's side: a top step. Into a cell that holds a bottom slab:
    // the same kind joins, Stone Slab and a slab with no full block do not.
    const wall = (x, z, inFront) => { world.setBlock(x, y0 + 1, z, ids.STONE); world.setBlock(x, y0 + 1, z + 1, inFront); };
    wall(px - 4, pz - 6, ids.AIR);
    out.top = place(px - 3.5, pz - 2.5, [px - 3.5, y0 + 1.8, pz - 5], ids.pearl_step) && get(px - 4, y0 + 1, pz - 5);
    wall(px - 6, pz - 6, ids.pearl_step);
    out.sideJoin = place(px - 5.5, pz - 2.5, [px - 5.5, y0 + 1.8, pz - 5], ids.pearl_step) && get(px - 6, y0 + 1, pz - 5);
    wall(px - 2, pz - 6, ids.STONE_SLAB);
    out.sideStone = [place(px - 1.5, pz - 2.5, [px - 1.5, y0 + 1.8, pz - 5], ids.pearl_step), get(px - 2, y0 + 1, pz - 5)];
    wall(px, pz - 6, ids.loose_step);
    out.sideLoose = [place(px + 0.5, pz - 2.5, [px + 0.5, y0 + 1.8, pz - 5], ids.loose_step), get(px, y0 + 1, pz - 5)];
    // Stairs face the way the player looks: north, east, south, west.
    out.n = place(px - 5.5, pz - 7.5, [px - 5.5, y0 + 1, pz - 10.5], ids.pearl_stairs) && get(px - 6, y0 + 1, pz - 11);
    out.e = place(px - 2.5, pz - 12.5, [px + 0.5, y0 + 1, pz - 12.5], ids.pearl_stairs) && get(px, y0 + 1, pz - 13);
    out.s = place(px + 3.5, pz - 13.5, [px + 3.5, y0 + 1, pz - 10.5], ids.pearl_stairs) && get(px + 3, y0 + 1, pz - 11);
    out.w = place(px + 7.5, pz - 8.5, [px + 4.5, y0 + 1, pz - 8.5], ids.pearl_stairs) && get(px + 4, y0 + 1, pz - 9);
    // Breaking the east stairs in Survival drops the first form.
    inv.slots.forEach((s, i) => { if (s && s.id === ids.pearl_stairs) inv.slots[i] = null; });
    entities.items.length = 0;
    const h = aim(px - 1.5, pz - 12.5, [px + 0.3, y0 + 1.3, pz - 12.5]);
    out.breakAt = h && h.id;
    if (h) game.breakBlock(h);
    out.broken = get(px, y0 + 1, pz - 13);
    out.drops = entities.items.map((it) => [it.id, it.count]);
    return out;
  }, [base, ids, aimFn]);
  check('a Pearl Step on the ground, then one on its top face, make one Pearl Brick', shapes.first === ids.pearl_step && shapes.joined === ids.pearl_brick, JSON.stringify([shapes.first, shapes.joined]));
  check('a Pearl Step does not join a Stone Slab, nor a Stone Slab a Pearl Step', JSON.stringify(shapes.onStone) === JSON.stringify([ids.STONE_SLAB, ids.pearl_step])
    && JSON.stringify(shapes.stoneOn) === JSON.stringify([ids.pearl_step, ids.STONE_SLAB]), JSON.stringify([shapes.onStone, shapes.stoneOn]));
  check('a mod slab with no full block never joins', JSON.stringify(shapes.loose) === JSON.stringify([ids.loose_step, ids.loose_step])
    && shapes.sideLoose[0] === false && shapes.sideLoose[1] === ids.loose_step, JSON.stringify([shapes.loose, shapes.sideLoose]));
  check('a step placed against the upper half of a wall is api13:pearl_step~top', shapes.top === ids['pearl_step~top'], `${shapes.top}`);
  check('a top step into a cell holding a bottom Pearl Step joins; into a Stone Slab it does not', shapes.sideJoin === ids.pearl_brick
    && shapes.sideStone[0] === false && shapes.sideStone[1] === ids.STONE_SLAB, JSON.stringify([shapes.sideJoin, shapes.sideStone]));
  check('stairs placed looking north, east, south and west are the four forms', shapes.n === ids.pearl_stairs && shapes.e === ids['pearl_stairs~e']
    && shapes.s === ids['pearl_stairs~s'] && shapes.w === ids['pearl_stairs~w'], JSON.stringify([shapes.n, shapes.e, shapes.s, shapes.w]));
  check('breaking ~e in Survival drops one of the first form', shapes.breakAt === ids['pearl_stairs~e'] && shapes.broken === 0
    && JSON.stringify(shapes.drops) === JSON.stringify([[ids.pearl_stairs, 1]]), JSON.stringify(shapes));
  await shot(page, 'modapi-shapes.png');

  // ---------- names as text: the pause menu's Achievements panel and #mods-info ----------
  await page.evaluate(() => { document.getElementById('menu').hidden = false; document.getElementById('open-achievements').click(); });
  await page.waitForFunction(() => !document.getElementById('ach-panel').hidden, null, { timeout: 10000 });
  const panel = await page.evaluate(() => {
    const root = document.getElementById('ach-screen');
    const row = (id) => { const r = root.querySelector(`.ach-row[data-id="${id}"]`); return r && { cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent }; };
    const h3 = [...root.querySelectorAll('h3')].map((h) => h.textContent);
    // The rows after the Mods heading.
    const modsH = [...root.querySelectorAll('h3')].find((h) => h.textContent === 'Mods');
    const under = modsH ? [...root.querySelectorAll('.ach-row')]
      .filter((r) => modsH.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING).map((r) => r.dataset.id) : [];
    const tags = [...root.querySelectorAll('b, i'), ...document.querySelectorAll('#mods-info b, #mods-info i')].map((e) => e.textContent);
    return {
      count: root.querySelector('.ach-count')?.textContent, h3, under, pearl: row('api13:first_pearl'), baron: row('api13:reed_baron'),
      markup: tags.filter((t) => t === 'Pearl' || t === '1.3' || t === 'broken'),
    };
  });
  check('the pause panel has a Mods heading with api13\'s two rows, "1 of 52 in this world"', panel.h3.at(-1) === 'Mods' && panel.count === '1 of 52 in this world'
    && panel.under.includes('api13:first_pearl') && panel.under.includes('api13:reed_baron'), JSON.stringify({ h3: panel.h3, count: panel.count, under: panel.under }));
  check('Pearl Diver is earned and named as text; the hidden Reed Baron reads ???', panel.pearl?.cls === 'ach-row earned' && panel.pearl.name === '<i>Pearl</i> Diver'
    && panel.baron?.name === '???', JSON.stringify([panel.pearl, panel.baron]));
  check('no <b> or <i> in #ach-screen or #mods-info holds a mod name\'s markup', panel.markup.length === 0, panel.markup.join());
  await shot(page, 'modapi-achievements.png');
  await page.evaluate(() => document.querySelector('#ach-panel .back').click());
  const xss = await page.evaluate(() => ({ xss: window.__xss, img: !!document.querySelector('img[src="x"]') }));
  check('no mod name ran as markup: window.__xss is undefined and there is no img[src="x"]', xss.xss === undefined && !xss.img, JSON.stringify(xss));
  const earnedHere = await page.evaluate(() => ['first_harvest', 'second_skin'].filter((id) => window.game.achievements.tracker.has(id)));
  check('first_harvest and second_skin are not earned by the mod crop or armor', earnedHere.length === 0, earnedHere.join());

  // ---------- save, reopen with the mods ----------
  const KEEP = {
    step: [[px + 6, y0 + 2, pz - 2], ids.pearl_step], top: [[px - 4, y0 + 1, pz - 5], ids['pearl_step~top']],
    n: [[px - 6, y0 + 1, pz - 11], ids.pearl_stairs], w: [[px + 4, y0 + 1, pz - 9], ids['pearl_stairs~w']],
    e: [[px + 6, y0 + 1, pz - 13], ids['pearl_stairs~e']], crop: [[px - 4, y0 + 1, pz + 5], ids['tidereed~1']],
  };
  await page.evaluate(([K, ids]) => {
    const { world } = window.game;
    world.setBlock(...K.e[0], K.e[1]);
    world.setBlock(K.crop[0][0], K.crop[0][1] - 1, K.crop[0][2], ids.FARMLAND);
    world.setBlock(...K.crop[0], K.crop[1]);
  }, [KEEP, ids]);
  const cells = () => page.evaluate((K) => Object.fromEntries(Object.entries(K).map(([k, [p]]) => [k, window.game.world.getBlock(...p)])), KEEP);
  const expected = Object.fromEntries(Object.entries(KEEP).map(([k, [, id]]) => [k, id]));
  check('the step, top step, stairs and crop are in place before saving', JSON.stringify(await cells()) === JSON.stringify(expected), JSON.stringify(await cells()));
  const errorsBeforeReopen = strayErrors(g.errors).length;
  check('no errors but the broken mod\'s own while playing', errorsBeforeReopen === 0, strayErrors(g.errors).slice(0, 3).join(' | '));
  await page.evaluate(() => document.getElementById('save-quit').click());
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.goto(g.base + Q);
  await ready();
  await frames(10);
  check('reopened with the mods: they read back with the same ids', JSON.stringify(await cells()) === JSON.stringify(expected), JSON.stringify(await cells()));

  // ---------- reopen with no mods ----------
  await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 0));
    document.getElementById('save-quit').click();
  });
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.evaluate(() => localStorage.setItem('e2e-nomods', '1'));
  const e0 = g.errors.length;
  await page.goto(g.base + Q);
  await ready();
  await frames(10);
  const gone = await page.evaluate(async (K) => {
    const { loadedMods } = await import('/src/modding.js');
    const { BLOCKS } = await import('/src/blocks.js');
    const { world, achievements } = window.game;
    const read = Object.fromEntries(Object.entries(K).map(([k, [p]]) => { const id = world.getBlock(...p); return [k, { id, air: BLOCKS[id] === BLOCKS[0] }]; }));
    document.getElementById('menu').hidden = false;
    document.getElementById('open-achievements').click();
    const root = document.getElementById('ach-screen');
    const out = {
      mods: loadedMods.length, read, rows: root.querySelectorAll('.ach-row').length, count: root.querySelector('.ach-count')?.textContent,
      h3: [...root.querySelectorAll('h3')].map((h) => h.textContent),
      earned: Object.keys(achievements.tracker.serialize().earned), record: Object.keys(achievements.record()),
    };
    document.querySelector('#ach-panel .back').click();
    return out;
  }, KEEP);
  check('reopened with no mods: no errors at all', g.errors.length === e0, g.errors.slice(e0, e0 + 3).join(' | '));
  check('its slabs, ~top and ~e forms, stairs and ~1 crop stage read as air (Air\'s block)', gone.mods === 0 && Object.values(gone.read).every((c) => c.air), JSON.stringify(gone.read));
  check('the panel lists 50, "0 of 50 in this world", no Mods heading', gone.rows === 50 && gone.count === '0 of 50 in this world' && !gone.h3.includes('Mods'),
    JSON.stringify({ rows: gone.rows, count: gone.count, h3: gone.h3 }));
  check('api13:first_pearl is still in the world\'s save and in the record', gone.earned.includes('api13:first_pearl') && gone.record.includes('api13:first_pearl'),
    JSON.stringify({ earned: gone.earned, record: gone.record }));
  await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 0));
    document.getElementById('save-quit').click();
  });
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  const resaved = await page.evaluate(async () => {
    const worlds = await import('/src/worlds.js');
    return Object.keys(worlds.readSave(worlds.currentWorldId()).achievements.earned);
  });
  check('saved again without the mod, the save keeps api13:first_pearl', resaved.includes('api13:first_pearl'), resaved.join());

  // ---------- the title screen, with the three mods ----------
  await page.evaluate(() => localStorage.removeItem('e2e-nomods'));
  const e1 = g.errors.length;
  await page.goto(g.base);
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  const title = await page.evaluate(() => {
    const s = document.getElementById('t-status');
    return { text: s.textContent, kids: s.childElementCount, shown: !s.hidden };
  });
  check('the title status line names the failed mod as text', title.shown && title.text === FAILED_LINE && title.kids === 0, JSON.stringify(title));
  await page.click('#t-achievements');
  const tpanel = await page.evaluate(() => {
    const root = document.getElementById('t-ach-screen');
    const r = root.querySelector('.ach-row[data-id="api13:first_pearl"]');
    return {
      count: root.querySelector('.ach-count')?.textContent, h3: [...root.querySelectorAll('h3')].map((h) => h.textContent),
      pearl: r && { cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent },
      afterMods: !!r && [...root.querySelectorAll('h3')].some((h) => h.textContent === 'Mods' && (h.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)),
      markup: [...root.querySelectorAll('b, i')].map((e) => e.textContent).filter((t) => t === 'Pearl'),
    };
  });
  check('the title Achievements panel has a Mods heading and reads "1 of 52"', tpanel.h3.at(-1) === 'Mods' && tpanel.count === '1 of 52', JSON.stringify(tpanel));
  check('its Pearl Diver row comes after the Mods heading, earned and named as text', tpanel.pearl?.cls === 'ach-row earned' && tpanel.pearl.name === '<i>Pearl</i> Diver' && tpanel.afterMods && tpanel.markup.length === 0, JSON.stringify(tpanel.pearl));
  await page.click('#t-ach .back');
  check('the title screen logs only the broken mod\'s lines', strayErrors(g.errors.slice(e1)).length === 0 && g.errors.slice(e1).length > 0, g.errors.slice(e1).map((e) => e.split('\n')[0]).join(' | '));

  check('the only console errors in the whole run are the loader\'s lines for api13_broken', strayErrors(g.errors).length === 0, strayErrors(g.errors).slice(0, 4).join(' | '));
} finally { await g.close(); }
summary();

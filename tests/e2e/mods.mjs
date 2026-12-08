// Loads the Blockhaven mods the way the launcher does and checks them.
// BLOCKHAVEN_MODS=/path/to/mods node tests/e2e/mods.mjs
// BLOCKHAVEN_MODS_REPO=/path/to/repository node tests/e2e/mods.mjs  (the published 1.0.0 files:
//   each <repository>/mods/<id>/<id>-1.0.0.bhmod is unpacked into a temporary folder and checked)
// The 2.x mods have their own test, mods2.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startGame, check, summary } from './lib.mjs';

/** Unpacks a .bhmod (a zip archive: stored or deflated entries) into `dir`. */
function unzip(file, dir) {
  const b = fs.readFileSync(file);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${file} is not a zip archive`);
  let p = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), local = b.readUInt32LE(p + 42);
    const nameLen = b.readUInt16LE(p + 28), name = b.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    if (name.endsWith('/')) continue;
    const to = path.join(dir, name);
    if (!to.startsWith(dir + path.sep)) throw new Error(`${file}: ${name} is outside the archive`);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${file}: ${name} uses compression method ${method}`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, method === 8 ? zlib.inflateRawSync(data) : data);
  }
}

const REPO = process.env.BLOCKHAVEN_MODS_REPO;
let MODS = process.env.BLOCKHAVEN_MODS;
if (REPO) {
  MODS = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-mods-1.0.0-'));
  process.on('exit', () => fs.rmSync(MODS, { recursive: true, force: true }));
  for (const id of fs.readdirSync(path.join(REPO, 'mods')).sort()) {
    const file = path.join(REPO, 'mods', id, `${id}-1.0.0.bhmod`);
    if (fs.existsSync(file)) unzip(file, path.join(MODS, id));
  }
  console.log(`unpacked the published 1.0.0 mods from ${REPO} into ${MODS}`);
}
if (!MODS) { console.log('neither BLOCKHAVEN_MODS nor BLOCKHAVEN_MODS_REPO is set; skipping the mods check'); process.exit(0); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const API = fs.readFileSync(path.join(ROOT, 'src/modding.js'), 'utf8').match(/MOD_API_VERSION = '([^']+)'/)[1];

// Just enough semver for the ranges mods use: "^x.y.z", ">=x.y.z", or an exact version (space-separated = all must hold).
const parse = (v) => v.replace(/^[v=]/, '').split('-')[0].split('.').map(Number);
const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };
function satisfies(version, range) {
  const v = parse(version);
  return String(range).trim().split(/\s+/).every((r) => {
    if (r.startsWith('>=')) return cmp(v, parse(r.slice(2))) >= 0;
    if (r.startsWith('^')) {
      const b = parse(r.slice(1));
      const upper = b[0] > 0 ? [b[0] + 1, 0, 0] : b[1] > 0 ? [0, b[1] + 1, 0] : [0, 0, b[2] + 1];
      return cmp(v, b) >= 0 && cmp(v, upper) < 0;
    }
    return cmp(v, parse(r)) === 0;
  });
}

const man = Object.fromEntries(fs.readdirSync(MODS)
  .filter((id) => fs.existsSync(path.join(MODS, id, 'blockhaven.mod.json')))
  .map((id) => [id, JSON.parse(fs.readFileSync(path.join(MODS, id, 'blockhaven.mod.json'), 'utf8'))]));
const ok = new Set(Object.keys(man).filter((id) => satisfies(VERSION, man[id].gameVersions) && satisfies(API, man[id].modApi)));
for (let changed = true; changed;) {
  changed = false;
  for (const id of [...ok]) if (Object.keys(man[id].dependencies || {}).some((d) => !ok.has(d))) { ok.delete(id); changed = true; }
}
const order = [], seen = new Set();
const visit = (id) => {
  if (seen.has(id) || !ok.has(id)) return;
  seen.add(id);
  for (const d of Object.keys({ ...man[id].dependencies, ...man[id].optionalDependencies })) visit(d);
  order.push(id);
};
Object.keys(man).sort().forEach(visit);
console.log(`game ${VERSION}, mod API ${API}: ${order.length}/${Object.keys(man).length} mods in the load set`);
check('load set is not empty', order.length > 0);

const hostFor = (base) => ({
  // As the desktop game passes them: modApi read from each mod's blockhaven.mod.json.
  mods: order.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, base: `${base}_mods/${id}/`, entrypoints: man[id].entrypoints })),
  playerName: 'Tester',
  gameVersion: VERSION,
});
// Block keys of the mods in the load set, from their content files.
const contentOf = (id) => (man[id].entrypoints.content ? JSON.parse(fs.readFileSync(path.join(MODS, id, man[id].entrypoints.content), 'utf8')) : null);
const allBlockKeys = order.flatMap((id) => Object.keys(contentOf(id)?.blocks || {}).map((k) => `${id}:${k}`));
// A mod block saved (by snapshot 1) with an id that the game's own blocks now use gets a fresh id.
const STALE_ID = 16400, staleKey = allBlockKeys[0];
const init = (k) => { if (k) localStorage.setItem('blockhaven-mod-ids-v2', JSON.stringify({ blocks: { [k[0]]: k[1] }, items: {} })); };
const g = await startGame({ query: '?seed=e2e', host: hostFor, modsDir: path.resolve(MODS), init: `(${init})(${JSON.stringify(staleKey ? [staleKey, STALE_ID] : null)})` });
try {
  const loaded = await g.page.evaluate(async () => (await import('/src/modding.js')).loadedMods.map((m) => ({ id: m.id, ok: m.ok, error: m.error })));
  const bad = loaded.filter((m) => !m.ok);
  check(`all ${order.length} mods load`, loaded.length === order.length && !bad.length, bad.map((m) => `${m.id}: ${m.error}`).join('; '));

  const ids = await g.page.evaluate(async () => {
    const { BLOCKS } = await import('/src/blocks.js');
    const { ITEMS } = await import('/src/items.js');
    const ids = {};
    BLOCKS.forEach((b, i) => { if (b && b.key && ids[b.key] === undefined) ids[b.key] = i; });
    for (const it of Object.values(ITEMS)) if (it && it.key) ids[it.key] = it.id;
    return ids;
  });
  await g.page.evaluate((m) => { window.__modIds = m; }, {
    wand: ids['builders_wand:builders_wand'], kitchenWheat: ids['hearthside_kitchen:wheat'], kitchenTomato: ids['hearthside_kitchen:tomato'],
    kitchenSeeds: ids['hearthside_kitchen:wheat_seeds'], kitchenTomatoSeeds: ids['hearthside_kitchen:tomato_seeds'],
  });
  const missing = [], blockKeys = [];
  let declared = 0;
  for (const id of order) {
    const ep = man[id].entrypoints.content;
    if (!ep) continue;
    const c = JSON.parse(fs.readFileSync(path.join(MODS, id, ep), 'utf8'));
    for (const k of Object.keys(c.blocks || {})) blockKeys.push(`${id}:${k}`);
    for (const k of [...Object.keys(c.blocks || {}), ...Object.keys(c.items || {})]) {
      declared++;
      if (ids[`${id}:${k}`] === undefined) missing.push(`${id}:${k}`);
    }
  }
  check(`all ${declared} declared blocks and items are registered`, missing.length === 0, missing.slice(0, 6).join(', '));
  const vanilla = await g.page.evaluate(async (stale) => {
    const { BLOCKS, VANILLA_HIGH } = await import('/src/blocks.js');
    return { range: VANILLA_HIGH, staleName: BLOCKS[stale].name, staleMod: !!BLOCKS[stale].key };
  }, STALE_ID);
  const inVanilla = (i) => i >= vanilla.range.first && i <= vanilla.range.last;
  if (staleKey) {
    check('a mod block saved with an id the game now uses gets a fresh one', ids[staleKey] !== undefined && ids[staleKey] !== STALE_ID && !inVanilla(ids[staleKey]),
      `${staleKey} -> ${ids[staleKey]}; ${STALE_ID} is ${vanilla.staleName}`);
    check('the game keeps its own block at that id', !vanilla.staleMod && vanilla.staleName !== 'Air', vanilla.staleName);
  }
  const clash = blockKeys.filter((k) => inVanilla(ids[k]));
  check('no mod block id is in the game\'s high range', clash.length === 0, clash.slice(0, 4).join(', '));

  // Every mod block can be placed in a cleared area and read back.
  const blockIds = blockKeys.map((k) => [k, ids[k]]).filter(([, i]) => i !== undefined);
  const notPlaced = await g.page.evaluate(async (list) => {
    const { B } = await import('/src/blocks.js');
    const { world, player } = window.game;
    const p = player.pos.map(Math.floor);
    const oy = Math.min(100, p[1] + 20), ox = p[0] + 3, oz = p[2] + 3;
    for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) for (let y = -1; y <= 3; y++) world.setBlock(ox + x, oy + y, oz + z, y === -1 ? B.GRASS : B.AIR);
    const bad = [];
    list.forEach(([k, id], n) => {
      const x = ox - 10 + (n % 20), z = oz - 10 + Math.floor(n / 20);
      world.setBlock(x, oy, z, id);
      if (world.getBlock(x, oy, z) !== id) bad.push(k);
    });
    return bad;
  }, blockIds);
  check(`all ${blockIds.length} mod blocks can be placed and read back`, notPlaced.length === 0, notPlaced.slice(0, 5).join(', '));

  // ---------- Mod API 1.3: older mods keep their ore heights (section 7) ----------
  // Every published mod predates 1.3, so its heights (for the old 128-tall world) are raised by 144.
  const wantOres = order.flatMap((id) => (contentOf(id)?.ores || []).map((o) => ({ mod: id, minY: Math.max(1, o.minY ?? 4) + 144, maxY: Math.min(127, o.maxY ?? 64) + 144 })));
  const gotOres = await g.page.evaluate(async () => (await import('/src/world.js')).EXTRA_ORES.map(({ mod, minY, maxY }) => ({ mod, minY, maxY })));
  check(`with every mod loaded, mod ores sit where they did (${gotOres.length} rows)`, gotOres.length === 9 && gotOres.every((o) => o.minY >= 145 && o.maxY <= 271)
    && JSON.stringify(gotOres) === JSON.stringify(wantOres), JSON.stringify(gotOres));

  // ---------- Mod recipes and the crafting grids (section 4) ----------
  // Every mod recipe is shapeless. Laid out in a 3×3 grid it is matched by matchGrid, or (when an
  // earlier recipe has the same layout) made by picking it in the recipe book; a bulk recipe (more
  // than nine items) crafts straight from the book at a crafting table.
  const modRecipes = await g.page.evaluate(async () => {
    const { RECIPES, matchGrid, isBulk, recipeSize } = await import('/src/recipes.js');
    const { CraftGrid } = await import('/src/screens.js');
    const { Inventory, itemDef } = await import('/src/items.js');
    const first = (ing) => (typeof ing === 'number' ? ing : ing.any[0]);
    return RECIPES.map((r, index) => ({ r, index })).filter(({ r }) => r.mod).map(({ r, index }) => {
      const n = recipeSize(r).cells;
      const out = { index, mod: r.mod, name: itemDef(r.out[0]).name, outId: r.out[0], count: r.out[1], n, size: isBulk(r) ? 'bulk' : n <= 4 ? '2×2' : '3×3', grid: null, book: false };
      if (isBulk(r)) return out;
      const cells = new Array(9).fill(null);
      let i = 0;
      for (const [ing, k] of r.in) for (let j = 0; j < k; j++) cells[i++] = first(ing);
      const m = matchGrid(cells, 3);
      out.grid = m === r ? 'self' : m ? `${m.mod || 'game'} ${itemDef(m.out[0]).name}` : 'none';
      const inv = new Inventory();
      for (const [ing, k] of r.in) inv.add(first(ing), k);
      const grid = new CraftGrid(3);
      if (grid.fill(r, inv) && grid.result()?.recipe === r) {
        const st = grid.take();
        out.book = st.id === r.out[0] && st.count === r.out[1] && grid.isEmpty();
      }
      return out;
    });
  });
  console.log(`  mod recipes (${modRecipes.length}), by mod:`);
  for (const id of order) {
    const list = modRecipes.filter((m) => m.mod === id);
    const line = list.map((m) => `${m.name}${m.count > 1 ? ' ×' + m.count : ''} [${m.n} items, ${m.size}${m.grid && m.grid !== 'self' ? ', hand layout makes ' + m.grid : ''}]`).join('; ');
    console.log(`    ${id}: ${list.length ? `${list.length} recipe(s), ${list.some((m) => m.size === 'bulk') ? 'some bulk' : 'none bulk'}: ${line}` : 'no recipes'}`);
  }
  const unmatched = modRecipes.filter((m) => m.size !== 'bulk' && m.grid !== 'self' && !m.book);
  check(`every mod recipe that fits a grid is matched by matchGrid or made from the book (${modRecipes.filter((m) => m.grid === 'self').length} by layout, `
    + `${modRecipes.filter((m) => m.size !== 'bulk' && m.grid !== 'self').length} from the book)`, modRecipes.length > 0 && unmatched.length === 0,
  unmatched.slice(0, 5).map((m) => `${m.mod} ${m.name}: ${m.grid}`).join('; '));
  check('every mod recipe laid out from the book makes its output', modRecipes.every((m) => m.size === 'bulk' || m.book),
    modRecipes.filter((m) => m.size !== 'bulk' && !m.book).slice(0, 5).map((m) => `${m.mod} ${m.name}`).join('; '));

  // At a crafting table, through its screen: each bulk recipe from the book, and a 3×3 mod
  // recipe clicked in the book and taken from the output slot.
  const table = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player } = window.game;
    player.mode = 'survival';
    const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2])];
    world.setBlock(...p, B.CRAFTING_TABLE);
    return p;
  });
  const giveFor = (index) => g.page.evaluate(async (index) => {
    const { RECIPES } = await import('/src/recipes.js');
    const { inv, ui } = window.game;
    inv.slots.fill(null);
    ui.tableGrid.cells.fill(null);
    for (const [ing, k] of RECIPES[index].in) inv.add(typeof ing === 'number' ? ing : ing.any[0], k);
  }, index);
  const openTable = async () => {
    await g.page.evaluate((p) => { document.getElementById('menu').hidden = true; window.game.openBlock(...p); }, table);
    await g.page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
  };
  const bulk = modRecipes.filter((m) => m.size === 'bulk');
  const bulkBad = [];
  for (const m of bulk) {
    await giveFor(m.index);
    await openTable();
    const ok = await g.page.evaluate(async (m) => {
      const { RECIPES } = await import('/src/recipes.js');
      const { ui, inv } = window.game;
      return ui.tableBook.craft(RECIPES[m.index]) && inv.countOf(m.outId) === m.count;
    }, m);
    if (!ok) bulkBad.push(`${m.mod} ${m.name}`);
  }
  check(`every bulk mod recipe (${bulk.length}) crafts from the book at a table`, bulkBad.length === 0, bulkBad.join('; '));
  const outIds = modRecipes.map((m) => m.outId);
  const pick = await g.page.evaluate(async (cands) => {
    const { RECIPES } = await import('/src/recipes.js');
    // A 3×3 recipe whose output no other recipe makes, so its book row is the only one.
    return cands.find((m) => RECIPES.filter((r) => r.out[0] === m.outId).length === 1) || null;
  }, modRecipes.filter((m) => m.size === '3×3' && m.grid === 'self' && outIds.filter((o) => o === m.outId).length === 1));
  if (pick) {
    await giveFor(pick.index);
    await openTable();
    await g.page.click(`#bs-recipes .recipe[data-out="${pick.outId}"]`);
    const laid = await g.page.evaluate(() => window.game.ui.tableGrid.cells.filter(Boolean).length);
    await g.page.click('#bs-out .slot');
    const free = await g.page.evaluate(() => window.game.inv.slots.findIndex((s, i) => i >= 9 && !s));
    await g.page.click(`#bs-inv .slot:nth-child(${free - 8})`);
    const got = await g.page.evaluate((m) => ({ out: window.game.inv.countOf(m.outId), left: window.game.inv.slots.filter((s) => s && s.id !== m.outId).length, grid: window.game.ui.tableGrid.isEmpty() }), pick);
    check(`a mod recipe crafts end to end through the table screen (${pick.mod}: ${pick.name}, ${pick.n} items)`,
      laid === pick.n && got.out === pick.count && got.left === 0 && got.grid, JSON.stringify({ laid, got }));
    await g.page.keyboard.press('KeyE');
    await g.page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
  } else check('a 3×3 mod recipe with a unique output exists to craft at the table', false);

  // ---------- Farming, doors and the mods (section 5) ----------
  // On a cleared grass patch beside the player, in Survival, with every mod loaded.
  const s5 = await g.page.evaluate(async () => {
    const { B, BLOCKS } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    const { world, player, inv, entities } = window.game;
    player.mode = 'survival';
    const p = player.pos.map(Math.floor);
    const oy = p[1] + 30, ox = p[0] + 40, oz = p[2];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = -2; y <= 4; y++) world.setBlock(ox + x, oy + y, oz + z, y < -1 ? B.DIRT : y === -1 ? B.GRASS : B.AIR);
    player.pos = [ox + 0.5, oy + 0.01, oz + 3.5]; player.vel = [0, 0, 0];
    player.flying = true;
    const hitOn = (q, normal = [0, 1, 0]) => ({ hit: q, normal, id: world.getBlock(...q), point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
    const sel = window.game.ui.game.getSelected();
    // A vanilla hoe still tills.
    inv.slots[sel] = { id: I.HOE_STONE, count: 1, dur: 132 };
    const tilled = window.game.useHeld(hitOn([ox, oy - 1, oz])) === true && world.getBlock(ox, oy - 1, oz) === B.FARMLAND;
    // A vanilla door still toggles with an empty hand.
    const d = [ox + 2, oy, oz];
    world.setBlock(...d, B.OAK_DOOR_LNLC); world.setBlock(d[0], d[1] + 1, d[2], B.OAK_DOOR_UNLC);
    inv.slots[sel] = null;
    const toggled = window.game.useHeld(hitOn(d, [0, 0, -1])) === true
      && BLOCKS[world.getBlock(...d)].state.open === true && BLOCKS[world.getBlock(d[0], d[1] + 1, d[2])].state.open === true;
    // A Builder's Wand (its useItem handler calls preventDefault) stops the door from moving.
    const before = [world.getBlock(...d), world.getBlock(d[0], d[1] + 1, d[2])];
    const wand = window.__modIds.wand;
    inv.slots[sel] = { id: wand, count: 1 };
    const wandResult = window.game.useHeld(hitOn(d, [0, 0, -1]));
    const wandKept = wandResult === false && world.getBlock(...d) === before[0] && world.getBlock(d[0], d[1] + 1, d[2]) === before[1];
    // Breaking tall grass 400 times: vanilla Wheat Seeds drop (Hearthside may add its own seeds).
    inv.slots[sel] = null;
    entities.items.length = 0;
    const g0 = [ox - 2, oy, oz - 2];
    const seedsHeld = () => inv.countOf(I.WHEAT_SEEDS);
    const heldBefore = seedsHeld();
    for (let i = 0; i < 400; i++) {
      world.setBlock(...g0, B.TALL_GRASS);
      window.game.breakBlock({ hit: [...g0], normal: [0, 1, 0], id: B.TALL_GRASS });
    }
    let loose = 0, modSeeds = 0;
    for (const it of entities.items) {
      if (it.id === I.WHEAT_SEEDS) loose += it.count;
      else if (it.id === window.__modIds.kitchenSeeds || it.id === window.__modIds.kitchenTomatoSeeds) modSeeds += it.count;
    }
    entities.items.length = 0;
    player.flying = false;
    return { tilled, toggled, wandResult, wandKept, wheatSeeds: loose + seedsHeld() - heldBefore, modSeeds };
  }).catch((e) => ({ error: String(e) }));
  check('with every mod loaded, a vanilla hoe still tills', s5.tilled === true, JSON.stringify(s5));
  check('with every mod loaded, a vanilla door still toggles', s5.toggled === true);
  check('a Builder\'s Wand held (useItem preventDefault) keeps a right-clicked door as it was', s5.wandKept === true, `useHeld gave ${s5.wandResult}`);
  check(`breaking tall grass 400 times with Hearthside Kitchen drops vanilla Wheat Seeds (${s5.wheatSeeds}; Hearthside seeds ${s5.modSeeds})`, s5.wheatSeeds > 10);
  const kitchen = await g.page.evaluate(async () => {
    const { I, ITEMS } = await import('/src/items.js');
    const m = window.__modIds;
    const name = (id) => ITEMS[id]?.name;
    return { ids: [I.WHEAT, I.TOMATO, m.kitchenWheat, m.kitchenTomato], names: [name(I.WHEAT), name(I.TOMATO), name(m.kitchenWheat), name(m.kitchenTomato)] };
  });
  check('Hearthside Kitchen\'s Wheat and Tomato and the vanilla ones are separate items that all exist',
    new Set(kitchen.ids).size === 4 && kitchen.ids.every((i) => typeof i === 'number') && kitchen.names.every(Boolean), JSON.stringify(kitchen));

  // ---------- Achievements with every mod loaded (section 6) ----------
  check('window.blockhaven.modApi is 1.3.0', await g.page.evaluate(() => window.blockhaven.modApi) === '1.3.0');
  // A vanilla hoe tills through the first cross-shaped mod plant set on grass.
  const s6 = await g.page.evaluate(async () => {
    const { B, BLOCKS } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    const { world, player, inv } = window.game;
    const plantId = BLOCKS.findIndex((b) => b && b.mod && b.shape === 'cross');
    if (plantId < 0) return { error: 'no cross-shaped mod block' };
    const p = player.pos.map(Math.floor);
    const q = [p[0] + 1, p[1] - 1, p[2] - 1];
    world.setBlock(...q, B.GRASS);
    world.setBlock(q[0], q[1] + 1, q[2], plantId);
    const sel = window.game.ui.game.getSelected();
    inv.slots[sel] = { id: I.HOE_STONE, count: 1, dur: 132 };
    const used = window.game.useHeld({ hit: [q[0], q[1] + 1, q[2]], normal: [0, 1, 0], id: plantId, point: [q[0] + 0.5, q[1] + 1.5, q[2] + 0.5] });
    const out = { plant: BLOCKS[plantId].key, used, ground: world.getBlock(...q) === B.FARMLAND, above: world.getBlock(q[0], q[1] + 1, q[2]) };
    inv.slots[sel] = null;
    return out;
  }).catch((e) => ({ error: String(e) }));
  check(`a vanilla hoe tills through a cross-shaped mod plant on grass (${s6.plant})`, s6.used === true && s6.ground === true && s6.above === 0, JSON.stringify(s6));
  // Breaking a log in Survival earns First Timber, with its toast.
  const timber = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const g = window.game, p = g.player.pos.map(Math.floor);
    g.player.mode = 'survival';
    const at = [p[0] + 2, p[1] + 1, p[2]];
    g.world.setBlock(...at, B.LOG);
    g.breakBlock({ hit: at, id: B.LOG, normal: [0, 1, 0] });
    const el = document.getElementById('ach-toast');
    return { earned: g.achievements.tracker.has('first_timber'), toast: !el.hidden && el.querySelector('b').textContent };
  });
  check('with every mod loaded, breaking a log earns First Timber with its toast', timber.earned && timber.toast === 'First Timber', JSON.stringify(timber));
  // The in-world screen lists the game's 50 and no Mods heading (none of the 16 adds achievements).
  const panel = await g.page.evaluate(() => {
    document.getElementById('menu').hidden = false;
    document.getElementById('open-achievements').click();
    const root = document.getElementById('ach-screen');
    return { rows: root.querySelectorAll('.ach-row').length, h3: [...root.querySelectorAll('h3')].map((h) => h.textContent), count: root.querySelector('.ach-count')?.textContent };
  });
  check('with every mod loaded the in-world screen lists 50 achievements and no Mods heading', panel.rows === 50 && !panel.h3.includes('Mods') && panel.count === '1 of 50 in this world', JSON.stringify(panel));
  await g.page.evaluate(() => document.querySelector('#ach-panel .back').click());
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 4).join(' | '));
} finally { await g.close(); }
// A test mod asks api.world.biome() (and chunkGenerated's c.biome()) in Single Biome worlds.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-probe-'));
  fs.mkdirSync(path.join(dir, 'probe'));
  fs.writeFileSync(path.join(dir, 'probe', 'main.js'),
    `export default function (api) {
  window.__probe = { fromChunk: new Set(), at: (x, z) => api.world.biome(x, z), events: [], apiKeys: Object.keys(api), toast: (t) => api.ui.toast(t), facts: new Set() };
  api.events.on('chunkGenerated', (c) => { window.__probe.fromChunk.add(c.biome(c.x0 + 8, c.z0 + 8)); window.__probe.facts.add(c.height + ',' + c.seaLevel); });
  // No modApi: an older mod, so tier 3 is skyglass (6).
  window.__probe.pick = api.items.register('pick', { name: 'Probe Pick', texture: '#778899', tool: { type: 'pickaxe', tier: 3 } });
  api.events.on('blockPlaced', (e) => window.__probe.events.push(['placed', e.x, e.y, e.z, e.id]));
  api.events.on('blockBroken', (e) => window.__probe.events.push(['broken', e.x, e.y, e.z, e.id]));
  api.events.on('craft', (e) => window.__probe.events.push(['craft', e.id, e.count]));
  api.events.on('smelt', (e) => window.__probe.events.push(['smelt', e.id, e.count]));
  api.events.on('bucketFilled', (e) => window.__probe.events.push(['filled', e.x, e.y, e.z, e.id, e.item]));
  // An old-style bulk recipe: twelve items, more than a 3×3 grid holds.
  api.recipes.add({ output: ['cave_crystal', 1], inputs: [['dirt', 10], ['stone', 2]] });
}\n`);
  const probeHost = (base) => ({ mods: [{ id: 'probe', name: 'Probe', version: '1.0.0', base: `${base}_mods/probe/`, entrypoints: { main: 'main.js' } }], playerName: 'Tester', gameVersion: VERSION });
  let n = 5000;
  for (const [biome, key] of [['desert', 'desert'], ['meadow', 'meadow']]) {
    n++;
    const entry = [{ id: `seed-${n}`, name: key, mode: 'survival', difficulty: 'normal', seed: n, lastPlayed: 1, format: 2, gen: { type: 'single_biome', biomes: [biome] } }];
    const init = `(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; localStorage.setItem('blockhaven-worlds-v2', ${JSON.stringify(JSON.stringify(entry))}); } })();`;
    const pg = await startGame({ query: `?seed=${n}`, host: probeHost, modsDir: dir, init });
    try {
      const r = await pg.page.evaluate(() => {
        const { player } = window.game;
        return { at: window.__probe.at(player.pos[0], player.pos[2]), chunks: [...window.__probe.fromChunk] };
      });
      check(`Single Biome ${key}: api.world.biome at the spawn is '${key}'`, r.at === key, r.at);
      check(`Single Biome ${key}: chunkGenerated sees only '${key}'`, r.chunks.length > 0 && r.chunks.every((k) => k === key), r.chunks.join(','));
      const f = await pg.page.evaluate(async () => {
        const { ITEMS } = await import('/src/items.js');
        return { tier: ITEMS[window.__probe.pick].tool.tier, facts: [...window.__probe.facts], sea: window.game.world.sea };
      });
      check(`Single Biome ${key}: an older mod's tier 3 pickaxe has tier 6, and chunkGenerated gets height 512 and the sea level`,
        f.tier === 6 && f.facts.length === 1 && f.facts[0] === `512,${f.sea}`, JSON.stringify(f));
      if (key === 'desert') {
        // The probe's bulk recipe: locked in the inventory's book, crafted from the table's book.
        const page = pg.page;
        const c = await page.evaluate(async () => {
          const { B } = await import('/src/blocks.js');
          const { world, player, inv } = window.game;
          player.mode = 'survival';
          inv.slots.fill(null);
          inv.add(B.DIRT, 10); inv.add(B.STONE, 2);
          const p = [Math.floor(player.pos[0]) + 1, Math.floor(player.pos[1]), Math.floor(player.pos[2])];
          world.setBlock(...p, B.CRAFTING_TABLE);
          window.game.ui.openScreen('inventory');
          const row = document.querySelector(`#recipes .recipe[data-out="${B.CAVE_CRYSTAL}"]`);
          const locked = !!row && row.disabled && row.textContent.includes('needs a crafting table');
          window.game.ui.closeScreen();
          document.getElementById('menu').hidden = true;
          window.game.openBlock(...p);
          return { locked, id: B.CAVE_CRYSTAL, dirt: B.DIRT, stone: B.STONE };
        });
        await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
        await page.evaluate(() => { window.__probe.events.length = 0; });
        await page.click(`#bs-recipes .recipe[data-out="${c.id}"]`);
        const got = await page.evaluate((c) => [c.id, c.dirt, c.stone].map((id) => window.game.inv.countOf(id)), c);
        check('a bulk mod recipe (12 items) is locked in the inventory and crafts from the table\'s book',
          c.locked && JSON.stringify(got) === JSON.stringify([1, 0, 0]), JSON.stringify({ locked: c.locked, got }));
        const crafts = await page.evaluate(() => window.__probe.events.map((e) => e.join()));
        check('crafting it sends mods one craft event with the output and count 1', JSON.stringify(crafts) === JSON.stringify([['craft', c.id, 1].join()]), JSON.stringify(crafts));
        await page.keyboard.press('KeyE');
        await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
        // Taking 3 ingots out of a furnace sends one smelt event with count 3. In Creative: the
        // event is sent in any mode, and no achievement toast is left up for the check further down.
        const fz = await page.evaluate(async () => {
          const { B } = await import('/src/blocks.js');
          const { I } = await import('/src/items.js');
          const { world, player, inv } = window.game;
          inv.slots.fill(null);
          player.mode = 'creative';
          const p = [Math.floor(player.pos[0]) - 1, Math.floor(player.pos[1]), Math.floor(player.pos[2])];
          world.setBlock(...p, B.FURNACE);
          world.dataAt(...p).output = { id: I.IRON_INGOT, count: 3 };
          window.__probe.events.length = 0;
          window.game.openBlock(...p);
          return { ingot: I.IRON_INGOT };
        });
        await page.waitForFunction(() => window.game.ui.screen === 'furnace', null, { timeout: 10000 });
        await page.click('#fu-out .slot');
        const smelts = await page.evaluate(() => window.__probe.events.map((e) => e.join()));
        check('taking 3 ingots from a furnace sends mods one smelt event with count 3', JSON.stringify(smelts) === JSON.stringify([['smelt', fz.ingot, 3].join()]), JSON.stringify(smelts));
        await page.click('#bs-inv .slot:nth-child(1)');
        // Buckets and mod events: pouring a source sends blockPlaced (as placing water from the
        // palette does); scooping sends bucketFilled, never blockBroken (no fluid is ever broken as a block).
        await page.keyboard.press('KeyE');
        await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
        await page.evaluate(() => { window.game.player.mode = 'survival'; });
        const bk = await page.evaluate(async () => {
          const { B } = await import('/src/blocks.js');
          const { I } = await import('/src/items.js');
          const { world, player, inv } = window.game;
          const p = player.pos.map(Math.floor);
          const oy = p[1] + 30, ox = p[0] + 20, oz = p[2];
          for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -2; y <= 3; y++) world.setBlock(ox + x, oy + y, oz + z, y < 0 ? B.STONE : B.AIR);
          player.flying = true;
          player.pos = [ox + 0.5, oy + 0.01, oz + 2.5]; player.vel = [0, 0, 0];
          const sel = window.game.ui.game.getSelected();
          const ev = window.__probe.events;
          const out = {};
          for (const [full, fluid] of [[I.WATER_BUCKET, B.WATER], [I.LAVA_BUCKET, B.LAVA]]) {
            const q = [ox + (fluid === B.WATER ? -1 : 1), oy - 1, oz];
            inv.slots[sel] = { id: full, count: 1 };
            ev.length = 0;
            const poured = window.game.useHeld({ hit: q, normal: [0, 1, 0], id: B.STONE, point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
            const placedEvents = ev.map((e) => e.join());
            // Scoop it back, looking straight at the source.
            const e = player.eye(), t = [q[0] + 0.5, q[1] + 1.5, q[2] + 0.5], dd = [t[0] - e[0], t[1] - e[1], t[2] - e[2]];
            player.yaw = Math.atan2(-dd[0], -dd[2]); player.pitch = Math.asin(dd[1] / Math.hypot(...dd));
            ev.length = 0;
            const scooped = window.game.useHeld({ hit: q, normal: [0, 1, 0], id: B.STONE, point: [q[0] + 0.5, q[1] + 1, q[2] + 0.5] });
            out[fluid === B.WATER ? 'water' : 'lava'] = { poured, placedEvents, want: [['placed', q[0], q[1] + 1, q[2], fluid].join()], scooped, back: inv.slots[sel]?.id === full,
              scoopEvents: ev.map((x) => x.join()), wantScoop: [['filled', q[0], q[1] + 1, q[2], fluid, full].join()] };
          }
          player.flying = false;
          return out;
        });
        for (const k of ['water', 'lava']) {
          const r = bk[k];
          check(`pouring ${k} from a bucket sends mods one blockPlaced for the source; scooping it back sends one bucketFilled and no blockBroken`,
            r.poured && JSON.stringify(r.placedEvents) === JSON.stringify(r.want) && r.scooped && r.back && JSON.stringify(r.scoopEvents) === JSON.stringify(r.wantScoop), JSON.stringify(r));
        }
        // Achievements: the mod's api has the 1.3 sections, and a mod's own toast still shows
        // in #block-name while an achievement toast is up.
        check('a mod\'s api has achievements, biomes and crops', await page.evaluate(() => Array.isArray(window.__probe.apiKeys)
          && ['achievements', 'biomes', 'crops'].every((k) => window.__probe.apiKeys.includes(k))),
          await page.evaluate(() => window.__probe.apiKeys.join(',')));
        const both = await page.evaluate(async () => {
          const { B } = await import('/src/blocks.js');
          const g = window.game, p = g.player.pos.map(Math.floor);
          g.player.mode = 'survival';
          const at = [p[0] + 2, p[1] + 2, p[2]];
          g.world.setBlock(...at, B.LOG);
          g.breakBlock({ hit: at, id: B.LOG, normal: [0, 1, 0] });
          window.__probe.toast('Hello from the probe');
          const ach = document.getElementById('ach-toast'), name = document.getElementById('block-name');
          const shown = (el) => !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
          return { ach: shown(ach) && ach.querySelector('b').textContent, mod: name.textContent, modShown: shown(name) };
        });
        check('a mod\'s ui.toast shows in #block-name while an achievement toast is up', both.ach === 'First Timber' && both.mod === 'Hello from the probe' && both.modShown, JSON.stringify(both));
      }
      check(`Single Biome ${key}: no page errors`, pg.errors.length === 0, pg.errors.slice(0, 3).join(' | '));
    } finally { await pg.close(); }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

summary();

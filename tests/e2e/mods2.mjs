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

summary();

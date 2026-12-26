// Ruins (2.7): a ruin's chest in single-player, kept through a reload; then two players at one ruin on
// a server: both see it block for block, and share its chest.
import { startGame, startPages, startServer, check, summary, shot } from './lib.mjs';
import { RuinPlan } from '../../src/ruins/plan.js';
import { Terrain } from '../../src/terrain.js';
import { normalizeGen } from '../../src/gensettings.js';
import { SURFACE_BIOME_KEYS } from '../../src/biomes.js';

const SEED = 7;
const settings = normalizeGen({}, SURFACE_BIOME_KEYS);
const plan = new RuinPlan(SEED, settings, new Terrain(SEED, settings));
const tower = plan.nearest('watchtower', 0, 0, 10);
const chest = [...plan.build(tower).chests.keys()][0].split(',').map(Number);
const cells = [...plan.build(tower).chunks.values()].flat();
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 200 }).then(() => true, () => false);
// How many of the ruin's cells a page's world has wrong, or -1 while its chunks are not all there.
const wrongIn = (page) => page.evaluate((list) => {
  const w = window.game.world;
  let wrong = 0;
  for (let i = 0; i < list.length; i += 4) {
    const c = w.getChunk(list[i] >> 4, list[i + 2] >> 4);
    if (!c || c.state < 2) return -1;
    if (w.getBlock(list[i], list[i + 1], list[i + 2]) !== list[i + 3]) wrong++;
  }
  return wrong;
}, cells);
const loaded = (page) => until(page, ([x0, z0, x1, z1]) => {
  for (let x = x0 >> 4; x <= x1 >> 4; x++) for (let z = z0 >> 4; z <= z1 >> 4; z++) { const c = window.game.world.getChunk(x, z); if (!c || c.state < 2) return false; }
  return true;
}, [tower.x0, tower.z0, tower.x1, tower.z1]);
const stand = [chest[0] + 0.5, chest[1] + 1, chest[2] + 0.5]; // on the chest

// ---- alone ----
{
  const { page, errors, close } = await startGame({ query: `?seed=${SEED}` });
  try {
    const go = () => page.evaluate((p) => { const g = window.game; g.settings.renderDist = 4; g.player.pos.splice(0, 3, ...p); g.player.vel.fill(0); }, stand);
    await go();
    check('the ruin stands in the game as it was planned', await loaded(page) && await wrongIn(page) === 0);
    const held = await page.evaluate((c) => { window.game.openBlock(...c); return window.game.ui.open?.data?.slots?.filter(Boolean).length ?? 0; }, chest);
    check('its chest opens with loot in it', held >= 4, `${held} stacks`);
    await shot(page, 'ruin-chest.png');
    // Take everything out, leave (which saves) and come back.
    await page.evaluate((c) => { const d = window.game.world.dataAt(...c); d.slots.fill(null); }, chest);
    await page.reload();
    await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
    await go();
    await loaded(page);
    const after = await page.evaluate((c) => ({ edited: window.game.world.data.get(...c) !== undefined || window.game.world.mods.size > 0, left: window.game.world.dataAt(...c)?.slots.filter(Boolean).length }), chest);
    check('an emptied chest is still empty after leaving and coming back', after.edited && after.left === 0, JSON.stringify(after));
    check('no errors alone', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally { await close(); }
}

// ---- two players on a server ----
{
  const server = await startServer({ seed: SEED, gen: { type: 'standard' } });
  const q = (name) => `?join=${encodeURIComponent(server.url)}&invite=${encodeURIComponent(server.invite(name))}&name=${name}`;
  let close = async () => {};
  try {
    const started = await startPages([q('Ada'), q('Bo')], { viewport: { width: 480, height: 300 } });
    close = started.close;
    const pages = started.pages.map((p) => p.page), engine = server.host.engine;
    const ids = await Promise.all(pages.map((p) => p.evaluate(() => window.game.remote.you)));
    for (const id of ids) { engine.act(id, { t: 'mode', mode: 'creative' }); server.host.teleport(id, stand); }
    const there = await Promise.all(pages.map(loaded));
    const wrong = await Promise.all(pages.map(wrongIn));
    check('both players see the ruin block for block', there.every(Boolean) && wrong.every((n) => n === 0), JSON.stringify(wrong));
    let onServer = 0;
    for (let i = 0; i < cells.length; i += 4) if (engine.world.getBlock(cells[i], cells[i + 1], cells[i + 2]) !== cells[i + 3]) onServer++;
    check('and so does the server', onServer === 0, String(onServer));
    for (const p of pages) await p.evaluate((c) => window.game.openBlock(...c), chest);
    const full = (p) => until(p, () => (window.game.ui.open?.data?.slots?.filter(Boolean).length ?? 0) >= 4, null, 15000);
    const both = await Promise.all(pages.map(full));
    const seen = await Promise.all(pages.map((p) => p.evaluate(() => JSON.stringify(window.game.ui.open?.data?.slots))));
    check('both open its chest and see the same loot', both.every(Boolean) && seen[0] === seen[1]);
    const i = engine.world.dataAt(...chest).slots.findIndex(Boolean);
    await pages[0].evaluate((n) => window.game.engine.act('local', { t: 'slot', ref: { area: 'block', i: n } }), i);
    check('what one takes is gone for the other', await until(pages[1], (n) => window.game.ui.open?.data?.slots?.[n] === null, i, 15000));
    check('no errors on the server', started.pages.every((p) => p.errors.length === 0), started.pages.flatMap((p) => p.errors).slice(0, 3).join(' | '));
  } finally { await close(); await server.stop(); }
}
summary();

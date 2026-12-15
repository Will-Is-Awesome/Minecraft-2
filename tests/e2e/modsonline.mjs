// Mods online (mod API 2.0): two games in one browser play on a server in this process that runs
// the test mod tests/mods/api20; each game runs its client side. The mod's block has the world's id
// everywhere, the server's tick runs its machine for both, a key on one game is answered to that
// player only, events name the player, and each player has the mod's panel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPages, startServer, check, summary, shot } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODS = path.join(ROOT, 'tests/mods');
const man = JSON.parse(fs.readFileSync(path.join(MODS, 'api20', 'blockhaven.mod.json'), 'utf8'));
const manifest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bh-modsonline-')), 'mods.json');
fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [{ id: 'api20', name: man.name, version: man.version, path: path.join(MODS, 'api20'), entrypoints: man.entrypoints }] }));

// Each game: api20 as the launcher gives it, and an installation table that gives the mod's blocks
// other ids than the world's (the welcome's table must win).
const init = `(() => {
  localStorage.setItem('blockhaven-mod-ids-v2', JSON.stringify({ blocks: { 'api20:beacon': 200, 'api20:machine': 201, 'api20:lamp': 202 }, items: {} }));
  window.blockhavenHost = { mods: [{ id: 'api20', name: ${JSON.stringify(man.name)}, version: ${JSON.stringify(man.version)}, modApi: '^2.0.0', environment: 'both',
    entrypoints: ${JSON.stringify(man.entrypoints)}, base: location.origin + '/_mods/api20/' }], playerName: 'Tester' };
  window.__toasts = [];
})();`;

const server = await startServer({ mods: manifest });
const q = (name) => `?join=${encodeURIComponent(server.url)}&invite=${encodeURIComponent(server.invite(name))}&name=${name}`;
let close = async () => {};
try {
  const started = await startPages([q('Ada'), q('Bo')], { modsDir: MODS, init });
  close = started.close;
  const [A, B] = started.pages.map((p) => p.page);
  const errors = started.pages.map((p) => p.errors);
  const engine = server.host.engine;
  const sapi = globalThis.__api20server;
  const [idA, idB] = await Promise.all([A, B].map((p) => p.evaluate(() => window.game.remote.you)));
  check('both games joined the server running api20', Boolean(sapi) && idA && idB && server.host.online().length === 2, JSON.stringify(server.host.online()));
  const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const play = async (page) => {
    if (await page.evaluate(() => window.game.state === 'playing')) return;
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  };
  // Every toast a game shows, kept for the checks.
  for (const p of [A, B]) {
    await p.evaluate(() => {
      const ui = window.game.ui, show = ui.toast.bind(ui);
      ui.toast = (text) => { window.__toasts.push(text); show(text); };
    });
  }
  const toasts = (p) => p.evaluate(() => window.__toasts);

  // ---- The same block, the same id ----
  const ids = { server: engine.ids.blocks['api20:beacon'], A: await A.evaluate(() => window.__api20?.beacon), B: await B.evaluate(() => window.__api20?.beacon) };
  check('the mod\'s block has the world\'s id on the server and both games (not the installation\'s)', ids.server > 0 && ids.server !== 200 && ids.A === ids.server && ids.B === ids.server, JSON.stringify(ids));
  const at = engine.players.get(idA).body.pos.map(Math.floor);
  const spot = [at[0] + 2, at[1], at[2] + 2];
  sapi.world.setBlock(...spot, 'api20:beacon');
  const seen = await Promise.all([A, B].map((p) => until(p, ([s, id]) => window.game.world.getBlock(...s) === id, [spot, ids.server])));
  check('both players see the mod\'s block the server placed', seen.every(Boolean), JSON.stringify(spot));
  const named = await A.evaluate(async (id) => (await import('/src/blocks.js')).BLOCKS[id]?.name, ids.server);
  check('and it is the mod\'s block there too', named === 'Test Beacon', named);

  // ---- The server's tick runs the machine ----
  const mspot = [at[0] - 2, at[1], at[2] + 2];
  sapi.world.setBlock(...mspot, 'api20:machine', { events: true });
  const lamp = engine.ids.blocks['api20:lamp'];
  const lit = await Promise.all([A, B].map((p) => until(p, ([s, id]) => window.game.world.getBlock(s[0], s[1] + 1, s[2]) === id, [mspot, lamp], 20000)));
  const count = sapi.blocks.memory(...mspot).get();
  check('the server\'s tick runs the machine (its memory counts) and both see the lamp it lights', lit.every(Boolean) && count >= 20, `count ${count}`);

  // ---- A key on A: the server answers A only ----
  await play(A);
  await A.keyboard.press('KeyP');
  const pong = await until(A, () => window.__toasts.includes('pong Ada'));
  await new Promise((r) => setTimeout(r, 500));
  const bHeard = (await toasts(B)).filter((t) => t.startsWith('pong'));
  check('a key on A sends a message the server answers to A only', pong && bHeard.length === 0, JSON.stringify({ a: await toasts(A), b: bHeard }));

  // ---- Events name the player ----
  engine.act(idB, { t: 'mode', mode: 'creative' });
  await until(B, () => window.game.player.mode === 'creative');
  await B.evaluate(([s, id]) => window.game.engine.act('local', { t: 'break', hit: { x: s[0], y: s[1], z: s[2], id, normal: [0, 1, 0] } }), [spot, ids.server]);
  const told = await until(B, () => window.__toasts.includes('Bo broke a beacon'));
  check('B breaks the beacon: the server-side handler\'s toast goes to B and names B', told && engine.world.getBlock(...spot) === 0
    && !(await toasts(A)).some((t) => t.includes('broke')), JSON.stringify(await toasts(B)));

  // ---- Messages and the panel ----
  const answers = await Promise.all([A, B].map((p) => p.evaluate(() => window.__api20.heard.find(([n]) => n === 'answer')?.[1]?.you)));
  check('each game\'s mod asked the server and got its own answer', answers[0] === 'Ada' && answers[1] === 'Bo', JSON.stringify(answers));
  await play(B);
  // Panels show while playing, from the next frame on: wait for it rather than look at once.
  const panels = await Promise.all([A, B].map((p) => until(p, () => {
    const el = document.querySelector('#mod-panels .mod-panel[data-mod="api20"]');
    return !!el && el.getClientRects().length > 0 && el.querySelector('.mod-text')?.textContent === 'API 2.0';
  }, null, 5000)));
  check('the panel shows on each player\'s own screen', panels.every(Boolean), JSON.stringify(panels));
  await shot(A, 'modsonline-a.png', ' (A, with the mod\'s panel and lamp)');
  check('no page errors', errors.every((e) => e.length === 0), JSON.stringify(errors).slice(0, 300));
} finally {
  await close().catch(() => {});
  await server.stop();
}
summary();

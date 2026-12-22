// Invite friends in the desktop app (multiplayer step 2). Run by hand, one at a time:
//   xvfb-run -a node tests/e2e/invite-friends.electron.mjs
// It opens a world in the desktop app, presses Invite friends, makes an invite, joins with it from
// a browser page, sees the friend arrive, lets the friend change the world, then stops inviting
// and checks the world reopened in single-player with the friend's change. The game runs the test mod
// tests/mods/api20 (mod API 2.0, both sides) and api20_client: the server runs api20 too, the friend
// joins with api20, and the mod's block has the same id everywhere and its halves talk.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startPages, check, summary, shot } from './lib.mjs';
import { addresses } from '../../src/server/ways.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { _electron: electron } = require('playwright');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-invite-'));
const MODS = path.join(ROOT, 'tests', 'mods');
const modEntry = (id, name, entrypoints) => ({ id, name, version: '1.0.0', path: path.join(MODS, id), entrypoints });
const manifest = path.join(dir, 'mods.json');
fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [
  modEntry('api20', 'API 2.0 test', { content: 'content.json', main: 'main.js' }),
  modEntry('api20_client', 'API 2.0 client test', { main: 'main.js' }),
] }));
const app = await electron.launch({
  executablePath: path.join(ROOT, 'node_modules', '.bin', 'electron'),
  args: [ROOT, '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--game-dir', dir, '--mods-manifest', manifest],
});
// The friend's page runs api20 as the launcher would give it (served from tests/mods).
const friendMods = `window.blockhavenHost = { mods: [{ id: 'api20', name: 'API 2.0 test', version: '1.0.0', modApi: '^2.0.0', environment: 'both',
  entrypoints: { content: 'content.json', main: 'main.js' }, base: location.origin + '/_mods/api20/' }] };`;
let closeFriend = async () => {};
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const until = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.goto('app://game/index.html?seed=5');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  const btnOk = await page.evaluate(() => { const b = document.getElementById('invite-friends'); return !b.hidden && !b.disabled; });
  check('the pause menu has Invite friends, ready to press (with mods)', btnOk);
  const solo = await page.evaluate(() => ({ ...globalThis.__api20, client: globalThis.__api20Client }));
  check('in single-player the test mods run (api20 on both sides, api20_client)', solo.beacon > 0 && solo.client?.side === 'client', JSON.stringify(solo));

  await page.click('#invite-friends');
  const hosting = await until(page, () => window.game?.ready && window.game.remote && !document.getElementById('invite-panel').hidden, null, 120000);
  check('pressing it reopens the world on its own server, with the panel open', hosting);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#if-ways .if-way')].map((r) => r.textContent));
  const mine = addresses().filter((a) => a.kind === 'wifi');
  const wifiShown = mine.length ? mine.every((a) => rows.some((r) => r.startsWith('Home wifi') && r.includes(a.host) && r.includes('✓')))
    : rows.some((r) => r.startsWith('Home wifi') && r.includes('✗'));
  check('the panel shows the home wifi address (or why there is none)', wifiShown, JSON.stringify(rows));

  await page.fill('#if-name', 'Friend');
  await page.click('#if-invite');
  const made = await until(page, () => /^bh-invite:/.test(document.getElementById('if-text').value));
  const invite = await page.evaluate(() => document.getElementById('if-text').value);
  check('Make an invite gives invite text', made);

  // The friend: a browser page (the invite's addresses; this computer, here).
  const port = await page.evaluate(() => window.blockhavenHost.hosting.status().port);
  const started = await startPages([`?join=${encodeURIComponent(`ws://127.0.0.1:${port}`)}&invite=${encodeURIComponent(invite)}&name=Whoever`], { modsDir: MODS, init: friendMods });
  closeFriend = started.close;
  const F = started.pages[0].page;
  const fName = await F.evaluate(() => window.game.remote.name);
  check('a friend joins with the invite, under the invite\'s name', fName === 'Friend', fName);
  const hostSees = await until(page, () => [...document.querySelectorAll('#chat .chat-line')].some((l) => l.textContent === 'Friend joined')
    && [...document.querySelectorAll('#if-online div')].some((d) => d.textContent === 'Friend'));
  check('the host sees "Friend joined" and Friend in the panel', hostSees);
  // The mod online: the same block id on the host's game and the friend's (the world's table), and
  // its server half answers the friend's client half and tells the host Friend joined.
  const ids = [await page.evaluate(() => globalThis.__api20?.beacon), await F.evaluate(() => globalThis.__api20?.beacon)];
  check('the mod\'s block has the same id on the host\'s game and the friend\'s', ids[0] > 0 && ids[0] === ids[1] && ids[0] === solo.beacon, JSON.stringify(ids));
  const answered = await until(F, () => globalThis.__api20?.heard.some(([n, d]) => n === 'answer' && d.you === 'Friend' && d.echo === 'hi'));
  check('the friend\'s mod asks the server\'s half and gets an answer', answered, JSON.stringify(await F.evaluate(() => globalThis.__api20)));
  const hostHeard = await until(page, () => globalThis.__api20?.heard.some(([n, d]) => n === 'joined' && d === 'Friend'));
  check('the host\'s mod hears from the server that Friend joined', hostHeard);
  await shot(page, 'invite-friends-panel.png', ' (the host\'s panel with a friend playing)');

  // The friend changes the world: the host makes them Creative, and they break the block under them.
  await page.evaluate(() => window.game.remote.chat('/mode Friend creative'));
  await until(F, () => window.game.player.mode === 'creative');
  const spot = await F.evaluate(() => {
    const { player, world } = window.game;
    const x = Math.floor(player.pos[0]) + 1, z = Math.floor(player.pos[2]);
    let y = Math.floor(player.pos[1] + 2);
    while (y > 0 && world.getBlock(x, y, z) === 0) y--;
    window.game.engine.act('local', { t: 'break', hit: { x, y, z, id: world.getBlock(x, y, z), normal: [0, 1, 0] } });
    return [x, y, z];
  });
  const broke = await until(page, (s) => window.game.world.getBlock(...s) === 0, spot);
  check('the friend\'s change reaches the host', broke, JSON.stringify(spot));

  // Stop inviting: the friend is told, the host is back in single-player with the change.
  await page.click('#if-stop');
  const back = await until(page, () => window.game?.ready && !window.game.remote && /world=seed-5/.test(location.search), null, 120000);
  check('Stop inviting reopens the world in single-player', back);
  // The chunk is made (its terrain had a block there) and the friend's edit is applied to it.
  const kept = back && await until(page, (s) => Boolean(window.game.world.getChunk(s[0] >> 4, s[2] >> 4)) && window.game.world.getBlock(...s) === 0
    && window.game.world.mods.get(`${s[0] >> 4},${s[2] >> 4}`)?.size > 0, spot);
  check('the world kept the friend\'s change', kept);
  const told = await until(F, () => !document.getElementById('closed').hidden && /host stopped/.test(document.getElementById('closed-reason').textContent));
  check('the friend is told "The host stopped the server"', told);

  // The host's own game loses its connection (a drop, not Stop inviting): the server stops with it,
  // so nobody plays on a world without its host and the world is never written by two at once.
  await page.click('#invite-friends');
  const again = await until(page, () => window.game?.ready && window.game.remote && window.blockhavenHost.hosting.status().running, null, 120000);
  check('Invite friends works a second time', again);
  await page.evaluate(() => window.game.remote.conn.close());
  const stopped = await until(page, () => !window.blockhavenHost.hosting.status().running && !document.getElementById('closed').hidden, null, 20000);
  check('when the host\'s game drops, its server stops too', stopped,
    JSON.stringify(await page.evaluate(() => window.blockhavenHost.hosting.status())));
  check('no page errors in the desktop app', errors.length === 0, JSON.stringify(errors).slice(0, 300));
} finally {
  await closeFriend().catch(() => {});
  await app.close().catch(() => {});
}
summary();

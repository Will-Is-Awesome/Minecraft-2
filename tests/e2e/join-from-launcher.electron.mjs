// Started by the launcher's Servers page (multiplayer step 5). Run by hand, one at a time:
//   xvfb-run -a node tests/e2e/join-from-launcher.electron.mjs
// A server that plays another game version refuses the game; started by a launcher that named its
// folder, the game offers "Restart with this server's setup", leaves the launcher its note and
// quits. Started without one, it says where that is done instead. (The game joining a server it
// fits, started by the real launcher, is the launcher's test/servers.electron.mjs.)
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, summary } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { _electron: electron } = require('playwright');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise((r) => setTimeout(r, 200)); } };
const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); }); });

const server = fork(path.join(ROOT, 'src/server/main.mjs'), ['--world', path.join(tmp('bh-jfl-world-'), 'world'), '--port', String(port), '--type', 'flat', '--no-upnp', '--no-announce', '--game-version', '9.9.9'],
  { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
const said = [];
server.on('message', (m) => said.push(m));
const ready = await until(() => said.find((m) => m.type === 'ready'));
server.send({ type: 'invite', name: null, days: 1 });
const invite = (await until(() => said.find((m) => m.type === 'invite')))?.text;
check('a server on another game version runs and made an invite', Boolean(ready && invite));

const launch = (extra) => electron.launch({
  executablePath: path.join(ROOT, 'node_modules', '.bin', 'electron'),
  args: [ROOT, '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--game-dir', tmp('bh-jfl-game-'), '--player-name', 'Tester',
    `--server-address=localhost:${port}`, `--server-fingerprint=${ready.fingerprint}`, `--server-invite=${invite}`, ...extra],
});
try {
  // Without a launcher that can be asked.
  let app = await launch([]);
  let page = await app.firstWindow();
  await page.waitForSelector('#closed:not([hidden])', { timeout: 60000 });
  let seen = await page.evaluate(() => ({ reason: document.getElementById('closed-reason').textContent, help: document.getElementById('closed-help').textContent, helpHidden: document.getElementById('closed-help').hidden, button: !document.getElementById('closed-restart').hidden }));
  check('the game went straight to the server and shows why it was refused', /This server plays Blockhaven 9\.9\.9/.test(seen.reason), seen.reason);
  check('with no launcher to ask, it says where the right setup comes from, and offers no button', !seen.helpHidden && /Servers page/.test(seen.help) && !seen.button, seen.help);
  await app.close();

  // Started by a launcher that named its folder.
  const launcherDir = tmp('bh-jfl-launcher-');
  app = await launch([`--launcher-dir=${launcherDir}`]);
  const gone = new Promise((resolve) => app.process().on('exit', resolve));
  page = await app.firstWindow();
  await page.waitForSelector('#closed:not([hidden])', { timeout: 60000 });
  seen = await page.evaluate(() => ({ button: !document.getElementById('closed-restart').hidden, text: document.getElementById('closed-restart').textContent, help: document.getElementById('closed-help').textContent }));
  check('started by the launcher, it offers to restart with the server\'s setup', seen.button && /Restart with this server's setup/.test(seen.text) && /if the launcher is not open, open it/.test(seen.help), seen.help);
  await page.screenshot({ path: path.join(os.tmpdir(), 'join-refused.png') }).catch(() => {});
  await page.click('#closed-restart').catch(() => {});
  const file = path.join(launcherDir, 'join-request.json');
  const note = await until(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }, 10000);
  check('pressing it leaves the launcher a note naming the server, where it is and the invite',
    Boolean(note) && note.fingerprint === ready.fingerprint && note.address === `localhost:${port}` && note.invite === invite && Math.abs(Date.now() - note.at) < 60000, JSON.stringify(note));
  check('and the game quits, so the launcher can start it again', Boolean(await Promise.race([gone.then(() => true), new Promise((r) => setTimeout(() => r(false), 15000))])));
  await app.close().catch(() => {});
} finally {
  server.send({ type: 'stop' });
  await new Promise((r) => { server.on('exit', r); setTimeout(() => { server.kill(); r(); }, 5000); });
}
summary();

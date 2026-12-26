// Shared helpers for the end-to-end tests: a static server for the repo, a
// software-rendered Chromium, and pass/fail bookkeeping.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

function serve(modsDir) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let base = ROOT;
    if (modsDir && p.startsWith('/_mods/')) { base = modsDir; p = p.slice('/_mods'.length); }
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(base, path.normalize(p));
    if (!f.startsWith(base)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      res.end(d);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Opens the game and waits until it is ready. `host` becomes window.blockhavenHost;
// it may be a function of the server's base URL (mods need absolute URLs).
// `modsDir` (a mods/ folder) is served at /_mods/ for hosts that load mods.
// `init` is a script (function or source) run in the page before the game loads.
// `title: true` stops at the title screen (no world is loaded; query should have no ?seed).
// `logs` collects every console message as { type, text }.
export async function startGame({ query = '?seed=e2e', host = null, viewport = { width: 960, height: 600 }, modsDir = null, init = null, title = false, scale = 1 } = {}) {
  const { chromium } = require('playwright');
  const server = await serve(modsDir);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const close = async () => { await browser.close(); server.close(); };
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
    const errors = [], logs = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      logs.push({ type: m.type(), text: m.text() });
      if (m.type() === 'error') errors.push(m.text());
    });
    if (init) await page.addInitScript(init);
    if (host) await page.addInitScript((h) => { window.blockhavenHost = h; }, typeof host === 'function' ? host(base) : host);
    await page.goto(base + query);
    if (title) { await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 }); return { page, errors, logs, base, close }; }
    await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
    return { page, errors, logs, base, close };
  } catch (e) { await close(); throw e; }
}

/**
 * Several games in one browser, each in its own context (its own storage, so its own identity),
 * opened at base + each query, and ready. Returns { pages: [{ page, errors }], base, close }.
 * modsDir: a mods folder served at /_mods/; init: a script run before each page (window.blockhavenHost),
 * or a list with one script per page.
 */
export async function startPages(queries, { viewport = { width: 960, height: 600 }, ready = true, modsDir = null, init = null } = {}) {
  const { chromium } = require('playwright');
  const server = await serve(modsDir);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const close = async () => { await browser.close(); server.close(); };
  try {
    const pages = [];
    for (const [i, q] of queries.entries()) {
      const page = await (await browser.newContext({ viewport })).newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      const script = Array.isArray(init) ? init[i] : init;
      if (script) await page.addInitScript(script);
      await page.goto(base + q);
      pages.push({ page, errors });
    }
    if (ready) for (const { page } of pages) await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
    return { pages, base, close };
  } catch (e) { await close(); throw e; }
}

/**
 * A Blockhaven server in this process on a new world folder (src/server/main.mjs). Returns the
 * running server ({ port, host, stop }) with its folder, its url and invite(name). mods: a launcher
 * mods manifest the server runs.
 */
export async function startServer({ seed = 5, gen = { type: 'flat' }, view = 4, mods = null } = {}) {
  const os = await import('node:os');
  const { start } = await import('../../src/server/main.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-e2e-server-'));
  const server = await start({ world: dir, port: 0, seed, gen, view, mods, onLog: () => {}, addresses: (port) => [`127.0.0.1:${port}`] });
  return { ...server, dir, url: `ws://127.0.0.1:${server.port}`, invite: (name) => server.host.makeInvite({ name }) };
}

let pass = 0, fail = 0;
const failed = [];
export function check(name, ok, info = '') {
  if (ok) pass++; else { fail++; failed.push(name); }
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`);
}

export function summary() {
  console.log(`${pass} passed, ${fail} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
  process.exit(fail ? 1 : 0);
}

/** Where screenshots go: the BLOCKHAVEN_SHOTS folder, or null (then no screenshot is written). */
export const SHOTS = process.env.BLOCKHAVEN_SHOTS || null;

/** Screenshot `page` as `name` in SHOTS and say where; does nothing when BLOCKHAVEN_SHOTS is unset. */
export async function shot(page, name, note = '') {
  if (!SHOTS) return null;
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file });
  console.log(`  screenshot: ${file}${note}`);
  return file;
}

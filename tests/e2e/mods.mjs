// Game 2.6 runs mods made for mod API 2.0 only: the published Haven Unbound files (made for 1.x)
// are each refused with the reason, and the game still starts. As the launcher passes them:
// BLOCKHAVEN_MODS_REPO=/path/to/repository node tests/e2e/mods.mjs  (each published 1.0.0 file,
//   <repository>/mods/<id>/<id>-1.0.0.bhmod, is unpacked into a temporary folder)
// BLOCKHAVEN_MODS=/path/to/mods node tests/e2e/mods.mjs  (folders of mods made for 1.x, such as
//   the 2.1.x sources from Blockhaven-Mods' history)
// The Haven Unbound 3.x mods (mod API 2.0) are tested by mods2.mjs and mods2online.mjs.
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

const man = Object.fromEntries(fs.readdirSync(MODS).sort()
  .filter((id) => fs.existsSync(path.join(MODS, id, 'blockhaven.mod.json')))
  .map((id) => [id, JSON.parse(fs.readFileSync(path.join(MODS, id, 'blockhaven.mod.json'), 'utf8'))]));
const ids = Object.keys(man);
check('there are mods to try', ids.length > 0, MODS);
const hostFor = (base) => ({
  mods: ids.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, base: `${base}_mods/${id}/`, entrypoints: man[id].entrypoints })),
  playerName: 'Tester',
});
const g = await startGame({ query: '?seed=e2e', host: hostFor, modsDir: path.resolve(MODS) });
try {
  const loaded = await g.page.evaluate(async () => (await import('/src/modding.js')).loadedMods.map((m) => ({ id: m.id, ok: m.ok, error: m.error })));
  const wrong = loaded.filter((m) => m.ok || m.error !== `Made for mod API ${man[m.id].modApi}; this game runs mods made for mod API 2.0`);
  check(`each of the ${ids.length} mods is refused with the reason`, loaded.length === ids.length && wrong.length === 0, JSON.stringify(wrong.slice(0, 3)));
  const info = await g.page.evaluate(() => document.getElementById('mods-info')?.textContent);
  check('the game says none loaded', info?.startsWith(`0 mods loaded · ${ids.length} failed`), info);
  const ready = await g.page.evaluate(() => Boolean(window.game?.ready));
  check('the game starts without them', ready);
  const stray = g.errors.filter((e) => !/^Mod \w+ not loaded: Made for mod API/.test(e));
  check('no page errors but the refusals', stray.length === 0, stray.slice(0, 3).join(' | '));
} finally {
  await g.close();
}
summary();

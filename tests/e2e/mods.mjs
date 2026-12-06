// Loads the Blockhaven mods the way the launcher does and checks them.
// BLOCKHAVEN_MODS=/path/to/mods node tests/e2e/mods.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, check, summary } from './lib.mjs';

const MODS = process.env.BLOCKHAVEN_MODS;
if (!MODS) { console.log('BLOCKHAVEN_MODS is not set; skipping the mods check'); process.exit(0); }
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
  mods: order.map((id) => ({ id, name: man[id].name, version: man[id].version, base: `${base}_mods/${id}/`, entrypoints: man[id].entrypoints })),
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
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 4).join(' | '));
} finally { await g.close(); }
// A test mod asks api.world.biome() (and chunkGenerated's c.biome()) in Single Biome worlds.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-probe-'));
  fs.mkdirSync(path.join(dir, 'probe'));
  fs.writeFileSync(path.join(dir, 'probe', 'main.js'),
    `export default function (api) {
  window.__probe = { fromChunk: new Set(), at: (x, z) => api.world.biome(x, z) };
  api.events.on('chunkGenerated', (c) => window.__probe.fromChunk.add(c.biome(c.x0 + 8, c.z0 + 8)));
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
      check(`Single Biome ${key}: no page errors`, pg.errors.length === 0, pg.errors.slice(0, 3).join(' | '));
    } finally { await pg.close(); }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

summary();

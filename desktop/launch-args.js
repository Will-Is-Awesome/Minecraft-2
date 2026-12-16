// Command-line arguments passed by the Block Haven launcher (see docs/launcher.md).
// All are optional: started without them, the game behaves as a normal desktop app.
const fs = require('fs');
const path = require('path');

const VALUE_FLAGS = ['game-version', 'game-dir', 'player-name', 'width', 'height', 'max-memory', 'mods-manifest', 'launcher-dir', 'server-address', 'server-fingerprint', 'server-invite'];
const BOOL_FLAGS = ['fullscreen', 'safe-mode'];

function parseLaunchArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) continue;
    const [, name, inline] = m;
    if (BOOL_FLAGS.includes(name)) out[name] = true;
    else if (VALUE_FLAGS.includes(name)) {
      const v = inline !== undefined ? inline : argv[i + 1];
      if (v === undefined) continue;
      out[name] = v;
      if (inline === undefined) i++;
    }
  }
  const int = (v, min, max) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
  };
  return {
    server: serverOf(out),
    gameVersion: out['game-version'] || null,
    gameDir: out['game-dir'] ? path.resolve(out['game-dir']) : null,
    // The launcher's own data folder (multiplayer: one identity key per launcher). Launchers
    // before step 5 of multiplayer don't pass it.
    launcherDir: out['launcher-dir'] ? path.resolve(out['launcher-dir']) : null,
    playerName: out['player-name'] ? String(out['player-name']).slice(0, 32) : null,
    width: int(out.width, 320, 16384),
    height: int(out.height, 240, 16384),
    maxMemoryMb: int(out['max-memory'], 512, 65536),
    modsManifest: out['mods-manifest'] ? path.resolve(out['mods-manifest']) : null,
    fullscreen: !!out.fullscreen,
    safeMode: !!out['safe-mode'],
  };
}

// The server the launcher wants the game to open on (its Servers page): { address, fingerprint,
// invite } or null. The address is host:port and nothing else, since it becomes part of a URL.
function serverOf(out) {
  const address = String(out['server-address'] || '').replace(/^ws:\/\//, '');
  const fingerprint = String(out['server-fingerprint'] || '');
  if (!/^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):\d{1,5}$/.test(address) || !/^bh-[a-z2-7]{26}$/.test(fingerprint)) return null;
  const invite = String(out['server-invite'] || '');
  return { address, fingerprint, invite: /^bh-invite:[A-Za-z0-9_-]+$/.test(invite) ? invite : null };
}

/** The page query that makes the game join launch.server (src/client/joining.js reads it), or ''. */
function joinQueryFor(launch) {
  if (!launch.server) return '';
  const q = new URLSearchParams({ join: `ws://${launch.server.address}`, fp: launch.server.fingerprint });
  if (launch.server.invite) q.set('invite', launch.server.invite);
  if (launch.playerName) q.set('name', launch.playerName);
  return `?${q}`;
}

// What a mod folder's blockhaven.mod.json says about where it runs: its mod API range (or null)
// and its environment ('client': only on players' games, 'server': only on servers, else 'both').
// Launchers 0.5 and 0.6 leave these out of the manifest, so the game reads them from the mod itself.
const ENVIRONMENTS = ['client', 'server', 'both'];
function readManifestFields(dir) {
  let man = {};
  try { man = JSON.parse(fs.readFileSync(path.join(dir, 'blockhaven.mod.json'), 'utf8')) || {}; } catch { /* none readable */ }
  const v = man.modApi;
  return {
    modApi: typeof v === 'string' && v.length <= 64 ? v : null,
    environment: ENVIRONMENTS.includes(man.environment) ? man.environment : 'both',
  };
}

// Read the launcher's resolved mod list. Only folder mods are loaded (the
// launcher unpacks .bhmod archives before launch).
function readModsManifest(file) {
  if (!file) return { mods: [], errors: [] };
  const errors = [];
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { mods: [], errors: [`Could not read mods manifest: ${e.message}`] };
  }
  if (data.schemaVersion !== 1 || !Array.isArray(data.mods)) return { mods: [], errors: ['Unsupported mods manifest'] };
  const mods = [];
  const seen = new Set();
  for (const m of data.mods) {
    if (!m || !/^[a-z][a-z0-9_]{1,63}$/.test(m.id) || seen.has(m.id)) { errors.push(`Skipped invalid mod entry ${JSON.stringify(m && m.id)}`); continue; }
    const dir = m.path && path.resolve(m.path);
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { errors.push(`Mod ${m.id}: folder not found (${m.path})`); continue; }
    seen.add(m.id);
    mods.push({ id: m.id, name: String(m.name || m.id), version: String(m.version || '0.0.0'), dir, entrypoints: m.entrypoints && typeof m.entrypoints === 'object' ? m.entrypoints : {}, ...readManifestFields(dir) });
  }
  return { mods, errors };
}

module.exports = { parseLaunchArgs, readModsManifest, joinQueryFor };

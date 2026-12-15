// The world tool (multiplayer step 5): brings a single-player world to a server, and takes a
// server's world back out as a single-player world. The Server app runs it from the installed game.
//
//   node src/server/worldtool.mjs import --from <2.5 world file | world folder> --to <new folder>
//   node src/server/worldtool.mjs export --from <server world folder> --to <new folder> [--player <id or name>]
//
// import: a 2.5 world file is converted, a world folder is copied (without a server.json: the new
// server has its own key, players and invites). export: the chosen player's record becomes the
// single-player player ('host'); without --player the server's host stays it. Everyone's record
// stays in the world. Both print one line of JSON: { ok: true, name, seed, players, ... } or
// { ok: false, error }, exit 1 on a refusal, never write into --from, and refuse a --to that is
// not empty.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { split, HOST } from '../save/format3.js';
import { readFolder, writeFolder, readServerFile } from './folder.js';

const refuse = (error) => ({ ok: false, error });

/** Why `to` cannot take a world (or null): it must be empty or not there, and not inside `from`. */
function badTarget(from, to) {
  if (typeof to !== 'string' || !to) return 'Say where the world goes (--to <folder>).';
  const a = path.resolve(from), b = path.resolve(to);
  if (b === a || b.startsWith(a + path.sep)) return 'The new folder cannot be inside the world it is copied from.';
  try { if (fs.readdirSync(b).length) return 'That folder is not empty.'; } catch (e) { if (e.code !== 'ENOENT') return `That folder cannot be used: ${e.message}`; }
  return null;
}

/** The parts at `from`: a world folder's, or a 2.5 world file's converted. { parts, old } or { error }. */
function readWorld(from) {
  if (typeof from !== 'string' || !from) return { error: 'Say which world (--from <file or folder>).' };
  let stat;
  try { stat = fs.statSync(from); } catch { return { error: `There is nothing at ${from}.` }; }
  if (stat.isDirectory()) {
    let parts;
    try { parts = readFolder(from); } catch (e) { return { error: `That is not a Blockhaven world: ${e.message}` }; }
    if (!parts) return { error: 'There is no Blockhaven world in that folder.' };
    if (!Number.isFinite(parts.world?.seed)) return { error: 'That is not a Blockhaven world.' };
    return { parts, old: false };
  }
  let save;
  try { save = JSON.parse(fs.readFileSync(from, 'utf8')); } catch { return { error: 'That file is not a Blockhaven world.' }; }
  if (!save || typeof save !== 'object' || !Number.isFinite(save.seed)) return { error: 'That file is not a Blockhaven world.' };
  return { parts: split(save), old: true };
}

const nameOf = (from, parts) => parts.world.name || path.basename(path.resolve(from)).replace(/\.json$/i, '');

/**
 * Bring a world in. fromOldFile: it was a 2.5 world file, which does not hold what mods kept in the
 * installation it was played in (opening it once in the 2.6 game moves that into the world).
 */
export function importWorld({ from, to } = {}) {
  const r = readWorld(from);
  if (r.error) return refuse(r.error);
  const bad = badTarget(from, to);
  if (bad) return refuse(bad);
  try { writeFolder(to, r.parts); } catch (e) { return refuse(`The world could not be written: ${e.message}`); }
  return { ok: true, name: nameOf(from, r.parts), seed: r.parts.world.seed, players: Object.keys(r.parts.players).length, fromOldFile: r.old };
}

/** Take a server's world out as a single-player world. as: the name of the player who plays it, or null for the host. */
export function exportWorld({ from, to, player = null } = {}) {
  const r = readWorld(from);
  if (r.error) return refuse(r.error);
  if (r.old) return refuse('That is a world file, not a server\'s world folder.');
  const bad = badTarget(from, to);
  if (bad) return refuse(bad);
  const parts = r.parts;
  let as = null;
  if (player !== null && player !== undefined && player !== HOST) {
    let known = {};
    try { known = readServerFile(from)?.players || {}; } catch { /* no server.json: ids only */ }
    const want = String(player).toLowerCase();
    const id = Object.hasOwn(parts.players, player) ? player : Object.keys(known).find((k) => String(known[k]?.name).toLowerCase() === want);
    if (!id || !parts.players[id]) return refuse(`Nobody called ${player} has played in that world.`);
    as = known[id]?.name ?? id;
    parts.players = { ...parts.players, [HOST]: parts.players[id] };
  }
  try { writeFolder(to, parts); } catch (e) { return refuse(`The world could not be written: ${e.message}`); }
  return { ok: true, name: nameOf(from, parts), seed: parts.world.seed, players: Object.keys(parts.players).length, as };
}

function main(argv) {
  const [verb, ...rest] = argv;
  const o = {};
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--from') o.from = rest[++i];
    else if (rest[i] === '--to') o.to = rest[++i];
    else if (rest[i] === '--player') o.player = rest[++i];
  }
  let r;
  try {
    r = verb === 'import' ? importWorld(o) : verb === 'export' ? exportWorld(o) : refuse('Say import or export.');
  } catch (e) { r = refuse(String(e?.message || e)); }
  console.log(JSON.stringify(r));
  process.exitCode = r.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

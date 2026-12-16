// A world folder on disk (format 3; see src/save/format3.js):
//   world.json, players/<id>.json, regions/r.<rx>.<rz>.json
// Each file is written to <file>.tmp and renamed over the old one, so a crash mid-write leaves the
// last whole file. Synchronous: the desktop app's save IPC is synchronous, and a server saves from
// its own process.
import fs from 'node:fs';
import path from 'node:path';
import { split } from '../save/format3.js';

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
};
function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
const regionFile = (key) => `r.${key.replace(',', '.')}.json`;
const REGION_FILE = /^r\.(-?\d+)\.(-?\d+)\.json$/;
const PLAYER_FILE = /^([A-Za-z0-9_-]{1,64})\.json$/;

/** The parts in a world folder, or null when it has no world.json. */
export function readFolder(dir) {
  const world = readJson(path.join(dir, 'world.json'));
  if (world === undefined) return null;
  const players = {}, regions = {};
  const list = (sub) => { try { return fs.readdirSync(path.join(dir, sub)); } catch { return []; } };
  for (const f of list('players')) {
    const m = PLAYER_FILE.exec(f);
    if (m) players[m[1]] = readJson(path.join(dir, 'players', f));
  }
  for (const f of list('regions')) {
    const m = REGION_FILE.exec(f);
    if (m) regions[`${m[1]},${m[2]}`] = readJson(path.join(dir, 'regions', f));
  }
  return { world, players, regions };
}

/** Write parts into a folder. Players and regions not in parts are left as they are. */
export function writeFolder(dir, parts) {
  fs.mkdirSync(path.join(dir, 'players'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'regions'), { recursive: true });
  for (const [key, chunks] of Object.entries(parts.regions || {})) writeJson(path.join(dir, 'regions', regionFile(key)), chunks);
  for (const [id, rec] of Object.entries(parts.players || {})) {
    if (!PLAYER_FILE.test(`${id}.json`)) throw new Error(`Bad player id ${id}`);
    writeJson(path.join(dir, 'players', `${id}.json`), rec);
  }
  // world.json last: a folder with it is a whole world.
  writeJson(path.join(dir, 'world.json'), parts.world);
}

/** Make a world folder from a 2.5 world file (format 2). The file is only read. */
export function convertFile(file, dir) {
  writeFolder(dir, split(JSON.parse(fs.readFileSync(file, 'utf8'))));
}

/** One player's record in a folder, or undefined. */
export function readPlayer(dir, id) {
  if (!PLAYER_FILE.test(`${id}.json`)) return undefined;
  return readJson(path.join(dir, 'players', `${id}.json`));
}

/** Write one player's record (a player who left). */
export function writePlayer(dir, id, record) {
  if (!PLAYER_FILE.test(`${id}.json`)) throw new Error(`Bad player id ${id}`);
  fs.mkdirSync(path.join(dir, 'players'), { recursive: true });
  writeJson(path.join(dir, 'players', `${id}.json`), record);
}

/** server.json: the server's players, invites and key pair (see src/server/host.js), or undefined. */
export const readServerFile = (dir) => readJson(path.join(dir, 'server.json'));
export function writeServerFile(dir, value) {
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, 'server.json'), value);
}

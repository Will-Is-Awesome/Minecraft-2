// Saved worlds. A short list of worlds (names, modes, when they were last played) lives in
// localStorage. Each world's save lives in its own file in the desktop app (see
// desktop/main.js), which has no size limit, or in localStorage in a browser.

// Game 2.5 changed the world format, so it keeps its worlds under keys of its own and never
// writes to the ones game 2.4 and earlier use (OLD_LIST_KEY is only ever read).
import { normalizeGen } from './gensettings.js';
import { SURFACE_BIOME_KEYS } from './biomes.js';

const LIST_KEY = 'blockhaven-worlds-v2';
const CURRENT_KEY = 'blockhaven-current-world-v2';
const SAVE_PREFIX = 'blockhaven-world2:';
const OLD_LIST_KEY = 'blockhaven-worlds';
const MOD_STORE_PREFIX = 'blockhaven-mod-store2:';
export const FORMAT = 2;

/** Where mods keep their data for a world (see modding.js). */
export const modStoreKey = (id) => `${MOD_STORE_PREFIX}${id}`;
/**
 * What mods kept for a 2.5 world in localStorage ({ <modId>: data }), or null. Game 2.6 keeps it in
 * the world (engine.modData); a world without any takes this once, and forgetOldModStore removes it
 * after the next save.
 */
export function takeOldModStore(id) {
  try {
    const store = JSON.parse(localStorage.getItem(modStoreKey(id)));
    return store && typeof store.mods === 'object' && store.mods ? store.mods : null;
  } catch { return null; }
}
export function forgetOldModStore(id) { try { localStorage.removeItem(modStoreKey(id)); } catch { /* none */ } }

export const DEFAULT_NAME = 'New World';
export const DIFFICULTY_LABELS = { peaceful: 'Peaceful', easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const MAX_NAME = 40;
const ID_RE = /^[a-z0-9-]{1,40}$/;

const files = (typeof window !== 'undefined' && window.blockhavenHost?.worldFiles) || null;
/** True when saves go to files (the desktop app), false for browser storage. */
export const savesToFiles = Boolean(files);
// The desktop app keeps each world as a folder of parts (format 3, src/save/format3.js).
export const savesToFolders = Boolean(files && files.writeParts);

function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

/** A tidy world name: one line, trimmed, not too long. */
export function cleanName(name, fallback = DEFAULT_NAME) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return n || fallback;
}

const validEntry = (w) => w && typeof w === 'object' && ID_RE.test(w.id) && typeof w.name === 'string';

function readList() {
  const list = readJSON(LIST_KEY, []);
  if (!Array.isArray(list)) return [];
  return list.filter(validEntry).map((w) => ({ ...w, format: FORMAT, gen: w.gen && typeof w.gen === 'object' ? w.gen : normalizeGen(null, SURFACE_BIOME_KEYS) }));
}

/** Worlds made by game 2.4 or earlier, for showing greyed out. Read-only; 2.5 can't open them. */
export function listOldWorlds() {
  const list = readJSON(OLD_LIST_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((w) => w && typeof w === 'object' && typeof w.name === 'string')
    .map((w) => ({ name: w.name, lastPlayed: typeof w.lastPlayed === 'number' ? w.lastPlayed : null }))
    .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0));
}
function writeList(list) {
  localStorage.setItem(LIST_KEY, JSON.stringify(list));
}

/** Every world, most recently played first. */
export function listWorlds() {
  return readList().sort((a, b) => (b.lastPlayed || b.created || 0) - (a.lastPlayed || a.created || 0));
}

export function getWorld(id) {
  return readList().find((w) => w.id === id) || null;
}

export function currentWorldId() {
  return localStorage.getItem(CURRENT_KEY);
}
export function setCurrentWorld(id) {
  localStorage.setItem(CURRENT_KEY, id);
}

/** "New World", or "New World (2)" etc. if that name is taken. */
export function uniqueName(base = DEFAULT_NAME) {
  const taken = new Set(readList().map((w) => w.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const n = `${base.slice(0, MAX_NAME - 5)} (${i})`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Adds a world to the list (its save is written once it's played) and returns it.
 * seed: a number, some text (hashed when the world loads) or null for a random one.
 */
export function createWorld({ id = newId(), name, mode = 'survival', difficulty = 'normal', seed = null, gen = null } = {}) {
  const entry = {
    id,
    name: cleanName(name, uniqueName()),
    mode: mode === 'creative' ? 'creative' : 'survival',
    difficulty,
    seed,
    format: FORMAT,
    gen: normalizeGen(gen, SURFACE_BIOME_KEYS),
    created: Date.now(),
    lastPlayed: 0,
  };
  writeList([...readList().filter((w) => w.id !== id), entry]);
  return entry;
}

/** Changes a world's details in the list (name, mode, difficulty, seed, lastPlayed). */
export function updateWorld(id, change) {
  const list = readList();
  const w = list.find((x) => x.id === id);
  if (!w) return null;
  Object.assign(w, change);
  if ('name' in change) w.name = cleanName(change.name, w.name);
  writeList(list);
  return w;
}

export function renameWorld(id, name) {
  return updateWorld(id, { name });
}

/** Deletes a world and its save for good. */
export function deleteWorld(id) {
  writeList(readList().filter((w) => w.id !== id));
  if (files) files.remove(id);
  else localStorage.removeItem(SAVE_PREFIX + id);
  localStorage.removeItem(modStoreKey(id));
  if (currentWorldId() === id) localStorage.removeItem(CURRENT_KEY);
}

/** The world's save, or null if it hasn't been played yet. */
export function readSave(id) {
  let text = null;
  try {
    text = files ? files.read(id) : localStorage.getItem(SAVE_PREFIX + id);
    return text ? JSON.parse(text) : null;
  } catch (e) {
    console.warn(`Could not read the save of world ${id}`, e);
    return null;
  }
}

/** Writes the world in parts (format 3; desktop only). Throws if it couldn't be saved. */
export function writeParts(id, parts) {
  const err = files.writeParts(id, JSON.stringify(parts));
  if (err) throw new Error(err);
}

/** Writes the world's save. Throws if it couldn't be saved (disk or browser storage full). */
export function writeSave(id, data) {
  const text = JSON.stringify(data);
  if (files) {
    const err = files.write(id, text);
    if (err) throw new Error(err);
  } else {
    localStorage.setItem(SAVE_PREFIX + id, text);
  }
}

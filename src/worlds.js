// Saved worlds. A short list of worlds (names, modes, when they were last played) lives in
// localStorage. Each world's save lives in its own file in the desktop app (see
// desktop/main.js), which has no size limit, or in localStorage in a browser.

const LIST_KEY = 'blockhaven-worlds';
const CURRENT_KEY = 'blockhaven-current-world';
const SAVE_PREFIX = 'blockhaven-world:';
// Before 2.4 there was one world, saved here.
const OLD_SAVE_KEY = 'blockhaven-save-v2';
const OLD_NEW_KEY = 'blockhaven-new';
const OLD_MOD_STORE_KEY = 'blockhaven-mod-store';

/** Where mods keep their data for a world (see modding.js). */
export const modStoreKey = (id) => `${OLD_MOD_STORE_KEY}:${id}`;

export const DEFAULT_NAME = 'New World';
export const DIFFICULTY_LABELS = { peaceful: 'Peaceful', easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const MAX_NAME = 40;
const ID_RE = /^[a-z0-9-]{1,40}$/;

const files = (typeof window !== 'undefined' && window.blockhavenHost?.worldFiles) || null;
/** True when saves go to files (the desktop app), false for browser storage. */
export const savesToFiles = Boolean(files);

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
  return Array.isArray(list) ? list.filter(validEntry) : [];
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
export function createWorld({ id = newId(), name, mode = 'survival', difficulty = 'normal', seed = null } = {}) {
  const entry = {
    id,
    name: cleanName(name, uniqueName()),
    mode: mode === 'creative' ? 'creative' : 'survival',
    difficulty,
    seed,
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

/**
 * Moves the one world from before 2.4 into the list as "My World", with its mods' data.
 * Its old save is only removed once the new one is written.
 */
export function migrate() {
  localStorage.removeItem(OLD_NEW_KEY);
  const old = readJSON(OLD_SAVE_KEY, null);
  if (!old || typeof old !== 'object') return null;
  if (readList().some((w) => w.migrated)) {
    localStorage.removeItem(OLD_SAVE_KEY);
    return null;
  }
  const entry = createWorld({
    name: uniqueName('My World'),
    mode: old.mode,
    difficulty: old.difficulty || 'normal',
    seed: typeof old.seed === 'number' ? old.seed : null,
  });
  try {
    writeSave(entry.id, old);
  } catch (e) {
    // Browser storage may not hold two copies: free the old one first, and put it back if that fails.
    let moved = false;
    if (!files) {
      const raw = localStorage.getItem(OLD_SAVE_KEY);
      localStorage.removeItem(OLD_SAVE_KEY);
      try { localStorage.setItem(SAVE_PREFIX + entry.id, raw); moved = true; } catch { localStorage.setItem(OLD_SAVE_KEY, raw); }
    }
    if (!moved) {
      console.warn('Could not move the old world over', e);
      writeList(readList().filter((w) => w.id !== entry.id));
      return null;
    }
  }
  const store = readJSON(OLD_MOD_STORE_KEY, null);
  if (store && store.seed === old.seed) {
    try { localStorage.setItem(modStoreKey(entry.id), JSON.stringify(store)); } catch { /* storage full */ }
  }
  updateWorld(entry.id, { migrated: true, lastPlayed: Date.now() });
  if (!currentWorldId()) setCurrentWorld(entry.id);
  localStorage.removeItem(OLD_SAVE_KEY);
  localStorage.removeItem(OLD_MOD_STORE_KEY);
  return entry;
}

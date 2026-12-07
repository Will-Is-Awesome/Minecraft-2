// The achievements earned anywhere in this installation, kept outside any world: a file in the
// desktop app's data folder (desktop/achievements-file.js), or localStorage in a browser.
// Entries are only ever added; for an id already there, the earliest date wins.
import { MAX_NAME } from './worlds.js';

export const RECORD_KEY = 'blockhaven-achievements-v1';
const VERSION = 1;

const BAD_KEY = `${RECORD_KEY}-bad`;

/**
 * A store is { read() → string | null, write(text) → void }; write throws when it cannot.
 * Neither store below silently replaces a record it does not understand (not JSON, the wrong
 * shape, a newer version): the desktop file sets it aside as achievements.bad.json, and
 * localStorage keeps it under RECORD_KEY + '-bad'. The host's read gives null for a file that
 * exists but cannot be read, and its write then refuses, so nothing is lost there either.
 */
export function defaultStore() {
  const host = (typeof window !== 'undefined' && window.blockhavenHost?.achievementsFile) || null;
  if (host) {
    return {
      read: () => host.read(),
      write: (text) => { const err = host.write(text); if (err) throw new Error(err); },
    };
  }
  return {
    read: () => globalThis.localStorage.getItem(RECORD_KEY),
    write: (text) => {
      const ls = globalThis.localStorage;
      const old = ls.getItem(RECORD_KEY);
      if (old !== null && earnedOf(old) === null) ls.setItem(BAD_KEY, old);
      ls.setItem(RECORD_KEY, text);
    },
  };
}

const okId = (id) => typeof id === 'string' && id.length > 0 && id !== '__proto__';
const okAt = (at) => typeof at === 'number' && Number.isFinite(at) && at >= 0;

// The earned object of a record this code writes ({ version: 1, earned: { ... } }), else null.
function earnedOf(text) {
  if (typeof text !== 'string' || !text) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== VERSION) return null;
  const earned = data.earned;
  return earned && typeof earned === 'object' && !Array.isArray(earned) ? earned : null;
}

// Records have no prototype, so looking up an id never earned (even 'constructor') gives undefined.
function parse(text) {
  const out = Object.create(null);
  const earned = earnedOf(text);
  if (!earned) return out;
  for (const [id, e] of Object.entries(earned)) {
    if (!okId(id) || !e || typeof e !== 'object') continue;
    if (typeof e.world !== 'string' || !okAt(e.at)) continue;
    out[id] = { world: e.world.slice(0, MAX_NAME), at: e.at };
  }
  return out;
}

/**
 * The stored record, { id: { world, at } } with no prototype; empty when missing, damaged or of
 * a newer version. Never throws.
 */
export function readRecord(store = defaultStore()) {
  try { return parse(store.read()); } catch { return Object.create(null); }
}

let warned = false;

/**
 * Adds entries ([{ id, world, at }]) to the stored record: ids it lacks are added, and for an
 * id it has the earlier date is kept. Writes only when something changed.
 */
export function noteEarned(entries, store = defaultStore()) {
  let record;
  let readable = true;
  try { record = parse(store.read()); } catch { record = Object.create(null); readable = false; }
  let changed = false;
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || !okId(e.id) || typeof e.world !== 'string' || !okAt(e.at)) continue;
    const had = record[e.id];
    if (had && had.at <= e.at) continue;
    record[e.id] = { world: e.world.slice(0, MAX_NAME), at: e.at };
    changed = true;
  }
  if (!changed) return { record, ok: true };
  try {
    // A store that cannot be read is not written over, so what it holds is not lost.
    if (!readable) throw new Error('the achievements record could not be read');
    store.write(JSON.stringify({ version: VERSION, earned: record }));
    return { record, ok: true };
  } catch (err) {
    if (!warned) { warned = true; console.warn('Could not save achievements', err); }
    return { record, ok: false };
  }
}

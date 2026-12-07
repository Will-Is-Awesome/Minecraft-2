// The achievements earned anywhere in this installation, kept outside any world: a file in the
// desktop app's data folder (desktop/achievements-file.js), or localStorage in a browser.
// Entries are only ever added; for an id already there, the earliest date wins.
import { MAX_NAME } from './worlds.js';

export const RECORD_KEY = 'blockhaven-achievements-v1';
const VERSION = 1;

/** The host's achievements file when there is one, else localStorage under RECORD_KEY. */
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
    write: (text) => globalThis.localStorage.setItem(RECORD_KEY, text),
  };
}

const okId = (id) => typeof id === 'string' && id.length > 0 && id !== '__proto__';
const okAt = (at) => typeof at === 'number' && Number.isFinite(at) && at >= 0;

function parse(text) {
  const out = {};
  if (typeof text !== 'string' || !text) return out;
  let data;
  try { data = JSON.parse(text); } catch { return out; }
  const earned = data && typeof data === 'object' ? data.earned : null;
  if (!earned || typeof earned !== 'object' || Array.isArray(earned)) return out;
  for (const [id, e] of Object.entries(earned)) {
    if (!okId(id) || !e || typeof e !== 'object') continue;
    if (typeof e.world !== 'string' || !okAt(e.at)) continue;
    out[id] = { world: e.world.slice(0, MAX_NAME), at: e.at };
  }
  return out;
}

/** The stored record, { id: { world, at } }; empty when missing or damaged. Never throws. */
export function readRecord(store = defaultStore()) {
  try { return parse(store.read()); } catch { return {}; }
}

let warned = false;

/**
 * Adds entries ([{ id, world, at }]) to the stored record: ids it lacks are added, and for an
 * id it has the earlier date is kept. Writes only when something changed.
 */
export function noteEarned(entries, store = defaultStore()) {
  let record;
  let readable = true;
  try { record = parse(store.read()); } catch { record = {}; readable = false; }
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

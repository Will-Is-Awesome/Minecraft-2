// A server's settings (multiplayer step 5): one plain object kept in server.json and changed from
// the Server app. Every default is how a server behaved before there were settings, so Invite
// friends is unchanged. Nothing read from a file or a message is trusted: cleanSettings gives every
// key a value of the right type inside its limits. Node and page.
import { DIFFICULTIES } from '../engine/engine.js';

/** null: the world's own value (its name, its difficulty, the mode it was made with). */
export const DEFAULTS = Object.freeze({
  name: null, welcome: '', maxPlayers: 10, port: 47474, upnp: true, announce: true,
  difficulty: null, defaultMode: null, pvp: false, keepInventory: false, mobSpawning: true,
  dayCycle: true, weatherCycle: true, spawnProtection: 0, viewDistance: 8, saveEvery: 30,
  inviteDays: 7, allowClientMods: false,
});

/** Settings that take effect only when the server starts again. */
export const RESTART_KEYS = ['port', 'upnp', 'announce'];

const LIMITS = {
  maxPlayers: [1, 50], port: [1024, 65535], spawnProtection: [0, 64], viewDistance: [2, 12],
  saveEvery: [10, 3600], inviteDays: [1, 365],
};
const TEXT = { name: 40, welcome: 200 };
const MODES = ['survival', 'creative'];

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** Any value as settings: every key of DEFAULTS, of the right type, inside its limits. */
export function cleanSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, def] of Object.entries(DEFAULTS)) {
    const v = r[k];
    if (LIMITS[k]) out[k] = typeof v === 'number' && Number.isFinite(v) ? Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], Math.floor(v))) : def;
    else if (typeof def === 'boolean') out[k] = typeof v === 'boolean' ? v : def;
    else if (k === 'name') out[k] = text(v, TEXT.name) || null;
    else if (k === 'welcome') out[k] = text(v, TEXT.welcome);
    else if (k === 'difficulty') out[k] = typeof v === 'string' && Object.hasOwn(DIFFICULTIES, v) ? v : null;
    else if (k === 'defaultMode') out[k] = MODES.includes(v) ? v : null;
  }
  return out;
}

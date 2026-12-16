// Joining a server (mod API 2.0). boot.js connects before any mod loads, so the mods load with the
// server's id table (the welcome's) and only their client side runs here; main.js then takes the
// open connection. The game's mods go in the hello, and the server refuses a game whose mods differ.
import { RemoteEngine } from './remote.js';
import { loadIdentity, gameVersion } from './identity.js';
import { playerName } from './multiplayer.js';
import { readInvite } from '../net/invite.js';
import { setIdTable, loadMods } from '../modding.js';

/** The connection once joinServer is done: { remote } when in, { error, code } (the reason) when not. */
export const joined = { remote: null, error: null, code: null };
let listener = null;
const early = [];
/** fn(type, data) gets the engine's events: those that came before, then each one. */
export function onJoinedEvent(fn) {
  listener = fn;
  for (const [type, data] of early.splice(0)) fn(type, data);
}

/**
 * Join the server the page's query names (?invite, ?join, ?name, ?token, ?fp). mods: the
 * launcher's list; a mod that runs only on servers is left out.
 */
export async function joinServer(params, mods) {
  const mine = mods.filter((m) => m.environment !== 'server');
  const server = readInvite(params.get('invite'))?.server;
  document.getElementById('menu').hidden = false;
  document.getElementById('world-name').textContent = server || 'Server';
  document.getElementById('play').textContent = `Joining ${server || 'the server'}…`;
  try {
    joined.remote = await RemoteEngine.connect({
      url: params.get('join'), invite: params.get('invite'), identity: await loadIdentity(), version: await gameVersion(),
      mods: mine, name: params.get('name') || playerName(), localToken: params.get('token'), fingerprint: params.get('fp'),
      welcomed: async (welcome) => {
        setIdTable(welcome.ids && typeof welcome.ids === 'object' ? welcome.ids : {});
        if (mine.length) await loadMods(mine, { sides: ['client'] });
      },
      sink: (id, type, data) => { if (listener) listener(type, data); else early.push([type, data]); },
    });
  } catch (err) {
    joined.error = err.message;
    joined.code = err.code || null; // 'version' or 'mods': the launcher can put that right
  }
}

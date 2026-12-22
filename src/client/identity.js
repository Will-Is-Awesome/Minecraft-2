// The player's identity for playing on servers (multiplayer step 2): an Ed25519 key pair made the
// first time it is needed. The desktop app keeps it in a file (window.blockhavenHost.identity); the
// browser in localStorage. A server knows a returning player by it.
import { makeIdentity } from '../net/secure.js';

const KEY = 'blockhaven.identity';

export async function loadIdentity() {
  const host = window.blockhavenHost;
  const store = host?.identity || {
    read: () => localStorage.getItem(KEY),
    write: (text) => localStorage.setItem(KEY, text),
  };
  try {
    const id = JSON.parse(store.read() || 'null');
    if (id && typeof id.publicKey === 'string' && typeof id.privateKey === 'string') return id;
  } catch { /* made again below */ }
  const id = await makeIdentity();
  store.write(JSON.stringify(id));
  return id;
}

/** This game's version: the desktop app's, else the one in package.json. */
export async function gameVersion() {
  const host = window.blockhavenHost;
  if (host?.gameVersion) return host.gameVersion;
  try { return (await (await fetch(new URL('../../package.json', import.meta.url))).json()).version; } catch { return 'unknown'; }
}

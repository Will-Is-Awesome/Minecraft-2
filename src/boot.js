// Entry point: load mods (when started by the Block Haven launcher), show the title screen,
// then start the game in the world picked there.
// The desktop app's preload script exposes window.blockhavenHost; in a plain
// browser there is no host and the game starts without mods.
import { loadMods, MOD_API_VERSION } from './modding.js';

const host = window.blockhavenHost || null;
const mods = host && !host.safeMode ? host.mods || [] : [];
// ?seed=… (for testing) goes straight into a world for that seed.
// ?invite=… or ?join=… goes straight onto a server; ?world=<id> into that world (after Invite friends).
const query = new URLSearchParams(location.search);
const joining = query.has('invite') || query.has('join');
const skipTitle = query.has('seed') || joining || query.has('world');

if (joining) {
  // On a server: connect first, then load the mods' client side with the server's ids (joining.js).
  const { joinServer } = await import('./client/joining.js');
  await joinServer(query, mods);
} else if (mods.length) {
  if (!skipTitle) {
    document.getElementById('title').hidden = false;
    document.getElementById('t-single').disabled = true;
    const status = document.getElementById('t-status');
    status.hidden = false;
    status.textContent = `Loading ${mods.length} mod${mods.length === 1 ? '' : 's'}…`;
  }
  await loadMods(mods, { sides: ['server', 'client'] }); // single-player: both sides in this page
}

window.blockhaven = Object.freeze({ modApi: MOD_API_VERSION, host });
if (!skipTitle) {
  const { showTitle } = await import('./title.js');
  await showTitle();
}
await import('./main.js');

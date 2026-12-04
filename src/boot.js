// Entry point: load mods (when started by the Block Haven launcher), then start the game.
// The desktop app's preload script exposes window.blockhavenHost; in a plain
// browser there is no host and the game starts without mods.
import { loadMods, MOD_API_VERSION } from './modding.js';

const host = window.blockhavenHost || null;
const mods = host && !host.safeMode ? host.mods || [] : [];

if (mods.length) {
  const play = document.getElementById('play');
  if (play) play.textContent = `Loading ${mods.length} mod${mods.length === 1 ? '' : 's'}…`;
  await loadMods(mods);
}

window.blockhaven = Object.freeze({ modApi: MOD_API_VERSION, host });
await import('./main.js');

// Exposes what the launcher passed (player name, mods, ...) to the game as window.blockhavenHost,
// plus the window settings the desktop app keeps for the game (fullscreen),
// its world save files and the achievements record.
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('blockhaven:host-info');
contextBridge.exposeInMainWorld('blockhavenHost', {
  ...info,
  isFullscreen: () => ipcRenderer.sendSync('blockhaven:is-fullscreen'),
  setFullscreen: (on) => ipcRenderer.send('blockhaven:set-fullscreen', Boolean(on)),
  onFullscreenChange: (cb) => ipcRenderer.on('blockhaven:fullscreen', (_e, on) => cb(Boolean(on))),
  // World saves are files in the game's data folder (see src/worlds.js).
  worldFiles: {
    read: (id) => ipcRenderer.sendSync('blockhaven:world-read', id),
    write: (id, text) => ipcRenderer.sendSync('blockhaven:world-write', id, text),
    // A world in parts (format 3): only the regions given are rewritten.
    writeParts: (id, text) => ipcRenderer.sendSync('blockhaven:world-write-parts', id, text),
    folder: (id) => ipcRenderer.sendSync('blockhaven:world-folder', id),
    remove: (id) => ipcRenderer.sendSync('blockhaven:world-delete', id),
  },
  // Playing on servers: the player's identity key (src/client/identity.js) and the servers they
  // joined (src/client/multiplayer.js).
  identity: {
    read: () => ipcRenderer.sendSync('blockhaven:identity-read'),
    write: (text) => ipcRenderer.sendSync('blockhaven:identity-write', text),
  },
  // Invite friends: the open world's server (desktop/hosting.js). start, invite and stop resolve to
  // { ok, value | error }.
  hosting: {
    start: (worldId, name) => ipcRenderer.invoke('blockhaven:host-start', worldId, name),
    invite: (name) => ipcRenderer.invoke('blockhaven:host-invite', name),
    stop: () => ipcRenderer.invoke('blockhaven:host-stop'),
    status: () => ipcRenderer.sendSync('blockhaven:host-status'),
    onExit: (cb) => ipcRenderer.on('blockhaven:host-exit', (_e, code) => cb(code)),
  },
  // Servers announcing themselves on the home wifi: [{ name, address, fingerprint, version }].
  lan: { found: () => ipcRenderer.sendSync('blockhaven:lan-found') },
  serversFile: {
    read: () => ipcRenderer.sendSync('blockhaven:servers-read'),
    write: (text) => ipcRenderer.sendSync('blockhaven:servers-write', text),
  },
  // Ask the launcher to start the game again in a server's setup ({ fingerprint, address, invite });
  // the game then quits. Returns an error message, or null when the note was left.
  askLauncherToJoin: (request) => ipcRenderer.sendSync('blockhaven:join-request', request),
  // The achievements record for the whole installation (see src/achievement-record.js).
  achievementsFile: {
    read: () => ipcRenderer.sendSync('blockhaven:achievements-read'),
    write: (text) => ipcRenderer.sendSync('blockhaven:achievements-write', text),
  },
});

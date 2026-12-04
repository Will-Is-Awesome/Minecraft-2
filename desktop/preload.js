// Exposes what the launcher passed (player name, mods, ...) to the game as window.blockhavenHost,
// plus the window settings the desktop app keeps for the game (fullscreen, unlimited framerate).
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('blockhaven:host-info');
contextBridge.exposeInMainWorld('blockhavenHost', {
  ...info,
  isFullscreen: () => ipcRenderer.sendSync('blockhaven:is-fullscreen'),
  setFullscreen: (on) => ipcRenderer.send('blockhaven:set-fullscreen', Boolean(on)),
  onFullscreenChange: (cb) => ipcRenderer.on('blockhaven:fullscreen', (_e, on) => cb(Boolean(on))),
  setUnlimitedFps: (on) => ipcRenderer.send('blockhaven:set-unlimited-fps', Boolean(on)),
});

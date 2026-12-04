// Exposes what the launcher passed (player name, mods, ...) to the game as window.blockhavenHost.
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('blockhaven:host-info');
contextBridge.exposeInMainWorld('blockhavenHost', info);

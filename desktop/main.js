// Electron entry point: runs the browser game in its own desktop window.
const { app, BrowserWindow, protocol, net, Menu, shell, ipcMain } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { parseLaunchArgs, readModsManifest } = require('./launch-args');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');

// Options from the Block Haven launcher, if it started us.
const launch = parseLaunchArgs(process.argv.slice(1));
if (launch.gameDir) {
  // Each launcher installation keeps its own saves and settings.
  app.setPath('userData', path.join(launch.gameDir, 'data'));
}
if (launch.maxMemoryMb) app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${launch.maxMemoryMb}`);
const modsResult = launch.safeMode ? { mods: [], errors: [] } : readModsManifest(launch.modsManifest);
for (const e of modsResult.errors) console.warn(e);
const modDirs = new Map(modsResult.mods.map((m) => [m.id, m.dir]));

ipcMain.on('blockhaven:host-info', (event) => {
  event.returnValue = {
    launched: Boolean(launch.gameDir || launch.modsManifest),
    gameVersion: launch.gameVersion || pkg.version,
    playerName: launch.playerName || 'Player',
    safeMode: launch.safeMode,
    // Mod files are served from app://game/__mods/<id>/ (see the protocol handler below).
    mods: modsResult.mods.map((m) => ({ id: m.id, name: m.name, version: m.version, entrypoints: m.entrypoints, base: `app://game/__mods/${m.id}/` })),
    modErrors: modsResult.errors,
  };
});

// ES modules don't load from file:// URLs, so serve the game from a private
// app:// origin instead. Being a standard, secure scheme also gives the game
// its own persistent localStorage for saves.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: launch.width || 1280,
    height: launch.height || 800,
    fullscreen: launch.fullscreen,
    minWidth: 800,
    minHeight: 500,
    title: 'Blockhaven',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  win.loadURL('app://game/index.html');

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
  // Open any external links in the user's browser, never inside the game.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const decoded = decodeURIComponent(pathname);
    let base = ROOT;
    let rel = decoded;
    const mod = /^\/__mods\/([a-z][a-z0-9_]{1,63})(\/.*)$/.exec(decoded);
    if (mod) {
      base = modDirs.get(mod[1]);
      rel = mod[2];
      if (!base) return new Response('Not found', { status: 404 });
    }
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

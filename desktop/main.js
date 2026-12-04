// Electron entry point: runs the browser game in its own desktop window.
const { app, BrowserWindow, protocol, net, Menu, shell, ipcMain } = require('electron');
const fs = require('fs');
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
// Window settings the game can't keep in its own storage, because they're needed before
// the window opens: fullscreen, and the unlimited framerate (a Chromium startup switch).
const PREFS_FILE = path.join(app.getPath('userData'), 'window.json');
function readPrefs() {
  try {
    const p = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8'));
    return { fullscreen: p.fullscreen === true, unlimitedFps: p.unlimitedFps === true };
  } catch {
    return { fullscreen: false, unlimitedFps: false };
  }
}
const prefs = readPrefs();
function savePrefs(change) {
  Object.assign(prefs, change);
  try {
    fs.mkdirSync(path.dirname(PREFS_FILE), { recursive: true });
    fs.writeFileSync(PREFS_FILE, JSON.stringify(prefs));
  } catch (e) { console.warn('Could not save window settings', e); }
}
// Unlimited framerate: stop Chromium tying frames to the display's refresh. It can only
// be switched at startup, so a change takes effect the next time the game starts.
const unlimitedFps = prefs.unlimitedFps;
if (unlimitedFps) {
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  app.commandLine.appendSwitch('disable-gpu-vsync');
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
    unlimitedFps,
  };
});
ipcMain.on('blockhaven:is-fullscreen', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  event.returnValue = Boolean(win && win.isFullScreen());
});
ipcMain.on('blockhaven:set-fullscreen', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.setFullScreen(Boolean(on));
});
ipcMain.on('blockhaven:set-unlimited-fps', (event, on) => {
  if (prefs.unlimitedFps !== Boolean(on)) savePrefs({ unlimitedFps: Boolean(on) });
});

// ES modules don't load from file:// URLs, so serve the game from a private
// app:// origin instead. Being a standard, secure scheme also gives the game
// its own persistent localStorage for saves.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// The game's own icon for its window, taskbar button and Dock tile. A full build also
// has it baked into the program file (desktop/build.mjs), but the launcher runs the
// game on a shared stock Electron, so the running game has to set it itself.
// Windows wants an .ico; the others take the png.
const ICON = path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
// On Windows the taskbar groups windows, and picks their icon, by this id. Without it
// the game would group under the stock Electron program and show its icon.
if (process.platform === 'win32') app.setAppUserModelId('com.blockhaven.game');

function createWindow() {
  const win = new BrowserWindow({
    width: launch.width || 1280,
    height: launch.height || 800,
    // The launcher's fullscreen option wins; otherwise the game opens as it was left.
    fullscreen: launch.fullscreen || prefs.fullscreen,
    minWidth: 800,
    minHeight: 500,
    title: 'Blockhaven',
    icon: ICON,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  win.loadURL('app://game/index.html');

  // Remember fullscreen however it changes (the setting, F11 or the window manager).
  const fullscreenChanged = () => {
    const on = win.isFullScreen();
    savePrefs({ fullscreen: on });
    if (!win.isDestroyed()) win.webContents.send('blockhaven:fullscreen', on);
  };
  win.on('enter-full-screen', fullscreenChanged);
  win.on('leave-full-screen', fullscreenChanged);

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
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(ICON);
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

// Closing the game window (or Save and quit) ends the game, on macOS too.
app.on('window-all-closed', () => {
  app.quit();
});

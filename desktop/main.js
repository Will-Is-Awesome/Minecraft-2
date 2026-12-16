// Electron entry point: runs the browser game in its own desktop window.
const { app, BrowserWindow, protocol, net, Menu, shell, ipcMain, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { parseLaunchArgs, readModsManifest, joinQueryFor } = require('./launch-args');
const { readAchievements, writeAchievements } = require('./achievements-file');
const { identityPath, serversPath, joinRequestText, readSmall, writeSmall } = require('./player-files');
const { createHosting } = require('./hosting');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');

// Options from the Block Haven launcher, if it started us.
const launch = parseLaunchArgs(process.argv.slice(1));
if (launch.gameDir) {
  // Each launcher installation keeps its own saves and settings.
  app.setPath('userData', path.join(launch.gameDir, 'data'));
}
// Window settings the game can't keep in its own storage, because they're needed before
// the window opens: fullscreen.
const PREFS_FILE = path.join(app.getPath('userData'), 'window.json');
function readPrefs() {
  try {
    const p = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8'));
    return { fullscreen: p.fullscreen === true };
  } catch {
    return { fullscreen: false };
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
    // A launcher that can start the game again in a server's setup (it gave --launcher-dir).
    canAskLauncher: Boolean(launch.launcherDir),
    // Mod files are served from app://game/__mods/<id>/ (see the protocol handler below).
    mods: modsResult.mods.map((m) => ({ id: m.id, name: m.name, version: m.version, modApi: m.modApi, environment: m.environment, entrypoints: m.entrypoints, base: `app://game/__mods/${m.id}/` })),
    modErrors: modsResult.errors,
  };
});
// World saves (see src/worlds.js). Since game 2.6 a world is a folder, <userData>/worlds-v3/<id>/
// (format 3: src/save/format3.js, src/server/folder.js). A 2.5 world file in worlds-v2 is
// converted the first time it is opened and is never changed, so game 2.5 can still play it.
// Game 2.4's folder, worlds, is never touched. Synchronous, so a save made as the window closes is
// on disk before the game quits.
const { readFolder, writeFolder, convertFile } = require('../src/server/folder.js');
const { join: joinParts, split: splitSave } = require('../src/save/format3.js');
const OLD_WORLDS_DIR = path.join(app.getPath('userData'), 'worlds-v2');
const WORLDS_DIR = path.join(app.getPath('userData'), 'worlds-v3');
const WORLD_ID = /^[a-z0-9-]{1,40}$/;
const okId = (id) => typeof id === 'string' && WORLD_ID.test(id);
const worldDir = (id) => path.join(WORLDS_DIR, id);
const oldWorldFile = (id) => path.join(OLD_WORLDS_DIR, `${id}.json`);
// The world's folder, made from its 2.5 file the first time.
function openWorld(id) {
  const dir = worldDir(id);
  if (!fs.existsSync(path.join(dir, 'world.json')) && fs.existsSync(oldWorldFile(id))) convertFile(oldWorldFile(id), dir);
  return dir;
}
ipcMain.on('blockhaven:world-read', (event, id) => {
  try {
    const parts = okId(id) ? readFolder(openWorld(id)) : null;
    event.returnValue = parts ? JSON.stringify(joinParts(parts)) : null;
  } catch (e) {
    console.warn(`Could not read world ${id}`, e);
    event.returnValue = null;
  }
});
ipcMain.on('blockhaven:world-folder', (event, id) => {
  event.returnValue = okId(id) ? openWorld(id) : null;
});
const writeParts = (id, parts) => {
  if (!okId(id) || !parts || typeof parts !== 'object') return 'Bad world save';
  // Two writers on one folder lose progress: while friends play on it, the server saves it.
  if (hosting.serves(id)) return 'This world is open to friends; its server saves it.';
  try {
    writeFolder(worldDir(id), parts);
    return null;
  } catch (e) {
    return `Could not save the world: ${e.message}`;
  }
};
ipcMain.on('blockhaven:world-write-parts', (event, id, text) => {
  let parts = null;
  try { parts = JSON.parse(text); } catch { /* refused below */ }
  event.returnValue = writeParts(id, parts);
});
// A whole format 2 save (older callers): written as a whole folder.
ipcMain.on('blockhaven:world-write', (event, id, text) => {
  let save = null;
  try { save = JSON.parse(text); } catch { /* refused below */ }
  event.returnValue = save ? writeParts(id, splitSave(save)) : 'Bad world save';
});
// Deleting a world deletes its folder and its 2.5 file.
ipcMain.on('blockhaven:world-delete', (event, id) => {
  if (okId(id)) {
    try { fs.rmSync(worldDir(id), { recursive: true, force: true }); } catch { /* already gone */ }
    try { fs.rmSync(oldWorldFile(id), { force: true }); } catch { /* already gone */ }
  }
  event.returnValue = null;
});
// The achievements record for the whole installation, <userData>/achievements.json (see
// src/achievement-record.js). Synchronous, as the world files are.
ipcMain.on('blockhaven:achievements-read', (event) => {
  event.returnValue = readAchievements(app.getPath('userData'));
});
ipcMain.on('blockhaven:achievements-write', (event, text) => {
  event.returnValue = writeAchievements(app.getPath('userData'), text);
});
// Servers on the home wifi announce themselves (src/server/ways.js); the Multiplayer screen lists
// the ones heard in the last 6 seconds.
const lanFound = new Map();
import(pathToFileURL(path.join(ROOT, 'src', 'server', 'ways.js')).href)
  .then((ways) => ways.listen((s) => lanFound.set(s.fingerprint, { ...s, seen: Date.now() })))
  .catch(() => { /* no wifi list on this computer */ });
ipcMain.on('blockhaven:lan-found', (event) => {
  const now = Date.now();
  event.returnValue = [...lanFound.values()].filter((s) => now - s.seen < 6000).map(({ seen, ...s }) => s);
});
// Invite friends: the open world's server in its own process (desktop/hosting.js).
const hosting = createHosting({
  fork: (file, args) => utilityProcess.fork(file, args, { serviceName: 'Blockhaven server', stdio: 'inherit' }),
  serverPath: path.join(ROOT, 'src', 'server', 'main.mjs'),
  gameVersion: launch.gameVersion || pkg.version,
  modsManifest: launch.safeMode ? null : launch.modsManifest,
  onExit: (code) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('blockhaven:host-exit', code); },
});
const okOrError = (p) => p.then((value) => ({ ok: true, value }), (err) => ({ ok: false, error: err.message }));
ipcMain.handle('blockhaven:host-start', (event, id, name) => {
  if (!okId(id) || !fs.existsSync(path.join(worldDir(id), 'world.json'))) return { ok: false, error: 'This world has not been saved yet.' };
  const shown = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Blockhaven world';
  return okOrError(hosting.start({ worldId: id, worldDir: worldDir(id), name: shown }));
});
ipcMain.handle('blockhaven:host-invite', (event, name) => okOrError(hosting.invite({ name: name || null })));
ipcMain.handle('blockhaven:host-stop', () => okOrError(hosting.stop()));
ipcMain.on('blockhaven:host-status', (event) => { event.returnValue = hosting.status(); });
// Quitting the game while hosting stops the server first (everyone is told, the world is saved).
let quitting = false;
app.on('before-quit', (event) => {
  if (!hosting.running || quitting) return;
  event.preventDefault();
  quitting = true;
  hosting.stop().finally(() => app.quit());
});

// Playing on servers: the player's identity key and the servers they joined.
ipcMain.on('blockhaven:identity-read', (event) => {
  event.returnValue = readSmall(identityPath(launch.launcherDir, app.getPath('userData')));
});
ipcMain.on('blockhaven:identity-write', (event, text) => {
  event.returnValue = writeSmall(identityPath(launch.launcherDir, app.getPath('userData')), text);
});
ipcMain.on('blockhaven:servers-read', (event) => {
  event.returnValue = readSmall(serversPath(launch.launcherDir, app.getPath('userData')));
});
ipcMain.on('blockhaven:servers-write', (event, text) => {
  event.returnValue = writeSmall(serversPath(launch.launcherDir, app.getPath('userData')), text);
});
// This game cannot join a server (another game version, other mods): leave the launcher a note to
// start the game again in that server's setup, and go. The launcher reads it as the game exits.
ipcMain.on('blockhaven:join-request', (event, request) => {
  const text = launch.launcherDir ? joinRequestText(request, Date.now()) : null;
  const err = text ? writeSmall(path.join(launch.launcherDir, 'join-request.json'), text) : 'No launcher to ask';
  event.returnValue = err;
  if (!err) setImmediate(() => app.quit());
});
ipcMain.on('blockhaven:is-fullscreen', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  event.returnValue = Boolean(win && win.isFullScreen());
});
ipcMain.on('blockhaven:set-fullscreen', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.setFullScreen(Boolean(on));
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
  // Started by the launcher's Servers page, the game opens joining that server.
  win.loadURL(`app://game/index.html${joinQueryFor(launch)}`);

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

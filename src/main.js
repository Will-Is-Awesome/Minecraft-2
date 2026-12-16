// Blockhaven — game loop, input, survival/creative rules, saving and UI glue.
import { CS, LIT, BIOME_NAMES, EXTRA_ORES, keepDistance } from './world.js';
import { WorkerPool } from './workers.js';
import { packSection, buildSectionMesh, blockDefsForMesher } from './mesher.js';
import { packSectionMesh } from './meshpack.js';
import { SH, NS } from './consts.js';
import { Renderer, perspective, viewMatrix } from './renderer.js';
import { BLOCKS, T, isBlockId } from './blocks.js';
import { ITEMS, itemDef, isFood } from './items.js';
import { isFarmland } from './farming.js';
import { buildAtlas, TILE, tileU, tileV, tileX, tileY } from './textures.js';
import { raycast } from './physics.js';
import { fromFrame } from './tilt.js';
import { precipitationMesh } from './weather.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { FACES } from './mesher.js';
import { emitServer, emitClient, loadedMods, connectServer, connectClient, connectNet, localNet, MOD_KEYS, pressModKey, idTable, mergeIdTables, idClashes } from './modding.js';
import { loadSettings, saveSettings as storeSettings, KEY_ACTIONS, keyLabel, SETTINGS, assignModKeys } from './settings.js';
import { buildSettingsScreen } from './settings-ui.js';
import * as worlds from './worlds.js';
import { normalizeGen, genLabel } from './gensettings.js';
import { SURFACE_BIOME_KEYS, BIOME_KEYS, UNDER_NAMES } from './biomes.js';
import { liveSettings, onFullscreenChange, applyUiScale as applyUiScaleTo } from './window-settings.js';
import { achievementById } from './achievements.js';
import { readRecord, noteEarned } from './achievement-record.js';
import { renderAchievements } from './achievements-ui.js';
import { Engine, LOCAL, DIFFICULTIES } from './engine/engine.js';
import { EV } from './engine/events.js';
import * as rules from './engine/blocks-rules.js';
import * as screens from './engine/screens.js';
import * as achievements from './engine/achievements.js';
import { newMining, mineStep } from './client/mining.js';
import { EAT_SECONDS } from './engine/use-rules.js';
import { joined, onJoinedEvent } from './client/joining.js';
import { readInvite } from './net/invite.js';
import { OtherPlayers } from './client/players.js';
import { Chat, renderPlayerList } from './client/chat.js';
import { rememberServer, playerName, restartRequest } from './client/multiplayer.js';
import { setupInviteFriends } from './client/invite-friends.js';

const REACH = 5;

const $ = (id) => document.getElementById(id);
const canvas = $('game');

let renderer;
try {
  renderer = new Renderer(canvas);
} catch (e) {
  $('play').textContent = 'WebGL2 unavailable';
  throw e;
}
const atlas = buildAtlas();
renderer.setAtlas(atlas);

// ---------- Settings ----------
// See settings.js for the list; applySetting (below) puts each one into effect.
const settings = loadSettings();
const saveSettings = () => storeSettings(settings);
// Mods' keys (mod API 1.4): a key seen for the first time gets its default unless that is taken.
if (MOD_KEYS.length) {
  settings.modKeys = assignModKeys(settings.modKeys, MOD_KEYS, settings.keys);
  saveSettings();
}

// ---------- Saved worlds ----------
// See worlds.js. The page plays one world; switching worlds reloads it with another.
const params = new URLSearchParams(location.search);
const seedFrom = (s) => {
  if (s === undefined || s === null || s === '') return (Math.random() * 2 ** 31) | 0;
  if (typeof s === 'number') return s | 0;
  if (/^-?\d+$/.test(String(s))) return Number(s) | 0;
  let h = 7;
  for (const ch of String(s)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};
// Events from before the page is ready (an achievement earned while the world loads) wait for it.
const earlyEvents = [];
let onEngineEvent = (type, data) => { earlyEvents.push([type, data]); };

// ---------- Playing on a server ----------
// ?invite=<bh-invite text> (and ?join=<ws url> to say where; else the invite's first address) plays
// on a server: the engine is a RemoteEngine (src/client/remote.js), and nothing is saved here.
const joinInvite = params.get('invite');
let remote = null;
let stoppingHost = false; // the host is stopping their own server (Invite friends)
// A join that failed, or a server that went: a screen with the reason and a way back to the title.
function showClosed(title, reason) {
  document.exitPointerLock?.();
  for (const id of ['menu', 'death']) $(id).hidden = true;
  $('closed-title').textContent = title;
  $('closed-reason').textContent = reason;
  $('closed').hidden = false;
}
$('closed-back').addEventListener('click', () => { location.href = location.pathname; });
// Refused for its game version or its mods: the launcher can start the game again with what the
// server runs. Without a launcher that can, say where that is done.
function offerSetup(code) {
  const request = code === 'version' || code === 'mods' ? restartRequest(params) : null;
  const host = window.blockhavenHost;
  if (!request || !host) return;
  const help = $('closed-help'), btn = $('closed-restart');
  help.hidden = false;
  if (!host.canAskLauncher || !host.askLauncherToJoin) {
    help.textContent = 'Open the Block Haven launcher and press Play on this server in its Servers page: it gets the game version and mods the server runs.';
    return;
  }
  // The launcher may have closed itself after starting the game: then it acts on this when it is opened.
  help.textContent = 'The launcher can start the game again with the game version and mods this server runs. The game closes; if the launcher is not open, open it and it carries on from there.';
  btn.hidden = false;
  $('closed-back').className = 'secondary';
  btn.addEventListener('click', () => {
    const err = host.askLauncherToJoin(request);
    if (err) { help.textContent = `That did not work (${err}). Open the launcher and press Play on this server in its Servers page.`; btn.hidden = true; }
  });
}
if (joinInvite || params.has('join')) {
  $('menu').hidden = false;
  $('world-name').textContent = readInvite(joinInvite)?.server || 'Server';
  $('play').textContent = `Joining ${readInvite(joinInvite)?.server || 'the server'}…`;
  // boot.js connected (client/joining.js), before loading the mods.
  remote = joined.remote;
  if (!remote) {
    showClosed('Could not join', joined.error || 'Could not reach the server.');
    offerSetup(joined.code);
    await new Promise(() => {}); // the page stays on that screen
  }
  onJoinedEvent((type, data) => onEngineEvent(type, data));
  // Listed on the Multiplayer screen from now on (the host's own game joins its own world).
  if (!params.get('token')) rememberServer({ fingerprint: remote.fingerprint, name: remote.serverName, address: remote.url });
}

let worldId = null, worldEntry, save = null, seed, pending = null;
if (remote) {
  worldEntry = { name: remote.serverName };
  seed = remote.seed;
} else {
  if (params.has('seed')) {
    // ?seed=… (for testing) plays a world of its own for that seed.
    const n = seedFrom(params.get('seed'));
    worldId = `seed-${String(n).replace('-', 'm')}`;
    if (!worlds.getWorld(worldId)) worlds.createWorld({ id: worldId, name: `Seed ${n}`, seed: n });
  } else {
    worldId = params.get('world') || worlds.currentWorldId(); // ?world=<id>: back from Invite friends
    if (!worldId || !worlds.getWorld(worldId)) worldId = worlds.listWorlds()[0]?.id;
    if (!worldId) worldId = worlds.createWorld({ name: worlds.uniqueName() }).id;
  }
  worlds.setCurrentWorld(worldId);
  worldEntry = worlds.getWorld(worldId);
  save = worlds.readSave(worldId);
  seed = typeof save?.seed === 'number' ? save.seed : seedFrom(worldEntry.seed);
  if (save && save.seed !== seed) save = null;
  worlds.updateWorld(worldId, { seed, lastPlayed: Date.now() });
  pending = save ? null : worldEntry; // a new world: its mode and difficulty from Create world
}

// The world's generation settings, saved with its list entry (snapshot 1 entries hold { type: 'standard' }).
const genSettings = remote ? remote.world.settings : normalizeGen(worldEntry.gen, SURFACE_BIOME_KEYS);
const audio = new Audio();
// The game's rules run in the engine (src/engine/); this page is the player's game. The engine's
// events (sounds, toasts, screens) for this player arrive in onEngineEvent (below).
const engine = remote || new Engine({
  seed, genSettings, save, entry: pending, mode: params.get('mode'),
  sink: (id, type, data) => onEngineEvent(type, data),
  clock: () => performance.now() / 1000, // steady, unlike the wall clock
});
// Mods (2.0): the world keeps their ids (this installation's win, as its mods loaded with them) and
// their data; a 2.5 world's data comes from its old local store once, removed after the next save.
let oldModStore = false;
let idClash = [];
if (!remote) {
  // A world from another installation or a server may number a mod's blocks differently: say so.
  idClash = [...new Set(idClashes(idTable(), engine.ids).map((k) => k.split(':')[0]))];
  engine.ids = mergeIdTables(idTable(), engine.ids);
  const old = !save?.modData ? worlds.takeOldModStore(worldId) : null; // a world last saved by 2.5 (or never saved)
  if (old) { engine.modData = old; oldModStore = true; }
}
const playEngineEvent = (type, data) => {
  if (type === EV.ACHIEVEMENT) unlocked(data.id);
  else if (type === EV.SOUND) audio.play(data.name, data.opts);
  else if (type === EV.PARTICLES) entities.spawnParticles(data.block, data.x, data.y, data.z, data.n);
  else if (type === EV.TOAST) ui.toast(data.text);
  else if (type === EV.INVENTORY) { ui.renderHotbar(); if (remote && ui.screen) ui.render(); }
  else if (type === EV.HURT) onHurt();
  else if (type === EV.ARMOR_BROKE) onArmorBroke();
  else if (type === EV.DEATH) onDeath(data.cause);
  else if (type === EV.SCREEN && data.kind === null && ui.open) ui.checkScreen();
};
const ps = remote ? remote.players.get(LOCAL) : engine.addPlayer(LOCAL, save, { name: playerName() });
const { world, entities, weather } = engine;
const player = ps.body, inv = ps.inv, tracker = ps.tracker;
const placeAtSpawn = () => (remote ? null : engine.placeAtSpawn(ps));
const spawnAt = (x, z) => (remote ? null : engine.spawnAt(ps, x, z));

let saving = !remote; // off once this world is deleted, and on a server (the server saves)
let saveError = '';
// An unlock waits for the world save to reach the installation's record (syncRecord).
let recordPending = false;
function writeSave() {
  if (!saving) return;
  // Both stores write at once and throw when they cannot (localStorage, or the desktop app's
  // synchronous IPC), so a save that returned is on disk.
  let saved = false;
  try {
    if (worlds.savesToFolders) engine.saveParts((parts) => worlds.writeParts(worldId, parts));
    else worlds.writeSave(worldId, engine.serialize());
    saved = true;
    if (oldModStore) { oldModStore = false; worlds.forgetOldModStore(worldId); }
    worlds.updateWorld(worldId, { mode: player.mode, difficulty: engine.difficulty, lastPlayed: Date.now() });
    saveError = '';
  } catch (e) {
    console.warn('Save failed', e);
    saveError = worlds.savesToFiles
      ? 'This world could not be saved. Is the disk full?'
      : 'This world could not be saved: the browser\'s storage is full. Delete a world you no longer need.';
  }
  if (saveError || $('save-note').classList.contains('warn')) {
    $('save-note').textContent = saveError || 'Your world saves automatically.';
    $('save-note').classList.toggle('warn', Boolean(saveError));
  }
  if (saved && recordPending) {
    recordPending = false;
    syncRecord();
  }
}
setInterval(writeSave, 15000);
// Closing the page: what sits in a crafting grid or on the cursor goes back into the inventory
// where it fits; the rest is saved where it is (save.grid, save.cursor, save.spill).
window.addEventListener('beforeunload', () => { if (remote) remote.close(); if (saving) ui.stow(); writeSave(); });

// ---------- Chunk streaming ----------
const OFFSETS = [];
const MAX_DIST = SETTINGS.find((s) => s.key === 'renderDist').max;
for (let dz = -MAX_DIST; dz <= MAX_DIST; dz++) for (let dx = -MAX_DIST; dx <= MAX_DIST; dx++) OFFSETS.push([dx, dz, Math.hypot(dx, dz)]);
OFFSETS.sort((a, b) => a[2] - b[2]);

// What the mesher needs from BLOCKS. Mods have registered their blocks and ores by now (boot.js).
const meshDefs = blockDefsForMesher();

// Generation and meshing run on background threads (see workers.js).
const pool = new WorkerPool({
  init: {
    seed, extraOres: EXTRA_ORES.map(({ block, count, minY, maxY, size, deep }) => ({ block, count, minY, maxY, size, deep })), defs: meshDefs, settings: world.settings,
  },
});
world.attachPool(pool);
const playerChunk = () => [Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4];
// On a server the view goes no further than the server sends edits for.
const viewDist = () => (remote ? Math.min(settings.renderDist, remote.viewDistance) : settings.renderDist);
const keepDist = () => keepDistance(viewDist()); // chunks further away are unloaded
world.wanted = (cx, cz) => {
  const [pcx, pcz] = playerChunk();
  return Math.hypot(cx - pcx, cz - pcz) <= keepDist();
};
// Main-thread time ranges spent on chunk loading, [start, end] (read by tests).
const chunkWork = [];
const logWork = (t0, t1) => {
  chunkWork.push([t0, t1]);
  if (chunkWork.length > 4000) chunkWork.splice(0, 2000);
};
world.onWork = logWork;

let meshJobs = 0;          // mesh jobs in the pool
const finishedMeshes = []; // { c, sy, version, mesh } waiting to be applied
let streaming = true;      // off once quitting

function buildSection(c, sy) {
  const packed = packSection(world, c.cx, sy, c.cz);
  const mesh = packed && packSectionMesh(buildSectionMesh(packed.P, packed.L, c.cx * CS, sy * SH, c.cz * CS, meshDefs, packed.G, packed.F));
  renderer.setSectionMesh(c, sy, mesh, true);
}

// Sends a dirty section to the pool. Its result counts only if the section was
// not dirtied again meanwhile and the chunk is still loaded.
function queueSection(c, sy) {
  const packed = packSection(world, c.cx, sy, c.cz);
  if (!packed) { renderer.setSectionMesh(c, sy, null); return; }
  const P = packed.P.slice(), L = packed.L.slice(), G = packed.G.slice(), F = packed.F.slice(); // packSection reuses its arrays
  const version = c.versions[sy];
  meshJobs++;
  c.meshJobs++;
  pool.run('mesh', { P, L, G, F, ox: c.cx * CS, oy: sy * SH, oz: c.cz * CS }, [P.buffer, L.buffer, G.buffer, F.buffer]).then(
    (mesh) => { finishedMeshes.push({ c, sy, version, mesh }); },
    (e) => {
      if (e.name === 'Disposed') return;
      console.warn('Meshing failed', e);
      c.dirty = (c.dirty | 2 ** sy) >>> 0; // try again
    },
  ).finally(() => { meshJobs--; c.meshJobs--; });
}

// Builds or clears dirty section sy now (one at a time, or inline when the pool can't help).
function rebuildSection(c, sy, inline) {
  c.dirty = (c.dirty & ~(2 ** sy)) >>> 0;
  // Sections above the highest non-air one have nothing to draw.
  if (sy > c.blocks.top + 1) { if (c.meshes[sy]) renderer.setSectionMesh(c, sy, null); return; }
  if (inline) buildSection(c, sy); else queueSection(c, sy);
}

let lastUnload = 0;
// Streams chunks in range, nearest first: moves them toward LIT, sends dirty
// sections to the pool and applies finished meshes, within the time budget.
// Returns true when everything in range is up to date.
function updateChunks(budgetMs) {
  if (!streaming) return false;
  const t0 = performance.now();
  const over = () => performance.now() - t0 > budgetMs;
  const [pcx, pcz] = playerChunk();
  let worked = false; // anything beyond scanning (advance logs its own work)
  if (t0 - lastUnload > 1000) {
    lastUnload = t0;
    world.compactEdited(t0);
    for (const [k, c] of world.chunks) {
      if (!world.wanted(c.cx, c.cz)) {
        renderer.freeChunk(c);
        world.chunks.delete(k);
        worked = true;
      }
    }
  }
  // Block edits near the player are meshed right away, so they never lag.
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const c = world.getChunk(pcx + dx, pcz + dz);
    if (!c || !c.edited) continue;
    const bits = c.edited & c.dirty;
    c.edited = 0;
    if (c.state < LIT) continue;
    for (let sy = NS - 1; sy >= 0; sy--) if (bits & 2 ** sy) { rebuildSection(c, sy, true); worked = true; }
  }
  while (finishedMeshes.length && !over()) {
    const { c, sy, version, mesh } = finishedMeshes.shift();
    if (world.chunks.get(c.key) !== c || c.versions[sy] !== version) continue;
    renderer.setSectionMesh(c, sy, mesh);
    worked = true;
    if (!c.dirty && !c.meshJobs) c.meshed = true;
  }
  const inline = pool.inline;
  const maxJobs = 2 * pool.size;
  let done = !finishedMeshes.length;
  scan: for (const [dx, dz, d] of OFFSETS) {
    if (d > viewDist()) break;
    const cx = pcx + dx, cz = pcz + dz;
    const c = world.getChunk(cx, cz);
    if (c && c.meshed && !c.dirty) continue;
    done = false;
    // On a server a chunk shows once its edits have come.
    if (remote && !remote.hasEdits(cx, cz)) continue;
    if (over()) break;
    // A chunk's mesh reads its neighbours' blocks and light: all 9 must be lit.
    let lit = true;
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
      if (!world.advance(cx + ox, cz + oz)) lit = false;
      if (over()) break scan;
    }
    if (!lit) continue;
    const ch = world.getChunk(cx, cz);
    // Top down, so the surface appears first.
    for (let sy = NS - 1; sy >= 0 && ch.dirty; sy--) {
      if (!(ch.dirty & 2 ** sy)) continue;
      if (!inline && meshJobs >= maxJobs) break;
      rebuildSection(ch, sy, inline);
      worked = true;
      if (over()) break;
    }
    if (!ch.dirty && !ch.meshJobs) ch.meshed = true;
  }
  if (worked) logWork(t0, performance.now());
  return done;
}

// ---------- UI ----------
const ui = new UI(atlas, {
  inv, player, world, ps,
  getSelected: () => ps.selected,
  setSelected: (i) => engine.act(LOCAL, { t: 'select', slot: i }),
  mode: () => player.mode,
  sound: (n) => audio.play(n),
  // Every change to the inventory, its grids and the open screen is an action for the engine.
  act: (a) => engine.act(LOCAL, a),
  // Is the open block screen still valid? The engine closes it (and says so) when not; on a
  // server, the server does.
  checkScreen: () => (remote ? Boolean(ps.screen) : screens.check(engine, ps)),
});
// ---------- Achievements ----------
// Earned only in Survival (what was earned before stays earned in Creative). Each unlock shows a
// toast at once and queues a save of the world that runs once the current click or step has
// finished (saveSoon). Only once that save has succeeded does it go into the installation's
// record (achievement-record.js), so the record never holds what the world lost.
const worldName = () => worlds.getWorld(worldId)?.name || worldEntry.name;
const achievementName = (id) => achievementById(id)?.name ?? id;
// The engine earned one (ACHIEVEMENT): a toast now; the record once the save it asked for is written.
function unlocked(id) {
  ui.achievementToast(achievementName(id));
  // On a server it goes into this installation's record at once, under the server's name.
  if (remote) { noteEarned([{ id, world: worldEntry.name, at: Date.now() }]); return; }
  recordPending = true;
  saveSoon();
}
engine.onSaveSoon = () => saveSoon();
// What this world earned that the record lacks goes in, with this world's name and when it was earned.
function syncRecord() {
  const record = readRecord();
  const missing = [...tracker.earned] // boundary: reads what this world earned, for the installation's record
    .filter(([id]) => !Object.hasOwn(record, id));
  if (missing.length) noteEarned(missing.map(([id, at]) => ({ id, world: worldName(), at })));
}
// The world save after an unlock waits for the click or key that earned it to finish: an unlock
// inside a craft or a furnace take happens before the stack reaches the cursor or a slot.
let saveQueued = false;
function saveSoon() {
  if (saveQueued) return;
  saveQueued = true;
  queueMicrotask(() => { saveQueued = false; writeSave(); });
}
// The record heals: what this world's save holds that the record lacks goes in.
syncRecord();
// From here the page plays the engine's events as they come, after those that came while it loaded.
onEngineEvent = playEngineEvent;
for (const [type, data] of earlyEvents.splice(0)) playEngineEvent(type, data);

// A furnace or chest went: its screen, if open, closes now (what it showed has just dropped).
engine.onDataGone = (x, y, z) => { if (ui.open && ui.open.pos.join() === `${x},${y},${z}`) ui.checkScreen(); };
// What the engine says happened to this player.
function onHurt() {
  audio.play('hurt');
  if (!settings.hurtFlash) return;
  const el = $('hurt-overlay');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 120);
}
function onArmorBroke() {
  if (ui.screen === 'inventory') ui.renderInventory();
}
function onDeath(cause) {
  if (ui.screen) ui.closeScreen();
  state = 'dead';
  document.exitPointerLock();
  $('death-title').textContent = cause === 'lava' ? 'You burned' : cause === 'player' ? 'You were struck down' : 'You fell';
  $('death').hidden = false;
}
player.onLand = (fall) => {
  if (fall > 1.2) audio.play('step', { mat: BLOCKS[player.groundBlock()].sound, vol: 1.5 });
};
weather.onThunder = (delay, dist) => setTimeout(() => audio.play('thunder', { vol: Math.max(0.4, 1.2 - dist / 150), crack: dist < 60 ? 1 : 0.3 }), delay * 1000);

// Drop items where the player stands (things that did not fit back in the inventory).
function updateWorldInfo() {
  const name = (worldId && worlds.getWorld(worldId)?.name) || worldEntry.name;
  $('world-name').textContent = name;
  $('world-info').textContent = `${remote ? 'Multiplayer · ' : ''}${player.mode === 'creative' ? 'Creative' : 'Survival'} · ${DIFFICULTIES[engine.difficulty].label}${remote ? '' : ` · seed ${seed}`}`;
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === player.mode));
}
updateWorldInfo();

// Mods loaded by the launcher (see modding.js).
if (loadedMods.length) {
  const ok = loadedMods.filter((m) => m.ok);
  const failed = loadedMods.filter((m) => !m.ok);
  const info = $('mods-info');
  info.hidden = false;
  info.textContent = `${ok.length} mod${ok.length === 1 ? '' : 's'} loaded${failed.length ? ` · ${failed.length} failed: ${failed.map((m) => m.name).join(', ')}` : ''}`;
  info.title = loadedMods.map((m) => `${m.name} ${m.version}${m.ok ? '' : ` — ${m.error}`}`).join('\n');
  if (failed.length) info.classList.add('warn');
}

// ---------- Settings: putting them into effect ----------
const PARTICLES = { all: { bits: 1, weather: 1 }, decreased: { bits: 0.4, weather: 0.5 }, minimal: { bits: 0, weather: 0.2 } };

const applyUiScale = () => applyUiScaleTo(settings);
window.addEventListener('resize', () => { if (settings.uiScale === 'auto') applyUiScale(); });

function applySetting(key) {
  switch (key) {
    case 'vol': case 'music': case 'sfx': case 'ambient':
      audio.setVolumes(settings.vol / 100, settings.music / 100, settings.sfx / 100, settings.ambient / 100); break;
    case 'brightness': renderer.brightness = settings.brightness / 100; break;
    case 'renderScale':
      renderer.scale = settings.renderScale / 100;
      canvas.style.imageRendering = settings.renderScale < 100 ? 'pixelated' : '';
      break;
    case 'mipmaps': renderer.setMipmaps(settings.mipmaps); break;
    case 'waving': renderer.waving = settings.waving; break;
    case 'viewBobbing': player.bobbing = settings.viewBobbing; break;
    case 'particles': entities.particleScale = PARTICLES[settings.particles].bits; break;
    case 'uiScale': applyUiScale(); break;
    case 'crosshair': $('crosshair').hidden = !settings.crosshair; break;
    case 'keys': renderControlsHelp(); break;
    case 'sneakMode': toggled.sneak = false; break;
    case 'sprintMode': toggled.sprint = false; break;
    default: break;
  }
}

// The controls list on the title screen follows the key bindings.
function renderControlsHelp() {
  const k = (a) => keyLabel(settings.keys[a]);
  const rows = [
    [`${k('forward')} ${k('left')} ${k('back')} ${k('right')}`, 'move'],
    [k('jump'), 'jump / swim'],
    [k('sprint'), 'sprint'],
    [k('sneak'), 'sneak'],
    ['Left click', 'mine / attack'],
    ['Right click', 'place / eat'],
    ['Right click', 'open tables, furnaces and chests'],
    [k('inventory'), 'inventory & crafting'],
    [k('achievements'), 'achievements'],
    [k('drop'), 'drop item'],
    ['1–9', 'select · wheel too'],
    ['Middle click', 'pick block'],
    [k('fly'), 'fly (creative)'],
    [k('hideHud'), 'hide HUD'],
    [k('debug'), 'debug screen'],
  ];
  $('controls-help').replaceChildren(...rows.map(([key, what]) => {
    const d = document.createElement('div');
    const kb = document.createElement('kbd');
    kb.textContent = key;
    d.append(kb, ` ${what}`);
    return d;
  }));
}

// The Game tab: this world's name, game mode and difficulty.
function renderWorldSettings(el) {
  if (remote) {
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = `This world is on ${worldEntry.name}. Its game mode and difficulty are the server's.`;
    el.append(note);
    return;
  }
  const nameRow = document.createElement('label');
  nameRow.className = 'select';
  const nl = document.createElement('span');
  nl.textContent = 'World name';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'world-name-input';
  nameInput.maxLength = worlds.MAX_NAME;
  nameInput.value = worlds.getWorld(worldId)?.name || '';
  nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nameInput.blur(); });
  nameInput.addEventListener('change', () => {
    const w = worlds.renameWorld(worldId, nameInput.value);
    nameInput.value = w ? w.name : nameInput.value;
    updateWorldInfo();
  });
  nameRow.append(nl, nameInput);
  el.append(nameRow);
  const row = document.createElement('div');
  row.className = 'mode-row';
  const span = document.createElement('span');
  span.textContent = 'Game mode for this world';
  row.append(span);
  for (const [mode, label] of [['survival', 'Survival'], ['creative', 'Creative']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mode-btn${player.mode === mode ? ' active' : ''}`;
    b.dataset.mode = mode;
    b.textContent = label;
    b.addEventListener('click', () => {
      engine.act(LOCAL, { t: 'mode', mode });
      if (player.mode === 'creative') ui.returnAll(); // creative has no crafting grid
      updateWorldInfo();
      ui.lastStats = '';
      ui.renderHotbar();
      writeSave();
    });
    row.append(b);
  }
  const diff = document.createElement('label');
  diff.className = 'select';
  const dl = document.createElement('span');
  dl.textContent = 'Difficulty';
  const select = document.createElement('select');
  for (const [id, d] of Object.entries(DIFFICULTIES)) {
    const o = document.createElement('option');
    o.value = id; o.textContent = d.label;
    select.append(o);
  }
  select.value = engine.difficulty;
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = DIFFICULTIES[engine.difficulty].hint;
  select.addEventListener('change', () => {
    engine.act(LOCAL, { t: 'difficulty', difficulty: select.value });
    hint.textContent = DIFFICULTIES[engine.difficulty].hint;
    updateWorldInfo();
    writeSave();
  });
  diff.append(dl, select);
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = 'These are saved with the world. Everything else applies to every world.';
  el.append(row, diff, hint, note);
}

const settingsScreen = buildSettingsScreen($('settings-screen'), {
  settings,
  live: liveSettings,
  renderCustom: (key, el) => { if (key === 'world') renderWorldSettings(el); },
  modKeys: () => MOD_KEYS,
  onChange: (key) => { applySetting(key); saveSettings(); },
});
onFullscreenChange(() => { if (!$('settings-panel').hidden) settingsScreen.refresh(); });

const showPanel = (id) => {
  for (const p of ['main-panel', 'settings-panel', 'ach-panel', 'invite-panel']) $(p).hidden = p !== id;
};
$('open-settings').addEventListener('click', () => { settingsScreen.refresh(); showPanel('settings-panel'); });
// This world's achievements, with what was earned in other worlds tagged.
function showAchievements() {
  renderAchievements($('ach-screen'), { record: readRecord(), tracker });
  showPanel('ach-panel');
}
$('open-achievements').addEventListener('click', showAchievements);
document.querySelectorAll('#menu .back').forEach((b) => b.addEventListener('click', () => showPanel('main-panel')));

$('respawn').addEventListener('click', () => {
  $('death').hidden = true;
  engine.act(LOCAL, { t: 'respawn' });
  state = 'menu';
  lock();
});

// ---------- State / pointer lock ----------
let state = 'menu'; // menu | playing | inventory | dead | chat (on a server) | closed
let ready = false;
const menu = $('menu');
menu.hidden = false; // hidden behind the title screen until a world is opened

function lock() {
  audio.init();
  const p = canvas.requestPointerLock?.();
  if (p && p.catch) p.catch(() => {});
}
$('play').addEventListener('click', () => { if (ready) lock(); });

// Save and quit to the title screen: save, then start the page afresh (boot.js shows the title).
// Grid and cursor items go back where they fit; the rest is saved where it is (save.grid,
// save.cursor, save.spill), not dropped: loose items are not saved. The open screen goes with the page.
if (remote) {
  $('save-quit').textContent = 'Disconnect';
  $('save-note').textContent = `Playing on ${worldEntry.name}. The server saves the world.`;
  remote.onClose = (reason) => {
    if (stoppingHost) return; // the host stopped their own server: the world reopens
    if (ui.screen) ui.closeScreen();
    state = 'closed';
    // The host's own game lost its server (a drop, or the server ended): the server stops too, so
    // friends don't play on without their host and the world has one writer when it reopens.
    if (hostingWorld) {
      stoppingHost = true;
      window.blockhavenHost.hosting.stop().catch(() => {});
      showClosed('Stopped inviting', 'Your game lost its connection to your world\'s server, so the server stopped. Your world is saved; open it again from Singleplayer.');
      return;
    }
    showClosed(remote.serverClosed ? 'The server closed' : 'Disconnected', reason);
  };
}

// On a server: other players, chat (its key opens it) and the player list (its key, held).
const others = remote ? new OtherPlayers({ remote, world, entities, audio, labels: $('name-labels') }) : null;
const chat = remote ? new Chat({ root: $('chat'), send: (text) => remote.chat(text) }) : null;
if (remote) {
  $('chat').hidden = false;
  remote.onChat = (from, text) => chat.add(from, text);
  // Back to play; the pause menu shows only if the pointer can't be locked without a click.
  chat.onClose = () => {
    if (state !== 'chat') return;
    state = 'menu';
    $('play').textContent = 'Resume';
    audio.init();
    const p = canvas.requestPointerLock?.();
    const fail = () => { if (state === 'menu' && document.pointerLockElement !== canvas) menu.hidden = false; };
    if (p && p.catch) p.catch(fail); else setTimeout(fail, 300);
  };
}
function openChat() {
  state = 'chat';
  keys.clear();
  mouse.left = mouse.right = false;
  showPlayerList(false);
  document.exitPointerLock();
  chat.open();
}
function showPlayerList(on) {
  const el = $('player-list');
  if (on) {
    const mine = { name: remote.name, admin: remote.roster.get(remote.you)?.admin };
    const rest = [...remote.roster.values()].filter((p) => p.id !== remote.you).sort((a, b) => a.name.localeCompare(b.name));
    renderPlayerList(el, [mine, ...rest]);
  }
  el.hidden = !on;
}
// Invite friends (desktop single-player), and on the host's own game its panel.
const hostingWorld = remote ? params.get('hosting') : null;
async function stopHosting(then) {
  stoppingHost = true;
  streaming = false;
  await window.blockhavenHost.hosting.stop();
  pool.dispose();
  location.href = then === 'world' ? `${location.pathname}?world=${encodeURIComponent(hostingWorld)}` : location.pathname;
}
const invite = setupInviteFriends({
  $, remote, worldId, worldName: worldEntry.name, hostingWorld, showPanel, playerName: playerName(),
  // The server takes the world folder over: everything is saved, and this page writes no more.
  beforeStart: () => { ui.stow(); writeSave(); if (saveError) throw new Error(saveError); saving = false; },
  onFailed: () => { saving = true; },
  stop: () => stopHosting('world'),
});
if (hostingWorld) {
  $('save-quit').textContent = 'Stop inviting and quit to title';
  $('save-note').textContent = 'Your world is open to friends. It saves automatically.';
  invite.open();
}
$('save-quit').addEventListener('click', () => {
  if (hostingWorld) { stopHosting('title'); return; }
  if (remote) { remote.close(); streaming = false; pool.dispose(); location.href = location.pathname; return; }
  ui.stow();
  writeSave();
  saving = false;
  streaming = false;
  pool.dispose();
  location.href = location.pathname;
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    state = 'playing';
    menu.hidden = true;
    showPanel('main-panel');
    if (ui.screen) ui.closeScreen();
  } else if (state === 'playing') {
    state = 'menu';
    menu.hidden = false;
    $('play').textContent = 'Resume';
    writeSave();
    $('save-note').textContent = 'Your world saves automatically.';
  }
});

// ---------- Input ----------
const keys = new Set();
// Is this key bound to the action? Left and right Shift/Ctrl/Alt count as one key.
const sameKey = (a, b) => a === b || (a && b && a.replace(/Right$/, 'Left') === b.replace(/Right$/, 'Left') && /^(Shift|Control|Alt|Meta)/.test(a));
const bound = (code, action) => Boolean(settings.keys[action]) && sameKey(code, settings.keys[action]);
const held = (action) => { for (const c of keys) if (bound(c, action)) return true; return false; };
// Sneak and sprint can be set to toggle instead of hold.
const toggled = { sneak: false, sprint: false };
const sneaking = () => (settings.sneakMode === 'toggle' ? toggled.sneak : held('sneak'));
// R also sprints unless it's bound to something else (Ctrl+W closes a browser tab).
const sprintHeld = () => held('sprint') || (keys.has('KeyR') && !Object.values(settings.keys).includes('KeyR'));
const sprinting = () => (settings.sprintMode === 'toggle' ? toggled.sprint : sprintHeld());
const mouse = { left: false, right: false, placeCd: 0, attackCd: 0, useBlocked: false };
let lastSpace = 0;
let showDebug = false;

function selectSlot(i) {
  engine.act(LOCAL, { t: 'select', slot: i });
  ui.renderHotbar();
  const s = inv.slots[ps.selected];
  if (s) ui.toast(itemDef(s.id).name);
}

window.addEventListener('keydown', (e) => {
  if (state === 'inventory') {
    if (bound(e.code, 'inventory') || e.code === 'Escape') { e.preventDefault(); ui.closeScreen(); lock(); }
    return;
  }
  // The Achievements panel of the pause menu: its key goes back to play, Escape to the menu.
  if (state === 'menu' && !$('ach-panel').hidden && !menu.hidden && !settingsScreen.capturing) {
    if (bound(e.code, 'achievements') && !e.repeat) { e.preventDefault(); if (ready) lock(); } else if (e.code === 'Escape') showPanel('main-panel');
    return;
  }
  // The pause menu's main panel: the Achievements key opens its panel.
  if (state === 'menu' && !$('main-panel').hidden && !menu.hidden && ready && !settingsScreen.capturing) {
    if (bound(e.code, 'achievements') && !e.repeat) { e.preventDefault(); showAchievements(); }
    return;
  }
  if (state !== 'playing') return;
  keys.add(e.code);
  if (e.code === 'Space' || e.code === 'Tab' || /^F\d+$/.test(e.code) || e.ctrlKey || KEY_ACTIONS.some(([a]) => bound(e.code, a))) e.preventDefault();
  if (bound(e.code, 'jump') && !e.repeat && player.mode === 'creative') {
    const now = performance.now();
    if (now - lastSpace < 300) player.fly = !player.fly;
    lastSpace = now;
  }
  if (bound(e.code, 'sneak') && !e.repeat && settings.sneakMode === 'toggle') toggled.sneak = !toggled.sneak;
  if (bound(e.code, 'sprint') && !e.repeat && settings.sprintMode === 'toggle') toggled.sprint = !toggled.sprint;
  if (bound(e.code, 'fly') && !e.repeat && player.mode === 'creative') player.fly = !player.fly;
  if (bound(e.code, 'debug')) { showDebug = !showDebug; $('debug').hidden = !showDebug; }
  if (bound(e.code, 'hideHud') && !e.repeat) document.body.classList.toggle('hud-hidden');
  if (remote && bound(e.code, 'playerList') && !e.repeat) showPlayerList(true);
  if (remote && bound(e.code, 'chat') && !e.repeat) { e.preventDefault(); openChat(); return; }
  // Mods' keys (mod API 1.4), once per press.
  if (!e.repeat) for (const k of MOD_KEYS) if (settings.modKeys[k.id] && sameKey(e.code, settings.modKeys[k.id])) { e.preventDefault(); pressModKey(k); }
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= 9) selectSlot(n - 1);
  }
  if (bound(e.code, 'drop') && !e.repeat) {
    engine.act(LOCAL, { t: 'throw', all: e.ctrlKey });
  }
  if (bound(e.code, 'inventory')) openScreen('inventory');
  // Opens the pause menu on the Achievements panel (the game pauses as it does for Escape).
  if (bound(e.code, 'achievements') && !e.repeat && !bound(e.code, 'inventory')) {
    showAchievements();
    keys.clear();
    document.exitPointerLock();
  }
});

// The inventory, or the screen of a crafting table, furnace or chest at pos. The game keeps running
// behind it (state 'inventory').
function openScreen(kind, pos) {
  if (!ready || player.dead || state === 'dead') return false;
  if (!ui.openScreen(kind, pos)) return false;
  state = 'inventory';
  keys.clear();
  mouse.left = mouse.right = false;
  menu.hidden = true;
  document.exitPointerLock();
  return true;
}
// Right-clicking a block with a screen opens it, unless sneaking (then the held block is placed).
const opensScreen = (b) => Boolean(b && BLOCKS[b.id].use) && !sneaking();
// Right-clicking a block with `toggle` (a door) opens or closes it, unless sneaking (then the held
// block is placed against it).
const toggles = (b) => Boolean(b && BLOCKS[b.id].toggle) && !sneaking();
function openBlock(x, y, z) {
  const use = BLOCKS[world.getBlock(x, y, z)].use;
  return Boolean(use) && openScreen(use, [x, y, z]);
}
// A block screen that closed by itself (its block went, or the player got too far): back to play,
// or to the menu if the pointer cannot be locked without a click.
ui.onAutoClose = () => {
  if (state !== 'inventory') return;
  state = 'menu';
  menu.hidden = false;
  $('play').textContent = 'Resume';
  lock();
};
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (remote && bound(e.code, 'playerList')) showPlayerList(false);
});
window.addEventListener('blur', () => { keys.clear(); if (remote) showPlayerList(false); });

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  const sens = 0.0024 * settings.sens / 100;
  player.yaw -= e.movementX * sens;
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - e.movementY * sens * (settings.invertY ? -1 : 1)));
});
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'playing') return;
  if (e.button === 0) { mouse.left = true; tryAttack(); }
  if (e.button === 2) {
    mouse.right = true; mouse.placeCd = 0;
    // One press: mods' useItem, then a crafting table, furnace or chest opens, a door opens or
    // closes, a bucket scoops or pours (the engine's use). A spent press does not go on to build.
    const h = lookHit();
    const r = engine.act(LOCAL, { t: 'use', hit: rules.fromHit(h && h.block), sneaking: sneaking() });
    mouse.useBlocked = r.spent && !r.screen;
    if (r.screen) openScreen(r.screen.kind, r.screen.pos);
  }
  if (e.button === 1) { e.preventDefault(); pickBlock(); }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) { mouse.right = false; mouse.useBlocked = false; }
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (state !== 'playing') return;
  selectSlot(ps.selected + (e.deltaY > 0 ? 1 : -1));
}, { passive: true });

// ---------- Interaction ----------
const breakTime = (def) => rules.breakTime(ps, def);

function lookHit() {
  const eye = player.eye(), dir = player.look();
  const blockHit = raycast(world, eye, dir, REACH);
  const mobHit = entities.hitTest(eye, dir, REACH - 1.5);
  // Another player's figure counts only where the server lets players hit each other; elsewhere a
  // look goes through it to the block behind, so building beside a friend is never in the way.
  const figHit = others && remote.pvp ? others.hitTest(eye, dir, REACH - 1.5) : null;
  const near = Math.min(blockHit ? blockHit.t : Infinity, mobHit ? mobHit.t : Infinity);
  if (figHit && figHit.t < near) return { playerId: figHit.id };
  if (mobHit && (!blockHit || mobHit.t < blockHit.t)) return { mob: mobHit.mob };
  return blockHit ? { block: blockHit } : null;
}

function tryAttack() {
  const h = lookHit();
  audio.play('swing');
  if (!h || !(h.mob || h.playerId) || mouse.attackCd > 0) return;
  if (engine.act(LOCAL, h.playerId ? { t: 'attack', playerId: h.playerId } : { t: 'attack', mobId: h.mob.id })) mouse.attackCd = 0.45;
}

const mining = newMining();

function updateMining(dt, hit) {
  const b = hit && hit.block;
  mineStep(mining, dt, {
    hit: b || null, held: mouse.left, survival: player.survival,
    hardness: b ? BLOCKS[b.id].hardness : 0,
    breakTime: () => breakTime(BLOCKS[b.id]),
    act: (a) => engine.act(LOCAL, a), toHit: rules.fromHit,
    sound: () => audio.play('dig', { mat: BLOCKS[b.id].sound, pos: b.hit }),
  });
}

// The light level of the held stack: a block that gives off light (a torch, a lamp) lights the
// player's surroundings while it is held. Items and blocks without light give none.
function handLight() {
  if (player.dead) return 0;
  const s = inv.slots[ps.selected];
  return s && isBlockId(s.id) ? BLOCKS[s.id]?.emit || 0 : 0;
}
const placeableId = rules.placeableId;
// Would the held stack plant its crop against the block hit (on farmland)?
function plantsAt(b, s) {
  const id = s && !isBlockId(s.id) ? ITEMS[s.id]?.plants : undefined;
  if (id === undefined || !b) return false;
  const pl = rules.placement(world, b, id, player.look());
  return Boolean(pl) && isFarmland(world.getBlock(pl.p[0], pl.p[1] - 1, pl.p[2]));
}
// One right-click action on the block hit: till, place or plant (the engine's useOn).
const useOn = (b) => engine.act(LOCAL, { t: 'place', hit: rules.fromHit(b) });

let eatTimer = 0;
function updateUse(dt, hit) {
  mouse.placeCd -= dt;
  const s = inv.slots[ps.selected];
  // A hungry player holding food that plants (a carrot) plants it on farmland, and eats it elsewhere.
  const eating = mouse.right && !mouse.useBlocked && s && isFood(s.id) && player.survival && player.hunger < 20
    && !(hit && plantsAt(hit.block, s));
  if (eating) {
    if (eatTimer === 0) engine.act(LOCAL, { t: 'eatStart' });
    eatTimer += dt;
    if (Math.floor((eatTimer - dt) / 0.27) !== Math.floor(eatTimer / 0.27)) audio.play('eat');
    // The engine eats it (and burps) once the time is up.
    if (eatTimer >= EAT_SECONDS) { engine.act(LOCAL, { t: 'eat' }); eatTimer = 0; }
  } else eatTimer = 0;
  $('eat-bar').hidden = !eating;
  if (eating) $('eat-bar').firstElementChild.style.width = Math.min(100, (eatTimer / EAT_SECONDS) * 100) + '%';
  if (eating || !mouse.right || mouse.useBlocked || mouse.placeCd > 0 || !hit || !hit.block) return;
  // A held right-click does not build onto a table, furnace, chest or door.
  if (opensScreen(hit.block) || toggles(hit.block)) return;

  mouse.placeCd = 0.22;
  useOn(hit.block);
}

// Places block id against the block hit as the player, or as mod `by` (see blocks-rules.js).
const placeBlock = (b, id, look = player.look(), by = null) => rules.placeBlock(engine, by === null ? ps : null, b, id, look, by);

function pickBlock() {
  const h = lookHit();
  if (!h || !h.block) return;
  const at = engine.act(LOCAL, { t: 'pick', hit: rules.fromHit(h.block) });
  if (at >= 0) selectSlot(at);
}

// ---------- Sky & weather ----------
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function skyState() {
  const ang = engine.time * Math.PI * 2;
  const sunDir = [Math.cos(ang), Math.sin(ang), 0.25];
  const elev = Math.sin(ang);
  const day = clamp01((elev + 0.12) / 0.4);
  const rain = weather.amount;
  let sky = mix([0.02, 0.03, 0.08], [0.53, 0.74, 1.0], day);
  sky = mix(sky, [0.95, 0.55, 0.32], Math.max(0, 1 - Math.abs(elev) / 0.25) * 0.55 * (1 - rain));
  sky = mix(sky, [0.42 * day + 0.04, 0.45 * day + 0.045, 0.5 * day + 0.06], rain * 0.85);
  let skyMul = (0.1 + 0.9 * day) * (1 - 0.4 * rain);
  if (weather.flash > 0) {
    skyMul = Math.max(skyMul, weather.flash * 1.1);
    sky = mix(sky, [0.85, 0.88, 1], weather.flash * 0.7);
  }
  const vis = 1 - rain;
  const cl = 0.2 + 0.8 * day * (1 - 0.5 * rain);
  return {
    sky, sunDir, day, skyMul,
    sunColor: [1.0, 0.95, 0.7, (elev > -0.15 ? 1 : 0) * vis],
    moonColor: [0.85, 0.88, 0.95, (elev < 0.15 ? 0.95 : 0) * vis],
    cloudColor: [cl, cl, cl * 1.05, 0.8 + 0.15 * rain],
  };
}

const CLOUD_Y = world.sea + 112, CLOUD_CELL = 12;
let cloudData = null, cloudKey = '';
function buildClouds(t) {
  const drift = t * 1.2;
  const pcx = Math.floor(player.pos[0] / CLOUD_CELL), pcz = Math.floor((player.pos[2] + drift) / CLOUD_CELL);
  const thr = 0.18 - weather.amount * 0.32;
  const key = pcx + ',' + pcz + ',' + settings.renderDist + ',' + thr.toFixed(2);
  if (key === cloudKey) return cloudData;
  cloudKey = key;
  const R = Math.ceil((settings.renderDist * 16 * 1.6) / CLOUD_CELL);
  const v = [];
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const gx = pcx + dx, gz = pcz + dz;
    if (world.noise.fbm2(gx * 0.18 + 900, gz * 0.18 - 900, 2) < thr) continue;
    const x0 = gx * CLOUD_CELL, z0 = gz * CLOUD_CELL - drift, x1 = x0 + CLOUD_CELL, z1 = z0 + CLOUD_CELL;
    v.push(x0, CLOUD_Y, z0, x1, CLOUD_Y, z0, x1, CLOUD_Y, z1, x0, CLOUD_Y, z0, x1, CLOUD_Y, z1, x0, CLOUD_Y, z1);
  }
  cloudData = new Float32Array(v);
  return cloudData;
}

function debugBiome(p) {
  const x = Math.floor(p[0]), z = Math.floor(p[2]);
  const under = UNDER_NAMES[world.terrain.under(x, Math.floor(p[1]), z)];
  return BIOME_NAMES[world.biomeAt(x, z)] + (under ? ` (${under})` : '');
}

// The weather at the player's column, worked out again only when the player changes column.
let precipAt = { x: NaN, z: NaN, type: null };
function precipitationType() {
  const x = Math.floor(player.pos[0]), z = Math.floor(player.pos[2]);
  if (x !== precipAt.x || z !== precipAt.z) precipAt = { x, z, type: world.terrain.precipitation(x, z) };
  return precipAt.type;
}

function crackMesh(hit, progress) {
  if (!hit || progress <= 0) return null;
  const stage = Math.min(9, Math.floor(progress * 10));
  const tile = T.CRACK0 + stage;
  const [x, y, z] = hit.hit;
  const e = 0.004;
  const out = [];
  const l = world.getLight(x + hit.normal[0], y + hit.normal[1], z + hit.normal[2]);
  // Around the box aimed at, for blocks smaller than a cube (turned with it if it leans, tilt.js).
  const [lo, hi, tilt] = hit.box || [[0, 0, 0], [1, 1, 1]];
  for (const f of FACES) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = f.c[k];
      let q = [c[0] ? hi[0] + e : lo[0] - e, c[1] ? hi[1] + e : lo[1] - e, c[2] ? hi[2] + e : lo[2] - e];
      if (tilt) q = fromFrame(tilt, q);
      out.push(x + q[0], y + q[1], z + q[2],
        tileU(tile, c[3] ? 15.99 : 0.01), tileV(tile, c[4] ? 15.99 : 0.01),
        f.s, Math.max(0.6, l.sky / 15), l.block / 15, 6);
    }
  }
  return new Float32Array(out);
}

// ---------- Main loop ----------
let last = performance.now();
let elapsed = 0;
let fps = 0, fpsAcc = 0, fpsFrames = 0;
let stepDist = 0, wasInWater = false;
let heightCache = new Map(), heightCacheAge = 0;
let fovNow = settings.fov;
let infoTimer = 0;


// Mods' HUD panels show only while playing (not behind a screen, the menu or the death screen); F1
// hides them with the HUD (style.css). The top-left stack sits below the info box or debug screen.
function updateModPanels(info) {
  const panels = $('mod-panels');
  panels.hidden = !(state === 'playing' && !player.dead);
  if (panels.hidden) return;
  // The bottom stacks never reach the hotbar and bars: each is clipped to the room beside them,
  // and hidden when there is none.
  const hud = $('hud').getBoundingClientRect();
  const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
  for (const [corner, room] of [['bottom-left', hud.left - 18], ['bottom-right', innerWidth - hud.right - 18]]) {
    const el = panels.querySelector(`[data-corner="${corner}"]`);
    if (!el.childElementCount) continue;
    const w = Math.floor(room / ui);
    el.style.maxWidth = `${Math.max(0, w)}px`;
    el.style.visibility = w < 24 ? 'hidden' : '';
  }
  const tl = panels.firstElementChild;
  if (!tl.childElementCount) return;
  const over = showDebug ? $('debug') : info.hidden ? null : info;
  tl.style.top = over ? `${Math.ceil(over.getBoundingClientRect().bottom) + 6}px` : '';
}

function frame(now) {
  // Max framerate: skip display frames until enough time has passed.
  if (settings.maxFps > 0 && now - last < 1000 / settings.maxFps - 1.5) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  elapsed += dt;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 0.5) { fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }

  if (state === 'playing') {
    if (!remote) emitServer('tick', { dt });
    emitClient('tick', { dt });
  }
  if (ready) engine.observe();
  const allLoaded = updateChunks(state === 'playing' ? 5 : 14);
  if (!ready) {
    const c = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    if (allLoaded || (c && c.meshed && elapsed > 2)) {
      ready = true;
      if (!remote) { emitServer('ready', {}); emitServer('playerJoined', { player: ps }); }
      emitClient('ready', {});
      if (idClash.length) {
        console.warn('Mod ids in this world differ from this installation\'s for', idClash.join(', '));
        ui.toast(`This world numbers some blocks of ${idClash.join(', ')} differently: they may look like other blocks`);
      }
      $('play').textContent = save?.player ? 'Resume' : 'Play';
      $('play').disabled = false;
      }
  }

  const sk = skyState();
  // On a server the world goes on behind the menu and the chat (the player stands still).
  const simulating = ready && (state === 'playing' || state === 'inventory' || (remote && (state === 'menu' || state === 'chat')));
  let hit = null;
  if (simulating) {
    const pc = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    const active = state === 'playing';
    if (pc && pc.meshed) {
      const from = [...player.pos];
      // The body moves here; the engine checks the step and runs hunger, air and damage.
      const step = player.walk(dt, {
        forward: active && (held('forward') || keys.has('ArrowUp')),
        back: active && (held('back') || keys.has('ArrowDown')),
        left: active && (held('left') || keys.has('ArrowLeft')),
        right: active && (held('right') || keys.has('ArrowRight')),
        jump: active && held('jump'),
        down: active && sneaking(),
        sprint: active && sprinting(),
      });
      engine.act(LOCAL, { t: 'move', dt, from, pos: player.pos, vel: player.vel, yaw: player.yaw, pitch: player.pitch, fly: player.fly, sneaking: sneaking(), ...step });
      if (player.onGround && !player.inWater) {
        stepDist += Math.hypot(player.pos[0] - from[0], player.pos[2] - from[2]);
        if (stepDist > 2.1) { stepDist = 0; audio.play('step', { mat: BLOCKS[player.groundBlock()].sound }); }
      }
      if (player.inWater && !wasInWater && player.vel[1] < -3) audio.play('splash');
      wasInWater = player.inWater;
    }
    mouse.attackCd -= dt;
    if (active && !player.dead) {
      hit = lookHit();
      updateMining(dt, hit);
      updateUse(dt, hit);
    } else { mining.key = null; mining.progress = 0; }
    // The rules run for everyone: time, fluids, furnaces, crops, creatures, items, weather.
    engine.tick(dt);
    if (ui.open) ui.tickScreen();
  } else if (state !== 'menu') hit = lookHit();

  // Audio
  const eye = player.eye();
  audio.setListener(eye, player.yaw);
  const precip = precipitationType();
  const lightHere = world.getLight(Math.floor(eye[0]), Math.floor(eye[1]), Math.floor(eye[2]));
  audio.setRain(precip === 'rain' && simulating ? weather.amount * (0.25 + 0.75 * lightHere.sky / 15) : 0);
  audio.update(dt);

  // HUD
  ui.renderStats();
  $('water-overlay').classList.toggle('on', player.headInWater);
  $('lava-overlay').classList.toggle('on', player.headInLava);

  // Render
  renderer.resize();
  let sky = sk.sky;
  const fogFar = Math.max(24, viewDist() * 16 - 8) * (1 - 0.35 * weather.amount);
  let fog = [fogFar * 0.5, fogFar];
  if (player.headInWater) {
    sky = mix(sky, [0.05, 0.18, 0.45], 0.85).map((v) => v * (0.3 + 0.7 * sk.skyMul));
    fog = [1, 26];
  } else if (player.headInLava) {
    sky = [0.85, 0.3, 0.05];
    fog = [0.2, 5];
  }
  heightCacheAge += dt;
  if (heightCacheAge > 1) { heightCache = new Map(); heightCacheAge = 0; }
  const fovTarget = settings.fov + (settings.fovEffects ? (player.sprinting ? 8 : 0) + (player.fly && sprinting() ? 6 : 0) : 0);
  fovNow += (fovTarget - fovNow) * Math.min(1, dt * 10);
  const target = hit && hit.block ? hit.block.hit : null;
  const proj = perspective(fovNow * Math.PI / 180, canvas.width / canvas.height, 0.05, 1200);
  const view = viewMatrix(player.yaw, player.pitch, eye);
  if (others) {
    if (ready) others.update(dt, eye);
    others.place(proj, view, innerWidth, innerHeight);
    chat.update();
  }
  renderer.render({
    proj, view,
    eye, sky, fog, skyMul: sk.skyMul, time: elapsed,
    handLight: handLight(),
    chunks: world.chunks.values(),
    target,
    targetBox: hit && hit.block ? hit.block.box || null : null,
    crackData: player.survival ? crackMesh(mining.hit, mining.progress) : null,
    dynData: entities.buildMesh(player.yaw),
    sunDir: sk.sunDir, sunColor: sk.sunColor, moonColor: sk.moonColor,
    cloudData: settings.clouds ? buildClouds(elapsed) : null, cloudColor: sk.cloudColor,
    boltData: weather.boltMesh(player.yaw),
    rainData: precip ? precipitationMesh(world, eye, player.yaw, elapsed, weather.amount * PARTICLES[settings.particles].weather, precip === 'snow', heightCache) : null,
    rainColor: precip === 'snow' ? [1, 1, 1, 0.85] : [0.6, 0.68, 0.85, 0.45 * (0.3 + 0.7 * sk.skyMul)],
  });

  // FPS and coordinates (Settings → Interface); the debug screen shows both already.
  infoTimer -= dt;
  const info = $('info-box');
  info.hidden = showDebug || !(settings.showFps || settings.showCoords);
  updateModPanels(info);
  if (!info.hidden && infoTimer <= 0) {
    infoTimer = 0.25;
    const p = player.pos;
    const facing = ['north', 'west', 'south', 'east'][Math.round(((player.yaw % (2 * Math.PI)) + 2 * Math.PI) / (Math.PI / 2)) % 4];
    info.textContent = [
      settings.showFps ? `${fps} FPS` : null,
      settings.showCoords ? `${Math.floor(p[0])}, ${Math.floor(p[1])}, ${Math.floor(p[2])} · facing ${facing}` : null,
    ].filter(Boolean).join('\n');
  }

  if (showDebug) {
    const p = player.pos;
    const hours = Math.floor((engine.time * 24 + 6) % 24), mins = Math.floor((engine.time * 1440) % 60);
    const fl = world.getLight(Math.floor(p[0]), Math.floor(p[1] + 0.5), Math.floor(p[2]));
    $('debug').textContent =
      `${fps} fps\nXYZ ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${p[2].toFixed(1)}\n` +
      `biome ${debugBiome(p)}  light sky ${fl.sky} block ${fl.block}\n` +
      `chunks ${world.chunks.size}  creatures ${entities.mobs.length}  items ${entities.items.length}\n` +
      `time ${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}  weather ${weather.type} (${weather.amount.toFixed(2)})\n` +
      `${player.mode}  seed ${seed}  ${genLabel(genSettings, genSettings.biomes?.length ? BIOME_NAMES[BIOME_KEYS.indexOf(genSettings.biomes[0])] : '')}` + (hit && hit.block ? `\nlooking at ${BLOCKS[hit.block.id].name}` : hit && hit.mob ? `\nlooking at ${hit.mob.def.name}` : '');
  }
  requestAnimationFrame(frame);
}

for (const key of Object.keys(settings)) applySetting(key);
ui.renderHotbar();
requestAnimationFrame(frame);

// The running game, for the mod API (see modding.js). The client side is this player's own game:
// the world it draws, its player and what it shows. In single-player the server side is the engine,
// as this player (LOCAL); on a server it is the server's.
// (`ps` is this player's state either way: the engine's own, or the copy the server keeps up to date.)
const myState = () => ps;
const modClient = {
  worldId,
  get world() { return world; },
  get player() { return myState().body; },
  get inv() { return myState().inv; },
  selected: () => myState().selected,
  getTime: () => engine.time,
  raycast: (reach) => {
    const body = myState().body;
    const h = raycast(world, body.eye(), body.look(), Math.max(0, Math.min(64, reach)));
    return h ? { x: h.hit[0], y: h.hit[1], z: h.hit[2], id: h.id, normal: [...h.normal] } : null;
  },
  toast: (text) => ui.toast(text),
  sound: (name, opts) => audio.play(name, opts),
  sneaking: () => sneaking(),
  // A mod's HUD panel (api.ui.panel): a canvas and a text line in a corner stack.
  panel: (modId, corner, width, height) => {
    const el = document.createElement('div'), canvas = document.createElement('canvas'), line = document.createElement('div');
    el.className = 'mod-panel'; el.dataset.mod = modId;
    // The canvas is shown at the size asked for even if the mod changes its width or height later
    // (that only changes its resolution), and the text is one line no wider than the canvas.
    canvas.width = width; canvas.height = height;
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    line.className = 'mod-text'; line.style.maxWidth = `${width}px`;
    el.style.maxWidth = `${width + 10}px`;
    el.append(canvas, line);
    document.querySelector(`#mod-panels [data-corner="${corner}"]`).append(el);
    return { canvas, text: (s) => { line.textContent = String(s ?? ''); }, show: (on) => { el.hidden = !on; } };
  },
  // What a chest or furnace holds was changed by a mod (api.world.container): redraw its screen if open.
  containerChanged: (x, y, z) => { if (ui.open && ui.open.pos.join() === `${x},${y},${z}`) ui.renderBlockScreen(); },
  tileColor: (() => {
    const cache = new Map();
    return (tile) => {
      if (!cache.has(tile)) {
        const d = atlas.getContext('2d').getImageData(tileX(tile), tileY(tile), TILE, TILE).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        cache.set(tile, n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 0, 0]);
      }
      return cache.get(tile);
    };
  })(),
};
connectClient(modClient);
if (!remote) connectServer(engine.modServer(modClient, { worldId }));
// Mods' messages between their halves: over the connection, or looped back in this page.
connectNet(remote ? remote.netLink() : localNet(() => engine.players.get(LOCAL)));

// Exposed for debugging and automated smoke tests.
window.game = {
  engine, remote, others, chat, world, player, inv, entities, weather, ui, settings, renderer, pool, chunkWork, audio,
  get state() { return state; }, get ready() { return ready; },
  get difficulty() { return engine.difficulty; },
  // Whether the current right-click press is spent (a door, a bucket that acted, a mod): for tests.
  get useBlocked() { return mouse.useBlocked; },
  achievements: { tracker, track: (type, data) => achievements.track(engine, ps, type, data), record: () => readRecord() },
  setTime: (t) => { engine.time = t; }, // boundary: a test hook, as 2.5.3 had it
  breakBlock: (hit) => rules.breakBlock(engine, ps, rules.toHit(hit)), placeAtSpawn, spawnAt, placeBlock, pickBlock, lookHit, placeableId,
  openBlock: (x, y, z) => openBlock(x, y, z),
  // One right-click press on a look hit (lookHit()'s result, or a raycast result; default: where the
  // player looks): mods' useItem first, then open a block's screen, open or close a door, scoop or
  // pour with a bucket (scooping always aims where the player looks), till, place or plant. For tests.
  // Returns whether something happened (always a boolean).
  useHeld: (hit = lookHit()) => {
    const b = hit && (hit.block || (Array.isArray(hit.hit) ? hit : null));
    const r = engine.act(LOCAL, { t: 'use', hit: rules.fromHit(b), sneaking: sneaking() });
    if (r.prevented) return false;
    if (r.screen) return Boolean(openScreen(r.screen.kind, r.screen.pos));
    if (r.acted !== undefined) return Boolean(r.acted);
    return Boolean(useOn(b));
  },
};

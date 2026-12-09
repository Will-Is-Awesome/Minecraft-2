// Blockhaven — game loop, input, survival/creative rules, saving and UI glue.
import { World, CS, WH, LIT, BIOME_NAMES, EXTRA_ORES, keepDistance } from './world.js';
import { WorkerPool } from './workers.js';
import { packSection, buildSectionMesh, blockDefsForMesher } from './mesher.js';
import { packSectionMesh } from './meshpack.js';
import { SH, NS } from './consts.js';
import { Renderer, perspective, viewMatrix } from './renderer.js';
import { BLOCKS, B, T, SOLID, REPLACEABLE, isWater, isFluid, blockDrops, DEFAULT_HOTBAR, wallTorchFacing, isBlockId, blockBoxes, solidFace, faceOf, hangsFrom } from './blocks.js';
import { facingFromLook } from './shapes.js';
import { ITEMS, Inventory, itemDef, isFood, I, canHarvest as canHarvestWith, loadStack, pickItem } from './items.js';
import { tillAt, trample, isFarmland } from './farming.js';
import { doorPlacement, toggleAt, trapdoorPlacement, ladderPlacement } from './doors.js';
import { buildAtlas, TILE, tileU, tileV, tileX, tileY } from './textures.js';
import { Player, safeFromLava } from './player.js';
import { Armor } from './armor.js';
import { raycast } from './physics.js';
import { scoop, pour } from './buckets.js';
import { fromFrame } from './tilt.js';
import { EntityManager } from './entities.js';
import { Weather, precipitationMesh } from './weather.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { FACES } from './mesher.js';
import { emit as emitModEvent, emitSoon as emitModEventSoon, loadedMods, connectGame, armorOf, MOD_KEYS, pressModKey } from './modding.js';
import { loadSettings, saveSettings as storeSettings, KEY_ACTIONS, keyLabel, SETTINGS, assignModKeys } from './settings.js';
import { buildSettingsScreen } from './settings-ui.js';
import * as worlds from './worlds.js';
import { normalizeGen, genLabel } from './gensettings.js';
import { SURFACE_BIOME_KEYS, BIOME_KEYS, UNDER_NAMES } from './biomes.js';
import { liveSettings, onFullscreenChange, applyUiScale as applyUiScaleTo } from './window-settings.js';
import { Tracker, achievementById, UNDER_KEYS } from './achievements.js';
import { readRecord, noteEarned } from './achievement-record.js';
import { renderAchievements } from './achievements-ui.js';
import { CROPS } from './content.js';

const DAY_LENGTH = 1200;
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
let worldId;
if (params.has('seed')) {
  // ?seed=… (for testing) plays a world of its own for that seed.
  const n = seedFrom(params.get('seed'));
  worldId = `seed-${String(n).replace('-', 'm')}`;
  if (!worlds.getWorld(worldId)) worlds.createWorld({ id: worldId, name: `Seed ${n}`, seed: n });
} else {
  worldId = worlds.currentWorldId();
  if (!worldId || !worlds.getWorld(worldId)) worldId = worlds.listWorlds()[0]?.id;
  if (!worldId) worldId = worlds.createWorld({ name: worlds.uniqueName() }).id;
}
worlds.setCurrentWorld(worldId);
const worldEntry = worlds.getWorld(worldId);
let save = worlds.readSave(worldId);
let seed = typeof save?.seed === 'number' ? save.seed : seedFrom(worldEntry.seed);
if (save && save.seed !== seed) save = null;
worlds.updateWorld(worldId, { seed, lastPlayed: Date.now() });
const pending = save ? null : worldEntry; // a new world: its mode and difficulty from Create world

// The world's generation settings, saved with its list entry (snapshot 1 entries hold { type: 'standard' }).
const genSettings = normalizeGen(worldEntry.gen, SURFACE_BIOME_KEYS);
const world = new World(seed, save?.mods, genSettings, save?.tiles); // save.tiles: furnace and chest contents
world.loadGrowth(save?.growth); // saplings' growth stages; older saves have none
const player = new Player(world);
player.mode = params.get('mode') || save?.mode || pending?.mode || 'survival';
const DIFFICULTIES = {
  peaceful: { label: 'Peaceful', hint: 'No Hollows. Health and hunger refill on their own.', mobDamage: 0 },
  easy: { label: 'Easy', hint: 'Hollows hit for 1 heart.', mobDamage: 2 },
  normal: { label: 'Normal', hint: 'Hollows hit for 1½ hearts.', mobDamage: 3 },
  hard: { label: 'Hard', hint: 'Hollows hit for 2½ hearts.', mobDamage: 5 },
};
let difficulty = DIFFICULTIES[save?.difficulty] ? save.difficulty : DIFFICULTIES[pending?.difficulty] ? pending.difficulty : 'normal';
// save.seen: item ids ever held (recipe discovery); older saves have none and seed it from the inventory.
// save.armor: the four worn pieces; older saves have none.
const inv = new Inventory(save?.inv, save?.seen, save?.armor);
// save.achievements: what this world has earned and its progress; older saves have none.
const tracker = new Tracker(save?.achievements);
player.armor = new Armor(inv.armor);
if (!save) {
  if (player.mode === 'creative') DEFAULT_HOTBAR.forEach((id, i) => { inv.slots[i] = { id, count: 64 }; });
}
let selected = save?.selected ?? 0;
let timeOfDay = save?.time ?? 0.03;
const audio = new Audio();
const weather = new Weather(save?.weather, world.sea);
const entities = new EntityManager(world, player, audio);

// ---------- Spawning ----------
function findSpawn() {
  const [x, z] = world.terrain.findSpawn();
  return [x + 0.5, z + 0.5];
}

let spawn = save?.spawn ?? findSpawn();
// Feet height for a spawn at column (x, z): on the ground (under a sky island, never on it), or,
// where the ground is under water, in the top water block so the player starts swimming.
function spawnY(x, z) {
  const s = world.terrain.sample(x, z);
  let y = s.island ? Math.min(s.island.base - 1, world.topSolidY(x, z)) : world.topSolidY(x, z);
  while (y > 0 && !SOLID[world.getBlock(x, y, z)]) y--;
  if (isWater(world.getBlock(x, y + 1, z))) {
    let w = y + 1;
    while (w < WH - 1 && isWater(world.getBlock(x, w + 1, z))) w++;
    return w + 0.5;
  }
  return y + 1.01;
}
function spawnAt(px, pz) {
  const x = Math.floor(px), z = Math.floor(pz);
  world.ensure(x >> 4, z >> 4, LIT);
  const y = spawnY(x, z);
  player.pos = [px, y, pz];
  player.vel = [0, 0, 0];
  return y;
}
function placeAtSpawn() { spawnAt(spawn[0], spawn[1]); }
if (save?.player) {
  const p = save.player;
  player.pos = [p.x, p.y, p.z];
  player.yaw = p.yaw; player.pitch = p.pitch; player.fly = !!p.fly && player.mode === 'creative';
  player.health = p.health ?? 20; player.hunger = p.hunger ?? 20;
  player.saturation = p.saturation ?? 5; player.air = p.air ?? 10;
  world.ensure(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4, LIT);
  // Terrain is regenerated from the seed, so newer generation can put lava where the player
  // was saved: lift them onto the first floor above it, or else to the spawn.
  const safe = safeFromLava((x, y, z) => world.getBlock(x, y, z), player.pos, player.half, player.height, WH);
  if (!safe) placeAtSpawn();
  else if (safe !== player.pos) { player.pos = safe; player.vel = [0, 0, 0]; }
} else placeAtSpawn();

let saving = true; // off once this world is deleted
let saveError = '';
// An unlock waits for the world save to reach the installation's record (syncRecord).
let recordPending = false;
function writeSave() {
  if (!saving) return;
  // Both stores write at once and throw when they cannot (localStorage, or the desktop app's
  // synchronous IPC), so a save that returned is on disk.
  let saved = false;
  try {
    worlds.writeSave(worldId, {
      format: worlds.FORMAT, seed, spawn, mode: player.mode, difficulty, inv: inv.serialize(), selected, time: timeOfDay, weather: weather.serialize(),
      // The inventory's crafting grid, and a stack held on the cursor, so nothing is lost if the page closes.
      seen: [...inv.seen], grid: ui.grid.serialize(), ...(ui.cursor ? { cursor: { ...ui.cursor } } : {}),
      armor: inv.serializeArmor(),
      // What sits in an open crafting table's grid (the table keeps nothing): given back on load.
      ...(ui.tableGrid.isEmpty() ? {} : { spill: ui.tableGrid.serialize().filter(Boolean) }),
      player: {
        x: player.pos[0], y: player.pos[1], z: player.pos[2], yaw: player.yaw, pitch: player.pitch, fly: player.fly,
        health: player.health, hunger: player.hunger, saturation: player.saturation, air: player.air,
      },
      mods: world.serializeMods(),
      tiles: world.data.serialize(),
      growth: world.serializeGrowth(),
      achievements: tracker.serialize(),
    });
    saved = true;
    worlds.updateWorld(worldId, { mode: player.mode, difficulty, lastPlayed: Date.now() });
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
window.addEventListener('beforeunload', () => { if (saving) ui.stow(); writeSave(); });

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
const keepDist = () => keepDistance(settings.renderDist); // chunks further away are unloaded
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
    if (d > settings.renderDist) break;
    const cx = pcx + dx, cz = pcz + dz;
    const c = world.getChunk(cx, cz);
    if (c && c.meshed && !c.dirty) continue;
    done = false;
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
  inv, player, world,
  getSelected: () => selected,
  setSelected: (i) => { selected = i; ui.renderHotbar(); },
  mode: () => player.mode,
  dropItem: (id, count, dur) => throwItem(id, count, dur),
  dropAtFeet: (id, count, dur) => dropAtFeet(id, count, dur),
  sound: (n) => audio.play(n),
  // Each take of a crafting result or of a furnace's output. Achievements count it at once; mods
  // hear of it (in any mode) once the click has finished and the items are in the cursor or the
  // inventory, before the save an unlock queues (both run as microtasks, the mod event first).
  crafted: (id, count) => { emitModEventSoon('craft', { id, count }); track('craft', { id, count }); },
  smelted: (id, count) => { emitModEventSoon('smelt', { id, count }); track('smelt', { id, count }); },
  changed: () => trackArmor(),
});
// The crafting grid and cursor as saved: unknown items are dropped; a saved cursor stack, and what
// was in an open crafting table (save.spill), go back into the inventory, else into the grid, else
// at the player's feet.
ui.grid.load(save?.grid);
for (const s of [save?.cursor, ...(Array.isArray(save?.spill) ? save.spill : [])]) {
  const held = loadStack(s);
  if (held) {
    held.count = inv.add(held.id, held.count, held.dur);
    const free = ui.grid.cells.indexOf(null);
    if (held.count > 0 && free >= 0) ui.grid.cells[free] = held;
    else if (held.count > 0) dropAtFeet(held.id, held.count, held.dur);
  }
}
// What a save had in an armor slot that cannot be worn there goes into the inventory, else at the feet.
for (const s of inv.misplaced.splice(0)) {
  const left = inv.add(s.id, s.count, s.dur);
  if (left > 0) dropAtFeet(s.id, left, s.dur);
}
// Creative has no grid: give its items back.
if (player.mode === 'creative') ui.returnAll();

// ---------- Achievements ----------
// Earned only in Survival (what was earned before stays earned in Creative). Each unlock shows a
// toast at once and queues a save of the world that runs once the current click or step has
// finished (saveSoon). Only once that save has succeeded does it go into the installation's
// record (achievement-record.js), so the record never holds what the world lost.
const worldName = () => worlds.getWorld(worldId)?.name || worldEntry.name;
const achievementName = (id) => achievementById(id)?.name ?? id;
function unlocked(ids) {
  for (const id of ids) ui.achievementToast(achievementName(id));
  recordPending = true;
  saveSoon();
}
function track(type, data) {
  if (player.mode !== 'survival') return;
  const got = tracker.handle(type, data);
  if (got.length) unlocked(got);
}
// What this world earned that the record lacks goes in, with this world's name and when it was earned.
function syncRecord() {
  const record = readRecord();
  const missing = [...tracker.earned].filter(([id]) => !Object.hasOwn(record, id));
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
const trackArmor = () => track('armor', inv.armor.map((s) => (s ? s.id : null)));
// Mods hear armorChanged (mod API 1.4, any game mode) when the pieces worn change: put on, taken off,
// broken, lost on death. Checked every frame once the world is ready; wear alone is not a change.
let wornKey = null;
function noteArmor() {
  const key = inv.armor.map((s) => (s ? s.id : '')).join();
  if (wornKey === null) { wornKey = key; return; }
  if (key === wornKey) return;
  wornKey = key;
  emitModEvent('armorChanged', armorOf(inv.armor));
}
// The crop key a broken block was harvested as: a field crop's last stage (one with a ripe drop).
const RIPE_CROPS = new Set(CROPS.filter((c) => c.ripe).map((c) => c.key));
const harvestKey = (def) => (def.crop && def.crop.next === null && RIPE_CROPS.has(def.crop.key) ? def.crop.key : null);
inv.onHeld = (id) => track('item', id);
entities.onMobKilled = (type) => track('kill', type);
// The record heals: what this world's save holds that the record lacks goes in.
syncRecord();
// A world from before achievements: what it carries and wears counts.
if (save && save.achievements === undefined && player.mode === 'survival') {
  inv.noteHeld();
  trackArmor();
}

entities.onPickup = (id, count, dur) => {
  const left = inv.add(id, count, dur);
  if (left < count) ui.renderHotbar();
  return left;
};
world.onBlockBroken = (x, y, z, id) => {
  if (player.survival) for (const [did, n] of blockDrops(id)) entities.spawnItem(did, n, x + 0.5, y + 0.3, z + 0.5);
};
// A furnace or chest went (broken, or replaced by a mod): what it held drops where it stood, in any mode.
world.onDataRemoved = (x, y, z, stacks) => {
  for (const s of stacks) entities.spawnItem(s.id, s.count, x + 0.5, y + 0.3, z + 0.5, s.dur);
  // Its screen, if open, closes now: what it showed has just dropped.
  if (ui.open && ui.open.pos.join() === `${x},${y},${z}`) ui.checkScreen();
};
player.onHurt = () => {
  audio.play('hurt');
  if (!settings.hurtFlash) return;
  const el = $('hurt-overlay');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 120);
};
player.onArmorBreak = (stacks) => {
  for (const s of stacks) ui.toast(`Your ${itemDef(s.id).name} broke!`);
  audio.play('break', { mat: 'stone' });
  if (ui.screen === 'inventory') ui.renderInventory();
  trackArmor();
};
player.onDeath = () => {
  if (ui.screen) ui.closeScreen();
  state = 'dead';
  document.exitPointerLock();
  $('death-title').textContent = player.deathCause === 'lava' ? 'You burned' : 'You fell';
  $('death').hidden = false;
};
player.onLand = (fall) => {
  if (fall > 1.2) audio.play('step', { mat: BLOCKS[player.groundBlock()].sound, vol: 1.5 });
  // A jump (or any fall of more than 1.1 blocks) onto farmland tramples it back to dirt.
  const [px, py, pz] = player.pos;
  trample(world, Math.floor(px), Math.floor(py - 0.05), Math.floor(pz), fall);
};
weather.onThunder = (delay, dist) => setTimeout(() => audio.play('thunder', { vol: Math.max(0.4, 1.2 - dist / 150), crack: dist < 60 ? 1 : 0.3 }), delay * 1000);

// Drop items where the player stands (things that did not fit back in the inventory).
function dropAtFeet(id, count, dur) {
  entities.spawnItem(id, count, player.pos[0], player.pos[1] + 0.3, player.pos[2], dur);
}

function throwItem(id, count, dur) {
  const e = player.eye(), d = player.look();
  entities.spawnItem(id, count, e[0] + d[0] * 0.6, e[1] - 0.3 + d[1] * 0.6, e[2] + d[2] * 0.6, dur);
  const it = entities.items[entities.items.length - 1];
  if (it) { it.body.vel = [d[0] * 6, d[1] * 6 + 2, d[2] * 6]; it.age = -0.8; }
}

function updateWorldInfo() {
  const name = worlds.getWorld(worldId)?.name || worldEntry.name;
  $('world-name').textContent = name;
  $('world-info').textContent = `${player.mode === 'creative' ? 'Creative' : 'Survival'} · ${DIFFICULTIES[difficulty].label} · seed ${seed}`;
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
      player.mode = mode;
      if (player.mode === 'survival') player.fly = false;
      else ui.returnAll(); // creative has no crafting grid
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
  select.value = difficulty;
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = DIFFICULTIES[difficulty].hint;
  select.addEventListener('change', () => {
    difficulty = select.value;
    hint.textContent = DIFFICULTIES[difficulty].hint;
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
  for (const p of ['main-panel', 'settings-panel', 'ach-panel']) $(p).hidden = p !== id;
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
  placeAtSpawn();
  player.respawnStats();
  state = 'menu';
  lock();
});

// ---------- State / pointer lock ----------
let state = 'menu'; // menu | playing | inventory | dead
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
$('save-quit').addEventListener('click', () => {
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
  selected = (i + 9) % 9;
  ui.renderHotbar();
  const s = inv.slots[selected];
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
  // Mods' keys (mod API 1.4), once per press.
  if (!e.repeat) for (const k of MOD_KEYS) if (settings.modKeys[k.id] && sameKey(e.code, settings.modKeys[k.id])) { e.preventDefault(); pressModKey(k); }
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= 9) selectSlot(n - 1);
  }
  if (bound(e.code, 'drop') && !e.repeat) {
    const s = inv.slots[selected];
    if (s) {
      const n = e.ctrlKey ? s.count : 1;
      throwItem(s.id, n, s.dur);
      if (player.survival) { s.count -= n; if (s.count <= 0) inv.slots[selected] = null; }
      ui.renderHotbar();
    }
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
// Opens or closes the block hit, unless its new panel would overlap the player or a mob.
function toggleBlock(b) {
  const [x, y, z] = b.hit;
  const blocked = (p, boxes) => player.overlapsBlock(...p, boxes) || entities.mobs.some((m) => m.overlapsBlock(...p, boxes));
  const r = toggleAt(world, x, y, z, blocked);
  if (!r) return false;
  audio.play('door', { mat: BLOCKS[b.id].sound === 'wood' ? 'wood' : 'metal', open: r.open, pos: [x + 0.5, y + 0.5, z + 0.5] });
  return true;
}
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
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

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
    mouse.right = true; mouse.placeCd = 0; mouse.useBlocked = fireUseItem();
    // After mods have had their say: a crafting table, furnace or chest opens; a door opens or closes.
    if (!mouse.useBlocked) {
      const h = lookHit();
      if (h && opensScreen(h.block)) openBlock(...h.block.hit);
      // A press on a door is spent on it: holding on does not go on to build (or eat) behind it.
      else if (h && toggles(h.block)) { toggleBlock(h.block); mouse.useBlocked = true; }
      // A bucket acts once per press: holding on neither pours what it scooped nor scoops what it
      // poured. A press with a bucket that did nothing (nothing in reach to scoop or pour on) is not spent.
      else if (heldBucket()) mouse.useBlocked = useBucket();
    }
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
  selectSlot(selected + (e.deltaY > 0 ? 1 : -1));
}, { passive: true });

// ---------- Interaction ----------
const heldTool = () => {
  const s = inv.slots[selected];
  return s && ITEMS[s.id]?.tool ? { slot: s, ...ITEMS[s.id].tool } : null;
};

function useTool() {
  if (!player.survival) return;
  const t = heldTool();
  if (!t) return;
  t.slot.dur--;
  if (t.slot.dur <= 0) {
    inv.slots[selected] = null;
    audio.play('break', { mat: 'wood' });
    ui.toast('Your tool broke!');
  }
  ui.renderHotbar();
}

function canHarvest(def) {
  return canHarvestWith(def, heldTool());
}

function breakTime(def) {
  if (def.hardness <= 0) return 0.05;
  const t = heldTool();
  const speed = t && t.type === def.tool ? t.speed : 1;
  return (def.hardness * (canHarvest(def) ? 1.5 : 5)) / speed;
}

function lookHit() {
  const eye = player.eye(), dir = player.look();
  const blockHit = raycast(world, eye, dir, REACH);
  const mobHit = entities.hitTest(eye, dir, REACH - 1.5);
  if (mobHit && (!blockHit || mobHit.t < blockHit.t)) return { mob: mobHit.mob };
  return blockHit ? { block: blockHit } : null;
}

function tryAttack() {
  const h = lookHit();
  audio.play('swing');
  if (!h || !h.mob || mouse.attackCd > 0) return;
  const t = heldTool();
  const dmg = t ? t.dmg : 1;
  entities.hurtMob(h.mob, dmg, player.pos);
  audio.play('hit', { pos: h.mob.pos });
  mouse.attackCd = 0.45;
  player.exhaustion += 0.1;
  if (t) useTool();
}

const mining = { key: null, progress: 0, digTimer: 0, creativeCd: 0, hit: null };
const harvestHints = new Set();

function breakBlock(hit) {
  const [x, y, z] = hit.hit;
  const def = BLOCKS[hit.id];
  if (!world.setBlock(x, y, z, B.AIR)) return;
  emitModEvent('blockBroken', { x, y, z, id: hit.id, by: null });
  track('break', { id: hit.id });
  const crop = harvestKey(def);
  if (crop) track('harvest', crop);
  audio.play('break', { mat: def.sound, pos: [x + 0.5, y + 0.5, z + 0.5] });
  entities.spawnParticles(hit.id, x, y, z);
  if (player.survival) {
    if (canHarvest(def)) for (const [id, n] of blockDrops(hit.id)) entities.spawnItem(id, n, x + 0.5, y + 0.3, z + 0.5);
    else if (def.tool && def.tier) {
      // Say why nothing dropped, each message once a session: no tool of the kind, or one too weak.
      const t = heldTool();
      const msg = t && t.type === def.tool ? `This needs a better ${def.tool}.` : `This needs a ${def.tool}.`;
      if (!harvestHints.has(msg)) { harvestHints.add(msg); ui.toast(msg); }
    }
    player.exhaustion += 0.005;
    if (def.hardness > 0) useTool();
  }
}

function updateMining(dt, hit) {
  mining.creativeCd -= dt;
  if (!mouse.left || !hit || !hit.block) { mining.key = null; mining.progress = 0; mining.hit = null; return; }
  const b = hit.block;
  const def = BLOCKS[b.id];
  const key = b.hit.join(',');
  if (key !== mining.key) { mining.key = key; mining.progress = 0; }
  mining.hit = b;
  if (def.hardness < 0) return;
  if (!player.survival) {
    if (mining.creativeCd <= 0) { breakBlock(b); mining.creativeCd = 0.22; mining.key = null; }
    return;
  }
  mining.progress += dt / breakTime(def);
  mining.digTimer -= dt;
  if (mining.digTimer <= 0) { mining.digTimer = 0.24; audio.play('dig', { mat: def.sound, pos: b.hit }); }
  if (mining.progress >= 1) { breakBlock(b); mining.key = null; mining.progress = 0; }
}

// Right-click press: mods may react, and may cancel placing/eating for this click.
function fireUseItem() {
  const s = inv.slots[selected];
  const h = lookHit();
  const b = h && h.block;
  let prevented = false;
  emitModEvent('useItem', {
    item: s ? s.id : null, count: s ? s.count : 0,
    hit: b ? { x: b.hit[0], y: b.hit[1], z: b.hit[2], id: b.id, normal: [...b.normal] } : null,
    preventDefault: () => { prevented = true; },
    // 1.4: has a mod that heard this click before already prevented the game's action?
    get defaultPrevented() { return prevented; },
  });
  return prevented;
}

// The light level of the held stack: a block that gives off light (a torch, a lamp) lights the
// player's surroundings while it is held. Items and blocks without light give none.
function handLight() {
  if (player.dead) return 0;
  const s = inv.slots[selected];
  return s && isBlockId(s.id) ? BLOCKS[s.id]?.emit || 0 : 0;
}
/** What a stack places: a block's own id, or the crop stage an item plants (its `plants`), else null. */
function placeableId(stack) {
  if (!stack) return null;
  if (isBlockId(stack.id)) return stack.id;
  return ITEMS[stack.id]?.plants ?? null;
}
// Would the held stack plant its crop against the block hit (on farmland)?
function plantsAt(b, s) {
  const id = s && !isBlockId(s.id) ? ITEMS[s.id]?.plants : undefined;
  if (id === undefined || !b) return false;
  const pl = placement(b, id);
  return Boolean(pl) && isFarmland(world.getBlock(pl.p[0], pl.p[1] - 1, pl.p[2]));
}
// One right-click action on the block hit (a raycast result): a hoe tills grass or dirt; anything
// else places the held block or plants the held seed. Returns whether it did something.
function useOn(b) {
  if (!b) return false;
  if (heldTool()?.type === 'hoe') {
    // Aiming at a plant (tall grass) tills the ground under it; the plant goes.
    const [x, y, z] = b.hit, under = REPLACEABLE[b.id] && !isFluid(b.id) ? 1 : 0;
    if (!tillAt(world, x, y - under, z)) return false;
    useTool();
    audio.play('dig', { mat: 'dirt', pos: b.hit });
    return true;
  }
  const id = placeableId(inv.slots[selected]);
  if (id === null || !placeBlock(b, id)) return false;
  if (player.survival) { inv.takeOne(selected); ui.renderHotbar(); }
  return true;
}

// The held stack's item when it is a bucket (empty: `scoops`; full: `pours`), else null.
function heldBucket() {
  const s = inv.slots[selected];
  const it = s && !isBlockId(s.id) ? ITEMS[s.id] : null;
  return it && (it.scoops || it.pours !== undefined) ? it : null;
}
// One right-click press with a bucket. An empty one scoops the first source in reach (flowing
// fluid is passed over): the stack loses one, and the full bucket goes into that slot if it is now
// empty, else into the inventory, else to the player's feet. A full one pours a source where a
// block would be placed and the slot becomes an Iron Bucket. In Creative only the world changes.
// b: the block to pour against (a raycast result); default: the block in reach where the player
// looks. Returns whether it did something.
function useBucket(b = raycast(world, player.eye(), player.look(), REACH)) {
  const it = heldBucket();
  if (!it) return false;
  if (it.scoops) {
    const got = scoop(world, player.eye(), player.look(), REACH);
    if (!got) return false;
    // Mods hear of the scooped source (in any mode): never as blockBroken, no fluid is broken as a block.
    emitModEvent('bucketFilled', { x: got.x, y: got.y, z: got.z, id: ITEMS[got.filled].pours, item: got.filled });
    const pos = [got.x + 0.5, got.y + 0.5, got.z + 0.5];
    if (got.filled === I.LAVA_BUCKET) audio.play('place', { mat: 'stone', pos });
    else audio.play('splash', { pos });
    if (player.survival) {
      inv.takeOne(selected);
      if (!inv.slots[selected]) { inv.slots[selected] = { id: got.filled, count: 1 }; inv.seen.add(got.filled); track('item', got.filled); }
      else if (inv.add(got.filled, 1) > 0) dropAtFeet(got.filled, 1);
    }
  } else {
    const p = pour(world, b, it.pours);
    if (!p) return false;
    // Mods hear of the poured source as of any placed block (water from the palette sends the same).
    // Scooping sends bucketFilled instead of blockBroken: no fluid is ever broken as a block.
    emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: it.pours, by: null });
    track('place', { id: it.pours, y: p[1], top: WH - 1 });
    const pos = [p[0] + 0.5, p[1] + 0.5, p[2] + 0.5];
    if (it.pours === B.LAVA) audio.play('place', { mat: 'stone', pos });
    else audio.play('splash', { pos });
    if (player.survival) {
      const left = inv.useUp(selected);
      if (left) dropAtFeet(left.id, left.count);
    }
  }
  ui.renderHotbar();
  return true;
}

let eatTimer = 0;
function updateUse(dt, hit) {
  mouse.placeCd -= dt;
  const s = inv.slots[selected];
  // A hungry player holding food that plants (a carrot) plants it on farmland, and eats it elsewhere.
  const eating = mouse.right && !mouse.useBlocked && s && isFood(s.id) && player.survival && player.hunger < 20
    && !(hit && plantsAt(hit.block, s));
  if (eating) {
    eatTimer += dt;
    if (Math.floor((eatTimer - dt) / 0.27) !== Math.floor(eatTimer / 0.27)) audio.play('eat');
    if (eatTimer >= 1.4) {
      const f = ITEMS[s.id];
      player.eat(f.food, f.sat);
      // A bowl that does not fit back in drops at the feet.
      const left = inv.useUp(selected);
      if (left) dropAtFeet(left.id, left.count);
      audio.play('burp');
      eatTimer = 0;
      ui.renderHotbar();
    }
  } else eatTimer = 0;
  $('eat-bar').hidden = !eating;
  if (eating) $('eat-bar').firstElementChild.style.width = Math.min(100, (eatTimer / 1.4) * 100) + '%';
  if (eating || !mouse.right || mouse.useBlocked || mouse.placeCd > 0 || !hit || !hit.block) return;
  // A held right-click does not build onto a table, furnace, chest or door.
  if (opensScreen(hit.block) || toggles(hit.block)) return;

  mouse.placeCd = 0.22;
  useOn(hit.block);
}

// Where and as what a held block goes when placed against the block hit (a raycast result):
// { p, id, def } or null, plus `also: { p, id }` for a second block placed with it (a door's upper
// half). Slabs go in the top or bottom half, and one slab on the other half of the same kind of
// slab makes the full block; stairs face away from the player, and blocks with a front (furnace,
// chest) towards them; doors, trapdoors and ladders as doors.js says (doorPlacement,
// trapdoorPlacement, ladderPlacement).
// `look` is the way the placer looks (the player's own unless a mod places: api.world.placeBlock);
// `exact` (a mod placing) puts it in the cell beside b.hit even where the block hit is replaceable.
function placement(b, id, look = player.look(), exact = false) {
  let def = BLOCKS[id];
  if (def.door) {
    const d = doorPlacement(world, b, id, look);
    return d && { p: d.lower.p, id: d.lower.id, def: BLOCKS[d.lower.id], also: d.upper };
  }
  if (def.shape === 'trapdoor') {
    const d = trapdoorPlacement(world, b, id, look);
    return d && { p: d.p, id: d.id, def: BLOCKS[d.id] };
  }
  if (def.shape === 'ladder') {
    const d = ladderPlacement(world, b, id);
    return d && { p: d.p, id: d.id, def: BLOCKS[d.id] };
  }
  // A slab onto the inner face of the same kind of slab (the same halves, def.slabs) fills that
  // block, if it has one (def.base): a mod slab whose full block is Stone does not join Stone Slab.
  // A mod placing exactly (api.world.placeBlock) only ever fills its own cell.
  const hitDef = BLOCKS[b.id];
  if (!exact && def.shape === 'slab' && def.base !== undefined && hitDef.slabs === def.slabs && b.normal[1] === (hitDef.half === 'bottom' ? 1 : -1)) {
    return { p: b.hit, id: def.base, def: BLOCKS[def.base], merge: true };
  }
  let p = b.hit.map((v, i) => v + b.normal[i]);
  if (REPLACEABLE[b.id] && !isFluid(b.id) && !exact) p = b.hit;
  const cur = world.getBlock(...p);
  let placeId = id;
  if (def.shape === 'slab') {
    // Top half when clicking a block's underside or the upper half of its side.
    const up = b.normal[1] < 0 || (b.normal[1] === 0 && b.point && b.point[1] - b.hit[1] > 0.5);
    placeId = def.slabs[up ? 'top' : 'bottom'];
    const curDef = BLOCKS[cur];
    if (def.base !== undefined && curDef.slabs === def.slabs && curDef.half !== BLOCKS[placeId].half) {
      return { p, id: def.base, def: BLOCKS[def.base], merge: true };
    }
    def = BLOCKS[placeId];
  } else if (def.shape === 'stairs') {
    const [lx, , lz] = look;
    placeId = def.stairs[facingFromLook(lx, lz)];
    def = BLOCKS[placeId];
  } else if (def.pillars) {
    // A mod pillar (1.4) lies along the axis of the face clicked.
    placeId = def.pillars[b.normal[0] ? 'x' : b.normal[2] ? 'z' : 'y'];
    def = BLOCKS[placeId];
  } else if (def.facings) {
    // A furnace or chest: its front towards the player (the opposite way to stairs).
    const [lx, , lz] = look;
    placeId = def.facings[facingFromLook(-lx, -lz)];
    def = BLOCKS[placeId];
  }
  if (!REPLACEABLE[cur]) return null;
  // A torch goes on the side of a block too (not on the underside).
  if (id === B.TORCH && p !== b.hit && b.normal[1] === 0) {
    if (!solidFace(b.id, faceOf(b.normal))) return null;
    placeId = wallTorchFacing(-b.normal[0], -b.normal[2]);
    def = BLOCKS[placeId];
  } else if (id === B.TORCH && p !== b.hit && b.normal[1] < 0) return null;
  return { p, id: placeId, def };
}

/**
 * Places block `id` against the block hit (a raycast result); returns whether it did. `by` is the
 * mod placing it (api.world.placeBlock, with its `look` and an exact cell), null for the player.
 */
function placeBlock(b, id, look = player.look(), by = null) {
  const pl = placement(b, id, look, by !== null);
  if (!pl) return false;
  const { p, def } = pl;
  // Every block it places (both halves of a door) must be clear of the player and the mobs.
  for (const [q, qid] of [[p, pl.id], ...(pl.also ? [[pl.also.p, pl.also.id]] : [])]) {
    if (!BLOCKS[qid].solid) continue;
    const boxes = blockBoxes(qid);
    if (player.overlapsBlock(...q, boxes)) return false;
    if (entities.mobs.some((m) => m.overlapsBlock(...q, boxes))) return false;
  }
  if (def.support) {
    const below = world.getBlock(p[0], p[1] - 1, p[2]);
    // It stands on a block whose top is whole (not on a bottom slab or the low side of stairs).
    if (!solidFace(below, 2)) return false;
    if (def.shape === 'cross' && ![B.GRASS, B.DIRT, B.SNOW, B.SAND, B.RED_SAND, B.COARSE_DIRT, B.MUD, B.MOSS, B.BLACK_SAND].includes(below)) return false;
  }
  if (def.hang && !hangsFrom(world.getBlock(p[0], p[1] + 1, p[2]))) return false;
  if (def.crop && !isFarmland(world.getBlock(p[0], p[1] - 1, p[2]))) return false; // crops are planted on farmland only
  const before = world.getBlock(...p);
  if (!world.setBlock(...p, pl.id)) return false;
  if (pl.also && !world.setBlock(...pl.also.p, pl.also.id)) { world.setBlock(...p, before); return false; }
  if (by !== null) emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: pl.id, by }, { scripted: true });
  else {
    emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: pl.id, by: null });
    track('place', { id: pl.id, y: p[1], top: WH - 1 });
  }
  audio.play('place', { mat: def.sound, pos: p });
  return true;
}

// api.world.placeBlock (mod API 1.4): what the item places goes into cell x, y, z as the player would
// place it against the side `face` of that cell ([dx, dy, dz] towards the block it rests on),
// looking along `look`. Nothing is taken from the inventory.
function placeAs(by, item, x, y, z, face, look) {
  const id = placeableId({ id: item });
  if (id === null || id === undefined) return false;
  const hit = [x + face[0], y + face[1], z + face[2]];
  const b = { hit, normal: [-face[0], -face[1], -face[2]], id: world.getBlock(...hit) };
  return placeBlock(b, id, look, by);
}

function pickBlock() {
  const h = lookHit();
  if (!h || !h.block) return;
  const id = pickItem(h.block.id, player.survival);
  const at = inv.slots.findIndex((s, i) => i < 9 && s && s.id === id);
  if (at >= 0) selectSlot(at);
  else if (!player.survival) { inv.slots[selected] = { id, count: 64 }; selectSlot(selected); }
}

// ---------- Sky & weather ----------
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function skyState() {
  const ang = timeOfDay * Math.PI * 2;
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

// Once a second while simulating: where the player is, for the biome, depth and height achievements.
let achievementTimer = 0;
function trackPlace() {
  if (player.mode !== 'survival' || player.dead) return;
  const [px, py, pz] = player.pos;
  const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
  track('biome', BIOME_KEYS[world.biomeAt(x, z)]);
  const u = world.terrain.under(x, y, z);
  if (u !== 0) track('under', UNDER_KEYS[u - 1]);
  if (!player.onGround) return;
  track('y', { y: py, sea: world.sea });
  const island = world.terrain.sample(x, z).island;
  if (island && py >= island.base) track('island');
}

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

  if (state === 'playing') emitModEvent('tick', { dt });
  if (ready) noteArmor();
  const allLoaded = updateChunks(state === 'playing' ? 5 : 14);
  if (!ready) {
    const c = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    if (allLoaded || (c && c.meshed && elapsed > 2)) {
      ready = true;
      emitModEvent('ready', {});
      $('play').textContent = save?.player ? 'Resume' : 'Play';
      $('play').disabled = false;
      }
  }

  const sk = skyState();
  const simulating = ready && (state === 'playing' || state === 'inventory');
  let hit = null;
  if (simulating) {
    timeOfDay = (timeOfDay + dt / DAY_LENGTH) % 1;
    const pc = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    const active = state === 'playing';
    if (pc && pc.meshed) {
      const prev = [player.pos[0], player.pos[2]];
      player.update(dt, {
        forward: active && (held('forward') || keys.has('ArrowUp')),
        back: active && (held('back') || keys.has('ArrowDown')),
        left: active && (held('left') || keys.has('ArrowLeft')),
        right: active && (held('right') || keys.has('ArrowRight')),
        jump: active && held('jump'),
        down: active && sneaking(),
        sprint: active && sprinting(),
      });
      // Peaceful: hunger and health refill on their own.
      if (difficulty === 'peaceful' && player.survival && !player.dead) {
        player.exhaustion = 0;
        player.hunger = Math.min(20, player.hunger + dt * 0.5);
        player.peacefulRegen = (player.peacefulRegen || 0) + dt;
        if (player.peacefulRegen >= 2) { player.peacefulRegen = 0; player.health = Math.min(20, player.health + 1); }
      }
      track('distance', Math.hypot(player.pos[0] - prev[0], player.pos[2] - prev[1]));
      if (player.onGround && !player.inWater) {
        stepDist += Math.hypot(player.pos[0] - prev[0], player.pos[2] - prev[1]);
        if (stepDist > 2.1) { stepDist = 0; audio.play('step', { mat: BLOCKS[player.groundBlock()].sound }); }
      }
      if (player.inWater && !wasInWater && player.vel[1] < -3) audio.play('splash');
      wasInWater = player.inWater;
    }
    if (player.pos[1] < -40) {
      if (player.survival) player.damage(1000, null, 'void'); else placeAtSpawn();
    }
    achievementTimer += dt;
    if (achievementTimer >= 1) { achievementTimer = 0; trackPlace(); }
    mouse.attackCd -= dt;
    if (active && !player.dead) {
      hit = lookHit();
      updateMining(dt, hit);
      updateUse(dt, hit);
    } else { mining.key = null; mining.progress = 0; }
    world.tick(dt);
    world.tickFurnaces(dt);
    if (ui.open) ui.tickScreen();
    world.randomTicks(dt, Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4, Math.random);
    entities.update(dt, { day: sk.day, mode: player.mode, peaceful: difficulty === 'peaceful', mobDamage: DIFFICULTIES[difficulty].mobDamage });
    weather.update(dt, player.eye());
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
  const fogFar = Math.max(24, settings.renderDist * 16 - 8) * (1 - 0.35 * weather.amount);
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
  renderer.render({
    proj: perspective(fovNow * Math.PI / 180, canvas.width / canvas.height, 0.05, 1200),
    view: viewMatrix(player.yaw, player.pitch, eye),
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
    const hours = Math.floor((timeOfDay * 24 + 6) % 24), mins = Math.floor((timeOfDay * 1440) % 60);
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

// The running game, for the mod API (see modding.js).
connectGame({
  worldId,
  world, player, inv, entities,
  selected: () => selected,
  getTime: () => timeOfDay,
  setTime: (t) => { timeOfDay = t; },
  sound: (name, opts) => audio.play(name, opts),
  toast: (text) => ui.toast(text),
  refresh: () => ui.renderHotbar(),
  sneaking: () => sneaking(),
  raycast: (reach) => {
    const h = raycast(world, player.eye(), player.look(), Math.max(0, Math.min(64, reach)));
    return h ? { x: h.hit[0], y: h.hit[1], z: h.hit[2], id: h.id, normal: [...h.normal] } : null;
  },
  wearTool: (n) => { for (let i = 0; i < n; i++) useTool(); },
  heldTool: () => heldTool(),
  placeAs,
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
  // A mod's own achievement (api.achievements): earned only in Survival, as the game's are.
  grantAchievement: (id) => {
    if (player.mode !== 'survival' || !tracker.grant(id)) return false;
    unlocked([id]);
    return true;
  },
  hasAchievement: (id) => tracker.has(id),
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
});

// Exposed for debugging and automated smoke tests.
window.game = {
  world, player, inv, entities, weather, ui, settings, renderer, pool, chunkWork, audio,
  get state() { return state; }, get ready() { return ready; },
  get difficulty() { return difficulty; },
  // Whether the current right-click press is spent (a door, a bucket that acted, a mod): for tests.
  get useBlocked() { return mouse.useBlocked; },
  achievements: { tracker, track, record: () => readRecord() },
  setTime: (t) => { timeOfDay = t; },
  breakBlock, placeAtSpawn, spawnAt, placeBlock, pickBlock, lookHit, placeableId,
  openBlock: (x, y, z) => openBlock(x, y, z),
  // One right-click press on a look hit (lookHit()'s result, or a raycast result; default: where the
  // player looks): mods' useItem first, then open a block's screen, open or close a door, scoop or
  // pour with a bucket (scooping always aims where the player looks), till, place or plant. For tests.
  // Returns whether something happened (always a boolean).
  useHeld: (hit = lookHit()) => {
    const b = hit && (hit.block || (Array.isArray(hit.hit) ? hit : null));
    if (fireUseItem()) return false;
    if (b && opensScreen(b)) return Boolean(openBlock(...b.hit));
    if (b && toggles(b)) return Boolean(toggleBlock(b));
    if (heldBucket()) return Boolean(useBucket(b));
    return Boolean(useOn(b));
  },
};

// Blockhaven — game loop, input, survival/creative rules, saving and UI glue.
import { World, CS, WH, SEA, LIT, BIOME, BIOME_NAMES } from './world.js';
import { buildMesh } from './mesher.js';
import { Renderer, perspective, viewMatrix } from './renderer.js';
import { BLOCKS, B, T, SOLID, REPLACEABLE, isWater, blockDrops, DEFAULT_HOTBAR } from './blocks.js';
import { ITEMS, Inventory, itemDef, isFood, I } from './items.js';
import { buildAtlas, TILE } from './textures.js';
import { Player } from './player.js';
import { raycast } from './physics.js';
import { EntityManager } from './entities.js';
import { Weather, precipitationMesh } from './weather.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { FACES } from './mesher.js';
import { emit as emitModEvent, loadedMods, connectGame } from './modding.js';
import { loadSettings, saveSettings as storeSettings, KEY_ACTIONS, keyLabel, SETTINGS } from './settings.js';
import { buildSettingsScreen } from './settings-ui.js';
import * as worlds from './worlds.js';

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

// ---------- Saved worlds ----------
// See worlds.js. The page plays one world; switching worlds reloads it with another.
worlds.migrate();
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

const world = new World(seed, save?.mods);
const player = new Player(world);
player.mode = params.get('mode') || save?.mode || pending?.mode || 'survival';
const DIFFICULTIES = {
  peaceful: { label: 'Peaceful', hint: 'No Hollows. Health and hunger refill on their own.', mobDamage: 0 },
  easy: { label: 'Easy', hint: 'Hollows hit for 1 heart.', mobDamage: 2 },
  normal: { label: 'Normal', hint: 'Hollows hit for 1½ hearts.', mobDamage: 3 },
  hard: { label: 'Hard', hint: 'Hollows hit for 2½ hearts.', mobDamage: 5 },
};
let difficulty = DIFFICULTIES[save?.difficulty] ? save.difficulty : DIFFICULTIES[pending?.difficulty] ? pending.difficulty : 'normal';
const inv = new Inventory(save?.inv);
if (!save) {
  if (player.mode === 'creative') DEFAULT_HOTBAR.forEach((id, i) => { inv.slots[i] = { id, count: 64 }; });
}
let selected = save?.selected ?? 0;
let timeOfDay = save?.time ?? 0.03;
const audio = new Audio();
const weather = new Weather(save?.weather);
const entities = new EntityManager(world, player, audio);

// ---------- Spawning ----------
function findSpawn() {
  let x = 0, z = 0, dx = 0, dz = -1;
  for (let i = 0; i < 6000; i++) {
    const cl = world.climate(x * 8, z * 8);
    if (cl.base > SEA + 3 && cl.base < SEA + 30 && cl.biome !== BIOME.DESERT && cl.biome !== BIOME.BADLANDS && cl.biome !== BIOME.MOUNTAINS) {
      return [x * 8 + 0.5, z * 8 + 0.5];
    }
    if (x === z || (x < 0 && x === -z) || (x > 0 && x === 1 - z)) [dx, dz] = [-dz, dx];
    x += dx; z += dz;
  }
  return [0.5, 0.5];
}

let spawn = save?.spawn ?? findSpawn();
function placeAtSpawn() {
  world.ensure(Math.floor(spawn[0]) >> 4, Math.floor(spawn[1]) >> 4, LIT);
  player.pos = [spawn[0], world.topSolidY(Math.floor(spawn[0]), Math.floor(spawn[1])) + 1.01, spawn[1]];
  player.vel = [0, 0, 0];
}
if (save?.player) {
  const p = save.player;
  player.pos = [p.x, p.y, p.z];
  player.yaw = p.yaw; player.pitch = p.pitch; player.fly = !!p.fly && player.mode === 'creative';
  player.health = p.health ?? 20; player.hunger = p.hunger ?? 20;
  player.saturation = p.saturation ?? 5; player.air = p.air ?? 10;
  world.ensure(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4, LIT);
} else placeAtSpawn();

let saving = true; // off once this world is deleted
let saveError = '';
function writeSave() {
  if (!saving) return;
  try {
    worlds.writeSave(worldId, {
      seed, spawn, mode: player.mode, difficulty, inv: inv.serialize(), selected, time: timeOfDay, weather: weather.serialize(),
      player: {
        x: player.pos[0], y: player.pos[1], z: player.pos[2], yaw: player.yaw, pitch: player.pitch, fly: player.fly,
        health: player.health, hunger: player.hunger, saturation: player.saturation, air: player.air,
      },
      mods: world.serializeMods(),
    });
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
}
setInterval(writeSave, 15000);
window.addEventListener('beforeunload', writeSave);

// ---------- Chunk streaming ----------
const OFFSETS = [];
const MAX_DIST = SETTINGS.find((s) => s.key === 'renderDist').max;
for (let dz = -MAX_DIST; dz <= MAX_DIST; dz++) for (let dx = -MAX_DIST; dx <= MAX_DIST; dx++) OFFSETS.push([dx, dz, Math.hypot(dx, dz)]);
OFFSETS.sort((a, b) => a[2] - b[2]);

let lastUnload = 0;
function updateChunks(budgetMs) {
  const t0 = performance.now();
  const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
  for (const [dx, dz, d] of OFFSETS) {
    if (d > settings.renderDist) break;
    const cx = pcx + dx, cz = pcz + dz;
    const c = world.getChunk(cx, cz);
    if (c && c.mesh && !c.dirty) continue;
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) world.ensure(cx + ox, cz + oz, LIT);
    const ch = world.getChunk(cx, cz);
    renderer.setChunkMesh(ch, buildMesh(world, cx, cz));
    ch.dirty = false;
    if (performance.now() - t0 > budgetMs) return false;
  }
  if (t0 - lastUnload > 1000) {
    lastUnload = t0;
    for (const [k, c] of world.chunks) {
      if (Math.hypot(c.cx - pcx, c.cz - pcz) > settings.renderDist + 4) {
        renderer.freeChunk(c);
        world.chunks.delete(k);
      }
    }
  }
  return true;
}

// ---------- UI ----------
const ui = new UI(atlas, {
  inv, player,
  getSelected: () => selected,
  setSelected: (i) => { selected = i; ui.renderHotbar(); },
  mode: () => player.mode,
  dropItem: (id, count, dur) => throwItem(id, count, dur),
  sound: (n) => audio.play(n),
});

entities.onPickup = (id, count, dur) => {
  const left = inv.add(id, count, dur);
  if (left < count) ui.renderHotbar();
  return left;
};
world.onBlockBroken = (x, y, z, id) => {
  if (player.survival) for (const [did, n] of blockDrops(id)) entities.spawnItem(did, n, x + 0.5, y + 0.3, z + 0.5);
};
player.onHurt = () => {
  audio.play('hurt');
  if (!settings.hurtFlash) return;
  const el = $('hurt-overlay');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 120);
};
player.onDeath = () => {
  state = 'dead';
  document.exitPointerLock();
  $('death').hidden = false;
};
player.onLand = (fall) => {
  if (fall > 1.2) audio.play('step', { mat: BLOCKS[player.groundBlock()].sound, vol: 1.5 });
};
weather.onThunder = (delay, dist) => setTimeout(() => audio.play('thunder', { vol: Math.max(0.4, 1.2 - dist / 150), crack: dist < 60 ? 1 : 0.3 }), delay * 1000);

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

function applyUiScale() {
  const v = settings.uiScale;
  // Auto: 100% at 1280×760, larger on big windows, never below 80%.
  const scale = v === 'auto' ? Math.max(0.8, Math.min(2, Math.min(innerWidth / 1280, innerHeight / 760))) : v / 100;
  document.documentElement.style.setProperty('--ui', String(Math.round(scale * 100) / 100));
}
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
    // The desktop app switches the framerate limit off at startup, so it keeps this choice.
    case 'maxFps': window.blockhavenHost?.setUnlimitedFps?.(settings.maxFps === -1); break;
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
    [k('inventory'), 'inventory & crafting'],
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

// Fullscreen follows the window. The desktop app sets and remembers it itself (desktop/main.js);
// a browser tab uses the page's fullscreen, which browsers only allow after a click.
const host = window.blockhavenHost;
const liveSettings = {
  get: (key) => {
    if (key !== 'fullscreen') return undefined;
    return host?.isFullscreen ? host.isFullscreen() : Boolean(document.fullscreenElement);
  },
  set: (key, on) => {
    if (key !== 'fullscreen') return;
    if (host?.setFullscreen) { host.setFullscreen(on); return; }
    const p = on ? document.documentElement.requestFullscreen?.() : document.exitFullscreen?.();
    if (p && p.catch) p.catch(() => {});
  },
};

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
  onChange: (key) => { applySetting(key); saveSettings(); },
});
const refreshIfOpen = () => { if (!$('settings-panel').hidden) settingsScreen.refresh(); };
document.addEventListener('fullscreenchange', refreshIfOpen);
host?.onFullscreenChange?.(refreshIfOpen);

const showPanel = (id) => {
  for (const p of ['main-panel', 'settings-panel', 'worlds-panel', 'newworld-panel']) $(p).hidden = p !== id;
};
$('open-settings').addEventListener('click', () => { settingsScreen.refresh(); showPanel('settings-panel'); });
$('open-worlds').addEventListener('click', () => { renderWorldList(); showPanel('worlds-panel'); });
$('open-newworld').addEventListener('click', () => {
  $('nw-name').value = '';
  $('nw-name').placeholder = worlds.uniqueName();
  $('nw-seed').value = '';
  showPanel('newworld-panel');
  $('nw-name').focus();
});
document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.back === 'worlds') renderWorldList();
  showPanel(b.dataset.back === 'worlds' ? 'worlds-panel' : 'main-panel');
}));

// Leaves this world (saved) and loads another.
function openWorld(id) {
  writeSave();
  worlds.setCurrentWorld(id);
  location.href = location.pathname;
}
$('create-world').addEventListener('click', () => {
  const mode = document.querySelector('input[name=nw-mode]:checked').value;
  const s = $('nw-seed').value.trim();
  const entry = worlds.createWorld({
    name: worlds.cleanName($('nw-name').value, worlds.uniqueName()),
    mode, difficulty: $('nw-difficulty').value, seed: s || null,
  });
  openWorld(entry.id);
});
$('nw-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('create-world').click(); });

const timeAgo = (t) => {
  if (!t) return 'never played';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'played just now';
  if (m < 60) return `played ${m} min ago`;
  if (m < 60 * 24) return `played ${Math.round(m / 60)} h ago`;
  return `played ${new Date(t).toLocaleDateString()}`;
};
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// The Worlds screen: play, rename or delete each saved world.
function renderWorldList() {
  const list = $('world-list');
  list.replaceChildren();
  for (const w of worlds.listWorlds()) {
    const here = w.id === worldId;
    const row = el('div', `world-row${here ? ' current' : ''}`);
    const info = el('div', 'world-text');
    const name = el('b', 'world-title', w.name);
    const details = [w.mode === 'creative' ? 'Creative' : 'Survival', DIFFICULTIES[w.difficulty]?.label || 'Normal', here ? 'open now' : timeAgo(w.lastPlayed)];
    info.append(name, el('span', 'world-meta', details.join(' · ')));
    const actions = el('div', 'world-actions');
    const play = el('button', 'small primary', here ? 'Back to it' : 'Play');
    play.addEventListener('click', () => (here ? showPanel('main-panel') : openWorld(w.id)));
    const rename = el('button', 'small secondary', 'Rename');
    rename.addEventListener('click', () => startRename(w, info, actions));
    const del = el('button', 'small danger', 'Delete');
    del.addEventListener('click', () => confirmDelete(w, row, actions));
    actions.append(play, rename, del);
    row.append(info, actions);
    list.append(row);
  }
}

function startRename(w, info, actions) {
  const input = el('input', 'world-rename');
  input.type = 'text';
  input.maxLength = worlds.MAX_NAME;
  input.value = w.name;
  input.setAttribute('aria-label', 'World name');
  info.firstChild.replaceWith(input);
  actions.hidden = true;
  input.focus();
  input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    if (keep) {
      worlds.renameWorld(w.id, input.value);
      if (w.id === worldId) updateWorldInfo();
    }
    renderWorldList();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function confirmDelete(w, row, actions) {
  const ask = el('div', 'world-confirm');
  ask.append(el('span', null, `Delete "${w.name}" forever?`));
  const yes = el('button', 'small danger', 'Delete');
  const no = el('button', 'small secondary', 'Cancel');
  ask.append(yes, no);
  actions.replaceWith(ask);
  no.addEventListener('click', renderWorldList);
  yes.addEventListener('click', () => {
    worlds.deleteWorld(w.id);
    if (w.id !== worldId) { renderWorldList(); return; }
    // The open world is gone: stop saving it, and go to the next one (or a fresh world).
    saving = false;
    const next = worlds.listWorlds()[0];
    worlds.setCurrentWorld(next ? next.id : worlds.createWorld({ name: worlds.uniqueName() }).id);
    location.href = location.pathname;
  });
}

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

function lock() {
  audio.init();
  const p = canvas.requestPointerLock?.();
  if (p && p.catch) p.catch(() => {});
}
$('play').addEventListener('click', () => { if (ready) lock(); });

// Save and quit. The desktop app closes its window (which quits the game); a browser
// tab can't close itself, so there it saves and says so.
const desktop = Boolean(window.blockhavenHost);
function updateSaveQuit() {
  // On the desktop it's always there (also before playing); in a browser once there's something to save.
  $('save-quit').hidden = !(desktop || $('play').textContent === 'Resume');
  $('save-quit').textContent = desktop ? 'Save and quit' : 'Save game';
}
$('save-quit').addEventListener('click', () => {
  writeSave();
  if (desktop) { window.close(); return; }
  $('save-note').textContent = 'World saved. You can close this tab; it saves on its own too.';
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    state = 'playing';
    menu.hidden = true;
    showPanel('main-panel');
    if (!$('inventory').hidden) ui.closeInventory();
  } else if (state === 'playing') {
    state = 'menu';
    menu.hidden = false;
    $('play').textContent = 'Resume';
    writeSave();
    $('save-note').textContent = 'Your world saves automatically.';
    updateSaveQuit();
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
    if (bound(e.code, 'inventory') || e.code === 'Escape') { e.preventDefault(); ui.closeInventory(); lock(); }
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
  if (bound(e.code, 'inventory')) {
    state = 'inventory';
    keys.clear();
    mouse.left = mouse.right = false;
    ui.openInventory();
    document.exitPointerLock();
  }
});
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
  if (e.button === 2) { mouse.right = true; mouse.placeCd = 0; mouse.useBlocked = fireUseItem(); }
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
  if (!def.tool || !def.tier) return true;
  const t = heldTool();
  return !!t && t.type === def.tool && t.tier >= def.tier;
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

function breakBlock(hit) {
  const [x, y, z] = hit.hit;
  const def = BLOCKS[hit.id];
  if (!world.setBlock(x, y, z, B.AIR)) return;
  emitModEvent('blockBroken', { x, y, z, id: hit.id });
  audio.play('break', { mat: def.sound, pos: [x + 0.5, y + 0.5, z + 0.5] });
  entities.spawnParticles(hit.id, x, y, z);
  if (player.survival) {
    if (canHarvest(def)) for (const [id, n] of blockDrops(hit.id)) entities.spawnItem(id, n, x + 0.5, y + 0.3, z + 0.5);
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
  });
  return prevented;
}

let eatTimer = 0;
function updateUse(dt, hit) {
  mouse.placeCd -= dt;
  const s = inv.slots[selected];
  const eating = mouse.right && !mouse.useBlocked && s && isFood(s.id) && player.survival && player.hunger < 20;
  if (eating) {
    eatTimer += dt;
    if (Math.floor((eatTimer - dt) / 0.27) !== Math.floor(eatTimer / 0.27)) audio.play('eat');
    if (eatTimer >= 1.4) {
      const f = ITEMS[s.id];
      player.eat(f.food, f.sat);
      inv.takeOne(selected);
      audio.play('burp');
      eatTimer = 0;
      ui.renderHotbar();
    }
  } else eatTimer = 0;
  $('eat-bar').hidden = !eating;
  if (eating) $('eat-bar').firstElementChild.style.width = Math.min(100, (eatTimer / 1.4) * 100) + '%';
  if (eating || !mouse.right || mouse.useBlocked || mouse.placeCd > 0 || !hit || !hit.block) return;

  mouse.placeCd = 0.22;
  if (!s || s.id >= 256) return;
  const id = s.id;
  const b = hit.block;
  let p = b.hit.map((v, i) => v + b.normal[i]);
  if (REPLACEABLE[b.id] && !isWater(b.id)) p = b.hit;
  const cur = world.getBlock(...p);
  if (!REPLACEABLE[cur]) return;
  const def = BLOCKS[id];
  if (def.solid) {
    if (player.overlapsBlock(...p)) return;
    if (entities.mobs.some((m) => m.overlapsBlock(...p))) return;
  }
  if (def.support) {
    const below = world.getBlock(p[0], p[1] - 1, p[2]);
    if (!SOLID[below]) return;
    if (def.shape === 'cross' && ![B.GRASS, B.DIRT, B.SNOW, B.SAND, B.RED_SAND].includes(below)) return;
  }
  if (!world.setBlock(...p, id)) return;
  emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id });
  audio.play('place', { mat: def.sound, pos: p });
  if (player.survival) { inv.takeOne(selected); ui.renderHotbar(); }
}

function pickBlock() {
  const h = lookHit();
  if (!h || !h.block) return;
  let id = h.block.id;
  if (id === B.GRASS || id === B.SNOW) id = player.survival ? B.DIRT : id;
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

const CLOUD_Y = 150, CLOUD_CELL = 12;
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

function precipitationType() {
  const b = world.biomeAt(Math.floor(player.pos[0]), Math.floor(player.pos[2]));
  if (b === BIOME.DESERT || b === BIOME.BADLANDS) return null;
  if (b === BIOME.TUNDRA || b === BIOME.TAIGA || (b === BIOME.MOUNTAINS && player.pos[1] > SEA + 45)) return 'snow';
  return 'rain';
}

function crackMesh(hit, progress) {
  if (!hit || progress <= 0) return null;
  const stage = Math.min(9, Math.floor(progress * 10));
  const tile = T.CRACK0 + stage;
  const [x, y, z] = hit.hit;
  const e = 0.004;
  const out = [];
  const l = world.getLight(x + hit.normal[0], y + hit.normal[1], z + hit.normal[2]);
  for (const f of FACES) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = f.c[k];
      out.push(x + (c[0] ? 1 + e : -e), y + (c[1] ? 1 + e : -e), z + (c[2] ? 1 + e : -e),
        ((tile % 16) * 16 + (c[3] ? 15.99 : 0.01)) / 256, (Math.floor(tile / 16) * 16 + (c[4] ? 15.99 : 0.01)) / 256,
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

function frame(now) {
  // Max framerate: skip display frames until enough time has passed.
  if (settings.maxFps > 0 && now - last < 1000 / settings.maxFps - 1.5) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  elapsed += dt;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 0.5) { fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }

  if (state === 'playing') emitModEvent('tick', { dt });
  const allLoaded = updateChunks(state === 'playing' ? 5 : 14);
  if (!ready) {
    const c = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    if (allLoaded || (c && c.mesh && elapsed > 2)) {
      ready = true;
      emitModEvent('ready', {});
      $('play').textContent = save?.player ? 'Resume' : 'Play';
      $('play').disabled = false;
      updateSaveQuit();
    }
  }

  const sk = skyState();
  const simulating = ready && (state === 'playing' || state === 'inventory');
  let hit = null;
  if (simulating) {
    timeOfDay = (timeOfDay + dt / DAY_LENGTH) % 1;
    const pc = world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
    const active = state === 'playing';
    if (pc && pc.mesh) {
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
      if (player.onGround && !player.inWater) {
        stepDist += Math.hypot(player.pos[0] - prev[0], player.pos[2] - prev[1]);
        if (stepDist > 2.1) { stepDist = 0; audio.play('step', { mat: BLOCKS[player.groundBlock()].sound }); }
      }
      if (player.inWater && !wasInWater && player.vel[1] < -3) audio.play('splash');
      wasInWater = player.inWater;
    }
    if (player.pos[1] < -40) {
      if (player.survival) player.damage(1000); else placeAtSpawn();
    }
    mouse.attackCd -= dt;
    if (active && !player.dead) {
      hit = lookHit();
      updateMining(dt, hit);
      updateUse(dt, hit);
    } else { mining.key = null; mining.progress = 0; }
    world.tick(dt);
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

  // Render
  renderer.resize();
  let sky = sk.sky;
  const fogFar = Math.max(24, settings.renderDist * 16 - 8) * (1 - 0.35 * weather.amount);
  let fog = [fogFar * 0.5, fogFar];
  if (player.headInWater) {
    sky = mix(sky, [0.05, 0.18, 0.45], 0.85).map((v) => v * (0.3 + 0.7 * sk.skyMul));
    fog = [1, 26];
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
    chunks: world.chunks.values(),
    target,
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
      `biome ${BIOME_NAMES[world.biomeAt(Math.floor(p[0]), Math.floor(p[2]))]}  light sky ${fl.sky} block ${fl.block}\n` +
      `chunks ${world.chunks.size}  creatures ${entities.mobs.length}  items ${entities.items.length}\n` +
      `time ${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}  weather ${weather.type} (${weather.amount.toFixed(2)})\n` +
      `${player.mode}  seed ${seed}` + (hit && hit.block ? `\nlooking at ${BLOCKS[hit.block.id].name}` : hit && hit.mob ? `\nlooking at ${hit.mob.def.name}` : '');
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
  tileColor: (() => {
    const cache = new Map();
    return (tile) => {
      if (!cache.has(tile)) {
        const d = atlas.getContext('2d').getImageData((tile % 16) * TILE, Math.floor(tile / 16) * TILE, TILE, TILE).data;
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
  world, player, inv, entities, weather, ui, settings,
  get state() { return state; }, get ready() { return ready; },
  get difficulty() { return difficulty; },
  setTime: (t) => { timeOfDay = t; },
  breakBlock, placeAtSpawn,
};

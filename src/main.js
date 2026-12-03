// Blockhaven — game loop, input, UI and save/load.
import { World, CS, WATER_LEVEL } from './world.js';
import { buildMesh } from './mesher.js';
import { Renderer, perspective, viewMatrix } from './renderer.js';
import { BLOCKS, B, PLACEABLE, DEFAULT_HOTBAR } from './blocks.js';
import { buildAtlas, makeIcon } from './textures.js';
import { Player, raycast } from './player.js';

const SAVE_KEY = 'blockhaven-save-v1';
const DAY_LENGTH = 600; // seconds per full day
const REACH = 6;

const $ = (id) => document.getElementById(id);
const canvas = $('game');

let renderer;
try {
  renderer = new Renderer(canvas);
} catch (e) {
  $('play').textContent = 'WebGL2 unavailable';
  $('play').disabled = true;
  throw e;
}
const atlas = buildAtlas();
renderer.setAtlas(atlas);

// ---------- Save / load ----------
let save = null;
try { save = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { save = null; }
const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) | 0 : save?.seed ?? (Math.random() * 2 ** 31) | 0;
if (save && save.seed !== seed) save = null;

const world = new World(seed, save?.mods);
const player = new Player(world);
let hotbar = save?.hotbar?.length === 9 ? save.hotbar : [...DEFAULT_HOTBAR];
let selected = save?.selected ?? 0;
let timeOfDay = save?.time ?? 0.06;
let renderDist = save?.renderDist ?? 8;

function ensureArea(x, z) {
  const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!world.getChunk(cx + dx, cz + dz)) world.generate(cx + dx, cz + dz);
  }
}

function findSpawn() {
  // Walk outward in a spiral until we find dry, non-desert land.
  let x = 0, z = 0, dx = 0, dz = -1;
  for (let i = 0; i < 4000; i++) {
    const info = world.terrainInfo(x * 8, z * 8);
    if (info.h > WATER_LEVEL + 2 && info.h < 60 && !info.desert) return [x * 8 + 0.5, z * 8 + 0.5];
    if (x === z || (x < 0 && x === -z) || (x > 0 && x === 1 - z)) [dx, dz] = [-dz, dx];
    x += dx; z += dz;
  }
  return [0.5, 0.5];
}

function respawn() {
  const [sx, sz] = save?.spawn ?? findSpawn();
  ensureArea(sx, sz);
  player.pos = [sx, world.topSolidY(Math.floor(sx), Math.floor(sz)) + 1.01, sz];
  player.vel = [0, 0, 0];
  return [sx, sz];
}

let spawn;
if (save?.player) {
  const p = save.player;
  player.pos = [p.x, p.y, p.z];
  player.yaw = p.yaw;
  player.pitch = p.pitch;
  player.fly = !!p.fly;
  spawn = save.spawn;
  ensureArea(p.x, p.z);
} else {
  spawn = respawn();
}

function writeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      seed, spawn, hotbar, selected, time: timeOfDay, renderDist,
      player: { x: player.pos[0], y: player.pos[1], z: player.pos[2], yaw: player.yaw, pitch: player.pitch, fly: player.fly },
      mods: world.serializeMods(),
    }));
  } catch (e) {
    console.warn('Save failed', e);
  }
}
setInterval(writeSave, 15000);
window.addEventListener('beforeunload', writeSave);

// ---------- Chunk streaming ----------
const OFFSETS = [];
for (let dz = -16; dz <= 16; dz++) for (let dx = -16; dx <= 16; dx++) {
  OFFSETS.push([dx, dz, Math.hypot(dx, dz)]);
}
OFFSETS.sort((a, b) => a[2] - b[2]);

function meshChunk(c) {
  renderer.setChunkMesh(c, buildMesh(world, c.cx, c.cz));
  c.dirty = false;
}

let lastUnload = 0;
function updateChunks(budgetMs) {
  const t0 = performance.now();
  const pcx = Math.floor(player.pos[0] / CS), pcz = Math.floor(player.pos[2] / CS);
  for (const [dx, dz, d] of OFFSETS) {
    if (d > renderDist) break;
    const cx = pcx + dx, cz = pcz + dz;
    const c = world.getChunk(cx, cz);
    if (c && !c.dirty) continue;
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
      if (!world.getChunk(cx + ox, cz + oz)) world.generate(cx + ox, cz + oz);
    }
    meshChunk(world.getChunk(cx, cz));
    if (performance.now() - t0 > budgetMs) return false;
  }
  if (t0 - lastUnload > 1000) {
    lastUnload = t0;
    for (const [k, c] of world.chunks) {
      if (Math.hypot(c.cx - pcx, c.cz - pcz) > renderDist + 3) {
        renderer.freeChunk(c);
        world.chunks.delete(k);
      }
    }
  }
  return true; // everything in range is meshed
}

// ---------- UI ----------
const icons = {};
for (const id of PLACEABLE) icons[id] = makeIcon(atlas, BLOCKS[id]);

const hotbarEl = $('hotbar');
function renderHotbar() {
  hotbarEl.innerHTML = '';
  hotbar.forEach((id, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot' + (i === selected ? ' selected' : '');
    slot.innerHTML = `<img src="${icons[id]}" alt=""><span>${i + 1}</span>`;
    hotbarEl.appendChild(slot);
  });
  const name = $('block-name');
  name.textContent = BLOCKS[hotbar[selected]].name;
  name.classList.remove('fade');
  void name.offsetWidth;
  name.classList.add('fade');
}

const grid = $('inv-grid');
for (const id of PLACEABLE) {
  const b = document.createElement('button');
  b.className = 'inv-item';
  b.title = BLOCKS[id].name;
  b.innerHTML = `<img src="${icons[id]}" alt=""><small>${BLOCKS[id].name}</small>`;
  b.addEventListener('click', () => { hotbar[selected] = id; renderHotbar(); });
  grid.appendChild(b);
}

$('seed').textContent = seed;
$('rd').value = renderDist;
$('rd-val').textContent = renderDist;
$('rd').addEventListener('input', (e) => {
  renderDist = Number(e.target.value);
  $('rd-val').textContent = renderDist;
});
$('newworld').addEventListener('click', () => {
  if (!confirm('Start a new world? Your current world will be erased.')) return;
  window.removeEventListener('beforeunload', writeSave);
  localStorage.removeItem(SAVE_KEY);
  location.href = location.pathname;
});

// state: 'menu' | 'playing' | 'inventory'
let state = 'menu';
let ready = false;
const menu = $('menu'), inv = $('inventory');

function lock() {
  const p = canvas.requestPointerLock?.();
  if (p && p.catch) p.catch(() => {});
}
$('play').addEventListener('click', () => { if (ready) lock(); });

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    state = 'playing';
    menu.hidden = true;
    inv.hidden = true;
  } else if (state === 'playing') {
    state = 'menu';
    menu.hidden = false;
    writeSave();
  }
});

// ---------- Input ----------
const keys = new Set();
const mouse = { left: false, right: false, cooldown: 0 };
let lastSpace = 0;
let showDebug = false;

window.addEventListener('keydown', (e) => {
  if (state === 'inventory') {
    if (e.code === 'KeyE' || e.code === 'Escape') { e.preventDefault(); lock(); }
    return;
  }
  if (state !== 'playing') return;
  keys.add(e.code);
  if (['Space', 'F3', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space' && !e.repeat) {
    const now = performance.now();
    if (now - lastSpace < 300) player.fly = !player.fly;
    lastSpace = now;
  }
  if (e.code === 'KeyF' && !e.repeat) player.fly = !player.fly;
  if (e.code === 'F3') { showDebug = !showDebug; $('debug').hidden = !showDebug; }
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= 9) { selected = n - 1; renderHotbar(); }
  }
  if (e.code === 'KeyE') {
    state = 'inventory';
    inv.hidden = false;
    document.exitPointerLock();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  const sens = 0.0024;
  player.yaw -= e.movementX * sens;
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - e.movementY * sens));
});
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'playing') return;
  if (e.button === 0) { mouse.left = true; mouse.cooldown = 0; }
  if (e.button === 2) { mouse.right = true; mouse.cooldown = 0; }
  if (e.button === 1) { // pick block
    e.preventDefault();
    const hit = raycast(world, player.eye(), player.look(), REACH);
    if (hit && PLACEABLE.includes(hit.id)) {
      const at = hotbar.indexOf(hit.id);
      if (at >= 0) selected = at; else hotbar[selected] = hit.id;
      renderHotbar();
    }
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) mouse.right = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (state !== 'playing') return;
  selected = (selected + (e.deltaY > 0 ? 1 : 8)) % 9;
  renderHotbar();
}, { passive: true });

function remesh(chunks) {
  for (const c of chunks) if (world.neighborsReady(c.cx, c.cz)) meshChunk(c);
}

function interact(dt) {
  mouse.cooldown -= dt;
  if (mouse.cooldown > 0 || (!mouse.left && !mouse.right)) return;
  const hit = raycast(world, player.eye(), player.look(), REACH);
  if (!hit) return;
  mouse.cooldown = 0.22;
  if (mouse.left) {
    if (!BLOCKS[hit.id].breakable) return;
    remesh(world.setBlock(...hit.hit, B.AIR));
  } else if (mouse.right) {
    const p = hit.hit.map((v, i) => v + hit.normal[i]);
    const id = hotbar[selected];
    const cur = world.getBlock(...p);
    if (cur !== B.AIR && cur !== B.WATER) return;
    if (BLOCKS[id].solid && player.overlapsBlock(...p)) return;
    remesh(world.setBlock(...p, id));
  }
}

// ---------- Sky ----------
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function skyState() {
  const ang = timeOfDay * Math.PI * 2;
  const sunDir = [Math.cos(ang), Math.sin(ang), 0.25];
  const elev = Math.sin(ang);
  const day = clamp01((elev + 0.12) / 0.4);
  const night = [0.02, 0.03, 0.08], noon = [0.53, 0.74, 1.0], dusk = [0.95, 0.55, 0.32];
  let sky = mix(night, noon, day);
  const duskAmt = Math.max(0, 1 - Math.abs(elev) / 0.25) * 0.55;
  sky = mix(sky, dusk, duskAmt);
  return {
    sky, sunDir,
    light: 0.16 + 0.84 * day,
    sunColor: [1.0, 0.95, 0.7, elev > -0.15 ? 1 : 0],
    moonColor: [0.85, 0.88, 0.95, elev < 0.15 ? 0.95 : 0],
    cloudColor: [0.18 + 0.82 * day, 0.18 + 0.82 * day, 0.2 + 0.8 * day, 0.8],
  };
}

const CLOUD_Y = 118, CLOUD_CELL = 12;
let cloudData = null, cloudKey = '';
function buildClouds(t) {
  const drift = t * 1.2;
  const pcx = Math.floor(player.pos[0] / CLOUD_CELL), pcz = Math.floor((player.pos[2] + drift) / CLOUD_CELL);
  const key = pcx + ',' + pcz + ',' + renderDist;
  if (key === cloudKey) return cloudData;
  cloudKey = key;
  const R = Math.ceil((renderDist * 16 * 1.6) / CLOUD_CELL);
  const v = [];
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const gx = pcx + dx, gz = pcz + dz;
    if (world.noise.fbm2(gx * 0.18 + 900, gz * 0.18 - 900, 2) < 0.18) continue;
    const x0 = gx * CLOUD_CELL, z0 = gz * CLOUD_CELL - drift, x1 = x0 + CLOUD_CELL, z1 = z0 + CLOUD_CELL;
    v.push(x0, CLOUD_Y, z0, x1, CLOUD_Y, z0, x1, CLOUD_Y, z1, x0, CLOUD_Y, z0, x1, CLOUD_Y, z1, x0, CLOUD_Y, z1);
  }
  cloudData = new Float32Array(v);
  return cloudData;
}

// ---------- Main loop ----------
let last = performance.now();
let elapsed = 0;
let fps = 0, fpsAcc = 0, fpsFrames = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  elapsed += dt;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 0.5) { fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }

  const allLoaded = updateChunks(state === 'playing' ? 5 : 14);
  if (!ready) {
    const pcx = Math.floor(player.pos[0] / CS), pcz = Math.floor(player.pos[2] / CS);
    const c = world.getChunk(pcx, pcz);
    if (allLoaded || (c && c.mesh && elapsed > 1.5)) {
      ready = true;
      $('play').textContent = save?.player ? 'Resume' : 'Play';
      $('play').disabled = false;
    }
  }

  if (state === 'playing') {
    timeOfDay = (timeOfDay + dt / DAY_LENGTH) % 1;
    const pc = world.getChunk(Math.floor(player.pos[0] / CS), Math.floor(player.pos[2] / CS));
    if (pc) {
      player.update(dt, {
        forward: keys.has('KeyW') || keys.has('ArrowUp'),
        back: keys.has('KeyS') || keys.has('ArrowDown'),
        left: keys.has('KeyA') || keys.has('ArrowLeft'),
        right: keys.has('KeyD') || keys.has('ArrowRight'),
        jump: keys.has('Space'),
        down: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        sprint: player.fly ? keys.has('ControlLeft') || keys.has('KeyR') : keys.has('ShiftLeft') || keys.has('KeyR'),
      });
    }
    if (player.pos[1] < -30) respawn();
    interact(dt);
  }

  renderer.resize();
  const eye = player.eye();
  const sk = skyState();
  let sky = sk.sky;
  const fogFar = Math.max(24, renderDist * 16 - 8);
  let fog = [fogFar * 0.55, fogFar];
  if (player.headInWater) {
    sky = mix(sky, [0.05, 0.18, 0.45], 0.85).map((v) => v * (0.3 + 0.7 * sk.light));
    fog = [1, 28];
  }
  $('water-overlay').classList.toggle('on', player.headInWater);

  const hit = state !== 'menu' ? raycast(world, eye, player.look(), REACH) : null;
  renderer.render({
    proj: perspective((player.fly && keys.has('ControlLeft') ? 80 : 72) * Math.PI / 180, canvas.width / canvas.height, 0.05, 1200),
    view: viewMatrix(player.yaw, player.pitch, eye),
    eye, sky, fog, light: sk.light,
    chunks: world.chunks.values(),
    target: hit ? hit.hit : null,
    sunDir: sk.sunDir, sunColor: sk.sunColor, moonColor: sk.moonColor,
    cloudData: buildClouds(elapsed), cloudColor: sk.cloudColor,
  });

  if (showDebug) {
    const p = player.pos;
    const hours = Math.floor(((timeOfDay * 24) + 6) % 24), mins = Math.floor((timeOfDay * 1440) % 60);
    $('debug').textContent =
      `${fps} fps\nXYZ ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${p[2].toFixed(1)}\n` +
      `chunks ${world.chunks.size}  render ${renderDist}\n` +
      `time ${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}  ${player.fly ? 'flying' : player.onGround ? 'ground' : 'air'}\n` +
      `seed ${seed}${hit ? `\nlooking at ${BLOCKS[hit.id].name} ${hit.hit.join(' ')}` : ''}`;
  }
  requestAnimationFrame(frame);
}

renderHotbar();
requestAnimationFrame(frame);

// Exposed for debugging / automated smoke tests.
window.game = { world, player, get state() { return state; }, get ready() { return ready; }, setTime: (t) => { timeOfDay = t; } };

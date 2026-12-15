// Mod loading and the mod API.
//
// Mods are loaded by boot.js before the game starts, in the order the launcher
// resolved (dependencies first). A mod can provide:
//   - entrypoints.content: a JSON file with { blocks, items, recipes, smelting, fuels, ores, crops, achievements }
//   - entrypoints.main:    an ES module exporting `default` or `init`, called with the API
// Full documentation: the Minecraft-2-Modding-Support repository (docs/api.md).
import { B, BLOCKS, FLOW_BASE, defineBlock, refreshBlockTables, isBlockId, MOD_HIGH_BLOCK_IDS, VANILLA_TILES } from './blocks.js';
import { I, ITEMS, CREATIVE_ITEMS, isKnownItem, itemDef, stackLimit, pickItem, canHarvest, maxDur } from './items.js';
import { RECIPES, SMELTS, FUELS, shaped, smeltResult, fuelTime } from './recipes.js';
import { EXTRA_ORES, GEN_HOOKS } from './world.js';
import { BIOME_KEYS, BIOME_NAMES, BIOMES, UNDER_NAMES } from './biomes.js';
import { WH } from './consts.js';
import { blockDrops } from './blocks.js';
import { EXTRA_TILES, TILE, MAX_TILE } from './textures.js';
import { CROPS } from './content.js';
import { FACINGS } from './shapes.js';
import { REDUCED } from './armor.js';
import { tickCrop } from './farming.js';
import { removeModAchievements, registerAchievement, achievementById, UNDER_KEYS } from './achievements.js';

export const MOD_API_VERSION = '2.0.0';

// Does a mod's modApi range (as the launcher reads it: ^, ~, >=, >, <=, <, =, x-ranges, spaces for
// "and", || for "or") include this game's API? No readable range means no.
const parseV = (t) => {
  const m = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/.exec(t);
  if (!m) return null;
  return [1, 2, 3].map((i) => (m[i] === undefined || /[xX*]/.test(m[i]) ? null : +m[i]));
};
const cmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);
function comparator(c, v) {
  const m = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(c);
  if (!m) return false;
  const p = parseV(m[2]);
  if (!p) return false;
  const lo = p.map((n) => n ?? 0);
  const op = m[1] || '';
  if (op === '' || op === '=') {
    if (p[0] === null) return true;
    if (p[1] === null) return v[0] === p[0];
    if (p[2] === null) return v[0] === p[0] && v[1] === p[1];
    return cmp(v, p) === 0;
  }
  if (op === '>=') return cmp(v, lo) >= 0;
  if (op === '>') return cmp(v, lo) > 0;
  if (op === '<=') return cmp(v, lo) <= 0;
  if (op === '<') return cmp(v, lo) < 0;
  if (op === '~') return cmp(v, lo) >= 0 && v[0] === lo[0] && (p[1] === null || v[1] === lo[1]);
  // ^: the same leftmost non-zero part.
  if (cmp(v, lo) < 0) return false;
  if (lo[0] > 0 || p[1] === null) return v[0] === lo[0];
  if (lo[1] > 0 || p[2] === null) return v[0] === 0 && v[1] === lo[1];
  return cmp(v, lo) === 0;
}
export function supportsApi(range, version = MOD_API_VERSION) {
  if (typeof range !== 'string' || !range.trim()) return false;
  const v = parseV(version).map((n) => n ?? 0);
  return range.split('||').some((alt) => {
    const parts = alt.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').split(/\s+/).filter(Boolean);
    return parts.length > 0 && parts.every((c) => comparator(c, v));
  });
}

// Ids handed to mods, in order. Blocks: 64..255, then 24576..65535 (the world stores 16-bit
// block ids). Items: 1024..16383, then 65536 and up. Textures: the rest of the atlas.
// Mods' high block ids start above the game's own (VANILLA_HIGH). A saved id that is no
// longer in these ranges (say one inside VANILLA_HIGH from snapshot 1) gets a fresh id.
const BLOCK_IDS = [{ first: 64, last: 255 }, MOD_HIGH_BLOCK_IDS];
const ITEM_IDS = [{ first: 1024, last: 16383 }, { first: 65536, last: 2 ** 31 - 1 }];
const TILES = { first: VANILLA_TILES.last + 1, last: MAX_TILE }; // after the game's own tiles
const ID_KEY = 'blockhaven-mod-ids-v2';
const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const TOOLS = ['pickaxe', 'axe', 'shovel', 'sword'];
const ITEM_TOOLS = [...TOOLS, 'hoe']; // an item's tool.type (hoe from 1.3); a block's tool is one of TOOLS
const SHAPES = ['cube', 'cross', 'slab', 'stairs', 'pillar'];
// The blocks a slab or stairs registers (1.3): [name suffix, fields]. The first is the one
// returned, in the creative palette and dropped by the others.
const FORMS = {
  slab: [['', { half: 'bottom' }], ['~top', { half: 'top' }]],
  stairs: FACINGS.map((f, i) => [i ? `~${f}` : '', { facing: f }]),
  // A pillar (1.4) stands upright, or lies along x or z: the top texture on its two ends.
  pillar: [['', { axis: 'y' }], ['~x', { axis: 'x' }], ['~z', { axis: 'z' }]],
};
const ARMOR_SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
const FURNACE_SLOTS = ['input', 'fuel', 'output']; // api.world.container (1.4)
const PANEL_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']; // api.ui.panel (1.4)
const panelMods = new Set(); // mods that have their HUD panel
/** Mods' keys (api.keys.register, 1.4), in load order: { id: '<mod>:<name>', label, defaultKey, fn, modId }. */
export const MOD_KEYS = [];
const KEYS_PER_MOD = 16;
const MEMORY_MAX = 4096; // characters of JSON a block's memory may hold (1.4)
// A block with a front (1.4: a storage block with a front texture): north first, as stairs.
const FACING_FORMS = FACINGS.map((f, i) => [i ? `~${f}` : '', { facing: f }]);
// A mod furnace (1.4): the four facings unlit, then lit ("<key>~lit", "~lit_e", ...).
const FURNACE_FORMS = [...FACING_FORMS, ...FACINGS.map((f, i) => [i ? `~lit_${f}` : '~lit', { facing: f, lit: true }])];
// api.world.placeBlock (1.4): the side of the cell a block rests against, towards that block; and
// the way the placer looks for each facing (n is -z, as shapes.js facingFromLook reads it).
const FACE_VECS = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };
const LOOK_VECS = { n: [0, 0, -1], s: [0, 0, 1], e: [1, 0, 0], w: [-1, 0, 0] };
// A mod crop's stages grow as the game's crops do (farming.js).
const growCrop = (world, x, y, z, rnd) => tickCrop(world, x, y, z, rnd);
const SOUNDS = ['stone', 'dirt', 'grass', 'sand', 'wood', 'glass', 'snow'];
const UI_SOUNDS = ['place', 'break', 'swing', 'hit', 'eat', 'burp', 'splash', 'thunder', 'hurt'];

// ---------- sides (mod API 2.0) ----------
// A mod's script runs on the server side (the engine: the world's rules and every player) and on the
// client side (a player's own game: its screen, keys and the world it draws). A process has one or
// both: a server process the server side, a game on a server the client side, single-player both.
// Each side has its listeners and its connection; main.js (or the server) connects them.
const SIDES = {
  server: { listeners: new Map(), game: null }, // event -> [{ modId, fn }]
  client: { listeners: new Map(), game: null },
};
let processSides = ['server'];
/** The events each side sends. chunkGenerated goes to the side that makes the process's world. */
const SIDE_EVENTS = {
  server: new Set(['ready', 'tick', 'blockBroken', 'blockPlaced', 'useItem', 'craft', 'smelt', 'bucketFilled', 'armorChanged', 'playerJoined', 'playerLeft', 'chunkGenerated']),
  client: new Set(['ready', 'tick', 'chunkGenerated']),
};
/** The server side's connection: what the engine gives mods (engine.modGame). Unit tests may connect a stand-in. */
export function connectServer(g) { SIDES.server.game = g; }
/** The client side's connection: { world, player, inv, selected(), raycast(reach), sneaking(), toast, sound, panel, tileColor, getTime(), worldId }. */
export function connectClient(g) { SIDES.client.game = g; }
const needSide = (side) => {
  const g = SIDES[side].game;
  if (!g) throw new Error('The world is not loaded yet: use the world and player API from the "ready" event or later');
  return g;
};
// ---------- a mod's handlers that fail ----------
// A handler that throws, or returns a promise that rejects (an async handler), is reported once and
// disabled; nothing a mod's handler does may stop the game or a server.
let modLog = (text, err) => console.error(text, err);
/** Where handler failures are reported: fn(text, error). The server sends them to its log. */
export function setModLog(fn) { modLog = fn || ((text, err) => console.error(text, err)); }
function runHandler(list, entry, what, args) {
  if (entry.dead) return;
  const drop = (e) => {
    if (entry.dead) return;
    entry.dead = true;
    const k = list.indexOf(entry);
    if (k >= 0) list.splice(k, 1);
    modLog(`[${entry.modId}] ${what} handler failed and was disabled: ${e?.message ?? e}`, e);
  };
  try {
    const out = entry.fn(...args);
    if (out && typeof out.then === 'function') out.then(null, drop);
  } catch (e) { drop(e); }
}
// Each loaded mod's folder URL, to tell a mod's error (from a timer, say) from the game's.
const modBases = new Map(); // base URL -> mod id
/** The id of the mod whose script an error came from (by its stack), or null. */
export function modOfError(err) {
  const stack = err && typeof err === 'object' && typeof err.stack === 'string' ? err.stack : '';
  if (!stack) return null;
  for (const [base, id] of modBases) if (stack.includes(base)) return id;
  return null;
}

// ---------- messages between the sides (api.net, 2.0) ----------
// A mod's message goes to the same mod's handlers for that name on the other side. The link
// carries it: the host (server process), the remote engine (a game on a server) or localNet
// (single-player). Data is JSON of at most MAX_NET_DATA characters, checked on send and on receipt.
export const MAX_NET_DATA = 4096;
const NET = { server: new Map(), client: new Map() }; // 'mod\nname' -> [{ modId, fn }]
let netLink = null;
/** Connect the messages' carrier: { toServer(mod, name, data), toClient(playerId | null (everyone), mod, name, data) }. */
export function connectNet(link) { netLink = link; }
// The data as it travels (a copy), or undefined when it is not JSON of at most MAX_NET_DATA characters.
function netCopy(data) {
  let text;
  try { text = JSON.stringify(data); } catch { return undefined; }
  if (typeof text !== 'string' || text.length > MAX_NET_DATA) return undefined;
  return JSON.parse(text);
}
/**
 * A message arrived for `side` (from the wire or the local loop): mod and name must be text and
 * data within the limit, else it is dropped. On the server side `ps` is the sender (a PlayerState).
 */
export function receiveNet(side, mod, name, data, ps = null) {
  if (typeof mod !== 'string' || typeof name !== 'string') return;
  const list = NET[side]?.get(`${mod}\n${name}`);
  if (!list || !list.length) return;
  const copy = netCopy(data);
  if (copy === undefined && data !== undefined) return;
  if (side === 'server' && !ps) return;
  for (const entry of [...list].reverse()) {
    runHandler(list, entry, `net "${name}"`, [copy, side === 'server' ? handleFor.get(entry.modId)?.(ps) ?? null : undefined]);
  }
}
/** Single-player's carrier: both sides in this page, delivered a microtask later. me(): the player's PlayerState. */
export function localNet(me) {
  return {
    toServer: (mod, name, data) => queueMicrotask(() => receiveNet('server', mod, name, data, me())),
    toClient: (playerId, mod, name, data) => queueMicrotask(() => receiveNet('client', mod, name, data)),
  };
}

// Each mod's handle maker (2.0): a PlayerState in a server event's `player` becomes that mod's handle.
const handleFor = new Map(); // modId -> (ps) => handle
const isPlayerState = (v) => !!v && typeof v === 'object' && 'inv' in v && 'body' in v && 'tracker' in v;
const genSide = () => (processSides.includes('server') ? 'server' : 'client');
const fl = Math.floor;

// What mods keep (2.0): the world's modData on the server side (engine.modData), saved with it.
function modStore(modId) {
  const data = needSide('server').modData;
  if (!data) throw new Error('This world keeps no mod data');
  return (data[modId] ||= {});
}

// World generation hook: world.js calls this for each newly populated chunk.
GEN_HOOKS.push((raw) => {
  if (!SIDES[genSide()].listeners.get('chunkGenerated')?.length) return;
  emitTo(genSide(), 'chunkGenerated', {
    ...raw,
    setBlock: (x, y, z, ref) => raw.setBlock(fl(x), fl(y), fl(z), resolve(ref)),
    getBlock: (x, y, z) => raw.getBlock(fl(x), fl(y), fl(z)),
    biome: (x, z) => biomeKey(raw.biome(fl(x), fl(z))),
  });
});

const undoers = new Map();   // modId -> [fn], run if the mod is rolled back
const names = new Map();     // 'mod:key' -> id, for everything mods registered
const tileOf = new Map();    // 'mod:texture' -> atlas tile index
export const loadedMods = []; // { id, name, version, ok, error }

// Block and item ids are saved in worlds, so a mod's things keep the same ids
// between sessions. The table lives next to the save in localStorage.
// 2.0: a server gives the world's table (setIdTable) and allocation reads and writes that instead.
let table;
let tableGiven = false;
function ids() {
  if (!table) {
    try { table = JSON.parse(localStorage.getItem(ID_KEY)) || {}; } catch { table = {}; }
    table.blocks ||= {}; table.items ||= {};
  }
  return table;
}
/**
 * Allocate ids from this table ({ blocks, items }, kept and written to) instead of the installation's.
 * Call before loadMods. null: the installation's again.
 */
export function setIdTable(t) {
  table = t || null;
  if (table) { table.blocks ||= {}; table.items ||= {}; }
  tableGiven = Boolean(t);
}
/** The id table in use. */
export function idTable() { return ids(); }
/**
 * The installation's table with a world's entries for keys it lacks (the installation's win, as its
 * mods loaded with them). A world entry whose id the installation gives another key is left out,
 * so no two keys share an id.
 */
export function mergeIdTables(mine, world) {
  const part = (m = {}, w = {}) => {
    const used = new Set(Object.values(m));
    const out = { ...m };
    for (const [k, id] of Object.entries(w)) if (!(k in out) && !used.has(id)) { out[k] = id; used.add(id); }
    return out;
  };
  return { blocks: part(mine?.blocks, world?.blocks), items: part(mine?.items, world?.items) };
}
/**
 * Keys a world numbers differently from the installation: the same key on another id, or a key on
 * an id the installation gives another key. Their blocks and items in that world may show as others.
 */
export function idClashes(mine, world) {
  const out = [];
  for (const t of ['blocks', 'items']) {
    const m = mine?.[t] || {}, w = world?.[t] || {};
    const owner = new Map(Object.entries(m).map(([k, id]) => [id, k]));
    for (const [k, id] of Object.entries(w)) {
      if ((k in m && m[k] !== id) || (!(k in m) && owner.has(id))) out.push(k);
    }
  }
  return out.sort();
}
function saveIds() { if (tableGiven) return; try { localStorage.setItem(ID_KEY, JSON.stringify(ids())); } catch { /* storage full */ } }

function allocate(table, key, ranges, inUse) {
  const t = ids()[table];
  const inRanges = (i) => ranges.some((r) => i >= r.first && i <= r.last);
  // An id kept from an earlier version stays, as long as it's still in this table's ranges.
  if (t[key] !== undefined && inRanges(t[key])) return t[key];
  const taken = new Set(Object.values(t));
  for (const range of ranges) {
    for (let i = range.first; i <= range.last; i++) {
      if (!taken.has(i) && !inUse(i)) { t[key] = i; saveIds(); return i; }
    }
  }
  throw new Error(`No free ${table} ids left`);
}

const blockTaken = (id) => BLOCKS[id] !== BLOCKS[B.AIR] || (id > FLOW_BASE && id <= FLOW_BASE + 7);
const itemTaken = (id) => !!ITEMS[id];

// ---------- textures ----------
function hexColor(str) {
  const m = /^#?([0-9a-f]{6})$/i.exec(str);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// A flat color gets gentle noise so it sits with the painted textures.
function colorTile(rgb, seed) {
  const px = new Uint8ClampedArray(TILE * TILE * 4);
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < TILE * TILE; i++) {
    const v = (rnd() - 0.5) * 18;
    px[i * 4] = rgb[0] + v; px[i * 4 + 1] = rgb[1] + v; px[i * 4 + 2] = rgb[2] + v; px[i * 4 + 3] = 255;
  }
  return px;
}

async function imageTile(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, TILE, TILE);
  return g.getImageData(0, 0, TILE, TILE).data;
}

function hashStr(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ---------- the API given to each mod ----------
// `life` is this load of the mod: { loaded, dead }, set by loadMods once it has loaded or failed.
function createApi(mod, base, pending, life = { loaded: false, dead: false }, side = 'server', twin = false) {
  const need = () => needSide(side);
  // Shared by every section: errors read "<mod id>: <where>: <problem>".
  const fail = (where, problem) => { throw new Error(`${mod.id}: ${where}: ${problem}`); };
  /**
   * Every registering member starts here. A mod that failed to load registers nothing more (its
   * api may still be held by a timer it started). A member new in 1.3 (`isNew`) works only while
   * the mod loads: its steps run when the mod's init has finished. Older members keep their ways.
   */
  const alive = (section, isNew) => {
    if (life.dead) throw new Error(`${mod.id}: this mod failed to load`);
    if (isNew && life.loaded) fail(section, 'register while the mod loads');
  };
  /**
   * The second side in a process with both (single-player) registers nothing: the first side's
   * registration stands, and this returns its id. It must name the same thing.
   */
  const twinId = (where, full) => {
    const id = names.get(full);
    if (id === undefined) fail(where, `"${full.slice(mod.id.length + 1)}" was not registered on the server side; register the same things on both sides`);
    return id;
  };
  /** A definition must be an object. */
  const defAt = (where, def) => {
    if (def === null || typeof def !== 'object' || Array.isArray(def)) fail(where, 'must be an object');
  };
  const refAt = (where, ref) => {
    let id;
    try { id = resolve(ref); } catch (e) { fail(where, e.message); }
    if (!isKnownItem(id)) fail(where, 'no such block or item');
    return id;
  };
  const intAt = (where, v, min, max) => {
    if (!Number.isInteger(v) || v < min || v > max) fail(where, `must be a whole number from ${min} to ${max}`);
    return v;
  };
  /** A step run when the mod's init has finished, so it can name things registered later. */
  const late = (fn) => { pending.lateResolve.push(fn); };
  /** Undo something outside the tables rollback() knows, if this mod fails to load. */
  const onRollback = (fn) => {
    if (!undoers.has(mod.id)) undoers.set(mod.id, []);
    undoers.get(mod.id).push(fn);
  };
  const tierOf = (where, t, min) => intAt(where, t ?? min, min, 7);
  let oreCount = 0;
  const qualify = (key) => {
    if (typeof key !== 'string' || !KEY_RE.test(key)) throw new Error(`Invalid key "${key}" (use lowercase letters, digits and _)`);
    return `${mod.id}:${key}`;
  };
  const url = (path) => new URL(path, base).toString();

  // ---------- recipes, smelting and fuels (shaped, smelting and fuels from 1.3) ----------
  let recipeCount = 0, smeltCount = 0, fuelCount = 0;
  const isRef = (r) => typeof r === 'number' || typeof r === 'string';
  const nameOfId = (id) => itemDef(id).name;
  /** An output, a ref or [ref, count]: returns [ref, count or undefined]; the count is checked by the caller. */
  const outputAt = (where, output) => {
    if (isRef(output)) return [output, undefined];
    if (!Array.isArray(output) || output.length < 1 || output.length > 2 || !isRef(output[0])) fail(where, 'must be a name or [name, count]');
    return [output[0], output[1]];
  };
  /** The count of a strict (1.3) output: absent (a bare ref or [ref]) means 1; anything given is checked, null included. */
  const countAt = (where, output, n) => intAt(where, Array.isArray(output) && output.length === 2 ? n : 1, 1, 64);
  /** An ingredient, a ref or a list of refs (any of them): returns a late step that resolves it. */
  const ingredientAt = (where, spec) => {
    if (isRef(spec)) return () => refAt(where, spec);
    if (!Array.isArray(spec) || !spec.length) fail(where, 'must be a name or a list of names');
    const list = [...spec];
    return () => {
      const ids = list.map((r, j) => refAt(`${where}[${j}]`, r));
      return { any: ids, label: `any of ${ids.length}` };
    };
  };
  // Shapeless: checked and resolved once init has finished.
  const addShapeless = (where, recipe) => late(() => {
    const [outRef, outN] = outputAt(`${where}.output`, recipe.output);
    // Counts: whole numbers 1-64, the output's within its stack.
    const out = [refAt(`${where}.output`, outRef), countAt(`${where}.output`, recipe.output, outN)];
    intAt(`${where}.output`, out[1], 1, Math.min(64, stackLimit(out[0])));
    if (!Array.isArray(recipe.inputs)) fail(`${where}.inputs`, 'must be a list of [name, count]');
    const inputs = recipe.inputs.map((e, j) => {
      const at = `${where}.inputs[${j}]`;
      if (!Array.isArray(e)) fail(at, 'must be [name, count]');
      const [r, n] = e;
      const count = intAt(at, e.length < 2 ? 1 : n, 1, 64);
      return [Array.isArray(r) ? { any: r.map((x) => refAt(at, x)), label: `any of ${r.length}` } : refAt(at, r), count];
    });
    RECIPES.push({ out, in: inputs, mod: mod.id });
  });
  // Shaped (1.3): the pattern and key are checked now, names once init has finished.
  const addShaped = (where, recipe) => {
    const [outRef, outN] = outputAt(`${where}.output`, recipe.output);
    const count = countAt(`${where}.output`, recipe.output, outN);
    const pattern = recipe.pattern;
    if (!Array.isArray(pattern) || pattern.length < 1 || pattern.length > 3) fail(`${where}.pattern`, 'must be 1 to 3 rows');
    if (pattern.some((row) => typeof row !== 'string' || row.length < 1 || row.length > 3)) fail(`${where}.pattern`, 'a row must be 1 to 3 characters');
    const rows = [...pattern], w = Math.max(...rows.map((row) => row.length));
    const column = (x) => rows.map((row) => row[x] ?? ' ').join('');
    for (const [edge, cells] of [['first row', rows[0]], ['last row', rows[rows.length - 1]], ['first column', column(0)], ['last column', column(w - 1)]]) {
      if (!cells.trim()) fail(`${where}.pattern`, `the ${edge} is empty`);
    }
    const key = recipe.key;
    if (!key || typeof key !== 'object' || Array.isArray(key)) fail(`${where}.key`, 'must be an object of characters and names');
    const chars = Object.keys(key), used = new Set(rows.join('').replaceAll(' ', ''));
    for (const ch of chars) if (ch.length !== 1 || ch === ' ') fail(`${where}.key.${ch}`, 'must be one character other than a space');
    for (const ch of used) if (!Object.hasOwn(key, ch)) fail(`${where}.key.${ch}`, 'missing');
    for (const ch of chars) if (!used.has(ch)) fail(`${where}.key.${ch}`, 'not used in the pattern');
    const keyAt = chars.map((ch) => [ch, ingredientAt(`${where}.key.${ch}`, key[ch])]);
    late(() => {
      const out = [refAt(`${where}.output`, outRef), count];
      intAt(`${where}.output`, count, 1, Math.min(64, stackLimit(out[0])));
      const keyIds = Object.fromEntries(keyAt.map(([ch, get]) => [ch, get()]));
      RECIPES.push({ ...shaped(out, rows, keyIds), mod: mod.id });
    });
  };

  // A texture spec is a hex color ("#aa3322") or a PNG path inside the mod.
  const texture = (spec, name) => {
    if (typeof spec !== 'string') throw new Error(`${name}: texture must be a color like "#aa3322" or a .png path`);
    // Tiles only live in this session's atlas, so they need no stable numbering.
    const tkey = `${mod.id}:${spec}`;
    let tile = tileOf.get(tkey);
    if (tile === undefined) {
      tile = TILES.first + tileOf.size;
      if (tile > TILES.last) throw new Error(`Too many mod textures (limit ${TILES.last - TILES.first + 1} per session)`);
      tileOf.set(tkey, tile);
      const rgb = hexColor(spec);
      if (rgb) EXTRA_TILES.set(tile, colorTile(rgb, hashStr(spec)));
      else {
        EXTRA_TILES.set(tile, colorTile([255, 0, 255], 1)); // placeholder until the image loads (only where something draws)
        if (processSides.includes('client')) pending.push(imageTile(url(spec)).then((px) => EXTRA_TILES.set(tile, px), (e) => { throw new Error(`${name}: could not load texture ${spec} (${e.message || e})`); }));
      }
    }
    return tile;
  };

  // A crop's drops (1.3): [[ref, min, max = min], ...], whole numbers 0-64. Checked now; each
  // entry becomes [resolve, min, max], resolve run once init has finished.
  const dropsAt = (where, list, allowEmpty) => {
    if (!Array.isArray(list) || (!allowEmpty && !list.length)) fail(where, `must be a ${allowEmpty ? '' : 'non-empty '}list of [name, min, max]`);
    return list.map((e, j) => {
      const w = `${where}[${j}]`;
      if (!Array.isArray(e) || e.length < 2 || e.length > 3 || !isRef(e[0])) fail(w, 'must be [name, min, max]');
      const min = intAt(`${w}.min`, e[1], 0, 64);
      const max = intAt(`${w}.max`, e[2] ?? min, 0, 64);
      if (max < min) fail(`${w}.max`, `must not be below min (${min})`);
      const ref = e[0];
      return [() => refAt(w, ref), min, max];
    });
  };

  // 1.4's api.player members, working on the player game gp() gives (2.0: a handle's player, or the
  // client's own).
  const playerMembers = (gp) => ({
      position: () => [...gp().player.pos],
      eye: () => gp().player.eye(),
      /** Unit vector the player is looking along. */
      look: () => gp().player.look(),
      teleport(x, y, z) {
        const p = gp().player;
        p.pos = [+x, +y, +z]; p.vel = [0, 0, 0]; p.fallDist = 0;
      },
      /** The block the player is looking at within `reach`: { x, y, z, id, normal } or null. */
      raycast: (reach = 5) => gp().raycast(reach),
      stats() {
        const p = gp().player;
        return { health: p.health, hunger: p.hunger, saturation: p.saturation, air: p.air, mode: p.mode, onGround: p.onGround, sneaking: gp().sneaking(), velocity: [...p.vel] };
      },
      heal(n) { const p = gp().player; p.health = Math.min(20, p.health + Math.max(0, n)); },
      feed(food, saturation = food * 0.6) { gp().player.eat(Math.max(0, food), Math.max(0, saturation)); },
      /**
       * Hurt the player. 1.4: { cause } one of 'mob', 'fall', 'lava', 'cactus' lets worn armor reduce
       * the hit and wear, as for the game's own hits of that kind; without it armor plays no part.
       */
      damage(n, opts) {
        const cause = opts && typeof opts === 'object' ? opts.cause : undefined;
        if (cause === undefined) { gp().player.damage(Math.max(0, n)); return; }
        if (!REDUCED.has(cause) || cause === 'player') fail('player.damage', 'cause must be mob, fall, lava or cactus');
        gp().player.damage(Math.max(0, n), null, cause);
      },
      /** The selected hotbar stack: { id, count, slot } or null. */
      heldItem() {
        const g = gp(), s = g.inv.slots[g.selected()];
        return s ? { id: s.id, count: s.count, slot: g.selected() } : null;
      },
      /** How many of an item the player carries. */
      count: (ref) => gp().inv.countOf(resolve(ref)),
      /** Give items; whatever doesn't fit drops at the player's feet. */
      give(ref, n = 1) {
        const g = gp(), id = resolve(ref);
        const left = g.inv.add(id, n | 0);
        if (left > 0) g.entities.spawnItem(id, left, ...g.player.pos);
        g.refresh();
      },
      /** Take items if the player has enough (always succeeds in creative). Returns true if taken. */
      take(ref, n = 1) {
        const g = gp(), id = resolve(ref);
        if (!g.player.survival) return true;
        if (g.inv.countOf(id) < n) return false;
        g.inv.remove(id, n); g.refresh();
        return true;
      },
      /**
       * The worn armor (1.4): { helmet, chestplate, leggings, boots }, each { id, count, durability }
       * or null; durability is what is left, or null for a piece that does not wear.
       */
      armor: () => armorOf(gp().inv.armor),
      /** Wear down the held tool by n uses. */
      wearTool: (n = 1) => gp().wearTool(n),
  });

  // 2.0: on a client api.player is you, reading only; on the server there is no "the player".
  const READ_PLAYER = ['position', 'eye', 'look', 'raycast', 'stats', 'heldItem', 'count', 'armor'];
  const clientPlayer = () => {
    const all = playerMembers(need), out = {};
    for (const k of Object.keys(all)) {
      out[k] = READ_PLAYER.includes(k) ? all[k] : () => { throw new Error(`${mod.id}: player.${k} works only on the server side (use the event's player there)`); };
    }
    return out;
  };
  const serverPlayer = () => {
    const out = {};
    for (const k of Object.keys(playerMembers(need))) {
      out[k] = () => { throw new Error(`${mod.id}: api.player is the client's own player; on the server use the event's player or api.players`); };
    }
    return out;
  };
  // Server side: one handle per player (PlayerState), the same object every time.
  const handles = new WeakMap();
  const handleGame = new WeakMap(); // handle -> its player game (throws once the player left)
  const isOnline = (ps) => SIDES.server.game?.engine?.players.get(ps.id) === ps;
  const handleOf = (ps) => {
    if (!ps) return null;
    let h = handles.get(ps);
    if (h) return h;
    let game = null;
    const gp = () => {
      if (!isOnline(ps)) throw new Error(`${mod.id}: player ${ps.name} is not online`);
      return (game ||= need().player(ps.id));
    };
    h = Object.freeze({
      id: ps.id,
      get name() { return ps.name; },
      get online() { return isOnline(ps); },
      ...playerMembers(gp),
      toast: (text) => gp().toast(String(text)),
      sound(name, pos) { if (UI_SOUNDS.includes(name)) gp().sound(name, pos ? { pos } : undefined); },
      achievements: Object.freeze({
        grant(key) { alive('achievements', false); const id = ownAchievement(key); return gp().grantAchievement(id) === true; },
        has(key) { const id = ownAchievement(key); return gp().hasAchievement(id) === true; },
      }),
    });
    handles.set(ps, h);
    handleGame.set(h, gp);
    return h;
  };
  if (side === 'server') handleFor.set(mod.id, handleOf);
  const playersApi = () => ({
    /** Every player in the world now, as handles. */
    list: () => need().players().map(handleOf),
    /** The player of that name in the world now, or null. */
    byName(name) { const ps = need().players().find((p) => p.name === name); return ps ? handleOf(ps) : null; },
  });
  // This mod's full id for an achievement `key`, or an error: another mod's, the game's or an unknown one.
  const ownAchievement = (key) => {
    const id = typeof key === 'string' && key.startsWith(`${mod.id}:`) ? key : `${mod.id}:${key}`;
    if (typeof key !== 'string' || achievementById(id)?.mod !== mod.id) fail('achievements', `unknown achievement "${key}"`);
    return id;
  };

  const api = {
    apiVersion: MOD_API_VERSION,
    mod: { id: mod.id, name: mod.name, version: mod.version },
    host: globalThis.window?.blockhavenHost ? { playerName: globalThis.window.blockhavenHost.playerName, gameVersion: globalThis.window.blockhavenHost.gameVersion } : null,
    /** Which side this copy of the API is on (2.0): 'server' or 'client'. */
    side,
    log: (...a) => console.log(`[${mod.id}]`, ...a),
    warn: (...a) => console.warn(`[${mod.id}]`, ...a),
    /** URL of a file inside the mod, for fetch() or new Image(). */
    resolveUrl: url,
    /** Numeric id for a vanilla name or "modid:key". */
    id: resolve,
    /** Is this numeric id a block (1.2)? Block ids are 0..255 and 16384..65535; the rest are items. */
    isBlock: isBlockId,
    vanilla: { blocks: { ...B }, items: { ...I } },

    blocks: {
      /**
       * Register a block. Returns its numeric id.
       * def: { name, texture | textures: { all, top, side, bottom }, shape: 'cube'|'cross'|'slab'|'stairs'|'pillar',
       *        hardness, tool, tier, light (0-15), transparent, solid, gravity, sound,
       *        drops: null | ref | [[ref, count], ...], creative (default true), full (slab only) }
       * A slab (1.3) also registers "<key>~top", stairs "<key>~e", "~s" and "~w"; the id returned is
       * the bottom slab's or the north stairs'. `full` names the cube two halves make.
       * A pillar (1.4, shape 'pillar') also registers "<key>~x" and "<key>~z", lying along x and z;
       * placing it lies it along the axis of the face clicked. `interactive` (1.4) marks a block with
       * a use of its own (blocks.info says so).
       */
      register(key, def = {}) {
        alive('blocks', false);
        const full = qualify(key);
        if (twin) return twinId('blocks.register', full);
        defAt(`blocks.${key}`, def);
        const shape = def.shape || 'cube';
        const shapes = SHAPES;
        if (!shapes.includes(shape)) fail(`blocks.${key}.shape`, `must be ${shapes.slice(0, -1).join(', ')} or ${shapes.at(-1)}`);
        // 1.4: a furnace (four facings, each lit and unlit) or a storage block (the chest's screen;
        // four facings when it has a front texture). 2.5.0 ignored both keys.
        const furnace = !!def.furnace, storage = !!def.storage;
        if (furnace && (storage || shape !== 'cube')) fail(`blocks.${key}.furnace`, 'cannot be combined with storage or a shape other than cube');
        if (storage && shape !== 'cube') fail(`blocks.${key}.storage`, 'cannot be combined with a shape other than cube');
        const fronted = furnace || (storage && !!(def.textures && def.textures.front));
        const forms = furnace ? FURNACE_FORMS : fronted ? FACING_FORMS : FORMS[shape] || [['', {}]];
        for (const [sfx] of forms) if (names.has(full + sfx)) throw new Error(`${full + sfx} is already registered`);
        const part = shape === 'slab' || shape === 'stairs';
        if (part && def.transparent) fail(`blocks.${key}.transparent`, 'slabs and stairs cannot be transparent');
        const fullRef = def.full;
        if (fullRef !== undefined && shape !== 'slab') fail(`blocks.${key}.full`, 'only slabs have a full block');
        if (part && def.gravity) fail(`blocks.${key}.gravity`, 'slabs and stairs cannot fall');
        if (def.tool != null && !TOOLS.includes(def.tool)) throw new Error(`${full}: tool must be one of ${TOOLS.join(', ')}`);
        const tier = tierOf(`blocks.${key}.tier`, def.tier, 0);
        const tx = def.textures || { all: def.texture || '#ff00ff' };
        const all = tx.all || tx.side || '#ff00ff';
        const side = texture(tx.side || all, full);
        const top = texture(tx.top || all, full);
        const bottom = texture(tx.bottom || tx.top || all, full);
        const cross = shape === 'cross';
        const transparent = cross || !!def.transparent;
        const common = {
          shape: shape === 'pillar' ? 'cube' : shape, // a pillar is drawn, lit and collides as a cube
          opaque: !transparent && !part, // a slab or stairs is drawn as a shape (its faces still hide neighbours)
          cutout: transparent && !cross,
          solid: part || (def.solid ?? !cross),
          lightOp: transparent ? 0 : 15,
          emit: Math.max(0, Math.min(15, def.light | 0)),
          hardness: typeof def.hardness === 'number' ? def.hardness : 1,
          tool: def.tool || null,
          tier,
          gravity: !!def.gravity,
          replaceable: cross,
          support: cross,
          sound: SOUNDS.includes(def.sound) ? def.sound : cross ? 'grass' : 'stone',
          mod: mod.id,
          ...(def.interactive ? { interactive: true } : {}),
          ...(furnace ? { use: 'furnace', data: 'furnace', interactive: true } : {}),
          ...(storage ? { use: 'chest', data: 'chest', interactive: true } : {}),
          ...(fronted ? { front: texture(tx.front || tx.side || all, full) } : {}),
        };
        const frontLit = furnace ? texture(tx.frontLit || tx.front || tx.side || all, full) : 0;
        const ids = [];
        for (const [sfx, fields] of forms) {
          const id = allocate('blocks', full + sfx, BLOCK_IDS, blockTaken);
          const later = ids.length ? { drop: ids[0], item: ids[0], creative: false } : {};
          const lit = fields.lit ? { front: frontLit, emit: Math.max(13, common.emit) } : {};
          BLOCKS[id] = defineBlock(String(def.name || key), top, side, bottom, { ...common, ...fields, ...later, ...lit, key: full + sfx });
          names.set(full + sfx, id);
          ids.push(id);
        }
        const blocks = ids.map((id) => BLOCKS[id]);
        for (const b of blocks) b.family = ids[0]; // one block in its forms: a mod's memory for it stays across them (1.4)
        if (shape === 'slab') { const slabs = { bottom: ids[0], top: ids[1] }; for (const b of blocks) b.slabs = slabs; }
        if (shape === 'stairs') { const stairs = Object.fromEntries(FACINGS.map((f, i) => [f, ids[i]])); for (const b of blocks) b.stairs = stairs; }
        if (shape === 'pillar') { const pillars = { y: ids[0], x: ids[1], z: ids[2] }; for (const b of blocks) b.pillars = pillars; }
        if (fronted) {
          // Placed with the front towards the player (main.js placement reads `facings`), as the
          // game's Furnace and Chest; a furnace's lit and unlit forms each know the other (litFurnace).
          const unlit = Object.fromEntries(FACINGS.map((f, i) => [f, ids[i]]));
          for (let i = 0; i < 4; i++) Object.assign(blocks[i], { facings: unlit, base: ids[0] });
          if (furnace) {
            const litF = Object.fromEntries(FACINGS.map((f, i) => [f, ids[4 + i]]));
            for (let i = 0; i < 4; i++) {
              Object.assign(blocks[4 + i], { facings: litF, base: ids[0], litPair: ids[i] });
              blocks[i].litPair = ids[4 + i];
            }
          }
        }
        if (def.drops === null) for (const b of blocks) b.drop = null;
        else if (def.drops !== undefined) {
          // Resolved once this mod's init has finished, so drops can name items it registers later.
          late(() => {
            const drop = Array.isArray(def.drops) ? def.drops.map(([r, n]) => [resolve(r), n | 0 || 1]) : resolve(def.drops);
            for (const b of blocks) b.drop = drop;
          });
        }
        if (fullRef !== undefined) {
          const ref = fullRef;
          late(() => {
            const id = refAt(`blocks.${key}.full`, ref);
            if (!isBlockId(id) || id === B.AIR || BLOCKS[id].shape !== 'cube') fail(`blocks.${key}.full`, 'must be a full cube block');
            for (const b of blocks) b.base = id;
          });
        }
        if (def.creative !== false) CREATIVE_ITEMS.push(ids[0]);
        return ids[0];
      },
      /**
       * A mod's memory for one of its blocks (1.4): { get(), set(value) }. The value is anything JSON
       * can hold, up to 4096 characters as JSON, saved with the world. It stays while the block turns
       * between its own forms (facings, lit and unlit, pillar axes) and is gone once the block is
       * broken or replaced. set(null) forgets it. Needs the block there and its chunk loaded.
       */
      memory(x, y, z) {
        const at = [fl(x), fl(y), fl(z)];
        const check = () => {
          const w = need().world;
          if (!(w.getChunk(at[0] >> 4, at[2] >> 4)?.state >= 2)) fail('blocks.memory', 'chunk not loaded');
          if (BLOCKS[w.getBlock(...at)].mod !== mod.id) fail('blocks.memory', 'not a block of this mod');
          return w;
        };
        check();
        return {
          get() { const d = check().memoryAt(...at, false); return d && d.mem !== undefined ? structuredClone(d.mem) : null; },
          set(value) {
            const w = check();
            if (value === null || value === undefined) { const d = w.memoryAt(...at, false); if (d) { delete d.mem; if (d.type === 'memory') w.data.remove(...at); } return; }
            let json;
            try { json = JSON.stringify(value); } catch { json = undefined; }
            if (json === undefined) fail('blocks.memory', 'value must be something JSON can hold');
            if (json.length > MEMORY_MAX) fail('blocks.memory', `value larger than ${MEMORY_MAX} characters`);
            w.memoryAt(...at, true).mem = JSON.parse(json);
          },
        };
      },
      /** What a block drops when mined (1.1): [[id, count], ...]. Random drops are rolled each call. */
      drops: (ref) => blockDrops(resolve(ref)).map(([id, n]) => [id, n]),
      /** Facts about any block (1.1): { id, key, name, shape, hardness, tool, tier, light, solid, transparent, color }; from 1.4 also interactive, item (what places it) and crop ({ key, stage, stages, next, first, seed, ripe }, { key, wild, first, seed } or null). */
      info(ref) {
        const id = resolve(ref), b = BLOCKS[id];
        if (!isBlockId(id) || !b || (b === BLOCKS[B.AIR] && id !== B.AIR)) return null;
        return {
          id, key: nameOf(id), name: b.name, shape: b.shape, hardness: b.hardness, tool: b.tool, tier: b.tier,
          light: b.emit, solid: !!b.solid, transparent: !b.opaque, color: SIDES.client.game && b.top !== undefined ? SIDES.client.game.tileColor(b.top) : null,
          // 1.4: does it act when right-clicked, or is it tracked by its mod? The item that places it
          // (what picking it gives), and its crop facts.
          interactive: !!(b.interactive || b.use || b.toggle),
          item: pickItem(id, true),
          crop: cropInfo(id),
        };
      },
    },

    items: {
      /**
       * Register an item. Returns its numeric id.
       * def: { name, texture, stack (1-64), food, saturation,
       *        tool: { type, tier, speed, durability, damage }, creative (default true),
       *        armor: { slot: 'helmet'|'chestplate'|'leggings'|'boots', points (1-10), durability (1-10000) } }
       * A tool's type is pickaxe, axe, shovel, sword or (1.3) hoe. Armor is from 1.3.
       */
      register(key, def = {}) {
        alive('items', false);
        const full = qualify(key);
        if (twin) return twinId('items.register', full);
        defAt(`items.${key}`, def);
        if (names.has(full)) throw new Error(`${full} is already registered`);
        let armor = null;
        if (def.armor != null) {
          const at = `items.${key}.armor`, a = def.armor;
          if (def.tool) fail(at, 'an item cannot be both armor and a tool');
          if (typeof a !== 'object' || Array.isArray(a)) fail(at, 'must be { slot, points, durability }');
          const slot = ARMOR_SLOTS.indexOf(a.slot);
          if (slot < 0) fail(`${at}.slot`, `must be ${ARMOR_SLOTS.slice(0, -1).join(', ')} or ${ARMOR_SLOTS.at(-1)}`);
          armor = { slot, points: intAt(`${at}.points`, a.points, 1, 10), dur: intAt(`${at}.durability`, a.durability, 1, 10000) };
        }
        const id = allocate('items', full, ITEM_IDS, itemTaken);
        const item = { id, name: String(def.name || key), tile: texture(def.texture || '#ff00ff', full), stack: Math.max(1, Math.min(64, def.stack ?? 64)), mod: mod.id, key: full };
        if (def.food) { item.food = +def.food; item.sat = +(def.saturation ?? def.food * 0.6); }
        if (def.returns !== undefined) {
          // 1.4: what is left in the slot when one is eaten (as the game's Tomato Soup leaves a Bowl).
          const ref = def.returns;
          late(() => {
            const back = refAt(`items.${key}.returns`, ref);
            if (isBlockId(back)) fail(`items.${key}.returns`, 'must be an item');
            item.returns = back;
          });
        }
        if (def.tool) {
          const t = def.tool;
          if (!ITEM_TOOLS.includes(t.type)) throw new Error(`${full}: tool.type must be one of ${ITEM_TOOLS.join(', ')}`);
          item.stack = 1;
          item.tool = { type: t.type, tier: tierOf(`items.${key}.tool.tier`, t.tier, 1), speed: t.speed ?? 2, dur: t.durability ?? 100, dmg: t.damage ?? 2 };
        }
        if (armor) Object.assign(item, { armor, stack: 1, category: 'tools' });
        ITEMS[id] = item;
        names.set(full, id);
        if (def.creative !== false) CREATIVE_ITEMS.push(id);
        return id;
      },
      /** Facts about any item or block-as-item (1.1): { id, key, name, stack, food, tool, isBlock, armor (1.3) }. */
      info(ref) {
        const id = resolve(ref);
        if (isBlockId(id)) {
          const b = BLOCKS[id];
          return b && b !== BLOCKS[B.AIR] ? { id, key: nameOf(id), name: b.name, stack: 64, food: 0, tool: null, isBlock: true, armor: null } : null;
        }
        const it = ITEMS[id];
        if (!it) return null;
        const t = it.tool;
        return {
          id, key: nameOf(id), name: it.name, stack: it.stack, food: it.food || 0, isBlock: false,
          tool: t ? { type: t.type, tier: t.tier, speed: t.speed, durability: t.dur, damage: t.dmg } : null,
          armor: it.armor ? { slot: ARMOR_SLOTS[it.armor.slot], points: it.armor.points, durability: it.armor.dur } : null,
        };
      },
    },

    recipes: {
      /**
       * Add a crafting recipe. Shaped (1.3): { output: ref | [ref, count], pattern: 1-3 rows of
       * 1-3 characters (space = empty), key: { <char>: ref | [refs] } }; the count is 1-64 and at
       * most the output's stack. Shapeless: { output, inputs: [[ref | [refs], count], ...] }.
       * A shaped recipe with the same layout and ingredients as an earlier one (the game's, or a
       * mod loaded before) is added, but the crafting grid always makes the earlier one; the
       * recipe book can still pick this one and craft it.
       */
      add(recipe) {
        const isShaped = !!recipe && typeof recipe === 'object' && recipe.pattern !== undefined;
        alive('recipes', isShaped);
        if (twin) return;
        const where = `recipes[${recipeCount++}]`;
        if (!recipe || typeof recipe !== 'object') fail(where, 'must be { output, inputs } or { output, pattern, key }');
        if (isShaped) addShaped(where, recipe);
        else addShapeless(where, recipe);
      },
      /**
       * Add a furnace recipe (1.3): { input: ref | [refs], output: ref | [ref, count] }. The count is
       * 1-64 and at most the output's stack. An input that already smelts keeps its result (warned).
       */
      addSmelting(s) {
        alive('smelting', true);
        if (twin) return;
        const where = `smelting[${smeltCount++}]`;
        if (!s || typeof s !== 'object') fail(where, 'must be { input, output }');
        const input = ingredientAt(`${where}.input`, s.input);
        const [outRef, outN] = outputAt(`${where}.output`, s.output);
        const count = countAt(`${where}.output`, s.output, outN);
        late(() => {
          const ing = input();
          const out = refAt(`${where}.output`, outRef);
          intAt(`${where}.output`, count, 1, Math.min(64, stackLimit(out)));
          const taken = (typeof ing === 'number' ? [ing] : ing.any).find((id) => smeltResult(id));
          if (taken !== undefined) {
            console.warn(`[${mod.id}] ${where}: ${nameOfId(taken)} already smelts into ${nameOfId(smeltResult(taken)[0])}; skipped`);
            return;
          }
          SMELTS.push({ in: ing, out: [out, count], mod: mod.id });
        });
      },
      /** What one of an item smelts into (1.4), from the game's and every mod's rows: [id, count] or null. */
      smeltResult(ref) { const r = smeltResult(resolve(ref)); return r ? [r[0], r[1]] : null; },
      /** The seconds an item burns in a furnace (1.4), or 0. */
      fuelTime: (ref) => fuelTime(resolve(ref)),
      /** Make an item burn in a furnace (1.3): { item: ref, seconds: 1-3200 }. An existing fuel keeps its time (warned). */
      addFuel(f) {
        alive('fuels', true);
        if (twin) return;
        const where = `fuels[${fuelCount++}]`;
        if (!f || typeof f !== 'object') fail(where, 'must be { item, seconds }');
        const seconds = intAt(`${where}.seconds`, f.seconds, 1, 3200);
        const item = f.item;
        late(() => {
          const id = refAt(`${where}.item`, item);
          if (FUELS.has(id)) {
            console.warn(`[${mod.id}] ${where}: ${nameOfId(id)} is already a fuel; skipped`);
            return;
          }
          FUELS.set(id, seconds);
          onRollback(() => FUELS.delete(id));
        });
      },
    },

    crops: {
      /**
       * Register a crop (1.3): { name, stages: 2-8 textures, seed: an item of this mod,
       * drops: [[ref, min, max = min], ...] (the last stage), youngDrops (the others; default the seed) }.
       * Each stage is a block: "<key>", "<key>~1", ... Returns stage 0's id; the seed plants it on farmland.
       * 1.4: `wild` (a texture) also registers "<key>~wild", a plant on grass that never grows and
       * drops `wildDrops` (default: the ripe drops), for the mod to place in generation.
       */
      register(key, def = {}) {
        alive('crops', true);
        const full = qualify(key), at = `crops.${key}`;
        if (twin) return twinId('crops.register', full);
        defAt(at, def);
        const stages = def.stages;
        if (!Array.isArray(stages) || stages.length < 2 || stages.length > 8) fail(`${at}.stages`, 'must be 2 to 8 textures');
        const stageNames = stages.map((_, i) => (i ? `${full}~${i}` : full));
        for (const n of stageNames) if (names.has(n)) throw new Error(`${n} is already registered`);
        const ripe = dropsAt(`${at}.drops`, def.drops, false);
        const young = def.youngDrops === undefined ? null : dropsAt(`${at}.youngDrops`, def.youngDrops, true);
        const seedRef = def.seed, name = String(def.name || key);
        // A wild form (1.4): a plant on grass that never grows and drops the harvest, as the game's
        // Wild Wheat and the like; the mod places it where it likes from chunkGenerated.
        const wild = def.wild !== undefined;
        const wildName = `${full}~wild`;
        if (wild && names.has(wildName)) throw new Error(`${wildName} is already registered`);
        const wildDrops = wild && def.wildDrops !== undefined ? dropsAt(`${at}.wildDrops`, def.wildDrops, false) : null;
        const tiles = stages.map((spec) => texture(spec, full));
        const wildTile = wild ? texture(def.wild, full) : null;
        const ids = [];
        stageNames.forEach((n, stage) => {
          const id = allocate('blocks', n, BLOCK_IDS, blockTaken);
          BLOCKS[id] = defineBlock(name, tiles[stage], tiles[stage], tiles[stage], {
            shape: 'cross', opaque: false, solid: false, lightOp: 0, hardness: 0, replaceable: false, support: false,
            sound: 'grass', creative: false, category: 'plants', crop: { key: full, stage, next: null },
            onRandomTick: growCrop, mod: mod.id, key: n,
          });
          names.set(n, id);
          ids.push(id);
        });
        ids.forEach((id, i) => { BLOCKS[id].crop.next = ids[i + 1] ?? null; });
        let wildId = null;
        if (wild) {
          // No `crop` field: a crop block off farmland is removed. `wildOf` names the crop instead.
          wildId = allocate('blocks', wildName, BLOCK_IDS, blockTaken);
          BLOCKS[wildId] = defineBlock(`Wild ${name}`, wildTile, wildTile, wildTile, {
            shape: 'cross', opaque: false, solid: false, lightOp: 0, hardness: 0, replaceable: true, support: true,
            sound: 'grass', creative: false, category: 'plants', wildOf: full, mod: mod.id, key: wildName,
          });
          names.set(wildName, wildId);
        }
        late(() => {
          let seed = null;
          try { seed = resolve(seedRef); } catch { /* not a name: refused below */ }
          const it = seed !== null && !isBlockId(seed) ? ITEMS[seed] : null;
          if (!it || it.mod !== mod.id) fail(`${at}.seed`, 'must be an item of this mod');
          if (it.plants !== undefined) fail(`${at}.seed`, 'already plants a crop');
          const rolls = (list) => ({ rolls: list.map(([get, min, max]) => [get(), min, max]) });
          const ripeDrop = rolls(ripe), youngDrop = young ? rolls(young) : { rolls: [[seed, 1, 1]] };
          it.plants = ids[0];
          ids.forEach((id, i) => {
            BLOCKS[id].item = seed;
            BLOCKS[id].drop = i === ids.length - 1 ? ripeDrop : youngDrop;
          });
          if (wildId !== null) Object.assign(BLOCKS[wildId], { item: seed, drop: wildDrops ? rolls(wildDrops) : ripeDrop });
        });
        return ids[0];
      },
    },

    worldgen: {
      /** Generate ore veins in stone: { block, veinsPerChunk, minY, maxY, size, deep (the block placed instead in Deepstone) }; heights 1-495 (sea level 192). */
      addOre(o) {
        alive('ores', false);
        if (twin) return;
        const where = `ores[${oreCount++}]`;
        if (o === null || o === undefined || typeof o !== 'object' || Array.isArray(o)) fail(where, 'must be an object');
        const minY = intAt(`${where}.minY`, o.minY ?? 148, 1, 495);
        const maxY = intAt(`${where}.maxY`, o.maxY ?? 208, 1, 495);
        if (minY > maxY) fail(`${where}.minY`, `must not be above maxY (${maxY})`);
        const count = intAt(`${where}.veinsPerChunk`, o.veinsPerChunk ?? 4, 0, 64);
        const size = intAt(`${where}.size`, o.size ?? 5, 1, 32);
        const blockRef = o.block;
        const deepRef = o.deep; // the form placed in Deepstone
        late(() => {
          const block = refAt(`${where}.block`, blockRef);
          if (!isBlockId(block) || block === B.AIR) fail(`${where}.block`, 'must be a block');
          let deep = 0;
          if (deepRef !== undefined) {
            deep = refAt(`${where}.deep`, deepRef);
            if (!isBlockId(deep) || deep === B.AIR) fail(`${where}.deep`, 'must be a block');
          }
          EXTRA_ORES.push({ block, count, minY, maxY, size, deep, mod: mod.id });
        });
      },
    },

    // ---------- mod API 1.1: the running world and player ----------
    // Everything below needs a loaded world: call it from 'ready' or later events.
    world: {
      getBlock: (x, y, z) => need().world.getBlock(fl(x), fl(y), fl(z)),
      /** Whether the chunk holding x, z is loaded (getBlock returns air for unloaded chunks). */
      isLoaded(x, z) { const c = need().world.getChunk(fl(x) >> 4, fl(z) >> 4); return !!c && c.state >= 2; },
      /**
       * Set a block (saved with the world). Returns true if it changed. 1.4: { events: true } sends
       * blockBroken for the block it replaces and blockPlaced for the new one, with `by` this mod's id,
       * to every mod.
       */
      setBlock(x, y, z, ref, opts = {}) {
        const events = !!opts?.events;
        const g = need(), id = resolve(ref);
        x = fl(x); y = fl(y); z = fl(z);
        const old = events ? g.world.getBlock(x, y, z) : 0;
        if (!g.world.setBlock(x, y, z, id)) return false;
        if (events) {
          if (old) emitServer('blockBroken', { x, y, z, id: old, by: mod.id, player: null });
          if (id) emitServer('blockPlaced', { x, y, z, id, by: mod.id, player: null });
        }
        return true;
      },
      /**
       * Break a block like the player would: particles, sound and (optionally) its drops. 1.4:
       * { tool: 'held', player } drops only what that player's held tool harvests and wears it as
       * their breaking does (2.0: player is a handle); { events: true } sends blockBroken (with `by`)
       * as setBlock does.
       */
      breakBlock(x, y, z, opts = {}) {
        const drops = opts?.drops === undefined ? true : opts.drops;
        const tool = opts?.tool, events = !!opts?.events;
        if (tool !== undefined && tool !== 'held') fail('world.breakBlock', "tool must be 'held'");
        const g = need();
        // 2.0: whose held tool: { player } is a handle (the event's player or one from api.players).
        const pg = tool === 'held' ? handleGame.get(opts.player)?.() : null;
        if (tool === 'held' && !pg) fail('world.breakBlock', "tool 'held' needs { player } (the event's player or one from api.players)");
        x = fl(x); y = fl(y); z = fl(z);
        const id = g.world.getBlock(x, y, z);
        if (!id || BLOCKS[id].hardness < 0 || !g.world.setBlock(x, y, z, B.AIR)) return false;
        const def = BLOCKS[id];
        if (events) emitServer('blockBroken', { x, y, z, id, by: mod.id, player: null });
        g.entities.spawnParticles(id, x, y, z, 8);
        g.sound('break', { mat: def.sound, pos: [x + 0.5, y + 0.5, z + 0.5] });
        const harvests = tool !== 'held' || canHarvest(def, pg.heldTool());
        if (drops && harvests) for (const [did, n] of blockDrops(id)) g.entities.spawnItem(did, n, x + 0.5, y + 0.3, z + 0.5);
        if (tool === 'held' && pg.player.survival && def.hardness > 0) pg.wearTool(1);
        return true;
      },
      /**
       * Place an item's block in cell x, y, z as the player would (1.4): the form it takes (slab half,
       * stairs and front facing, pillar axis), and the same refusals (a cell that is not free, a plant
       * off its ground, a crop off farmland, a block in the player's or a mob's way). `face` is the
       * side of the cell it rests against: 'down' (default: on the block below), 'up', 'north',
       * 'south', 'east' or 'west'. `facing` is the way a player placing it would look: 'n', 'e',
       * 's' or 'w' (default 'n'). Takes nothing from the inventory. Sends blockPlaced (with `by`).
       */
      placeBlock(x, y, z, ref, { face = 'down', facing = 'n' } = {}) {
        const f = FACE_VECS[face];
        if (!f) fail('world.placeBlock', 'face must be down, up, north, south, east or west');
        const look = LOOK_VECS[facing];
        if (!look) fail('world.placeBlock', 'facing must be n, e, s or w');
        return need().placeAs(mod.id, resolve(ref), fl(x), fl(y), fl(z), f, look) === true;
      },
      /**
       * The items in a chest, furnace or mod storage or furnace block (1.4), or null for any other
       * block or an unloaded chunk: { slots(), add(ref, n, slot), take(ref, n, slot) }. slots() gives
       * copies ({ id, count, durability } or null): a chest's 27, a furnace's input, fuel and output.
       * add returns how many did not fit, take how many it took. On a furnace `slot` is 'input',
       * 'fuel' or 'output' (add fills the input and take empties the output unless told); a chest
       * takes no slot.
       */
      container(x, y, z) {
        x = fl(x); y = fl(y); z = fl(z);
        const g = need(), d = g.world.dataAt(x, y, z);
        if (!d || d.type === 'memory') return null;
        const furnace = d.type === 'furnace';
        const slotOf = (where, slot, dflt) => {
          if (!furnace) { if (slot !== undefined) fail(where, 'a chest has no named slots'); return null; }
          const s = slot ?? dflt;
          if (!FURNACE_SLOTS.includes(s)) fail(where, "slot must be 'input', 'fuel' or 'output'");
          return s;
        };
        const changed = () => g.containerChanged?.(x, y, z);
        // Still the block's own contents? Once it is broken or replaced, nothing goes in or out.
        const live = () => g.world.dataAt(x, y, z) === d;
        const view = (s) => (s ? { id: s.id, count: s.count, durability: s.dur ?? null } : null);
        return {
          slots: () => (!live() ? [] : furnace ? FURNACE_SLOTS.map((s) => view(d[s])) : d.slots.map(view)),
          add(ref, n = 1, slot) {
            const s = slotOf('world.container.add', slot, 'input');
            const id = resolve(ref), max = stackLimit(id);
            if (!isKnownItem(id)) fail('world.container.add', 'not an item');
            let left = Math.max(0, n | 0);
            if (!live()) return left;
            const dur = maxDur(id); // a tool or armor piece starts unworn, as from a crafting table
            const put = (get, set) => {
              const cur = get();
              if (left <= 0 || (cur && (cur.id !== id || cur.dur !== undefined))) return;
              const room = max - (cur ? cur.count : 0), k = Math.min(room, left);
              if (k <= 0) return;
              set(cur ? { ...cur, count: cur.count + k } : { id, count: k, ...(dur !== undefined ? { dur } : {}) });
              left -= k;
            };
            if (furnace) put(() => d[s], (v) => { d[s] = v; });
            else {
              for (let i = 0; i < d.slots.length; i++) if (d.slots[i]) put(() => d.slots[i], (v) => { d.slots[i] = v; });
              for (let i = 0; i < d.slots.length; i++) if (!d.slots[i]) put(() => d.slots[i], (v) => { d.slots[i] = v; });
            }
            changed();
            return left;
          },
          take(ref, n = 1, slot) {
            const s = slotOf('world.container.take', slot, 'output');
            const id = resolve(ref);
            let want = Math.max(0, n | 0), got = 0;
            if (!live()) return 0;
            const from = (get, set) => {
              const cur = get();
              if (want <= 0 || !cur || cur.id !== id) return;
              const k = Math.min(cur.count, want);
              set(cur.count - k > 0 ? { ...cur, count: cur.count - k } : null);
              want -= k; got += k;
            };
            if (furnace) from(() => d[s], (v) => { d[s] = v; });
            else for (let i = d.slots.length - 1; i >= 0; i--) from(() => d.slots[i], (v) => { d.slots[i] = v; });
            changed();
            return got;
          },
        };
      },
      /** Drop an item stack into the world. */
      dropItem: (x, y, z, ref, count = 1) => need().entities.spawnItem(resolve(ref), count | 0, x, y, z),
      /** Height of the highest solid block in a column. */
      topY: (x, z) => need().world.topSolidY(fl(x), fl(z)),
      /** Biome key, one of the 31 in BIOME_KEYS (biomes.js): ocean, plains, forest, ..., skyreach. */
      biome: (x, z) => biomeKey(need().world.biomeAt(fl(x), fl(z))),
      light: (x, y, z) => need().world.getLight(fl(x), fl(y), fl(z)),
      /** Time of day, 0..1: 0 = sunrise, 0.25 = noon, 0.5 = sunset, 0.75 = midnight. */
      getTime: () => need().getTime(),
      setTime: (t) => need().setTime(((+t % 1) + 1) % 1),
      isNight: () => need().getTime() > 0.5,
      get seed() { return need().world.seed; },
      /** Height of every world in blocks (1.3); known before a world loads. */
      get height() { return WH; },
      /** The loaded world's sea level (1.3): 192 in Standard worlds. */
      get seaLevel() { return need().world.sea; },
      /** Underground biome key at a cell (1.3), one of api.biomes.underground, or null. */
      underBiome(x, y, z) { return UNDER_KEYS[need().world.terrain.under(fl(x), fl(y), fl(z)) - 1] ?? null; },
      /** Block or item name for an id ("STONE", "mymod:thing"). */
      nameOf: (id) => nameOf(id),
    },

    player: side === 'client' ? clientPlayer() : serverPlayer(),
    players: playersApi(),

    /**
     * Achievements (1.3): a mod's own, listed under Mods on the achievement screens while the mod is
     * loaded, and earned only when the mod grants them (in Survival). `key` in grant and has is this
     * mod's key or its full id 'mod:key'.
     */
    achievements: (() => {
      const MAX = 100;
      let count = 0;
      const isText = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
      return {
        /** Add one: { name (1-40 characters), hint (1-80), hidden? (true: '???' until earned) }. Returns 'mod:key'. */
        register(key, def) {
          alive('achievements', true);
          const at = `achievements.${key}`;
          if (twin) {
            if (achievementById(`${mod.id}:${key}`)?.mod !== mod.id) fail(at, 'was not registered on the server side; register the same things on both sides');
            return `${mod.id}:${key}`;
          }
          if (typeof key !== 'string' || !KEY_RE.test(key)) fail(at, 'Invalid key (use lowercase letters, digits and _)');
          if (achievementById(`${mod.id}:${key}`)) fail(at, 'already registered');
          if (count >= MAX) fail(at, `a mod can add at most ${MAX}`);
          if (!def || typeof def !== 'object' || Array.isArray(def)) fail(at, 'must be { name, hint, hidden }');
          if (!isText(def.name, 40)) fail(`${at}.name`, 'must be text of 1 to 40 characters');
          if (!isText(def.hint, 80)) fail(`${at}.hint`, 'must be text of 1 to 80 characters');
          if (def.hidden !== undefined && typeof def.hidden !== 'boolean') fail(`${at}.hidden`, 'must be true or false');
          const id = registerAchievement({ key, name: def.name, hint: def.hint, hidden: def.hidden === true }, mod.id);
          count++;
          return id;
        },
        // 2.0: achievements are each player's: player.achievements.grant / has.
        grant() { alive('achievements', false); fail('achievements.grant', "use the player's achievements (player.achievements.grant)"); },
        has() { fail('achievements.has', "use the player's achievements (player.achievements.has)"); },
      };
    })(),

    /**
     * Keys (1.4). register(name, defaultKey, fn), while the mod loads: a key listed in Settings >
     * Controls under Mods as `name` (1-40 characters), which the player can rebind. defaultKey is a
     * KeyboardEvent.code ('KeyM') or '' for none; a default the game or an earlier mod already uses
     * starts not bound. fn() is called on each press while playing (not in a screen or the menu).
     */
    keys: {
      register(name, defaultKey, fn) {
        alive('keys', true);
        if (typeof name !== 'string' || !name.trim() || name.length > 40) fail('keys.register', 'name must be 1 to 40 characters');
        if (typeof defaultKey !== 'string' || defaultKey.length > 32) fail('keys.register', "defaultKey must be a key code like 'KeyM', or ''");
        if (typeof fn !== 'function') fail('keys.register', 'fn must be a function');
        const id = `${mod.id}:${name.trim()}`;
        const mine = MOD_KEYS.filter((k) => k.modId === mod.id);
        if (mine.some((k) => k.id === id)) fail('keys.register', `"${name.trim()}" is already registered`);
        if (mine.length >= KEYS_PER_MOD) fail('keys.register', `a mod has at most ${KEYS_PER_MOD} keys`);
        const entry = { id, label: name.trim(), defaultKey, fn, modId: mod.id };
        MOD_KEYS.push(entry);
        onRollback(() => { const i = MOD_KEYS.indexOf(entry); if (i >= 0) MOD_KEYS.splice(i, 1); });
      },
    },

    /** The biomes (1.3): surface keys as api.world.biome() gives them, and the underground ones. */
    biomes: {
      keys: BIOME_LIST,
      underground: UNDER_LIST,
      info: biomeInfo,
    },

    ui: {
      /** Show a short message above the hotbar. */
      toast: (text) => need().toast(String(text)),
      sound(name, pos) { if (UI_SOUNDS.includes(name)) need().sound(name, pos ? { pos } : undefined); },
      /**
       * A panel on the HUD (1.4), one per mod: { corner: 'top-left' | 'top-right' | 'bottom-left' |
       * 'bottom-right', width, height (16-256) }. Returns { canvas, text(str), show(on) }: draw on the
       * canvas; text sets a line under it. The game places it in that corner's stack and shows it only
       * while playing, hidden with the HUD (F1). Call it from 'ready' or later.
       */
      panel(opts) {
        const o = opts && typeof opts === 'object' ? opts : {};
        if (!PANEL_CORNERS.includes(o.corner)) fail('ui.panel', `corner must be ${PANEL_CORNERS.slice(0, -1).join(', ')} or ${PANEL_CORNERS.at(-1)}`);
        const width = intAt('ui.panel.width', o.width, 16, 256), height = intAt('ui.panel.height', o.height, 16, 256);
        const g = need();
        if (panelMods.has(mod.id)) fail('ui.panel', 'a mod has one panel');
        panelMods.add(mod.id);
        return Object.freeze(g.panel(mod.id, o.corner, width, height));
      },
    },

    /** Small JSON storage for this mod, kept per world. */
    /**
     * Messages between this mod's halves (2.0). Client: send(name, data) to the server, on(name,
     * fn(data)). Server: on(name, fn(data, player)), send(player, name, data) to one player,
     * sendAll(name, data). data: JSON of at most 4096 characters.
     */
    net: {
      on(name, fn) {
        alive('net', false);
        if (typeof name !== 'string' || !name) fail('net.on', 'name must be text');
        if (typeof fn !== 'function') fail('net.on', 'needs a function');
        const k = `${mod.id}\n${name}`;
        if (!NET[side].has(k)) NET[side].set(k, []);
        NET[side].get(k).push({ modId: mod.id, fn });
      },
      send(...a) {
        alive('net', false);
        const [player, name, data] = side === 'server' ? a : [null, ...a];
        if (side === 'server' && !handleGame.has(player)) fail('net.send', 'player must be a player handle (the event\'s player or one from api.players)');
        if (typeof name !== 'string' || !name) fail('net.send', 'name must be text');
        const copy = netCopy(data);
        if (copy === undefined) fail('net.send', `data must be JSON of at most ${MAX_NET_DATA} characters`);
        if (!netLink) return;
        if (side === 'server') { if (player.online) netLink.toClient(player.id, mod.id, name, copy); } else netLink.toServer(mod.id, name, copy);
      },
      sendAll(name, data) {
        alive('net', false);
        if (typeof name !== 'string' || !name) fail('net.send', 'name must be text');
        const copy = netCopy(data);
        if (copy === undefined) fail('net.send', `data must be JSON of at most ${MAX_NET_DATA} characters`);
        if (netLink) netLink.toClient(null, mod.id, name, copy);
      },
    },

    storage: {
      get(key, fallback = null) { const v = modStore(mod.id)[key]; return v === undefined ? fallback : structuredClone(v); },
      set(key, value) { modStore(mod.id)[key] = structuredClone(value); },
    },

    events: {
      /**
       * Listen for a game event. Events: 'ready' (world loaded), 'tick' ({ dt }),
       * 'blockBroken' ({ x, y, z, id }), 'blockPlaced' ({ x, y, z, id }),
       * 'useItem' ({ item, count, hit, preventDefault }),
       * 'chunkGenerated' ({ cx, cz, x0, z0, height, seaLevel, getBlock, setBlock, topY, biome, random })
       * (height and seaLevel from 1.3), and from 1.3 'craft' ({ id, count }: a crafting result taken),
       * 'smelt' ({ id, count }: items taken from a furnace's output), both sent once the items have
       * reached the cursor or the inventory, and 'bucketFilled'
       * ({ x, y, z, id, item }: a bucket scooped the source at x, y, z; id is the fluid's block, item
       * the filled bucket). Scooping never sends blockBroken. All are sent in any game mode.
       * 1.4: blockBroken and blockPlaced carry `by` (null for the player, else the id of the mod whose
       * script placed or broke it with events);
       * useItem has `defaultPrevented`; and 'armorChanged' ({ helmet, chestplate, leggings, boots },
       * as api.player.armor()) is sent when the pieces worn change.
       */
      on(event, fn) {
        alive('events', false);
        if (!SIDE_EVENTS[side].has(event)) fail('events.on', `"${event}" is not sent on the ${side} side`);
        const listeners = SIDES[side].listeners;
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push({ modId: mod.id, fn });
      },
    },
  };
  sideGuards(api, mod, side);
  return Object.freeze(api);
}

// Members that work on one side only (2.0). Anything not listed works on both.
const SERVER_ONLY = ['world.setBlock', 'world.breakBlock', 'world.placeBlock', 'world.container', 'world.dropItem', 'world.setTime',
  'blocks.memory', 'storage.get', 'storage.set', 'players.list', 'players.byName'];
const CLIENT_ONLY = ['ui.toast', 'ui.sound', 'ui.panel', 'keys.register'];
// net.send exists on both sides, with each side's arguments.
SERVER_ONLY.push('net.sendAll');
function sideGuards(api, mod, side) {
  const block = (list, only) => {
    for (const name of list) {
      const [section, member] = name.split('.');
      api[section][member] = () => { throw new Error(`${mod.id}: ${name} works only on the ${only} side`); };
    }
  };
  if (side === 'client') block(SERVER_ONLY, 'server');
  else block(CLIENT_ONLY, 'client');
}

// Resolve a reference to a block or item: a number, a vanilla name ("STONE",
// "COAL") or a namespaced key ("ruby_mod:ruby").
function resolve(ref) {
  if (typeof ref === 'number') return ref;
  if (typeof ref !== 'string') throw new Error(`Bad block/item reference ${JSON.stringify(ref)}`);
  if (ref.includes(':')) {
    const id = names.get(ref);
    if (id === undefined) throw new Error(`Unknown block/item "${ref}" (is the mod that adds it loaded first?)`);
    return id;
  }
  const up = ref.toUpperCase();
  if (up in B) return B[up];
  if (up in I) return I[up];
  throw new Error(`Unknown block/item "${ref}"`);
}

// ---------- crop facts (1.4) ----------
// The first stage of each crop, by crop key ('WHEAT', 'mod:berry'), found once from BLOCKS.
let firstStages = null;
function firstStage(key) {
  if (!firstStages || !firstStages.has(key)) {
    firstStages = new Map();
    for (let id = 0; id < BLOCKS.length; id++) { const c = BLOCKS[id]?.crop; if (c && c.stage === 0) firstStages.set(c.key, id); }
  }
  return firstStages.get(key);
}
// The game's wild plants by block id (the Pumpkin, the pumpkin's wild form, is a block of its own).
const GAME_WILD = new Map(CROPS.filter((c) => c.wild && c.wild !== 'PUMPKIN').map((c) => [B[c.wild], c.key]));
/** { key, stage, stages, next, first, seed, ripe } for a crop stage, { key, wild, first, seed } for a wild plant, else null. */
function cropInfo(id) {
  const b = BLOCKS[id];
  const wildKey = b.wildOf ?? GAME_WILD.get(id);
  if (wildKey !== undefined) {
    const first = firstStage(wildKey) ?? null;
    return { key: wildKey, wild: true, first, seed: first === null ? null : BLOCKS[first].item ?? null };
  }
  const c = b.crop;
  if (!c) return null;
  const first = firstStage(c.key) ?? id;
  let stages = 0;
  for (let s = first; s !== null && s !== undefined && BLOCKS[s].crop?.key === c.key; s = BLOCKS[s].crop.next) stages++;
  return { key: c.key, stage: c.stage, stages, next: c.next, first, seed: BLOCKS[first].item ?? null, ripe: c.next === null };
}
/** The four worn stacks as mods see them (api.player.armor and the armorChanged event). */
function armorOf(stacks) {
  return Object.fromEntries(ARMOR_SLOTS.map((n, i) => {
    const s = stacks[i];
    return [n, s ? { id: s.id, count: s.count, durability: s.dur ?? null } : null];
  }));
}
export { armorOf };

const biomeKey = (b) => BIOME_KEYS[b] || 'plains';
const BIOME_LIST = Object.freeze([...BIOME_KEYS]);
const UNDER_LIST = Object.freeze([...UNDER_KEYS]);
/** { key, name, id, underground, precipitation, spawnable } for a surface key, { key, name, id, underground } for an underground one, else null. */
function biomeInfo(key) {
  if (typeof key !== 'string') return null;
  let id = BIOME_KEYS.indexOf(key);
  if (id >= 0) return { key, name: BIOME_NAMES[id], id, underground: false, precipitation: BIOMES[id].precip, spawnable: BIOMES[id].spawnable };
  id = UNDER_KEYS.indexOf(key) + 1;
  return id > 0 ? { key, name: UNDER_NAMES[id], id, underground: true } : null;
}
function nameOf(id) {
  for (const [k, v] of names) if (v === id) return k;
  for (const k in B) if (B[k] === id) return k;
  for (const k in I) if (I[k] === id) return k;
  return null;
}
export { biomeKey };

// Undo everything a mod registered (used when its loading fails part-way).
// Its ids stay reserved so a later fixed version gets the same ones.
function rollback(modId) {
  // The mod's own undo steps first, newest first.
  const undo = undoers.get(modId) || [];
  undoers.delete(modId);
  for (let i = undo.length - 1; i >= 0; i--) {
    try { undo[i](); } catch (e) { console.error(`[${modId}] rollback step failed:`, e); }
  }
  for (const [key, id] of names) {
    if (!key.startsWith(`${modId}:`)) continue;
    if (isBlockId(id)) BLOCKS[id] = BLOCKS[B.AIR];
    else delete ITEMS[id];
    names.delete(key);
    for (let i = CREATIVE_ITEMS.length - 1; i >= 0; i--) if (CREATIVE_ITEMS[i] === id) CREATIVE_ITEMS.splice(i, 1);
  }
  for (const list of [RECIPES, SMELTS, EXTRA_ORES]) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].mod === modId) list.splice(i, 1);
  }
  for (const s of Object.values(SIDES)) {
    for (const list of s.listeners.values()) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].modId === modId) list.splice(i, 1);
    }
  }
  removeModAchievements(modId);
  handleFor.delete(modId);
  for (const m of Object.values(NET)) for (const k of [...m.keys()]) if (k.startsWith(`${modId}\n`)) m.delete(k);
}

// Called by the game. A failing listener is reported once and then disabled.
function emitTo(side, event, payload) {
  const list = SIDES[side].listeners.get(event);
  if (!list) return;
  const ps = side === 'server' && payload && isPlayerState(payload.player) ? payload.player : null;
  for (const entry of [...list].reverse()) {
    let p = payload;
    if (ps) {
      // A copy per mod with its own handle; descriptors keep getters such as useItem's defaultPrevented.
      p = Object.defineProperties({}, Object.getOwnPropertyDescriptors(payload));
      p.player = handleFor.get(entry.modId)?.(ps) ?? null;
    }
    runHandler(list, entry, `"${event}"`, [p]);
  }
}

// Sent by emitSoon, in order, once the click or step that queued them has finished.
const soon = [];
function flushSoon() { for (const [event, payload] of soon.splice(0)) emitServer(event, payload); }
/** An event on the server side (the engine's rules). */
export function emitServer(event, payload) { emitTo('server', event, payload); }
/** An event on the client side (this player's own game). */
export function emitClient(event, payload) { emitTo('client', event, payload); }
/** A mod key was pressed while playing (main.js): its fn runs; one that throws is reported and disabled. */
export function pressModKey(entry) {
  if (entry.dead) return;
  try { entry.fn(); } catch (e) {
    entry.dead = true;
    console.error(`[${entry.modId}] key "${entry.label}" failed and was disabled:`, e);
  }
}

/**
 * Send an event once the current click or step has finished (a microtask later), each queued
 * event once and in order. The game sends `craft` and `smelt` this way: a take is reported after
 * the items have landed in the cursor or the inventory.
 */
export function emitSoon(event, payload) {
  if (!soon.length) queueMicrotask(flushSoon);
  soon.push([event, payload]);
}

function applyContent(api, content) {
  for (const [key, def] of Object.entries(content.blocks || {})) api.blocks.register(key, def);
  for (const [key, def] of Object.entries(content.items || {})) api.items.register(key, def);
  for (const r of content.recipes || []) api.recipes.add(r);
  for (const s of content.smelting || []) api.recipes.addSmelting(s);
  for (const f of content.fuels || []) api.recipes.addFuel(f);
  for (const o of content.ores || []) api.worldgen.addOre(o);
  for (const [key, def] of Object.entries(content.crops || {})) api.crops.register(key, def);
  for (const [key, def] of Object.entries(content.achievements || {})) api.achievements.register(key, def);
}

/** Reads a mod's file by URL: the page fetches it; a server passes a reader for file: URLs. */
async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/**
 * Load mods (already in dependency order). Each entry: { id, name, version, modApi, environment,
 * base, entrypoints }. `sides`: the sides this process has ('server', 'client' or both, server
 * first); a mod's content is applied once and its init runs once per side it runs on (a mod with
 * environment 'client' only on a client side, 'server' only on a server side). `read(url)` reads a
 * mod's content file. A mod that fails is skipped; the others still load.
 */
export async function loadMods(mods, { sides = ['server'], read = fetchText } = {}) {
  processSides = [...sides];
  const pending = [];
  pending.lateResolve = [];
  for (const m of mods) {
    const environment = ['client', 'server'].includes(m.environment) ? m.environment : 'both';
    const record = { id: m.id, name: m.name || m.id, version: m.version, environment, ok: true, error: null };
    loadedMods.push(record);
    if (typeof m.base === 'string' && /^file:/.test(m.base)) modBases.set(m.base, m.id);
    const before = { tasks: pending.length, late: pending.lateResolve.length };
    const life = { loaded: false, dead: false };
    if (!supportsApi(m.modApi)) {
      record.ok = false;
      record.error = `Made for mod API ${m.modApi || 'none given'}; this game runs mods made for mod API 2.0`;
      console.error(`Mod ${m.id} not loaded: ${record.error}`);
      continue;
    }
    const runs = processSides.filter((side) => environment === 'both' || environment === side);
    if (!runs.length) {
      record.skipped = environment; // runs only on the other side
      continue;
    }
    try {
      const ep = m.entrypoints || {};
      let init = null;
      if (ep.main) {
        const module = await import(new URL(ep.main, m.base).toString());
        init = module.default || module.init;
        if (typeof init !== 'function') throw new Error(`${ep.main} must export a default or init function`);
      }
      for (const [n, side] of runs.entries()) {
        const api = createApi(m, m.base, pending, life, side, n > 0);
        if (n === 0 && ep.content) {
          let text;
          try { text = await read(new URL(ep.content, m.base).toString()); } catch { throw new Error(`Could not read ${ep.content}`); }
          applyContent(api, JSON.parse(text));
        }
        if (init) await init(api);
        if (n === 0) {
          // Run this mod's late steps now so errors are attributed to it.
          for (const fn of pending.lateResolve.slice(before.late)) fn();
          await Promise.all(pending.slice(before.tasks));
        }
      }
      undoers.delete(m.id); // loaded: nothing left to undo
      life.loaded = true;
      console.log(`Loaded mod ${m.id} ${m.version}`);
    } catch (e) {
      life.dead = true; // what it still holds of its api registers nothing more
      record.ok = false;
      record.error = e.message || String(e);
      pending.lateResolve.length = before.late; // drop its queued steps
      pending.length = before.tasks;
      rollback(m.id);
      console.error(`Mod ${m.id} failed to load:`, e);
    }
  }
  refreshBlockTables();
  return loadedMods;
}

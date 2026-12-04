// Mod loading and the mod API.
//
// Mods are loaded by boot.js before the game starts, in the order the launcher
// resolved (dependencies first). A mod can provide:
//   - entrypoints.content: a JSON file with { blocks, items, recipes, ores }
//   - entrypoints.main:    an ES module exporting `default` or `init`, called with the API
// Full documentation: the Minecraft-2-Modding-Support repository (docs/api.md).
import { B, BLOCKS, FLOW_BASE, defineBlock, refreshBlockTables } from './blocks.js';
import { I, ITEMS, RECIPES, CREATIVE_ITEMS } from './items.js';
import { EXTRA_ORES } from './world.js';
import { EXTRA_TILES, TILE } from './textures.js';

export const MOD_API_VERSION = '1.0.0';

// Ids handed to mods. Block ids must fit the world's Uint8 storage.
const BLOCK_IDS = { first: 64, last: 255 };
const ITEM_IDS = { first: 1024, last: 65535 };
const TILES = { first: 112, last: 255 };
const ID_KEY = 'blockhaven-mod-ids';
const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const TOOLS = ['pickaxe', 'axe', 'shovel', 'sword'];
const SHAPES = ['cube', 'cross'];
const SOUNDS = ['stone', 'dirt', 'grass', 'sand', 'wood', 'glass', 'snow'];

const listeners = new Map(); // event -> [{ modId, fn }]
const names = new Map();     // 'mod:key' -> id, for everything mods registered
const tileOf = new Map();    // 'mod:texture' -> atlas tile index
export const loadedMods = []; // { id, name, version, ok, error }

// Block and item ids are saved in worlds, so a mod's things keep the same ids
// between sessions. The table lives next to the save in localStorage.
let idTable;
function ids() {
  if (!idTable) {
    try { idTable = JSON.parse(localStorage.getItem(ID_KEY)) || {}; } catch { idTable = {}; }
    idTable.blocks ||= {}; idTable.items ||= {};
  }
  return idTable;
}
function saveIds() { try { localStorage.setItem(ID_KEY, JSON.stringify(ids())); } catch { /* storage full */ } }

function allocate(table, key, range, inUse) {
  const t = ids()[table];
  if (t[key] !== undefined) return t[key];
  const taken = new Set(Object.values(t));
  for (let i = range.first; i <= range.last; i++) {
    if (!taken.has(i) && !inUse(i)) { t[key] = i; saveIds(); return i; }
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
function createApi(mod, base, pending) {
  const qualify = (key) => {
    if (typeof key !== 'string' || !KEY_RE.test(key)) throw new Error(`Invalid key "${key}" (use lowercase letters, digits and _)`);
    return `${mod.id}:${key}`;
  };
  const url = (path) => new URL(path, base).toString();

  // A texture spec is a hex color ("#aa3322") or a PNG path inside the mod.
  const texture = (spec, name) => {
    if (typeof spec !== 'string') throw new Error(`${name}: texture must be a color like "#aa3322" or a .png path`);
    // Tiles only live in this session's atlas, so they need no stable numbering.
    const tkey = `${mod.id}:${spec}`;
    let tile = tileOf.get(tkey);
    if (tile === undefined) {
      tile = TILES.first + tileOf.size;
      if (tile > TILES.last) throw new Error('Too many mod textures (limit 144 per session)');
      tileOf.set(tkey, tile);
      const rgb = hexColor(spec);
      if (rgb) EXTRA_TILES.set(tile, colorTile(rgb, hashStr(spec)));
      else {
        EXTRA_TILES.set(tile, colorTile([255, 0, 255], 1)); // placeholder until the image loads
        pending.push(imageTile(url(spec)).then((px) => EXTRA_TILES.set(tile, px), (e) => { throw new Error(`${name}: could not load texture ${spec} (${e.message || e})`); }));
      }
    }
    return tile;
  };

  // Resolve a reference to a block or item: a number, a vanilla name ("STONE",
  // "COAL") or a namespaced key ("ruby_mod:ruby").
  const resolve = (ref) => {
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
  };

  const api = {
    apiVersion: MOD_API_VERSION,
    mod: { id: mod.id, name: mod.name, version: mod.version },
    host: window.blockhavenHost ? { playerName: window.blockhavenHost.playerName, gameVersion: window.blockhavenHost.gameVersion } : null,
    log: (...a) => console.log(`[${mod.id}]`, ...a),
    warn: (...a) => console.warn(`[${mod.id}]`, ...a),
    /** URL of a file inside the mod, for fetch() or new Image(). */
    resolveUrl: url,
    /** Numeric id for a vanilla name or "modid:key". */
    id: resolve,
    vanilla: { blocks: { ...B }, items: { ...I } },

    blocks: {
      /**
       * Register a block. Returns its numeric id.
       * def: { name, texture | textures: { all, top, side, bottom }, shape: 'cube'|'cross',
       *        hardness, tool, tier, light (0-15), transparent, solid, gravity, sound,
       *        drops: null | ref | [[ref, count], ...], creative (default true) }
       */
      register(key, def = {}) {
        const full = qualify(key);
        if (names.has(full)) throw new Error(`${full} is already registered`);
        const id = allocate('blocks', full, BLOCK_IDS, blockTaken);
        const tx = def.textures || { all: def.texture || '#ff00ff' };
        const all = tx.all || tx.side || '#ff00ff';
        const side = texture(tx.side || all, full);
        const top = texture(tx.top || all, full);
        const bottom = texture(tx.bottom || tx.top || all, full);
        const shape = def.shape || 'cube';
        if (!SHAPES.includes(shape)) throw new Error(`${full}: shape must be ${SHAPES.join(' or ')}`);
        if (def.tool != null && !TOOLS.includes(def.tool)) throw new Error(`${full}: tool must be one of ${TOOLS.join(', ')}`);
        const cross = shape === 'cross';
        const transparent = cross || !!def.transparent;
        const block = defineBlock(String(def.name || key), top, side, bottom, {
          shape,
          opaque: !transparent,
          cutout: transparent && !cross,
          solid: def.solid ?? !cross,
          lightOp: transparent ? 0 : 15,
          emit: Math.max(0, Math.min(15, def.light | 0)),
          hardness: typeof def.hardness === 'number' ? def.hardness : 1,
          tool: def.tool || null,
          tier: def.tier | 0,
          gravity: !!def.gravity,
          replaceable: cross,
          support: cross,
          sound: SOUNDS.includes(def.sound) ? def.sound : cross ? 'grass' : 'stone',
          mod: mod.id,
          key: full,
        });
        if (def.drops === null) block.drop = null;
        else if (def.drops !== undefined) {
          // Resolved after all mods load so drops can name items registered later.
          pending.lateResolve.push(() => {
            block.drop = Array.isArray(def.drops) ? def.drops.map(([r, n]) => [resolve(r), n | 0 || 1]) : resolve(def.drops);
          });
        }
        BLOCKS[id] = block;
        names.set(full, id);
        if (def.creative !== false) CREATIVE_ITEMS.push(id);
        return id;
      },
    },

    items: {
      /**
       * Register an item. Returns its numeric id.
       * def: { name, texture, stack (1-64), food, saturation,
       *        tool: { type, tier, speed, durability, damage }, creative (default true) }
       */
      register(key, def = {}) {
        const full = qualify(key);
        if (names.has(full)) throw new Error(`${full} is already registered`);
        const id = allocate('items', full, ITEM_IDS, itemTaken);
        const item = { id, name: String(def.name || key), tile: texture(def.texture || '#ff00ff', full), stack: Math.max(1, Math.min(64, def.stack ?? 64)), mod: mod.id, key: full };
        if (def.food) { item.food = +def.food; item.sat = +(def.saturation ?? def.food * 0.6); }
        if (def.tool) {
          const t = def.tool;
          if (!TOOLS.includes(t.type)) throw new Error(`${full}: tool.type must be one of ${TOOLS.join(', ')}`);
          item.stack = 1;
          item.tool = { type: t.type, tier: t.tier | 0 || 1, speed: t.speed ?? 2, dur: t.durability ?? 100, dmg: t.damage ?? 2 };
        }
        ITEMS[id] = item;
        names.set(full, id);
        if (def.creative !== false) CREATIVE_ITEMS.push(id);
        return id;
      },
    },

    recipes: {
      /** Add a crafting recipe: { output: [ref, count], inputs: [[ref, count], ...] } */
      add(recipe) {
        pending.lateResolve.push(() => {
          const out = [resolve(recipe.output[0]), recipe.output[1] | 0 || 1];
          const inputs = recipe.inputs.map(([r, n]) => [Array.isArray(r) ? { any: r.map(resolve), label: `any of ${r.length}` } : resolve(r), n | 0 || 1]);
          RECIPES.push({ out, in: inputs, mod: mod.id });
        });
      },
    },

    worldgen: {
      /** Generate ore veins in stone: { block, veinsPerChunk, minY, maxY, size } */
      addOre(o) {
        pending.lateResolve.push(() => {
          EXTRA_ORES.push({
            block: resolve(o.block),
            count: Math.max(0, Math.min(64, o.veinsPerChunk ?? 4)),
            minY: Math.max(1, o.minY ?? 4),
            maxY: Math.min(127, o.maxY ?? 64),
            size: Math.max(1, Math.min(32, o.size ?? 5)),
            mod: mod.id,
          });
        });
      },
    },

    events: {
      /**
       * Listen for a game event. Events: 'ready' (world loaded), 'tick' ({ dt }),
       * 'blockBroken' ({ x, y, z, id }), 'blockPlaced' ({ x, y, z, id }).
       */
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push({ modId: mod.id, fn });
      },
    },
  };
  return Object.freeze(api);
}

// Undo everything a mod registered (used when its loading fails part-way).
// Its ids stay reserved so a later fixed version gets the same ones.
function rollback(modId) {
  for (const [key, id] of names) {
    if (!key.startsWith(`${modId}:`)) continue;
    if (id < 256) BLOCKS[id] = BLOCKS[B.AIR];
    else delete ITEMS[id];
    names.delete(key);
    for (let i = CREATIVE_ITEMS.length - 1; i >= 0; i--) if (CREATIVE_ITEMS[i] === id) CREATIVE_ITEMS.splice(i, 1);
  }
  for (const list of [RECIPES, EXTRA_ORES]) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].mod === modId) list.splice(i, 1);
  }
  for (const list of listeners.values()) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].modId === modId) list.splice(i, 1);
  }
}

// Called by the game. A failing listener is reported once and then disabled.
export function emit(event, payload) {
  const list = listeners.get(event);
  if (!list) return;
  for (let i = list.length - 1; i >= 0; i--) {
    try { list[i].fn(payload); } catch (e) {
      console.error(`[${list[i].modId}] "${event}" handler failed and was disabled:`, e);
      list.splice(i, 1);
    }
  }
}

function applyContent(api, content) {
  for (const [key, def] of Object.entries(content.blocks || {})) api.blocks.register(key, def);
  for (const [key, def] of Object.entries(content.items || {})) api.items.register(key, def);
  for (const r of content.recipes || []) api.recipes.add(r);
  for (const o of content.ores || []) api.worldgen.addOre(o);
}

/**
 * Load mods (already in dependency order). Each entry: { id, name, version, base, entrypoints }.
 * A mod that fails is skipped; the others still load.
 */
export async function loadMods(mods) {
  const pending = [];
  pending.lateResolve = [];
  for (const m of mods) {
    const record = { id: m.id, name: m.name || m.id, version: m.version, ok: true, error: null };
    loadedMods.push(record);
    const before = { tasks: pending.length, late: pending.lateResolve.length };
    try {
      const api = createApi(m, m.base, pending);
      const ep = m.entrypoints || {};
      if (ep.content) {
        const res = await fetch(new URL(ep.content, m.base));
        if (!res.ok) throw new Error(`Could not read ${ep.content}`);
        applyContent(api, await res.json());
      }
      if (ep.main) {
        const module = await import(new URL(ep.main, m.base).toString());
        const init = module.default || module.init;
        if (typeof init !== 'function') throw new Error(`${ep.main} must export a default or init function`);
        await init(api);
      }
      // Run this mod's late steps now so errors are attributed to it.
      for (const fn of pending.lateResolve.slice(before.late)) fn();
      await Promise.all(pending.slice(before.tasks));
      console.log(`Loaded mod ${m.id} ${m.version}`);
    } catch (e) {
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

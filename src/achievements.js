// Achievements: the list, the rules that earn them, a world's tracker (its save field
// `achievements`), the rows mods add, and the rows the achievement screens draw.
// No DOM: main.js feeds events in and the screens draw viewRows().
import { B, BLOCKS, BLOCK_KEYS, isTorch } from './blocks.js';
import { I } from './items.js';
import { WOODS, STONES, COLOURS, CROPS, SMELTING, ARMOR_SETS, TOOL_TYPES, TIERS, toolKey, armorKey } from './content.js';
import { BIOME_KEYS } from './biomes.js';

/** Groups in screen order: [key, title]. Mod rows go in a seventh, 'mods' ('Mods'). */
export const GROUPS = [['start', 'Getting Started'], ['mining', 'Mining and Smelting'], ['exploring', 'Exploring'],
  ['building', 'Building'], ['farming', 'Farming and Cooking'], ['survival', 'Survival']];
const MODS_TITLE = 'Mods';
/** Keys of the underground biomes for the `under` event, by UNDER id minus 1. */
export const UNDER_KEYS = ['crystal_caverns', 'mossy_hollows', 'ember_depths'];

// ---------- id groups ----------
const tier = (key) => TIERS.find((t) => t.key === key);
const gameBlocks = (test) => BLOCK_KEYS.flatMap((k, id) => (k !== undefined && test(BLOCKS[id], id) ? [id] : []));
const LOGS = WOODS.map((w) => B[w.log]);
const STONE_TOOLS = TOOL_TYPES.map((type) => I[toolKey(type, tier('stone'))]);
const EMBER_TOOLS = TOOL_TYPES.map((type) => I[toolKey(type, tier('ember'))]);
const TORCHES = gameBlocks((b, id) => isTorch(id));
const INGOTS = SMELTING.map(([, ingot]) => I[ingot]);
const DOORS = gameBlocks((b) => b.door === true);
const LADDERS = gameBlocks((b) => b.climb === true);
const STAINED_GLASS = COLOURS.map((c) => B[`GLASS_${c.key}`]);
const STONE_BRICKS = STONES.map((s) => B[`${s.key}_BRICKS`]);
const HOES = Object.keys(I).filter((k) => k.startsWith('HOE_')).map((k) => I[k]);
const FIRST_STAGES = CROPS.map((c) => B[`${c.block}_0`]);
const FIELD_CROPS = CROPS.filter((c) => c.ripe).map((c) => c.key);

// ---------- the list ----------
const H = { hidden: true };
const LIST = [
  ['first_timber', 'start', 'First Timber', 'Break a log.', 'break', { ids: LOGS }],
  ['place_to_work', 'start', 'A Place to Work', 'Craft a Crafting Table.', 'craft', { ids: [B.CRAFTING_TABLE] }],
  ['tool_in_hand', 'start', 'Tool in Hand', 'Craft a Wooden Pickaxe.', 'craft', { ids: [I.PICK_WOOD] }],
  ['harder_edge', 'start', 'Harder Edge', 'Craft any stone tool.', 'craft', { ids: STONE_TOOLS }],
  ['small_flame', 'start', 'Small Flame', 'Place a torch.', 'place', { ids: TORCHES }],
  ['first_fire', 'start', 'First Fire', 'Craft a Furnace.', 'craft', { ids: [B.FURNACE] }],
  ['somewhere_to_keep_it', 'start', 'Somewhere to Keep It', 'Craft a Chest.', 'craft', { ids: [B.CHEST] }],
  ['black_seam', 'mining', 'Black Seam', 'Get some Coal.', 'item', { ids: [I.COAL] }],
  ['out_of_the_fire', 'mining', 'Out of the Fire', 'Take an ingot out of a furnace.', 'smelt', { ids: INGOTS }],
  ['alloyed', 'mining', 'Alloyed', 'Make a Bronze Ingot.', 'item', { ids: [I.BRONZE_INGOT] }],
  ['iron_resolve', 'mining', 'Iron Resolve', 'Craft an Iron Pickaxe.', 'craft', { ids: [I.PICK_IRON] }],
  ['three_colours', 'mining', 'Three Colours', 'Find a Ruby, a Sapphire and a Topaz.', 'item', { all: [I.RUBY, I.SAPPHIRE, I.TOPAZ] }],
  ['shard_of_sky', 'mining', 'Shard of Sky', 'Find a Skyglass Shard.', 'item', { ids: [I.SHARD] }],
  ['heart_of_the_depths', 'mining', 'Heart of the Depths', 'Take an Embersteel Ingot out of a furnace.', 'smelt', { ids: [I.EMBERSTEEL_INGOT] }],
  ['emberforged', 'mining', 'Emberforged', 'Craft any Emberforged tool.', 'craft', { ids: EMBER_TOOLS }],
  ['furnace_keeper', 'mining', 'Furnace Keeper', 'Take 100 smelted items out of furnaces.', 'smelt', { n: 100 }],
  ['thousand_strikes', 'mining', 'A Thousand Strikes', 'Break 1,000 blocks.', 'break', { n: 1000 }],
  ['stretch_your_legs', 'exploring', 'Stretch Your Legs', 'Travel 1,000 blocks.', 'distance', { n: 1000 }],
  ['far_afield', 'exploring', 'Far Afield', 'Travel 10,000 blocks.', 'distance', { n: 10000 }],
  ['change_of_scenery', 'exploring', 'Change of Scenery', 'Visit 5 biomes.', 'biome', { n: 5 }],
  ['well_travelled', 'exploring', 'Well Travelled', 'Visit 15 biomes.', 'biome', { n: 15 }],
  ['every_horizon', 'exploring', 'Every Horizon', 'Visit all 31 biomes.', 'biome', { n: BIOME_KEYS.length }],
  ['below_the_roots', 'exploring', 'Below the Roots', 'Stand half way down to bedrock.', 'y', { frac: 0.5 }],
  ['rock_bottom', 'exploring', 'Rock Bottom', 'Stand at the bottom of the world.', 'y', { frac: 0.04 }],
  ['thin_air', 'exploring', 'Thin Air', 'Stand 128 blocks above sea level.', 'y', { above: 128 }],
  ['the_three_deeps', 'exploring', 'The Three Deeps', 'Enter Crystal Caverns, Mossy Hollows and Ember Depths.', 'under', { n: 3 }],
  ['feet_on_a_cloud', 'exploring', 'Feet on a Cloud', 'Stand on a sky island.', 'island', H],
  ['stone_on_stone', 'building', 'Stone on Stone', 'Place 100 blocks.', 'place', { n: 100 }],
  ['raised_by_hand', 'building', 'Raised by Hand', 'Place 1,000 blocks.', 'place', { n: 1000 }],
  ['knock_first', 'building', 'Knock First', 'Place a door.', 'place', { ids: DOORS }],
  ['rung_by_rung', 'building', 'Rung by Rung', 'Place a ladder.', 'place', { ids: LADDERS }],
  ['coloured_light', 'building', 'Coloured Light', 'Craft any stained glass.', 'craft', { ids: STAINED_GLASS }],
  ['dressed_stone', 'building', 'Dressed Stone', 'Craft any stone bricks.', 'craft', { ids: STONE_BRICKS }],
  ['lamplighter', 'building', 'Lamplighter', 'Craft a Copper or Silver Lantern.', 'craft', { ids: [B.LANTERN_COPPER, B.LANTERN_SILVER] }],
  ['ceiling_of_the_world', 'building', 'Ceiling of the World', 'Place a block at the top of the world.', 'place', { top: true, ...H }],
  ['turned_earth', 'farming', 'Turned Earth', 'Craft a hoe.', 'craft', { ids: HOES }],
  ['seed_in_the_ground', 'farming', 'Seed in the Ground', 'Plant a crop on farmland.', 'place', { ids: FIRST_STAGES }],
  ['first_harvest', 'farming', 'First Harvest', 'Harvest a ripe crop.', 'harvest', { n: 1 }],
  ['full_barn', 'farming', 'Full Barn', 'Harvest 100 ripe crops.', 'harvest', { n: 100 }],
  ['five_fields', 'farming', 'Five Fields', 'Harvest Wheat, Carrot, Potato, Tomato and Flax.', 'harvest', { all: FIELD_CROPS }],
  ['daily_loaf', 'farming', 'Daily Loaf', 'Craft Bread.', 'craft', { ids: [I.BREAD] }],
  ['hot_meal', 'farming', 'Hot Meal', 'Take cooked food out of a furnace.', 'smelt', { ids: [I.MEAT_COOKED, I.BAKED_POTATO, I.ROASTED_CARROT] }],
  ['harvest_supper', 'farming', 'Harvest Supper', 'Craft Tomato Soup and Pumpkin Pie.', 'craft', { all: [I.TOMATO_SOUP, I.PUMPKIN_PIE] }],
  ['venison_tonight', 'survival', 'Venison Tonight', 'Defeat a Bramblebuck.', 'kill', { type: 'buck', n: 1 }],
  ['stand_your_ground', 'survival', 'Stand Your Ground', 'Defeat a Hollow.', 'kill', { type: 'hollow', n: 1 }],
  ['night_watch', 'survival', 'Night Watch', 'Defeat 25 Hollows.', 'kill', { type: 'hollow', n: 25 }],
  ['second_skin', 'survival', 'Second Skin', 'Wear a piece of armor.', 'armor', { pieces: 1 }],
  ['head_to_toe', 'survival', 'Head to Toe', 'Wear a full set of one kind of armor.', 'armor', { set: 'any' }],
  ['walking_furnace', 'survival', 'Walking Furnace', 'Wear a full Emberforged set.', 'armor', { set: 'EMBER' }],
  ['patchwork_knight', 'survival', 'Patchwork Knight', 'Wear four pieces from four different sets.', 'armor', { mixed: true, ...H }],
];

const freezeRule = (rule) => Object.fromEntries(Object.entries(rule).map(([k, v]) => [k, Array.isArray(v) ? Object.freeze([...v]) : v]));
/**
 * The game's own fifty, in list order: { id, group, name, hint, hidden?, on, ...rule }. The list
 * and each row are frozen; mod rows are kept apart (allAchievements, achievementById).
 */
export const ACHIEVEMENTS = Object.freeze(LIST.map(([id, group, name, hint, on, rule]) => Object.freeze({ id, group, name, hint, on, ...freezeRule(rule) })));
// Mod rows (registerAchievement), in registration order; each carries `mod` and group 'mods'.
const MOD_ROWS = [];
/** Every achievement listed now: a new array of the game's, then mod rows in registration order. */
export function allAchievements() { return [...ACHIEVEMENTS, ...MOD_ROWS]; }

const BIOME_SET = new Set(BIOME_KEYS);
const UNDER_SET = new Set(UNDER_KEYS);
// Compiled rules by id: `ids` as a Set of numbers, `all` as a Set of strings (progress keys).
const RULES = new Map();
const compile = (a) => RULES.set(a.id, {
  ids: a.ids ? new Set(a.ids) : null,
  all: a.all ? new Set(a.all.map(String)) : null,
  // The keys a biome or under row counts: only the game's own (a mod's biome key does not).
  keys: a.on === 'biome' ? BIOME_SET : a.on === 'under' ? UNDER_SET : null,
  n: a.n ?? 1,
});
ACHIEVEMENTS.forEach(compile);
const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
/** The listed row with this id (the game's or a loaded mod's), or undefined. */
export const achievementById = (id) => BY_ID.get(id);

// ---------- mod rows ----------
const MOD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const MOD_ID = /^[a-z][a-z0-9_]{1,63}$/; // as the launcher checks a mod's id
const text = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
/**
 * Add a mod's achievement, earned only by Tracker.grant: def { key, name, hint, hidden }.
 * Returns its id, '<modId>:<key>'. Throws on a bad key, name (1-40 characters) or hint (1-80),
 * or an id already listed.
 */
export function registerAchievement(def, modId) {
  if (typeof modId !== 'string' || !MOD_ID.test(modId)) throw new Error(`An achievement needs a mod id of 2 to 64 lowercase letters, digits and _ (got ${JSON.stringify(modId)})`);
  if (!def || typeof def !== 'object') throw new Error(`${modId}: an achievement must be an object`);
  if (typeof def.key !== 'string' || !MOD_KEY.test(def.key)) throw new Error(`${modId}: bad achievement key ${def.key}`);
  const id = `${modId}:${def.key}`;
  if (!text(def.name, 40)) throw new Error(`${id}: the name must be text of 1 to 40 characters`);
  if (!text(def.hint, 80)) throw new Error(`${id}: the hint must be text of 1 to 80 characters`);
  if (BY_ID.has(id)) throw new Error(`Achievement ${id} already exists`);
  const row = Object.freeze({ id, name: def.name, hint: def.hint, hidden: def.hidden === true, mod: modId, group: 'mods', on: 'grant' });
  MOD_ROWS.push(row);
  BY_ID.set(id, row);
  compile(row);
  return id;
}
/** Remove every achievement a mod registered. Trackers keep what they earned of them. */
export function removeModAchievements(modId) {
  for (let i = MOD_ROWS.length - 1; i >= 0; i--) {
    const a = MOD_ROWS[i];
    if (a.mod === modId) {
      MOD_ROWS.splice(i, 1);
      BY_ID.delete(a.id);
      RULES.delete(a.id);
    }
  }
}

// ---------- the tracker ----------
// Armor item id -> [slot, set key].
const ARMOR = new Map(ARMOR_SETS.flatMap((s) => [0, 1, 2, 3].map((slot) => [I[armorKey(slot, s)], [slot, s.key]])));
const NONE = Object.freeze([]);
const SET_EVENTS = new Set(['biome', 'under']);
const COUNT_EVENTS = new Set(['place', 'break', 'craft', 'smelt', 'harvest', 'kill', 'distance']);
const MAX_STEP = 3; // a distance event above this is a teleport, not a walk
const TOP_Y_LIMIT = 480;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isKeyList = (v) => Array.isArray(v) && v.every((k) => typeof k === 'string');

/** Does this row keep its progress as a set of keys (true), a count (false), or keep none (null)? */
function progressKind(a) {
  if (a.all) return true;
  if (SET_EVENTS.has(a.on)) return true;
  if (COUNT_EVENTS.has(a.on) && !a.top) return false;
  return null;
}

/** One world's achievements: what it has earned (with when) and the progress towards the rest. */
export class Tracker {
  /** `saved` is the save's `achievements` field, or anything else for a fresh start. */
  constructor(saved) {
    /** id -> time earned (ms). Ids no longer listed (a removed mod's) are kept for the save. */
    this.earned = new Map();
    // id -> number | Set of keys, for listed rows not yet earned; `other` keeps unlisted ids' raw progress.
    this.progress = new Map();
    this.other = {};
    const s = isObject(saved) ? saved : {};
    if (isObject(s.earned)) {
      for (const [id, ms] of Object.entries(s.earned)) if (isCount(ms) && ms > 0) this.earned.set(id, ms);
    }
    if (isObject(s.progress)) {
      for (const [id, p] of Object.entries(s.progress)) {
        const a = BY_ID.get(id);
        if (!a) {
          // Not listed (a removed mod's, or from a later version): kept as it is for the save.
          if (isCount(p) || isKeyList(p)) this.other[id] = Array.isArray(p) ? [...p] : p;
          continue;
        }
        if (this.earned.has(id)) continue;
        const kind = progressKind(a);
        if (kind === false && isCount(p)) this.progress.set(id, p);
        else if (kind === true && isKeyList(p)) {
          const { all, keys } = RULES.get(id);
          const allowed = all || keys;
          this.progress.set(id, new Set(allowed ? p.filter((k) => allowed.has(k)) : p));
        }
      }
    }
    // Rows not yet earned, by event type, in list order.
    this.pending = new Map();
    for (const a of ACHIEVEMENTS) {
      if (this.earned.has(a.id)) continue;
      if (!this.pending.has(a.on)) this.pending.set(a.on, []);
      this.pending.get(a.on).push(a);
    }
  }

  has(id) { return this.earned.has(id); }

  /** Feed one event; returns the ids it earned, in list order (a shared empty array when none). */
  handle(type, data, now = Date.now()) {
    const rows = this.pending.get(type);
    if (!rows || rows.length === 0) return NONE;
    let out = NONE;
    for (const a of rows) {
      if (this.meets(a, data)) {
        if (out === NONE) out = [];
        out.push(a.id);
      }
    }
    if (out === NONE) return NONE;
    for (const id of out) this.earn(id, now);
    return out;
  }

  /** Earn a listed achievement directly; false when it is not listed or already earned. */
  grant(id, now = Date.now()) {
    if (!BY_ID.has(id) || this.earned.has(id)) return false;
    this.earn(id, now);
    return true;
  }

  earn(id, now) {
    this.earned.set(id, Number.isFinite(now) && now > 0 ? now : Date.now());
    this.progress.delete(id);
    const a = BY_ID.get(id);
    const rows = a && this.pending.get(a.on);
    if (rows) {
      const i = rows.indexOf(a);
      if (i >= 0) rows.splice(i, 1);
    }
  }

  count(id, add, n) {
    const total = (this.progress.get(id) || 0) + add;
    this.progress.set(id, total);
    return total >= n;
  }

  keys(id, key, n) {
    let set = this.progress.get(id);
    if (!set) this.progress.set(id, (set = new Set()));
    set.add(key);
    return set.size >= n;
  }

  /** Does this event earn row `a`? Updates its progress. */
  meets(a, data) {
    const rule = RULES.get(a.id);
    switch (a.on) {
      case 'item': {
        if (rule.ids) return rule.ids.has(data);
        const k = String(data);
        return rule.all.has(k) && this.keys(a.id, k, rule.all.size);
      }
      case 'place': case 'break': case 'craft': case 'smelt': {
        if (!isObject(data)) return false;
        const c = data.count === undefined ? 1 : data.count;
        if (!(typeof c === 'number' && Number.isFinite(c) && c > 0)) return false;
        if (a.top) return typeof data.y === 'number' && data.y === data.top;
        if (rule.all) {
          const k = String(data.id);
          return rule.all.has(k) && this.keys(a.id, k, rule.all.size);
        }
        if (rule.ids && !rule.ids.has(data.id)) return false;
        return this.count(a.id, c, rule.n);
      }
      case 'harvest': {
        if (typeof data !== 'string') return false;
        if (rule.all) return rule.all.has(data) && this.keys(a.id, data, rule.all.size);
        return this.count(a.id, 1, rule.n);
      }
      case 'armor': {
        if (!Array.isArray(data)) return false;
        const sets = [];
        for (let slot = 0; slot < 4; slot++) {
          const p = ARMOR.get(data[slot]);
          if (p && p[0] === slot) sets.push(p[1]);
        }
        if (a.pieces) return sets.length >= a.pieces;
        if (sets.length < 4) return false;
        if (a.mixed) return new Set(sets).size === 4;
        if (a.set === 'any') return sets.every((k) => k === sets[0]);
        return sets.every((k) => k === a.set);
      }
      case 'biome': case 'under':
        return rule.keys.has(data) && this.keys(a.id, data, rule.n);
      case 'y': {
        if (!isObject(data) || !Number.isFinite(data.y) || !Number.isFinite(data.sea)) return false;
        if (a.frac !== undefined) return data.y <= data.sea * a.frac;
        return data.y >= Math.min(data.sea + a.above, TOP_Y_LIMIT);
      }
      case 'island':
        return true;
      case 'kill':
        return data === a.type && this.count(a.id, 1, rule.n);
      case 'distance':
        if (!(typeof data === 'number' && data >= 0 && data <= MAX_STEP)) return false;
        return this.count(a.id, data, rule.n);
      default:
        return false;
    }
  }

  /** The save field: earned ids with their times, and progress of the unearned rows that have any. */
  serialize() {
    const earned = Object.fromEntries(this.earned);
    const progress = {};
    for (const [id, p] of Object.entries(this.other)) progress[id] = Array.isArray(p) ? [...p] : p;
    for (const [id, p] of this.progress) {
      if (this.earned.has(id)) continue;
      if (p instanceof Set) { if (p.size) progress[id] = [...p]; } else if (p > 0) progress[id] = p;
    }
    return { earned, progress };
  }
}

// ---------- screen rows ----------
// The latest time a Date can show as a date (the end of year 9999); outside 0 to this, no date is written.
const LAST_DAY = 253402300799999;
const dateOf = (at) => new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
// ' · ' and the date, or nothing for a time no date can show.
const datePart = (at) => (at >= 0 && at <= LAST_DAY ? ` · ${dateOf(at)}` : '');
// An entry counts only with a world name and a real time, so a row never reads "undefined" or "Invalid Date".
const okEntry = (e) => isObject(e) && typeof e.world === 'string' && Number.isFinite(e.at);
const recordEntry = (record, id) => (isObject(record) && Object.hasOwn(record, id) && okEntry(record[id]) ? record[id] : null);

/**
 * What the achievement screens draw. `record` is the installation's { id: { world, at } };
 * `tracker` the open world's, or null on the title screen.
 */
export function viewRows(record, tracker) {
  const groups = GROUPS.map(([key, title]) => ({ key, title, rows: [] }));
  const mods = { key: 'mods', title: MODS_TITLE, rows: [] };
  let earned = 0;
  let total = 0;
  for (const a of allAchievements()) {
    const group = a.mod !== undefined ? mods : groups.find((g) => g.key === a.group);
    if (!group) continue;
    const rec = recordEntry(record, a.id);
    const base = { id: a.id, name: a.name, text: a.hint, state: 'locked', tag: '', mod: a.mod ?? null };
    if (tracker) {
      if (tracker.has(a.id)) Object.assign(base, { state: 'earned', text: `Earned${datePart(tracker.earned.get(a.id))}` });
      else if (rec) base.tag = 'earned elsewhere';
      else if (a.hidden) Object.assign(base, { state: 'hidden', name: '???', text: 'Hidden until earned' });
    } else if (rec) {
      Object.assign(base, { state: 'earned', text: `Earned in ${rec.world}${datePart(rec.at)}` });
    } else if (a.hidden) {
      Object.assign(base, { state: 'hidden', name: '???', text: 'Hidden until earned' });
    }
    group.rows.push(base);
    total++;
    if (base.state === 'earned') earned++;
  }
  if (mods.rows.length) groups.push(mods);
  return { earned, total, groups: groups.map(({ title, rows }) => ({ title, rows })) };
}

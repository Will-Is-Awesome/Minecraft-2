// Screens in the engine: the inventory, and the crafting table, furnace or chest a player has
// open. The player's game draws them and names a slot ({ area, i }); the engine does the click,
// the shift-move, the recipe book and the checks, and keeps the cursor and the grids.
//
// Areas: 'inv' (the 36 inventory slots: 0–8 the hotbar), 'armor' (0 helmet .. 3 boots), 'grid'
// (the inventory's 2×2), 'table' (an open table's 3×3), 'out' and 'tableOut' (their outputs),
// 'block' (the open chest's slot i, or the open furnace's 0 input, 1 fuel, 2 output).
import { BLOCKS } from '../blocks.js';
import { itemDef, isArmorFor } from '../items.js';
import { RECIPES, needsTable, isBulk } from '../recipes.js';
import { clickSlot, quickMove, makeStack, furnaceSlots, furnaceTargets, chestSlots } from '../screens.js';
import { emitSoon as emitModEventSoon } from '../modding.js';
import { EV } from './events.js';

export const KINDS = ['inventory', 'table', 'furnace', 'chest'];
// How far a player may stand from a table, furnace or chest they have open.
const SCREEN_REACH = 6;

const drop = (engine, ps) => (id, count, dur) => engine.dropAtFeet(ps, id, count, dur);

/** A player took a crafting result: mods hear of it once the click has finished; achievements count it. */
export function crafted(engine, ps, id, count) {
  emitModEventSoon('craft', { id, count, player: ps });
  engine.track(ps, 'craft', { id, count });
}
/** A player took items from a furnace's output. */
export function smelted(engine, ps, id, count) {
  emitModEventSoon('smelt', { id, count, player: ps });
  engine.track(ps, 'smelt', { id, count });
}

/** Crafting in either grid counts as the player's. */
export function hookGrids(engine, ps) {
  ps.grid.onCraft = (st) => crafted(engine, ps, st.id, st.count);
  ps.tableGrid.onCraft = (st) => crafted(engine, ps, st.id, st.count);
}

/**
 * Open a screen: 'inventory', or 'table', 'furnace' or 'chest' for the block at pos (which must be
 * that kind of block, holding its contents, within reach). Returns whether it opened.
 */
export function open(engine, ps, kind, pos) {
  if (ps.body.dead || !KINDS.includes(kind)) return false;
  if (kind === 'inventory') {
    if (ps.screen && ps.screen.kind !== 'inventory') close(engine, ps);
    ps.screen = { kind, pos: null, data: null };
    return true;
  }
  if (!Array.isArray(pos) || pos.length !== 3) return false;
  const [x, y, z] = pos.map((v) => v | 0);
  if (BLOCKS[engine.world.getBlock(x, y, z)].use !== kind) return false;
  const data = kind === 'table' ? null : engine.world.dataAt(x, y, z);
  if (kind !== 'table' && !data) return false;
  if (!near(ps, [x, y, z])) return false;
  if (ps.screen) close(engine, ps);
  ps.screen = { kind, pos: [x, y, z], data };
  return true;
}

/** Close whichever screen is open: the cursor and grids go back to the inventory, the rest to the feet. */
export function close(engine, ps) {
  ps.screen = null;
  ps.returnAll(drop(engine, ps));
  engine.send(ps.id, EV.INVENTORY);
}

const near = (ps, [x, y, z]) => {
  const p = ps.body.pos;
  return Math.hypot(p[0] - (x + 0.5), p[1] - (y + 0.5), p[2] - (z + 0.5)) <= SCREEN_REACH;
};

/**
 * Is the open table, furnace or chest still there and in reach? Its block must still be one of its
 * kind (a furnace lighting up or going out is), holding the same contents, within 6 blocks.
 */
export function valid(engine, ps) {
  const o = ps.screen;
  if (!o || !o.pos) return true;
  const [x, y, z] = o.pos;
  if (BLOCKS[engine.world.getBlock(x, y, z)].use !== o.kind) return false;
  if (o.data && engine.world.data.get(x, y, z) !== o.data) return false;
  return near(ps, o.pos);
}

/** Close the player's block screen if it is no longer valid, and tell them. Returns whether it is still open. */
export function check(engine, ps) {
  if (!ps.screen || valid(engine, ps)) return Boolean(ps.screen);
  close(engine, ps);
  engine.send(ps.id, EV.SCREEN, { kind: null });
  return false;
}

// ---------- Slots ----------
const invRef = (ps, i) => ({ get: () => ps.inv.slots[i], set: (s) => { ps.inv.slots[i] = s; } });
const invRefs = (ps, from, to) => { const out = []; for (let i = from; i < to; i++) out.push(invRef(ps, i)); return out; };
const armorRef = (ps, i) => ({ get: () => ps.inv.armor[i], set: (s) => { ps.inv.armor[i] = s; }, accepts: (s) => isArmorFor(s.id, i) });
const cellRef = (grid, i) => ({ get: () => grid.cells[i], set: (s) => { grid.cells[i] = s; } });
const outRef = (grid) => ({
  takeOnly: true,
  get: () => { const r = grid.result(); return r ? makeStack(r.out[0], r.out[1]) : null; },
  set: () => { grid.take(); },
});
const furnace = (engine, ps) => furnaceSlots(ps.screen.data, (id, n) => smelted(engine, ps, id, n));

/** The slot ref a name stands for on the screen the player has open, or null. */
export function resolve(engine, ps, ref) {
  const o = ps.screen;
  if (!o || !ref || typeof ref !== 'object') return null;
  const i = ref.i | 0;
  const creative = ps.body.mode === 'creative';
  switch (ref.area) {
    case 'inv': return i >= 0 && i < 36 && !(creative && o.kind === 'inventory') ? invRef(ps, i) : null;
    case 'armor': return i >= 0 && i < 4 && o.kind === 'inventory' && !creative ? armorRef(ps, i) : null;
    case 'grid': return i >= 0 && i < 4 && o.kind === 'inventory' && !creative ? cellRef(ps.grid, i) : null;
    case 'out': return o.kind === 'inventory' && !creative ? outRef(ps.grid) : null;
    case 'table': return i >= 0 && i < 9 && o.kind === 'table' ? cellRef(ps.tableGrid, i) : null;
    case 'tableOut': return o.kind === 'table' ? outRef(ps.tableGrid) : null;
    case 'block':
      if (o.kind === 'chest') return i >= 0 && i < o.data.slots.length ? chestSlots(o.data)[i] : null;
      if (o.kind === 'furnace') return [furnace(engine, ps).input, furnace(engine, ps).fuel, furnace(engine, ps).output][i] ?? null;
      return null;
    default: return null;
  }
}

/** What shift-click on a slot does on the open screen: an array of target refs, or a function. */
function shiftTargets(engine, ps, ref) {
  const o = ps.screen, a = ref.area, i = ref.i | 0;
  const main = invRefs(ps, 9, 36), hot = invRefs(ps, 0, 9), all = [...main, ...hot];
  if (a === 'out') return () => { ps.grid.takeAll(ps.inv, drop(engine, ps)); };
  if (a === 'tableOut') return () => { ps.tableGrid.takeAll(ps.inv, drop(engine, ps)); };
  if (a === 'grid' || a === 'table' || a === 'block') return all;
  if (o.kind === 'inventory') {
    const armor = [0, 1, 2, 3].map((k) => armorRef(ps, k));
    if (a === 'armor') return all;
    return i < 9 ? [...armor, ...main] : [...armor, ...hot];
  }
  if (o.kind === 'table') return i < 9 ? main : hot;
  if (o.kind === 'chest') return chestSlots(o.data);
  if (o.kind === 'furnace') {
    const slots = furnace(engine, ps);
    return () => quickMove(invRef(ps, i), furnaceTargets(ps.inv.slots[i], slots));
  }
  return [];
}

/** After the player moved items: note what is held as seen, a click, and tell the player. */
function afterChange(engine, ps, sound = 'click') {
  ps.inv.noteHeld();
  if (ps.cursor) ps.inv.seen.add(ps.cursor.id);
  if (sound) engine.send(ps.id, EV.SOUND, { name: sound, opts: {} });
  engine.send(ps.id, EV.INVENTORY);
  engine.track(ps, 'armor', ps.inv.armor.map((s) => (s ? s.id : null)));
}

/** One click on a slot: left or right, or a shift-click. Returns whether it was a slot of the open screen. */
export function clickRef(engine, ps, name, right, shift) {
  if (!check(engine, ps)) return false;
  const ref = resolve(engine, ps, name);
  if (!ref) return false;
  if (shift && !right) {
    const t = shiftTargets(engine, ps, name);
    if (typeof t === 'function') t();
    else quickMove(ref, t, drop(engine, ps));
  } else ps.cursor = clickSlot(ref, ps.cursor, right);
  afterChange(engine, ps);
  return true;
}

/** The hotbar slot chosen from the Creative inventory gets a full stack of an item. */
export function creativeTake(engine, ps, id) {
  if (ps.body.mode !== 'creative' || ps.screen?.kind !== 'inventory') return false;
  try { itemDef(id); } catch { return false; }
  if (!itemDef(id)) return false;
  ps.inv.slots[ps.selected] = makeStack(id, itemDef(id).stack);
  afterChange(engine, ps);
  return true;
}

/**
 * A click on a recipe in the book of the open inventory or table: lay one set out in the grid (all:
 * craft as many as possible into the inventory). Bulk recipes craft straight from the inventory, at
 * a table only. Returns success.
 */
export function book(engine, ps, index, all = false) {
  if (!check(engine, ps)) return false;
  const r = RECIPES[index | 0];
  const kind = ps.screen?.kind;
  if (!r || (kind !== 'inventory' && kind !== 'table')) return false;
  const table = kind === 'table';
  const grid = table ? ps.tableGrid : ps.grid;
  const usable = table ? (isBulk(r) || grid.fits(r)) : !needsTable(r) && grid.fits(r);
  if (!usable) return false;
  const inv = ps.inv;
  let ok = false;
  if (isBulk(r)) {
    for (let times = all ? 64 : 1; times > 0 && inv.canCraft(r); times--) {
      const res = inv.craft(r);
      if (res && res[1] > 0) engine.dropAtFeet(ps, res[0], res[1]);
      if (res) crafted(engine, ps, r.out[0], r.out[1]);
      ok = true;
    }
  } else {
    ok = grid.fill(r, inv);
    if (ok && all) {
      let made = 0;
      for (;;) {
        const n = grid.takeAll(inv, drop(engine, ps));
        made += n;
        if (n === 0 || !grid.fill(r, inv)) break;
      }
      // The set laid out last had no room for its output: it goes back to the inventory it came
      // from (it always fits there). Anything that somehow does not stays in the grid.
      grid.returnTo(inv).forEach((st, i) => { grid.cells[i] = st; });
      ok = made > 0;
    }
  }
  afterChange(engine, ps, ok ? (all || isBulk(r) ? 'craft' : 'click') : 'click');
  return ok;
}

// Slot rules and crafting logic shared by the inventory, crafting table, furnace and chest
// screens. No DOM here: ui.js draws the screens on top of these.
import { itemDef, matches, loadStack, maxDur } from './items.js';
import { matchGrid, recipeMatches, recipeSize, isBulk, smeltResult, fuelTime } from './recipes.js';

const maxStack = (id) => itemDef(id).stack;
/** A new stack of an item; a tool or an armor piece comes at full durability. */
export function makeStack(id, count) {
  const full = maxDur(id);
  return { id, count, ...(full !== undefined ? { dur: full } : {}) };
}
const copy = (s) => (s ? { ...s } : null);

/** A crafting grid of w×w cells (2 in the inventory, 3 at a crafting table). */
export class CraftGrid {
  constructor(w) {
    this.w = w;
    this.cells = new Array(w * w).fill(null);
    // The recipe last laid out from the recipe book. It wins while the cells still match it, so a
    // mod recipe that shares a layout with an earlier recipe can still be made.
    this.chosen = null;
    /** Called by take() with each output stack crafted (achievements). */
    this.onCraft = null;
  }

  /** The recipe the cells make now and its output [id, count], or null. */
  result() {
    const ids = this.cells.map((c) => (c ? c.id : null));
    if (this.chosen && !recipeMatches(this.chosen, ids, this.w)) this.chosen = null;
    const r = this.chosen || matchGrid(ids, this.w);
    return r ? { recipe: r, out: [...r.out] } : null;
  }

  /** Craft once: one item from every non-empty cell; returns the output stack, or null. */
  take() {
    const res = this.result();
    if (!res) return null;
    this.cells.forEach((c, i) => {
      if (!c) return;
      c.count--;
      if (c.count <= 0) this.cells[i] = null;
    });
    if (this.isEmpty()) this.chosen = null;
    const out = makeStack(res.out[0], res.out[1]);
    if (this.onCraft) this.onCraft(out);
    return out;
  }

  /**
   * Craft while the cells make the same recipe and its output fits in inv; returns how many times.
   * Whatever of an output inv cannot hold after all goes to drop(id, count, dur) (the player's feet),
   * as a give or a returned grid does: nothing crafted is lost.
   */
  takeAll(inv, drop = null) {
    const first = this.result();
    if (!first) return 0;
    let n = 0;
    for (;;) {
      const res = this.result();
      if (!res || res.recipe !== first.recipe || inv.room(res.out[0]) < res.out[1]) break;
      const s = this.take();
      const left = inv.add(s.id, s.count, s.dur);
      n++;
      if (left > 0) {
        if (drop) drop(s.id, left, s.dur);
        break;
      }
    }
    return n;
  }

  /** Does a recipe fit this grid? Bulk recipes fit none. */
  fits(recipe) {
    if (isBulk(recipe)) return false;
    const { w, h, cells } = recipeSize(recipe);
    return recipe.pattern ? w <= this.w && h <= this.w : cells <= this.w * this.w;
  }

  /**
   * Give the grid back to inv, then lay out one set of the recipe's ingredients from inv (an any-of
   * ingredient uses the kind inv holds most of). False, with the grid left empty, when inv lacks
   * them or the recipe does not fit; false, keeping in the grid what inv has no room for.
   */
  fill(recipe, inv) {
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (!c) continue;
      const left = inv.add(c.id, c.count, c.dur);
      if (left > 0) { c.count = left; return false; }
      this.cells[i] = null;
    }
    if (!this.fits(recipe)) return false;
    this.chosen = recipe;
    // The ingredient of each cell, row-major from the top left.
    const want = new Array(this.cells.length).fill(null);
    if (recipe.pattern) {
      recipe.pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') want[y * this.w + x] = recipe.key[ch]; }));
    } else {
      let i = 0;
      for (const [ing, n] of recipe.in) for (let k = 0; k < n; k++) want[i++] = ing;
    }
    const ok = want.every((ing, i) => {
      if (ing === null) return true;
      const id = pickId(ing, inv);
      if (id === null) return false;
      this.cells[i] = inv.take(id, 1);
      return true;
    });
    if (!ok || this.result()?.recipe !== recipe) {
      this.returnTo(inv); // what came out of inv goes back in: it fits
      return false;
    }
    return true;
  }

  /** Empty the grid into inv; returns the stacks that did not fit. */
  returnTo(inv) {
    this.chosen = null;
    const left = [];
    this.cells.forEach((c, i) => {
      if (!c) return;
      const n = inv.add(c.id, c.count, c.dur);
      if (n > 0) left.push({ ...c, count: n });
      this.cells[i] = null;
    });
    return left;
  }

  isEmpty() { return this.cells.every((c) => !c); }

  serialize() { return this.cells.map(copy); }

  /** Restore saved cells, dropping items that no longer exist. */
  load(saved) {
    this.cells.fill(null);
    this.chosen = null;
    if (!Array.isArray(saved)) return;
    for (let i = 0; i < this.cells.length && i < saved.length; i++) this.cells[i] = loadStack(saved[i]);
  }
}

// The item to use for an ingredient: itself, or for any-of the kind inv holds most of.
function pickId(ing, inv) {
  if (typeof ing === 'number') return inv.countOf(ing) > 0 ? ing : null;
  let best = null, most = 0;
  for (const id of ing.any) {
    const n = inv.countOf(id);
    if (n > most) { best = id; most = n; }
  }
  return best;
}

/**
 * Can inv (plus any extra stacks, such as what sits in a grid) make the recipe once?
 * Exact ingredients are counted first, then any-of ones share what is left.
 */
export function canMake(recipe, inv, extra = []) {
  const have = new Map();
  const put = (s) => { if (s) have.set(s.id, (have.get(s.id) || 0) + s.count); };
  inv.slots.forEach(put);
  extra.forEach(put);
  const ins = [...recipe.in].sort((a, b) => (typeof a[0] === 'number' ? 0 : 1) - (typeof b[0] === 'number' ? 0 : 1));
  for (const [ing, n] of ins) {
    let need = n;
    for (const [id, c] of have) {
      if (need <= 0) break;
      if (!matches(ing, id) || c <= 0) continue;
      const k = Math.min(c, need);
      have.set(id, c - k);
      need -= k;
    }
    if (need > 0) return false;
  }
  return true;
}

// ---------- slots ----------
// A slot ref is { get(), set(stack|null), accepts?(stack) → boolean, takeOnly?: boolean }.
const accepts = (ref, s) => !ref.accepts || ref.accepts(s);

/**
 * Click a slot with the cursor stack (null for none); returns the new cursor stack.
 * Left: pick up, place, merge the same item, or swap. Right: take half, or place one.
 * A takeOnly slot (an output) only gives, and only when the cursor is empty or holds
 * the same item with room for all of it.
 */
export function clickSlot(ref, cursor, right) {
  const s = ref.get();
  const c = cursor;
  if (ref.takeOnly) {
    if (!s) return c;
    if (!c) { ref.set(null); return s; }
    if (c.id === s.id && maxStack(s.id) > 1 && c.count + s.count <= maxStack(s.id)) {
      ref.set(null);
      return { ...c, count: c.count + s.count };
    }
    return c;
  }
  if (!right) {
    if (!c) { if (s) ref.set(null); return s; }
    if (!accepts(ref, c)) return c;
    if (!s) { ref.set(c); return null; }
    if (s.id === c.id && maxStack(s.id) > 1) {
      const n = Math.min(maxStack(s.id) - s.count, c.count);
      s.count += n; c.count -= n;
      ref.set(s);
      return c.count > 0 ? c : null;
    }
    ref.set(c);
    return s;
  }
  if (!c) {
    if (!s) return null;
    const half = Math.ceil(s.count / 2);
    s.count -= half;
    ref.set(s.count > 0 ? s : null);
    return { ...s, count: half };
  }
  if (!accepts(ref, c)) return c;
  if (!s) ref.set({ ...c, count: 1 });
  else if (s.id === c.id && s.count < maxStack(s.id)) { s.count++; ref.set(s); }
  else return c;
  c.count--;
  return c.count > 0 ? c : null;
}

/**
 * Shift-click: move a slot's whole stack into the targets, merging into the same item before using
 * empty slots. From a takeOnly slot (an output), whatever no longer fits once it has been taken goes
 * to drop(id, count, dur) (the player's feet), so nothing taken is lost.
 */
export function quickMove(ref, targets, drop = null) {
  const s = ref.get();
  if (!s) return;
  const max = maxStack(s.id);
  const ok = targets.filter((t) => t !== ref && accepts(t, s));
  if (ref.takeOnly) {
    // An output moves whole or not at all.
    let room = 0;
    for (const t of ok) { const d = t.get(); room += !d ? max : d.id === s.id && max > 1 ? max - d.count : 0; }
    if (room < s.count) return;
    ref.set(null);
  }
  let left = s.count;
  if (max > 1) {
    for (const t of ok) {
      const d = t.get();
      if (left <= 0) break;
      if (d && d.id === s.id && d.count < max) {
        const n = Math.min(max - d.count, left);
        d.count += n; left -= n;
        t.set(d);
      }
    }
  }
  for (const t of ok) {
    if (left <= 0) break;
    if (!t.get()) {
      const n = Math.min(max, left);
      t.set({ ...s, count: n });
      left -= n;
    }
  }
  if (ref.takeOnly) {
    if (left > 0 && drop) drop(s.id, left, s.dur);
    return;
  }
  if (left <= 0) ref.set(null);
  else if (left !== s.count) { s.count = left; ref.set(s); }
}

// ---------- furnace and chest slots ----------
/** Slot refs for the stacks of an array (the inventory's slots, a chest's), from index `from` to `to`. */
export function slotRefs(arr, from = 0, to = arr.length) {
  const out = [];
  for (let i = from; i < to; i++) out.push({ get: () => arr[i], set: (s) => { arr[i] = s; } });
  return out;
}

/** The chest's 27 slots as refs. */
export const chestSlots = (c) => slotRefs(c.slots);

/**
 * A furnace's slots as refs: the input takes anything (a different item starts the cooking
 * over), the fuel only fuels, and the output only gives. onTake(id, taken) hears of every take
 * from the output: the id it held and how many went.
 */
export function furnaceSlots(f, onTake = null) {
  return {
    input: {
      get: () => f.input,
      set: (s) => { if (!s || !f.input || s.id !== f.input.id) f.cook = 0; f.input = s; },
    },
    fuel: { get: () => f.fuel, set: (s) => { f.fuel = s; }, accepts: (s) => fuelTime(s.id) > 0 },
    output: {
      takeOnly: true,
      get: () => f.output,
      set: (s) => {
        const had = f.output;
        f.output = s;
        const taken = had ? had.count - (s ? s.count : 0) : 0;
        if (onTake && taken > 0) onTake(had.id, taken);
      },
    },
  };
}

/**
 * Where shift-click sends a stack from the inventory into a furnace: something that smelts to the
 * input while the input can take it, else a fuel to the fuel slot, else nowhere.
 */
export function furnaceTargets(s, slots) {
  if (!s) return [];
  const inp = slots.input.get();
  if (smeltResult(s.id) && (!inp || (inp.id === s.id && inp.count < maxStack(s.id)))) return [slots.input];
  if (fuelTime(s.id) > 0) return [slots.fuel];
  return [];
}

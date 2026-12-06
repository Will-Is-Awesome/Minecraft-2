// HUD (hotbar, hearts, hunger, air) and the inventory / crafting screen.
import { itemIcon, hudIcon } from './textures.js';
import { itemDef, ITEMS, creativeItems, ingredientIcon, ingredientLabel, matches } from './items.js';
import { RECIPES, needsTable, isBulk, discovered } from './recipes.js';
import { CraftGrid, clickSlot, quickMove, canMake, makeStack } from './screens.js';

const $ = (id) => document.getElementById(id);

// Creative palette tabs: [category, label]. 'all' shows everything.
const PALETTE_TABS = [['all', 'All'], ['natural', 'Natural'], ['stone', 'Stone'], ['wood', 'Wood'], ['ores', 'Ores'],
  ['colour', 'Colour'], ['plants', 'Plants'], ['utility', 'Utility'], ['tools', 'Tools'], ['materials', 'Materials'], ['food', 'Food']];

export class UI {
  constructor(atlas, game) {
    this.atlas = atlas;
    this.game = game; // { inv, player, getSelected, setSelected, mode(), dropItem(id,count,dur), dropAtFeet(id,count,dur), sound(name) }
    this.cursor = null; // stack held by the mouse in the inventory
    this.cursorEl = $('cursor-item');
    this.hotbarEl = $('hotbar');
    this.lastStats = '';
    document.addEventListener('mousemove', (e) => {
      this.cursorEl.style.left = e.clientX + 'px';
      this.cursorEl.style.top = e.clientY + 'px';
    });
    this.setupPalette();
    // The inventory's 2×2 crafting grid and its recipe book.
    this.grid = new CraftGrid(2);
    this.book = new RecipeBook(this, $('recipes'), {
      grid: this.grid, searchId: 'recipe-search',
      onChange: () => { this.afterChange(); },
    });
  }

  // ---------- Creative palette: category tabs and search ----------
  setupPalette() {
    this.paletteTab = 'all';
    const tabs = $('palette-tabs');
    for (const [cat, label] of PALETTE_TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.dataset.category = cat;
      b.setAttribute('aria-pressed', String(cat === this.paletteTab));
      b.addEventListener('click', () => { this.paletteTab = cat; $('inv-grid').scrollTop = 0; this.renderInventory(); });
      tabs.appendChild(b);
    }
    const search = $('palette-search');
    search.addEventListener('input', () => { $('inv-grid').scrollTop = 0; this.renderInventory(); });
    // Typing a name must not reach the game's key bindings (E closes the inventory, digits pick slots).
    // Esc still closes the inventory.
    for (const type of ['keydown', 'keyup']) search.addEventListener(type, (e) => { if (e.code !== 'Escape') e.stopPropagation(); });
  }

  paletteEntries() {
    const q = $('palette-search').value.trim().toLowerCase();
    return creativeItems().filter((e) => (this.paletteTab === 'all' || e.category === this.paletteTab)
      && (!q || itemDef(e.id).name.toLowerCase().includes(q)));
  }

  icon(id) { return itemIcon(this.atlas, id); }

  slotHTML(s, showCount = true) {
    if (!s) return '';
    let html = `<img src="${this.icon(s.id)}" alt="">`;
    if (showCount && s.count > 1) html += `<b>${s.count}</b>`;
    const tool = ITEMS[s.id]?.tool;
    if (tool && s.dur !== undefined && s.dur < tool.dur) {
      const f = s.dur / tool.dur;
      html += `<i class="dur"><i style="width:${Math.round(f * 100)}%;background:hsl(${Math.round(f * 120)},80%,50%)"></i></i>`;
    }
    return html;
  }

  renderHotbar() {
    const { inv } = this.game;
    const sel = this.game.getSelected();
    const survival = this.game.mode() === 'survival';
    this.hotbarEl.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot' + (i === sel ? ' selected' : '');
      slot.innerHTML = this.slotHTML(inv.slots[i], survival) + `<span>${i + 1}</span>`;
      this.hotbarEl.appendChild(slot);
    }
  }

  toast(text) {
    const el = $('block-name');
    el.textContent = text;
    el.classList.remove('fade');
    void el.offsetWidth;
    el.classList.add('fade');
  }

  renderStats() {
    const p = this.game.player;
    const survival = this.game.mode() === 'survival';
    const key = `${survival}|${p.health}|${p.hunger}|${Math.ceil(p.air)}|${p.headInWater}`;
    if (key === this.lastStats) return;
    this.lastStats = key;
    $('stats').hidden = !survival;
    if (!survival) return;
    const row = (kind, value, reverse) => {
      let h = '';
      for (let i = 0; i < 10; i++) {
        const v = value - i * 2;
        const fill = v >= 2 ? 'full' : v === 1 ? 'half' : 'empty';
        h += `<img src="${hudIcon(kind, fill)}" alt="">`;
      }
      return reverse ? `<span class="rev">${h}</span>` : h;
    };
    $('hearts').innerHTML = row('heart', p.health);
    $('food').innerHTML = row('food', p.hunger, true);
    const showAir = p.headInWater || p.air < 10;
    $('air').innerHTML = showAir ? row('air', Math.ceil(p.air * 2), true) : '';
  }

  // ---------- Inventory screen ----------
  openInventory() {
    $('inventory').hidden = false;
    this.renderInventory();
  }

  /** Put the cursor and the crafting grid back into the inventory; what does not fit stays where it is. */
  stow() {
    const inv = this.game.inv;
    if (this.cursor) {
      const left = inv.add(this.cursor.id, this.cursor.count, this.cursor.dur);
      this.cursor = left > 0 ? { ...this.cursor, count: left } : null;
    }
    this.grid.cells.forEach((c, i) => {
      if (!c) return;
      const left = inv.add(c.id, c.count, c.dur);
      this.grid.cells[i] = left > 0 ? { ...c, count: left } : null;
    });
  }

  /** Return the cursor and grid to the inventory, dropping what does not fit at the player's feet. */
  returnAll() {
    this.stow();
    const left = [this.cursor, ...this.grid.cells].filter(Boolean);
    this.cursor = null;
    this.grid.cells.fill(null);
    for (const s of left) this.game.dropAtFeet(s.id, s.count, s.dur);
    this.renderCursor();
  }

  closeInventory() {
    $('inventory').hidden = true;
    $('palette-search').blur();
    this.book.blur();
    this.returnAll();
    this.renderHotbar();
  }

  renderCursor() {
    this.cursorEl.innerHTML = this.cursor ? this.slotHTML(this.cursor) : '';
  }

  // Slot refs (see screens.js) for the inventory and the crafting grid.
  invRef(i) {
    const inv = this.game.inv;
    return { get: () => inv.slots[i], set: (s) => { inv.slots[i] = s; } };
  }

  invRefs(from, to) {
    const out = [];
    for (let i = from; i < to; i++) out.push(this.invRef(i));
    return out;
  }

  cellRef(grid, i) { return { get: () => grid.cells[i], set: (s) => { grid.cells[i] = s; } }; }

  outRef(grid) {
    return {
      takeOnly: true,
      get: () => { const r = grid.result(); return r ? makeStack(r.out[0], r.out[1]) : null; },
      set: () => { grid.take(); },
    };
  }

  /**
   * A slot element for a ref. `shift` is what shift-click does: an array of target refs to move
   * the stack to, or a function.
   */
  refSlotEl(ref, shift) {
    const s = ref.get();
    const el = document.createElement('div');
    el.className = 'slot';
    el.innerHTML = this.slotHTML(s);
    if (s) el.title = itemDef(s.id).name;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const right = e.button === 2;
      if (e.shiftKey && !right && shift) {
        if (typeof shift === 'function') shift();
        else quickMove(ref, shift);
      } else this.cursor = clickSlot(ref, this.cursor, right);
      this.afterChange('click');
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  /** After the player moved items: note what is held as seen, play a sound and redraw. */
  afterChange(sound) {
    const inv = this.game.inv;
    inv.noteHeld();
    if (this.cursor) inv.seen.add(this.cursor.id);
    if (sound) this.game.sound(sound);
    this.renderInventory();
    this.renderHotbar();
  }

  renderInventory() {
    const creative = this.game.mode() === 'creative';
    const inv = this.game.inv;
    $('inv-title').textContent = creative ? 'Creative — all items' : 'Inventory';
    const grid = $('inv-grid');
    const scroll = grid.scrollTop;
    grid.innerHTML = '';
    grid.classList.toggle('palette', creative);
    $('palette-bar').hidden = !creative;
    $('palette-empty').hidden = true;
    const main = this.invRefs(9, 36), hot = this.invRefs(0, 9);
    if (creative) {
      for (const b of $('palette-tabs').children) b.setAttribute('aria-pressed', String(b.dataset.category === this.paletteTab));
      const entries = this.paletteEntries();
      $('palette-empty').hidden = entries.length > 0;
      for (const { id, category } of entries) {
        const b = document.createElement('div');
        b.className = 'slot';
        b.title = itemDef(id).name;
        b.dataset.category = category;
        b.innerHTML = `<img src="${this.icon(id)}" alt="">`;
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          inv.slots[this.game.getSelected()] = makeStack(id, itemDef(id).stack);
          this.game.sound('click');
          this.renderInventory();
          this.renderHotbar();
        });
        grid.appendChild(b);
      }
      grid.scrollTop = scroll;
    } else {
      main.forEach((ref) => grid.appendChild(this.refSlotEl(ref, hot)));
    }
    const hb = $('inv-hotbar');
    hb.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      let el;
      if (creative) {
        el = document.createElement('div');
        el.className = 'slot';
        el.innerHTML = this.slotHTML(inv.slots[i]);
        if (inv.slots[i]) el.title = itemDef(inv.slots[i].id).name;
        el.addEventListener('mousedown', () => { this.game.setSelected(i); this.renderInventory(); });
      } else el = this.refSlotEl(hot[i], main);
      if (i === this.game.getSelected()) el.classList.add('selected');
      hb.appendChild(el);
    }
    $('recipes-panel').hidden = creative;
    if (!creative) {
      this.renderGrid($('craft-grid'), $('craft-out'), this.grid);
      this.book.render();
    }
    this.renderCursor();
  }

  /** Draw a crafting grid and its output slot. Shift-click moves a cell to the inventory, or crafts all. */
  renderGrid(gridEl, outEl, grid) {
    const all = [...this.invRefs(9, 36), ...this.invRefs(0, 9)];
    gridEl.innerHTML = '';
    gridEl.style.gridTemplateColumns = `repeat(${grid.w}, 46px)`;
    grid.cells.forEach((_, i) => gridEl.appendChild(this.refSlotEl(this.cellRef(grid, i), all)));
    outEl.innerHTML = '';
    const out = this.refSlotEl(this.outRef(grid), () => { grid.takeAll(this.game.inv); });
    out.classList.add('out');
    outEl.appendChild(out);
  }

  /** For tests and the recipe book: lay out a recipe (or craft it all) as a click on its row does. */
  craftFromBook(recipe, all = false) {
    return this.book.craft(recipe, all);
  }
}

/**
 * The recipe book: a search box and the list of discovered recipes, for a crafting grid.
 * root: the element to fill. opts: { grid, table (at a crafting table), searchId, onChange }.
 */
export class RecipeBook {
  constructor(ui, root, { grid, table = false, searchId = '', onChange = () => {} }) {
    this.ui = ui;
    this.grid = grid;
    this.table = table;
    this.onChange = onChange;
    root.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'palette-search book-search';
    const label = document.createElement('label');
    label.textContent = 'Search';
    this.search = document.createElement('input');
    this.search.type = 'search';
    this.search.autocomplete = 'off';
    this.search.spellcheck = false;
    if (searchId) { this.search.id = searchId; label.htmlFor = searchId; }
    bar.append(label, this.search);
    this.list = document.createElement('div');
    this.list.className = 'recipes';
    this.empty = document.createElement('p');
    this.empty.className = 'note';
    this.empty.hidden = true;
    root.append(bar, this.list, this.empty);
    this.search.addEventListener('input', () => { this.list.scrollTop = 0; this.render(); });
    // Typing must not reach the game's key bindings; Esc still closes the screen.
    for (const type of ['keydown', 'keyup']) this.search.addEventListener(type, (e) => { if (e.code !== 'Escape') e.stopPropagation(); });
  }

  blur() { this.search.blur(); }

  /** Can this recipe be crafted here at all (the inventory's grid cannot make table recipes)? */
  usable(r) { return this.table ? (isBulk(r) || this.grid.fits(r)) : !needsTable(r) && this.grid.fits(r); }

  /** The recipes to list: discovered ones (all in creative), craftable first, then in RECIPES order. */
  entries() {
    const inv = this.ui.game.inv;
    const creative = this.ui.game.mode() === 'creative';
    const q = this.search.value.trim().toLowerCase();
    const extra = this.grid.cells;
    const rows = [];
    for (const r of RECIPES) {
      if (!creative && !discovered(r, inv.seen)) continue;
      if (q && !itemDef(r.out[0]).name.toLowerCase().includes(q)) continue;
      const usable = this.usable(r);
      rows.push({ r, usable, ok: usable && canMake(r, inv, extra) });
    }
    return [...rows.filter((e) => e.ok), ...rows.filter((e) => !e.ok)];
  }

  render() {
    const ui = this.ui, inv = ui.game.inv;
    inv.noteHeld();
    const scroll = this.list.scrollTop;
    this.list.innerHTML = '';
    const have = new Map();
    for (const s of [...inv.slots, ...this.grid.cells]) if (s) have.set(s.id, (have.get(s.id) || 0) + s.count);
    const count = (ing) => { let n = 0; for (const [id, c] of have) if (matches(ing, id)) n += c; return n; };
    const entries = this.entries();
    this.empty.hidden = entries.length > 0;
    this.empty.textContent = this.search.value.trim() ? 'Nothing matches.' : 'Pick things up to find recipes.';
    for (const { r, usable, ok } of entries) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'recipe' + (ok ? ' ok' : '') + (usable ? '' : ' locked');
      row.disabled = !usable;
      row.dataset.out = String(r.out[0]);
      const ins = r.in.map(([ing, n]) => `<span class="ing${count(ing) >= n ? '' : ' missing'}" title="${ingredientLabel(ing)}"><img src="${ui.icon(ingredientIcon(ing))}" alt="">${n}</span>`).join('');
      const note = usable ? '' : '<span class="rnote">needs a crafting table</span>';
      row.innerHTML = `<img class="out" src="${ui.icon(r.out[0])}" alt=""><span class="rname">${itemDef(r.out[0]).name}${r.out[1] > 1 ? ' ×' + r.out[1] : ''}${note}</span><span class="ings">${ins}</span>`;
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (!usable) return;
        this.craft(r, e.shiftKey);
      });
      this.list.appendChild(row);
    }
    this.list.scrollTop = scroll;
  }

  /**
   * Click on a recipe: lay one set out in the grid (all: craft as many as possible into the
   * inventory). Bulk recipes craft straight from the inventory, at a table only. Returns success.
   */
  craft(r, all = false) {
    const ui = this.ui, inv = ui.game.inv;
    if (!this.usable(r)) return false;
    let ok = false;
    if (isBulk(r)) {
      for (let times = all ? 64 : 1; times > 0 && inv.canCraft(r); times--) {
        const res = inv.craft(r);
        if (res && res[1] > 0) ui.game.dropAtFeet(res[0], res[1]);
        ok = true;
      }
    } else {
      ok = this.grid.fill(r, inv);
      if (ok && all) {
        while (this.grid.takeAll(inv) > 0 && this.grid.fill(r, inv));
      }
    }
    ui.game.sound(ok ? (all || isBulk(r) ? 'craft' : 'click') : 'click');
    this.onChange();
    return ok;
  }
}

// HUD (hotbar, armor, hearts, hunger, air), the inventory / crafting screen, and the crafting table,
// furnace and chest screens.
import { itemIcon, hudIcon } from './textures.js';
import { itemDef, ITEMS, I, creativeItems, ingredientIcon, ingredientLabel, matches, maxDur, isArmorFor } from './items.js';
import { armorPoints } from './armor.js';
import { ARMOR_LABEL } from './content.js';
import { RECIPES, needsTable, isBulk, discovered, SMELT_SECONDS } from './recipes.js';
import { CraftGrid, clickSlot, quickMove, canMake, makeStack, furnaceSlots, furnaceTargets, chestSlots } from './screens.js';
import { BLOCKS } from './blocks.js';

const $ = (id) => document.getElementById(id);
const SCREEN_TITLES = { table: 'Crafting Table', furnace: 'Furnace', chest: 'Chest' };
// The piece whose outline shows in an empty armor slot.
const ARMOR_GHOST = [I.HELMET_IRON, I.CHESTPLATE_IRON, I.LEGGINGS_IRON, I.BOOTS_IRON];

// Creative palette tabs: [category, label]. 'all' shows everything.
const PALETTE_TABS = [['all', 'All'], ['natural', 'Natural'], ['stone', 'Stone'], ['wood', 'Wood'], ['ores', 'Ores'],
  ['colour', 'Colour'], ['plants', 'Plants'], ['utility', 'Utility'], ['tools', 'Tools'], ['materials', 'Materials'], ['food', 'Food']];

export class UI {
  constructor(atlas, game) {
    this.atlas = atlas;
    // { inv, player, world, getSelected, setSelected, mode(), dropItem(id,count,dur), dropAtFeet(id,count,dur), sound(name),
    //   crafted(id, count), smelted(id, count), changed() }: crafted and smelted (each take of a
    //   result) for achievements and mod events, changed for achievements.
    this.game = game;
    this.screen = null; // null | 'inventory' | 'table' | 'furnace' | 'chest'
    this.open = null;   // the open table, furnace or chest: { kind, pos: [x, y, z], data }
    this.onAutoClose = null; // called when a screen closes by itself (block gone, player too far)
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
    this.grid.onCraft = (st) => this.crafted(st.id, st.count);
    // Where a take's items that no longer fit go: the player's feet.
    this.dropLeft = (id, count, dur) => this.game.dropAtFeet(id, count, dur);
    this.book = new RecipeBook(this, $('recipes'), {
      grid: this.grid, searchId: 'recipe-search',
      onChange: () => { this.afterChange(); },
    });
    // The crafting table's 3×3 grid (not saved: closing the screen returns its items).
    this.tableGrid = new CraftGrid(3);
    this.tableGrid.onCraft = (st) => this.crafted(st.id, st.count);
    this.tableBook = new RecipeBook(this, $('bs-recipes'), {
      grid: this.tableGrid, table: true, searchId: 'table-recipe-search',
      onChange: () => { this.afterChange(); },
    });
    // Achievement toasts: the names waiting behind the one shown.
    this.toastQueue = [];
    this.toastUp = false; // a toast is on screen
    this.toastShown = 0; // when the frame that first drew it ran (ms); 0 when none is, or before that frame
    this.toastTimer = 0;
    this.toastFrame = 0;
  }

  crafted(id, count) { if (this.game.crafted) this.game.crafted(id, count); }

  // ---------- Achievement toasts ----------
  /** Show "Achievement earned" with a name, after any already waiting. */
  achievementToast(name) {
    this.toastQueue.push(name);
    if (!this.toastUp) this.nextToast();
    else this.scheduleToast();
  }

  nextToast() {
    const el = $('ach-toast');
    clearTimeout(this.toastTimer);
    cancelAnimationFrame(this.toastFrame);
    const name = this.toastQueue.shift();
    if (name === undefined) { el.hidden = true; this.toastUp = false; this.toastShown = 0; return; }
    el.querySelector('b').textContent = name;
    el.hidden = false;
    // Each toast slides in, also one that follows another without the toast hiding between.
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    this.toastUp = true;
    this.toastShown = 0;
    this.game.sound('achievement');
    // Its time starts on the frame that first draws it, so a toast put up during a long frame (a
    // world loading, say) or after a late timer is still on screen for its full time.
    this.toastFrame = requestAnimationFrame(() => { this.toastShown = performance.now(); this.scheduleToast(); });
  }

  // Each toast stays 3 s, or 1.2 s while more are waiting, counted from when it was first drawn.
  scheduleToast() {
    if (!this.toastShown) return; // not drawn yet: its first frame schedules it
    clearTimeout(this.toastTimer);
    const wait = this.toastShown + (this.toastQueue.length ? 1200 : 3000) - performance.now();
    this.toastTimer = setTimeout(() => this.nextToast(), Math.max(0, wait));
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
    const full = maxDur(s.id);
    if (full !== undefined && s.dur !== undefined && s.dur < full) {
      const f = Math.max(0, s.dur / full);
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
    const armor = armorPoints(this.game.inv.armor);
    const key = `${survival}|${p.health}|${p.hunger}|${Math.ceil(p.air)}|${p.headInWater}|${armor}`;
    if (key === this.lastStats) return;
    this.lastStats = key;
    $('stats').hidden = !survival;
    if (!survival) return;
    const row = (kind, value, reverse) => {
      let h = '';
      for (let i = 0; i < 10; i++) {
        const v = value - i * 2;
        const fill = v >= 2 ? 'full' : v === 1 ? 'half' : 'empty';
        h += `<img src="${hudIcon(kind, fill)}" alt="" data-fill="${fill}">`;
      }
      return reverse ? `<span class="rev">${h}</span>` : h;
    };
    // Armor: ten shields of two points each above the hearts, none at all without armor.
    $('armor').hidden = armor === 0;
    $('armor').innerHTML = armor ? row('shield', armor) : '';
    $('hearts').innerHTML = row('heart', p.health);
    $('food').innerHTML = row('food', p.hunger, true);
    const showAir = p.headInWater || p.air < 10;
    $('air').innerHTML = showAir ? row('air', Math.ceil(p.air * 2), true) : '';
  }

  // ---------- Inventory screen ----------
  openInventory() {
    if (this.screen && this.screen !== 'inventory') this.closeScreen();
    this.screen = 'inventory';
    $('inventory').hidden = false;
    this.renderInventory();
  }

  /**
   * Put the cursor and both crafting grids (the inventory's and the table's) back into the
   * inventory; what does not fit stays where it is.
   */
  stow() {
    const inv = this.game.inv;
    if (this.cursor) {
      const left = inv.add(this.cursor.id, this.cursor.count, this.cursor.dur);
      this.cursor = left > 0 ? { ...this.cursor, count: left } : null;
    }
    for (const grid of [this.grid, this.tableGrid]) {
      grid.cells.forEach((c, i) => {
        if (!c) return;
        const left = inv.add(c.id, c.count, c.dur);
        grid.cells[i] = left > 0 ? { ...c, count: left } : null;
      });
    }
  }

  /** Return the cursor and grids to the inventory, dropping what does not fit at the player's feet. */
  returnAll() {
    this.stow();
    const left = [this.cursor, ...this.grid.cells, ...this.tableGrid.cells].filter(Boolean);
    this.cursor = null;
    for (const grid of [this.grid, this.tableGrid]) { grid.cells.fill(null); grid.chosen = null; }
    for (const s of left) this.game.dropAtFeet(s.id, s.count, s.dur);
    this.renderCursor();
  }

  closeInventory() {
    $('inventory').hidden = true;
    $('palette-search').blur();
    this.book.blur();
    this.returnAll();
    if (this.screen === 'inventory') this.screen = null;
    this.renderHotbar();
  }

  // ---------- Any screen ----------
  /**
   * Open a screen: 'inventory', or 'table', 'furnace' or 'chest' for the block at pos. Returns
   * whether it opened (a furnace or chest needs its block there, in a loaded chunk).
   */
  openScreen(kind, pos) {
    if (kind === 'inventory') { this.openInventory(); return true; }
    if (!SCREEN_TITLES[kind] || !pos) return false;
    const [x, y, z] = pos;
    if (BLOCKS[this.game.world.getBlock(x, y, z)].use !== kind) return false;
    const data = kind === 'table' ? null : this.game.world.dataAt(x, y, z);
    if (kind !== 'table' && !data) return false;
    if (this.screen) this.closeScreen();
    this.screen = kind;
    this.open = { kind, pos: [x, y, z], data, key: '' };
    $('block-screen').hidden = false;
    this.renderBlockScreen();
    return true;
  }

  /** Close whichever screen is open, returning the cursor and any crafting grid to the inventory. */
  closeScreen() {
    if (this.screen === 'inventory') { this.closeInventory(); return; }
    if (!this.screen) return;
    $('block-screen').hidden = true;
    this.tableBook.blur();
    this.screen = null;
    this.open = null;
    this.returnAll();
    this.renderHotbar();
  }

  /**
   * Is the open table, furnace or chest still there and in reach? Its block must still be one of
   * its kind (a furnace lighting up or going out is), holding the same contents, and the player
   * within 6 blocks of it.
   */
  screenValid() {
    const o = this.open;
    if (!o) return true;
    const { world, player } = this.game;
    const [x, y, z] = o.pos;
    if (BLOCKS[world.getBlock(x, y, z)].use !== o.kind) return false;
    if (o.data && world.data.get(x, y, z) !== o.data) return false;
    const p = player.pos;
    return Math.hypot(p[0] - (x + 0.5), p[1] - (y + 0.5), p[2] - (z + 0.5)) <= 6;
  }

  /** Close the open block screen if it is no longer valid; returns whether it is still open. */
  checkScreen() {
    if (!this.open || this.screenValid()) return true;
    this.closeScreen();
    if (this.onAutoClose) this.onAutoClose();
    return false;
  }

  /** Every frame a block screen is open: close it when it goes, and keep the furnace's display live. */
  tickScreen() {
    if (!this.checkScreen() || this.open.kind !== 'furnace') return;
    const f = this.open.data;
    const key = [f.input, f.fuel, f.output].map((s) => (s ? s.id + ':' + s.count : '-')).join('|');
    if (key !== this.open.key) this.renderBlockScreen();
    else this.renderFurnaceProgress();
  }

  /** Redraw whichever screen is open. */
  render() {
    if (this.open) this.renderBlockScreen();
    else this.renderInventory();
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

  /** The armor slot i (0 helmet .. 3 boots): it takes only armor for that slot. */
  armorRef(i) {
    const inv = this.game.inv;
    return { get: () => inv.armor[i], set: (s) => { inv.armor[i] = s; }, accepts: (s) => isArmorFor(s.id, i) };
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
      if (!this.checkScreen()) return; // its block went since the last frame
      const right = e.button === 2;
      if (e.shiftKey && !right && shift) {
        if (typeof shift === 'function') shift();
        else quickMove(ref, shift, this.dropLeft);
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
    this.render();
    this.renderHotbar();
    if (this.game.changed) this.game.changed();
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
    // The armor column, left of the grid: survival only (worn armor stays on in creative).
    const armor = [0, 1, 2, 3].map((i) => this.armorRef(i));
    $('armor-slots').hidden = creative;
    if (creative) $('armor-slots').innerHTML = '';
    else {
      $('armor-slots').replaceChildren(...armor.map((ref, i) => {
        const el = this.refSlotEl(ref, [...main, ...hot]);
        el.classList.add('armor-slot');
        if (!ref.get()) {
          el.title = ARMOR_LABEL[i];
          // A faint outline of the piece that goes here.
          el.innerHTML = `<img class="ghost" src="${this.icon(ARMOR_GHOST[i])}" alt="">`;
        }
        return el;
      }));
    }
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
      main.forEach((ref) => grid.appendChild(this.refSlotEl(ref, [...armor, ...hot])));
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
      } else el = this.refSlotEl(hot[i], [...armor, ...main]);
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

  // ---------- Table, furnace and chest ----------
  renderBlockScreen() {
    const o = this.open;
    if (!o) return;
    const { kind, data } = o;
    // A mod's furnace or storage block (mod API 1.4) shows its own name.
    const b = o.pos ? BLOCKS[this.game.world.getBlock(...o.pos)] : null;
    $('bs-title').textContent = b && b.mod && b.use === kind ? b.name : SCREEN_TITLES[kind];
    $('bs-panel').classList.toggle('wide', kind === 'table');
    $('bs-panel').classList.toggle('narrow', kind !== 'table');
    $('bs-table').hidden = kind !== 'table';
    $('bs-book').hidden = kind !== 'table';
    $('bs-furnace').hidden = kind !== 'furnace';
    $('bs-chest').hidden = kind !== 'chest';
    const main = this.invRefs(9, 36), hot = this.invRefs(0, 9), all = [...main, ...hot];
    // What shift-click on one of the player's slots does.
    let shiftMain = hot, shiftHot = main;
    if (kind === 'table') {
      this.renderGrid($('bs-grid'), $('bs-out'), this.tableGrid);
      this.tableBook.render();
    } else if (kind === 'furnace') {
      const slots = furnaceSlots(data, (id, n) => { if (this.game.smelted) this.game.smelted(id, n); });
      o.key = [data.input, data.fuel, data.output].map((s) => (s ? s.id + ':' + s.count : '-')).join('|');
      for (const [name, el] of [['input', 'fu-input'], ['fuel', 'fu-fuel'], ['output', 'fu-out']]) {
        const slot = this.refSlotEl(slots[name], all);
        if (name === 'output') slot.classList.add('out');
        $(el).replaceChildren(slot);
      }
      this.renderFurnaceProgress();
      shiftMain = shiftHot = (ref) => () => quickMove(ref, furnaceTargets(ref.get(), slots));
    } else {
      const slots = chestSlots(data);
      $('bs-chest').replaceChildren(...slots.map((ref) => this.refSlotEl(ref, all)));
      shiftMain = shiftHot = slots;
    }
    const shift = (s, ref) => (typeof s === 'function' ? s(ref) : s);
    $('bs-inv').replaceChildren(...main.map((ref) => this.refSlotEl(ref, shift(shiftMain, ref))));
    $('bs-hotbar').replaceChildren(...hot.map((ref, i) => {
      const el = this.refSlotEl(ref, shift(shiftHot, ref));
      if (i === this.game.getSelected()) el.classList.add('selected');
      return el;
    }));
    this.renderCursor();
  }

  /** The furnace's flame (fuel left in what is burning) and arrow (progress of the current item). */
  renderFurnaceProgress() {
    const f = this.open.data;
    const burn = f.burnMax > 0 ? Math.min(1, f.burn / f.burnMax) : 0;
    const cook = Math.min(1, f.cook / SMELT_SECONDS);
    $('fu-flame').firstElementChild.style.height = (burn * 100).toFixed(1) + '%';
    $('fu-arrow').firstElementChild.style.width = (cook * 100).toFixed(1) + '%';
  }

  /** Draw a crafting grid and its output slot. Shift-click moves a cell to the inventory, or crafts all. */
  renderGrid(gridEl, outEl, grid) {
    const all = [...this.invRefs(9, 36), ...this.invRefs(0, 9)];
    gridEl.innerHTML = '';
    gridEl.style.gridTemplateColumns = `repeat(${grid.w}, 46px)`;
    grid.cells.forEach((_, i) => gridEl.appendChild(this.refSlotEl(this.cellRef(grid, i), all)));
    outEl.innerHTML = '';
    const out = this.refSlotEl(this.outRef(grid), () => { grid.takeAll(this.game.inv, this.dropLeft); });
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
      // Built as elements: names (a mod's too) go in as text, never as markup.
      const img = (src, cls) => { const e = document.createElement('img'); if (cls) e.className = cls; e.src = src; e.alt = ''; return e; };
      const span = (cls, ...kids) => { const e = document.createElement('span'); e.className = cls; e.append(...kids); return e; };
      const name = span('rname', `${itemDef(r.out[0]).name}${r.out[1] > 1 ? ' ×' + r.out[1] : ''}`);
      if (!usable) name.append(span('rnote', 'needs a crafting table'));
      const ings = span('ings', ...r.in.map(([ing, n]) => {
        const e = span(`ing${count(ing) >= n ? '' : ' missing'}`, img(ui.icon(ingredientIcon(ing))), String(n));
        e.title = ingredientLabel(ing);
        return e;
      }));
      row.replaceChildren(img(ui.icon(r.out[0]), 'out'), name, ings);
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
        if (res) ui.crafted(r.out[0], r.out[1]);
        ok = true;
      }
    } else {
      ok = this.grid.fill(r, inv);
      if (ok && all) {
        let made = 0;
        for (;;) {
          const n = this.grid.takeAll(inv, ui.dropLeft);
          made += n;
          if (n === 0 || !this.grid.fill(r, inv)) break;
        }
        // The set laid out last had no room for its output: it goes back to the inventory it
        // came from (it always fits there). Anything that somehow does not stays in the grid.
        this.grid.returnTo(inv).forEach((st, i) => { this.grid.cells[i] = st; });
        ok = made > 0;
      }
    }
    ui.game.sound(ok ? (all || isBulk(r) ? 'craft' : 'click') : 'click');
    this.onChange();
    return ok;
  }
}

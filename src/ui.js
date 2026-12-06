// HUD (hotbar, hearts, hunger, air) and the inventory / crafting screen.
import { itemIcon, hudIcon } from './textures.js';
import { itemDef, ITEMS, creativeItems, ingredientIcon, ingredientLabel } from './items.js';
import { RECIPES } from './recipes.js';

const $ = (id) => document.getElementById(id);

// Creative palette tabs: [category, label]. 'all' shows everything.
const PALETTE_TABS = [['all', 'All'], ['natural', 'Natural'], ['stone', 'Stone'], ['wood', 'Wood'], ['ores', 'Ores'],
  ['colour', 'Colour'], ['plants', 'Plants'], ['utility', 'Utility'], ['tools', 'Tools'], ['materials', 'Materials'], ['food', 'Food']];

export class UI {
  constructor(atlas, game) {
    this.atlas = atlas;
    this.game = game; // { inv, player, getSelected, setSelected, mode(), dropItem(id,count,dur), sound(name) }
    this.cursor = null; // stack held by the mouse in the inventory
    this.cursorEl = $('cursor-item');
    this.hotbarEl = $('hotbar');
    this.lastStats = '';
    document.addEventListener('mousemove', (e) => {
      this.cursorEl.style.left = e.clientX + 'px';
      this.cursorEl.style.top = e.clientY + 'px';
    });
    this.setupPalette();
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

  closeInventory() {
    $('inventory').hidden = true;
    $('palette-search').blur();
    if (this.cursor) {
      const left = this.game.inv.add(this.cursor.id, this.cursor.count, this.cursor.dur);
      if (left > 0) this.game.dropItem(this.cursor.id, left, this.cursor.dur);
      this.cursor = null;
    }
    this.renderCursor();
    this.renderHotbar();
  }

  renderCursor() {
    this.cursorEl.innerHTML = this.cursor ? this.slotHTML(this.cursor) : '';
  }

  slotClick(i, right) {
    const inv = this.game.inv;
    const s = inv.slots[i];
    const c = this.cursor;
    if (!right) {
      if (!c) { this.cursor = s; inv.slots[i] = null; }
      else if (!s) { inv.slots[i] = c; this.cursor = null; }
      else if (s.id === c.id && itemDef(s.id).stack > 1) {
        const room = itemDef(s.id).stack - s.count;
        const n = Math.min(room, c.count);
        s.count += n; c.count -= n;
        if (c.count <= 0) this.cursor = null;
      } else { inv.slots[i] = c; this.cursor = s; }
    } else {
      if (!c && s) {
        const half = Math.ceil(s.count / 2);
        this.cursor = { ...s, count: half };
        s.count -= half;
        if (s.count <= 0) inv.slots[i] = null;
      } else if (c && (!s || (s.id === c.id && s.count < itemDef(s.id).stack))) {
        if (!s) inv.slots[i] = { ...c, count: 1 };
        else s.count++;
        c.count--;
        if (c.count <= 0) this.cursor = null;
      }
    }
    this.game.sound('click');
    this.renderInventory();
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
          const tool = ITEMS[id]?.tool;
          inv.slots[this.game.getSelected()] = { id, count: itemDef(id).stack, ...(tool ? { dur: tool.dur } : {}) };
          this.game.sound('click');
          this.renderInventory();
          this.renderHotbar();
        });
        grid.appendChild(b);
      }
      grid.scrollTop = scroll;
    } else {
      for (let i = 9; i < 36; i++) grid.appendChild(this.slotEl(i));
    }
    const hb = $('inv-hotbar');
    hb.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const el = this.slotEl(i, !creative);
      if (i === this.game.getSelected()) el.classList.add('selected');
      if (creative) {
        el.addEventListener('mousedown', () => { this.game.setSelected(i); this.renderInventory(); });
      }
      hb.appendChild(el);
    }
    $('recipes-panel').hidden = creative;
    if (!creative) this.renderRecipes();
    this.renderCursor();
  }

  slotEl(i, interactive = true) {
    const s = this.game.inv.slots[i];
    const el = document.createElement('div');
    el.className = 'slot';
    el.innerHTML = this.slotHTML(s);
    if (s) el.title = itemDef(s.id).name;
    if (interactive) {
      el.addEventListener('mousedown', (e) => { e.preventDefault(); this.slotClick(i, e.button === 2); });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    return el;
  }

  renderRecipes() {
    const inv = this.game.inv;
    const list = $('recipes');
    list.innerHTML = '';
    const sorted = [...RECIPES].sort((a, b) => Number(inv.canCraft(b)) - Number(inv.canCraft(a)));
    for (const r of sorted) {
      const ok = inv.canCraft(r);
      const row = document.createElement('button');
      row.className = 'recipe' + (ok ? ' ok' : '');
      const ins = r.in.map(([ing, n]) => {
        const have = inv.countOf(ing);
        return `<span class="ing${have >= n ? '' : ' missing'}" title="${ingredientLabel(ing)}"><img src="${this.icon(ingredientIcon(ing))}" alt="">${n}</span>`;
      }).join('');
      row.innerHTML = `<img class="out" src="${this.icon(r.out[0])}" alt=""><span class="rname">${itemDef(r.out[0]).name}${r.out[1] > 1 ? ' ×' + r.out[1] : ''}</span><span class="ings">${ins}</span>`;
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (!inv.canCraft(r)) return;
        let times = e.shiftKey ? 64 : 1;
        while (times-- > 0 && inv.canCraft(r)) {
          const res = inv.craft(r);
          if (res && res[1] > 0) this.game.dropItem(res[0], res[1]);
        }
        this.game.sound('craft');
        this.renderInventory();
        this.renderHotbar();
      });
      list.appendChild(row);
    }
  }
}

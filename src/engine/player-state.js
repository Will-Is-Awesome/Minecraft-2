// One player as the engine knows them: body, inventory and armor, the stack on the cursor, the
// inventory's 2×2 crafting grid and an open crafting table's 3×3 grid, the selected hotbar slot and
// what they have earned in this world. Loads from and writes to the fields of a format 2 save.
import { Player } from '../player.js';
import { Armor } from '../armor.js';
import { Inventory, loadStack } from '../items.js';
import { Tracker } from '../achievements.js';
import { CraftGrid } from '../screens.js';

export class PlayerState {
  /**
   * id: the player's id in the engine. saved: a save object (its inv, seen, armor, selected,
   * achievements, grid, player fields), or null for a new player. name: the player's name.
   */
  constructor(id, world, saved, name = id) {
    this.id = id;
    this.name = name; // the name others see (mods' handles carry it)
    this.body = new Player(world);
    // save.seen: item ids ever held (recipe discovery); save.armor: the four worn pieces.
    this.inv = new Inventory(saved?.inv, saved?.seen, saved?.armor);
    // save.achievements: what this world has earned and its progress.
    this.tracker = new Tracker(saved?.achievements);
    this.body.armor = new Armor(this.inv.armor);
    this.selected = saved?.selected ?? 0;
    this.cursor = null;              // the stack held by the mouse in a screen
    this.grid = new CraftGrid(2);    // the inventory's crafting grid (saved)
    this.tableGrid = new CraftGrid(3); // an open crafting table's grid (not saved: closing returns it)
    this.screen = null;              // the open screen: { kind, pos, data } (see screens.js)
    this.sneaking = false;           // on a server: as the player's game last reported (mods read it)
    this.grid.load(saved?.grid);
  }

  get mode() { return this.body.mode; }
  set mode(m) { this.body.mode = m; }

  /**
   * Put the cursor and both crafting grids back into the inventory; what does not fit stays where it
   * is.
   */
  stow() {
    const inv = this.inv;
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

  /** Return the cursor and grids to the inventory; what does not fit goes to drop(id, count, dur). */
  returnAll(drop) {
    this.stow();
    const left = [this.cursor, ...this.grid.cells, ...this.tableGrid.cells].filter(Boolean);
    this.cursor = null;
    for (const grid of [this.grid, this.tableGrid]) { grid.cells.fill(null); grid.chosen = null; }
    for (const s of left) drop(s.id, s.count, s.dur);
  }

  /**
   * After loading: a saved cursor stack and what was in an open crafting table (save.spill) go
   * back into the inventory, else into the grid, else to drop; armor that cannot be worn where it
   * was saved goes into the inventory, else to drop. Creative has no grid: its items go back.
   */
  settle(saved, drop) {
    for (const s of [saved?.cursor, ...(Array.isArray(saved?.spill) ? saved.spill : [])]) {
      const held = loadStack(s);
      if (!held) continue;
      held.count = this.inv.add(held.id, held.count, held.dur);
      const free = this.grid.cells.indexOf(null);
      if (held.count > 0 && free >= 0) this.grid.cells[free] = held;
      else if (held.count > 0) drop(held.id, held.count, held.dur);
    }
    for (const s of this.inv.misplaced.splice(0)) {
      const left = this.inv.add(s.id, s.count, s.dur);
      if (left > 0) drop(s.id, left, s.dur);
    }
    if (this.mode === 'creative') this.returnAll(drop);
  }

  /** This player's fields of a save. */
  serializeInto(save) {
    const p = this.body;
    Object.assign(save, {
      mode: p.mode, inv: this.inv.serialize(), selected: this.selected,
      seen: [...this.inv.seen], grid: this.grid.serialize(), ...(this.cursor ? { cursor: { ...this.cursor } } : {}),
      armor: this.inv.serializeArmor(),
      // What sits in an open crafting table's grid (the table keeps nothing): given back on load.
      ...(this.tableGrid.isEmpty() ? {} : { spill: this.tableGrid.serialize().filter(Boolean) }),
      player: {
        x: p.pos[0], y: p.pos[1], z: p.pos[2], yaw: p.yaw, pitch: p.pitch, fly: p.fly,
        health: p.health, hunger: p.hunger, saturation: p.saturation, air: p.air,
      },
      achievements: this.tracker.serialize(),
    });
    return save;
  }
}

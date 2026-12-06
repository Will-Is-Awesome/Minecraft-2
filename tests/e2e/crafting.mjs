// The inventory's 2×2 crafting grid and recipe book, played through the page: laying out a
// recipe, taking the output, and closing the screen without losing anything.
import fs from 'node:fs';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const SHOTS = '/tmp/claude-0/s/212804747954/scratchpad/s4';
const g = await startGame({ query: '?seed=e2e-crafting&mode=survival' });
const { page } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  return { LOG: B.LOG, PLANKS: B.PLANKS, FURNACE: B.FURNACE, STONE: B.STONE, DIRT: B.DIRT, STICK: I.STICK, PICK: I.PICK_WOOD };
});

const play = async () => {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
const openInv = async () => {
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.state === 'inventory' && !document.getElementById('inventory').hidden, null, { timeout: 10000 });
};
const closeInv = async () => {
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.getElementById('inventory').hidden, null, { timeout: 10000 });
};
// Every item in the inventory, grid, cursor and loose item entities, by id.
const total = () => page.evaluate(() => {
  const { inv, ui, entities } = window.game;
  const m = {};
  const put = (s) => { if (s) m[s.id] = (m[s.id] || 0) + s.count; };
  inv.slots.forEach(put); ui.grid.cells.forEach(put); put(ui.cursor); entities.items.forEach(put);
  return m;
});
const state = () => page.evaluate(() => {
  const { inv, ui } = window.game;
  return { grid: ui.grid.cells.map((c) => c && [c.id, c.count]), cursor: ui.cursor && [ui.cursor.id, ui.cursor.count], free: inv.slots.filter((s) => !s).length };
});
const slotOf = (id) => page.evaluate((id) => window.game.inv.slots.findIndex((s) => s && s.id === id), id);
// The page element of inventory slot i (hotbar 0–8 is the bottom row, 9–35 the grid above).
const invSlot = (i) => (i < 9 ? `#inv-hotbar .slot:nth-child(${i + 1})` : `#inv-grid .slot:nth-child(${i - 8})`);

await page.evaluate((ids) => {
  const { inv, entities } = window.game;
  inv.slots.fill(null);
  inv.seen.clear();
  entities.items.length = 0;
  inv.add(ids.LOG, 1);
}, ids);
await play();
await openInv();

const rows = () => page.evaluate(() => [...document.querySelectorAll('#recipes .recipe')].map((r) => ({
  out: Number(r.dataset.out), disabled: r.disabled, text: r.textContent,
})));
let book = await rows();
check('the recipe book shows Planks and not Furnace', book.some((r) => r.out === ids.PLANKS) && !book.some((r) => r.out === ids.FURNACE),
  book.map((r) => r.text.split(/\d/)[0]).join(', '));
check('the book has a search box and the notes are there', await page.evaluate(() => !!document.getElementById('recipe-search')
  && document.getElementById('recipes-panel').textContent.includes('Click a recipe to lay it out · Shift-click to craft all')
  && document.querySelector('#inventory > .panel > .note').textContent === 'Click to pick up / place · right-click to split · Shift-click to move · E to close'));

await page.click(`#recipes .recipe[data-out="${ids.PLANKS}"]`);
const laid = await state();
check('clicking Planks lays the log in the grid', laid.grid.filter(Boolean).length === 1 && laid.grid.find(Boolean)[0] === ids.LOG, JSON.stringify(laid.grid));
fs.mkdirSync(SHOTS, { recursive: true });
const shot = path.join(SHOTS, 'task3-inventory-crafting.png');
await page.screenshot({ path: shot });
console.log(`  screenshot: ${shot}`);
await page.click('#craft-out .slot');
await page.click(invSlot(20));
check('taking the output gives 4 planks', await page.evaluate((id) => window.game.inv.countOf(id), ids.PLANKS) === 4
  && (await state()).grid.every((c) => !c));

// Sticks, crafted all at once with shift-click on the recipe.
await page.keyboard.down('Shift');
await page.click(`#recipes .recipe[data-out="${ids.STICK}"]`);
await page.keyboard.up('Shift');
const after = await page.evaluate((ids) => [window.game.inv.countOf(ids.STICK), window.game.inv.countOf(ids.PLANKS)], ids);
check('shift-click on Sticks crafts all of them', after[0] === 8 && after[1] === 0, after.join(' sticks, ') + ' planks');
book = await rows();
const pick = book.find((r) => r.out === ids.PICK);
check('the Wooden Pickaxe row is disabled with "needs a crafting table"', pick && pick.disabled && pick.text.includes('needs a crafting table'), pick?.text);

// Items in the grid go back when the screen closes.
let before = await total();
await page.click(invSlot(await slotOf(ids.STICK)));
await page.click('#craft-grid .slot:nth-child(1)', { button: 'right' });
await page.click('#craft-grid .slot:nth-child(4)');
const inGrid = await state();
check('sticks placed in the grid', inGrid.grid[0]?.[1] === 1 && inGrid.grid[3]?.[1] === 7 && !inGrid.cursor, JSON.stringify(inGrid));
await closeInv();
let s = await state();
check('closing with E puts the grid back in the inventory', s.grid.every((c) => !c) && JSON.stringify(await total()) === JSON.stringify(before)
  && await page.evaluate((id) => window.game.inv.countOf(id), ids.STICK) === 8);

// A full inventory: the grid item drops at the player's feet.
await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
await page.evaluate((ids) => {
  const { inv } = window.game;
  inv.slots.fill(null);
  for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
  inv.slots[3] = { id: ids.STONE, count: 1 };
}, ids);
await openInv();
await page.click(invSlot(3));
await page.click('#craft-grid .slot:nth-child(2)');
await page.evaluate((ids) => { window.game.inv.slots[3] = { id: ids.DIRT, count: 64 }; }, ids);
before = await total();
await closeInv();
const near = (id) => page.evaluate((id) => {
  const { entities, player } = window.game;
  return entities.items.filter((it) => it.id === id && Math.hypot(it.body.pos[0] - player.pos[0], it.body.pos[2] - player.pos[2]) < 1.5).length;
}, id);
s = await state();
check('closing with a full inventory drops the grid item at the player', await near(ids.STONE) === 1 && s.grid.every((c) => !c)
  && JSON.stringify(await total()) === JSON.stringify(before), JSON.stringify([await near(ids.STONE), await total(), before]));

// Likewise an item on the cursor.
await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
await page.evaluate((ids) => { window.game.entities.items.length = 0; window.game.inv.slots[7] = { id: ids.STONE, count: 1 }; }, ids);
await openInv();
await page.click(invSlot(7));
await page.evaluate((ids) => { window.game.inv.slots[7] = { id: ids.DIRT, count: 64 }; }, ids);
before = await total();
check('the stone is on the cursor', JSON.stringify((await state()).cursor) === JSON.stringify([ids.STONE, 1]));
await closeInv();
check('closing with an item on the cursor drops it at the player', await near(ids.STONE) === 1 && !(await state()).cursor
  && JSON.stringify(await total()) === JSON.stringify(before));

// Shift-click craft-all from the book until the inventory fills: the set laid out last, which
// cannot be crafted, goes back to the inventory, so nothing is left in the grid.
await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
await page.evaluate((ids) => {
  const { inv, entities } = window.game;
  entities.items.length = 0;
  for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
  inv.slots[0] = { id: ids.LOG, count: 20 };
  inv.slots[1] = null;
}, ids);
await openInv();
before = await total();
await page.keyboard.down('Shift');
await page.click(`#recipes .recipe[data-out="${ids.PLANKS}"]`);
await page.keyboard.up('Shift');
const filled = await page.evaluate((ids) => {
  const { inv, ui } = window.game;
  return { log: inv.countOf(ids.LOG), planks: inv.countOf(ids.PLANKS), grid: ui.grid.cells.filter(Boolean).length };
}, ids);
check('shift-click craft-all stops when the inventory is full and leaves nothing in the grid',
  filled.log === 4 && filled.planks === 64 && filled.grid === 0 && JSON.stringify(await total()) === JSON.stringify({ ...before, [ids.LOG]: 4, [ids.PLANKS]: 64 }),
  JSON.stringify(filled));
await closeInv();

// Dying with the screen open returns the grid too.
await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
await page.evaluate((ids) => { const { inv, entities } = window.game; entities.items.length = 0; inv.slots.fill(null); inv.slots[0] = { id: ids.STONE, count: 5 }; }, ids);
await openInv();
await page.click(invSlot(0));
await page.click('#craft-grid .slot:nth-child(1)');
await page.evaluate(() => window.game.player.onDeath());
check('death closes the screen and returns the grid', await page.evaluate((id) => document.getElementById('inventory').hidden
  && window.game.ui.grid.cells.every((c) => !c) && window.game.inv.countOf(id) === 5, ids.STONE));
await page.evaluate(() => { document.getElementById('death').hidden = true; });

// The page closing with the screen open: the grid is saved and comes back.
await page.evaluate((ids) => {
  const { inv } = window.game;
  for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
  window.game.ui.grid.cells[2] = { id: ids.STONE, count: 3 };
  window.game.ui.cursor = { id: ids.LOG, count: 2 };
}, ids);
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const back = await page.evaluate((ids) => {
  const { inv, ui, entities } = window.game;
  const all = [...inv.slots, ...ui.grid.cells, ...entities.items.map((it) => ({ id: it.id, count: it.count }))];
  const n = (id) => all.reduce((k, s) => k + (s && s.id === id ? s.count : 0), 0);
  return { stone: n(ids.STONE), log: n(ids.LOG), seenLog: inv.seen.has(ids.LOG) };
}, ids);
check('a world closed with items in the grid and on the cursor keeps them', back.stone === 3 && back.log === 2 && back.seenLog, JSON.stringify(back));

// A world saved by snapshot 3: no tiles, seen or grid. It opens, and the book shows the stick
// recipe, since discovery is seeded from what the inventory holds.
await page.goto(g.base + '?seed=e2e-oldworld&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await page.evaluate(() => document.getElementById('save-quit').click());
await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
const oldKeys = await page.evaluate(async (ids) => {
  const worlds = await import('/src/worlds.js');
  const id = worlds.currentWorldId();
  const save = worlds.readSave(id);
  for (const k of ['tiles', 'seen', 'grid', 'cursor', 'spill']) delete save[k];
  save.inv = new Array(36).fill(null);
  save.inv[0] = { id: ids.PLANKS, count: 8 };
  worlds.writeSave(id, save);
  return Object.keys(worlds.readSave(id)).sort();
}, ids);
const errorsBefore = g.errors.length;
await page.goto(g.base + '?seed=e2e-oldworld&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await play();
await openInv();
const oldBook = await rows();
check('a snapshot 3 world (no tiles, seen or grid) opens and its book shows the stick recipe',
  !oldKeys.some((k) => ['tiles', 'seen', 'grid'].includes(k)) && await page.evaluate((id) => window.game.inv.countOf(id), ids.PLANKS) === 8
  && oldBook.some((r) => r.out === ids.STICK && !r.disabled) && g.errors.length === errorsBefore,
  JSON.stringify({ oldKeys, rows: oldBook.length, errors: g.errors.slice(errorsBefore, errorsBefore + 3) }));
await closeInv();

check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
await g.close();
summary();

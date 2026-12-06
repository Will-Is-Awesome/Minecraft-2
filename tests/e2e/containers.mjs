// The crafting table, furnace and chest screens, played through the page: opening them with a
// right-click, crafting at a table, smelting, storing, saving, breaking, walking away. Every
// scenario checks that no item is made or lost.
import fs from 'node:fs';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const SHOTS = '/tmp/claude-0/s/212804747954/scratchpad/s4';
fs.mkdirSync(SHOTS, { recursive: true });
const g = await startGame({ query: '?seed=e2e-containers&mode=survival' });
const { page } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  return {
    AIR: B.AIR, STONE: B.STONE, COBBLE: B.COBBLE, DIRT: B.DIRT, PLANKS: B.PLANKS, TABLE: B.CRAFTING_TABLE, FURNACE: B.FURNACE,
    FURNACE_LIT: B.FURNACE_LIT, CHEST: B.CHEST, STICK: I.STICK, PICK: I.PICK_WOOD, COAL: I.COAL, RAW_IRON: I.RAW_IRON, INGOT: I.IRON_INGOT,
    SAND: B.SAND, HELMET: I.HELMET_IRON, BOOTS: I.BOOTS_LEATHER, BUCKET: I.BUCKET, WATER_BUCKET: I.WATER_BUCKET, LAVA_BUCKET: I.LAVA_BUCKET,
  };
});

const shot = async (name) => {
  const f = path.join(SHOTS, name);
  await page.screenshot({ path: f });
  console.log(`  screenshot: ${f}`);
};
const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const play = async () => {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
// After a screen closed by itself: back to play (it relocks the pointer, or else shows the menu).
const resume = async () => {
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 2000 }).catch(() => {});
  if (await page.evaluate(() => window.game.state !== 'playing')) await play();
};
const closeWith = async (key = 'KeyE') => {
  await page.keyboard.press(key);
  await page.waitForFunction(() => window.game.ui.screen === null && document.getElementById('block-screen').hidden, null, { timeout: 10000 });
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
const open = async (p) => {
  const ok = await page.evaluate((p) => window.game.openBlock(...p), p);
  await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
  return ok;
};
// Every item anywhere: inventory, worn armor, both grids, the cursor, loose items, and every furnace and chest.
const total = () => page.evaluate(() => {
  const { inv, ui, entities, world } = window.game;
  const m = {};
  const put = (s) => { if (s) m[s.id] = (m[s.id] || 0) + s.count; };
  inv.slots.forEach(put); inv.armor.forEach(put); ui.grid.cells.forEach(put); ui.tableGrid.cells.forEach(put); put(ui.cursor); entities.items.forEach(put);
  for (const d of world.data.map.values()) {
    if (d.type === 'furnace') [d.input, d.fuel, d.output].forEach(put);
    else d.slots.forEach(put);
  }
  return m;
});
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const count = (id) => page.evaluate((id) => window.game.inv.countOf(id), id);
const slotOf = (id) => page.evaluate((id) => window.game.inv.slots.findIndex((s) => s && s.id === id), id);
const freeSlot = () => page.evaluate(() => window.game.inv.slots.findIndex((s, i) => i >= 9 && !s));
// The page element of inventory slot i in a block screen (hotbar 0–8 at the bottom, 9–35 above).
const invSlot = (i) => (i < 9 ? `#bs-hotbar .slot:nth-child(${i + 1})` : `#bs-inv .slot:nth-child(${i - 8})`);
const shiftClick = async (sel) => { await page.keyboard.down('Shift'); await page.click(sel); await page.keyboard.up('Shift'); };
const give = (stacks) => page.evaluate((stacks) => {
  const { inv } = window.game;
  inv.slots.fill(null);
  stacks.forEach(([id, n], i) => { inv.slots[9 + i] = { id, count: n }; });
}, stacks);

// A flat stone floor 21×21 around the player with air above, so every block goes in the same place.
const base = await page.evaluate((ids) => {
  const { world, player, entities } = window.game;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]);
  const y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -10; dx <= 10; dx++) for (let dz = -10; dz <= 10; dz++) {
    for (let y = y0 - 3; y < y0; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.STONE);
    for (let y = y0; y < y0 + 6; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  window.game.inv.seen.clear();
  return [x0, y0, z0];
}, ids);
const [X, Y, Z] = base;
await frames(10);
await play();

// ---------- Crafting table ----------
const T = [X + 2, Y, Z];
await page.evaluate(([p, id]) => window.game.world.setBlock(...p, id), [T, ids.TABLE]);
await give([[ids.PLANKS, 3], [ids.STICK, 2]]);
await page.evaluate((ids) => { window.game.inv.slots[0] = { id: ids.DIRT, count: 5 }; }, ids);
await page.keyboard.press('Digit1');
// Aim at the table and right-click it. The mouse events are sent to the canvas directly: under
// pointer lock a real click in headless Chromium also reports a large mouse movement, which turns
// the player away.
const rightDown = () => page.dispatchEvent('#game', 'mousedown', { button: 2 });
const rightUp = () => page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
await page.evaluate((p) => {
  const { player } = window.game;
  const e = player.eye();
  const d = [p[0] + 0.5 - e[0], p[1] + 0.5 - e[1], p[2] + 0.5 - e[2]];
  player.yaw = Math.atan2(-d[0], -d[2]);
  player.pitch = Math.asin(d[1] / Math.hypot(...d));
}, T);
await frames(3);
let before = await total();
await rightDown();
await rightUp();
await page.waitForFunction(() => window.game.ui.screen === 'table', null, { timeout: 10000 });
check('right-clicking a crafting table opens it', await page.evaluate(() => window.game.state === 'inventory'
  && !document.getElementById('block-screen').hidden && document.getElementById('bs-title').textContent === 'Crafting Table'));
check('the table did not place the held block', await page.evaluate(([p, id]) => window.game.world.getBlock(p[0] - 1, p[1], p[2]) !== id
  && window.game.inv.countOf(id) === 5, [T, ids.DIRT]));
const tableCells = await page.$$eval('#bs-grid .slot', (els) => els.length);
check('the table has a 3×3 grid, an output and the player\'s 36 slots', tableCells === 9 && await page.$$eval('#bs-out .slot', (e) => e.length) === 1
  && await page.$$eval('#bs-inv .slot', (e) => e.length) === 27 && await page.$$eval('#bs-hotbar .slot', (e) => e.length) === 9);
const pickRow = `#bs-recipes .recipe[data-out="${ids.PICK}"]`;
check('the Wooden Pickaxe is enabled in the table\'s book', await page.$eval(pickRow, (r) => !r.disabled && r.classList.contains('ok')));
await shiftClick(pickRow);
check('shift-click on the Wooden Pickaxe crafts it', await count(ids.PICK) === 1 && await count(ids.PLANKS) === 0 && await count(ids.STICK) === 0);
await shot('task5-table.png');

// Laid out by hand: planks along the top, sticks down the middle.
await page.evaluate((ids) => { const { inv } = window.game; inv.add(ids.PLANKS, 3); inv.add(ids.STICK, 2); }, ids);
await page.click(invSlot(await slotOf(ids.PLANKS)));
for (const n of [1, 2, 3]) await page.click(`#bs-grid .slot:nth-child(${n})`, { button: 'right' });
await page.click(invSlot(await slotOf(ids.STICK)));
for (const n of [5, 8]) await page.click(`#bs-grid .slot:nth-child(${n})`, { button: 'right' });
check('the hand-laid pattern shows a pickaxe', await page.evaluate((id) => window.game.ui.tableGrid.result()?.out[0] === id, ids.PICK));
await page.click('#bs-out .slot');
await page.click(invSlot(await freeSlot()));
check('taking the output gives the second pickaxe', await count(ids.PICK) === 2 && await page.evaluate(() => window.game.ui.tableGrid.isEmpty()));
// Leave dirt in the grid and some on the cursor, then close.
await page.click(invSlot(await slotOf(ids.DIRT)));
await page.click('#bs-grid .slot:nth-child(5)', { button: 'right' });
await page.click('#bs-grid .slot:nth-child(9)', { button: 'right' });
check('dirt in the grid and on the cursor', await page.evaluate(() => window.game.ui.tableGrid.cells.filter(Boolean).length === 2 && window.game.ui.cursor?.count === 3));
const mid = await total();
await closeWith('KeyE');
check('closing the table returns the grid and the cursor', await count(ids.DIRT) === 5 && await page.evaluate(() => window.game.ui.tableGrid.isEmpty() && !window.game.ui.cursor)
  && same(await total(), mid));
const crafted = await total();
check('crafting at the table turned 6 planks and 4 sticks into 2 pickaxes, nothing else changed',
  !crafted[ids.PLANKS] && !crafted[ids.STICK] && crafted[ids.PICK] === 2 && crafted[ids.DIRT] === before[ids.DIRT]);

// Sneaking places against the table instead of opening it.
await page.keyboard.down('ShiftLeft');
await rightDown();
await frames(4);
await rightUp();
await page.keyboard.up('ShiftLeft');
check('sneak + right-click places the held block instead of opening', await page.evaluate(([p, id]) => window.game.ui.screen === null
  && window.game.world.getBlock(p[0] - 1, p[1], p[2]) === id, [T, ids.DIRT]));
await page.evaluate((T) => window.game.world.setBlock(T[0] - 1, T[1], T[2], 0), T);

// Esc closes too, and a table screen keeps working in creative.
await page.evaluate(() => { window.game.player.mode = 'creative'; });
await open(T);
await page.evaluate((ids) => { window.game.ui.tableGrid.cells[0] = { id: ids.SAND, count: 2 }; }, ids);
await closeWith('Escape');
check('Esc closes a table opened in creative and returns its grid', await count(ids.SAND) === 2);
await page.evaluate((ids) => { window.game.player.mode = 'survival'; window.game.inv.take(ids.SAND, 2); }, ids);

// ---------- Furnace ----------
const F = [X, Y, Z + 3];
await page.evaluate(([p, id]) => window.game.world.setBlock(...p, id), [F, ids.FURNACE]);
await give([[ids.RAW_IRON, 1], [ids.COAL, 1], [ids.STONE, 4]]);
before = await total();
check('the furnace opens', await open(F) && await page.evaluate(() => window.game.ui.screen === 'furnace'
  && document.getElementById('bs-title').textContent === 'Furnace'));
await shiftClick(invSlot(await slotOf(ids.STONE)));
check('shift-click: stone goes nowhere', await count(ids.STONE) === 4);
const fd = () => page.evaluate((p) => {
  const d = window.game.world.data.get(...p);
  return d && { input: d.input && [d.input.id, d.input.count], fuel: d.fuel && [d.fuel.id, d.fuel.count], output: d.output && [d.output.id, d.output.count], burn: d.burn, cook: d.cook };
}, F);
await shiftClick(invSlot(await slotOf(ids.COAL)));
let f = await fd();
check('shift-click sends coal (with an empty input) to the fuel slot', JSON.stringify(f.fuel) === JSON.stringify([ids.COAL, 1]) && !f.input, JSON.stringify(f));
await shiftClick(invSlot(await slotOf(ids.RAW_IRON)));
f = await fd();
check('and raw iron to the input', JSON.stringify(f.input) === JSON.stringify([ids.RAW_IRON, 1]), JSON.stringify(f));
// It lights as soon as there is something to smelt; the screen stays open across the swap.
await page.waitForFunction((p) => window.game.world.data.get(...p).burn > 0, F, { timeout: 10000 });
await page.evaluate(() => window.game.world.tickFurnaces(3));
await frames(10);
const progress = await page.evaluate(() => [document.querySelector('#fu-flame i').style.height, document.querySelector('#fu-arrow i').style.width]);
check('the screen stays open while the furnace lights, and shows its progress', await page.evaluate(([p, lit]) => window.game.ui.screen === 'furnace'
  && window.game.world.getBlock(...p) === lit, [F, ids.FURNACE_LIT]) && parseFloat(progress[0]) > 80 && parseFloat(progress[1]) > 30, progress.join(' '));
await shot('task5-furnace.png');
await closeWith('KeyE');
await page.evaluate(() => window.game.world.tickFurnaces(9));
await frames(5);
f = await fd();
const lightNear = await page.evaluate((p) => window.game.world.getLight(p[0], p[1], p[2] - 1).block, F);
check('after 9 s more: one ingot, the furnace is lit and lights the room', JSON.stringify(f.output) === JSON.stringify([ids.INGOT, 1]) && !f.input
  && await page.evaluate(([p, lit]) => window.game.world.getBlock(...p) === lit, [F, ids.FURNACE_LIT]) && lightNear >= 10, `light ${lightNear} ${JSON.stringify(f)}`);
await open(F);
await page.click('#fu-out .slot');
check('taking the ingot counts as holding it', await page.evaluate((id) => window.game.inv.seen.has(id), ids.INGOT));
await page.click(invSlot(await freeSlot()));
await closeWith('KeyE');
let after = await total();
check('smelting turned 1 raw iron and 1 coal into 1 ingot, nothing else changed', after[ids.INGOT] === 1 && !after[ids.RAW_IRON] && !after[ids.COAL]
  && after[ids.STONE] === before[ids.STONE] && await count(ids.INGOT) === 1, JSON.stringify(after));
await page.evaluate(() => window.game.world.tickFurnaces(60));
await frames(5);
check('when the fuel runs out it is the unlit furnace again', await page.evaluate(([p, id]) => window.game.world.getBlock(...p) === id, [F, ids.FURNACE])
  && await page.evaluate((p) => window.game.world.getLight(p[0], p[1], p[2] - 1).block, F) < 10);
// Smelting on sticks (2 s each) at 60 steps/s: the block stays lit from one stick to the next.
const stickRun = await page.evaluate(([p, ids]) => {
  const { world } = window.game;
  const d = world.data.get(...p);
  d.input = { id: ids.RAW_IRON, count: 3 }; d.fuel = { id: ids.STICK, count: 12 };
  let offs = 0, steps = 0, prev = world.getBlock(...p) === ids.FURNACE_LIT;
  while (d.input && steps < 60 * 60) {
    world.tickFurnaces(1 / 60);
    steps++;
    const lit = world.getBlock(...p) === ids.FURNACE_LIT;
    if (prev && !lit && d.input) offs++;
    prev = lit;
  }
  const sticksUsed = 12 - (d.fuel ? d.fuel.count : 0);
  for (let i = 0; i < 60; i++) world.tickFurnaces(1 / 60);
  const unlitAfter = world.getBlock(...p) === ids.FURNACE;
  const out = d.output && d.output.count;
  d.output = d.fuel = null; // leave it empty for the item totals below
  return { offs, steps, sticksUsed, unlitAfter, out };
}, [F, ids]);
check('smelting 3 items on sticks: no lit→unlit change across fuel items until the input runs out, then unlit',
  stickRun.offs === 0 && stickRun.sticksUsed >= 3 && stickRun.out === 3 && stickRun.unlitAfter, JSON.stringify(stickRun));

// ---------- Chest: store, save, reload ----------
const C = [X - 3, Y, Z];
await page.evaluate(([p, id]) => window.game.world.setBlock(...p, id), [C, ids.CHEST]);
await give([[ids.COBBLE, 64], [ids.DIRT, 20], [ids.PLANKS, 7]]);
before = await total();
check('the chest opens', await open(C) && await page.evaluate(() => window.game.ui.screen === 'chest'
  && document.getElementById('bs-title').textContent === 'Chest' && document.querySelectorAll('#bs-chest .slot').length === 27));
for (const id of [ids.COBBLE, ids.DIRT]) await shiftClick(invSlot(await slotOf(id)));
await page.click(invSlot(await slotOf(ids.PLANKS)));
await page.click('#bs-chest .slot:nth-child(10)');
const stacks = () => page.evaluate((p) => window.game.world.data.get(...p).slots.map((s, i) => s && [i, s.id, s.count]).filter(Boolean), C);
const stored = await stacks();
check('three stacks stored (two by shift-click, one by hand)', JSON.stringify(stored) === JSON.stringify([[0, ids.COBBLE, 64], [1, ids.DIRT, 20], [9, ids.PLANKS, 7]])
  && await page.evaluate(() => window.game.inv.slots.every((s) => !s)), JSON.stringify(stored));
// Shift-click back and forth merges.
await shiftClick('#bs-chest .slot:nth-child(2)');
check('shift-click moves a stack from the chest to the inventory', await count(ids.DIRT) === 20);
await shiftClick(invSlot(await slotOf(ids.DIRT)));
check('and back', JSON.stringify(await stacks()) === JSON.stringify(stored));
await shot('task5-chest.png');
await closeWith('KeyE');
check('storing in the chest kept every item', same(await total(), before));
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await play();
await open(C);
check('after saving and reloading the chest holds the same three stacks', JSON.stringify(await stacks()) === JSON.stringify(stored));
await closeWith('KeyE');

// Breaking the chest drops each stack once.
await page.evaluate(() => { window.game.entities.items.length = 0; });
const drops = await page.evaluate(([p, ids]) => {
  const { world, entities, breakBlock } = window.game;
  breakBlock({ hit: p, id: world.getBlock(...p), normal: [0, 1, 0] });
  return entities.items.filter((it) => it.id === ids.COBBLE || it.id === ids.DIRT || it.id === ids.PLANKS).map((it) => [it.id, it.count]).sort((a, b) => a[0] - b[0]);
}, [C, ids]);
check('breaking the chest drops three item entities, each stack once',
  JSON.stringify(drops) === JSON.stringify([[ids.COBBLE, 64], [ids.DIRT, 20], [ids.PLANKS, 7]].sort((a, b) => a[0] - b[0])) && await page.evaluate((p) => !window.game.world.data.get(...p), C),
  JSON.stringify(drops));

// ---------- Breaking a furnace mid-smelt ----------
const F2 = [X + 3, Y, Z + 3];
const mid2 = await page.evaluate(([p, ids]) => {
  const { world, entities } = window.game;
  entities.items.length = 0;
  world.setBlock(...p, ids.FURNACE);
  const d = world.dataAt(...p);
  d.input = { id: ids.RAW_IRON, count: 5 }; d.fuel = { id: ids.COAL, count: 3 }; d.output = { id: ids.INGOT, count: 2 };
  world.tickFurnaces(3);
  return { input: d.input.count, fuel: d.fuel.count, output: d.output.count, burn: d.burn, cook: d.cook };
}, [F2, ids]);
const drops2 = await page.evaluate(([p, ids]) => {
  const { world, entities, breakBlock } = window.game;
  breakBlock({ hit: p, id: world.getBlock(...p), normal: [0, 1, 0] });
  const m = {};
  for (const it of entities.items) if ([ids.RAW_IRON, ids.COAL, ids.INGOT].includes(it.id)) m[it.id] = (m[it.id] || 0) + it.count;
  return m;
}, [F2, ids]);
check('breaking a furnace mid-smelt drops its input, fuel and output', mid2.cook > 0 && mid2.burn > 0
  && drops2[ids.RAW_IRON] === mid2.input && drops2[ids.COAL] === mid2.fuel && drops2[ids.INGOT] === mid2.output, JSON.stringify([mid2, drops2]));

// A furnace removed while its screen is open (as a mod might): the screen closes, nothing doubles.
const F3 = [X - 3, Y, Z + 3];
await page.evaluate(([p, ids]) => {
  const { world, entities } = window.game;
  entities.items.length = 0;
  world.setBlock(...p, ids.FURNACE);
  const d = world.dataAt(...p);
  d.input = { id: ids.SAND, count: 4 };
}, [F3, ids]);
await give([[ids.STONE, 2]]);
await open(F3);
await page.click(invSlot(await slotOf(ids.STONE)));
before = await total();
await page.evaluate((p) => window.game.world.setBlock(...p, 0), F3);
await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
check('a furnace removed under its open screen closes it; its sand drops once, the cursor goes back',
  same(await total(), before) && await count(ids.STONE) === 2 && await page.evaluate((id) => window.game.entities.items.filter((it) => it.id === id).length === 1, ids.SAND));
await resume();

// ---------- Walking away from an open chest ----------
const C2 = [X, Y, Z - 3];
await page.evaluate(([p, ids]) => {
  window.game.world.setBlock(...p, ids.CHEST);
  window.game.entities.items.length = 0;
}, [C2, ids]);
await give([[ids.DIRT, 9], [ids.COBBLE, 3]]);
await open(C2);
await shiftClick(invSlot(await slotOf(ids.COBBLE)));
await page.click(invSlot(await slotOf(ids.DIRT)));
before = await total();
await page.evaluate(() => { const { player } = window.game; player.pos = [player.pos[0] + 7, player.pos[1], player.pos[2] + 1]; });
await page.waitForFunction(() => window.game.ui.screen === null && document.getElementById('block-screen').hidden, null, { timeout: 10000 });
check('walking 7 blocks away closes the chest; the cursor goes back, the chest keeps its stack',
  same(await total(), before) && await count(ids.DIRT) === 9 && await page.evaluate((p) => window.game.world.data.get(...p).slots[0]?.count === 3, C2));
await resume();

// ---------- Death, save and quit, and reload with a table or chest screen open ----------
// The inventory is full, so what is in the grid and on the cursor cannot all go back: nothing may
// vanish all the same, across the event and across the world being opened again.
const T2 = [X + 2, Y, Z + 1], C3 = [X - 2, Y, Z + 1];
await page.evaluate(([t, c, ids]) => {
  window.game.world.setBlock(...t, ids.TABLE);
  window.game.world.setBlock(...c, ids.CHEST);
}, [T2, C3, ids]);
// The player also wears an iron helmet and leather boots, part worn: they must come through too.
const home = () => page.evaluate(([[x, y, z], ids]) => {
  const { player, entities, ui, inv } = window.game;
  player.pos = [x + 0.5, y + 0.01, z + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  ui.grid.cells.fill(null); // what an earlier reload put back in the inventory's grid
  inv.armor[0] = { id: ids.HELMET, count: 1, dur: 123 };
  inv.armor[1] = inv.armor[2] = null;
  inv.armor[3] = { id: ids.BOOTS, count: 1, dur: 7 };
}, [base, ids]);
const worn = () => page.evaluate(() => JSON.stringify(window.game.inv.armor));
// Opens the table with 10 cobblestone and 5 sticks: 3 cobblestone and 2 sticks go in the grid by
// hand, 7 cobblestone stay on the cursor, then the inventory's free slots fill up with dirt.
const tableSetup = async () => {
  await home();
  await page.evaluate((ids) => {
    const { inv } = window.game;
    for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
    inv.slots[9] = { id: ids.STICK, count: 5 };
    inv.slots[10] = { id: ids.COBBLE, count: 10 };
    // Buckets, empty and full, are counted with everything else.
    inv.slots[11] = { id: ids.WATER_BUCKET, count: 1 };
    inv.slots[12] = { id: ids.BUCKET, count: 3 };
  }, ids);
  await open(T2);
  await page.click(invSlot(9));
  for (const n of [4, 6]) await page.click(`#bs-grid .slot:nth-child(${n})`, { button: 'right' });
  await page.click(invSlot(9));
  await page.click(invSlot(10));
  for (const n of [1, 2, 3]) await page.click(`#bs-grid .slot:nth-child(${n})`, { button: 'right' });
  await page.evaluate((ids) => {
    const { inv } = window.game;
    for (let i = 0; i < 36; i++) if (!inv.slots[i]) inv.slots[i] = { id: ids.DIRT, count: 64 };
  }, ids);
  return page.evaluate(() => ({ grid: window.game.ui.tableGrid.cells.filter(Boolean).length, cursor: window.game.ui.cursor?.count }));
};
// Opens the chest (holding 12 cobblestone and 30 planks) and picks the planks up on the cursor,
// with a full inventory.
const chestSetup = async () => {
  await home();
  await page.evaluate(([p, ids]) => {
    const { inv, world } = window.game;
    for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
    const d = world.dataAt(...p);
    d.slots.fill(null);
    d.slots[0] = { id: ids.COBBLE, count: 12 };
    d.slots[4] = { id: ids.PLANKS, count: 30 };
    d.slots[8] = { id: ids.LAVA_BUCKET, count: 1 };
    inv.slots[11] = { id: ids.WATER_BUCKET, count: 1 };
  }, [C3, ids]);
  await open(C3);
  await page.click('#bs-chest .slot:nth-child(5)');
  return page.evaluate(() => ({ cursor: window.game.ui.cursor?.count }));
};
const reopen = async () => {
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
};
const events = {
  async death() {
    await page.evaluate(() => window.game.player.onDeath());
    await page.waitForFunction(() => !document.getElementById('death').hidden, null, { timeout: 10000 });
    const closed = await page.evaluate(() => window.game.ui.screen === null && !window.game.ui.cursor && window.game.ui.tableGrid.isEmpty());
    const t = await total();
    await page.evaluate(() => { document.getElementById('death').hidden = true; });
    return { closed, t };
  },
  async quit() {
    await page.evaluate(() => document.getElementById('save-quit').click());
    await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
    await page.goto(g.base + '?seed=e2e-containers&mode=survival');
    await reopen();
    return { closed: await page.evaluate(() => window.game.ui.screen === null), t: await total() };
  },
  async reload() {
    await page.reload();
    await reopen();
    return { closed: await page.evaluate(() => window.game.ui.screen === null), t: await total() };
  },
};
for (const [what, setup] of [['table', tableSetup], ['chest', chestSetup]]) {
  for (const ev of ['reload', 'quit', 'death']) {
    const held = await setup();
    const was = await total(), wornBefore = await worn();
    const buckets = was[ids.WATER_BUCKET] === 1 && (what === 'table' ? was[ids.BUCKET] === 3 : was[ids.LAVA_BUCKET] === 1);
    const ready = buckets && (what === 'table' ? held.grid === 5 && held.cursor === 7 : held.cursor === 30);
    const { closed, t } = await events[ev]();
    const wornAfter = await worn();
    check(`${ev} with the ${what} screen open (grid and cursor items, buckets, full inventory) keeps every item`,
      ready && closed && same(t, was), JSON.stringify({ held, was, t }));
    check(`${ev} with the ${what} screen open keeps the worn armor, with its durability`,
      wornAfter === wornBefore && wornBefore.includes('"dur":123') && wornBefore.includes('"dur":7'), `${wornBefore} / ${wornAfter}`);
    if (ev !== 'death') await play();
    else { await page.evaluate(() => document.getElementById('respawn').click()); await resume(); }
  }
}

// ---------- A lit furnace in a dark room ----------
await page.evaluate(async (ids) => {
  const { BLOCKS } = await import('/src/blocks.js');
  const { world, player } = window.game;
  window.game.setTime(0.75);
  const x0 = Math.floor(player.pos[0]), y0 = Math.floor(player.pos[1]), z0 = Math.floor(player.pos[2]);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = -1; dy <= 4; dy++) {
    const wall = Math.abs(dx) === 3 || Math.abs(dz) === 3 || dy === -1 || dy === 4;
    world.setBlock(x0 + dx, y0 + dy, z0 + dz, wall ? ids.STONE : ids.AIR);
  }
  // A furnace against the north wall, facing the player, burning.
  world.setBlock(x0, y0, z0 - 2, BLOCKS[ids.FURNACE].facings.s);
  const d = world.dataAt(x0, y0, z0 - 2);
  d.input = { id: ids.RAW_IRON, count: 8 }; d.fuel = { id: ids.COAL, count: 2 };
  world.tickFurnaces(0.5);
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 1.5];
  player.yaw = 0; player.pitch = -0.25;
}, ids);
await frames(30);
await page.waitForTimeout(500);
await shot('task5-lit-furnace-dark-room.png');

check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
await g.close();
summary();

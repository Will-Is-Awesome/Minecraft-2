// Armor, played through the page: putting a set on by shift-click, the shields above the hearts,
// reduced and unreduced damage, saving and reloading, dying, Creative and back, a piece breaking,
// and a snapshot 4 save with no armor field.
import fs from 'node:fs';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const SHOTS = '/tmp/claude-0/s/212804747954/scratchpad/s5';
fs.mkdirSync(SHOTS, { recursive: true });
const QUERY = '?seed=e2e-armor&mode=survival';
const g = await startGame({ query: QUERY });
const { page } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  return {
    AIR: B.AIR, STONE: B.STONE, DIRT: B.DIRT, PICK: I.PICK_IRON, COAL: I.COAL,
    SET: [I.HELMET_IRON, I.CHESTPLATE_IRON, I.LEGGINGS_IRON, I.BOOTS_IRON], LEATHER_BOOTS: I.BOOTS_LEATHER,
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
// Back to play: respawning relocks the pointer, or else shows the menu.
const resume = async () => {
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 2000 }).catch(() => {});
  if (await page.evaluate(() => window.game.state !== 'playing')) await play();
};
const openInv = async () => {
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.state === 'inventory' && !document.getElementById('inventory').hidden, null, { timeout: 10000 });
};
const closeInv = async () => {
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.getElementById('inventory').hidden, null, { timeout: 10000 });
};
const ready = () => page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const shiftClick = async (sel) => { await page.keyboard.down('Shift'); await page.click(sel); await page.keyboard.up('Shift'); };
// Every item anywhere the player can hold one: inventory, armor, grid, cursor and loose items.
const total = () => page.evaluate(() => {
  const { inv, ui, entities } = window.game;
  const m = {};
  const put = (s) => { if (s) m[s.id] = (m[s.id] || 0) + s.count; };
  inv.slots.forEach(put); inv.armor.forEach(put); ui.grid.cells.forEach(put); ui.tableGrid.cells.forEach(put); put(ui.cursor);
  entities.items.forEach(put);
  return m;
});
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const worn = () => page.evaluate(() => window.game.inv.armor.map((s) => s && [s.id, s.dur]));
// The shields row: [full, half, empty] counts, and whether it shows at all.
const shields = () => page.evaluate(() => {
  const el = document.getElementById('armor');
  const imgs = [...el.querySelectorAll('img')];
  const n = (f) => imgs.filter((i) => i.dataset.fill === f).length;
  return { shown: !el.hidden && imgs.length > 0, full: n('full'), half: n('half'), empty: n('empty') };
});
const health = () => page.evaluate(() => window.game.player.health);

// A flat stone floor round the player, nothing about.
const home = await page.evaluate((ids) => {
  const { world, player, entities } = window.game;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]), y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) {
    for (let y = y0 - 3; y < y0; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.STONE);
    for (let y = y0; y < y0 + 5; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  window.game.setTime(0.1);
  return [x0, y0, z0];
}, ids);
const stay = () => page.evaluate(([x, y, z]) => {
  const { player, entities } = window.game;
  player.pos = [x + 0.5, y + 0.01, z + 0.5]; player.vel = [0, 0, 0]; player.fallDist = 0;
  entities.mobs.length = 0;
}, home);
await frames(10);
await play();

// ---------- Putting a set on ----------
await page.evaluate((ids) => {
  const { inv, player } = window.game;
  inv.slots.fill(null);
  ids.SET.forEach((id, i) => { inv.slots[9 + i] = { id, count: 1, dur: [200, 300, 260, 220][i] }; });
  inv.slots[0] = { id: ids.PICK, count: 1, dur: 400 };
  inv.slots[1] = { id: ids.COAL, count: 12 };
  inv.slots[2] = { id: ids.DIRT, count: 30 };
  player.health = 20;
}, ids);
check('no shields without armor', !(await shields()).shown);
await openInv();
check('the inventory shows four empty armor slots, titled', await page.$$eval('#armor-slots .slot', (els) => els.map((e) => e.title).join()) === 'Helmet,Chestplate,Leggings,Boots'
  && !(await page.$eval('#armor-slots', (e) => e.hidden)));
const before = await total();
// The pieces are in slots 9–12 (the first of the grid). Each shift-click moves one to its slot.
for (let k = 0; k < 4; k++) {
  const i = await page.evaluate((id) => window.game.inv.slots.findIndex((s) => s && s.id === id), ids.SET[k]);
  await shiftClick(`#inv-grid .slot:nth-child(${i - 8})`);
}
let w = await worn();
check('shift-click puts each piece in its armor slot', JSON.stringify(w) === JSON.stringify([[ids.SET[0], 200], [ids.SET[1], 300], [ids.SET[2], 260], [ids.SET[3], 220]]), JSON.stringify(w));
check('putting it on kept every item', same(await total(), before));
check('a filled armor slot is titled with the piece', await page.$eval('#armor-slots .slot', (e) => e.title) === 'Iron Helmet');
// Dirt shift-clicked from the grid goes to the hotbar, never to an armor slot.
await page.evaluate((ids) => { const { inv } = window.game; inv.slots[20] = inv.slots[2]; inv.slots[2] = null; }, ids);
await page.evaluate(() => window.game.ui.renderInventory());
await shiftClick('#inv-grid .slot:nth-child(12)');
check('dirt does not go into an armor slot', JSON.stringify(await worn()) === JSON.stringify(w) && await page.evaluate((id) => window.game.inv.slots.slice(0, 9).some((s) => s && s.id === id), ids.DIRT));
// Clicking boots onto the helmet slot is refused.
await page.evaluate((id) => { window.game.ui.cursor = { id, count: 1, dur: 55 }; window.game.ui.renderInventory(); }, ids.LEATHER_BOOTS);
await page.click('#armor-slots .slot:nth-child(1)');
check('boots on the cursor do not go into the helmet slot', await page.evaluate((id) => window.game.ui.cursor?.id === id && window.game.inv.armor[0]?.id !== id, ids.LEATHER_BOOTS));
await page.evaluate(() => { window.game.ui.cursor = null; window.game.ui.renderInventory(); });
await shot('armor-inventory.png');
await closeInv();
await frames(3);
let sh = await shields();
check('#armor shows 6 full shields and one half for 13 points', sh.shown && sh.full === 6 && sh.half === 1 && sh.empty === 3, JSON.stringify(sh));
await shot('armor-hud.png');

// ---------- Damage ----------
await page.evaluate(() => { window.game.player.invuln = 0; window.game.player.damage(5, null, 'mob'); });
check('a 5 from a mob deals 2 through iron armor: health 18', await health() === 18);
w = await worn();
check('and wears each piece by 1', JSON.stringify(w.map((x) => x[1])) === JSON.stringify([199, 299, 259, 219]), JSON.stringify(w));
await page.evaluate(() => window.game.player.damage(5, null, 'mob'));
check('a hit while invulnerable does nothing and wears nothing', await health() === 18 && JSON.stringify(await worn()) === JSON.stringify(w));
await page.waitForFunction(() => window.game.player.invuln <= 0, null, { timeout: 5000 });
await page.evaluate(() => window.game.player.damage(2, null, 'drown'));
check('drowning is not reduced: health 16, nothing worn', await health() === 16 && JSON.stringify(await worn()) === JSON.stringify(w));

// ---------- Save and reload ----------
await stay();
await page.reload();
await ready();
await play();
await frames(5);
check('after saving and reloading the same pieces are worn with the same durability', JSON.stringify(await worn()) === JSON.stringify(w), JSON.stringify(await worn()));
sh = await shields();
check('and the same shields show', sh.full === 6 && sh.half === 1 && sh.empty === 3, JSON.stringify(sh));
check('the save has an armor field and an unchanged inv field', await page.evaluate(async () => {
  const worlds = await import('/src/worlds.js');
  const s = worlds.readSave(worlds.currentWorldId());
  return Array.isArray(s.armor) && s.armor.length === 4 && Array.isArray(s.inv) && s.inv.length === 36;
}));

// ---------- Dying ----------
await stay();
let was = await total();
await page.evaluate(() => { const { player } = window.game; player.invuln = 0; player.health = 1; player.damage(1000, null, 'void'); });
await page.waitForFunction(() => !document.getElementById('death').hidden, null, { timeout: 10000 });
await page.click('#respawn');
await page.waitForFunction(() => document.getElementById('death').hidden && !window.game.player.dead, null, { timeout: 10000 });
await resume();
check('after dying and respawning the armor is still worn and every item kept', JSON.stringify(await worn()) === JSON.stringify(w) && same(await total(), was)
  && await health() === 20, JSON.stringify(await worn()));

// ---------- Creative and back ----------
// Through the pause menu: Settings, the Game tab, the mode button, Done.
const setMode = async (mode) => {
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => window.game.state === 'menu' && !document.getElementById('menu').hidden, null, { timeout: 10000 });
  return setModeIn(mode);
};
const setModeIn = (mode) => page.evaluate((mode) => {
  document.getElementById('open-settings').click();
  [...document.querySelectorAll('#settings-screen .tab')].find((t) => t.textContent === 'Game')?.click();
  const b = document.querySelector(`#settings-screen .mode-btn[data-mode="${mode}"]`);
  if (b) b.click();
  document.querySelector('#settings-panel .back').click();
  return !!b && window.game.player.mode === mode;
}, mode).then(async (ok) => { await page.waitForTimeout(500); return ok; });
check('the Game tab switches to Creative', await setMode('creative'));
await play();
await openInv();
check('in Creative the armor slots are hidden and the armor still worn', await page.$eval('#armor-slots', (e) => e.hidden)
  && JSON.stringify(await worn()) === JSON.stringify(w));
await closeInv();
check('and back to Survival', await setMode('survival'));
await play();
await frames(3);
check('back in Survival the armor is still worn and shown', JSON.stringify(await worn()) === JSON.stringify(w) && (await shields()).full === 6);

// ---------- A piece breaking ----------
await stay();
await page.evaluate(() => { window.game.inv.armor[0].dur = 1; window.game.player.invuln = 0; });
was = await total();
await page.evaluate(() => window.game.player.damage(5, null, 'mob'));
const toast = await page.$eval('#block-name', (e) => e.textContent);
check('a helmet with 1 durability breaks on the next hit: the toast reads "Your Iron Helmet broke!"', toast === 'Your Iron Helmet broke!' && await page.evaluate(() => window.game.inv.armor[0] === null), toast);
const now = await total();
const expect = { ...was, [ids.SET[0]]: was[ids.SET[0]] - 1 };
if (!expect[ids.SET[0]]) delete expect[ids.SET[0]];
check('the helmet is gone and the count of every other item is unchanged', same(now, expect), JSON.stringify({ was, now }));
await frames(3);
sh = await shields();
check('11 points: 5 full shields and a half', sh.full === 5 && sh.half === 1, JSON.stringify(sh));
// The broken piece was hit at 13 points: 5 * 12 = 60 → 2 dealt.
check('the breaking hit was still reduced by the helmet', await health() === 18, String(await health()));

// ---------- A snapshot 4 save: no armor field ----------
await stay();
await page.evaluate(() => document.getElementById('save-quit').click());
await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
const keys = await page.evaluate(async () => {
  const worlds = await import('/src/worlds.js');
  const id = worlds.currentWorldId();
  const save = worlds.readSave(id);
  delete save.armor;
  worlds.writeSave(id, save);
  return Object.keys(worlds.readSave(id));
});
const errorsBefore = g.errors.length;
await page.goto(g.base + QUERY);
await ready();
await play();
await frames(5);
check('a snapshot 4 save (no armor) opens with no errors and no shields', !keys.includes('armor') && g.errors.length === errorsBefore
  && !(await shields()).shown && JSON.stringify(await worn()) === JSON.stringify([null, null, null, null]),
  JSON.stringify({ keys, errors: g.errors.slice(errorsBefore) }));

// ---------- Something that is not armor in an armor slot ----------
await page.evaluate(() => document.getElementById('save-quit').click());
await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
await page.evaluate(async (ids) => {
  const worlds = await import('/src/worlds.js');
  const id = worlds.currentWorldId();
  const save = worlds.readSave(id);
  save.armor = [{ id: ids.PICK, count: 1, dur: 77 }, null, { id: 99999, count: 1 }, { id: ids.SET[3], count: 1, dur: 5 }];
  save.inv = new Array(36).fill(null);
  worlds.writeSave(id, save);
}, ids);
await page.goto(g.base + QUERY);
await ready();
const odd = await page.evaluate((ids) => {
  const { inv } = window.game;
  return { armor: inv.armor.map((s) => s && [s.id, s.dur]), pick: inv.slots.filter((s) => s && s.id === ids.PICK).map((s) => s.dur), misplaced: inv.misplaced.length };
}, ids);
check('a pickaxe saved in the helmet slot comes back in the inventory; the boots stay on; the unknown id is gone',
  JSON.stringify(odd) === JSON.stringify({ armor: [null, null, null, [ids.SET[3], 5]], pick: [77], misplaced: 0 }), JSON.stringify(odd));

check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
await g.close();
summary();

// Achievements earned in a world, played through the page: an unlock shows a toast with a sound
// and goes into the installation's record; several at once queue; Creative earns nothing (and
// keeps what was earned); smelting counts on taking the output; harvests are ripe crops broken by
// hand; kills are the player's own; depth counts on the ground; progress survives a reload; the
// record heals when it is lost, damaged or cannot be written; an older world's items count.
import { startGame, check, summary, shot as shotOf } from './lib.mjs';

const g = await startGame({ query: '?seed=e2e-achievements&mode=survival' });
const { page, errors, logs } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  const out = {};
  for (const k of ['AIR', 'GRASS', 'DIRT', 'STONE', 'LOG', 'PLANKS', 'CRAFTING_TABLE', 'TORCH', 'FURNACE', 'CHEST', 'FARMLAND',
    'WHEAT_CROP_1', 'WHEAT_CROP_3']) out[k] = B[k];
  for (const k of ['PICK_WOOD', 'HOE_WOOD', 'BREAD', 'RUBY', 'HELMET_IRON', 'RAW_IRON', 'COAL', 'IRON_INGOT', 'PICK_IRON']) out[k] = I[k];
  return out;
});

const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
  await page.waitForFunction(() => document.getElementById('inventory').hidden && window.game.state === 'playing', null, { timeout: 10000 });
};
// Through the pause menu: Settings, the Game tab, the mode button, back.
const setMode = async (mode) => {
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => window.game.state === 'menu' && !document.getElementById('menu').hidden, null, { timeout: 10000 });
  const ok = await page.evaluate((mode) => {
    document.getElementById('open-settings').click();
    [...document.querySelectorAll('#settings-screen .tab')].find((t) => t.textContent === 'Game')?.click();
    const b = document.querySelector(`#settings-screen .mode-btn[data-mode="${mode}"]`);
    if (b) b.click();
    document.querySelector('#settings-panel .back').click();
    return !!b && window.game.player.mode === mode;
  }, mode);
  await wait(300);
  return ok;
};
const earned = () => page.evaluate(() => [...window.game.achievements.tracker.earned.keys()]);
const progress = () => page.evaluate(() => window.game.achievements.tracker.serialize().progress);
const has = (id) => page.evaluate((id) => window.game.achievements.tracker.has(id), id);
const worldName = () => page.evaluate(async () => {
  const worlds = await import('/src/worlds.js');
  return worlds.getWorld(worlds.currentWorldId()).name;
});
const toast = () => page.evaluate(() => {
  const el = document.getElementById('ach-toast');
  return { shown: !el.hidden && el.getBoundingClientRect().height > 0, name: el.querySelector('b').textContent, queue: window.game.ui.toastQueue.length };
});
const toastGone = () => page.waitForFunction(() => document.getElementById('ach-toast').hidden && window.game.ui.toastQueue.length === 0, null, { timeout: 20000 });
// audio.play is wrapped, as doors.mjs wraps it for the door sound.
const wrapSound = () => page.evaluate(() => {
  const { audio } = window.game;
  window.sounds = [];
  const play = audio.play.bind(audio);
  audio.play = (name, opts) => { window.sounds.push(name); return play(name, opts); };
});
const chimes = () => page.evaluate(() => window.sounds.filter((n) => n === 'achievement').length);

// A grass platform around the player on dirt, air above; no creatures, clear weather.
const setup = () => page.evaluate((ids) => {
  const { world, player, entities, weather } = window.game;
  weather.type = 'clear'; weather.amount = 0;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]);
  const y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) {
    for (let y = y0 - 4; y < y0 - 1; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.DIRT);
    world.setBlock(x0 + dx, y0 - 1, z0 + dz, ids.GRASS);
    for (let y = y0; y < y0 + 6; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  return [x0, y0, z0];
}, ids);
const [X, Y, Z] = await setup();
await wrapSound();
await frames(10);
check('a fresh world has earned nothing', (await earned()).length === 0, (await earned()).join());

// ---------- the first unlock ----------
const breakAt = (p, id) => page.evaluate(([p, id]) => {
  window.game.world.setBlock(...p, id);
  window.game.breakBlock({ hit: p, id, normal: [0, 1, 0] });
}, [p, id]);
await breakAt([X + 2, Y, Z], ids.LOG);
let t = await toast();
check('breaking a log earns First Timber', await has('first_timber'));
check('the toast shows "First Timber"', t.shown && t.name === 'First Timber', JSON.stringify(t));
check('and plays the achievement sound', await chimes() === 1);
const name = await worldName();
const rec = await page.evaluate(() => ({ ...window.game.achievements.record() }));
check('the record has it with this world\'s name', rec.first_timber && rec.first_timber.world === name, JSON.stringify(rec));
await play();
await frames(5);
await shotOf(page, 'achievement-toast-world.png');

// ---------- craft a Crafting Table from the book ----------
await page.evaluate((ids) => { window.game.inv.slots[0] = { id: ids.PLANKS, count: 4 }; }, ids);
await openInv();
await page.click(`#recipes .recipe[data-out="${ids.CRAFTING_TABLE}"]`);
await page.click('#craft-out .slot');
await shotOf(page, 'achievement-toast-inventory.png');
check('crafting a Crafting Table earns A Place to Work', await has('place_to_work'));
// The toast shows over the inventory screen (its own pointer-events are off: on for the probe).
const above = await page.evaluate(() => {
  const el = document.getElementById('ach-toast');
  if (el.hidden) return 'hidden';
  el.style.pointerEvents = 'auto';
  const r = el.getBoundingClientRect();
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  el.style.pointerEvents = '';
  return el.contains(at) ? 'above' : at ? at.id || at.className : 'none';
});
check('and its toast is drawn above the inventory', above === 'above', above);
await closeInv();

// ---------- several at once ----------
await toastGone();
const c0 = await chimes();
const queued = await page.evaluate((ids) => {
  const { track } = window.game.achievements;
  track('place', { id: ids.TORCH, y: 100, top: 511 });
  track('craft', { id: ids.FURNACE, count: 1 });
  track('craft', { id: ids.CHEST, count: 1 });
  track('craft', { id: ids.PICK_WOOD, count: 1 });
  track('craft', { id: ids.HOE_WOOD, count: 1 });
  track('craft', { id: ids.BREAD, count: 1 });
  return window.game.ui.toastQueue.length + 1;
}, ids);
check('several at once: six toasts, one shown and five waiting', queued === 6, queued);
// 5 × 1.2 s + 3 s = 9 s; the software-rendered page can run a timer up to a long frame late.
const q0 = Date.now();
await wait(9000);
await page.waitForFunction(() => document.getElementById('ach-toast').hidden, null, { timeout: 1500, polling: 50 }).catch(() => {});
const took = Date.now() - q0;
t = await toast();
const six = ['small_flame', 'first_fire', 'somewhere_to_keep_it', 'tool_in_hand', 'turned_earth', 'daily_loaf'];
check('after 9 s the queue is empty and the toast hidden', !t.shown && t.queue === 0, `${JSON.stringify(t)} after ${took} ms`);
check('all six are earned', (await Promise.all(six.map(has))).every(Boolean));
check('the sound played six times', await chimes() - c0 === 6, await chimes() - c0);

// ---------- Creative earns nothing ----------
const snap = async () => JSON.stringify({ ids: await earned(), progress: await progress() });
const beforeCreative = await snap();
check('the Game tab switches to Creative', await setMode('creative'));
await play();
const home = await page.evaluate(() => [...window.game.player.pos]);
await page.evaluate(([X, Y, Z, ids]) => {
  const g = window.game;
  g.inv.slots[0] = { id: ids.TORCH, count: 64 };
  g.placeBlock({ hit: [X - 2, Y - 1, Z], normal: [0, 1, 0], id: ids.GRASS }, ids.TORCH);
  g.world.setBlock(X + 2, Y, Z, ids.LOG);
  g.breakBlock({ hit: [X + 2, Y, Z], id: ids.LOG, normal: [0, 1, 0] });
  g.inv.add(ids.RUBY, 1);
}, [X, Y, Z, ids]);
check('in Creative the torch was placed', await page.evaluate(([x, y, z]) => window.game.world.getBlock(x, y, z) !== 0, [X - 2, Y, Z]));
await openInv();
await page.click('#inv-hotbar .slot:nth-child(2)');
await closeInv();
// 400 frames of movement, 2 blocks at a time (back and forth, so the player stays near).
await page.evaluate(() => {
  const p = window.game.player;
  const update = p.update;
  window.moved = 0;
  p.update = function (...a) { update.apply(this, a); this.pos[0] += window.moved++ % 2 ? -2 : 2; };
  window.unwrapMove = () => { p.update = update; };
});
const m0 = Date.now();
await page.waitForFunction(() => window.moved >= 400, null, { timeout: 240000, polling: 100 });
console.log(`  (400 frames took ${Date.now() - m0} ms)`);
await page.evaluate((home) => { window.unwrapMove(); const p = window.game.player; p.pos = [...home]; p.vel = [0, 0, 0]; }, home);
await page.evaluate((ids) => {
  const g = window.game;
  g.inv.armor[0] = { id: ids.HELMET_IRON, count: 1, dur: 165 };
  g.ui.afterChange('click');
}, ids);
await frames(5);
check('Creative earns nothing and adds no progress', await snap() === beforeCreative, `${beforeCreative} / ${await snap()}`);
check('and Creative shows no armor slots', await page.evaluate(() => { window.game.ui.openInventory(); const h = document.getElementById('armor-slots').hidden; window.game.ui.closeInventory(); return h; }));
check('back to Survival', await setMode('survival'));
await play();
await page.evaluate((home) => { const p = window.game.player; p.pos = [...home]; p.vel = [0, 0, 0]; }, home);
await frames(5);
check('back in Survival: still unchanged, what was earned is still earned', await snap() === beforeCreative && await has('first_timber'), await snap());
await openInv();
await page.click('#inv-grid .slot:nth-child(20)');
check('one inventory click earns Second Skin (the helmet is worn in Survival now)', await has('second_skin'));
await closeInv();

// ---------- smelting ----------
const F = [X, Y, Z + 3];
await page.evaluate(([F, ids]) => {
  const { world } = window.game;
  world.setBlock(...F, ids.FURNACE);
  const d = world.dataAt(...F);
  d.input = { id: ids.RAW_IRON, count: 1 };
  d.fuel = { id: ids.COAL, count: 1 };
  for (let i = 0; i < 18; i++) world.tickFurnaces(0.5);
}, [F, ids]);
check('after 9 s the furnace holds an ingot and nothing is earned for it', await page.evaluate((F) => window.game.world.dataAt(...F).output?.count === 1, F)
  && !(await has('out_of_the_fire')));
await page.evaluate((F) => window.game.openBlock(...F), F);
await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
await page.click('#fu-out .slot');
check('taking the ingot earns Out of the Fire', await has('out_of_the_fire'));
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.game.ui.screen === null && window.game.state === 'playing', null, { timeout: 10000 });

// ---------- harvest ----------
const farm = (p, crop) => page.evaluate(([p, crop, ids]) => {
  window.game.world.setBlock(p[0], p[1] - 1, p[2], ids.FARMLAND);
  window.game.world.setBlock(...p, crop);
}, [p, crop, ids]);
await farm([X - 3, Y, Z - 3], ids.WHEAT_CROP_3);
await breakAt([X - 3, Y, Z - 3], ids.WHEAT_CROP_3);
check('ripe wheat broken earns First Harvest', await has('first_harvest'));
const barn = async () => (await progress()).full_barn;
let ids0 = JSON.stringify(await earned());
await farm([X - 2, Y, Z - 3], ids.WHEAT_CROP_1);
await breakAt([X - 2, Y, Z - 3], ids.WHEAT_CROP_1);
check('young wheat broken earns nothing and is no harvest', JSON.stringify(await earned()) === ids0 && await barn() === 1, await barn());
await farm([X - 1, Y, Z - 3], ids.WHEAT_CROP_3);
const trampled = await page.evaluate(async ([p]) => {
  const { trample } = await import('/src/farming.js');
  return trample(window.game.world, p[0], p[1] - 1, p[2], 2);
}, [[X - 1, Y, Z - 3]]);
await frames(3);
check('farmland trampled under ripe wheat is no harvest', trampled && JSON.stringify(await earned()) === ids0 && await barn() === 1, await barn());

// ---------- kills ----------
const killed = await page.evaluate(([X, Y, Z]) => {
  const { entities, player } = window.game;
  const m = entities.spawnMob('buck', X + 3.5, Y + 0.01, Z - 3.5);
  if (!m) return 'no buck';
  for (let i = 0; i < 50 && entities.mobs.includes(m); i++) entities.hurtMob(m, 2, player.pos);
  return entities.mobs.includes(m) ? 'alive' : 'dead';
}, [X, Y, Z]);
check('a Bramblebuck the player kills earns Venison Tonight', killed === 'dead' && await has('venison_tonight'), killed);
ids0 = JSON.stringify(await earned());
const hollow = await page.evaluate(([X, Y, Z]) => {
  const { entities } = window.game;
  const m = entities.spawnMob('hollow', X + 3.5, Y + 0.01, Z + 3.5);
  if (!m) return false;
  entities.killMob(m);
  return true;
}, [X, Y, Z]);
check('a Hollow removed by killMob earns nothing', hollow && JSON.stringify(await earned()) === ids0 && !(await has('stand_your_ground')));

// ---------- depth ----------
// A shaft from the platform down to a stone floor at 94: standing at 95 is half way down to bedrock.
const S = [X + 4, Z + 4];
await page.evaluate(([S, Y, ids]) => {
  const { world } = window.game;
  for (let y = 95; y < Y + 6; y++) world.setBlock(S[0], y, S[1], ids.AIR);
  world.setBlock(S[0], 94, S[1], ids.STONE);
}, [S, Y, ids]);
// Falling: held in the air at that height (not on the ground) for more than a second.
await page.evaluate((S) => {
  const p = window.game.player;
  const update = p.update;
  p.update = function (...a) { update.apply(this, a); this.pos = [S[0] + 0.5, 95.5, S[1] + 0.5]; this.vel = [0, -5, 0]; this.onGround = false; };
  window.unwrapFall = () => { p.update = update; };
}, S);
// Game time: a frame counts at most 0.05 s, so 30 frames and 1.3 s are at least 1.2 s of play however slow the page.
const playFor = () => Promise.all([frames(30), wait(1300)]);
await playFor();
check('falling at that height earns nothing', !(await has('below_the_roots')));
await page.evaluate((S) => {
  window.unwrapFall();
  const p = window.game.player;
  p.pos = [S[0] + 0.5, 95.01, S[1] + 0.5]; p.vel = [0, 0, 0];
}, S);
await playFor();
check('standing on the ground at 95 earns Below the Roots', await has('below_the_roots'),
  await page.evaluate(() => `${window.game.player.pos[1].toFixed(2)} ${window.game.player.onGround}`));
await page.evaluate(([X, Y, Z]) => { const p = window.game.player; p.pos = [X + 0.5, Y + 0.01, Z + 0.5]; p.vel = [0, 0, 0]; }, [X, Y, Z]);
await frames(5);

// ---------- save and reload ----------
const beforeReload = { ids: (await earned()).sort(), stone: (await progress()).stone_on_stone };
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await frames(10);
const afterReload = { ids: (await earned()).sort(), stone: (await progress()).stone_on_stone };
check('after a reload the same achievements are earned and Stone on Stone\'s progress is kept',
  JSON.stringify(afterReload) === JSON.stringify(beforeReload) && beforeReload.stone > 0, `${JSON.stringify(beforeReload)} / ${JSON.stringify(afterReload)}`);
t = await toast();
check('no toast is shown on load', !t.shown && t.queue === 0, JSON.stringify(t));

// ---------- the record heals ----------
const KEY = 'blockhaven-achievements-v1';
const recordHolds = () => page.evaluate((name) => {
  const rec = window.game.achievements.record();
  const ids = [...window.game.achievements.tracker.earned.keys()];
  return ids.length > 0 && ids.every((id) => Object.hasOwn(rec, id) && rec[id].world === name);
}, name);
await page.evaluate((KEY) => localStorage.removeItem(KEY), KEY);
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
check('a lost record holds every id this world earned again, with its name', await recordHolds());
const e0 = errors.length;
await page.evaluate((KEY) => localStorage.setItem(KEY, '{oops'), KEY);
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
check('a damaged record is healed the same way, with no error', await recordHolds() && errors.length === e0, errors.slice(e0).join(' | '));
const w0 = logs.length;
const failing = await page.evaluate(async ([KEY, ids]) => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (k === KEY) throw new Error('quota'); return set.call(this, k, v); };
  const g = window.game;
  g.achievements.track('craft', { id: ids.PICK_IRON, count: 1 });
  await new Promise((r) => setTimeout(r, 100));
  Storage.prototype.setItem = set;
  const el = document.getElementById('ach-toast');
  return { earned: g.achievements.tracker.has('iron_resolve'), toast: !el.hidden && el.querySelector('b').textContent };
}, [KEY, ids]);
const warns = logs.slice(w0).filter((l) => l.type === 'warning' && l.text.includes('Could not save achievements'));
check('a record that cannot be written: the unlock still shows and is earned, one warning, no error',
  failing.earned && failing.toast === 'Iron Resolve' && warns.length === 1 && errors.length === e0, JSON.stringify({ failing, warns: warns.length }));

// ---------- an older world ----------
// A save as snapshot 5 wrote it (no achievements field): Coal and an Iron Pickaxe carried, an iron
// helmet worn. Built the way farming.mjs builds its snapshot 4 save.
await page.goto(g.base + '?seed=e2e-ach-s5&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await page.evaluate(() => document.getElementById('save-quit').click());
await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
const s5 = await page.evaluate(async (ids) => {
  const worlds = await import('/src/worlds.js');
  const id = worlds.currentWorldId();
  const save = worlds.readSave(id);
  delete save.achievements;
  save.inv = new Array(36).fill(null);
  save.inv[0] = { id: ids.COAL, count: 5 };
  save.inv[1] = { id: ids.PICK_IRON, count: 1, dur: 250 };
  save.armor = [{ id: ids.HELMET_IRON, count: 1, dur: 165 }, null, null, null];
  save.seen = [ids.COAL, ids.PICK_IRON, ids.HELMET_IRON];
  worlds.writeSave(id, save);
  return Object.keys(save);
}, ids);
const e5 = errors.length;
await page.goto(g.base + '?seed=e2e-ach-s5&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const older = await page.evaluate(() => {
  const t = window.game.achievements.tracker;
  return { black: t.has('black_seam'), skin: t.has('second_skin'), iron: t.has('iron_resolve') };
});
check('a snapshot 5 save opens with no errors and earns Black Seam and Second Skin on load, not Iron Resolve',
  !s5.includes('achievements') && older.black && older.skin && !older.iron && errors.length === e5, JSON.stringify({ older, errors: errors.slice(e5, e5 + 3) }));

check('no errors logged', errors.length === 0, errors.join(' | '));
await g.close();
summary();

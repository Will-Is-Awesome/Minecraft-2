// Achievements earned in a world, played through the page: an unlock shows a toast with a sound
// and goes into the installation's record; several at once queue; Creative earns nothing (and
// keeps what was earned); smelting counts on taking the output; harvests are ripe crops broken by
// hand; kills are the player's own; depth counts on the ground; progress survives a reload; the
// record heals when it is lost, damaged or cannot be written; an older world's items count.
// The Achievements screens: the pause menu's (this world, J to open and resume, the earned-elsewhere
// tag) and the title screen's (the installation's record, kept when a world is deleted).
// A mod's own achievements (API 1.3): listed under Mods on both screens, granted by the mod only in
// Survival, and kept by a world that is opened again without the mod.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startGame, check, summary, shot as shotOf, SHOTS } from './lib.mjs';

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

// ---------- the Achievements panel in the pause menu ----------
// What a panel shows: the count line, the group headings and each row's class, name, text and tag.
const readPanel = (sel) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  const rows = [...root.querySelectorAll('.ach-row')];
  const info = (r) => r && {
    cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent, text: r.querySelector('.ach-text').textContent,
    tag: r.querySelector('.ach-tag')?.textContent || '', badge: !!r.querySelector('i.ach-badge'),
  };
  const byId = {};
  for (const r of rows) byId[r.dataset.id] = info(r);
  return {
    count: root.querySelector('.ach-count')?.textContent, h3: [...root.querySelectorAll('h3')].map((h) => h.textContent),
    rows: rows.length, byId, hidden: rows.filter((r) => r.classList.contains('hidden')).map(info),
  };
}, sel);
const panelShown = () => page.evaluate(() => !document.getElementById('menu').hidden && !document.getElementById('ach-panel').hidden
  && document.getElementById('main-panel').hidden && window.game.state === 'menu');
const waitPanel = () => page.waitForFunction(() => !document.getElementById('menu').hidden && !document.getElementById('ach-panel').hidden
  && window.game.state === 'menu', null, { timeout: 10000 }).then(() => true, () => false);
// Pointer lock is asked for by wrapping requestPointerLock, as the inventory tests check it.
await page.evaluate(() => {
  const c = document.getElementById('game');
  const req = c.requestPointerLock.bind(c);
  window.lockAsks = 0;
  c.requestPointerLock = (...a) => { window.lockAsks++; return req(...a); };
});
// `asks`: the count of pointer-lock requests read before the key press that should lead back to play.
const lockAsks = () => page.evaluate(() => window.lockAsks);
const backToPlay = async (asks) => {
  const playing = await page.waitForFunction(() => window.game.state === 'playing' && document.getElementById('menu').hidden, null, { timeout: 5000 })
    .then(() => true, () => false);
  return { playing, asked: await lockAsks() > asks };
};
const groupTitles = await page.evaluate(async () => (await import('/src/achievements.js')).GROUPS.map(([, t]) => t));
await page.keyboard.press('KeyJ');
check('J while playing opens the pause menu on the Achievements panel', await waitPanel() && await panelShown());
let pv = await readPanel('#ach-screen');
check('the count reads "1 of 50 in this world"', pv.count === '1 of 50 in this world', pv.count);
check('six group headings in the order of GROUPS and 50 rows', JSON.stringify(pv.h3) === JSON.stringify(groupTitles) && pv.rows === 50, `${pv.h3.join(' | ')} / ${pv.rows}`);
check('First Timber is earned: "Earned · " and a date, with a badge', pv.byId.first_timber?.cls === 'ach-row earned'
  && /^Earned · \S/.test(pv.byId.first_timber.text) && pv.byId.first_timber.badge, JSON.stringify(pv.byId.first_timber));
check('Small Flame is locked and shows its hint', pv.byId.small_flame?.cls === 'ach-row locked' && pv.byId.small_flame.text === 'Place a torch.'
  && pv.byId.small_flame.tag === '', JSON.stringify(pv.byId.small_flame));
check('the three hidden rows show ??? and "Hidden until earned"', pv.hidden.length === 3
  && pv.hidden.every((r) => r.name === '???' && r.text === 'Hidden until earned'), JSON.stringify(pv.hidden));
// Screenshots: 1280×720 at UI 100% scrolled to the end, and about 800×500 at 150%.
if (SHOTS) {
  const look = async (w, h, ui, name, scroll) => {
    await page.setViewportSize({ width: w, height: h });
    await wait(300);
    const fit = await page.evaluate(([ui, scroll]) => {
      document.documentElement.style.setProperty('--ui', String(ui));
      const s = document.getElementById('ach-screen');
      s.scrollTop = scroll ? s.scrollHeight : 0;
      const p = document.getElementById('ach-panel').getBoundingClientRect();
      const wide = [...s.querySelectorAll('.ach-row')].filter((r) => r.scrollWidth > r.clientWidth + 1).length;
      return { scrolls: s.scrollHeight > s.clientHeight, top: Math.round(s.scrollTop), wide, panel: [Math.round(p.width), Math.round(p.height)] };
    }, [ui, scroll]);
    await frames(2);
    await shotOf(page, name, ` ${JSON.stringify(fit)}`);
  };
  await look(1280, 720, 1, 'ach-world-1280-100.png', false);
  await look(1280, 720, 1, 'ach-world-1280-100-scrolled.png', true);
  await look(800, 500, 1, 'ach-world-800-100.png', true);
  await look(800, 500, 1.5, 'ach-world-800-150.png', true);
  await look(1280, 720, 1.5, 'ach-world-1280-150.png', false);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.evaluate(() => { document.documentElement.style.setProperty('--ui', '1'); });
  await wait(300);
}
const asksBefore = await lockAsks();
await page.keyboard.press('KeyJ');
let back = await backToPlay(asksBefore);
check('J again hides the panel and goes back to play (or asks for pointer lock)', (back.playing || back.asked)
  && await page.evaluate(() => document.getElementById('ach-panel').hidden || document.getElementById('menu').hidden), JSON.stringify(back));
if (!back.playing) await play();

// The pause menu's button, Back and Escape.
await page.evaluate(() => document.exitPointerLock());
await page.waitForFunction(() => window.game.state === 'menu' && !document.getElementById('menu').hidden, null, { timeout: 10000 });
const order = await page.evaluate(() => [...document.querySelectorAll('#main-panel button')].map((b) => b.id));
check('the pause menu has Achievements between Settings and Save and quit',
  order.indexOf('open-achievements') === order.indexOf('open-settings') + 1 && order.indexOf('save-quit') === order.indexOf('open-achievements') + 1, order.join());
await page.click('#open-achievements');
check('the Achievements button opens the same panel', await panelShown() && (await readPanel('#ach-screen')).count === '1 of 50 in this world');
await page.click('#ach-panel .back');
check('Back returns to the main panel', await page.evaluate(() => !document.getElementById('main-panel').hidden && document.getElementById('ach-panel').hidden));
await page.click('#open-achievements');
await page.keyboard.press('Escape');
check('Escape on the panel returns to the main panel', await page.evaluate(() => !document.getElementById('main-panel').hidden
  && document.getElementById('ach-panel').hidden && window.game.state === 'menu'));
// Rebinding: J pressed while capturing a key for Achievements binds it and opens nothing.
const capture = async (code) => {
  await page.evaluate(() => {
    [...document.querySelectorAll('#settings-screen .tab')].find((t) => t.textContent === 'Controls')?.click();
    const row = [...document.querySelectorAll('#settings-screen .keyrow')].find((r) => r.firstChild.textContent === 'Achievements');
    row.querySelector('.keybind').click();
  });
  await page.keyboard.press(code);
  await wait(200);
  return page.evaluate(() => ({
    key: window.game.settings.keys.achievements,
    label: [...document.querySelectorAll('#settings-screen .keyrow')].find((r) => r.firstChild.textContent === 'Achievements')?.lastChild.textContent,
    settings: !document.getElementById('settings-panel').hidden, panel: !document.getElementById('ach-panel').hidden,
  }));
};
await page.click('#open-settings');
let cap = await capture('KeyK');
check('Settings: Achievements rebinds to K', cap.key === 'KeyK' && cap.label === 'K' && cap.settings && !cap.panel, JSON.stringify(cap));
check('the controls list follows it', await page.evaluate(() => [...document.querySelectorAll('#controls-help div')].some((d) => d.textContent === 'K achievements')));
await page.click('#settings-panel .back');
await play();
await page.keyboard.press('KeyJ');
await frames(3);
check('J no longer opens the panel', await page.evaluate(() => window.game.state === 'playing' && document.getElementById('ach-panel').hidden));
await page.keyboard.press('KeyK');
check('K does', await waitPanel());
await page.keyboard.press('Escape');
await page.click('#open-settings');
cap = await capture('KeyJ');
check('capturing J for Achievements binds it and does not open the panel', cap.key === 'KeyJ' && cap.settings && !cap.panel, JSON.stringify(cap));
await page.click('#settings-panel .back');
// J on the pause menu's main panel opens the Achievements panel; while a key is being captured it does nothing.
await page.keyboard.press('KeyJ');
check('J on the pause menu\'s main panel opens the Achievements panel', await waitPanel() && await panelShown());
await page.keyboard.press('Escape');
// A capture started in Settings stays on after Back: J then goes to the capture, not the panel.
await page.click('#open-settings');
await page.evaluate(() => {
  [...document.querySelectorAll('#settings-screen .tab')].find((t) => t.textContent === 'Controls')?.click();
  const row = [...document.querySelectorAll('#settings-screen .keyrow')].find((r) => r.firstChild.textContent === 'Achievements');
  row.querySelector('.keybind').click();
});
await page.click('#settings-panel .back');
await page.keyboard.press('KeyJ');
await wait(200);
const whileCapturing = await page.evaluate(() => ({
  panel: !document.getElementById('ach-panel').hidden, main: !document.getElementById('main-panel').hidden, key: window.game.settings.keys.achievements,
}));
check('J while a key is being captured does not open the panel', !whileCapturing.panel && whileCapturing.main && whileCapturing.key === 'KeyJ',
  JSON.stringify(whileCapturing));
await play();

// ---------- craft a Crafting Table from the book ----------
await page.evaluate((ids) => { window.game.inv.slots[0] = { id: ids.PLANKS, count: 4 }; }, ids);
await openInv();
await page.click(`#recipes .recipe[data-out="${ids.CRAFTING_TABLE}"]`);
// Every world save written during the click, as the game wrote it.
await page.evaluate(() => {
  window.savesSeen = [];
  window.realSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (k.startsWith('blockhaven-world2:')) window.savesSeen.push(JSON.parse(v));
    return window.realSetItem.call(this, k, v);
  };
});
let unlockSaves;
try {
  await page.click('#craft-out .slot');
  unlockSaves = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 50));
    return window.savesSeen.map((s) => ({ cursor: s.cursor || null, grid: (s.grid || []).filter(Boolean).length }));
  });
} finally {
  await page.evaluate(() => { Storage.prototype.setItem = window.realSetItem; });
}
await shotOf(page, 'achievement-toast-inventory.png');
check('crafting a Crafting Table earns A Place to Work', await has('place_to_work'));
check('the save that unlock writes holds the crafted table on the cursor', unlockSaves.length >= 1
  && unlockSaves.every((s) => s.cursor && s.cursor.id === ids.CRAFTING_TABLE), JSON.stringify(unlockSaves));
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
// What the page saw, all timed in the page (nothing is counted from Node):
// - each toast: its name, when nextToast put it up (`at`, taken as nextToast is entered, so its own
//   work, the chime and the restyle, does not count) and when a frame first drew it (`drawn`, the
//   first animation frame after it went up);
// - whether each brought a fresh slide-in animation, read from the element as the toast appears and
//   not from animationstart events (on a slow renderer an animation can be cancelled before it starts);
// - when the toast hid, the longest gap between frames, and how late a probe timer on the page ran.
await page.evaluate(() => {
  const el = document.getElementById('ach-toast');
  const log = window.toastLog = { shows: [], hid: 0, slides: 0, starts: 0, gap: 0, timerLate: 0 };
  const seen = new Set();
  const ui = window.game.ui;
  let calledAt = 0;
  const next = ui.nextToast;
  ui.nextToast = function (...args) { calledAt = performance.now(); return next.apply(this, args); };
  log.unwrap = () => { delete ui.nextToast; };
  let name = null;
  const look = () => {
    const now = calledAt;
    if (el.hidden) { if (!log.hid && log.shows.length) log.hid = now; name = null; return; }
    const n = el.querySelector('b').textContent;
    if (n !== name) {
      name = n;
      const show = { name: n, at: now, drawn: 0 };
      log.shows.push(show);
      requestAnimationFrame(() => { show.drawn = performance.now(); });
      const a = el.getAnimations()[0];
      if (a && !seen.has(a) && (a.pending || a.currentTime < 50)) { seen.add(a); log.slides++; }
    }
  };
  log.observer = new MutationObserver(look);
  log.observer.observe(el, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true });
  el.addEventListener('animationstart', () => { log.starts++; });
  let last = performance.now();
  const tick = (t) => { log.gap = Math.max(log.gap, t - last); last = t; if (!log.hid) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  // A probe timer every 50 ms: how late any timer on this page runs (frames are not the only tasks
  // a timer can wait behind, so the longest frame alone does not bound it).
  const probe = (due) => setTimeout(() => {
    const now = performance.now();
    log.timerLate = Math.max(log.timerLate, now - due);
    if (!log.hid) probe(now + 50);
  }, 50);
  probe(performance.now() + 50);
});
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
// Each toast is on screen for its full time from the frame that first drew it: 1.2 s while more
// wait, 3 s for the last. It must not go sooner (2 ms for rounding). It may go later only by what
// the page itself delays: a frame in progress when its timer is due, plus that timer's own lateness
// (the worst the probe saw), plus 50 ms; both can happen to the same toast, so they are added.
await page.waitForFunction(() => window.toastLog.hid > 0 && window.game.ui.toastQueue.length === 0, null, { timeout: 60000, polling: 100 });
const tl = await page.evaluate(() => {
  const l = window.toastLog;
  l.observer.disconnect();
  l.unwrap();
  return { shows: l.shows, hid: l.hid, slides: l.slides, starts: l.starts, gap: l.gap, timerLate: l.timerLate };
});
t = await toast();
const six = ['small_flame', 'first_fire', 'somewhere_to_keep_it', 'tool_in_hand', 'turned_earth', 'daily_loaf'];
const names = ['Small Flame', 'First Fire', 'Somewhere to Keep It', 'Tool in Hand', 'Turned Earth', 'Daily Loaf'];
const slack = tl.gap + tl.timerLate + 50;
const slow = `longest frame ${Math.round(tl.gap)} ms, latest probe timer ${Math.round(tl.timerLate)} ms, slack ${Math.round(slack)} ms`;
// On screen: from the frame that drew each toast to the moment the next replaced it (or it hid).
const ends = [...tl.shows.slice(1).map((s) => s.at), tl.hid];
const onScreen = tl.shows.map((s, i) => Math.round(ends[i] - s.drawn));
const full = tl.shows.map((s, i) => (i < tl.shows.length - 1 ? 1200 : 3000));
const drawnAfter = tl.shows.map((s) => Math.round(s.drawn - s.at));
check('the six toasts show in order', JSON.stringify(tl.shows.map((s) => s.name)) === JSON.stringify(names), tl.shows.map((s) => s.name).join(', '));
check('each is drawn and stays its full time (1.2 s, the last 3 s) before it is replaced or hides',
  tl.shows.every((s) => s.drawn > 0) && onScreen.every((v, i) => v >= full[i] - 2), `on screen ${onScreen.join(',')} ms, drawn ${drawnAfter.join(',')} ms after going up`);
check('and no longer than its full time plus what the page itself delays',
  onScreen.every((v, i) => v <= full[i] + slack), `on screen ${onScreen.join(',')} ms, ${slow}`);
check('the last one hides and the queue is empty', tl.hid > 0 && !t.shown && t.queue === 0, JSON.stringify(t));
check('each toast slides in: a fresh animation, from its start, each time', tl.slides === 6, `${tl.slides} fresh, ${tl.starts} animationstart events`);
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
// 400 steps of movement, half a block at a time (back and forth, so the player stays near), reported
// to the engine as the game reports each frame's step.
await page.evaluate(() => {
  const g = window.game, p = g.player;
  for (let i = 0; i < 400; i++) {
    const from = [...p.pos];
    p.pos[0] += i % 2 ? -0.5 : 0.5;
    g.engine.act('local', { t: 'move', dt: 0.05, from, pos: p.pos, moved: 0.5, landedFall: 0 });
  }
  window.unwrapMove = () => {};
});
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
  try {
    g.achievements.track('craft', { id: ids.PICK_IRON, count: 1 });
    await new Promise((r) => setTimeout(r, 100));
  } finally {
    Storage.prototype.setItem = set;
  }
  const el = document.getElementById('ach-toast');
  return { earned: g.achievements.tracker.has('iron_resolve'), toast: !el.hidden && el.querySelector('b').textContent };
}, [KEY, ids]);
const warns = logs.slice(w0).filter((l) => l.type === 'warning' && l.text.includes('Could not save achievements'));
check('a record that cannot be written: the unlock still shows and is earned, one warning, no error',
  failing.earned && failing.toast === 'Iron Resolve' && warns.length === 1 && errors.length === e0, JSON.stringify({ failing, warns: warns.length }));

// ---------- a failed save ----------
// The record follows the world save: an unlock whose save fails is not in the record, and is
// lost with the page as the world's save is.
await page.goto(g.base + '?seed=e2e-ach-failsave&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const failName = await worldName();
// A log two blocks from the player, broken as the player breaks it.
const breakLog = (ids) => page.evaluate((ids) => {
  const { world, player } = window.game;
  const p = [Math.floor(player.pos[0]) + 2, Math.floor(player.pos[1]) + 1, Math.floor(player.pos[2])];
  world.setBlock(...p, ids.LOG);
  window.game.breakBlock({ hit: p, id: ids.LOG, normal: [0, 1, 0] });
}, ids);
// Left in place: the reload below drops it (and the save on unload fails too).
await page.evaluate((KEY) => {
  localStorage.removeItem(KEY);
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('blockhaven-world2:')) throw new Error('quota'); return set.call(this, k, v); };
}, KEY);
await breakLog(ids);
const failed = await page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 100));
  const el = document.getElementById('ach-toast');
  return {
    toast: !el.hidden && el.querySelector('b').textContent, earned: window.game.achievements.tracker.has('first_timber'),
    warn: document.getElementById('save-note').classList.contains('warn'), record: window.game.achievements.record().first_timber,
  };
});
check('a failed save: the toast shows, the tracker has First Timber, the save note warns, the record lacks it',
  failed.toast === 'First Timber' && failed.earned && failed.warn && failed.record === undefined, JSON.stringify(failed));
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const afterFail = await page.evaluate(() => {
  document.getElementById('menu').hidden = false;
  document.getElementById('open-achievements').click();
  const r = document.querySelector('#ach-screen .ach-row[data-id="first_timber"]');
  const out = { earned: window.game.achievements.tracker.has('first_timber'), cls: r?.className, tag: r?.querySelector('.ach-tag')?.textContent || '' };
  document.querySelector('#ach-panel .back').click();
  return out;
});
check('after a reload the unlock is gone: not earned, its row locked with no "earned elsewhere" tag',
  !afterFail.earned && afterFail.cls === 'ach-row locked' && afterFail.tag === '', JSON.stringify(afterFail));
const relogged = await page.evaluate(async (ids) => {
  const { world, player } = window.game;
  const p = [Math.floor(player.pos[0]) + 2, Math.floor(player.pos[1]) + 1, Math.floor(player.pos[2])];
  world.setBlock(...p, ids.LOG);
  window.game.breakBlock({ hit: p, id: ids.LOG, normal: [0, 1, 0] });
  await Promise.resolve();
  return window.game.achievements.record().first_timber?.world;
}, ids);
check('breaking a log again puts it in the record with this world\'s name', relogged === failName, `${relogged} / ${failName}`);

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

// ---------- worlds from snapshots 1 to 5 ----------
// Each save is built the way crafting.mjs (snapshot 3) and farming.mjs (snapshot 4) build theirs:
// play a world, save and quit, then strip the save to the fields that snapshot wrote. Snapshot 5
// has no achievements field; 4 also lacks armor and growth; 3 also lacks tiles, seen, grid and
// cursor; 2 is the same as 3; 1 is that too, with a world list entry of { type: 'standard' }.
const OLD = {
  5: ['achievements'],
  4: ['achievements', 'armor', 'growth', 'spill'],
  3: ['achievements', 'armor', 'growth', 'spill', 'tiles', 'seen', 'grid', 'cursor'],
  2: ['achievements', 'armor', 'growth', 'spill', 'tiles', 'seen', 'grid', 'cursor'],
  1: ['achievements', 'armor', 'growth', 'spill', 'tiles', 'seen', 'grid', 'cursor'],
};
const openWorld = async (q) => {
  await page.goto(g.base + q);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
};
const saveAndQuit = async () => {
  await page.evaluate(() => document.getElementById('save-quit').click());
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
};
for (const snap of [1, 2, 3, 4, 5]) {
  const q = `?seed=e2e-ach-old${snap}&mode=survival`;
  await openWorld(q);
  await saveAndQuit();
  const keys = await page.evaluate(async ([drop, snap, ids]) => {
    const worlds = await import('/src/worlds.js');
    const id = worlds.currentWorldId();
    const save = worlds.readSave(id);
    for (const k of drop) delete save[k];
    save.inv = new Array(36).fill(null);
    save.inv[0] = { id: ids.PLANKS, count: 8 };
    if (snap === 4) {
      save.seen = [ids.PLANKS];
      save.grid = [{ id: ids.PLANKS, count: 1 }, null, null, null];
      save.cursor = { id: ids.COAL, count: 2 };
    }
    if (snap === 1) worlds.updateWorld(id, { gen: { type: 'standard' } });
    worlds.writeSave(id, save);
    return Object.keys(worlds.readSave(id)).sort();
  }, [OLD[snap], snap, ids]);
  const e0 = errors.length;
  await openWorld(q);
  const first = await page.evaluate(() => ({ earned: [...window.game.achievements.tracker.earned.keys()], survival: window.game.player.mode === 'survival' }));
  await saveAndQuit();
  const saved = await page.evaluate(async () => {
    const worlds = await import('/src/worlds.js');
    const a = worlds.readSave(worlds.currentWorldId()).achievements;
    return a && typeof a === 'object' && a.earned && typeof a.earned === 'object' && a.progress && typeof a.progress === 'object';
  });
  await openWorld(q);
  const again = await page.evaluate(() => window.game.ready && window.game.player.mode === 'survival');
  check(`a snapshot ${snap} save opens with no errors, saves with an achievements field and opens again`,
    OLD[snap].every((k) => !keys.includes(k)) && first.survival && saved && again && errors.length === e0,
    JSON.stringify({ keys: keys.join(','), first, saved, errors: errors.slice(e0, e0 + 3) }));
}

check('no errors logged', errors.length === 0, errors.join(' | '));
await g.close();

// ---------- the title screen's Achievements: the installation's record ----------
// The record holds Small Flame from a world called Other and a row of a mod that is gone.
const AT = Date.UTC(2026, 10, 3, 12);
const SEED = { version: 1, earned: { small_flame: { world: 'Other', at: AT }, 'gone_mod:thing': { world: 'Other', at: AT } } };
const T = await startGame({ query: '', title: true, init: `try { if (!sessionStorage.getItem('seeded')) {
  localStorage.setItem('blockhaven-achievements-v1', ${JSON.stringify(JSON.stringify(SEED))}); sessionStorage.setItem('seeded', '1'); } } catch {}` });
{
  const page = T.page;
  const titleOrder = await page.evaluate(() => [...document.querySelectorAll('#t-main .title-buttons button')].map((b) => b.id));
  check('the title has Achievements between Singleplayer and Settings',
    // Multiplayer (2.6) sits beside Singleplayer.
    titleOrder.indexOf('t-multi') === titleOrder.indexOf('t-single') + 1
    && titleOrder.indexOf('t-achievements') === titleOrder.indexOf('t-multi') + 1 && titleOrder.indexOf('t-open-settings') === titleOrder.indexOf('t-achievements') + 1, titleOrder.join());
  const readT = () => page.evaluate(() => {
    const root = document.getElementById('t-ach-screen');
    const row = (id) => { const r = root.querySelector(`.ach-row[data-id="${id}"]`); return r && { cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent, text: r.querySelector('.ach-text').textContent, tag: r.querySelector('.ach-tag')?.textContent || '' }; };
    return { shown: !document.getElementById('t-ach').hidden && document.getElementById('t-main').hidden, count: root.querySelector('.ach-count')?.textContent,
      rows: root.querySelectorAll('.ach-row').length, flame: row('small_flame'), timber: row('first_timber'), gone: row('gone_mod:thing'),
      h3: [...root.querySelectorAll('h3')].map((h) => h.textContent), stray: root.querySelectorAll('b:not(.ach-name)').length };
  });
  await page.click('#t-achievements');
  let tv = await readT();
  check('the title panel opens and counts "1 of 50" (the gone mod\'s row is not counted)', tv.shown && tv.count === '1 of 50' && tv.rows === 50 && !tv.gone && tv.h3.length === 6, JSON.stringify({ ...tv, flame: undefined }));
  check('the earned row reads "Earned in Other · " and a date', tv.flame?.cls === 'ach-row earned' && /^Earned in Other · .*2026/.test(tv.flame.text), JSON.stringify(tv.flame));
  check('an unearned row is locked with its hint', tv.timber?.cls === 'ach-row locked' && tv.timber.text === 'Break a log.', JSON.stringify(tv.timber));
  if (SHOTS) {
    for (const [w, h, ui, name] of [[1280, 720, 1, 'ach-title-1280-100.png'], [800, 500, 1.5, 'ach-title-800-150.png'], [800, 500, 1, 'ach-title-800-100.png']]) {
      await page.setViewportSize({ width: w, height: h });
      await wait(300);
      const fit = await page.evaluate((ui) => {
        document.documentElement.style.setProperty('--ui', String(ui));
        const s = document.getElementById('t-ach-screen');
        s.scrollTop = 120;
        const wide = [...s.querySelectorAll('.ach-row')].filter((r) => r.scrollWidth > r.clientWidth + 1).length;
        return { scrolls: s.scrollHeight > s.clientHeight, wide };
      }, ui);
      await shotOf(page, name, ` ${JSON.stringify(fit)}`);
    }
    await page.setViewportSize({ width: 960, height: 600 });
  }
  await page.click('#t-ach .back');
  check('Back returns to the title', await page.evaluate(() => !document.getElementById('t-main').hidden && document.getElementById('t-ach').hidden));
  await page.click('#t-achievements');
  await page.keyboard.press('Escape');
  check('Escape returns to the title too', await page.evaluate(() => !document.getElementById('t-main').hidden && document.getElementById('t-ach').hidden));

  // A world name is the player's own text: shown as text, never as markup.
  await page.evaluate((AT) => localStorage.setItem('blockhaven-achievements-v1', JSON.stringify({ version: 1, earned: { first_timber: { world: '<b>x</b>', at: AT } } })), AT);
  await page.click('#t-achievements');
  tv = await readT();
  check('a world named <b>x</b> is shown as text', tv.timber?.text.startsWith('Earned in <b>x</b> · ') && tv.stray === 0, JSON.stringify({ timber: tv.timber, stray: tv.stray }));
  await page.click('#t-ach .back');

  // Earned elsewhere: in a world, what the record holds from Other is tagged, hidden rows by their name.
  await page.evaluate(([SEED, AT]) => {
    SEED.earned.feet_on_a_cloud = { world: 'Other', at: AT };
    localStorage.setItem('blockhaven-achievements-v1', JSON.stringify(SEED));
  }, [SEED, AT]);
  await page.goto(T.base + '?seed=e2e-ach-elsewhere&mode=survival');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  await page.click('#open-achievements');
  const ev = await page.evaluate(() => {
    const row = (id) => { const r = document.querySelector(`#ach-screen .ach-row[data-id="${id}"]`); return r && { cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent, text: r.querySelector('.ach-text').textContent, tag: r.querySelector('.ach-tag')?.textContent || '' }; };
    return { count: document.querySelector('#ach-screen .ach-count').textContent, flame: row('small_flame'), cloud: row('feet_on_a_cloud') };
  });
  check('in another world Small Flame is locked, tagged "earned elsewhere", and not counted', ev.flame?.cls === 'ach-row locked' && ev.flame.tag === 'earned elsewhere'
    && ev.flame.text === 'Place a torch.' && ev.count === '0 of 50 in this world', JSON.stringify(ev));
  check('a hidden row in the record shows its real name with the tag', ev.cloud?.cls === 'ach-row locked' && ev.cloud.name === 'Feet on a Cloud' && ev.cloud.tag === 'earned elsewhere', JSON.stringify(ev.cloud));
  if (SHOTS) { await page.evaluate(() => { document.getElementById('ach-screen').scrollTop = 0; }); await shotOf(page, 'ach-world-elsewhere.png'); }

  // Deleting a world keeps the record.
  await page.evaluate((SEED) => { delete SEED.earned.feet_on_a_cloud; localStorage.setItem('blockhaven-achievements-v1', JSON.stringify(SEED)); }, SEED);
  await page.click('#ach-panel .back');
  await page.click('#save-quit');
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.click('#t-single');
  await page.click('#open-newworld');
  await page.fill('#nw-name', 'Keepsake Vale');
  await page.click('#create-world');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  const got = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    window.game.achievements.track('break', { id: B.LOG });
    await Promise.resolve();
    return window.game.achievements.tracker.has('first_timber') && window.game.achievements.record().first_timber?.world;
  });
  check('a world made on the title screen earns First Timber in its name', got === 'Keepsake Vale', got);
  await page.click('#save-quit');
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.click('#t-single');
  const deleted = await page.evaluate(() => {
    const row = [...document.querySelectorAll('#world-list .world-row')].find((r) => r.querySelector('.world-title')?.textContent === 'Keepsake Vale');
    if (!row) return 'no row';
    row.querySelector('.world-actions .danger').click();
    row.querySelector('.world-confirm .danger').click();
    return [...document.querySelectorAll('#world-list .world-title')].some((t) => t.textContent === 'Keepsake Vale') ? 'still there' : 'deleted';
  });
  await page.click('#t-worlds .back');
  await page.click('#t-achievements');
  tv = await readT();
  check('after the world is deleted the title panel still reads "Earned in Keepsake Vale"', deleted === 'deleted'
    && tv.timber?.cls === 'ach-row earned' && tv.timber.text.startsWith('Earned in Keepsake Vale · ') && tv.count === '2 of 50', JSON.stringify({ deleted, timber: tv.timber, count: tv.count }));
  check('no errors logged on the title screen part', T.errors.length === 0, T.errors.join(' | '));
}
await T.close();

// ---------- a mod's own achievements (API 1.3, on player handles since 2.0) ----------
// A probe mod registers Pearl Diver and a hidden Baron (its name is markup, which must show as
// text) and hands grant and has out on window.__probe. The host is set by an init script unless
// localStorage has 'e2e-nomods', so the same world can be opened again without the mod.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-ach-probe-'));
  fs.mkdirSync(path.join(dir, 'probe'));
  fs.writeFileSync(path.join(dir, 'probe', 'main.js'), `export default function (api) {
  api.achievements.register('pearl', { name: 'Pearl Diver', hint: 'Smelt a pearl.' });
  api.achievements.register('baron', { name: '<b>Baron</b>', hint: 'Hold the high ground.', hidden: true });
  // 2.0: achievements belong to a player: the server side grants them on the player's handle.
  if (api.side === 'server') {
    const me = () => api.players.list()[0];
    window.__probe = { grant: (key) => me().achievements.grant(key), has: (key) => me().achievements.has(key) };
  }
}\n`);
  const hostInit = `(() => { if (localStorage.getItem('e2e-nomods')) return;
    window.blockhavenHost = { mods: [{ id: 'probe', name: 'Probe', version: '1.0.0', modApi: '^2.0.0', base: location.origin + '/_mods/probe/', entrypoints: { main: 'main.js' } }], playerName: 'Tester' }; })();`;
  const panelOf = (pg, sel) => pg.evaluate((sel) => {
    const root = document.querySelector(sel);
    const rows = [...root.querySelectorAll('.ach-row')];
    const byId = {};
    for (const r of rows) byId[r.dataset.id] = { cls: r.className, name: r.querySelector('.ach-name').firstChild.textContent, text: r.querySelector('.ach-text').textContent };
    return { count: root.querySelector('.ach-count')?.textContent, h3: [...root.querySelectorAll('h3')].map((h) => h.textContent), rows: rows.length, byId,
      stray: root.querySelectorAll('b:not(.ach-name)').length };
  }, sel);
  const worldPanel = async (pg) => {
    await pg.evaluate(() => { document.getElementById('menu').hidden = false; document.getElementById('open-achievements').click(); });
    const v = await panelOf(pg, '#ach-screen');
    await pg.evaluate(() => document.querySelector('#ach-panel .back').click());
    return v;
  };
  const titlePanel = async (pg) => {
    await pg.click('#t-achievements');
    const v = await panelOf(pg, '#t-ach-screen');
    await pg.click('#t-ach .back');
    return v;
  };

  const Q = '?seed=e2e-ach-mods&mode=survival';
  const P = await startGame({ query: Q, modsDir: dir, init: hostInit });
  try {
    const pg = P.page;
    const loaded = await pg.evaluate(async () => (await import('/src/modding.js')).loadedMods.map((m) => [m.id, m.ok, m.error]));
    check('the probe mod loads', JSON.stringify(loaded) === JSON.stringify([['probe', true, null]]), JSON.stringify(loaded));
    await pg.evaluate(() => {
      const { audio } = window.game;
      window.sounds = [];
      const play = audio.play.bind(audio);
      audio.play = (name, opts) => { window.sounds.push(name); return play(name, opts); };
    });
    let v = await worldPanel(pg);
    check('in a Survival world the panel has a seventh heading "Mods", 52 rows and "0 of 52 in this world"',
      v.h3.length === 7 && v.h3[6] === 'Mods' && v.rows === 52 && v.count === '0 of 52 in this world', JSON.stringify({ h3: v.h3, rows: v.rows, count: v.count }));
    check('the mod\'s hidden row reads ???, its other row its name and hint', v.byId['probe:baron']?.name === '???' && v.byId['probe:baron'].cls === 'ach-row hidden'
      && v.byId['probe:pearl']?.name === 'Pearl Diver' && v.byId['probe:pearl'].text === 'Smelt a pearl.', JSON.stringify([v.byId['probe:baron'], v.byId['probe:pearl']]));

    const first = await pg.evaluate(async () => {
      const got = window.__probe.grant('pearl');
      const el = document.getElementById('ach-toast');
      const out = { got, toast: !el.hidden && el.querySelector('b').textContent, chimes: window.sounds.filter((n) => n === 'achievement').length };
      await new Promise((r) => setTimeout(r, 0));
      const worlds = await import('/src/worlds.js');
      out.world = worlds.getWorld(worlds.currentWorldId()).name;
      out.rec = window.game.achievements.record()['probe:pearl'] || null;
      return out;
    });
    check('__probe.grant("pearl") returns true, the toast reads "Pearl Diver" with the achievement sound', first.got === true && first.toast === 'Pearl Diver' && first.chimes === 1, JSON.stringify(first));
    check('the record has probe:pearl with the world\'s name', first.rec?.world === first.world && Number.isFinite(first.rec.at), JSON.stringify(first));
    const saved = await pg.evaluate(async () => {
      const worlds = await import('/src/worlds.js');
      return Object.keys(worlds.readSave(worlds.currentWorldId()).achievements.earned);
    });
    check('the world\'s save has probe:pearl', saved.includes('probe:pearl'), saved.join());
    v = await worldPanel(pg);
    check('the count reads "1 of 52 in this world" and the row is earned', v.count === '1 of 52 in this world' && v.byId['probe:pearl']?.cls === 'ach-row earned', JSON.stringify({ count: v.count, row: v.byId['probe:pearl'] }));
    const again = await pg.evaluate(() => ({ got: window.__probe.grant('pearl'), has: window.__probe.has('pearl') }));
    check('a second grant returns false; has("pearl") is true', again.got === false && again.has === true, JSON.stringify(again));
    const creative = await pg.evaluate(() => {
      window.game.player.mode = 'creative';
      const out = { got: window.__probe.grant('baron'), has: window.__probe.has('baron'), tracker: window.game.achievements.tracker.has('probe:baron') };
      window.game.player.mode = 'survival';
      return out;
    });
    check('in Creative grant("baron") returns false and earns nothing', creative.got === false && !creative.has && !creative.tracker, JSON.stringify(creative));
    const other = await pg.evaluate(() => {
      const out = {};
      for (const key of ['first_timber', 'gone:x', 'nope']) { try { window.__probe.grant(key); out[key] = 'no error'; } catch (e) { out[key] = e.message; } }
      out.timber = window.game.achievements.tracker.has('first_timber');
      return out;
    });
    check('the mod cannot grant the game\'s or an unknown achievement', other.first_timber === 'probe: achievements: unknown achievement "first_timber"'
      && other.nope === 'probe: achievements: unknown achievement "nope"' && other['gone:x'].startsWith('probe: achievements: unknown') && !other.timber, JSON.stringify(other));
    // Baron, back in Survival: its markup name is text in the toast and on the panel.
    await pg.evaluate(() => window.__probe.grant('baron'));
    const baronToast = await pg.waitForFunction(() => {
      const b = document.querySelector('#ach-toast b');
      return !document.getElementById('ach-toast').hidden && b.textContent === '<b>Baron</b>' && b.childElementCount === 0;
    }, null, { timeout: 20000 }).then(() => true, () => false);
    check('a mod achievement named <b>Baron</b> shows as text in the toast', baronToast);
    v = await worldPanel(pg);
    check('and as text on the panel, once earned', v.byId['probe:baron']?.name === '<b>Baron</b>' && v.byId['probe:baron'].cls === 'ach-row earned' && v.stray === 0 && v.count === '2 of 52 in this world',
      JSON.stringify({ row: v.byId['probe:baron'], stray: v.stray, count: v.count }));
    check('no errors with the probe mod', P.errors.length === 0, P.errors.join(' | '));

    // The same world without the mod: its rows go, what the world earned of them stays in the save.
    await pg.evaluate(async () => {
      const worlds = await import('/src/worlds.js');
      // Let the queued world save run before leaving.
      await new Promise((r) => setTimeout(r, 0));
      localStorage.setItem('e2e-nomods', '1');
      return worlds.currentWorldId();
    });
    const e0 = P.errors.length;
    await pg.goto(P.base + Q);
    await pg.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
    const without = await pg.evaluate(async () => ({ mods: (await import('/src/modding.js')).loadedMods.length, earned: Object.keys(window.game.achievements.tracker.serialize().earned) }));
    v = await worldPanel(pg);
    check('the world opened with no mods: no errors, 50 rows, no Mods heading, "0 of 50 in this world"', P.errors.length === e0 && without.mods === 0
      && v.rows === 50 && !v.h3.includes('Mods') && v.count === '0 of 50 in this world', JSON.stringify({ without, rows: v.rows, h3: v.h3, count: v.count, errors: P.errors.slice(e0) }));
    check('its tracker still has probe:pearl and probe:baron', without.earned.includes('probe:pearl') && without.earned.includes('probe:baron'), without.earned.join());
    await pg.evaluate(() => document.getElementById('save-quit').click());
    await pg.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
    const resaved = await pg.evaluate(async () => {
      const worlds = await import('/src/worlds.js');
      return Object.keys(worlds.readSave(worlds.currentWorldId()).achievements.earned);
    });
    check('saving it without the mod keeps probe:pearl in the save', resaved.includes('probe:pearl'), resaved.join());
    v = await titlePanel(pg);
    check('the title panel then reads "0 of 50" with no Mods heading', v.count === '0 of 50' && v.rows === 50 && !v.h3.includes('Mods'), JSON.stringify({ count: v.count, rows: v.rows, h3: v.h3 }));
    check('no errors without the mod', P.errors.length === e0, P.errors.slice(e0).join(' | '));
  } finally { await P.close(); }

  // The title screen with the mod loaded and the record holding probe:pearl from a world called Other.
  const MAT = Date.UTC(2026, 10, 5, 12);
  const MSEED = { version: 1, earned: { 'probe:pearl': { world: 'Other', at: MAT } } };
  const M = await startGame({ query: '', title: true, modsDir: dir, init: `${hostInit}
    try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('blockhaven-achievements-v1', ${JSON.stringify(JSON.stringify(MSEED))}); sessionStorage.setItem('seeded', '1'); } } catch {}` });
  try {
    const pg = M.page;
    let v = await titlePanel(pg);
    check('the title panel with the mod reads "1 of 52" and has the Mods heading', v.count === '1 of 52' && v.rows === 52 && v.h3.at(-1) === 'Mods', JSON.stringify({ count: v.count, rows: v.rows, h3: v.h3 }));
    check('the mod row reads "Earned in Other · " and a date', v.byId['probe:pearl']?.cls === 'ach-row earned' && /^Earned in Other · .*2026/.test(v.byId['probe:pearl'].text), JSON.stringify(v.byId['probe:pearl']));
    check('the mod\'s hidden row reads ??? on the title screen', v.byId['probe:baron']?.name === '???', JSON.stringify(v.byId['probe:baron']));
    await pg.evaluate((AT) => localStorage.setItem('blockhaven-achievements-v1', JSON.stringify({ version: 1, earned: { 'probe:baron': { world: '<i>W</i>', at: AT } } })), MAT);
    v = await titlePanel(pg);
    check('a mod name and a world name with markup show as text on the title screen', v.byId['probe:baron']?.name === '<b>Baron</b>'
      && v.byId['probe:baron'].text.startsWith('Earned in <i>W</i> · ') && v.stray === 0 && v.count === '1 of 52', JSON.stringify({ row: v.byId['probe:baron'], stray: v.stray, count: v.count }));
    check('no errors on the title screen with the mod', M.errors.length === 0, M.errors.join(' | '));
  } finally { await M.close(); }
  fs.rmSync(dir, { recursive: true, force: true });
}
summary();

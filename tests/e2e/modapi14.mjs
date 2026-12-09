// Mod API 1.4 end to end, with two test mods in tests/mods: api14 (every 1.4 feature) and
// api13_late (written for 1.3, using keys new in 1.4: they must be ignored, and blocks a script
// places or breaks must not reach it). A deep ore form, a pillar, a wild crop, a food that returns
// its bowl, a mod furnace and storage block by their screens, containers, block memory, armor,
// placing and breaking as the player, events, the HUD panel, mod keys in Controls, and the world
// reopened without api14 and with it again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, check, summary, shot } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODS = path.join(ROOT, 'tests/mods');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const ORDER = ['api14', 'api13_late'];
const man = Object.fromEntries(ORDER.map((id) => [id, JSON.parse(fs.readFileSync(path.join(MODS, id, 'blockhaven.mod.json'), 'utf8'))]));
const entries = ORDER.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, entrypoints: man[id].entrypoints }));
// The host as the desktop game passes it. localStorage 'e2e-only' names the one mod to load.
const hostInit = `(() => {
  const only = localStorage.getItem('e2e-only');
  const mods = ${JSON.stringify(entries)}.filter((m) => !only || m.id === only).map((m) => ({ ...m, base: location.origin + '/_mods/' + m.id + '/' }));
  window.blockhavenHost = { mods, playerName: 'Tester', gameVersion: ${JSON.stringify(VERSION)} }; })();`;

const Q = '?seed=e2e-modapi14&mode=survival';
const g = await startGame({ query: Q, modsDir: MODS, init: hostInit });
const { page } = g;
try {
  const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const ready = () => page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  const play = async () => {
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  };
  const backToPlay = async () => {
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 2000 }).catch(() => {});
    if (await page.evaluate(() => window.game.state !== 'playing')) await play();
  };
  const closeScreen = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 });
    await backToPlay();
  };
  const openAt = async (p) => {
    await page.evaluate((p) => {
      const { player } = window.game;
      player.pos = [p[0] + 0.5, p[1] + 0.001, p[2] + 2.5]; player.vel = [0, 0, 0];
      window.game.openBlock(...p);
    }, p);
    await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
  };
  const panelShown = () => page.evaluate(() => {
    const el = document.querySelector('#mod-panels .mod-panel[data-mod="api14"]');
    return !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
  });

  // ---------- loading ----------
  const load = await page.evaluate(async () => {
    const { loadedMods } = await import('/src/modding.js');
    return { loaded: loadedMods.map((m) => ({ id: m.id, ok: m.ok, error: m.error })), modApi: window.blockhaven.modApi };
  });
  check('api14 and api13_late load', load.loaded.length === 2 && load.loaded.every((m) => m.ok), JSON.stringify(load.loaded));
  check('window.blockhaven.modApi is 1.4.0', load.modApi === '1.4.0', load.modApi);

  const ids = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    const api = window.__api14.api, out = {};
    for (const k of ['test_ore', 'test_ore_deep', 'column', 'column~x', 'column~z', 'oven', 'oven~e', 'oven~lit', 'oven~lit_e', 'crate', 'altar', 'stew', 'bush_seed', 'berry', 'bush', 'bush~2', 'bush~wild']) out[k] = api.id(`api14:${k}`);
    for (const k of ['AIR', 'STONE', 'GRASS', 'DIRT', 'DEEPSTONE', 'CHEST', 'STONE_STAIRS_N', 'FURNACE']) out[k] = B[k];
    for (const k of ['BOWL', 'COAL', 'MEAT_RAW', 'MEAT_COOKED', 'PICK_WOOD', 'HELMET_IRON', 'CHESTPLATE_IRON', 'LEGGINGS_IRON', 'BOOTS_IRON']) out[k] = I[k];
    return out;
  });
  check('every id the test needs exists', Object.values(ids).every((v) => typeof v === 'number'), JSON.stringify(Object.entries(ids).filter(([, v]) => typeof v !== 'number')));

  // ---------- api13_late: its 1.4 keys are ignored ----------
  const late = await page.evaluate(async () => {
    const { BLOCKS } = await import('/src/blocks.js');
    const { ITEMS } = await import('/src/items.js');
    const { EXTRA_ORES } = await import('/src/world.js');
    const api = window.__api13late.api;
    const oven = BLOCKS[api.id('api13_late:late_oven')];
    const named = (k) => { try { api.id(`api13_late:${k}`); return true; } catch { return false; } };
    return {
      use: oven.use ?? null, data: oven.data ?? null, interactive: api.blocks.info('api13_late:late_oven').interactive,
      lit: named('late_oven~lit'), wild: named('late_crop~wild'), returns: ITEMS[api.id('api13_late:late_soup')].returns ?? null,
      deep: EXTRA_ORES.find((o) => o.mod === 'api13_late').deep,
    };
  });
  check('api13_late: furnace, storage, interactive, wild, deep and returns are ignored, as in 2.5.0',
    late.use === null && late.data === null && late.interactive === false && !late.lit && !late.wild && late.returns === null && late.deep === 0, JSON.stringify(late));

  // ---------- deep ore form, through the generation workers ----------
  const ore = await page.evaluate(async (ids) => {
    const { WH } = await import('/src/consts.js');
    const { world, player } = window.game;
    const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
    let plain = 0, deep = 0, deepTop = 0, deepstoneTop = 0;
    for (const c of world.chunks.values()) {
      if (Math.abs(c.cx - pcx) > 2 || Math.abs(c.cz - pcz) > 2) continue;
      for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 1; y < 260; y++) {
        const b = world.getBlock(c.cx * 16 + x, y, c.cz * 16 + z);
        if (b === ids.test_ore) plain++;
        else if (b === ids.test_ore_deep) { deep++; deepTop = Math.max(deepTop, y); } else if (b === ids.DEEPSTONE) deepstoneTop = Math.max(deepstoneTop, y);
      }
    }
    return { plain, deep, deepTop, deepstoneTop, WH };
  }, ids);
  check('the test ore generates in both forms, the deep form only as deep as Deepstone goes', ore.plain > 0 && ore.deep > 0 && ore.deepTop <= ore.deepstoneTop + 1, JSON.stringify(ore));

  // ---------- wild crop placed in generation ----------
  const wild = await page.evaluate(async (ids) => {
    const { world } = window.game;
    const spots = window.__api14.wild.filter(([x, y, z]) => world.isLoaded ? true : true).slice(0, 40);
    const standing = spots.filter((p) => world.getBlock(...p) === ids['bush~wild'] && world.getBlock(p[0], p[1] - 1, p[2]) === ids.GRASS);
    const info = window.__api14.api.blocks.info(ids['bush~wild']);
    return { spots: spots.length, standing: standing.length, crop: info.crop, drops: window.__api14.api.blocks.drops(ids['bush~wild']) };
  }, ids);
  check('wild bushes stand on grass where chunkGenerated put them', wild.spots > 0 && wild.standing === wild.spots, JSON.stringify(wild));
  check('a wild bush says it is the wild form of api14:bush and drops one berry', wild.crop?.wild === true && wild.crop.key === 'api14:bush' && wild.crop.seed === ids.bush_seed
    && JSON.stringify(wild.drops) === JSON.stringify([[ids.berry, 1]]), JSON.stringify(wild));

  // ---------- a platform to work on ----------
  const base = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player, weather, entities } = window.game;
    window.game.setTime(0.25);
    weather.type = 'clear'; weather.amount = 0;
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    let top = 0;
    for (let x = -8; x <= 8; x++) for (let z = -10; z <= 8; z++) top = Math.max(top, world.topSolidY(px + x, pz + z));
    const y0 = top + 4;
    for (let x = -8; x <= 8; x++) for (let z = -10; z <= 8; z++) {
      world.setBlock(px + x, y0, pz + z, B.STONE);
      for (let y = 1; y <= 9; y++) world.setBlock(px + x, y0 + y, pz + z, B.AIR);
    }
    player.fly = false;
    player.pos = [px + 0.5, y0 + 1.001, pz + 0.5];
    player.vel = [0, 0, 0];
    entities.items.length = 0;
    entities.mobs.length = 0;
    for (let n = 0; n < 20; n++) await new Promise((r) => requestAnimationFrame(r));
    return { px, pz, y0 };
  });
  const { px, pz, y0 } = base;
  await page.evaluate(() => { const { inv } = window.game; inv.slots.fill(null); inv.armor.fill(null); });
  await play();

  // ---------- a food that returns its bowl ----------
  // As mods2.mjs eats: looking at the sky, right button held, waiting in game time (eating takes
  // 1.4 s of it), not wall-clock time.
  await page.evaluate((ids) => {
    const { inv, player } = window.game;
    player.hunger = 10; player.saturation = 0; player.pitch = 1.4;
    inv.slots.fill(null);
    inv.slots[window.game.ui.game.getSelected()] = { id: ids.stew, count: 1 };
  }, ids);
  await page.dispatchEvent('#game', 'mousedown', { button: 2 });
  await page.evaluate(`new Promise((done) => {
    let acc = 0, last = performance.now();
    const f = (now) => {
      acc += Math.min(0.05, (now - last) / 1000); last = now;
      if (window.game.inv.countOf(${ids.stew}) === 0 || acc >= 4) done(); else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  })`);
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
  const ate = await page.evaluate(() => ({ slot: window.game.inv.slots[window.game.ui.game.getSelected()], hunger: window.game.player.hunger }));
  await page.evaluate(() => { window.game.player.pitch = 0; });
  check('eating Test Stew leaves a Bowl in its slot', ate.slot?.id === ids.BOWL && ate.slot.count === 1 && ate.hunger > 10, JSON.stringify(ate));

  // ---------- pillars, placed as the player and by placeBlock ----------
  const pil = await page.evaluate(async ([ids, px, pz, y0]) => {
    const { world } = window.game;
    const api = window.__api14.api;
    // Against the east face of a stone block: it lies along x.
    world.setBlock(px + 3, y0 + 1, pz - 3, ids.STONE);
    const asPlayer = window.game.placeBlock({ hit: [px + 3, y0 + 1, pz - 3], normal: [1, 0, 0], id: ids.STONE }, ids.column);
    const byMod = api.world.placeBlock(px + 3, y0 + 1, pz - 5, 'api14:column', { face: 'north' });
    const onTop = api.world.placeBlock(px + 3, y0 + 1, pz - 7, 'api14:column');
    return { asPlayer, east: world.getBlock(px + 4, y0 + 1, pz - 3), byMod, north: world.getBlock(px + 3, y0 + 1, pz - 5), onTop, up: world.getBlock(px + 3, y0 + 1, pz - 7) };
  }, [ids, px, pz, y0]);
  check('a pillar clicked onto an east face lies along x; placeBlock against north lies along z; on top stands', pil.asPlayer && pil.east === ids['column~x']
    && pil.byMod && pil.north === ids['column~z'] && pil.onTop && pil.up === ids.column, JSON.stringify(pil));

  // ---------- placeBlock: stairs facing, refusals, events with by ----------
  const plc = await page.evaluate(async ([ids, px, pz, y0]) => {
    const { world, player } = window.game;
    const api = window.__api14.api, rec = window.__api14, late = window.__api13late;
    const { BLOCKS } = await import('/src/blocks.js');
    rec.placed.length = 0; late.placed.length = 0;
    const stairs = api.world.placeBlock(px - 3, y0 + 1, pz - 3, 'STONE_STAIRS_N', { facing: 'e' });
    const placedId = world.getBlock(px - 3, y0 + 1, pz - 3), facing = BLOCKS[placedId].facing;
    const taken = api.world.placeBlock(px - 3, y0 + 1, pz - 3, 'STONE');
    const p = player.pos.map(Math.floor);
    const onPlayer = api.world.placeBlock(p[0], p[1], p[2], 'STONE');
    const seedOnStone = api.world.placeBlock(px - 5, y0 + 1, pz - 3, 'api14:bush_seed');
    return { stairs, placedId, facing, taken, onPlayer, seedOnStone, placed: rec.placed.map((e) => [e.id, e.by]), latePlaced: late.placed.length };
  }, [ids, px, pz, y0]);
  check('placeBlock puts Stone Stairs as a player looking east would, and says blockPlaced with by "api14"', plc.stairs && plc.facing === 'e'
    && JSON.stringify(plc.placed[0]) === JSON.stringify([plc.placedId, 'api14']), JSON.stringify(plc));
  check('placeBlock refuses a taken cell, the player\'s own cell and a seed off farmland', !plc.taken && !plc.onPlayer && !plc.seedOnStone, JSON.stringify(plc));
  check('api13_late hears none of the blocks a script placed', plc.latePlaced === 0, JSON.stringify(plc));

  // ---------- breaking with the held tool, events ----------
  const brk = await page.evaluate(async ([ids, px, pz, y0]) => {
    const { world, inv, entities } = window.game;
    const api = window.__api14.api, rec = window.__api14, late = window.__api13late;
    rec.broken.length = 0; late.broken.length = 0;
    inv.slots[0] = { id: ids.PICK_WOOD, count: 1, dur: 59 };
    const at = [px - 2, y0 + 1, pz + 3];
    world.setBlock(...at, ids.test_ore);
    entities.items.length = 0;
    api.world.breakBlock(...at, { tool: 'held', events: true });
    const weak = { drops: entities.items.length, dur: inv.slots[0]?.dur };
    world.setBlock(...at, ids.STONE);
    entities.items.length = 0;
    api.world.breakBlock(...at, { tool: 'held' });
    const stone = entities.items.map((it) => it.id);
    api.world.setBlock(...at, 'DIRT', { events: true });
    api.world.setBlock(...at, 'GRASS');
    return { weak, stone, broken: rec.broken.map((e) => [e.id, e.by]), placedLast: rec.placed.at(-1), late: late.broken.length + late.placed.length };
  }, [ids, px, pz, y0]);
  check('breakBlock with tool "held": a wooden pickaxe gets nothing from the tier-3 ore and wears by one', brk.weak.drops === 0 && brk.weak.dur === 58, JSON.stringify(brk.weak));
  check('and gets cobblestone from stone', brk.stone.length === 1, JSON.stringify(brk.stone));
  check('events: true sends blockBroken and blockPlaced with by "api14"; setBlock without it sends nothing', JSON.stringify(brk.broken) === JSON.stringify([[ids.test_ore, 'api14']])
    && brk.placedLast?.id === ids.DIRT && brk.placedLast.by === 'api14', JSON.stringify(brk));
  check('api13_late hears none of them', brk.late === 0, String(brk.late));
  // The player's own break still reaches both, with by null.
  const own = await page.evaluate(async ([ids, px, pz, y0]) => {
    const { world } = window.game;
    const rec = window.__api14, late = window.__api13late;
    const at = [px - 1, y0 + 1, pz + 3];
    world.setBlock(...at, ids.DIRT);
    window.game.breakBlock({ hit: at, id: ids.DIRT });
    return { mine: rec.broken.at(-1), late: late.broken.at(-1) };
  }, [ids, px, pz, y0]);
  check('the player\'s own break reaches both mods with by null', own.mine?.by === null && own.late?.by === null && own.late.id === ids.DIRT, JSON.stringify(own));

  // ---------- useItem.defaultPrevented ----------
  const prevented = await page.evaluate(() => {
    const rec = window.__api14;
    window.__watchUse = true; window.__preventUse = true;
    window.game.useHeld(null);
    window.__preventUse = false;
    window.game.useHeld(null);
    window.__watchUse = false;
    return rec.useSeen;
  });
  check('useItem: the listener after one that prevented sees defaultPrevented true, and false otherwise', JSON.stringify(prevented) === '[true,false]', JSON.stringify(prevented));

  // ---------- the mod furnace, by its screen ----------
  const OVEN = [px + 2, y0 + 1, pz + 5];
  await page.evaluate(([p, ids]) => {
    const { world, inv } = window.game;
    world.setBlock(...p, ids['oven~e']);
    inv.slots.fill(null);
    inv.slots[12] = { id: ids.MEAT_RAW, count: 1 };
    inv.slots[13] = { id: ids.COAL, count: 1 };
  }, [OVEN, ids]);
  await openAt(OVEN);
  const ovenScreen = await page.evaluate(() => ({ title: document.getElementById('bs-title').textContent, kind: window.game.ui.screen }));
  check('the Test Oven opens the furnace screen under its own name', ovenScreen.kind === 'furnace' && ovenScreen.title === 'Test Oven', JSON.stringify(ovenScreen));
  const bsSlot = (i) => (i < 9 ? `#bs-hotbar .slot:nth-child(${i + 1})` : `#bs-inv .slot:nth-child(${i - 8})`);
  await page.keyboard.down('Shift'); await page.click(bsSlot(12)); await page.click(bsSlot(13)); await page.keyboard.up('Shift');
  await page.waitForFunction((p) => window.game.world.data.get(...p)?.burn > 0, OVEN, { timeout: 10000 }).catch(() => {});
  const litNow = await page.evaluate((p) => window.game.world.getBlock(...p), OVEN);
  await page.waitForFunction(([p, cooked]) => window.game.world.data.get(...p)?.output?.id === cooked, [OVEN, ids.MEAT_COOKED], { timeout: 15000 }).catch(() => {});
  const ovenOut = await page.evaluate((p) => window.game.world.data.get(...p)?.output, OVEN);
  check('it lights (its lit form, facing east) and smelts Raw Venison into Roast Venison', litNow === ids['oven~lit_e'] && ovenOut?.id === ids.MEAT_COOKED, `${litNow} ${JSON.stringify(ovenOut)}`);
  await shot(page, 'modapi14-oven');
  await closeScreen();

  // ---------- memory: kept while the oven lights, gone once broken ----------
  const mem = await page.evaluate(async ([p, ids]) => {
    const api = window.__api14.api, { world } = window.game;
    api.blocks.memory(...p).set({ batches: 1 });
    world.setBlock(...p, ids['oven~lit']);
    world.setBlock(...p, ids.oven);
    const kept = api.blocks.memory(...p).get();
    let other = null;
    try { api.blocks.memory(p[0], p[1] - 1, p[2]); } catch (e) { other = e.message; }
    return { kept, other };
  }, [OVEN, ids]);
  check('block memory stays while the oven lights and turns', JSON.stringify(mem.kept) === '{"batches":1}', JSON.stringify(mem));
  check('memory of a block that is not the mod\'s is refused', mem.other === 'api14: blocks.memory: not a block of this mod', mem.other);

  // ---------- the storage block and containers ----------
  const CRATE = [px - 2, y0 + 1, pz + 5];
  const crate = await page.evaluate(async ([p, ids]) => {
    const { world } = window.game;
    const api = window.__api14.api;
    world.setBlock(...p, ids.crate);
    const c = api.world.container(...p);
    const left = c.add('COAL', 70);
    api.blocks.memory(...p).set('crate memory');
    return { left, slots: c.slots().filter(Boolean) };
  }, [CRATE, ids]);
  check('container() fills the crate: 70 coal in two stacks', crate.left === 0 && JSON.stringify(crate.slots.map((s) => s.count)) === '[64,6]', JSON.stringify(crate));
  await openAt(CRATE);
  const crateScreen = await page.evaluate(() => ({ title: document.getElementById('bs-title').textContent, kind: window.game.ui.screen, n: document.querySelectorAll('#bs-chest .slot').length }));
  check('the crate opens the chest screen under its own name', crateScreen.kind === 'chest' && crateScreen.title === 'Test Crate', JSON.stringify(crateScreen));
  await closeScreen();

  // ---------- armor ----------
  const arm = await page.evaluate(async (ids) => {
    const { inv, player } = window.game;
    const rec = window.__api14, api = rec.api;
    rec.armor.length = 0;
    inv.armor[0] = { id: ids.HELMET_IRON, count: 1, dur: 165 };
    for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r));
    const worn = api.player.armor();
    inv.armor[0] = null;
    for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r));
    inv.armor[0] = { id: ids.HELMET_IRON, count: 1 }; inv.armor[1] = { id: ids.CHESTPLATE_IRON, count: 1 };
    inv.armor[2] = { id: ids.LEGGINGS_IRON, count: 1 }; inv.armor[3] = { id: ids.BOOTS_IRON, count: 1 };
    for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r));
    player.health = 20; player.invuln = 0;
    api.player.damage(10, { cause: 'mob' });
    const armored = 20 - player.health;
    player.health = 20; player.invuln = 0;
    api.player.damage(10);
    const plain = 20 - player.health;
    player.health = 20;
    return { worn, events: rec.armor.map((e) => [e.helmet?.id ?? null, e.chestplate?.id ?? null]), armored, plain };
  }, ids);
  check('api.player.armor() shows the worn helmet with its durability', arm.worn.helmet?.id === ids.HELMET_IRON && arm.worn.helmet.durability === 165 && arm.worn.boots === null, JSON.stringify(arm.worn));
  check('armorChanged is sent on putting it on, taking it off and putting on a full set', arm.events.length === 3 && arm.events[0][0] === ids.HELMET_IRON && arm.events[1][0] === null && arm.events[2][1] === ids.CHESTPLATE_IRON, JSON.stringify(arm.events));
  check('damage with cause "mob" is reduced by iron armor; without a cause it is not', arm.armored > 0 && arm.armored < 10 && arm.plain === 10, JSON.stringify(arm));

  // ---------- the HUD panel ----------
  check('the panel shows while playing, its text as text', await panelShown()
    && await page.evaluate(() => document.querySelector('#mod-panels .mod-panel .mod-text').textContent === 'API 1.4 <b>panel</b>'), '');
  const corner = await page.evaluate(() => {
    const r = document.querySelector('#mod-panels .mod-panel[data-mod="api14"]').getBoundingClientRect();
    return { right: Math.round(innerWidth - r.right), top: Math.round(r.top) };
  });
  check('it sits in the top-right corner', corner.right < 40 && corner.top < 40, JSON.stringify(corner));
  await shot(page, 'modapi14-panel');
  // A mod that resizes its canvas or writes many lines afterwards still gets the size it asked for.
  const grown = await page.evaluate(async () => {
    const p = window.__api14.panel, el = document.querySelector('#mod-panels .mod-panel[data-mod="api14"]');
    const before = el.getBoundingClientRect();
    p.canvas.width = 2000; p.canvas.height = 2000; p.text('line\n'.repeat(40) + 'x'.repeat(400));
    await new Promise((r) => requestAnimationFrame(r));
    const after = el.getBoundingClientRect();
    p.canvas.width = 96; p.canvas.height = 64; p.text('API 1.4 <b>panel</b>');
    return { w0: Math.round(before.width), h0: Math.round(before.height), w: Math.round(after.width), h: Math.round(after.height) };
  });
  check('a canvas resized later, or a long text, does not grow the panel', grown.w <= grown.w0 + 1 && grown.h <= grown.h0 + 20, JSON.stringify(grown));
  await page.keyboard.press('F1');
  check('F1 hides it with the HUD', !(await panelShown()));
  await page.keyboard.press('F1');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 5000 });
  await frames(3);
  check('the inventory screen hides it', !(await panelShown()));
  await closeScreen();
  await frames(3);
  check('back to play it shows again', await panelShown());

  // ---------- mod keys ----------
  const k0 = await page.evaluate(() => window.__api14.keys);
  await page.keyboard.press('KeyM');
  await frames(2);
  const k1 = await page.evaluate(() => ({ keys: window.__api14.keys, binds: window.game.settings.modKeys }));
  check('M calls the mod key while playing (and its fn hides the panel)', k1.keys === k0 + 1 && !(await panelShown()), JSON.stringify(k1));
  check('the Bag key, whose default E is the inventory\'s, starts not bound', k1.binds['api14:Bag'] === '' && k1.binds['api14:Toggle test panel'] === 'KeyM', JSON.stringify(k1.binds));
  await page.keyboard.press('KeyM');
  // Rebind in Controls: the Mods heading lists both keys.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.game.state === 'menu', null, { timeout: 5000 }).catch(() => {});
  const controls = await page.evaluate(() => {
    document.getElementById('menu').hidden = false;
    document.getElementById('open-settings')?.click();
    const tab = [...document.querySelectorAll('#settings-screen .tab')].find((t) => t.textContent === 'Controls');
    tab?.click();
    const heads = [...document.querySelectorAll('#settings-screen .keys-head span')].map((s) => s.textContent);
    const rows = [...document.querySelectorAll('#settings-screen .keyrow')].map((r) => [r.firstChild.textContent, r.querySelector('button').textContent]);
    return { heads, rows: rows.filter(([l]) => l === 'Toggle test panel' || l === 'Bag') };
  });
  check('Controls lists the mod keys under Mods: Toggle test panel on M, Bag not bound', controls.heads.includes('Mods')
    && JSON.stringify(controls.rows) === JSON.stringify([['Toggle test panel', 'M'], ['Bag', 'Not bound']]), JSON.stringify(controls));
  await page.evaluate(() => [...document.querySelectorAll('#settings-screen .keyrow')].find((r) => r.firstChild.textContent === 'Toggle test panel').querySelector('button').click());
  await page.keyboard.press('KeyK');
  const rebound = await page.evaluate(() => window.game.settings.modKeys['api14:Toggle test panel']);
  check('rebinding it to K saves K', rebound === 'KeyK', rebound);
  await page.evaluate(() => document.querySelector('#settings-panel .back')?.click());
  await frames(3);
  await page.click('#play', { force: true });
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  const k2 = await page.evaluate(() => window.__api14.keys);
  await page.keyboard.press('KeyK');
  await frames(2);
  check('K now calls it', await page.evaluate(() => window.__api14.keys) === k2 + 1);
  await page.keyboard.press('KeyK');

  // ---------- a storage block replaced by setBlock drops its items once ----------
  const repl = await page.evaluate(async ([ids, px, pz, y0]) => {
    const { world, entities } = window.game;
    const api = window.__api14.api;
    const p = [px + 5, y0 + 1, pz + 1];
    world.setBlock(...p, ids.crate);
    api.world.container(...p).add('COAL', 5);
    entities.items.length = 0;
    api.world.setBlock(...p, 'STONE');
    api.world.setBlock(...p, 'DIRT');
    return entities.items.map((it) => [it.id, it.count]);
  }, [ids, px, pz, y0]);
  check('a crate replaced by setBlock drops its 5 coal once', JSON.stringify(repl) === JSON.stringify([[ids.COAL, 5]]), JSON.stringify(repl));

  check('no console errors while playing', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));

  // ---------- reopen without api14, then with it: the crate's items and memory come back ----------
  const quit = async () => {
    // The click starts a reload, so it is scheduled, not awaited inside the page.
    await page.evaluate(() => { setTimeout(() => document.getElementById('save-quit').click(), 0); });
    await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  };
  await quit();
  await page.evaluate(() => localStorage.setItem('e2e-only', 'api13_late'));
  await page.goto(g.base + Q);
  await ready();
  await frames(10);
  const away = await page.evaluate(async (p) => {
    const { loadedMods } = await import('/src/modding.js');
    return { mods: loadedMods.map((m) => m.id), data: window.game.world.data.get(...p) ?? null, kept: window.game.world.data.kept.has(p.join()) };
  }, CRATE);
  check('without api14: the crate\'s contents are not loaded but kept for it', JSON.stringify(away.mods) === '["api13_late"]' && away.data === null && away.kept, JSON.stringify(away));
  await quit();
  await page.evaluate(() => localStorage.removeItem('e2e-only'));
  await page.goto(g.base + Q);
  await ready();
  await frames(10);
  const back = await page.evaluate(([p, o]) => {
    const api = window.__api14.api;
    return {
      block: window.game.world.getBlock(...p), coal: api.world.container(...p)?.slots().filter(Boolean).reduce((a, s) => a + s.count, 0),
      mem: api.blocks.memory(...p).get(), ovenMem: api.blocks.memory(...o).get(),
    };
  }, [CRATE, OVEN]);
  check('with api14 back: the crate holds its 70 coal and its memory', back.block === ids.crate && back.coal === 70 && back.mem === 'crate memory', JSON.stringify(back));
  check('and the oven its memory', JSON.stringify(back.ovenMem) === '{"batches":1}', JSON.stringify(back.ovenMem));
  check('no console errors in the whole run', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();

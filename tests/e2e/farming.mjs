// Farming played through the page: a hoe tills grass into (wet) farmland, seeds plant only on
// farmland, a hungry player plants carrots on farmland and eats them elsewhere, a ripe crop drops
// wheat and seeds, a jump tramples farmland and pops its crop, bread is crafted at a table, a potato
// bakes, soup eaten with a full inventory leaves its bowl at the feet, and stages and farmland
// survive a save and reload; worlds saved by snapshots 1 to 4 open.
import { startGame, check, summary, shot as shotOf } from './lib.mjs';

const g = await startGame({ query: '?seed=e2e-farming&mode=survival' });
const { page, errors } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  const keys = ['AIR', 'GRASS', 'DIRT', 'STONE', 'WATER', 'FARMLAND', 'FARMLAND_WET', 'WHEAT_CROP_0', 'WHEAT_CROP_2', 'WHEAT_CROP_3',
    'CARROT_CROP_0', 'CARROT_CROP_3', 'TOMATO_CROP_3', 'FLAX_CROP_3', 'POTATO_CROP_3', 'PUMPKIN', 'WILD_FLAX'];
  const out = Object.fromEntries(keys.map((k) => [k, B[k]]));
  for (const k of ['HOE_STONE', 'WHEAT_SEEDS', 'WHEAT', 'CARROT', 'POTATO', 'COAL', 'BREAD', 'BAKED_POTATO', 'ROASTED_CARROT', 'BOWL',
    'TOMATO_SOUP', 'PUMPKIN_PIE']) out[k] = I[k];
  out.TABLE = B.CRAFTING_TABLE; out.FURNACE = B.FURNACE;
  return out;
});

const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const play = async () => {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
const block = (p) => page.evaluate((p) => window.game.world.getBlock(...p), p);
const count = (id) => page.evaluate((id) => window.game.inv.countOf(id), id);
// Look at the middle of a block's top face.
const aim = (p) => page.evaluate((p) => {
  const { player } = window.game;
  const e = player.eye();
  const d = [p[0] + 0.5 - e[0], p[1] + 0.95 - e[1], p[2] + 0.5 - e[2]];
  player.yaw = Math.atan2(-d[0], -d[2]);
  player.pitch = Math.asin(d[1] / Math.hypot(...d));
  const h = window.game.lookHit();
  return h && h.block ? h.block.hit.join() : null;
}, p);
const useHeld = () => page.evaluate(() => window.game.useHeld());
const rightDown = () => page.dispatchEvent('#game', 'mousedown', { button: 2 });
const rightUp = () => page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A grass field 13 x 13 on dirt, with one water source set into it, and air above; no creatures.
const [X, Y, Z] = await page.evaluate((ids) => {
  const { world, player, entities, weather } = window.game;
  weather.type = 'clear'; weather.amount = 0;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]);
  const y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) {
    for (let y = y0 - 4; y < y0 - 1; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.DIRT);
    world.setBlock(x0 + dx, y0 - 1, z0 + dz, ids.GRASS);
    for (let y = y0; y < y0 + 6; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  world.setBlock(x0 + 3, y0 - 1, z0, ids.WATER);
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  return [x0, y0, z0];
}, ids);
const T = [X + 2, Y - 1, Z];        // grass beside the water
const F2 = [X + 2, Y - 1, Z + 1];   // more grass near the water, for carrots
const G = [X - 3, Y - 1, Z + 3];    // grass far from the water
const S = [X - 2, Y - 1, Z - 2];    // stone
await page.evaluate(([p, id]) => window.game.world.setBlock(...p, id), [S, ids.STONE]);
await page.evaluate((ids) => {
  const { inv } = window.game;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.HOE_STONE, count: 1, dur: 132 };
  inv.slots[1] = { id: ids.WHEAT_SEEDS, count: 5 };
  inv.slots[2] = { id: ids.CARROT, count: 6 };
}, ids);
await frames(10);
await play();

// ---------- the hoe ----------
await page.keyboard.press('Digit1');
check('aiming at the grass beside the water', await aim(T) === T.join());
check('useHeld with a hoe on grass beside water tills it', await useHeld() === true);
check('the grass became wet farmland', await block(T) === ids.FARMLAND_WET);
check('the hoe lost one durability', await page.evaluate(() => window.game.inv.slots[0]?.dur) === 131);
await aim(S);
check('a hoe does nothing to stone', await useHeld() === false && await block(S) === ids.STONE
  && await page.evaluate(() => window.game.inv.slots[0]?.dur) === 131);
await aim(G);
check('grass far from water becomes dry farmland', await useHeld() === true && await block(G) === ids.FARMLAND);
await page.evaluate(([p, id]) => window.game.world.setBlock(...p, id), [G, ids.GRASS]);

// ---------- seeds ----------
await page.keyboard.press('Digit2');
await aim(T);
check('wheat seeds on farmland plant a crop', await useHeld() === true
  && await block([T[0], T[1] + 1, T[2]]) === ids.WHEAT_CROP_0 && await count(ids.WHEAT_SEEDS) === 4);
await aim(G);
check('wheat seeds on grass do nothing', await useHeld() === false
  && await block([G[0], G[1] + 1, G[2]]) === ids.AIR && await count(ids.WHEAT_SEEDS) === 4);
check('placeableId: an item that plants gives its stage 0 block, a block itself, anything else null', await page.evaluate((ids) => {
  const { placeableId } = window.game;
  return placeableId({ id: ids.WHEAT_SEEDS, count: 1 }) === ids.WHEAT_CROP_0 && placeableId({ id: ids.STONE, count: 1 }) === ids.STONE
    && placeableId({ id: ids.WHEAT, count: 1 }) === null && placeableId(null) === null;
}, ids));
await page.evaluate(() => window.game.ui.renderHotbar());
await shotOf(page, 'farming-planted.png');

// ---------- a hungry player with carrots: plants on farmland, eats elsewhere ----------
await page.keyboard.press('Digit1');
await aim(F2);
await useHeld();
check('a second plot tilled', [ids.FARMLAND, ids.FARMLAND_WET].includes(await block(F2)));
await page.keyboard.press('Digit3');
await page.evaluate(() => { window.game.player.hunger = 10; window.game.player.saturation = 0; });
await aim(F2);
await rightDown();
await frames(4);
await rightUp();
check('right-click with carrots on farmland plants one, without eating', await block([F2[0], F2[1] + 1, F2[2]]) === ids.CARROT_CROP_0
  && await count(ids.CARROT) === 5 && await page.evaluate(() => window.game.player.hunger) === 10);
await aim(S);
await rightDown();
// Eating takes 1.4 s of game time; a slow software-rendered frame counts at most 0.05 s.
await page.waitForFunction((id) => window.game.inv.countOf(id) < 5, ids.CARROT, { timeout: 20000 }).catch(() => {});
await rightUp();
check('held right-click with carrots on stone eats one', await count(ids.CARROT) === 4
  && await page.evaluate(() => window.game.player.hunger) > 10 && await block([S[0], S[1] + 1, S[2]]) === ids.AIR);

// ---------- a ripe crop drops wheat and seeds ----------
const ripeDrops = await page.evaluate(([p, ids]) => {
  const { world, entities, breakBlock } = window.game;
  const at = [p[0], p[1] + 1, p[2]];
  world.setBlock(...at, ids.WHEAT_CROP_3);
  entities.items.length = 0;
  breakBlock({ hit: at, id: ids.WHEAT_CROP_3 });
  return { block: world.getBlock(...at), items: entities.items.map((it) => [it.id, it.count]) };
}, [T, ids]);
const has = (items, id) => items.filter(([i]) => i === id).reduce((n, [, c]) => n + c, 0);
check('breaking ripe wheat drops wheat and seeds on the ground', ripeDrops.block === ids.AIR
  && has(ripeDrops.items, ids.WHEAT) === 1 && has(ripeDrops.items, ids.WHEAT_SEEDS) >= 1, JSON.stringify(ripeDrops.items));

// ---------- a jump tramples farmland and pops its crop ----------
const under = [X, Y - 1, Z];
await page.evaluate(([u, ids, X, Y, Z]) => {
  const { world, player, entities, inv } = window.game;
  world.setBlock(...u, ids.FARMLAND);
  world.setBlock(u[0], u[1] + 1, u[2], ids.WHEAT_CROP_3);
  player.pos = [X + 0.5, Y + 0.01, Z + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  inv.slots[3] = null; inv.slots[4] = null;
}, [under, ids, X, Y, Z]);
await frames(10);
const wheatBefore = await count(ids.WHEAT), seedsBefore = await count(ids.WHEAT_SEEDS);
check('standing on farmland with a crop in the cell does not trample it', await block(under) === ids.FARMLAND
  && await block([X, Y, Z]) === ids.WHEAT_CROP_3);
await page.keyboard.down('Space');
await wait(150);
await page.keyboard.up('Space');
await page.waitForFunction((u) => window.game.world.getBlock(...u) !== 0 && window.game.world.getBlock(u[0], u[1] + 1, u[2]) === 0, under, { timeout: 5000 }).catch(() => {});
await wait(1200);
// Loose items and the inventory read together: an item picked up between two reads would count twice.
const { loose, wheatHeld, seedsHeld } = await page.evaluate((ids) => ({
  loose: window.game.entities.items.map((it) => [it.id, it.count]),
  wheatHeld: window.game.inv.countOf(ids.WHEAT), seedsHeld: window.game.inv.countOf(ids.WHEAT_SEEDS),
}), ids);
const wheatGot = wheatHeld - wheatBefore + has(loose, ids.WHEAT);
const seedsGot = seedsHeld - seedsBefore + has(loose, ids.WHEAT_SEEDS);
check('a jump turns the farmland to dirt', await block(under) === ids.DIRT);
check('and the crop pops off, dropping what ripe wheat drops once', await block([X, Y, Z]) === ids.AIR && wheatGot === 1
  && seedsGot >= 1 && seedsGot <= 3, `wheat ${wheatGot}, seeds ${seedsGot}`);

// ---------- foods: bread at a table, a baked potato, soup that leaves its bowl ----------
const shiftClick = async (sel) => { await page.keyboard.down('Shift'); await page.click(sel); await page.keyboard.up('Shift'); };
const bsSlot = (i) => (i < 9 ? `#bs-hotbar .slot:nth-child(${i + 1})` : `#bs-inv .slot:nth-child(${i - 8})`);
const openAt = async (p) => {
  await page.evaluate((p) => window.game.openBlock(...p), p);
  await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
};
const closeScreen = async () => {
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.ui.screen === null && window.game.state === 'playing', null, { timeout: 10000 }).catch(() => {});
  if (await page.evaluate(() => window.game.state !== 'playing')) await play();
};
const TABLE = [X - 2, Y, Z + 3], FURN = [X + 1, Y, Z + 3];
await page.evaluate(([t, f, ids]) => {
  const { world, inv, entities } = window.game;
  world.setBlock(...t, ids.TABLE);
  world.setBlock(...f, ids.FURNACE);
  entities.items.length = 0;
  inv.slots.fill(null);
  inv.add(ids.WHEAT, 3);
  inv.add(ids.POTATO, 1);
  inv.add(ids.COAL, 1);
}, [TABLE, FURN, ids]);
await openAt(TABLE);
const breadRow = `#bs-recipes .recipe[data-out="${ids.BREAD}"]`;
check('Bread is in the table\'s book and can be made', await page.$eval(breadRow, (r) => !r.disabled && r.classList.contains('ok')));
await page.click(breadRow);
check('clicking Bread lays three wheat in a row', await page.evaluate((id) => window.game.ui.tableGrid.result()?.out[0] === id, ids.BREAD));
await page.click('#bs-out .slot');
await page.click(bsSlot(await page.evaluate(() => window.game.inv.slots.findIndex((s, i) => i >= 9 && !s))));
check('taking the output gives one Bread for three Wheat', await count(ids.BREAD) === 1 && await count(ids.WHEAT) === 0
  && await page.evaluate(() => window.game.ui.tableGrid.isEmpty()));
await closeScreen();
await openAt(FURN);
const slotOfId = (id) => page.evaluate((id) => window.game.inv.slots.findIndex((s) => s && s.id === id), id);
await shiftClick(bsSlot(await slotOfId(ids.COAL)));
await shiftClick(bsSlot(await slotOfId(ids.POTATO)));
await closeScreen();
await page.evaluate(() => window.game.world.tickFurnaces(12));
const baked = await page.evaluate((p) => { const d = window.game.world.data.get(...p); return d && { input: d.input, output: d.output && [d.output.id, d.output.count] }; }, FURN);
check('a potato in a furnace bakes into a Baked Potato', !baked.input && JSON.stringify(baked.output) === JSON.stringify([ids.BAKED_POTATO, 1]), JSON.stringify(baked));

// Soup with a full inventory: hunger rises by 7, and the bowl drops at the player's feet.
await page.evaluate((ids) => {
  const { inv, player, entities } = window.game;
  for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
  inv.slots[3] = { id: ids.TOMATO_SOUP, count: 2 };
  player.hunger = 10; player.saturation = 0;
  entities.items.length = 0;
}, ids);
await page.keyboard.press('Digit4');
await aim(S);
await rightDown();
await page.waitForFunction((id) => window.game.inv.countOf(id) < 2, ids.TOMATO_SOUP, { timeout: 20000 }).catch(() => {});
await rightUp();
await frames(3);
const ate = await page.evaluate((ids) => {
  const { inv, player, entities } = window.game;
  const bowls = entities.items.filter((it) => it.id === ids.BOWL && Math.hypot(it.body.pos[0] - player.pos[0], it.body.pos[2] - player.pos[2]) < 1.5);
  return { soup: inv.countOf(ids.TOMATO_SOUP), hunger: player.hunger, bowls: bowls.map((b) => b.count), held: inv.countOf(ids.BOWL) };
}, ids);
check('eating Tomato Soup with a full inventory: hunger 10 → 17, one Bowl item at the player', ate.soup === 1 && ate.hunger === 17
  && JSON.stringify(ate.bowls) === '[1]' && ate.held === 0, JSON.stringify(ate));

// The six new sprites in the hotbar.
await page.evaluate((ids) => {
  const { inv, ui } = window.game;
  inv.slots.fill(null);
  ['BREAD', 'BAKED_POTATO', 'ROASTED_CARROT', 'BOWL', 'TOMATO_SOUP', 'PUMPKIN_PIE'].forEach((k, i) => { inv.slots[i] = { id: ids[k], count: 1 }; });
  ui.renderHotbar();
}, ids);
await frames(5);
await shotOf(page, 'farming-foods.png');

// ---------- textures in the game ----------
await page.evaluate(([X, Y, Z, ids]) => {
  const { world, player } = window.game;
  // A row of ripe crops and a pumpkin on farmland, wet and dry, in front of the player, and a wild flax.
  const row = [ids.WHEAT_CROP_3, ids.CARROT_CROP_3, ids.POTATO_CROP_3, ids.TOMATO_CROP_3, ids.FLAX_CROP_3];
  row.forEach((id, i) => { world.setBlock(X - 2 + i, Y - 1, Z - 3, i < 3 ? ids.FARMLAND_WET : ids.FARMLAND); world.setBlock(X - 2 + i, Y, Z - 3, id); });
  for (let i = 0; i < 5; i++) world.setBlock(X - 2 + i, Y - 1, Z - 2, i % 2 ? ids.FARMLAND : ids.FARMLAND_WET);
  world.setBlock(X + 3, Y, Z - 3, ids.PUMPKIN);
  world.setBlock(X - 3, Y, Z - 3, ids.WILD_FLAX);
  player.pos = [X + 0.5, Y + 0.01, Z + 1.5];
  player.yaw = 0; player.pitch = -0.45;
  window.game.setTime(0.1);
}, [X, Y, Z, ids]);
await frames(40);
await shotOf(page, 'farming-crops.png');

// ---------- save and reload ----------
const plots = [[X - 2, Y - 1, Z - 3], [X - 2, Y, Z - 3], [X + 2, Y - 1, Z - 3], [X + 2, Y, Z - 3], under, F2];
const before = await page.evaluate((ps) => ps.map((p) => window.game.world.getBlock(...p)), plots);
const carrotBefore = await block([F2[0], F2[1] + 1, F2[2]]);
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const after = await page.evaluate((ps) => ps.map((p) => window.game.world.getBlock(...p)), plots);
const carrotAfter = await block([F2[0], F2[1] + 1, F2[2]]);
check('after saving and reloading the ripe crops, farmland and dirt are as left', JSON.stringify(after) === JSON.stringify(before),
  `${before} / ${after}`);
check('and the carrots are still a carrot crop, at least as grown', carrotAfter >= carrotBefore && carrotAfter <= ids.CARROT_CROP_3, `${carrotBefore} / ${carrotAfter}`);
check('the save has a growth field', await page.evaluate(async () => {
  const worlds = await import('/src/worlds.js');
  const s = worlds.readSave(worlds.currentWorldId());
  return s && typeof s.growth === 'object' && s.growth !== null;
}));

// useHeld always answers with a boolean, also when there is nothing to act on.
check('useHeld returns a boolean', await page.evaluate(() => [window.game.useHeld(null), window.game.useHeld()].every((v) => typeof v === 'boolean')));

// ---------- worlds from older snapshots ----------
// A save as snapshot 4 wrote it: tiles (a furnace mid-burn and a chest), seen, grid and cursor, but
// no armor or growth field; the inventory has a stone hoe and an edit holds a sapling. Built the
// way crafting.mjs builds its snapshot 3 save: play a world, save and quit, then edit the save.
// Then the same world with only the fields snapshots 1 to 3 wrote.
await page.goto(g.base + '?seed=e2e-s4world&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const old = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { world, player, weather, entities } = window.game;
  weather.type = 'clear'; weather.amount = 0;
  entities.mobs.length = 0;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]), y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
    for (let y = y0 - 3; y < y0 - 1; y++) world.setBlock(x0 + dx, y, z0 + dz, B.DIRT);
    world.setBlock(x0 + dx, y0 - 1, z0 + dz, B.GRASS);
    for (let y = y0; y < y0 + 5; y++) world.setBlock(x0 + dx, y, z0 + dz, B.AIR);
  }
  const sapling = [x0 - 2, y0, z0 - 2], furnace = [x0 + 2, y0, z0 - 2], chest = [x0 + 3, y0, z0 - 2], soil = [x0 + 1, y0 - 1, z0 + 2];
  world.setBlock(...sapling, B.OAK_SAPLING);
  world.setBlock(...furnace, B.FURNACE);
  world.setBlock(...chest, B.CHEST);
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5]; player.vel = [0, 0, 0];
  return { sapling, furnace, chest, soil };
});
await page.evaluate(() => document.getElementById('save-quit').click());
await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
const s4 = await page.evaluate(async ([ids, old]) => {
  const { I } = await import('/src/items.js');
  const worlds = await import('/src/worlds.js');
  const id = worlds.currentWorldId();
  const save = worlds.readSave(id);
  delete save.armor; delete save.growth; delete save.spill;
  save.inv = new Array(36).fill(null);
  save.inv[0] = { id: ids.HOE_STONE, count: 1, dur: 100 };
  save.selected = 0;
  save.seen = [ids.HOE_STONE, I.COAL, I.RAW_IRON, I.STICK];
  save.grid = [{ id: I.STICK, count: 2 }, null, null, null];
  save.cursor = { id: I.COAL, count: 3 };
  save.tiles = {
    [old.furnace.join()]: { type: 'furnace', input: { id: I.RAW_IRON, count: 4 }, fuel: { id: I.COAL, count: 2 }, output: { id: I.IRON_INGOT, count: 1 }, burn: 40, burnMax: 64, cook: 3 },
    [old.chest.join()]: { type: 'chest', slots: [{ id: I.WHEAT_SEEDS, count: 7 }, ...new Array(26).fill(null)] },
  };
  worlds.writeSave(id, save);
  return { id, keys: Object.keys(save).sort(), save: JSON.stringify(save), ironIngot: I.IRON_INGOT, stick: I.STICK, coal: I.COAL, seeds: I.WHEAT_SEEDS };
}, [ids, old]);
const errsAt = errors.length;
await page.goto(g.base + '?seed=e2e-s4world&mode=survival');
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const opened = await page.evaluate(async ([old, s4]) => {
  const { B, BLOCKS } = await import('/src/blocks.js');
  const { world, inv } = window.game;
  const f = world.data.get(...old.furnace), c = world.data.get(...old.chest);
  const soilBefore = world.getBlock(...old.soil);
  const tilled = window.game.useHeld({ hit: old.soil, normal: [0, 1, 0], id: soilBefore, point: [old.soil[0] + 0.5, old.soil[1] + 1, old.soil[2] + 0.5] });
  return {
    sapling: world.getBlock(...old.sapling) === B.OAK_SAPLING,
    tilled: tilled === true && world.getBlock(...old.soil) === B.FARMLAND,
    furnace: Boolean(f) && f.input?.count === 4 && f.fuel?.count === 2 && f.output?.id === s4.ironIngot && f.burn > 0 && BLOCKS[world.getBlock(...old.furnace)].data === 'furnace',
    chest: Boolean(c) && c.slots[0]?.id === s4.seeds && c.slots[0].count === 7,
    armor: inv.armor.every((a) => a === null),
    // The cursor's stack goes back into the inventory; the grid keeps what it held.
    back: inv.countOf(s4.coal) === 3 && window.game.ui.grid.cells.some((c) => c && c.id === s4.stick && c.count === 2),
  };
}, [old, s4]);
check('a snapshot 4 save (no armor or growth) opens: the hoe tills, the sapling is there, furnace and chest keep what they held, no errors',
  !s4.keys.includes('armor') && !s4.keys.includes('growth') && opened.sapling && opened.tilled && opened.furnace && opened.chest && opened.armor && opened.back
  && errors.length === errsAt, JSON.stringify({ opened, errors: errors.slice(errsAt, errsAt + 3) }));
// Snapshots 1 to 3 wrote fewer fields: the same world with only those.
const FIELDS = {
  1: ['format', 'seed', 'spawn', 'mode', 'inv', 'selected', 'time', 'weather', 'player', 'mods'],
  2: ['format', 'seed', 'spawn', 'mode', 'difficulty', 'inv', 'selected', 'time', 'weather', 'player', 'mods'],
  3: ['format', 'seed', 'spawn', 'mode', 'difficulty', 'inv', 'selected', 'time', 'weather', 'player', 'mods'],
};
for (const n of [1, 2, 3]) {
  await page.evaluate(() => document.getElementById('save-quit').click());
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.evaluate(async ([s4, keep, n]) => {
    const worlds = await import('/src/worlds.js');
    const full = JSON.parse(s4.save);
    const save = Object.fromEntries(keep.filter((k) => k in full).map((k) => [k, full[k]]));
    worlds.writeSave(s4.id, save);
    // Snapshot 1 worlds have no world type in their list entry.
    if (n === 1) worlds.updateWorld(s4.id, { gen: undefined });
  }, [s4, FIELDS[n], n]);
  const e0 = errors.length;
  await page.goto(g.base + '?seed=e2e-s4world&mode=survival');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  const r = await page.evaluate(async ([old, hoe]) => {
    const { B } = await import('/src/blocks.js');
    const { world, inv } = window.game;
    return { sapling: world.getBlock(...old.sapling) === B.OAK_SAPLING, hoe: inv.countOf(hoe) === 1, furnace: world.getBlock(...old.furnace) === B.FURNACE };
  }, [old, ids.HOE_STONE]);
  check(`a snapshot ${n} save opens with its edits and inventory, no errors`, r.sapling && r.hoe && r.furnace && errors.length === e0,
    JSON.stringify({ r, errors: errors.slice(e0, e0 + 3) }));
}

check('no errors logged', errors.length === 0, errors.join(' | '));
await g.close();
summary();

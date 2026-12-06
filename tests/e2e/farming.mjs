// Farming played through the page: a hoe tills grass into (wet) farmland, seeds plant only on
// farmland, a hungry player plants carrots on farmland and eats them elsewhere, a ripe crop drops
// wheat and seeds, a jump tramples farmland and pops its crop, and stages and farmland survive a
// save and reload.
import fs from 'node:fs';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const SHOTS = '/tmp/claude-0/s/212804747954/scratchpad/s5';
fs.mkdirSync(SHOTS, { recursive: true });
const g = await startGame({ query: '?seed=e2e-farming&mode=survival' });
const { page, errors } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  const keys = ['AIR', 'GRASS', 'DIRT', 'STONE', 'WATER', 'FARMLAND', 'FARMLAND_WET', 'WHEAT_CROP_0', 'WHEAT_CROP_2', 'WHEAT_CROP_3',
    'CARROT_CROP_0', 'CARROT_CROP_3', 'TOMATO_CROP_3', 'FLAX_CROP_3', 'POTATO_CROP_3', 'PUMPKIN', 'WILD_FLAX'];
  const out = Object.fromEntries(keys.map((k) => [k, B[k]]));
  for (const k of ['HOE_STONE', 'WHEAT_SEEDS', 'WHEAT', 'CARROT']) out[k] = I[k];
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
await page.screenshot({ path: path.join(SHOTS, 'farming-planted.png') });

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
const loose = await page.evaluate(() => window.game.entities.items.map((it) => [it.id, it.count]));
const wheatGot = (await count(ids.WHEAT)) - wheatBefore + has(loose, ids.WHEAT);
const seedsGot = (await count(ids.WHEAT_SEEDS)) - seedsBefore + has(loose, ids.WHEAT_SEEDS);
check('a jump turns the farmland to dirt', await block(under) === ids.DIRT);
check('and the crop pops off, dropping what ripe wheat drops once', await block([X, Y, Z]) === ids.AIR && wheatGot === 1
  && seedsGot >= 1 && seedsGot <= 3, `wheat ${wheatGot}, seeds ${seedsGot}`);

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
await page.screenshot({ path: path.join(SHOTS, 'farming-crops.png') });
console.log(`  screenshot: ${path.join(SHOTS, 'farming-crops.png')}`);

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

check('no errors logged', errors.length === 0, errors.join(' | '));
await g.close();
summary();

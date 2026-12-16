// Buckets played through the page (Review Focus 4): an empty bucket scoops a water source, and the
// full bucket that does not fit drops at the feet; with room it goes in the inventory; a Water
// Bucket poured on the ground makes a source and leaves an Iron Bucket, and holding the button does
// not scoop it back; flowing water gives nothing; a Water Bucket is not emptied into lava; Creative
// changes the world and not the stack; a mod's preventDefault stops a bucket; lava is scooped and
// poured; a Lava Bucket goes to a furnace's fuel slot by shift-click, smelts and leaves its bucket,
// which drops once when the furnace is broken; a held Water Bucket survives a save and reload.
// Screenshots go to $BLOCKHAVEN_SHOTS (none when it is unset).
import { startGame, check, summary, shot as shotOf } from './lib.mjs';

const g = await startGame({ query: '?seed=e2e-buckets&mode=survival' });
const { page } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { I } = await import('/src/items.js');
  return {
    AIR: B.AIR, GRASS: B.GRASS, DIRT: B.DIRT, STONE: B.STONE, WATER: B.WATER, LAVA: B.LAVA, FURNACE: B.FURNACE, FURNACE_LIT: B.FURNACE_LIT,
    BUCKET: I.BUCKET, WATER_BUCKET: I.WATER_BUCKET, LAVA_BUCKET: I.LAVA_BUCKET, RAW_IRON: I.RAW_IRON, INGOT: I.IRON_INGOT,
  };
});

const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const play = async () => {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
const shot = (name, note) => shotOf(page, name, note);
const block = (p) => page.evaluate((p) => window.game.world.getBlock(...p), p);
const slot = (i) => page.evaluate((i) => window.game.inv.slots[i], i);
const json = (v) => JSON.stringify(v);
// Look at a point in the world.
const aimAt = (q) => page.evaluate((q) => {
  const { player } = window.game;
  const e = player.eye();
  const d = [q[0] - e[0], q[1] - e[1], q[2] - e[2]];
  player.yaw = Math.atan2(-d[0], -d[2]);
  player.pitch = Math.asin(d[1] / Math.hypot(...d));
}, q);
const stand = (p, yaw = 0, pitch = 0) => page.evaluate(([p, yaw, pitch]) => {
  const { player } = window.game;
  player.pos = [...p]; player.vel = [0, 0, 0]; player.yaw = yaw; player.pitch = pitch;
}, [p, yaw, pitch]);
const rightDown = () => page.dispatchEvent('#game', 'mousedown', { button: 2 });
const rightUp = () => page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
const rightClick = async () => { await rightDown(); await frames(3); await rightUp(); await frames(2); };
// Every item anywhere: the inventory, the cursor, loose items, and every furnace and chest.
const total = () => page.evaluate(() => {
  const { inv, ui, entities, world } = window.game;
  const m = {};
  const put = (s) => { if (s) m[s.id] = (m[s.id] || 0) + s.count; };
  inv.slots.forEach(put); inv.armor.forEach(put); put(ui.cursor); entities.items.forEach(put);
  for (const d of world.data.map.values()) {
    if (d.type === 'furnace') [d.input, d.fuel, d.output].forEach(put);
    else d.slots.forEach(put);
  }
  return m;
});
const loose = (id) => page.evaluate((id) => window.game.entities.items.filter((it) => it.id === id).map((it) => it.count), id);
// Settles the fluids (the simulation runs every frame; this just runs it faster).
const settle = () => page.evaluate(() => {
  const { world } = window.game;
  for (let i = 0; i < 2400 && (world.waterQueue.size || world.lavaQueue.size); i++) world.tick(0.05);
});

// A grass field 15 x 15 with air above, a one-cell water pit and a one-cell lava pit; no
// creatures, clear weather, midday.
const field = () => page.evaluate((ids) => {
  const { world, player, entities, weather } = window.game;
  weather.type = 'clear'; weather.amount = 0;
  // The same place every time: where the player first stood.
  const [x0, y0, z0] = window.fieldAt ??= [Math.floor(player.pos[0]), Math.floor(player.pos[1]) + 1, Math.floor(player.pos[2])];
  for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) {
    for (let y = y0 - 3; y < y0; y++) world.setBlock(x0 + dx, y, z0 + dz, y === y0 - 1 ? ids.GRASS : ids.DIRT);
    for (let y = y0; y < y0 + 6; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  world.setBlock(x0 + 3, y0 - 1, z0, ids.WATER);
  world.setBlock(x0 - 3, y0 - 1, z0, ids.LAVA);
  for (let i = 0; i < 400 && (world.waterQueue.size || world.lavaQueue.size); i++) world.tick(0.05);
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  window.game.setTime(0.25);
  return [x0, y0, z0];
}, ids);
const [X, Y, Z] = await field();
const WP = [X + 3, Y - 1, Z], LP = [X - 3, Y - 1, Z];
await page.evaluate(() => {
  const { audio } = window.game;
  window.sounds = [];
  const play = audio.play.bind(audio);
  audio.play = (name, opts) => { window.sounds.push([name, opts]); return play(name, opts); };
});
await frames(10);
await play();
await page.keyboard.press('Digit1');
check('the pits hold a water source and a lava source', await block(WP) === ids.WATER && await block(LP) === ids.LAVA);

// ---------- scooping with a full inventory ----------
await page.evaluate((ids) => {
  const { inv } = window.game;
  for (let i = 0; i < 36; i++) inv.slots[i] = { id: ids.DIRT, count: 64 };
  inv.slots[0] = { id: ids.BUCKET, count: 3 };
}, ids);
let before = await total();
await aimAt([WP[0] + 0.5, WP[1] + 0.9, WP[2] + 0.5]);
await page.evaluate(() => { window.sounds.length = 0; });
await rightClick();
let after = await total();
check('a full inventory: scooping leaves 2 buckets in the slot and the pit dry', json(await slot(0)) === json({ id: ids.BUCKET, count: 2 }) && await block(WP) === ids.AIR,
  json(await slot(0)));
const dropped = await page.evaluate((id) => {
  const { entities, player } = window.game;
  return entities.items.filter((it) => it.id === id).map((it) => [it.count, Math.hypot(it.body.pos[0] - player.pos[0], it.body.pos[2] - player.pos[2])]);
}, ids.WATER_BUCKET);
check('the Water Bucket that does not fit drops at the player\'s feet', dropped.length === 1 && dropped[0][0] === 1 && dropped[0][1] < 1, json(dropped));
check('nothing is lost: 3 buckets became 2 and one Water Bucket', after[ids.BUCKET] === 2 && after[ids.WATER_BUCKET] === 1 && after[ids.DIRT] === before[ids.DIRT], json(after));
check('scooping water splashes', await page.evaluate(() => window.sounds.some(([n]) => n === 'splash')));

// ---------- scooping with room ----------
await page.evaluate(([p, ids]) => {
  const { inv, world, entities } = window.game;
  entities.items.length = 0;
  world.setBlock(...p, ids.WATER);
  inv.slots[20] = null;
}, [WP, ids]);
await rightClick();
await frames(10);
await shot('buckets-scooped-water.png');
check('with room, the Water Bucket goes in the inventory', json(await slot(0)) === json({ id: ids.BUCKET, count: 1 })
  && json(await slot(20)) === json({ id: ids.WATER_BUCKET, count: 1 }) && (await loose(ids.WATER_BUCKET)).length === 0 && await block(WP) === ids.AIR);

// ---------- a Water Bucket is not emptied into lava ----------
await page.evaluate((ids) => {
  const { inv } = window.game;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.WATER_BUCKET, count: 1 };
}, ids);
await aimAt([LP[0] + 0.5, LP[1] + 0.9, LP[2] + 0.5]);
await rightClick();
await frames(5);
check('a Water Bucket aimed into the lava pit does nothing', await block(LP) === ids.LAVA && json(await slot(0)) === json({ id: ids.WATER_BUCKET, count: 1 }));

// ---------- pouring, and holding the button ----------
const P = [X, Y, Z - 3];
await aimAt([P[0] + 0.5, P[1], P[2] + 0.5]);
check('aiming at the grass where the water goes', await page.evaluate(() => window.game.lookHit()?.block?.hit.join()) === [P[0], P[1] - 1, P[2]].join());
await rightDown();
await frames(3);
const poured = [await block(P), await slot(0)];
await aimAt([P[0] + 0.5, P[1] + 0.9, P[2] + 0.5]);
await frames(30);
const held = [await block(P), await slot(0)];
await rightUp();
await frames(2);
check('right-clicking the ground with a Water Bucket makes a source; the slot is an Iron Bucket', poured[0] === ids.WATER && json(poured[1]) === json({ id: ids.BUCKET, count: 1 }), json(poured));
check('holding the button does not scoop it back', held[0] === ids.WATER && json(held[1]) === json({ id: ids.BUCKET, count: 1 }), json(held));
await settle();
await frames(10);
await shot('buckets-poured-water.png');

// ---------- flowing water gives nothing ----------
// Stand in the flow 3 blocks east of the source and look straight down.
const FL = [P[0] + 3, P[1], P[2]];
const flowId = await block(FL);
await stand([FL[0] + 0.5, FL[1] + 0.01, FL[2] + 0.5], 0, -1.55);
await frames(3);
const area = () => page.evaluate(([x, y, z]) => {
  const out = [];
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) out.push(window.game.world.getBlock(x + dx, y, z + dz));
  return out.join();
}, P);
const flowBefore = await area();
await rightClick();
check('an empty bucket on flowing water picks nothing up', flowId !== ids.WATER && flowId !== ids.AIR && await area() === flowBefore
  && json(await slot(0)) === json({ id: ids.BUCKET, count: 1 }), `flow ${flowId}`);

// ---------- a mod's preventDefault stops a bucket ----------
await page.evaluate(async () => {
  const src = 'export default (api) => { if (api.side === "server") api.events.on("useItem", (e) => { if (window.blockBuckets) e.preventDefault(); }); };';
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const { loadMods } = await import('/src/modding.js');
  await loadMods([{ id: 'bucket_guard', name: 'Bucket guard', version: '1.0.0', modApi: '^2.0.0', base: location.href, entrypoints: { main: url } }]);
  window.blockBuckets = true;
});
await stand([P[0] + 0.5, P[1] + 0.01, P[2] + 0.5], 0, -1.55);
await rightClick();
check('a mod that calls preventDefault on useItem stops the scoop', await block(P) === ids.WATER && json(await slot(0)) === json({ id: ids.BUCKET, count: 1 }));
await page.evaluate(() => { window.blockBuckets = false; });

// ---------- Creative changes the world and not the stack ----------
await page.evaluate(() => { window.game.player.mode = 'creative'; });
await rightClick();
const cScoop = [await block(P), await slot(0)];
await page.evaluate((ids) => { window.game.inv.slots[0] = { id: ids.WATER_BUCKET, count: 1 }; }, ids);
await stand([X - 5.5, Y + 0.01, Z + 5.5], 0, -1.55);
await rightClick();
const cPour = [await block([X - 6, Y, Z + 5]), await slot(0)];
await page.evaluate(() => { window.game.player.mode = 'survival'; });
check('in Creative scooping takes the source and the bucket stays empty', cScoop[0] !== ids.WATER && json(cScoop[1]) === json({ id: ids.BUCKET, count: 1 }), json(cScoop));
check('in Creative pouring makes a source and the Water Bucket stays full', cPour[0] === ids.WATER && json(cPour[1]) === json({ id: ids.WATER_BUCKET, count: 1 }), json(cPour));

// ---------- lava ----------
await field();
await page.evaluate((ids) => {
  const { inv } = window.game;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.BUCKET, count: 1 };
}, ids);
await aimAt([LP[0] + 0.5, LP[1] + 0.9, LP[2] + 0.5]);
await page.evaluate(() => { window.sounds.length = 0; });
await rightClick();
check('an empty bucket scoops the lava source into a Lava Bucket, with a stone sound', await block(LP) === ids.AIR && json(await slot(0)) === json({ id: ids.LAVA_BUCKET, count: 1 })
  && await page.evaluate(() => window.sounds.some(([n, o]) => n === 'place' && o?.mat === 'stone')));
const LQ = [X - 3, Y, Z - 3];
await aimAt([LQ[0] + 0.5, LQ[1], LQ[2] + 0.5]);
await rightClick();
check('a Lava Bucket poured on the ground makes a lava source and leaves an Iron Bucket', await block(LQ) === ids.LAVA && json(await slot(0)) === json({ id: ids.BUCKET, count: 1 }));
await page.evaluate(() => { const { world } = window.game; for (let i = 0; i < 60; i++) world.tick(0.05); });
await aimAt([LQ[0] + 0.5, LQ[1] + 0.3, LQ[2] + 0.5]);
await frames(10);
await shot('buckets-poured-lava.png');
// Scoop it again and look at the empty bucket in hand.
await rightClick();
await frames(10);
await shot('buckets-scooped-lava.png');
check('the poured lava can be scooped again', await block(LQ) !== ids.LAVA && json(await slot(0)) === json({ id: ids.LAVA_BUCKET, count: 1 }));

// ---------- a Lava Bucket in a furnace ----------
await field();
const F = [X, Y, Z - 2];
await page.evaluate(([p, ids]) => {
  const { inv, world } = window.game;
  world.setBlock(...p, ids.FURNACE);
  inv.slots.fill(null);
  inv.slots[9] = { id: ids.RAW_IRON, count: 1 };
  inv.slots[10] = { id: ids.LAVA_BUCKET, count: 1 };
}, [F, ids]);
before = await total();
await page.evaluate((p) => window.game.openBlock(...p), F);
await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
const shiftClick = async (sel) => { await page.keyboard.down('Shift'); await page.click(sel); await page.keyboard.up('Shift'); };
await shiftClick('#bs-inv .slot:nth-child(2)'); // inventory slot 10: the Lava Bucket
const fd = () => page.evaluate((p) => {
  const d = window.game.world.data.get(...p);
  return d && { input: d.input && [d.input.id, d.input.count], fuel: d.fuel && [d.fuel.id, d.fuel.count], output: d.output && [d.output.id, d.output.count], burn: d.burn };
}, F);
let f = await fd();
check('shift-click sends the Lava Bucket to the fuel slot', json(f.fuel) === json([ids.LAVA_BUCKET, 1]) && !f.input, json(f));
await shiftClick('#bs-inv .slot:nth-child(1)'); // inventory slot 9: the Raw Iron
await page.waitForFunction((p) => window.game.world.data.get(...p).burn > 0, F, { timeout: 10000 });
await frames(5);
await shot('buckets-furnace.png');
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 5000 }).catch(() => {});
if (await page.evaluate(() => window.game.state !== 'playing')) await play();
await page.evaluate(() => window.game.world.tickFurnaces(9));
f = await fd();
check('after 9 s: one ingot, and an Iron Bucket in the fuel slot', json(f.output) === json([ids.INGOT, 1]) && json(f.fuel) === json([ids.BUCKET, 1]) && !f.input && f.burn > 780, json(f));
await page.evaluate(([p, id]) => window.game.breakBlock({ hit: p, id: window.game.world.getBlock(...p) }), [F, ids.FURNACE]);
await frames(3);
after = await total();
check('breaking the furnace drops the bucket once, and the ingot', json(await loose(ids.BUCKET)) === json([1]) && json(await loose(ids.INGOT)) === json([1])
  && !after[ids.LAVA_BUCKET] && !after[ids.RAW_IRON] && after[ids.BUCKET] === 1, json(after));

// ---------- a bucket press spends the press only when the bucket did something ----------
await page.evaluate(([ids, X, Y, Z, WP]) => {
  const { inv, world, entities } = window.game;
  entities.items.length = 0;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.BUCKET, count: 1 };
  world.setBlock(X, Y, Z - 2, ids.STONE);
  world.setBlock(...WP, ids.WATER);
}, [ids, X, Y, Z, WP]);
await settle();
await stand([X + 0.5, Y + 0.01, Z + 0.5]);
await aimAt([X + 0.5, Y + 0.5, Z - 1.5]);
await rightDown();
check('an empty bucket aimed at stone: the press is not spent', await page.evaluate(() => window.game.useBlocked) === false,
  json(await page.evaluate(() => [window.game.useBlocked, window.game.lookHit()?.block?.id])));
await rightUp();
await stand([X + 0.5, Y + 0.01, Z + 0.5]);
await aimAt([WP[0] + 0.5, WP[1] + 0.9, WP[2] + 0.5]);
await rightDown();
check('aimed at a water source: it scoops and the press is spent', await page.evaluate(() => window.game.useBlocked) === true
  && json(await slot(0)) === json({ id: ids.WATER_BUCKET, count: 1 }), json(await slot(0)));
await rightUp();
check('letting go clears it', await page.evaluate(() => window.game.useBlocked) === false);

// ---------- save and reload with a Water Bucket held ----------
await page.evaluate((ids) => {
  const { inv, entities } = window.game;
  entities.items.length = 0;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.WATER_BUCKET, count: 1 };
  inv.slots[1] = { id: ids.BUCKET, count: 5 };
  inv.slots[2] = { id: ids.LAVA_BUCKET, count: 1 };
}, ids);
before = await total();
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await frames(5);
after = await total();
check('after saving and reloading, the Water Bucket is still held', json(await page.evaluate(() => window.game.inv.slots[0])) === json({ id: ids.WATER_BUCKET, count: 1 }), json(after));
check('and every bucket is still there', after[ids.WATER_BUCKET] === 1 && after[ids.BUCKET] === 5 && after[ids.LAVA_BUCKET] === 1, json({ before, after }));

check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
await g.close();
summary();

// Doors played through the page: an Oak Door placed by right-click is two blocks and one item; a
// closed door stops the player and an open one lets them through; right-click opens it with a
// sound; a door under a low ceiling is not placed and not used up; breaking the upper half in
// Survival drops one door, in Creative none; a door does not close on the player in the doorway;
// an open door stays open across a save and reload; the outline is the panel; the crafting book
// makes three doors from six planks. Ladders placed by right-click up a pillar are climbed by holding
// W; a trapdoor over a hole holds the player, does not open onto them, and opened drops them through.
// Screenshots go to $BLOCKHAVEN_SHOTS (default: a temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const SHOTS = process.env.BLOCKHAVEN_SHOTS || path.join(os.tmpdir(), 'blockhaven-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const g = await startGame({ query: '?seed=e2e-doors&mode=survival' });
const { page, errors } = g;
const ids = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const out = {};
  for (const k of ['AIR', 'GRASS', 'DIRT', 'STONE', 'PLANKS', 'BIRCH_PLANKS', 'COBBLE', 'OAK_DOOR', 'BIRCH_DOOR', 'ACACIA_DOOR', 'IRON_DOOR', 'CRAFTING_TABLE', 'GLASS']) out[k] = B[k];
  return out;
});

const frames = (n = 5) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const play = async () => {
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
};
const block = (p) => page.evaluate((p) => window.game.world.getBlock(...p), p);
const stateOf = (p) => page.evaluate(async (p) => {
  const { BLOCKS } = await import('/src/blocks.js');
  return BLOCKS[window.game.world.getBlock(...p)].state || null;
}, p);
const count = (id) => page.evaluate((id) => window.game.inv.countOf(id), id);
// Look at a point in the world; returns the cell hit, as "x,y,z", or null.
const aimAt = (q) => page.evaluate((q) => {
  const { player } = window.game;
  const e = player.eye();
  const d = [q[0] - e[0], q[1] - e[1], q[2] - e[2]];
  player.yaw = Math.atan2(-d[0], -d[2]);
  player.pitch = Math.asin(d[1] / Math.hypot(...d));
  const h = window.game.lookHit();
  return h && h.block ? h.block.hit.join() : null;
}, q);
const rightClick = async () => {
  await page.dispatchEvent('#game', 'mousedown', { button: 2 });
  await frames(3);
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
  await frames(2);
};
const setPlayer = (pos, yaw = 0, pitch = 0) => page.evaluate(([pos, yaw, pitch]) => {
  const { player } = window.game;
  player.pos = [...pos]; player.vel = [0, 0, 0]; player.yaw = yaw; player.pitch = pitch;
}, [pos, yaw, pitch]);
// Walk forward (W) until the player is north of z (or has been stopped for a while), at most ms
// milliseconds (software rendering is slow: a frame counts at most 0.05 s); returns the position.
const walk = async (ms, z) => {
  await page.keyboard.down('KeyW');
  await page.waitForFunction((z) => {
    const p = window.game.player;
    const w = (window.walkLog ||= []);
    w.push(p.pos[2]);
    return p.pos[2] < z || (w.length > 40 && Math.abs(w[w.length - 1] - w[w.length - 40]) < 1e-6);
  }, z, { timeout: ms, polling: 50 }).catch(() => {});
  await page.evaluate(() => { window.walkLog = []; });
  await page.keyboard.up('KeyW');
  await frames(3);
  return page.evaluate(() => [...window.game.player.pos]);
};

// A stone field 15 x 15 with air above; no creatures, clear weather, midday.
const [X, Y, Z] = await page.evaluate((ids) => {
  const { world, player, entities, weather } = window.game;
  weather.type = 'clear'; weather.amount = 0;
  const x0 = Math.floor(player.pos[0]), z0 = Math.floor(player.pos[2]);
  const y0 = Math.floor(player.pos[1]) + 1;
  for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) {
    for (let y = y0 - 3; y < y0; y++) world.setBlock(x0 + dx, y, z0 + dz, y === y0 - 1 ? ids.GRASS : ids.DIRT);
    for (let y = y0; y < y0 + 6; y++) world.setBlock(x0 + dx, y, z0 + dz, ids.AIR);
  }
  player.pos = [x0 + 0.5, y0 + 0.01, z0 + 0.5];
  player.vel = [0, 0, 0];
  entities.items.length = 0;
  entities.mobs.length = 0;
  window.game.setTime(0.25);
  return [x0, y0, z0];
}, ids);
await page.evaluate((ids) => {
  const { inv, audio } = window.game;
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.OAK_DOOR, count: 3 };
  inv.slots[1] = { id: ids.PLANKS, count: 6 };
  // Record the sounds played.
  window.sounds = [];
  const play = audio.play.bind(audio);
  audio.play = (name, opts) => { window.sounds.push([name, opts]); return play(name, opts); };
}, ids);
await frames(10);
await play();
await page.keyboard.press('Digit1');

// ---------- placing ----------
// A wall across z = Z - 2 with a doorway at X; the door goes in the doorway, placed from the south.
const D = [X, Y, Z - 2], DU = [X, Y + 1, Z - 2];
await page.evaluate(([X, Y, Z, ids]) => {
  const { world } = window.game;
  for (let dx = -4; dx <= 4; dx++) if (dx) for (let dy = 0; dy < 3; dy++) world.setBlock(X + dx, Y + dy, Z - 2, ids.COBBLE);
  world.setBlock(X, Y + 2, Z - 2, ids.COBBLE);
}, [X, Y, Z, ids]);
await setPlayer([X + 0.5, Y + 0.01, Z + 0.5]);
check('aiming at the ground in the doorway', await aimAt([X + 0.3, Y, Z - 1.5]) === [X, Y - 1, Z - 2].join());
await rightClick();
const lower = await stateOf(D), upper = await stateOf(DU);
check('right-click on the ground places an Oak Door: two blocks', lower?.half === 'lower' && upper?.half === 'upper', JSON.stringify([lower, upper]));
check('facing the player (south), closed, both halves alike', lower?.facing === 's' && upper?.facing === 's' && !lower.open && !upper.open
  && lower.hinge === upper.hinge, JSON.stringify(lower));
check('one door fewer in the inventory', await count(ids.OAK_DOOR) === 2);
check('a held right-click does not build onto the door', await (async () => {
  await aimAt([X + 0.5, Y + 0.5, Z - 1.1]);
  await page.dispatchEvent('#game', 'mousedown', { button: 2 });
  await wait(600);
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })));
  await frames(2);
  const st = await stateOf(D);
  // The press toggled it once; nothing was placed against it and no door was used.
  return await count(ids.OAK_DOOR) === 2 && await block([X, Y, Z - 1]) === ids.AIR && st && st.open === true;
})());
// Close it again for the walk (the player is clear of the panel): aim at the open panel, on the
// side of the hinge (left, seen from the south: west).
const openX = (await stateOf(D)).hinge === 'l' ? X + 0.1 : X + 0.9;
check('aiming at the open panel', await aimAt([openX, Y + 0.5, Z - 1.5]) === D.join());
await rightClick();
check('right-click again closes it', (await stateOf(D))?.open === false && (await stateOf(DU))?.open === false);

// ---------- the outline is the panel ----------
const outline = await page.evaluate(async ([X, Y, Z]) => {
  const { BOXES } = await import('/src/blocks.js');
  const h = window.game.lookHit();
  const b = h && h.block;
  return b && { hit: b.hit, box: JSON.stringify(b.box), panel: JSON.stringify(BOXES[b.id][0]), outline: JSON.stringify(window.game.renderer.outlineBox) };
}, [X, Y, Z]);
await frames(3);
const drawn = await page.evaluate(() => JSON.stringify(window.game.renderer.outlineBox));
check('the aim box is the closed panel on the south side of the cell', outline && outline.box === outline.panel
  && outline.box === JSON.stringify([[0, 0, 13 / 16], [1, 1, 1]]), JSON.stringify(outline));
check('and the outline drawn is that box', drawn === outline.panel, drawn);

// ---------- walking ----------
await setPlayer([X + 0.5, Y + 0.01, Z + 0.5], 0, 0);
await frames(3);
let pos = await walk(15000, Z - 2.5);
// The closed panel lies along the south side of the cell (z = Z - 2 + 13/16 .. Z - 1); the player
// is 0.3 either side of its centre.
check('walking north into the closed door stops at its panel', Math.abs(pos[2] - (Z - 1 + 0.3)) < 0.01, pos.map((v) => v.toFixed(3)).join());
await aimAt([X + 0.5, Y + 1.2, Z - 1.1]);
await rightClick();
check('right-click opens it: both halves', (await stateOf(D))?.open === true && (await stateOf(DU))?.open === true);
const sound = await page.evaluate(() => window.sounds.filter(([n]) => n === 'door').pop());
check('and plays the door sound (wood, open)', sound && sound[1].mat === 'wood' && sound[1].open === true && Array.isArray(sound[1].pos), JSON.stringify(sound));
await page.evaluate(() => { window.game.player.yaw = 0; window.game.player.pitch = 0; });
pos = await walk(15000, Z - 2.5);
check('and the player walks through the open door', pos[2] < Z - 2.5, pos.map((v) => v.toFixed(3)).join());

// ---------- a door does not close on the player ----------
// Stand in the doorway on the closed panel's line (south part of the cell), then right-click the open panel.
const hinge = (await stateOf(D)).hinge;
// Facing south, seen from the south, left is west: hinge left opens to the west panel (x 0..3/16).
const panelX = hinge === 'l' ? X + 0.1 : X + 0.9;
await setPlayer([X + 0.5, Y + 0.01, Z - 2 + 0.88]);
await frames(3);
check('aiming at the open panel from the doorway', await aimAt([panelX, Y + 1.2, Z - 2 + 0.5]) === DU.join());
const soundsBefore = await page.evaluate(() => window.sounds.length);
await rightClick();
check('right-clicking it with the player in the doorway leaves it open', (await stateOf(D))?.open === true && (await stateOf(DU))?.open === true);
check('and plays no door sound', await page.evaluate((n) => window.sounds.slice(n).every(([s]) => s !== 'door'), soundsBefore));

// ---------- a low ceiling ----------
const C = [X + 2, Y, Z + 2];
await page.evaluate(([c, ids]) => window.game.world.setBlock(c[0], c[1] + 1, c[2], ids.STONE), [C, ids]);
await setPlayer([X + 2.5, Y + 0.01, Z + 4.5]);
await frames(2);
check('aiming at the ground under the low ceiling', await aimAt([C[0] + 0.5, Y, C[2] + 0.5]) === [C[0], Y - 1, C[2]].join());
await rightClick();
{
  const [c, n] = [await block(C), await count(ids.OAK_DOOR)];
  check('a door under a low ceiling is not placed and not used up', c === ids.AIR && n === 2, `block ${c}, doors ${n}`);
}

// ---------- save and reload with the door open ----------
const openIds = [await block(D), await block(DU)];
await page.reload();
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
await frames(5);
check('after saving and reloading, the door is still open', JSON.stringify([await block(D), await block(DU)]) === JSON.stringify(openIds)
  && (await stateOf(D))?.open === true, JSON.stringify(openIds));
await page.evaluate(() => {
  const { entities, audio } = window.game;
  entities.items.length = 0; entities.mobs.length = 0;
  window.sounds = [];
  const p = audio.play.bind(audio);
  audio.play = (name, opts) => { window.sounds.push([name, opts]); return p(name, opts); };
});
await play();

// ---------- breaking: one door in Survival, none in Creative ----------
// Far enough that nothing is picked up while counting.
await setPlayer([X + 0.5, Y + 0.01, Z + 6.5]);
const broke = await page.evaluate(async ([D, DU, ids]) => {
  const { world, entities, breakBlock, inv } = window.game;
  entities.items.length = 0;
  const held = inv.countOf(ids.OAK_DOOR);
  breakBlock({ hit: DU, id: world.getBlock(...DU) });
  await new Promise((r) => setTimeout(r, 400));
  return {
    cells: [world.getBlock(...D), world.getBlock(...DU)],
    doors: entities.items.filter((it) => it.id === ids.OAK_DOOR).reduce((n, it) => n + it.count, 0) + inv.countOf(ids.OAK_DOOR) - held,
    other: entities.items.filter((it) => it.id !== ids.OAK_DOOR).length,
  };
}, [D, DU, ids]);
check('breaking the upper half in Survival: both halves go and one door item drops', broke.cells.every((c) => c === ids.AIR)
  && broke.doors === 1 && broke.other === 0, JSON.stringify(broke));
const creative = await page.evaluate(async ([D, DU, ids]) => {
  const { world, entities, breakBlock, player } = window.game;
  const { withState } = await import('/src/blocks.js');
  world.setBlock(...D, ids.OAK_DOOR);
  world.setBlock(...DU, withState(ids.OAK_DOOR, { half: 'upper' }));
  entities.items.length = 0;
  player.mode = 'creative';
  breakBlock({ hit: D, id: world.getBlock(...D) });
  await new Promise((r) => setTimeout(r, 400));
  player.mode = 'survival';
  return { cells: [world.getBlock(...D), world.getBlock(...DU)], items: entities.items.length };
}, [D, DU, ids]);
check('in Creative both halves go and nothing drops', creative.cells.every((c) => c === ids.AIR) && creative.items === 0, JSON.stringify(creative));

// ---------- crafting ----------
const TABLE = [X - 3, Y, Z + 3];
await page.evaluate(([t, ids]) => {
  const { world, inv } = window.game;
  world.setBlock(...t, ids.CRAFTING_TABLE);
  inv.slots.fill(null);
  inv.slots[0] = { id: ids.PLANKS, count: 6 };
}, [TABLE, ids]);
await page.evaluate((p) => window.game.openBlock(...p), TABLE);
await page.waitForFunction(() => window.game.state === 'inventory', null, { timeout: 10000 });
const row = `#bs-recipes .recipe[data-out="${ids.OAK_DOOR}"]`;
check('the Oak Door is in the table\'s book and can be made', await page.$eval(row, (r) => !r.disabled && r.classList.contains('ok')).catch(() => false));
await page.click(row);
check('clicking it lays out six planks', await page.evaluate((id) => window.game.ui.tableGrid.result()?.out[0] === id, ids.OAK_DOOR));
await page.click('#bs-out .slot');
await page.click('#bs-hotbar .slot:nth-child(2)');
check('taking the output gives three doors for six planks', await count(ids.OAK_DOOR) === 3 && await count(ids.PLANKS) === 0);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.game.ui.screen === null, null, { timeout: 10000 }).catch(() => {});
if (await page.evaluate(() => window.game.state !== 'playing')) await play();

// ---------- ladders (section 5, task 5) ----------
// A cobble pillar six high at x = X + 3 with a platform on top to the east; six ladders placed by
// right-click on its west side, from the bottom up; holding W climbs them onto the top.
const LX = X + 3, LZ = Z;
await page.evaluate(([X, Y, Z, LX, LZ, ids, ladder]) => {
  const { world, inv, entities } = window.game;
  for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) {
    world.setBlock(X + dx, Y - 1, Z + dz, ids.GRASS);
    for (let y = Y; y < Y + 8; y++) world.setBlock(X + dx, y, Z + dz, ids.AIR);
  }
  for (let y = Y; y < Y + 6; y++) world.setBlock(LX, y, LZ, ids.COBBLE);
  for (let dx = 1; dx <= 3; dx++) for (let dz = -1; dz <= 1; dz++) world.setBlock(LX + dx, Y + 5, LZ + dz, ids.COBBLE);
  inv.slots.fill(null);
  inv.slots[0] = { id: ladder, count: 8 };
  entities.items.length = 0;
}, [X, Y, Z, LX, LZ, ids, await page.evaluate(async () => (await import('/src/blocks.js')).B.LADDER)]);
const L = await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  return { LADDER: B.LADDER, E: B.LADDER_E, TRAP: B.OAK_TRAPDOOR };
});
await page.keyboard.press('Digit1');
await setPlayer([LX - 1.5, Y + 0.01, LZ + 0.5]);
await frames(3);
const placedLadders = [];
for (let k = 0; k < 6; k++) {
  const aimed = await aimAt([LX, Y + k + 0.5, LZ + 0.5]);
  await rightClick();
  placedLadders.push([aimed, await block([LX - 1, Y + k, LZ])]);
}
check('six ladders placed by right-click on the pillar\'s west side, hung on it (LADDER_E)',
  placedLadders.every(([aimed, id], k) => aimed === [LX, Y + k, LZ].join() && id === L.E), JSON.stringify(placedLadders));
check('six ladders used', await count(L.LADDER) === 2);
// A click on the top of the ground places no ladder.
await aimAt([LX - 2.5, Y, LZ + 1.5]);
await rightClick();
check('a ladder is not placed on top of a block', await block([LX - 3, Y, LZ + 1]) === ids.AIR && await count(L.LADDER) === 2);
// The outline of a ladder, aimed at from the side (south-west), is its 2 px panel.
await setPlayer([LX - 2.5, Y + 0.01, LZ + 2.5]);
await frames(2);
check('aiming at a ladder from the side', await aimAt([LX - 0.06, Y + 1.5, LZ + 0.5]) === [LX - 1, Y + 1, LZ].join());
await frames(3);
{
  const o = await page.evaluate(() => {
    const h = window.game.lookHit();
    return { box: JSON.stringify(h && h.block && h.block.box), outline: JSON.stringify(window.game.renderer.outlineBox) };
  });
  const want = JSON.stringify([[14 / 16, 0, 0], [1, 1, 1]]);
  check('a ladder\'s aim box and outline are the 2 px panel against its wall', o.box === want && o.outline === want, JSON.stringify(o));
}
await page.screenshot({ path: path.join(SHOTS, 'ladder-outline-side.png') });
console.log(`  screenshot: ${path.join(SHOTS, 'ladder-outline-side.png')}`);
// Climb: face east at the foot of the ladder, hold W until on the platform.
await setPlayer([LX - 0.5, Y + 0.01, LZ + 0.5], -Math.PI / 2, 0);
await frames(3);
await page.keyboard.down('KeyW');
const climbed = await page.waitForFunction(([LX, Y]) => {
  const p = window.game.player;
  return p.onGround && p.pos[1] > Y + 5.9 && p.pos[0] > LX + 0.2;
}, [LX, Y], { timeout: 60000, polling: 'raf' }).then(() => true).catch(() => false);
await page.keyboard.up('KeyW');
await frames(3);
{
  const p = await page.evaluate(() => [...window.game.player.pos, window.game.player.health]);
  check('holding W climbs the ladder onto the top', climbed && Math.abs(p[1] - (Y + 6)) < 0.05, p.map((v) => v.toFixed(3)).join());
  check('without being hurt', p[3] === 20, String(p[3]));
}

// ---------- trapdoors ----------
// A hole two deep at (TX, Y - 1, TZ); a trapdoor placed by right-click high on the hole's far (east)
// side goes in the top half of the hole's top cell, facing east, flush with the ground.
const [TX, TZ] = [X - 3, Z + 2];
await page.evaluate(([TX, Y, TZ, ids, trap]) => {
  const { world, inv } = window.game;
  world.setBlock(TX, Y - 1, TZ, ids.AIR);
  world.setBlock(TX, Y - 2, TZ, ids.AIR);
  inv.slots[1] = { id: trap, count: 2 };
}, [TX, Y, TZ, ids, L.TRAP]);
await page.keyboard.press('Digit2');
await setPlayer([TX - 1.5, Y + 0.01, TZ + 0.5]);
await frames(3);
check('aiming at the upper half of the hole\'s east side', await aimAt([TX + 1, Y - 0.25, TZ + 0.5]) === [TX + 1, Y - 1, TZ].join());
await rightClick();
check('right-click puts a closed top trapdoor there, facing east',
  JSON.stringify(await stateOf([TX, Y - 1, TZ])) === JSON.stringify({ half: 'top', facing: 'e', open: false }), JSON.stringify(await stateOf([TX, Y - 1, TZ])));
check('one trapdoor used', await count(L.TRAP) === 1);
// Stand on it and open it: the player falls through to the bottom of the hole.
await setPlayer([TX + 0.5, Y + 0.3, TZ + 0.5]);
await frames(10);
{
  const y = await page.evaluate(() => window.game.player.pos[1]);
  check('the player stands on the closed trapdoor', Math.abs(y - Y) < 0.01, y.toFixed(3));
}
await setPlayer([TX + 0.32, Y + 0.01, TZ + 0.5]); // clear of the east side, where it stands when open
await frames(5);
await aimAt([TX + 0.5, Y, TZ + 0.5]);
await rightClick();
check('right-click opens it, with the door sound', (await stateOf([TX, Y - 1, TZ]))?.open === true
  && await page.evaluate(() => window.sounds.some(([s, o]) => s === 'door' && o.open)));
await page.waitForFunction((Y) => window.game.player.onGround && window.game.player.pos[1] < Y - 1.9, Y, { timeout: 20000, polling: 'raf' }).catch(() => {});
{
  const y = await page.evaluate(() => window.game.player.pos[1]);
  check('and the player falls through it to the bottom of the hole', Math.abs(y - (Y - 2)) < 0.01, y.toFixed(3));
}
// A bottom trapdoor facing east on the ground: with the player standing on its east edge (where
// the open hatch would stand) right-click does nothing; opened, it does not close onto the player
// standing in its cell.
const T2 = [TX + 3, Y, TZ];
await page.evaluate(async ([T2]) => {
  const { B, withState } = await import('/src/blocks.js');
  window.game.world.setBlock(...T2, withState(B.OAK_TRAPDOOR, { facing: 'e' }));
}, [T2]);
await setPlayer([T2[0] + 0.75, Y + 0.3, T2[2] + 0.5]);
await frames(10);
let n0 = await page.evaluate(() => window.sounds.length);
await aimAt([T2[0] + 0.3, Y + 0.1, T2[2] + 0.5]);
await rightClick();
{
  const st = await stateOf(T2);
  check('a trapdoor does not open onto the player', st?.open === false
    && await page.evaluate((n) => window.sounds.slice(n).every(([s]) => s !== 'door'), n0), JSON.stringify(st));
}
await setPlayer([T2[0] - 0.6, Y + 0.01, T2[2] + 0.5]);
await frames(5);
await aimAt([T2[0] + 0.5, Y + 0.1, T2[2] + 0.5]);
await rightClick();
check('clear of it, right-click opens it', (await stateOf(T2))?.open === true, JSON.stringify(await stateOf(T2)));
await setPlayer([T2[0] + 0.4, Y + 0.01, T2[2] + 0.5]);
await frames(5);
n0 = await page.evaluate(() => window.sounds.length);
await aimAt([T2[0] + 0.9, Y + 0.5, T2[2] + 0.5]);
await rightClick();
{
  const st = await stateOf(T2);
  check('and it does not close onto the player standing in its cell', st?.open === true
    && await page.evaluate((n) => window.sounds.slice(n).every(([s]) => s !== 'door'), n0), JSON.stringify(st));
}

// ---------- pictures: ladders and trapdoors ----------
await page.evaluate(async ([X, Y, Z, LX, LZ, ids]) => {
  const { world } = window.game;
  const { B, withState } = await import('/src/blocks.js');
  // A torch beside the ladder run; a three-high wall west of the pillar with ladders round a corner.
  world.setBlock(LX - 1, Y + 2, LZ + 1, B.WALL_TORCH_E);
  world.setBlock(LX, Y + 2, LZ + 1, ids.COBBLE);
  for (let y = Y; y < Y + 3; y++) {
    world.setBlock(X - 5, y, Z - 4, ids.COBBLE);
    world.setBlock(X - 5, y, Z - 3, B.LADDER_N); // on the south side
    world.setBlock(X - 4, y, Z - 4, B.LADDER_W); // on the east side
  }
  // Trapdoors on a row of posts: flat (bottom, top) and upright (open), closed and open.
  const row = [[{ half: 'bottom' }, B.OAK_TRAPDOOR], [{ half: 'top' }, B.BIRCH_TRAPDOOR], [{ half: 'bottom', open: true, facing: 'n' }, B.PINE_TRAPDOOR],
    [{ half: 'top', open: true, facing: 'e' }, B.ACACIA_TRAPDOOR], [{ half: 'bottom' }, B.MANGROVE_TRAPDOOR], [{ half: 'top' }, B.MAPLE_TRAPDOOR]];
  row.forEach(([st, id], i) => world.setBlock(X - 4 + 2 * i, Y, Z + 5, withState(id, st)));
  for (let i = 0; i < 6; i++) world.setBlock(X - 4 + 2 * i, Y + 1, Z + 6, ids.COBBLE);
  window.game.entities.items.length = 0;
  window.game.setTime(0.25);
}, [X, Y, Z, LX, LZ, ids]);
const look = async (name, pos, q) => {
  await setPlayer(pos);
  const hit = await aimAt(q);
  await frames(30);
  await page.screenshot({ path: path.join(SHOTS, name) });
  console.log(`  screenshot: ${path.join(SHOTS, name)} (aimed at ${hit})`);
  return hit;
};
await page.evaluate(() => { window.game.ui.toast = () => {}; });
await look('ladder-run-torch.png', [LX - 3.5, Y + 0.01, LZ + 0.5], [LX - 0.1, Y + 2.5, LZ + 0.5]);
await look('ladder-corner.png', [X - 2, Y + 0.01, Z - 1], [X - 4.5, Y + 1.5, Z - 3.5]);
await look('trapdoors-row.png', [X + 1, Y + 0.01, Z + 1.5], [X + 1, Y, Z + 5]);
await look('trapdoor-closed-outline.png', [X - 4 + 0.5, Y + 0.01, Z + 3], [X - 3.5, Y + 0.1, Z + 5.5]);
await look('trapdoor-top-outline.png', [X - 2 + 0.5, Y + 0.01, Z + 3], [X - 1.5, Y + 0.95, Z + 5.5]);
await look('trapdoor-open-outline.png', [X + 0.5, Y + 0.01, Z + 3], [X + 0.5, Y + 0.6, Z + 5.1]);

// ---------- pictures: a row of doors ----------
// A wall along z = Z - 3 from X - 6 to X + 6; doorways hold, west to east: an oak door closed and
// one open hinged left, a birch pair (double doors) both open (then both closed), an acacia door open hinged right,
// and an iron door closed and one open. All face south (placed from the south side).
await page.evaluate(async ([X, Y, Z, ids]) => {
  const { world } = window.game;
  const { withState } = await import('/src/blocks.js');
  for (let dx = -7; dx <= 7; dx++) for (let dz = -12; dz <= 7; dz++) {
    world.setBlock(X + dx, Y - 1, Z + dz, ids.GRASS);
    for (let y = Y; y < Y + 5; y++) world.setBlock(X + dx, y, Z + dz, ids.AIR);
  }
  for (let dx = -7; dx <= 7; dx++) for (let dy = 0; dy < 3; dy++) world.setBlock(X + dx, Y + dy, Z - 3, ids.PLANKS);
  const door = (dx, id, st) => {
    const lo = withState(id, { facing: 's', ...st });
    world.setBlock(X + dx, Y, Z - 3, lo);
    world.setBlock(X + dx, Y + 1, Z - 3, withState(lo, { half: 'upper' }));
  };
  door(-6, ids.OAK_DOOR, { hinge: 'l' });
  door(-4, ids.OAK_DOOR, { hinge: 'l', open: true });
  // A pair: hinged on their outer sides (west door left, east door right, seen from the south).
  door(-2, ids.BIRCH_DOOR, { hinge: 'l', open: true });
  door(-1, ids.BIRCH_DOOR, { hinge: 'r', open: true });
  door(1, ids.ACACIA_DOOR, { hinge: 'r', open: true });
  door(3, ids.IRON_DOOR, { hinge: 'l' });
  door(5, ids.IRON_DOOR, { hinge: 'r', open: true });
  window.game.entities.items.length = 0;
  window.game.setTime(0.25);
}, [X, Y, Z, ids]);
const shot = async (name, pos, q) => {
  await setPlayer(pos);
  await aimAt(q);
  await frames(30);
  await page.screenshot({ path: path.join(SHOTS, name) });
  console.log(`  screenshot: ${path.join(SHOTS, name)}`);
};
await page.evaluate(() => { window.game.ui.toast = () => {}; });
await shot('doors-south-wide.png', [X + 0.5, Y + 0.01, Z + 5.5], [X + 0.5, Y + 1, Z - 3]);
await shot('doors-south-oak.png', [X - 4.5, Y + 0.01, Z + 0.5], [X - 5.5 + 0.5, Y + 1.2, Z - 2.1]);
await shot('doors-south-iron.png', [X + 4, Y + 0.01, Z + 0.5], [X + 3.5, Y + 1.2, Z - 2.1]);
await shot('doors-south-pair.png', [X - 1, Y + 0.01, Z + 0.5], [X - 1.5, Y + 1.5, Z - 2.5]);
await shot('doors-north-wide.png', [X + 0.5, Y + 0.01, Z - 9.5], [X + 0.5, Y + 1, Z - 3]);
await shot('doors-north-pair.png', [X - 1, Y + 0.01, Z - 6], [X - 1, Y + 1.2, Z - 2.5]);
// The pair closed, from both sides.
await page.evaluate(async ([X, Y, Z]) => {
  const { toggleAt } = await import('/src/doors.js');
  for (const dx of [-2, -1]) toggleAt(window.game.world, X + dx, Y, Z - 3, () => false);
}, [X, Y, Z]);
await shot('doors-south-pair-closed.png', [X - 1, Y + 0.01, Z + 0.5], [X - 1, Y + 1.2, Z - 2.1]);
await shot('doors-north-pair-closed.png', [X - 1, Y + 0.01, Z - 6], [X - 1, Y + 1.2, Z - 2.9]);
// The open oak door hinged left (facing south: its panel on the west side, x 0..3/16 of its cell),
// aimed at from the south-east through the doorway.
await setPlayer([X - 2.5, Y + 0.01, Z + 0.5]);
check('aiming at the open door\'s panel for its picture', await aimAt([X - 4 + 0.09, Y + 1.2, Z - 2.5]) === [X - 4, Y + 1, Z - 3].join());
await frames(30);
await page.screenshot({ path: path.join(SHOTS, 'doors-outline-open.png') });
console.log(`  screenshot: ${path.join(SHOTS, 'doors-outline-open.png')}`);
// The hotbar with the nine door icons.
await page.evaluate(async () => {
  const { B } = await import('/src/blocks.js');
  const { inv, ui } = window.game;
  inv.slots.fill(null);
  ['OAK', 'BIRCH', 'PINE', 'REDWOOD', 'ACACIA', 'PALM', 'MANGROVE', 'MAPLE', 'IRON'].forEach((k, i) => { inv.slots[i] = { id: B[`${k}_DOOR`], count: 1 }; });
  ui.renderHotbar();
});
await shot('doors-icons.png', [X + 0.5, Y + 0.01, Z + 5.5], [X + 0.5, Y + 1, Z - 3]);

check('no errors logged', errors.length === 0, errors.join(' | '));
await g.close();
summary();

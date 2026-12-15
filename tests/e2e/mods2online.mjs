// Haven Unbound online (mods 3.x, mod API 2.0): a server in this process runs all 16 mods, and
// three games in one browser play on it. Ada and Bo have the whole pack; Cy has it without the
// minimap, which is a client mod. Checks that what a mod does for a player is done for that player
// only: blocks spent, tools worn, rides, travel, achievements; that machines belong to the world;
// and that the bushes and flowers the mods grow are the same blocks in a player's game as on the
// server.
//
//   BLOCKHAVEN_MODS=<Blockhaven-Mods>/mods node tests/e2e/mods2online.mjs
//
// Most actions are sent as the player's own engine actions on the server (what their game would
// send); the lift is ridden with the keyboard, since its client side starts the ride.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startPages, startServer, check, summary, shot } from './lib.mjs';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';
import { breakBlock, toHit } from '../../src/engine/blocks-rules.js';
import { emitServer, setModLog } from '../../src/modding.js';
import { EV } from '../../src/engine/events.js';

const MODS = process.env.BLOCKHAVEN_MODS;
if (!MODS || !fs.existsSync(MODS)) { console.log('SKIP: set BLOCKHAVEN_MODS to the mods/ folder of a Blockhaven-Mods checkout'); process.exit(0); }
const man = {};
for (const id of fs.readdirSync(MODS).sort()) {
  const f = path.join(MODS, id, 'blockhaven.mod.json');
  if (fs.existsSync(f)) man[id] = JSON.parse(fs.readFileSync(f, 'utf8'));
}
// Dependencies first, as the launcher orders them.
const order = [], seen = new Set();
const visit = (id) => {
  if (seen.has(id) || !man[id]) return;
  seen.add(id);
  for (const d of Object.keys({ ...man[id].dependencies, ...man[id].optionalDependencies })) visit(d);
  order.push(id);
};
Object.keys(man).forEach(visit);
const J = (x) => JSON.stringify(x);

const manifest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bh-mods2online-')), 'mods.json');
fs.writeFileSync(manifest, J({ schemaVersion: 1, mods: order.map((id) => ({ id, name: man[id].name, version: man[id].version, path: path.join(MODS, id), entrypoints: man[id].entrypoints })) }));
const hostScript = (ids) => `(() => {
  window.blockhavenHost = { mods: ${J(ids.map((id) => ({ id, name: man[id].name, version: man[id].version, modApi: man[id].modApi, environment: man[id].environment || 'both', entrypoints: man[id].entrypoints })))}
    .map((m) => ({ ...m, base: location.origin + '/_mods/' + m.id + '/' })), playerName: 'Tester' };
  window.__toasts = [];
})();`;

const server = await startServer({ mods: manifest, gen: null, seed: 5 });
// What the server would log about a mod's handler failing (a failed handler is switched off for good).
const modErrors = [];
setModLog((text) => modErrors.push(String(text)));
const q = (name) => `?join=${encodeURIComponent(server.url)}&invite=${encodeURIComponent(server.invite(name))}&name=${name}`;
let close = async () => {};
try {
  const started = await startPages([q('Ada'), q('Bo'), q('Cy')], { modsDir: path.resolve(MODS), init: [hostScript(order), hostScript(order), hostScript(order.filter((id) => id !== 'cartographer_hud'))] });
  close = started.close;
  const [A, Bp, C] = started.pages.map((p) => p.page);
  const errors = started.pages.map((p) => p.errors);
  const { engine } = server.host;
  const world = engine.world;
  const [idA, idB, idC] = await Promise.all([A, Bp, C].map((p) => p.evaluate(() => window.game.remote.you)));
  const psA = engine.players.get(idA), psB = engine.players.get(idB);
  const info = server.host.info;
  check('three games joined a server running all 16 mods; the one without the minimap (a client mod) was let in',
    Boolean(psA && psB && idC) && server.host.online().length === 3 && info.mods.length === 16 && info.failedMods.length === 0,
    J({ online: server.host.online().length, mods: info.mods.length, failed: info.failedMods }));

  const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, timeout = 15000) => { for (const end = Date.now() + timeout; Date.now() < end;) { if (fn()) return true; await wait(100); } return false; };
  for (const p of [A, Bp]) {
    await p.evaluate(() => { const ui = window.game.ui, show = ui.toast.bind(ui); ui.toast = (text) => { window.__toasts.push(text); show(text); }; });
  }
  const toasts = (p) => p.evaluate(() => window.__toasts);
  const mid = (key) => engine.ids.blocks[key] ?? engine.ids.items[key];
  const has = (ps, key) => ps.tracker.has(key);
  const count = (ps, id) => ps.inv.countOf(id);
  /** Give a player this and nothing else: the first stack in hand. */
  const give = (ps, ...stacks) => {
    ps.inv.slots.fill(null);
    stacks.forEach((s, i) => { ps.inv.slots[i === 0 ? ps.selected : (ps.selected + i) % 9] = { ...s }; });
    engine.send(ps.id, EV.INVENTORY);
  };
  /** Stand a player on the block at p (their game is told). */
  const stand = (ps, p) => server.host.teleport(ps.id, [p[0] + 0.5, p[1] + 1, p[2] + 0.5]);
  /** The player's right-click on the top of the block at p (or on nothing), as their game sends it. */
  const use = (ps, p, sneaking = false) => engine.act(ps.id, { t: 'use', hit: p ? { x: p[0], y: p[1], z: p[2], id: world.getBlock(...p), normal: [0, 1, 0] } : null, sneaking });
  /** The player places the held block on top of the block at p. */
  const place = (ps, p) => engine.act(ps.id, { t: 'place', hit: { x: p[0], y: p[1], z: p[2], id: world.getBlock(...p), normal: [0, 1, 0], point: [p[0] + 0.5, p[1] + 1, p[2] + 0.5] } });
  const sees = (page, p, id) => until(page, ([s, want]) => window.game.world.getBlock(...s) === want, [p, id]);

  for (const ps of [psA, psB]) engine.act(ps.id, { t: 'mode', mode: 'survival' });

  // ---- Bushes and flowers: the same blocks on the server and in a player's game ----
  // Before anything is built: every wild bush and flower the server has near Ada is that block in
  // Ada's game, and her game has none the server lacks.
  const FLORA = ['lavender', 'bluebell', 'marigold', 'snowdrop', 'heather', 'marsh_iris', 'fire_lily'].map((k) => mid(`verdant_wilds:${k}`));
  const grown = new Set([mid('hearthside_kitchen:berry_bush~wild'), ...FLORA]);
  const at0 = psA.body.pos.map(Math.floor);
  const R = 40;
  const found = [];
  for (let x = at0[0] - R; x <= at0[0] + R; x++) for (let z = at0[2] - R; z <= at0[2] + R; z++) {
    if (!world.getChunk(x >> 4, z >> 4)) continue;
    for (let y = 20; y < 260; y++) { const b = world.getBlock(x, y, z); if (grown.has(b)) found.push([x, y, z, b]); }
  }
  await until(A, ([x, z, r]) => { for (const dx of [-r, r]) for (const dz of [-r, r]) if (!window.game.world.getChunk((x + dx) >> 4, (z + dz) >> 4)) return false; return true; }, [at0[0], at0[2], R], 60000);
  const mirror = await A.evaluate(({ found, ids, box }) => {
    const w = window.game.world, want = new Set(ids);
    const differ = found.filter(([x, y, z, b]) => w.getBlock(x, y, z) !== b).length;
    const have = new Set(found.map(([x, y, z]) => `${x},${y},${z}`));
    let extra = 0;
    for (let x = box[0]; x <= box[1]; x++) for (let z = box[2]; z <= box[3]; z++) {
      if (!w.getChunk(x >> 4, z >> 4)) continue;
      for (let y = 20; y < 260; y++) if (want.has(w.getBlock(x, y, z)) && !have.has(`${x},${y},${z}`)) extra++;
    }
    return { differ, extra };
  }, { found, ids: [...grown], box: [at0[0] - R, at0[0] + R, at0[2] - R, at0[2] + R] });
  check('the wild bushes and flowers the server grew near Ada are the same blocks in her game, and her game grew no others',
    found.length > 0 && mirror.differ === 0 && mirror.extra === 0, J({ onServer: found.length, ...mirror }));

  // ---- A floor in the sky to work on ----
  const Y = 300, X0 = at0[0], Z0 = at0[2];
  for (let x = X0 - 12; x <= X0 + 30; x++) for (let z = Z0 - 12; z <= Z0 + 12; z++) world.setBlock(x, Y, z, B.STONE);
  // A player is stood on the floor only once their game has it, or they would fall through.
  await sees(A, [X0 + 30, Y, Z0 + 12], B.STONE);
  await sees(Bp, [X0 + 30, Y, Z0 + 12], B.STONE);
  /** Wait until a player's game has them standing still where the server put them. */
  const settled = (page, ps) => until(page, (y) => Math.abs(window.game.player.pos[1] - y) < 0.05 && Math.abs(window.game.player.vel[1]) < 0.01, ps.body.pos[1], 10000);
  stand(psA, [X0, Y, Z0]);
  stand(psB, [X0 + 2, Y, Z0 + 8]);
  await settled(A, psA);
  await settled(Bp, psB);
  const homeB = [...psB.body.pos];

  // ---- A machine is the world's: Ada places a generator, it fills, Bo opens it ----
  const GEN = mid('brassworks:cobble_generator');
  const gp = [X0 + 2, Y + 1, Z0];
  give(psA, { id: GEN, count: 1 });
  const placedGen = place(psA, [gp[0], Y, gp[2]]);
  const cobbleIn = (data) => { const slots = Array.isArray(data) ? data : data?.slots ?? []; return slots.reduce((n, x) => n + (x && x.id === B.COBBLE ? x.count : 0), 0); };
  const filled = await waitFor(() => cobbleIn(world.dataAt(...gp)) >= 1, 12000);
  stand(psB, [gp[0], Y, gp[2] + 2]);
  const opened = engine.act(idB, { t: 'screen.open', kind: 'chest', pos: gp });
  const boFinds = opened && cobbleIn(psB.screen?.data);
  engine.act(idB, { t: 'screen.close' });
  const rec = engine.modData.brassworks?.machines?.[gp.join(',')];
  check('Ada places a cobblestone generator: it is hers on the server, it fills by itself, and Bo, opening it, finds the cobblestone',
    placedGen && world.getBlock(...gp) === GEN && rec?.owner === 'Ada' && filled && boFinds >= 1 && await sees(Bp, gp, GEN), J({ placedGen, rec, filled, opened, boFinds }));

  // ---- The builder's wand spends the blocks of the player who used it ----
  const WAND = mid('builders_wand:builders_wand');
  const wp = [X0 + 6, Y + 1, Z0 + 6];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) world.setBlock(wp[0] + dx, wp[1], wp[2] + dz, B.COBBLE);
  give(psA, { id: B.STONE, count: 1 }, { id: B.COBBLE, count: 20 });
  give(psB, { id: WAND, count: 1 }, { id: B.COBBLE, count: 20 });
  stand(psB, [wp[0], wp[1] + 3, wp[2]]); // above the patch, looking down at it
  psB.body.pitch = -Math.PI / 2 + 0.01;
  const wandUse = use(psB, wp);
  const copies = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) copies.push(world.getBlock(wp[0] + dx, wp[1] + 1, wp[2] + dz));
  check('Bo uses the builder\'s wand on a 3 x 3 patch: nine copies, paid from Bo\'s blocks, none of Ada\'s; both see them; Wide Strokes is Bo\'s only',
    copies.every((b) => b === B.COBBLE) && count(psB, B.COBBLE) === 11 && count(psA, B.COBBLE) === 20
    && await sees(A, [wp[0] + 1, wp[1] + 1, wp[2] + 1], B.COBBLE) && await sees(Bp, [wp[0] - 1, wp[1] + 1, wp[2] - 1], B.COBBLE)
    && has(psB, 'builders_wand:wide_strokes') && !has(psA, 'builders_wand:wide_strokes'),
    J({ wandUse, copies, bo: count(psB, B.COBBLE), ada: count(psA, B.COBBLE) }));
  stand(psB, [X0 + 2, Y, Z0 + 8]);

  // ---- Felling wears the axe of the player who cut ----
  const tp = [X0 + 12, Y + 1, Z0];
  for (let dy = 0; dy < 6; dy++) world.setBlock(tp[0], tp[1] + dy, tp[2], B.LOG);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) world.setBlock(tp[0] + dx, tp[1] + 6, tp[2] + dz, B.LEAVES);
  give(psA, { id: I.AXE_IRON, count: 1, dur: 200 });
  give(psB, { id: I.AXE_IRON, count: 1, dur: 200 });
  stand(psA, [tp[0] + 1, Y, tp[2]]);
  psA.sneaking = false;
  breakBlock(engine, psA, toHit({ x: tp[0], y: tp[1], z: tp[2], id: B.LOG, normal: [1, 0, 0] }));
  let logsLeft = 0;
  for (let dy = 0; dy < 6; dy++) if (world.getBlock(tp[0], tp[1] + dy, tp[2]) === B.LOG) logsLeft++;
  const durA = psA.inv.slots[psA.selected]?.dur, durB = psB.inv.slots[psB.selected]?.dur;
  check('Ada cuts the bottom log of a tree with an axe: the whole tree falls, her axe wears by six, Bo\'s axe is untouched',
    logsLeft === 0 && world.getBlock(tp[0], tp[1] + 6, tp[2]) === 0 && durA === 194 && durB === 200, J({ logsLeft, durA, durB }));

  // ---- A lift carries the player who jumped ----
  const LIFT = mid('lift_blocks:lift');
  const lp = [X0 - 6, Y + 1, Z0];
  world.setBlock(...lp, LIFT);
  world.setBlock(lp[0], lp[1] + 12, lp[2], LIFT);
  give(psA);
  stand(psA, lp);
  await sees(A, [lp[0], lp[1] + 12, lp[2]], LIFT);
  const onLift = await settled(A, psA);
  await A.evaluate(() => { document.getElementById('menu').hidden = false; });
  await A.click('#play');
  await until(A, () => window.game.state === 'playing', null, 10000);
  const yB = psB.body.pos[1];
  await A.keyboard.down('Space');
  const rode = await waitFor(() => psA.body.pos[1] > lp[1] + 12.5, 8000);
  await A.keyboard.up('Space');
  const bSees = await until(Bp, ([id, y]) => (window.game.remote.others.get(id)?.pos[1] ?? 0) > y, [idA, lp[1] + 12.5], 8000);
  check('Ada jumps on a lift: she is carried to the lift above (Going Up is hers), Bo stays where Bo is and sees her up there',
    rode && Math.abs(psB.body.pos[1] - yB) < 0.01 && bSees && has(psA, 'lift_blocks:going_up') && !has(psB, 'lift_blocks:going_up'),
    J({ onLift, rode, adaY: psA.body.pos[1], boY: psB.body.pos[1], bSees }));

  // ---- Waystones are shared; the last stone used is each player's own ----
  const STONE = mid('wayfarer_stones:waystone'), SCROLL = mid('wayfarer_stones:return_scroll');
  const s1 = [X0 + 18, Y + 1, Z0 - 6], s2 = [X0 + 26, Y + 1, Z0 + 6];
  give(psA, { id: STONE, count: 2 });
  stand(psA, [s1[0] + 1, Y, s1[2]]);
  const p1 = place(psA, [s1[0], Y, s1[2]]);
  stand(psA, [s2[0] + 1, Y, s2[2]]);
  const p2 = place(psA, [s2[0], Y, s2[2]]);
  const attuned = await until(A, () => window.__toasts.filter((t) => t.startsWith('Waystone "')).length === 2);
  const boTold = (await toasts(Bp)).filter((t) => t.startsWith('Waystone "')).length;
  stand(psA, [s1[0] + 1, Y, s1[2]]);
  give(psA);
  const beforeB = [...psB.body.pos];
  use(psA, s1);
  const arrived = Math.abs(psA.body.pos[0] - (s2[0] + 0.5)) < 0.01 && Math.abs(psA.body.pos[1] - (s2[1] + 1)) < 0.01 && Math.abs(psA.body.pos[2] - (s2[2] + 0.5)) < 0.01;
  check('Ada places two waystones (only she is told) and travels from one to the other: she arrives, Bo does not move, Far Wanderer is hers',
    p1 && p2 && attuned && boTold === 0 && arrived && psB.body.pos.every((v, i) => Math.abs(v - beforeB[i]) < 0.01)
    && has(psA, 'wayfarer_stones:far_wanderer') && !has(psB, 'wayfarer_stones:far_wanderer'), J({ p1, p2, attuned, boTold, ada: psA.body.pos, bo: psB.body.pos }));
  give(psA, { id: SCROLL, count: 2 });
  give(psB, { id: SCROLL, count: 2 });
  stand(psA, [X0, Y, Z0]);
  use(psA, null);
  use(psB, null);
  const backA = Math.abs(psA.body.pos[0] - (s2[0] + 0.5)) < 0.01 && Math.abs(psA.body.pos[2] - (s2[2] + 0.5)) < 0.01;
  const boNone = await until(Bp, () => window.__toasts.includes('You have not used a waystone yet'));
  check('a return scroll takes Ada back to the stone she last arrived at; Bo, who used none, is told so and keeps the scroll and place',
    backA && count(psA, SCROLL) === 1 && boNone && count(psB, SCROLL) === 2 && psB.body.pos.every((v, i) => Math.abs(v - beforeB[i]) < 0.01)
    && engine.modData.wayfarer_stones?.['last:Ada'] === s2.join(',') && engine.modData.wayfarer_stones?.['last:Bo'] === undefined,
    J({ backA, boNone, kept: engine.modData.wayfarer_stones, homeB }));

  // ---- A crafting achievement is the crafter's (the mods hear the engine's craft event) ----
  emitServer('craft', { id: mid('compact_blocks:double_compressed_cobble'), count: 1, player: psA });
  check('Ada crafts double compressed cobblestone: Packed Tight is hers, not Bo\'s', has(psA, 'compact_blocks:packed_tight') && !has(psB, 'compact_blocks:packed_tight'),
    J({ ada: has(psA, 'compact_blocks:packed_tight'), bo: has(psB, 'compact_blocks:packed_tight') }));

  // ---- The minimap is in the games that have it ----
  const panels = await Promise.all([A, Bp, C].map((p) => p.evaluate(() => Boolean(document.querySelector('#mod-panels .mod-panel[data-mod="cartographer_hud"]')))));
  check('Ada and Bo have the minimap panel, Cy (without the mod) has none', panels[0] && panels[1] && !panels[2], J(panels));
  await shot(Bp, 'mods2online-b.png', ' (Bo, with the minimap)');
  const loaded = await Promise.all([A, Bp, C].map((p) => p.evaluate(async () => (await import('/src/modding.js')).loadedMods.filter((m) => !m.ok).map((m) => `${m.id}: ${m.error}`))));
  // ---- A bandage heals who used it, and a player leaving while theirs still works breaks nothing ----
  const BANDAGE = mid('survivalist_kit:bandage');
  const psC = engine.players.get(idC);
  engine.act(idC, { t: 'mode', mode: 'survival' });
  for (const ps of [psA, psB, psC]) { ps.body.health = 10; ps.body.hunger = 10; } // too hungry to heal by themselves
  give(psA, { id: BANDAGE, count: 2 });
  give(psC, { id: BANDAGE, count: 1 });
  use(psA, null);
  use(psC, null);
  const atOnce = [psA.body.health, psB.body.health, psC.body.health];
  await C.context().close(); // Cy leaves with health still to come from the bandage
  const cyLeft = await waitFor(() => server.host.online().length === 2, 10000);
  const mended = await waitFor(() => psA.body.health >= 14, 15000);
  check('Ada\'s bandage heals Ada at once and over time, not Bo; Cy leaves with a bandage still working and nothing on the server fails',
    atOnce[0] === 12 && atOnce[1] === 10 && atOnce[2] === 12 && cyLeft && mended && psB.body.health === 10 && modErrors.length === 0,
    J({ atOnce, cyLeft, ada: psA.body.health, bo: psB.body.health, modErrors }));
  check('no mod failed in any game, no page errors, and no mod handler failed on the server',
    loaded.every((l) => l.length === 0) && errors.every((e) => e.length === 0) && modErrors.length === 0, J({ loaded, errors, modErrors }).slice(0, 600));
} finally {
  await close().catch(() => {});
  await server.stop();
}
summary();

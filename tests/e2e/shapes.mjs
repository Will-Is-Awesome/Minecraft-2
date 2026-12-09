// Slabs and stairs in the running game: walking up a staircase without jumping, slab
// placement and merging, what a top slab drops and picks as, stair facings, and a
// screenshot of the shapes (under BLOCKHAVEN_SHOTS).
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const shots = process.env.BLOCKHAVEN_SHOTS;
const g = await startGame({ query: '?seed=shapes' });
const { page } = g;
try {
  // A stone platform in the air above spawn, with room above it. Returns its corner.
  const base = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player, weather } = window.game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    window.game.setTime(0.25);
    weather.type = 'clear'; weather.amount = 0;
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    let top = 0;
    for (let x = -8; x <= 8; x++) for (let z = -14; z <= 6; z++) top = Math.max(top, world.topSolidY(px + x, pz + z));
    const y0 = top + 4;
    for (let x = -8; x <= 8; x++) for (let z = -14; z <= 6; z++) {
      world.setBlock(px + x, y0, pz + z, B.STONE);
      for (let y = 1; y <= 9; y++) world.setBlock(px + x, y0 + y, pz + z, B.AIR);
    }
    player.fly = false;
    player.pos[0] = px + 0.5; player.pos[1] = y0 + 1.001; player.pos[2] = pz + 0.5;
    player.vel.fill(0);
    for (let n = 0; n < 30; n++) await frame();
    return { px, pz, y0 };
  });
  const { px, pz, y0 } = base;

  // Five north-facing stairs going up northwards, each on stone, and a landing at the top.
  await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    const { world, player } = window.game;
    for (let i = 0; i < 5; i++) {
      for (let y = 1; y <= i; y++) world.setBlock(px, y0 + y, pz - 2 - i, B.STONE);
      world.setBlock(px, y0 + 1 + i, pz - 2 - i, B.STONE_STAIRS_N);
    }
    for (let z = pz - 7; z >= pz - 12; z--) for (let y = 1; y <= 5; y++) world.setBlock(px, y0 + y, z, B.STONE);
    player.pos[0] = px + 0.5; player.pos[1] = y0 + 1.001; player.pos[2] = pz + 0.5;
    player.vel.fill(0);
    player.yaw = 0; player.pitch = 0; // looking north (-z)
    for (let n = 0; n < 10; n++) await new Promise((res) => requestAnimationFrame(res));
  }, base);
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  // Sample the player while walking: the highest upward speed and whether it ever left the ground going up.
  await page.evaluate(() => {
    const p = window.game.player;
    window.__walk = { maxVy: 0, startY: p.pos[1], frames: 0 };
    const tick = () => {
      if (!window.__walk) return;
      window.__walk.maxVy = Math.max(window.__walk.maxVy, p.vel[1]);
      window.__walk.frames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.keyboard.down('KeyW');
  // Software rendering runs a few frames a second: walk until on the landing (or give up).
  await page.waitForFunction((z) => window.game.player.pos[2] < z, pz - 7.6, { timeout: 90000, polling: 'raf' }).catch(() => {});
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(300);
  const walk = await page.evaluate(() => {
    const p = window.game.player, w = window.__walk;
    window.__walk = null;
    return { y: p.pos[1], z: p.pos[2], startY: w.startY, maxVy: w.maxVy, frames: w.frames, state: window.game.state };
  });
  check('walking forward up five stairs rises by 5', Math.abs(walk.y - walk.startY - 5) < 0.05,
    `y ${walk.startY.toFixed(3)} -> ${walk.y.toFixed(3)}, z ${walk.z.toFixed(2)}, ${walk.frames} frames`);
  check('the player never jumped on the way up', walk.maxVy <= 0, `highest upward speed ${walk.maxVy}`);
  check('the player stays on the landing', walk.z < pz - 6, `z ${walk.z.toFixed(2)}`);
  await page.keyboard.press('Escape');

  // Placement goes through the game's own placing code, aimed with the player's view.
  const r = await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    const game = window.game, { world, player, inv } = game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    // Stand at (x, z) on the platform, looking at a point.
    const aim = async (x, z, at) => {
      player.pos[0] = x; player.pos[1] = y0 + 1.001; player.pos[2] = z;
      player.vel.fill(0);
      for (let n = 0; n < 3; n++) await frame();
      player.pos[0] = x; player.pos[2] = z;
      const e = player.eye(), d = [at[0] - e[0], at[1] - e[1], at[2] - e[2]], len = Math.hypot(...d);
      player.yaw = Math.atan2(-d[0], -d[2]);
      player.pitch = Math.asin(d[1] / len);
      return game.lookHit();
    };
    const place = async (x, z, at, id) => {
      const h = await aim(x, z, at);
      return h && h.block ? game.placeBlock(h.block, id) : false;
    };
    const out = {};
    // A slab on the floor three blocks east of the stairs, then the same slab on it.
    const sx = px + 4, sz = pz - 2;
    out.slab1 = await place(px + 4.5, pz + 1.5, [sx + 0.5, y0 + 1, sz + 0.5], B.STONE_SLAB);
    out.after1 = world.getBlock(sx, y0 + 1, sz);
    out.slab2 = await place(px + 4.5, pz + 1.5, [sx + 0.5, y0 + 1.5, sz + 0.5], B.STONE_SLAB);
    out.after2 = world.getBlock(sx, y0 + 1, sz);
    // No slab where the player stands.
    out.own = await place(px + 6.5, pz + 0.5, [px + 6.5, y0 + 1, pz + 0.5], B.STONE_SLAB);
    out.ownBlock = world.getBlock(px + 6, y0 + 1, pz);
    // The upper half of a block's side gives a top slab; the lower half a bottom slab.
    const tx = px - 4, tz = pz - 2;
    world.setBlock(tx, y0 + 1, tz, B.STONE);
    out.top = await place(tx + 0.5, tz + 3.5, [tx + 0.5, y0 + 1.8, tz + 1], B.STONE_SLAB) && world.getBlock(tx, y0 + 1, tz + 1);
    world.setBlock(tx - 2, y0 + 1, tz, B.STONE);
    out.low = await place(tx - 1.5, tz + 3.5, [tx - 1.5, y0 + 1.2, tz + 1], B.STONE_SLAB) && world.getBlock(tx - 2, y0 + 1, tz + 1);
    // Stairs face away from the player: looking north gives N stairs, looking east E stairs.
    out.stairN = await place(px + 8.5, pz + 2.5, [px + 8.5, y0 + 1, pz - 0.5], B.STONE_STAIRS_N) && world.getBlock(px + 8, y0 + 1, pz - 1);
    out.stairE = await place(px + 5.5, pz - 6.5, [px + 8.5, y0 + 1, pz - 6.5], B.STONE_STAIRS_N) && world.getBlock(px + 8, y0 + 1, pz - 7);
    out.stairS = await place(px + 2.5, pz - 11.5, [px + 2.5, y0 + 1, pz - 8.5], B.PLANKS_STAIRS_N) && world.getBlock(px + 2, y0 + 1, pz - 9);
    // Pick block on a top slab gives the slab item (creative puts it in the hand).
    player.mode = 'creative';
    inv.slots.fill(null);
    await aim(tx + 0.5, tz + 3.5, [tx + 0.5, y0 + 1.75, tz + 1.5]);
    out.aimed = game.lookHit()?.block?.id;
    game.pickBlock();
    out.picked = inv.slots.find(Boolean)?.id;
    // Breaking the top slab in survival with a pickaxe drops one bottom slab, which the player picks up.
    player.mode = 'survival';
    inv.slots.fill(null);
    const { I } = await import('/src/items.js');
    inv.slots[game.ui.game.getSelected()] = { id: I.PICK_STONE, count: 1, dur: 100 };
    const h = await aim(tx + 0.5, tz + 2.5, [tx + 0.5, y0 + 1.75, tz + 1.5]);
    out.breakTarget = h?.block?.id;
    game.breakBlock(h.block);
    out.broken = world.getBlock(tx, y0 + 1, tz + 1);
    // Wait for the pick-up itself, not a fixed number of frames: on a busy machine 120 frames was
    // sometimes too short for the dropped slab to reach the player.
    for (let n = 0; n < 600 && !inv.slots.some((s) => s && s.id === B.STONE_SLAB); n++) await frame();
    for (let n = 0; n < 30; n++) await frame(); // and a little longer, so a second item would show
    out.slabs = inv.slots.filter((s) => s && s.id === B.STONE_SLAB).reduce((n, s) => n + s.count, 0);
    out.others = inv.slots.filter((s) => s && s.id !== B.STONE_SLAB && s.id !== I.PICK_STONE).map((s) => s.id);
    out.names = { slab: B.STONE_SLAB, top: B.STONE_SLAB_TOP, stone: B.STONE, n: B.STONE_STAIRS_N, e: B.STONE_STAIRS_E, ps: B.PLANKS_STAIRS_S };
    return out;
  }, base);
  const n = r.names;
  check('a slab placed on the floor is a bottom slab', r.slab1 && r.after1 === n.slab, `${r.after1}`);
  check('the same slab placed on it makes stone', r.slab2 && r.after2 === n.stone, `${r.after2}`);
  check('no slab is placed where the player stands', !r.own && r.ownBlock === 0, `${r.ownBlock}`);
  check('the upper half of a side face places a top slab', r.top === n.top, `${r.top}`);
  check('the lower half of a side face places a bottom slab', r.low === n.slab, `${r.low}`);
  check('stairs face the way the player looks', r.stairN === n.n && r.stairE === n.e && r.stairS === n.ps, `${r.stairN} ${r.stairE} ${r.stairS}`);
  check('pick block on a top slab gives the slab item', r.aimed === n.top && r.picked === n.slab, `aimed ${r.aimed}, picked ${r.picked}`);
  check('breaking a top slab gives one slab item', r.breakTarget === n.top && r.broken === 0 && r.slabs === 1 && !r.others.length,
    `${r.slabs} slabs, others ${r.others.join(',')}`);

  // Torches need a whole face: none hung on a slab's side, and one standing on a block that
  // becomes a bottom slab falls off.
  const t = await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    const game = window.game, { world, player } = game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    player.mode = 'creative';
    const x = px - 6, z = pz + 3;
    world.setBlock(x, y0 + 1, z, B.STONE_SLAB);
    player.pos[0] = x + 3.5; player.pos[1] = y0 + 1.001; player.pos[2] = z + 0.5; player.vel.fill(0);
    for (let n = 0; n < 3; n++) await frame();
    player.pos[0] = x + 3.5; player.pos[2] = z + 0.5;
    const e = player.eye(), d = [x + 1 - e[0], y0 + 1.25 - e[1], z + 0.5 - e[2]], len = Math.hypot(...d);
    player.yaw = Math.atan2(-d[0], -d[2]); player.pitch = Math.asin(d[1] / len);
    const h = game.lookHit();
    const out = { aimed: h?.block?.id, normal: h?.block?.normal };
    out.wall = h && h.block ? game.placeBlock(h.block, B.TORCH) : null;
    world.setBlock(x, y0 + 1, z + 2, B.STONE);
    world.setBlock(x, y0 + 2, z + 2, B.TORCH);
    out.standing = world.getBlock(x, y0 + 2, z + 2) === B.TORCH;
    world.setBlock(x, y0 + 1, z + 2, B.STONE_SLAB);
    for (let n = 0; n < 20; n++) await frame();
    out.after = world.getBlock(x, y0 + 2, z + 2);
    out.slab = B.STONE_SLAB;
    return out;
  }, base);
  check('no wall torch on the half-high side of a slab', t.aimed === t.slab && t.wall === false, `aimed ${t.aimed} ${t.normal}, placed ${t.wall}`);
  check('a torch on a block that becomes a bottom slab falls off', t.standing && t.after === 0, `${t.after}`);

  // A row of every stair facing and both slabs, in stone and planks, for the screenshot.
  if (shots) {
    await page.evaluate(async ({ px, pz, y0 }) => {
      const { B } = await import('/src/blocks.js');
      const { world, player } = window.game;
      const frame = () => new Promise((res) => requestAnimationFrame(res));
      // A clean grass floor, so the stone shapes stand out from it.
      for (let x = -8; x <= 8; x++) for (let dz = -14; dz <= 6; dz++) {
        world.setBlock(px + x, y0, pz + dz, B.GRASS);
        for (let y = 1; y <= 9; y++) world.setBlock(px + x, y0 + y, pz + dz, B.AIR);
      }
      const z = pz - 3;
      // Front row: stone stairs N, E, S, W, then a bottom and a top slab; behind it the same in planks.
      const stone = [B.STONE_STAIRS_N, B.STONE_STAIRS_E, B.STONE_STAIRS_S, B.STONE_STAIRS_W, B.STONE_SLAB, B.STONE_SLAB_TOP];
      const planks = [B.PLANKS_STAIRS_N, B.PLANKS_STAIRS_E, B.PLANKS_STAIRS_S, B.PLANKS_STAIRS_W, B.PLANKS_SLAB, B.PLANKS_SLAB_TOP];
      stone.forEach((id, i) => world.setBlock(px - 5 + 2 * i, y0 + 1, z, id));
      planks.forEach((id, i) => world.setBlock(px - 5 + 2 * i, y0 + 1, z - 3, id));
      // Behind them a staircase of slabs and a run of stairs against a wall.
      for (let i = 0; i < 6; i++) world.setBlock(px - 6 + i, y0 + 1 + (i >> 1), z - 6, i % 2 ? B.STONE_SLAB_TOP : B.STONE_SLAB);
      for (let i = 0; i < 6; i++) for (let y = 1; y <= (i >> 1); y++) world.setBlock(px - 6 + i, y0 + y, z - 6, B.STONE);
      for (let x = 1; x <= 6; x++) { world.setBlock(px + x, y0 + 1, z - 7, B.PLANKS); world.setBlock(px + x, y0 + 1, z - 6, B.PLANKS_STAIRS_N); }
      player.fly = true;
      player.pos[0] = px + 1.5; player.pos[1] = y0 + 2.2; player.pos[2] = z + 5;
      player.vel.fill(0);
      player.yaw = 0.12; player.pitch = -0.32;
      document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
      let clean = false;
      for (let k = 0; k < 1500 && !clean; k++) {
        await frame();
        clean = window.game.renderer.pendingChunks.size === 0;
        for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
      }
      for (let k = 0; k < 20; k++) await frame();
    }, base);
    const file = path.join(shots, 's3-task2-shapes.png');
    await page.screenshot({ path: file });
    console.log(`  screenshot: ${file}`);
  }
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();

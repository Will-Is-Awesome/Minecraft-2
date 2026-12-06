// Lava in the running game: a source placed in a sealed room spreads 3 blocks and stops,
// standing in it costs health in survival, the orange overlay shows with the head in it, and
// water poured beside the source turns it to Emberglass. Under BLOCKHAVEN_SHOTS, a screenshot
// of the lit lava pool in the dark room.
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

const shots = process.env.BLOCKHAVEN_SHOTS;
const g = await startGame({ query: '?seed=lava' });
const { page } = g;
try {
  // A sealed stone room in the air above spawn (dark inside), 13 x 13 x 5 inside.
  const base = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player, weather } = window.game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    window.game.setTime(0.25);
    weather.type = 'clear'; weather.amount = 0;
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    let top = 0;
    for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) top = Math.max(top, world.topSolidY(px + x, pz + z));
    const y0 = top + 4;
    for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) for (let y = 0; y <= 6; y++) {
      const shell = Math.abs(x) === 7 || Math.abs(z) === 7 || y === 0 || y === 6;
      world.setBlock(px + x, y0 + y, pz + z, shell ? B.STONE : B.AIR);
    }
    player.mode = 'creative';
    player.fly = true;
    player.pos[0] = px + 0.5; player.pos[1] = y0 + 3.2; player.pos[2] = pz + 5.5;
    player.vel.fill(0);
    player.yaw = 0; player.pitch = -0.55;
    for (let n = 0; n < 10; n++) await frame();
    return { px, pz, y0 };
  });
  const { px, pz, y0 } = base;
  const ids = await page.evaluate(async () => { const { B } = await import('/src/blocks.js'); return { EMBERGLASS: B.EMBERGLASS }; });
  await page.evaluate(() => { document.getElementById('menu').hidden = false; });
  await page.click('#play');
  await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });

  // A lava source in the middle of the floor; wait until it has spread and its queue is empty.
  await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    window.game.world.setBlock(px, y0 + 1, pz, B.LAVA);
  }, base);
  await page.waitForFunction(({ px, pz, y0 }) => {
    const w = window.game.world;
    return w.getBlock(px + 3, y0 + 1, pz) !== 0 && w.lavaQueue.size === 0;
  }, base, { timeout: 120000, polling: 500 }).catch(() => {});
  const spread = await page.evaluate(async ({ px, pz, y0 }) => {
    const { lavaLevel } = await import('/src/blocks.js');
    const w = window.game.world;
    let wrong = 0, cells = 0;
    for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) {
      const want = Math.max(0, 4 - Math.abs(x) - Math.abs(z)), got = lavaLevel(w.getBlock(px + x, y0 + 1, pz + z));
      if (got) cells++;
      if (got !== want) wrong++;
    }
    return { wrong, cells, queue: w.lavaQueue.size };
  }, base);
  check('the lava source spreads exactly 3 blocks and stops', spread.wrong === 0 && spread.cells === 25 && spread.queue === 0,
    `${spread.cells} lava cells, ${spread.wrong} wrong, queue ${spread.queue}`);
  // Still the same a few seconds later.
  await page.waitForTimeout(3000);
  const later = await page.evaluate(({ px, pz, y0 }) => {
    const w = window.game.world;
    let n = 0;
    for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) if (w.getBlock(px + x, y0 + 1, pz + z) !== 0) n++;
    return n;
  }, base);
  check('the pool stays as it is', later === 25, `${later} cells`);
  const light = await page.evaluate(({ px, pz, y0 }) => window.game.world.getLight(px, y0 + 2, pz), base);
  check('the lava lights the dark room', light.block === 14 && light.sky === 0, `block ${light.block}, sky ${light.sky}`);

  if (shots) {
    await page.evaluate(async () => {
      const { world, renderer } = window.game;
      const frame = () => new Promise((res) => requestAnimationFrame(res));
      document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
      let clean = false;
      for (let k = 0; k < 1500 && !clean; k++) {
        await frame();
        clean = renderer.pendingChunks.size === 0;
        for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
      }
      for (let k = 0; k < 20; k++) await frame();
    });
    const file = path.join(shots, 's3-task5-lava-pool.png');
    await page.screenshot({ path: file });
    console.log(`  screenshot: ${file}`);
  }

  // Survival: standing in the flowing lava costs health, 4 at a time.
  await page.evaluate(({ px, pz, y0 }) => {
    const { player } = window.game;
    player.mode = 'survival'; player.fly = false; player.health = 20; player.invuln = 0;
    player.pos[0] = px + 1.5; player.pos[1] = y0 + 1.001; player.pos[2] = pz + 0.5;
    player.vel.fill(0);
  }, base);
  await page.waitForFunction(() => window.game.player.health < 20, null, { timeout: 30000, polling: 'raf' }).catch(() => {});
  const hurt = await page.evaluate(({ px, pz, y0 }) => {
    const { player } = window.game;
    const out = { health: player.health, inLava: player.inLava, cause: player.deathCause };
    player.mode = 'creative'; player.fly = true; player.health = 20;
    player.pos[0] = px + 0.5; player.pos[1] = y0 + 3.2; player.pos[2] = pz + 5.5;
    player.vel.fill(0);
    return out;
  }, base);
  check('standing in lava in survival costs health, 4 at a time', hurt.health < 20 && hurt.health > 0 && (20 - hurt.health) % 4 === 0 && hurt.cause === 'lava',
    JSON.stringify(hurt));

  // Water poured beside the source turns it to Emberglass.
  await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    window.game.world.setBlock(px + 1, y0 + 1, pz, B.WATER);
  }, base);
  await page.waitForFunction(({ px, pz, y0, id }) => window.game.world.getBlock(px, y0 + 1, pz) === id,
    { ...base, id: ids.EMBERGLASS }, { timeout: 60000, polling: 500 }).catch(() => {});
  const glass = await page.evaluate(async ({ px, pz, y0 }) => {
    const { B } = await import('/src/blocks.js');
    const w = window.game.world;
    return { source: w.getBlock(px, y0 + 1, pz), water: w.getBlock(px + 1, y0 + 1, pz), emberglass: B.EMBERGLASS, water5: B.WATER };
  }, base);
  if (shots) {
    // Closer, looking down at the Emberglass and the Basalt where the water met the flow.
    await page.evaluate(async ({ px, pz, y0 }) => {
      const { world, player, renderer } = window.game;
      const frame = () => new Promise((res) => requestAnimationFrame(res));
      player.pos[0] = px - 1.5; player.pos[1] = y0 + 2.2; player.pos[2] = pz + 2.5; player.vel.fill(0);
      player.yaw = -0.6; player.pitch = -0.75;
      let clean = false;
      for (let k = 0; k < 1500 && !clean; k++) {
        await frame();
        clean = renderer.pendingChunks.size === 0;
        for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
      }
      for (let k = 0; k < 20; k++) await frame();
    }, base);
    const file = path.join(shots, 's3-task5-emberglass.png');
    await page.screenshot({ path: file });
    console.log(`  screenshot: ${file}`);
  }
  check('water poured beside the lava source turns it to Emberglass', glass.source === glass.emberglass && glass.water === glass.water5,
    `source ${glass.source}, water cell ${glass.water}`);
  // The head in lava shows the orange overlay (creative, flying: no damage, no sinking). Last, as
  // the lava put at the head flows down before it is taken away.
  const overlay = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player } = window.game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    const e = player.eye().map(Math.floor);
    const before = document.getElementById('lava-overlay').classList.contains('on');
    world.setBlock(e[0], e[1], e[2], B.LAVA);
    for (let n = 0; n < 4; n++) await frame();
    const on = document.getElementById('lava-overlay').classList.contains('on');
    const head = player.headInLava;
    world.setBlock(e[0], e[1], e[2], B.AIR);
    for (let n = 0; n < 4; n++) await frame();
    return { before, on, head, after: document.getElementById('lava-overlay').classList.contains('on') };
  });
  check('with the head in lava the orange overlay shows, and goes again after', !overlay.before && overlay.on && overlay.head && !overlay.after,
    JSON.stringify(overlay));

  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();

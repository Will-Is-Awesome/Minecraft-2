// Boots a world and checks the basic block and light behaviour, the world's
// height limits and how much memory the loaded chunks use.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startGame, check, summary } from './lib.mjs';

// Where the screenshot of the natural blocks goes (outside the repo).
const SHOTS = process.env.BLOCKHAVEN_SHOTS || path.join(os.tmpdir(), 'blockhaven-e2e');

const g = await startGame({ query: '?seed=e2e' });
try {
  const r = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { WH, SEA, LIT } = await import('/src/consts.js');
    const { world, player } = window.game;
    const sx = Math.floor(player.pos[0]), sz = Math.floor(player.pos[2]);
    const out = {};
    // Measured before any edits.
    out.spawnY = player.pos[1];
    out.spawnTop = world.topSolidY(sx, sz);
    out.sea = SEA;
    // Block plus light bytes, averaged over lit chunks (the others have no light yet).
    let bytes = 0, n = 0;
    for (const c of world.chunks.values()) { if (c.state !== LIT) continue; bytes += c.blocks.bytes() + c.lights.bytes(); n++; }
    out.avgBytes = Math.round(bytes / n);
    out.chunks = n;
    out.bedrock0 = world.getBlock(sx, 0, sz) === B.BEDROCK;
    out.bedrockBelow = world.getBlock(sx, -1, sz) === B.BEDROCK;
    out.airTop = world.getBlock(sx, WH, sz) === B.AIR;
    out.setTop = world.setBlock(sx, WH, sz, B.STONE);
    out.setBelow = world.setBlock(sx, -1, sz, B.STONE);
    let surf = WH - 1;
    while (surf > 0 && world.getBlock(sx, surf, sz) === B.AIR) surf--;
    // Stone two above the surface: it reads back and shades the cell under it.
    const sy = surf + 2;
    out.placed = world.setBlock(sx, sy, sz, B.STONE) && world.getBlock(sx, sy, sz) === B.STONE;
    out.shadeSky = world.getLight(sx, sy - 1, sz).sky;
    // A torch in a dug hole lights its own cell at 14.
    const hx = sx + 4, hz = sz + 4;
    let hs = WH - 1;
    while (hs > 0 && world.getBlock(hx, hs, hz) === B.AIR) hs--;
    for (let y = hs; y > hs - 3; y--) world.setBlock(hx, y, hz, B.AIR);
    world.setBlock(hx, hs - 2, hz, B.TORCH);
    out.torch = world.getLight(hx, hs - 2, hz).block;
    // The very top and the very bottom of the world can be built and broken.
    const tx = sx, tz = sz;
    out.topPlaced = world.setBlock(tx, WH - 1, tz, B.STONE) && world.getBlock(tx, WH - 1, tz) === B.STONE;
    out.bottomBroken = world.getBlock(tx, 1, tz) !== B.AIR && world.setBlock(tx, 1, tz, B.AIR) && world.getBlock(tx, 1, tz) === B.AIR;
    return out;
  });
  // Every natural block (2.5) placed once, in rows in front of the player, reads back and meshes.
  const nat = await g.page.evaluate(async () => {
    const { B, NATURAL_BLOCKS } = await import('/src/blocks.js');
    const { world, player } = window.game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    let top = 0;
    for (let x = -1; x <= 13; x++) for (let z = -8; z <= -2; z++) top = Math.max(top, world.topSolidY(px + x, pz + z));
    const oy = top + 3;
    const at = (n) => [px + (n % 12), oy + 2 * Math.floor(n / 12), pz - 6];
    // A stone wall behind, so cutout blocks have something to show against.
    for (let x = -1; x <= 12; x++) for (let y = -1; y < 9; y++) world.setBlock(px + x, oy + y, pz - 7, B.STONE);
    const bad = [];
    NATURAL_BLOCKS.forEach((id, n) => {
      const [x, y, z] = at(n);
      world.setBlock(x, y - 1, z, B.STONE);
      if (!world.setBlock(x, y, z, id) || world.getBlock(x, y, z) !== id) bad.push(id);
    });
    // Stand back (on a block, in case flying is off) and look at them.
    world.setBlock(px + 6, oy + 2, pz + 6, B.STONE);
    player.pos[0] = px + 6.5; player.pos[1] = oy + 3; player.pos[2] = pz + 6.5;
    player.vel && player.vel.fill(0);
    player.yaw = 0; player.pitch = -0.12;
    player.fly = true;
    let clean = false;
    for (let n = 0; n < 1500 && !clean; n++) {
      await frame();
      clean = true;
      for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
    }
    for (let n = 0; n < 20; n++) await frame();
    return { count: NATURAL_BLOCKS.length, bad, clean };
  });
  check('48 natural blocks place and read back', nat.count === 48 && nat.bad.length === 0, nat.bad.join(','));
  check('meshes settle after placing them', nat.clean);
  fs.mkdirSync(SHOTS, { recursive: true });
  const shot = path.join(SHOTS, 'task2-natural-blocks.png');
  await g.page.evaluate(() => document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; })); // the pause menu
  await g.page.screenshot({ path: shot });
  console.log(`  screenshot: ${shot}`);

  // Biome tints: a fresh mesh of the section under the player has 12 floats per vertex, some tinted.
  const tint = await g.page.evaluate(async () => {
    const { packSection, buildSectionMesh, blockDefsForMesher, STRIDE } = await import('/src/mesher.js');
    const { world, player } = window.game;
    const cx = Math.floor(player.pos[0]) >> 4, cz = Math.floor(player.pos[2]) >> 4;
    const c = world.getChunk(cx, cz);
    const sy = Math.max(0, Math.min(31, world.topSolidY(Math.floor(player.pos[0]), Math.floor(player.pos[2])) >> 4));
    const p = packSection(world, cx, sy, cz);
    if (!p) return { stride: STRIDE, none: true };
    const m = buildSectionMesh(p.P, p.L, cx * 16, sy * 16, cz * 16, blockDefsForMesher(), p.G, p.F);
    let tinted = 0;
    for (let i = 0; i < m.solid.length; i += STRIDE) if (m.solid[i + 9] !== 1 || m.solid[i + 10] !== 1 || m.solid[i + 11] !== 1) tinted++;
    return { stride: STRIDE, len: m.solid.length, tinted, hasTint: !!c.grassTint.some((v) => v) };
  });
  check('mesh vertex arrays are a multiple of 12 floats', tint.stride === 12 && !tint.none && tint.len % 12 === 0, JSON.stringify(tint));
  check('the surface section has tinted vertices', tint.tinted > 0, JSON.stringify(tint));
  await g.page.evaluate(async () => {
    const { player } = window.game;
    player.pitch = -0.35;
    for (let n = 0; n < 20; n++) await new Promise((res) => requestAnimationFrame(res));
  });
  const shot2 = path.join(SHOTS, 'task5-grass-tint.png');
  await g.page.screenshot({ path: shot2 });
  console.log(`  screenshot: ${shot2}`);

  check('bedrock at y=0', r.bedrock0);
  check('bedrock below the world', r.bedrockBelow);
  check('air above the world', r.airTop);
  check('setBlock above the world is refused', r.setTop === false);
  check('setBlock below the world is refused', r.setBelow === false);
  check('placed stone reads back', r.placed);
  check('stone shades the cell under it', r.shadeSky < 15, `sky ${r.shadeSky}`);
  check('torch lights its cell at 14', r.torch === 14, `block ${r.torch}`);
  check('spawn is above sea level', r.spawnY > r.sea, `y ${r.spawnY.toFixed(2)}`);
  check('ground at spawn is within 60 of sea level', Math.abs(r.spawnTop - r.sea) <= 60, `top ${r.spawnTop}`);
  check('block placed at the top of the world reads back', r.topPlaced);
  check('block broken at y = 1 becomes air', r.bottomBroken);
  check('blocks + light average under 140000 bytes per chunk', r.avgBytes < 140000, `${r.avgBytes} over ${r.chunks} chunks`);
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();

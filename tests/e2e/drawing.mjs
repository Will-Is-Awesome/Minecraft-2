// Chunk drawing: one draw call a chunk and pass, chunks outside the view are
// skipped, far chunks leave out their sunless sections, and the buffers follow
// block edits.
import { startGame, check, summary } from './lib.mjs';

const { page, errors, close } = await startGame({ query: '?seed=drawing', viewport: { width: 1100, height: 680 } });
const shots = process.env.BLOCKHAVEN_SHOTS;
try {
  await page.evaluate(() => {
    const g = window.game;
    g.settings.renderDist = 10;
    g.player.fly = true;
    g.player.pos[1] += 40;
    g.weather.type = 'clear'; g.weather.amount = 0;
    document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
  });
  await page.waitForFunction(() => {
    const g = window.game;
    let n = 0;
    for (const c of g.world.chunks.values()) if (c.meshed) n++;
    return n >= 300 && g.renderer.pendingChunks.size === 0;
  }, null, { timeout: 420000 });

  const look = async (yaw, pitch, name) => {
    await page.evaluate(([y, p]) => { window.game.player.yaw = y; window.game.player.pitch = p; }, [yaw, pitch]);
    await page.waitForTimeout(600);
    if (shots) await page.screenshot({ path: `${shots}/drawing-${name}.png` });
    return page.evaluate(() => {
      const g = window.game, st = { ...g.renderer.stats };
      let parts = 0, total = 0, held = 0, bad = 0, darkFar = 0;
      const pcx = Math.floor(g.player.pos[0]) >> 4, pcz = Math.floor(g.player.pos[2]) >> 4;
      for (const c of g.world.chunks.values()) {
        let s = 0, w = 0;
        for (const m of c.meshes) if (m) { parts += (m.solid ? 1 : 0) + (m.water ? 1 : 0); s += m.solid ? m.solid.count : 0; w += m.water ? m.water.count : 0; }
        total += s + w;
        if (!c.gpu) { if (s + w) bad++; continue; }
        held += (c.gpu.solid ? c.gpu.solid.count : 0) + (c.gpu.water ? c.gpu.water.count : 0);
        if ((c.gpu.solid ? c.gpu.solid.count : 0) !== s || (c.gpu.water ? c.gpu.water.count : 0) !== w) bad++;
        if (Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) > 8 && c.gpu.solid && c.gpu.litSolid < c.gpu.solid.count) darkFar++;
      }
      return { ...st, parts, total, held, bad, darkFar };
    });
  };

  const level = await look(0, -0.15, 'north');
  check('every chunk buffer holds exactly its sections', level.bad === 0 && level.held === level.total, `${level.held} of ${level.total} vertices`);
  check('at most one draw call a chunk and pass', level.draws <= 2 * (level.chunks - level.culled), `${level.draws} draws for ${level.chunks - level.culled} chunks`);
  check('far fewer draw calls than section meshes', level.draws * 5 < level.parts, `${level.draws} draws, ${level.parts} section meshes`);
  check('chunks outside the view are skipped', level.culled > level.chunks * 0.4 && level.culled < level.chunks, `${level.culled} of ${level.chunks}`);
  check('far chunks leave out sunless sections', level.darkFar > 0 && level.verts < level.total, `${level.darkFar} far chunks with caves`);
  const south = await look(Math.PI, -0.15, 'south');
  check('the other way draws too', south.draws > 20 && south.culled > south.chunks * 0.4, `${south.draws} draws`);
  // Straight up or straight down, one of the two faces away from nearly all the land.
  const a = await look(0, -1.5, 'pitch-neg'), b = await look(0, 1.5, 'pitch-pos');
  const sky = a.draws < b.draws ? a : b, ground = a.draws < b.draws ? b : a;
  check('looking at the sky skips nearly everything', sky.culled > sky.chunks * 0.8, `${sky.draws} draws`);
  check('looking at the ground draws the land below', ground.draws > sky.draws, `${ground.draws} draws`);

  // A block edit reaches the chunk's buffer on the next frames.
  const edit = await page.evaluate(async () => {
    const g = window.game, { world, player } = g;
    const x = Math.floor(player.pos[0]), z = Math.floor(player.pos[2]);
    const c = world.getChunk(x >> 4, z >> 4);
    const y = c.surf[(z & 15) * 16 + (x & 15)] + 30;
    const count = () => (c.gpu && c.gpu.solid ? c.gpu.solid.count : 0);
    const before = count();
    world.setBlock(x, y, z, 1);
    const wait = () => new Promise((r) => setTimeout(r, 700));
    await wait();
    const placed = count();
    world.setBlock(x, y, z, 0);
    await wait();
    return { before, placed, after: count() };
  });
  check('placing a block in the air adds its six faces', edit.placed === edit.before + 36, `${edit.before} -> ${edit.placed}`);
  check('breaking it removes them again', edit.after === edit.before, `${edit.after}`);
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally { await close(); }
summary();

// Memory budget: block plus light data for a render distance of 32 must stay
// under 600 MB. The test container cannot load all 4,225 chunks in reasonable
// time, so it loads the chunks within render distance 8 (a disc, as the game
// streams them), measures the mean bytes per lit chunk
// after compaction and extrapolates to (2 * 32 + 1)^2 chunks.
import { startGame, check, summary } from './lib.mjs';

const DIST = Number(process.env.MEMORY_DIST || 8);
const g = await startGame({ query: '?seed=e2e' });
try {
  const r = await g.page.evaluate(async (dist) => {
    const { LIT } = await import('/src/consts.js');
    const { world, player, settings } = window.game;
    settings.renderDist = dist;
    const pcx = Math.floor(player.pos[0]) >> 4, pcz = Math.floor(player.pos[2]) >> 4;
    const inRange = () => {
      const out = [];
      for (let dz = -dist; dz <= dist; dz++) for (let dx = -dist; dx <= dist; dx++) if (Math.hypot(dx, dz) <= dist) out.push(world.getChunk(pcx + dx, pcz + dz));
      return out;
    };
    const t0 = performance.now();
    let cs;
    while (performance.now() - t0 < 25 * 60 * 1000) {
      cs = inRange();
      if (cs.every((c) => c && c.state === LIT)) break;
      await new Promise((res) => setTimeout(res, 500));
    }
    const lit = cs.filter((c) => c && c.state === LIT);
    let bytes = 0;
    for (const c of lit) { c.blocks.compact(); c.lights.compact(); bytes += c.blocks.bytes() + c.lights.bytes(); }
    return { wanted: cs.length, lit: lit.length, mean: bytes / lit.length, secs: (performance.now() - t0) / 1000 };
  }, DIST);
  const chunks = (2 * 32 + 1) ** 2;
  const total = r.mean * chunks;
  console.log(`render distance ${DIST}: ${r.lit}/${r.wanted} chunks lit in ${r.secs.toFixed(0)} s`);
  console.log(`mean ${Math.round(r.mean)} bytes per chunk; x ${chunks} = ${(total / 1048576).toFixed(1)} MB`);
  check('every chunk in range is lit', r.lit === r.wanted, `${r.lit}/${r.wanted}`);
  check('extrapolated block + light data under 600 MB at render distance 32', total < 600 * 1024 * 1024, `${(total / 1048576).toFixed(1)} MB`);
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();

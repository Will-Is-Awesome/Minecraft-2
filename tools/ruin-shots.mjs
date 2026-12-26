// Photographs ruins in the real game (headless Chromium; needs Playwright):
//   node tools/ruin-shots.mjs --out <folder> [--seed 7] [--kinds hall,well] [--views out,in] [--nth 0] [--scale 1] [--size 1280x720] [--dist 4]
// For each kind: the nth nearest ruin to the world's middle, from the views in VIEWS below.
import path from 'node:path';
import fs from 'node:fs';
import { startGame } from '../tests/e2e/lib.mjs';
import { RUINS } from '../src/ruins/plan.js';

const arg = (name, or) => { const i = process.argv.indexOf('--' + name); return i < 0 ? or : process.argv[i + 1]; };
const out = path.resolve(arg('out', 'ruin-shots')), seed = arg('seed', '7'), nth = Number(arg('nth', 0)), scale = Number(arg('scale', 1));
const [width, height] = arg('size', '1280x720').split('x').map(Number);
const only = arg('views', '').split(',').filter(Boolean);
const dist = Number(arg('dist', 4)); // render distance in chunks
const LOADING = { width: 240, height: 136 }; // frames are drawn in software: load in a small window
const kinds = arg('kinds', RUINS.map((r) => r.key).join(',')).split(',');
fs.mkdirSync(out, { recursive: true });

// Camera and what it looks at, in the ruin's own cells (front to the north, -z; y 0 the floor).
// lamp: light the picture by hand, as a player holding a torch would.
export const VIEWS = {
  shelter: [['out', [-9, 5, -12], [0, 1, 0]], ['in', [0, 2, -5], [1, 1, 2]]],
  cottage: [['out', [-11, 7, -13], [0, 2, 0]], ['back', [12, 8, 12], [0, 2, 0]], ['in', [-3.5, 2.4, -2.5], [3, 0.5, 2.5]], ['cellar', [-1.5, -3, 2.4], [1, -4, -1.5], true]],
  watchtower: [['out', [-14, 9, -17], [0, 7, 0]], ['back', [16, 12, 14], [0, 7, 0]], ['top', [-6, 21, -7], [0, 14, 1]], ['in', [-1.5, 1.6, -2.5], [1.5, 2.5, 3]]],
  well: [['out', [-8, 5, -9], [0, 0, 0]], ['shaft', [0, -1.5, -0.8], [0.4, -8, 0.8], true], ['room', [4.5, -5.4, -1.2], [9.5, -6.8, 0.8], true]],
  hall: [['out', [-16, 12, -24], [0, 3, 0]], ['front', [0.5, 2.5, -20], [0, 3, 0]], ['in', [0.5, 2.2, -9], [0, 2, 12]], ['dais', [3.5, 4, 2], [-1, 1, 11.5]]],
  cairn: [['out', [-13, 7, -16], [0, 2, 0]], ['door', [0.5, 1.8, -13], [0, 0.6, -6]], ['room', [0.5, -0.4, -0.6], [0, -1.6, 3], true]],
  observatory: [['out', [-18, 13, -23], [0, 8, 0]], ['back', [21, 17, 16], [0, 8, 0]], ['in', [3.5, 2, -5], [-1, 8, 2]], ['gallery', [6, 6.7, -1.5], [-1, 9, 1]]],
};

const { page, errors, close } = await startGame({ query: `?seed=${seed}&mode=creative`, viewport: LOADING, scale });
try {
  await page.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important }' });
  await page.evaluate((dist) => {
    const g = window.game;
    g.engine.difficulty = 'peaceful'; g.player.mode = 'creative'; g.player.fly = true;
    g.settings.renderDist = dist; g.settings.headBob = false;
    document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
    window.keep = () => {};
    const hold = () => { window.keep(); requestAnimationFrame(hold); };
    hold();
  }, dist);
  for (const kind of kinds) {
    const at = await page.evaluate(([key, n, cellar]) => {
      const plan = window.game.world.ruins, k = plan.constructor.kinds.findIndex((r) => r.key === key);
      const all = plan.inBox(k, -3000, -3000, 3000, 3000).filter((p) => { const c = [...plan.build(p).chests.keys()]; return c.length && (!cellar || c.some((s) => Number(s.split(',')[1]) < p.y)); }).sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
      const p = all[n];
      return p && { x: p.x, y: p.y, z: p.z, turn: p.turn, biome: p.biome };
    }, [kind, nth, kind === 'cottage' && (!only.length || only.includes('cellar'))]);
    if (!at) { console.log(`${kind}: none`); continue; }
    console.log(kind, JSON.stringify(at));
    for (const [name, from, to, lamp] of VIEWS[kind]) {
      if (only.length && !only.includes(name)) continue;
      const w = ([x, y, z]) => { const [tx, tz] = [[x, z], [-z, x], [-x, -z], [z, -x]][at.turn]; return [at.x + 0.5 + tx, at.y + y, at.z + 0.5 + tz]; };
      const a = w(from), b = w(to), d = b.map((v, i) => v - a[i]);
      await page.evaluate(async ([eye, yaw, pitch, torch]) => {
        const g = window.game, { B } = await import('/src/blocks.js');
        g.inv.slots[g.inv.selected ?? 0] = torch ? { id: B.TORCH, count: 1 } : null;
        window.keep = () => {
          g.player.pos[0] = eye[0]; g.player.pos[1] = eye[1] - 1.62; g.player.pos[2] = eye[2];
          g.player.vel.fill?.(0); g.player.yaw = yaw; g.player.pitch = pitch; g.player.fly = true;
          g.setTime(0.17); g.weather.type = 'clear'; g.weather.amount = 0; g.weather.timer = 1e9;
        };
      }, [a, Math.atan2(-d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2])), Boolean(lamp)]);
      await page.setViewportSize(LOADING);
      // Until everything near is made and drawn.
      await page.waitForFunction(([x, z, r]) => {
        const g = window.game;
        for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
          if (i * i + j * j > r * r) continue;
          const c = g.world.getChunk((x >> 4) + i, (z >> 4) + j);
          if (!c || !c.meshed) return false;
        }
        return true;
      }, [Math.floor(a[0]), Math.floor(a[2]), dist - 1], { timeout: 40000, polling: 250 }).catch(async () => {
        console.log('  not all drawn:', await page.evaluate(() => { const g = window.game; let n = 0, dirty = 0, gpu = 0, meshed = 0; for (const c of g.world.chunks.values()) { n++; if (c.dirty) dirty++; if (c.gpuDirty) gpu++; if (c.meshed) meshed++; } return JSON.stringify({ n, dirty, gpu, meshed, pos: g.player.pos.map(Math.round), state: g.state }); }));
      });
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(out, `${kind}-${name}.png`) });
    }
  }
  if (errors.length) console.log('errors:', errors.slice(0, 5));
} finally { await close(); }

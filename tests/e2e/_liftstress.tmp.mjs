// temporary: lift up/down cycles, standing still before each sneak
import { startGame } from './lib.mjs';
const MODS = '/home/user/blockhaven-mods/mods';
const host = (base) => ({ mods: [{ id: 'lift_blocks', name: 'Lift', version: '2.0.0', modApi: '^1.3.0', base: `${base}_mods/lift_blocks/`, entrypoints: { content: 'content.json', main: 'main.js' } }], playerName: 'T', gameVersion: '2.5.0-snapshot.7' });
const g = await startGame({ query: '?seed=e2e', host, modsDir: MODS });
const page = g.page;
const gw = (s, until) => page.evaluate(`new Promise((done) => { let acc = 0, last = performance.now(); const f = (now) => { acc += Math.min(0.05, (now - last) / 1000); last = now; if (${until}) { done(true); return; } if (acc >= ${s}) done(false); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
const LIFT = await page.evaluate(async () => { const { BLOCKS } = await import('/src/blocks.js'); return BLOCKS.findIndex((b) => b && b.key === 'lift_blocks:lift'); });
const col = await page.evaluate((LIFT) => { const { world, player } = window.game; const p0 = player.pos.map(Math.floor), x = p0[0] + 5, z = p0[2] + 5;
  for (let y = 296; y <= 346; y++) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) world.setBlock(x + i, y, z + k, 0);
  world.setBlock(x, 300, z, LIFT); world.setBlock(x, 340, z, LIFT); return [x, z]; }, LIFT);
await page.evaluate(() => { document.getElementById('menu').hidden = false; });
await page.click('#play');
await page.waitForFunction(() => window.game.state === 'playing');
await page.evaluate((col) => { const { player } = window.game; player.mode = 'survival'; player.fly = false; player.vel = [0, 0, 0]; player.pos = [col[0] + 0.5, 301, col[1] + 0.5]; }, col);
const st = (top) => `Math.abs(window.game.player.pos[1] - ${top}) < 0.01 && Math.abs(window.game.player.vel[1]) < 0.01`;
const res = [];
for (let n = 0; n < 15; n++) {
  const a = await gw(3, st(301));
  await page.keyboard.down('Space'); const up = await gw(3, 'window.game.player.pos[1] > 340.5'); await page.keyboard.up('Space');
  const b = await gw(3, st(341));
  await gw(0.3 + Math.random() * 0.5, 'false'); // stand still a while
  await page.keyboard.down('ShiftLeft'); const down = await gw(3, 'window.game.player.pos[1] < 302'); await page.keyboard.up('ShiftLeft');
  res.push([a, up, b, down].map(Number).join(''));
}
console.log(res.join(' '), g.errors);
await g.close();

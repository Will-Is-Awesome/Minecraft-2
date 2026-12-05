// Background threads: chunks load through the worker pool, far teleports and
// walking at render distance 12 keep the main thread responsive, stale results
// are dropped, and the game still loads when workers are missing or fail.
// Set BLOCKHAVEN_GPU=1 on real hardware to assert the raw 50 ms long-task limit.
import { startGame, check, summary } from './lib.mjs';

// Unhandled promise rejections become console errors, which lib.mjs counts.
const trackRejections = () => {
  window.addEventListener('unhandledrejection', (e) => {
    console.error('unhandledrejection: ' + ((e.reason && e.reason.stack) || e.reason));
  });
};
const WARNING = 'Background threads unavailable; loading chunks on the main thread';
const warnings = (g) => g.logs.filter((l) => l.type === 'warning' && l.text === WARNING).length;

// In the page: helpers shared by the scenarios.
const helpers = () => {
  const { world, player } = window.game;
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  const chunkUnder = () => world.getChunk(Math.floor(player.pos[0]) >> 4, Math.floor(player.pos[2]) >> 4);
  window.waitMeshed = async (ms) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const c = chunkUnder();
      if (c && c.meshed) return performance.now() - t0;
      await frame();
    }
    return -1;
  };
  window.frame = frame;
};

// ---------- Normal run, long tasks, stale results, quitting ----------
{
  const g = await startGame({ init: trackRejections });
  try {
    await g.page.evaluate(helpers);
    const r1 = await g.page.evaluate(async () => {
      const { pool, player } = window.game;
      const out = { inline: pool.inline, size: pool.size };
      player.pos = [player.pos[0] + 40 * 16, player.pos[1], player.pos[2]];
      out.meshedAfter = await window.waitMeshed(60000);
      return out;
    });
    check('workers are running', r1.inline === false, `pool of ${r1.size}`);
    check('chunk 40 chunks away is meshed within 60 s', r1.meshedAfter >= 0, `${(r1.meshedAfter / 1000).toFixed(1)} s`);

    // Walk at 8 blocks/s for 20 s at render distance 12.
    const r2 = await g.page.evaluate(async () => {
      const { player, settings, chunkWork } = window.game;
      settings.renderDist = 12;
      const tasks = [];
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) tasks.push([e.startTime, e.startTime + e.duration]);
      });
      obs.observe({ type: 'longtask' });
      const t0 = performance.now();
      let last = t0, frames = 0;
      while (performance.now() - t0 < 20000) {
        await window.frame();
        const now = performance.now();
        player.pos = [player.pos[0] + 8 * (now - last) / 1000, player.pos[1], player.pos[2]];
        last = now;
        frames++;
      }
      await new Promise((res) => setTimeout(res, 200));
      obs.disconnect();
      // Chunk work ranges after t0, merged (some nest inside others).
      const work = [];
      for (const [a, b] of chunkWork.filter((w) => w[1] >= t0).sort((x, y) => x[0] - y[0])) {
        const top = work[work.length - 1];
        if (top && a <= top[1]) top[1] = Math.max(top[1], b); else work.push([a, b]);
      }
      const overlaps = (t) => work.some(([a, b]) => a < t[1] && b > t[0]);
      const dur = (t) => t[1] - t[0];
      // Chunk work inside a task, and the rest of the task (rendering and the like).
      const workIn = (t) => work.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, t[1]) - Math.max(a, t[0])), 0);
      const hit = tasks.filter(overlaps);
      const worstTask = hit.reduce((w, t) => (!w || dur(t) > dur(w) ? t : w), null);
      return {
        frames, tasks: tasks.length, overlapping: hit.length,
        worst: worstTask ? dur(worstTask) : 0,
        worstOwnWork: worstTask ? workIn(worstTask) : 0,
        worstWork: hit.length ? Math.max(...hit.map(workIn)) : 0,
        worstOther: hit.length ? Math.max(...hit.map((t) => dur(t) - workIn(t))) : 0,
        longestWork: work.length ? Math.max(...work.map(dur)) : 0,
      };
    });
    const ms = (v) => `${v.toFixed(1)} ms`;
    console.log(`  long tasks: ${r2.tasks} in ${r2.frames} frames, ${r2.overlapping} overlapping chunk work. ` +
      `Worst ${ms(r2.worst)} (${ms(r2.worstOwnWork)} of it chunk work). Most chunk work in one task ${ms(r2.worstWork)}; ` +
      `most other work in one task ${ms(r2.worstOther)}; longest unbroken chunk work ${ms(r2.longestWork)}.`);
    // The raw check counts the whole frame, rendering included: it is only meaningful
    // on a real GPU (software rendering alone takes over 50 ms a frame).
    if (process.env.BLOCKHAVEN_GPU === '1') {
      check('no long task over 50 ms overlaps chunk loading while walking', r2.worst <= 50, `worst ${ms(r2.worst)}`);
    } else {
      console.log(`  INFO  worst long task overlapping chunk loading ${ms(r2.worst)}; not asserted without BLOCKHAVEN_GPU=1`);
    }
    check('chunk work inside any one task stays under 50 ms', r2.worstWork <= 50, `most ${ms(r2.worstWork)}`);

    // Teleport 100 chunks away and straight back, five times.
    const r3 = await g.page.evaluate(async () => {
      const { world, player, settings, pool } = window.game;
      settings.renderDist = 8;
      for (let i = 0; i < 5; i++) {
        player.pos = [player.pos[0] + 100 * 16, player.pos[1], player.pos[2]];
        await window.frame(); await window.frame();
        player.pos = [player.pos[0] - 100 * 16, player.pos[1], player.pos[2]];
        await window.frame(); await window.frame();
      }
      // Idle: nothing in flight, the chunk underfoot meshed, an unload sweep after that.
      const t0 = performance.now();
      while (performance.now() - t0 < 120000) {
        await window.frame();
        if (!pool.pending && !world.generating.size && (await window.waitMeshed(0)) >= 0) break;
      }
      await new Promise((res) => setTimeout(res, 1500));
      await window.frame();
      let unwanted = 0;
      for (const c of world.chunks.values()) if (!world.wanted(c.cx, c.cz)) unwanted++;
      return { size: world.chunks.size, max: (2 * (settings.renderDist + 4) + 1) ** 2, unwanted, pending: pool.pending };
    });
    check('loaded chunks stay within the keep distance', r3.size <= r3.max, `${r3.size} <= ${r3.max}`);
    check('every loaded chunk is wanted', r3.unwanted === 0, `${r3.unwanted} unwanted`);
    check('no fallback warning while workers run', warnings(g) === 0, `${warnings(g)} times`);
    check('no page errors before quitting', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));

    // Save and quit while jobs are in flight.
    const r4 = await g.page.evaluate(async () => {
      const { player, pool } = window.game;
      player.pos = [player.pos[0] + 60 * 16, player.pos[1], player.pos[2]];
      for (let i = 0; i < 600 && !pool.pending; i++) await window.frame();
      const pending = pool.pending;
      document.getElementById('save-quit').click();
      return { pending };
    });
    await g.page.waitForLoadState('load');
    await g.page.waitForTimeout(3000);
    check('jobs were in flight when quitting', r4.pending > 0, `${r4.pending} pending`);
    check('no page errors or unhandled rejections after quitting', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
  } finally { await g.close(); }
}

// ---------- No Worker at all ----------
{
  const g = await startGame({ init: () => { window.Worker = undefined; } });
  try {
    const r = await g.page.evaluate(() => ({ inline: window.game.pool.inline }));
    check('without Worker the game loads on the main thread', r.inline === true);
    check('the fallback warning is logged once', warnings(g) === 1, `${warnings(g)} times`);
    check('no page errors without Worker', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
  } finally { await g.close(); }
}

// ---------- Workers that fail ----------
{
  const g = await startGame({
    init: () => {
      const Real = window.Worker;
      window.Worker = class extends Real {
        constructor(...args) {
          super(...args);
          setTimeout(() => this.dispatchEvent(new Event('error')), 500);
        }
      };
    },
  });
  try {
    await g.page.evaluate(helpers);
    const r = await g.page.evaluate(async () => {
      const { pool, player } = window.game;
      const out = { spawnMeshed: await window.waitMeshed(60000) };
      for (let i = 0; i < 600 && !pool.inline; i++) await window.frame();
      out.inline = pool.inline;
      // Chunks still load after the switch.
      player.pos = [player.pos[0] + 6 * 16, player.pos[1], player.pos[2]];
      out.movedMeshed = await window.waitMeshed(60000);
      return out;
    });
    check('with failing workers the spawn chunk is meshed', r.spawnMeshed >= 0);
    check('failing workers switch the pool to the main thread', r.inline === true);
    check('chunks still load after the switch', r.movedMeshed >= 0);
    check('the fallback warning is logged once with failing workers', warnings(g) === 1, `${warnings(g)} times`);
    check('no page errors with failing workers', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
  } finally { await g.close(); }
}

summary();

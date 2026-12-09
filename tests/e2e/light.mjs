// 2.5.3 polish: a held light source lights the player's surroundings, and block sounds have a low
// body. (Sky light reaching mountain pockets is in tests/unit/light.test.mjs.)
import { startGame, check, summary, shot } from './lib.mjs';

// Mean brightness (0-255) of the middle of the screen, from a screenshot.
async function meanBrightness(page) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0);
    const d = cx.getImageData(img.width * 0.3, img.height * 0.2, img.width * 0.4, img.height * 0.4).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
    return sum / (d.length / 4);
  }, png);
}

const { page, errors, close } = await startGame();
try {
  // Can screenshots see the 3D view here at all? Some machines' headless Chromium captures the WebGL
  // canvas as black (seen on Windows with Chromium 159 and SwiftShader); then the pixel checks below
  // can't tell anything and are skipped, and only what the game drew with is checked.
  await page.evaluate(() => {
    const g = window.game;
    document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
    g.setTime(0.25); g.weather.type = 'clear'; g.weather.amount = 0; g.player.pitch = 0.6;
  });
  await page.waitForTimeout(1500);
  const skyShot = await meanBrightness(page);
  const canSee = skyShot > 40;
  if (!canSee) console.log(`  SKIP  pixel checks: the screenshot shows no 3D view here (daylight sky brightness ${skyShot.toFixed(1)})`);
  // A closed stone room around the player, 5 x 4 x 5 inside: no sky light and no block light.
  await page.evaluate(() => {
    const g = window.game;
    g.player.fly = true;
    document.querySelectorAll('.overlay').forEach((e) => { e.hidden = true; });
    const x0 = Math.floor(g.player.pos[0]), z0 = Math.floor(g.player.pos[2]);
    const y0 = Math.floor(g.player.pos[1]) + 20;
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -1; y <= 4; y++) {
      const wall = Math.abs(x) === 3 || Math.abs(z) === 3 || y === -1 || y === 4;
      g.world.setBlock(x0 + x, y0 + y, z0 + z, wall ? 3 : 0);
    }
    g.player.pos[0] = x0 + 0.5; g.player.pos[1] = y0; g.player.pos[2] = z0 + 0.5;
    g.player.yaw = 0; g.player.pitch = -0.3;
  });
  const brightness = async () => { await page.waitForTimeout(1500); return meanBrightness(page); };
  const hold = (key) => page.evaluate(async (k) => {
    const { B } = await import('/src/blocks.js');
    const { I } = await import('/src/items.js');
    window.game.inv.slots[0] = k ? { id: B[k] ?? I[k], count: 1 } : null;
    window.game.ui.renderHotbar(); // a new world starts on slot 1 (index 0)
  }, key);
  await hold(null);
  const dark = await brightness();
  await shot(page, 'light-nothing-held.png');
  await hold('TORCH');
  const lit = await brightness();
  await shot(page, 'light-held-torch.png');
  // What the game drew with: its state, the held light, and the light and block where the eye is.
  const info = await page.evaluate(() => {
    const g = window.game, p = g.player.pos;
    const e = [Math.floor(p[0]), Math.floor(p[1] + 1.6), Math.floor(p[2])];
    return { state: g.state, hand: g.renderer.handLight, eye: g.world.getBlock(...e), light: g.world.getLight(...e), pos: p.map((v) => +v.toFixed(1)) };
  });
  check('the game draws with the torch\'s light', info.hand === 14, JSON.stringify(info));
  await hold('STONE');
  const after = await brightness();
  const handStone = await page.evaluate(() => window.game.renderer.handLight);
  await hold('STICK');
  const item = await brightness();
  const handStick = await page.evaluate(() => window.game.renderer.handLight);
  check('holding stone or a stick: the game draws with no held light', handStone === 0 && handStick === 0, `${handStone}, ${handStick}`);
  if (canSee) {
    check('the closed room is dark with nothing held', dark < 12, dark.toFixed(1));
    check('holding a torch lights the room', lit > dark + 15, `${dark.toFixed(1)} -> ${lit.toFixed(1)}`);
    check('holding stone instead: dark again', Math.abs(after - dark) < 4, after.toFixed(1));
    check('holding an item (a stick): dark', Math.abs(item - dark) < 4, item.toFixed(1));
  }

  // Block sounds: rendered offline, each material's break sound is heard, and every material but
  // glass keeps its level (RMS) below 500 Hz at least a third of its full level (low, not hissy).
  const sounds = await page.evaluate(async () => {
    const { Audio } = await import('/src/audio.js');
    const SR = 44100;
    const render = async (mat, lowpass) => {
      const off = new OfflineAudioContext(1, SR * 0.6, SR);
      Object.defineProperty(off, 'state', { get: () => 'running' });
      const AC = window.AudioContext;
      window.AudioContext = function () { return off; };
      const a = new Audio(); a.init();
      window.AudioContext = AC;
      if (lowpass) {
        a.out.disconnect();
        const f = off.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
        const f2 = off.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 500;
        a.out.connect(f); f.connect(f2); f2.connect(off.destination);
      }
      a.play('break', { mat, pitch: 1 });
      const d = (await off.startRendering()).getChannelData(0);
      let s = 0, bad = false;
      for (const v of d) { if (!Number.isFinite(v)) bad = true; s += v * v; }
      return bad ? NaN : Math.sqrt(s / d.length);
    };
    const out = {};
    for (const m of ['stone', 'wood', 'glass', 'dirt', 'grass', 'sand', 'snow']) {
      let full = 0, low = 0;
      for (let i = 0; i < 4; i++) { full += await render(m, false); low += await render(m, true); }
      out[m] = { full: full / 4, low: low / 4 };
    }
    return out;
  });
  for (const [m, { full, low }] of Object.entries(sounds)) {
    check(`${m}: the break sound is heard`, full > 0.005, full.toFixed(4));
    if (m !== 'glass') check(`${m}: a third of it is below 500 Hz`, low / full > 0.33, (low / full).toFixed(2));
  }
  check('no page errors', errors.length === 0, errors.join('; '));
} finally { await close(); }
summary();

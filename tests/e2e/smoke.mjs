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

  // Every block in the creative palette, placed in walls of 72 (18 by 4) in front of the player:
  // each reads back, and each wall is photographed (BLOCKHAVEN_SHOTS) to look at the textures.
  const allBlocks = await g.page.evaluate(async () => {
    const { BLOCKS, BLOCK_KEYS } = await import('/src/blocks.js');
    return BLOCK_KEYS.map((k, id) => (k && id > 0 && BLOCKS[id].creative !== false ? id : 0)).filter(Boolean);
  });
  const allBad = [];
  for (let w = 0; w * 72 < allBlocks.length; w++) {
    const ids = allBlocks.slice(w * 72, w * 72 + 72);
    const res = await g.page.evaluate(async (ids) => {
      const { B } = await import('/src/blocks.js');
      const { world, player } = window.game;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      window.__wall ||= { px: Math.floor(player.pos[0]) - 6, pz: Math.floor(player.pos[2]) - 6, oy: Math.floor(player.pos[1]) - 2 };
      const { px, pz, oy } = window.__wall;
      for (let x = -1; x <= 18; x++) for (let y = -1; y < 13; y++) {
        world.setBlock(px + x, oy + y, pz - 1, B.STONE);
        for (let z = pz; z <= pz + 2; z++) world.setBlock(px + x, oy + y, z, B.AIR);
      }
      const bad = [];
      ids.forEach((id, n) => {
        const x = px + (n % 18), y = oy + 3 * Math.floor(n / 18);
        world.setBlock(x, y - 1, pz, B.STONE);
        if (!world.setBlock(x, y, pz, id) || world.getBlock(x, y, pz) !== id) bad.push(id);
      });
      const back = { pos: [...player.pos], yaw: player.yaw, pitch: player.pitch };
      player.pos[0] = px + 9; player.pos[1] = oy + 8; player.pos[2] = pz + 13;
      player.vel && player.vel.fill(0);
      player.yaw = -0.08; player.pitch = -0.22; player.fly = true;
      let clean = false;
      for (let n = 0; n < 1500 && !clean; n++) {
        await frame();
        clean = true;
        for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
      }
      for (let n = 0; n < 20; n++) await frame();
      window.__back = back;
      document.getElementById('hud').style.visibility = 'hidden';
      return { bad };
    }, ids);
    allBad.push(...res.bad);
    const wshot = path.join(SHOTS, `s3-task3-blocks-${w + 1}.png`);
    await g.page.screenshot({ path: wshot });
    console.log(`  screenshot: ${wshot}`);
    await g.page.evaluate(() => {
      const { player } = window.game, b = window.__back;
      document.getElementById('hud').style.visibility = '';
      player.pos[0] = b.pos[0]; player.pos[1] = b.pos[1]; player.pos[2] = b.pos[2]; player.yaw = b.yaw; player.pitch = b.pitch;
    });
  }
  check(`all ${allBlocks.length} palette blocks place and read back`, allBlocks.length >= 210 && allBad.length === 0, allBad.join(','));

  // Creative palette: category tabs and a search field. Opened the way a player does (E while playing).
  await g.page.evaluate(() => { window.game.player.mode = 'creative'; document.getElementById('menu').hidden = false; });
  await g.page.click('#play');
  await g.page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  await g.page.keyboard.press('KeyE');
  await g.page.waitForFunction(() => window.game.state === 'inventory' && !document.getElementById('inventory').hidden, null, { timeout: 10000 });
  const pal = async () => g.page.evaluate(() => {
    const slots = [...document.querySelectorAll('#inv-grid .slot')];
    return {
      tabs: [...document.querySelectorAll('#palette-tabs button')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]),
      cats: [...new Set(slots.map((s) => s.dataset.category))],
      titles: slots.map((s) => s.title),
      label: document.querySelector('label[for="palette-search"]')?.textContent,
      open: !document.getElementById('inventory').hidden && window.game.state === 'inventory',
    };
  });
  const all = await pal();
  const TAB_NAMES = ['All', 'Natural', 'Stone', 'Wood', 'Ores', 'Colour', 'Plants', 'Utility', 'Tools', 'Materials', 'Food'];
  check('creative inventory shows the category tabs', JSON.stringify(all.tabs.map((t) => t[0])) === JSON.stringify(TAB_NAMES) && all.tabs[0][1] === 'true',
    all.tabs.map((t) => t.join(':')).join(' '));
  check('the search field is labelled "Search"', all.label === 'Search', all.label);
  check('All lists blocks and items', all.titles.length >= 99 && all.titles.includes('Stone') && all.titles.includes('Skyglass Pickaxe'), `${all.titles.length} entries`);
  await g.page.click('#palette-tabs button[data-category="stone"]');
  const stone = await pal();
  check('Stone shows only stone-category entries', stone.cats.length === 1 && stone.cats[0] === 'stone' && stone.titles.includes('Granite')
    && stone.tabs.find((t) => t[0] === 'Stone')[1] === 'true', `${stone.titles.length}: ${stone.titles.join(', ')}`);
  await g.page.click('#palette-tabs button[data-category="all"]');
  await g.page.click('#palette-search');
  await g.page.keyboard.type('birch');
  const birch = await pal();
  check('typing "birch" leaves only entries named Birch', birch.titles.length > 0 && birch.titles.every((t) => t.includes('Birch')), birch.titles.join(', '));
  // E and digits typed in the field go to the field, not to the game.
  const sel = await g.page.evaluate(() => window.game.ui.game.getSelected());
  await g.page.keyboard.type(' e3');
  const typed = await pal();
  const sel2 = await g.page.evaluate(() => window.game.ui.game.getSelected());
  check('typing in the search field does not trigger key bindings', typed.open && sel2 === sel
    && (await g.page.inputValue('#palette-search')) === 'birch e3', `open ${typed.open}, slot ${sel} -> ${sel2}`);
  fs.mkdirSync(SHOTS, { recursive: true });
  await g.page.fill('#palette-search', '');
  await g.page.click('#palette-tabs button[data-category="wood"]');
  const shot3 = path.join(SHOTS, 's3-task1-creative-palette.png');
  await g.page.screenshot({ path: shot3 });
  console.log(`  screenshot: ${shot3}`);
  await g.page.keyboard.press('Escape');

  // The tool ladder in survival: a wooden pickaxe gets nothing from Copper Ore (and says so once),
  // a stone pickaxe gets Raw Copper, and Raw Copper with Coal crafts a Copper Ingot.
  const ore = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { I, RECIPES } = await import('/src/items.js');
    const game = window.game, { world, player, inv, entities, ui } = game;
    const MSG = 'This needs a better pickaxe.';
    const toasts = [], drops = [];
    const toast = ui.toast, spawn = entities.spawnItem;
    ui.toast = function (t) { toasts.push(t); return toast.call(this, t); };
    entities.spawnItem = function (id, n, ...rest) { drops.push([id, n]); return spawn.call(this, id, n, ...rest); };
    const out = {};
    try {
      player.mode = 'survival';
      inv.slots.fill(null);
      const sel = game.ui.game.getSelected();
      const x = Math.floor(player.pos[0]) + 2, z = Math.floor(player.pos[2]), y = Math.floor(player.pos[1]) + 1;
      const mine = (pick, dur, block = B.COPPER_ORE) => {
        inv.slots[sel] = pick ? { id: pick, count: 1, dur } : null;
        drops.length = 0;
        world.setBlock(x, y, z, block);
        game.breakBlock({ hit: [x, y, z], id: block });
        return { gone: world.getBlock(x, y, z) === B.AIR, drops: drops.map(([id]) => id) };
      };
      out.wood = mine(I.PICK_WOOD, 60);
      out.toasts1 = toasts.filter((t) => t === MSG).length;
      out.wood2 = mine(I.PICK_WOOD, 60);
      out.toasts2 = toasts.filter((t) => t === MSG).length;
      out.stone = mine(I.PICK_STONE, 132);
      out.toasts3 = toasts.filter((t) => t === MSG).length;
      out.raw = I.RAW_COPPER;
      // By hand, Coal Ore drops nothing and says a pickaxe is needed, once.
      out.hand = mine(null, 0, B.COAL_ORE);
      mine(null, 0, B.COAL_ORE);
      out.handToasts = toasts.filter((t) => t === 'This needs a pickaxe.').length;
      inv.slots.fill(null);
      inv.add(I.RAW_COPPER, 1);
      inv.add(I.COAL, 1);
      const r = RECIPES.find((q) => q.out[0] === I.COPPER_INGOT && q.in[0][0] === I.RAW_COPPER);
      out.crafted = !!r && inv.canCraft(r) && !!inv.craft(r);
      out.ingots = inv.countOf(I.COPPER_INGOT);
      out.left = inv.countOf(I.RAW_COPPER) + inv.countOf(I.COAL);
    } finally {
      ui.toast = toast; entities.spawnItem = spawn;
      player.mode = 'creative';
      inv.slots.fill(null);
    }
    return out;
  });
  check('a wooden pickaxe breaks Copper Ore and gets nothing', ore.wood.gone && ore.wood.drops.length === 0, JSON.stringify(ore.wood));
  check('a stone pickaxe gets Raw Copper', ore.stone.gone && ore.stone.drops.length === 1 && ore.stone.drops[0] === ore.raw, JSON.stringify(ore.stone));
  check('the better-pickaxe hint shows once', ore.toasts1 === 1 && ore.toasts2 === 1 && ore.toasts3 === 1, `${ore.toasts1} ${ore.toasts2} ${ore.toasts3}`);
  check('Coal Ore by hand drops nothing and says a pickaxe is needed, once', ore.hand.gone && ore.hand.drops.length === 0 && ore.handToasts === 1,
    `${JSON.stringify(ore.hand)} ${ore.handToasts}`);
  check('Raw Copper and Coal craft a Copper Ingot', ore.crafted && ore.ingots === 1 && ore.left === 0, JSON.stringify(ore));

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

// The title screen is ready (Singleplayer enabled) within 8 s of navigation.
{
  const t = await startGame({ query: '', title: true });
  try {
    // Ready: the title screen is shown with Singleplayer enabled. The time is taken in the page
    // (from navigation start) the first time that holds.
    const ms = await (await t.page.waitForFunction(() => {
      const title = document.getElementById('title'), single = document.getElementById('t-single');
      return !title.hidden && !single.disabled && single.offsetParent !== null && performance.now();
    }, null, { timeout: 60000, polling: 'raf' })).jsonValue();
    check('title screen ready within 8 s of navigation', ms < 8000, `${Math.round(ms)} ms`);
    check('no page errors on the title screen', t.errors.length === 0, t.errors.slice(0, 3).join(' | '));
  } finally { await t.close(); }
}
summary();

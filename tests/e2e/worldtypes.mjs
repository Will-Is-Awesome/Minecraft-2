// The Create World screen: world type picker, Single Biome, Custom settings, and the type in
// the Worlds list.
import { startGame, check, summary } from './lib.mjs';

const WORLDS_KEY = 'blockhaven-worlds-v2';
const LABELS = ['Standard', 'Large Biomes', 'Towering', 'Archipelago', 'Flat', 'Single Biome', 'Custom'];
const RANGES = ['sea', 'heightScale', 'roughness', 'biomeSize', 'tempBias', 'humBias', 'caveDensity', 'oreRichness', 'treeDensity'];

const seedInit = (entries) => `(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; for (const [k, v] of ${JSON.stringify(entries)}) localStorage.setItem(k, v); } })();`;
const waitReady = (page) => page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
const openCreate = async (page) => {
  await page.click('#t-single');
  await page.waitForSelector('#t-worlds:not([hidden])');
  await page.click('#open-newworld');
  await page.waitForSelector('#t-newworld:not([hidden])');
};
const hidden = (page, sel) => page.evaluate((s) => document.querySelector(s).offsetParent === null, sel);
const entries = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), WORLDS_KEY);

// 1. The picker, Single Biome, Custom controls, Reset, the biome list.
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  const labels = await page.evaluate(() => [...document.querySelectorAll('#nw-type option')].map((o) => o.textContent));
  check('type select lists the seven labels in order', JSON.stringify(labels) === JSON.stringify(LABELS), labels.join(','));
  check('Standard is selected', await page.$eval('#nw-type', (s) => s.value) === 'standard');
  check('custom panel hidden for Standard', await hidden(page, '#nw-custom'));
  check('biome select hidden for Standard', await hidden(page, '#nw-biome'));
  const hint = await page.textContent('#nw-type-hint');
  check('hint under the select matches the brief', hint === 'The full world: every biome, caves and mountains.', hint);
  check('select is described by the hint', await page.$eval('#nw-type', (s) => s.getAttribute('aria-describedby')) === 'nw-type-hint');

  await page.selectOption('#nw-type', 'single_biome');
  check('Single Biome shows the biome select', !(await hidden(page, '#nw-biome')));
  check('biome select has 31 options', await page.$$eval('#nw-biome option', (o) => o.length) === 31);
  check('custom panel still hidden for Single Biome', await hidden(page, '#nw-custom'));

  await page.selectOption('#nw-type', 'custom');
  check('Custom shows the panel', !(await hidden(page, '#nw-custom')));
  check('Custom hides the biome select', await hidden(page, '#nw-biome'));
  const def = await page.evaluate(async (ids) => {
    const { DEFAULT_GEN } = await import('/src/gensettings.js');
    const bad = [];
    for (const k of ids) if (Number(document.getElementById(`nw-g-${k}`).value) !== DEFAULT_GEN[k]) bad.push(k);
    for (const k of ['structures', 'skyIslands']) if (document.getElementById(`nw-g-${k}`).checked !== DEFAULT_GEN[k]) bad.push(k);
    const boxes = [...document.querySelectorAll('#nw-g-biomes input[type=checkbox]')];
    const noLabel = [...document.querySelectorAll('#nw-custom input')].filter((i) => !i.labels || !i.labels.length).map((i) => i.id || i.value);
    return { bad, boxes: boxes.length, allOn: boxes.every((b) => b.checked), noLabel };
  }, RANGES);
  check('every Custom control starts at its default', def.bad.length === 0, def.bad.join(','));
  check('31 biome checkboxes, all ticked', def.boxes === 31 && def.allOn, def.boxes);
  check('every input has a label', def.noLabel.length === 0, def.noLabel.join(','));
  check('sea level read-out shows 192', (await page.textContent('#nw-o-sea')).trim() === '192');

  await page.fill('#nw-g-sea', '120');
  check('read-out follows the slider', (await page.textContent('#nw-o-sea')).trim() === '120');
  await page.click('#nw-g-reset');
  check('Reset restores sea level 192', await page.$eval('#nw-g-sea', (i) => i.value) === '192');
  check('Reset restores the read-out', (await page.textContent('#nw-o-sea')).trim() === '192');

  // No biome: message and disabled Create; Enter does nothing.
  await page.click('#nw-g-none');
  check('no biome ticked disables Create', await page.$eval('#create-world', (b) => b.disabled));
  check('message shown', (await page.textContent('#nw-g-warn')).includes('Pick at least one biome'));
  check('message is an alert', await page.$eval('#nw-g-warn', (e) => e.getAttribute('role')) === 'alert');
  await page.focus('#nw-name');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('Enter does nothing while Create is disabled', (await entries(page)).length === 0 && !(await hidden(page, '#t-newworld')));
  await page.click('#nw-g-all');
  check('All re-enables Create', !(await page.$eval('#create-world', (b) => b.disabled)));
  check('message cleared', (await page.textContent('#nw-g-warn')).trim() === '');
  await page.click('#nw-g-none');
  await page.click('#nw-g-biomes input[type=checkbox]');
  check('ticking one biome enables Create', !(await page.$eval('#create-world', (b) => b.disabled)));
  // Switching to another type ignores the empty list.
  await page.click('#nw-g-none');
  await page.selectOption('#nw-type', 'flat');
  check('empty biome list does not block a Flat world', !(await page.$eval('#create-world', (b) => b.disabled)));
  check('no page errors (form)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 2. A Custom world: stored settings, the game uses them, the list shows the type.
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  await page.fill('#nw-name', 'Shallow');
  await page.selectOption('#nw-type', 'custom');
  await page.fill('#nw-g-sea', '120');
  await page.fill('#nw-g-treeDensity', '0');
  await page.click('#create-world');
  await waitReady(page);
  const r = await page.evaluate(async (k) => {
    const { normalizeGen } = await import('/src/gensettings.js');
    const { SURFACE_BIOME_KEYS } = await import('/src/biomes.js');
    const list = JSON.parse(localStorage.getItem(k));
    return { gen: list[0]?.gen, want: normalizeGen({ type: 'custom', sea: 120, treeDensity: 0 }, SURFACE_BIOME_KEYS), sea: window.game.world.sea };
  }, WORLDS_KEY);
  check('stored gen equals the normalised settings', JSON.stringify(r.gen) === JSON.stringify(r.want), JSON.stringify(r.gen));
  check('the game world has sea level 120', r.sea === 120, r.sea);
  // The pause menu has no control for type or generation settings.
  const menu = await page.evaluate(() => {
    document.getElementById('menu').hidden = false;
    document.getElementById('open-settings').click();
    const t = document.getElementById('menu').textContent;
    return { text: t, ids: [...document.querySelectorAll('#menu [id^="nw-"]')].length };
  });
  check('in-game settings offer no type or generation control', !/world type|sea level|sky islands|biome size/i.test(menu.text) && menu.ids === 0);
  await page.evaluate(() => { document.getElementById('menu').hidden = true; });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  await page.evaluate(() => document.getElementById('save-quit').click());
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.click('#t-single');
  await page.waitForSelector('#t-worlds:not([hidden])');
  const row = await page.evaluate(() => [...document.querySelectorAll('#world-list .world-row')].map((r) => r.textContent).join('|'));
  check('the world row shows Custom', row.includes('Shallow') && row.includes('Custom'), row);
  check('no page errors (custom world)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 3. A Flat world: standing at y ~193 on grass. Also Single Biome in the list.
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  await page.selectOption('#nw-type', 'flat');
  await page.click('#create-world');
  await waitReady(page);
  const r = await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player } = window.game;
    const x = Math.floor(player.pos[0]), z = Math.floor(player.pos[2]);
    return { y: player.pos[1], under: world.getBlock(x, Math.floor(player.pos[1] - 0.5), z), grass: B.GRASS };
  });
  check('flat: player stands at y ~ 193', Math.abs(r.y - 193) < 1.5, r.y);
  check('flat: grass underfoot', r.under === r.grass, r.under);
  check('no page errors (flat world)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  await page.fill('#nw-name', 'Just Desert');
  await page.selectOption('#nw-type', 'single_biome');
  await page.selectOption('#nw-biome', 'desert');
  await page.click('#create-world');
  await waitReady(page);
  const gen = (await entries(page))[0]?.gen;
  check('single biome stores the chosen biome', gen?.type === 'single_biome' && JSON.stringify(gen.biomes) === '["desert"]', JSON.stringify(gen));
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  await page.evaluate(() => document.getElementById('save-quit').click());
  await page.waitForSelector('#t-single:not([disabled])', { timeout: 60000 });
  await page.click('#t-single');
  const row = await page.evaluate(() => document.querySelector('#world-list .world-row')?.textContent || '');
  check('list shows Single Biome: Desert', row.includes('Single Biome: Desert'), row);
  await g.close();
}

// 4. A snapshot-1 entry with gen { type: 'standard' } opens without errors.
{
  const entry = [{ id: 'snap1', name: 'Snap One', mode: 'survival', difficulty: 'normal', seed: 'abc', lastPlayed: 5, format: 2, gen: { type: 'standard' } }];
  const g = await startGame({ query: '', title: true, init: seedInit([[WORLDS_KEY, JSON.stringify(entry)], ['blockhaven-current-world-v2', 'snap1']]) });
  const { page } = g;
  await page.click('#t-single');
  await page.waitForSelector('#t-worlds:not([hidden])');
  const row = await page.evaluate(() => document.querySelector('#world-list .world-row')?.textContent || '');
  check('snapshot-1 entry is listed as Standard', row.includes('Snap One') && row.includes('Standard'), row);
  await page.click('#world-list .world-row button.primary');
  await waitReady(page);
  check('snapshot-1 world opens, sea 192', await page.evaluate(() => window.game.world.sea) === 192);
  check('no page errors (snapshot-1 entry)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 5. Spawn in every world type: on the ground (never on a sky island), or at the water surface.
{
  const CASES = [
    ['Standard', { type: 'standard' }, true],
    ['Towering', { type: 'towering' }, true],
    ['Archipelago', { type: 'archipelago' }, true],
    ['Flat', { type: 'flat' }, true],
    ['Single Biome: Deep Ocean', { type: 'single_biome', biomes: ['deep_ocean'] }, false],
    ['Single Biome: Desert', { type: 'single_biome', biomes: ['desert'] }, true],
    ['Custom sea 64 x2', { type: 'custom', sea: 64, heightScale: 2 }, true],
    ['Custom sea 320 x2', { type: 'custom', sea: 320, heightScale: 2 }, true],
    ['Custom water only', { type: 'custom', biomes: ['ocean', 'deep_ocean'] }, false],
  ];
  let n = 4000;
  for (const [label, gen, land] of CASES) {
    n++;
    const entry = [{ id: `seed-${n}`, name: label, mode: 'survival', difficulty: 'normal', seed: n, lastPlayed: 1, format: 2, gen }];
    const g = await startGame({ query: `?seed=${n}`, init: seedInit([[WORLDS_KEY, JSON.stringify(entry)]]) });
    const { page } = g;
    const probe = () => page.evaluate(async () => {
      const { SOLID, isWater } = await import('/src/blocks.js');
      const { world, player } = window.game;
      const x = Math.floor(player.pos[0]), z = Math.floor(player.pos[2]), y = Math.floor(player.pos[1]);
      return {
        y: player.pos[1], sea: world.sea, island: world.terrain.sample(x, z).island,
        feet: world.getBlock(x, y, z), head: world.getBlock(x, y + 1, z), below: world.getBlock(x, Math.floor(player.pos[1] - 0.5), z),
        feetSolid: !!SOLID[world.getBlock(x, y, z)], headSolid: !!SOLID[world.getBlock(x, y + 1, z)], belowSolid: !!SOLID[world.getBlock(x, Math.floor(player.pos[1] - 0.5), z)],
        feetWater: isWater(world.getBlock(x, y, z)), belowWater: isWater(world.getBlock(x, Math.floor(player.pos[1] - 0.5), z)),
      };
    });
    const r = await probe();
    const info = JSON.stringify(r);
    check(`${label}: ready, feet and head not in solid`, !r.feetSolid && !r.headSolid, info);
    check(`${label}: not on a sky island`, r.island === null, info);
    if (land) {
      check(`${label}: solid ground below, at or above sea level`, r.belowSolid && r.y >= r.sea, info);
    } else {
      check(`${label}: at the water surface (swimming)`, r.feetWater && r.y >= r.sea - 3 && r.y <= r.sea + 1.5, info);
    }
    await page.waitForTimeout(3000);
    const r2 = await probe();
    check(`${label}: still not inside a block after 3 s`, !r2.feetSolid && !r2.headSolid, JSON.stringify(r2));
    check(`${label}: no page errors`, g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
    await g.close();
  }
}

// 6. A sky island is never the spawn: find a world with islands near the spawn column and move
// the spawn onto one; placeAtSpawn must put the player on the ground below it.
{
  const n = 4100;
  const entry = [{ id: `seed-${n}`, name: 'Isles', mode: 'survival', difficulty: 'normal', seed: n, lastPlayed: 1, format: 2, gen: { type: 'standard' } }];
  const g = await startGame({ query: `?seed=${n}`, init: seedInit([[WORLDS_KEY, JSON.stringify(entry)]]) });
  const { page } = g;
  const r = await page.evaluate(async () => {
    const { world } = window.game;
    let hit = null;
    for (let x = -4000; x <= 4000 && !hit; x += 24) for (let z = -4000; z <= 4000 && !hit; z += 24) {
      const s = world.terrain.sample(x, z);
      if (s.island && s.height > world.sea) hit = [x, z, s];
    }
    if (!hit) return { found: false };
    return { found: true, x: hit[0], z: hit[1], base: hit[2].island.base, top: hit[2].island.top, ground: hit[2].height };
  });
  check('a sky island column exists to test with', r.found, JSON.stringify(r));
  if (r.found) {
    const y = await page.evaluate(async ({ x, z }) => {
      const { spawnAt } = window.game;
      return spawnAt ? spawnAt(x + 0.5, z + 0.5) : null;
    }, r);
    check('spawnAt on an island column puts the player below the island', y !== null && y < r.base, `y ${y} base ${r.base} top ${r.top}`);
  }
  await g.close();
}

// 7. Custom values set in the form do not leak into a Flat world's stored settings.
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  await page.fill('#nw-name', 'Flat After Custom');
  await page.selectOption('#nw-type', 'custom');
  await page.fill('#nw-g-sea', '100');
  await page.fill('#nw-g-treeDensity', '2');
  await page.fill('#nw-g-caveDensity', '0');
  await page.click('#nw-g-skyIslands');
  await page.click('#nw-g-none');
  await page.click('#nw-g-biomes input[value="desert"]');
  await page.selectOption('#nw-type', 'flat');
  await page.click('#create-world');
  await waitReady(page);
  const r = await page.evaluate(async (k) => {
    const { normalizeGen } = await import('/src/gensettings.js');
    const { SURFACE_BIOME_KEYS } = await import('/src/biomes.js');
    const list = JSON.parse(localStorage.getItem(k));
    const e = list.find((w) => w.name === 'Flat After Custom');
    return { gen: e?.gen, want: normalizeGen({ type: 'flat' }, SURFACE_BIOME_KEYS), sea: window.game.world.sea };
  }, WORLDS_KEY);
  check('flat after editing Custom: stored gen is the plain Flat preset', JSON.stringify(r.gen) === JSON.stringify(r.want), JSON.stringify(r.gen));
  check('flat after editing Custom: sea level 192', r.sea === 192, r.sea);
  check('no page errors (flat after custom)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 8. A Custom world limited to some biomes: stored list, and the world only has those.
{
  const g = await startGame({ query: '', title: true });
  const { page } = g;
  await openCreate(page);
  await page.fill('#nw-name', 'Dry Lands');
  await page.selectOption('#nw-type', 'custom');
  await page.click('#nw-g-none');
  for (const k of ['desert', 'savanna', 'badlands']) await page.click(`#nw-g-biomes input[value="${k}"]`);
  await page.click('#create-world');
  await waitReady(page);
  const r = await page.evaluate(async (k) => {
    const { BIOME_KEYS } = await import('/src/biomes.js');
    const list = JSON.parse(localStorage.getItem(k));
    const e = list.find((w) => w.name === 'Dry Lands');
    const { world, player } = window.game;
    const seen = new Set();
    for (let dz = -2048; dz <= 2048; dz += 64) for (let dx = -2048; dx <= 2048; dx += 64) {
      seen.add(BIOME_KEYS[world.terrain.sample(Math.floor(player.pos[0]) + dx, Math.floor(player.pos[2]) + dz).biome]);
    }
    const x = Math.floor(player.pos[0]), z = Math.floor(player.pos[2]);
    return { gen: e?.gen, seen: [...seen].sort(), here: BIOME_KEYS[world.biomeAt(x, z)] };
  }, WORLDS_KEY);
  check('custom subset: stored biome list', JSON.stringify([...(r.gen?.biomes || [])].sort()) === JSON.stringify(['badlands', 'desert', 'savanna']), JSON.stringify(r.gen));
  check('custom subset: only the chosen biomes in the world', r.seen.every((b) => ['badlands', 'desert', 'savanna'].includes(b)) && r.seen.length >= 2, r.seen.join(','));
  check('custom subset: the player spawned in one of them', ['badlands', 'desert', 'savanna'].includes(r.here), r.here);
  check('no page errors (custom subset)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

summary();

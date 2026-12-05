// 2.5 keeps its worlds apart from 2.4's, and shows older worlds greyed out on the title screen.
import { startGame, check, summary } from './lib.mjs';

const OLD_TEXT = 'Made in 2.4 or earlier — play it with game 2.4';
const OLD_LIST = JSON.stringify([{ id: 'a', name: 'My World', mode: 'survival', difficulty: 'normal', lastPlayed: 1 }]);
const OLD_SAVE = '{"seed":1}';

const seedInit = (entries) => `(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; for (const [k, v] of ${JSON.stringify(entries)}) localStorage.setItem(k, v); } })();`;

async function openWorlds(page) {
  await page.click('#t-single');
  await page.waitForSelector('#t-worlds:not([hidden])');
}

// 1. An old world: greyed row without buttons; 2.4's keys stay byte-identical.
{
  const g = await startGame({ query: '', title: true, init: seedInit([['blockhaven-worlds', OLD_LIST], ['blockhaven-world:a', OLD_SAVE], ['blockhaven-current-world', 'a']]) });
  const { page } = g;
  await openWorlds(page);
  const row = await page.evaluate(() => {
    const r = [...document.querySelectorAll('#world-list .world-row')].find((x) => x.textContent.includes('My World'));
    return r ? { text: r.textContent, buttons: r.querySelectorAll('button').length, old: r.classList.contains('old') } : null;
  });
  check('old world row shown', Boolean(row));
  check('old row has the 2.4 text', Boolean(row) && row.text.includes(OLD_TEXT), row?.text);
  check('old row has no buttons', row?.buttons === 0);
  check('old row is class "world-row old"', row?.old === true);
  await page.click('#open-newworld');
  await page.fill('#nw-name', 'Fresh');
  await page.click('#create-world');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  const st = await page.evaluate(() => ({
    list: localStorage.getItem('blockhaven-worlds'),
    save: localStorage.getItem('blockhaven-world:a'),
    cur: localStorage.getItem('blockhaven-current-world'),
    saved2: (() => { const k = Object.keys(localStorage).find((x) => x.startsWith('blockhaven-world2:')); try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } })(),
    v2: JSON.parse(localStorage.getItem('blockhaven-worlds-v2') || '[]'),
    keys: Object.keys(localStorage),
  }));
  check('2.4 list untouched', st.list === OLD_LIST);
  check('2.4 save untouched', st.save === OLD_SAVE);
  check('2.4 current-world key untouched', st.cur === 'a', st.cur);
  check('browser save parses and has format 2', st.saved2?.format === 2, JSON.stringify(st.saved2)?.slice(0, 60));
  check('one v2 entry with format 2 and standard gen', st.v2.length === 1 && st.v2[0].format === 2 && st.v2[0].gen?.type === 'standard', JSON.stringify(st.v2));
  check('a blockhaven-world2: key exists', st.keys.some((k) => k.startsWith('blockhaven-world2:')));
  check('no page errors (old world)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 2. Bad old data: no old rows, no errors, still can create a world.
for (const bad of ['{not json', '{"a":1}', '[{ "id": 5 }]']) {
  const g = await startGame({ query: '', title: true, init: seedInit([['blockhaven-worlds', bad]]) });
  const { page } = g;
  await openWorlds(page);
  const rows = await page.evaluate(() => document.querySelectorAll('#world-list .world-row').length);
  check(`bad old data ${bad}: no rows`, rows === 0, rows);
  await page.click('#open-newworld');
  await page.click('#create-world');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  check(`bad old data ${bad}: game ready`, await page.evaluate(() => window.game.ready === true));
  check(`bad old data ${bad}: no page errors`, g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

// 3. A v2 entry with no save: row shows, Play starts a fresh world.
{
  const g = await startGame({ query: '', title: true, init: seedInit([['blockhaven-worlds-v2', JSON.stringify([{ id: 'x', name: 'Broken' }])]]) });
  const { page } = g;
  await openWorlds(page);
  const has = await page.evaluate(() => [...document.querySelectorAll('#world-list .world-row')].some((r) => r.textContent.includes('Broken') && r.querySelector('button')));
  check('v2 entry without save is listed', has);
  await page.click('#world-list .world-row button.primary');
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 120000 });
  check('Play starts a fresh world: game ready', await page.evaluate(() => window.game.ready === true));
  check('no page errors (broken entry)', g.errors.length === 0, g.errors.join(' | '));
  await g.close();
}

summary();

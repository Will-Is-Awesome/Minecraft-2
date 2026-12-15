// Multiplayer (step 2): two games in one browser play on a server running in this process.
import { startPages, startServer, check, summary, shot } from './lib.mjs';

const server = await startServer();
const q = (name) => `?join=${encodeURIComponent(server.url)}&invite=${encodeURIComponent(server.invite(name))}&name=${name}`;
// The host's own game: a one-time local token and the server's fingerprint, no invite.
const qHost = (name) => `?join=${encodeURIComponent(server.url)}&token=${server.host.localToken()}&fp=${server.host.fingerprint}&name=${name}`;
let close = async () => {};
try {
  const started = await startPages([q('Ada'), q('Bo')]);
  close = started.close;
  const [A, B] = started.pages.map((p) => p.page);
  const errors = started.pages.map((p) => p.errors);
  const ids = await Promise.all([A, B].map((p) => p.evaluate(() => window.game.remote.you)));
  const [idA, idB] = ids;
  const engine = server.host.engine;
  check('both games joined the server', ids.every(Boolean) && idA !== idB && server.host.online().length === 2, JSON.stringify(server.host.online()));

  const play = async (page) => {
    if (await page.evaluate(() => window.game.state === 'playing')) return;
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  };
  const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

  // ---- Each sees the other move ----
  await play(A);
  const seenBefore = await B.evaluate((id) => window.game.remote.others.get(id)?.pos ?? null, idA);
  await A.keyboard.down('KeyW');
  await A.waitForFunction((z) => window.game.player.pos[2] < z - 1.5, seenBefore[2], { timeout: 10000 }).catch(() => {});
  await A.keyboard.up('KeyW');
  const walked = await A.evaluate(() => [...window.game.player.pos]);
  const followed = await until(B, ([id, to]) => {
    const o = window.game.remote.others.get(id);
    return o && Math.hypot(o.pos[0] - to[0], o.pos[2] - to[2]) < 0.3;
  }, [idA, walked]);
  check('B sees A walk', seenBefore && followed && Math.hypot(walked[0] - seenBefore[0], walked[2] - seenBefore[2]) > 1, JSON.stringify({ seenBefore, walked }));
  const serverHasA = engine.players.get(idA).body.pos;
  check('the server has A where A walked', Math.hypot(serverHasA[0] - walked[0], serverHasA[2] - walked[2]) < 0.3);

  // ---- A places a block and B sees it ----
  const { B: BL } = await import('../../src/blocks.js');
  engine.act(idA, { t: 'mode', mode: 'creative' });
  engine.act(idB, { t: 'mode', mode: 'creative' });
  engine.players.get(idA).inv.slots[0] = { id: BL.GLASS, count: 10 };
  await until(A, () => window.game.inv.slots[0]?.count === 10);
  const placed = await A.evaluate(() => {
    const { player, world } = window.game;
    const x = Math.floor(player.pos[0]) + 2, z = Math.floor(player.pos[2]);
    const y = Math.floor(player.pos[1] - 0.01); // the ground under the player (the world is flat)
    window.game.engine.act('local', { t: 'select', slot: 0 });
    window.game.engine.act('local', { t: 'place', hit: { x, y, z, id: world.getBlock(x, y, z), normal: [0, 1, 0] } });
    return [x, y + 1, z];
  });
  const bSees = await until(B, ([x, y, z, id]) => window.game.world.getBlock(x, y, z) === id, [...placed, BL.GLASS]);
  check('A places a block and B sees it', bSees && engine.world.getBlock(...placed) === BL.GLASS, JSON.stringify(placed));

  // ---- B breaks the block A placed ----
  await B.evaluate(([x, y, z, id]) => window.game.engine.act('local', { t: 'break', hit: { x, y, z, id, normal: [0, 1, 0] } }), [...placed, BL.GLASS]);
  const aSeesGone = await until(A, ([x, y, z]) => window.game.world.getBlock(x, y, z) === 0, placed);
  check('B breaks the block A placed, and A sees it go', aSeesGone && engine.world.getBlock(...placed) === 0);

  // ---- Both open one chest and see each other's change ----
  const chest = [placed[0], placed[1], placed[2] + 1];
  engine.world.setBlock(...chest, BL.CHEST);
  engine.world.dataAt(...chest).slots[0] = { id: BL.DIRT, count: 5 };
  for (const p of [A, B]) await until(p, ([x, y, z, id]) => window.game.world.getBlock(x, y, z) === id, [...chest, BL.CHEST]);
  const opened = await Promise.all([A, B].map((p) => p.evaluate((c) => window.game.openBlock(...c), chest)));
  const filled = await Promise.all([A, B].map((p) => until(p, () => window.game.ui.open?.data?.slots?.[0]?.count === 5)));
  check('both open the chest and see what it holds', opened.every(Boolean) && filled.every(Boolean), JSON.stringify({ opened, filled }));
  await A.evaluate(() => window.game.engine.act('local', { t: 'slot', ref: { area: 'block', i: 0 } }));
  const bSeesTaken = await until(B, () => window.game.ui.open?.data?.slots?.[0] === null
    && !document.querySelector('#bs-chest .slot')?.innerHTML.trim());
  const aHolds = await until(A, () => window.game.ui.cursor?.count === 5);
  check('A takes the stack; B\'s open chest shows it gone', bSeesTaken && aHolds);
  const bothScreens = await Promise.all([A, B].map((p) => p.evaluate(() => window.game.state)));
  check('both still have the chest open', bothScreens.every((s) => s === 'inventory'), JSON.stringify(bothScreens));

  // ---- Seeing each other: names, chat, the player list, admin commands (Task 7) ----
  for (const p of [A, B]) await p.keyboard.press('Escape'); // close the chest
  const chatHas = (page, re) => until(page, (src) => [...document.querySelectorAll('#chat .chat-line')].some((l) => new RegExp(src).test(l.textContent)), re.source);
  const started2 = await startPages([qHost('Hana')]);
  const H = started2.pages[0].page;
  errors.push(started2.pages[0].errors);
  const closeH = started2.close;
  const prevClose = close;
  close = async () => { await closeH(); await prevClose(); };
  check('B is told "Hana joined"', await chatHas(B, /^Hana joined$/));
  await play(B);
  await B.keyboard.press('KeyT');
  const chatOpen = await until(B, () => window.game.state === 'chat' && document.activeElement === document.querySelector('#chat input'));
  await B.keyboard.type('hello from Bo');
  await B.keyboard.press('Enter');
  const aGot = await chatHas(A, /^Bo: hello from Bo$/);
  check('T opens chat; B\'s line reaches A', chatOpen && aGot);
  const backToPlay = await until(B, () => window.game.state !== 'chat' && !document.querySelector('#chat').classList.contains('open'));
  check('Enter closes the chat', backToPlay);

  await play(H);
  await H.keyboard.down('Tab');
  const list = await until(H, () => {
    const el = document.getElementById('player-list');
    const rows = [...el.querySelectorAll('.player-row')].map((r) => r.textContent);
    return !el.hidden && rows.length === 3 && rows[0].startsWith('Hana') && rows[0].includes('admin') && rows.some((r) => r === 'Ada') && rows.some((r) => r === 'Bo');
  });
  await H.keyboard.up('Tab');
  const listGone = await until(H, () => document.getElementById('player-list').hidden);
  check('Tab held lists everyone, with the host marked admin', list && listGone);

  // A's name over A's figure on B's screen.
  engine.players.get(idA).body.pos = [...engine.players.get(idB).body.pos].map((v, i) => v + (i === 2 ? -4 : 0));
  const bAt = engine.players.get(idB).body.pos;
  engine.players.get('host').body.pos = [bAt[0] + 2.5, bAt[1], bAt[2] - 5]; // out of B's head (they started on one spot)
  await A.evaluate(() => { window.game.player.yaw = Math.PI; window.game.player.pitch = 0; }); // A faces B
  await B.evaluate(() => { window.game.player.yaw = 0; window.game.player.pitch = 0; });
  const label = await until(B, (id) => {
    const f = window.game.others?.figures.get(id);
    if (!f || f.label.hidden || f.label.textContent !== 'Ada') return false;
    const r = f.label.getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - innerWidth / 2) < 60 && r.bottom < innerHeight / 2 && r.bottom > 0;
  }, idA);
  const figureDrawn = await B.evaluate((id) => window.game.entities.figures.some((f) => f.id === id), idA);
  check('A\'s name shows over A\'s figure on B\'s screen', label && figureDrawn);
  await shot(B, 'multiplayer-figure.png', ' (A as B sees them)');

  await H.keyboard.press('KeyT');
  await until(H, () => window.game.state === 'chat');
  await H.keyboard.type('/mode Bo survival');
  await H.keyboard.press('Enter');
  const bMode = await until(B, () => window.game.player.mode === 'survival');
  check('/mode Bo survival from the host changes B', bMode && engine.players.get(idB).mode === 'survival');

  // ---- The Multiplayer screen: paste an invite, join, and find the server listed after (Task 8) ----
  await closeH();
  close = prevClose;
  const started3 = await startPages([''], { ready: false });
  const C = started3.pages[0].page;
  errors.push(started3.pages[0].errors);
  const closeC = started3.close;
  close = async () => { await closeC(); await prevClose(); };
  await C.waitForSelector('#t-multi', { state: 'visible', timeout: 60000 });
  await C.click('#t-multi');
  await C.fill('#mp-name', 'Cy');
  await C.press('#mp-name', 'Tab');
  await C.fill('#mp-invite', 'not an invite');
  await C.click('#mp-join');
  const said = await until(C, () => /not an invite/.test(document.getElementById('mp-error').textContent));
  check('the Multiplayer screen says when pasted text is not an invite', said);
  await C.fill('#mp-invite', server.invite('Cy'));
  await C.click('#mp-join');
  const cJoined = await until(C, () => window.game?.ready && window.game.remote?.name === 'Cy', null, 120000);
  check('pasting an invite on the Multiplayer screen joins the server', cJoined && server.host.online().some((p) => p.name === 'Cy'),
    cJoined ? '' : JSON.stringify(await C.evaluate(() => ({ url: location.search.slice(0, 80), closed: document.getElementById('closed').hidden ? null : document.getElementById('closed-reason').textContent, remote: Boolean(window.game?.remote) }))));
  await C.evaluate(() => { document.getElementById('menu').hidden = false; });
  await C.click('#save-quit');
  await C.waitForSelector('#t-multi', { state: 'visible', timeout: 60000 });
  await C.click('#t-multi');
  const listed = await until(C, (name) => [...document.querySelectorAll('#mp-list .world-title')].some((t) => t.textContent === name), server.host.info.name);
  check('the server is listed on the Multiplayer screen afterwards', listed, await C.evaluate(() => document.getElementById('mp-list').textContent));
  const left = await (async () => { const end = Date.now() + 10000; while (Date.now() < end) { if (!server.host.online().some((p) => p.name === 'Cy')) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })();
  await C.click('#mp-list .world-row .primary');
  const rejoined = await until(C, () => window.game?.ready && window.game.remote?.name === 'Cy', null, 120000);
  check('Join on a listed server joins again with no invite', left && rejoined);
  await closeC();
  close = prevClose;

  // ---- PvP (a server setting, off by default): a click on another player's figure ----
  for (const id of [idA, idB]) engine.act(id, { t: 'mode', mode: 'survival' });
  const bNow = engine.players.get(idB).body.pos;
  server.host.teleport(idA, [bNow[0], bNow[1], bNow[2] - 2.5]);
  await until(A, ([id, at]) => {
    const f = window.game.others?.figures.get(id);
    return f && Math.hypot(f.pos[0] - at[0], f.pos[2] - at[2]) < 0.2 && Math.abs(window.game.player.pos[2] - (at[2] - 2.5)) < 0.3;
  }, [idB, [...bNow]]);
  await play(A);
  await A.evaluate(() => { window.game.player.yaw = Math.PI; window.game.player.pitch = 0; }); // A faces B
  const click = () => A.evaluate(() => {
    const c = document.querySelector('canvas');
    c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    c.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
  });
  const health = () => engine.players.get(idB).body.health;
  const before = health();
  engine.players.get(idB).body.invuln = 0;
  await click();
  await new Promise((r) => setTimeout(r, 800));
  check('with PvP off, a click on another player does nothing', health() === before && await A.evaluate(() => window.game.remote.pvp === false), `${before} -> ${health()}`);
  server.host.applySettings({ ...server.host.settings, pvp: true });
  await until(A, () => window.game.remote.pvp === true);
  engine.players.get(idB).body.invuln = 0;
  await click();
  const hurt = await (async () => { const end = Date.now() + 5000; while (Date.now() < end) { if (health() < before) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })();
  check('with PvP on, a click on another player hurts them', hurt, `${before} -> ${health()}; looking at ${JSON.stringify(await A.evaluate(() => window.game.lookHit()))}`);
  server.host.applySettings({ ...server.host.settings, pvp: false });

  // ---- The server stops: both see it ----
  await server.stop('The server closed.');
  const closed = await Promise.all([A, B].map((p) => until(p, () => !document.getElementById('closed').hidden
    && document.getElementById('closed-title').textContent === 'The server closed')));
  check('stopping the server shows "The server closed" on both', closed.every(Boolean), JSON.stringify(closed));
  const states = await Promise.all([A, B].map((p) => p.evaluate(() => ({ state: window.game.state, screen: window.game.ui.screen }))));
  check('no screen is left open and play has stopped', states.every((s) => s.state === 'closed' && !s.screen), JSON.stringify(states));
  await A.click('#closed-back');
  const backAtTitle = await until(A, () => !document.getElementById('title').hidden, null, 30000);
  check('Back to title goes to the title screen', backAtTitle);

  check('no page errors', errors.every((e) => e.length === 0), JSON.stringify(errors).slice(0, 400));
} finally {
  await server.stop().catch(() => {});
  await close();
}
summary();

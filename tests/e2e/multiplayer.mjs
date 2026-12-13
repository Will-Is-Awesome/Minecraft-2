// Multiplayer (step 2): two games in one browser play on a server running in this process.
import { startPages, startServer, check, summary } from './lib.mjs';

const server = await startServer();
const q = (name) => `?join=${encodeURIComponent(server.url)}&invite=${encodeURIComponent(server.invite(name))}&name=${name}`;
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
    await page.evaluate(() => { document.getElementById('menu').hidden = false; });
    await page.click('#play');
    await page.waitForFunction(() => window.game.state === 'playing', null, { timeout: 10000 });
  };
  const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

  // ---- Each sees the other move ----
  await play(A);
  const seenBefore = await B.evaluate((id) => window.game.remote.others.get(id)?.pos ?? null, idA);
  await A.keyboard.down('KeyW');
  await A.waitForTimeout(1200);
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
    let y = Math.floor(player.pos[1]);
    while (y > 0 && world.getBlock(x, y, z) === 0) y--;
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

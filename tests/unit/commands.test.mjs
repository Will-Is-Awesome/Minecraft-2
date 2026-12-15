// Chat and admin commands on a server (multiplayer step 2): a Host over an engine, players joined
// through the real handshake, and what each of them hears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, join, ticks, until } from './hosthelp.mjs';
import { HELP } from '../../src/server/commands.js';

const say = (c, text) => c.sc.send({ m: 'chat', text });
const lines = (c) => c.of('chat').map((m) => (m.from ? `<${m.from}> ${m.text}` : m.text));
const heard = (c, re) => lines(c).some((l) => re.test(l));
const wait = (c, re) => until(() => heard(c, re));

async function three() {
  const h = await setup();
  const host = await join(h, 'Hana', { invite: false, hello: { localToken: h.host.localToken() } });
  const a = await join(h, 'Ada'), b = await join(h, 'Bo');
  await ticks(h, 5);
  return { h, host, a, b };
}

test('a chat line reaches everyone with its sender\'s name', async () => {
  const { host, a, b } = await three();
  say(a, '  hello there  ');
  for (const c of [host, a, b]) await wait(c, /^<Ada> hello there$/);
});

test('joining, leaving, dying and earning are told to everyone', async () => {
  const { h, host, a, b } = await three();
  await wait(host, /^Ada joined$/);
  await wait(a, /^Bo joined$/);
  h.engine.players.get(b.you).body.damage(1000, null, 'lava');
  await ticks(h, 2);
  await wait(a, /^Bo burned in lava$/);
  h.engine.send(a.you, 'achievement', { id: 'first_timber' });
  await wait(b, /^Ada earned First Timber$/);
  b.sc.send({ m: 'bye' });
  await wait(a, /^Bo left$/);
});

test('admin commands work for the host and are refused for others', async () => {
  const { h, host, a, b } = await three();
  say(a, '/mode Bo creative');
  await wait(a, /^Only admins can do that\.$/);
  assert.equal(h.engine.players.get(b.you).mode, 'survival');

  say(host, '/mode bo creative'); // names are matched without case
  await until(() => h.engine.players.get(b.you).mode === 'creative');
  await wait(b, /creative/i);

  say(host, '/time night');
  await until(() => Math.abs(h.engine.time - 0.6) < 0.01);
  say(host, '/time 0.25');
  await until(() => Math.abs(h.engine.time - 0.25) < 0.01);
  say(host, '/weather storm');
  await until(() => h.engine.weather.type === 'storm');

  const pb = h.engine.players.get(b.you).body;
  pb.pos = [pb.pos[0] + 30, pb.pos[1], pb.pos[2]];
  await ticks(h, 2);
  say(host, '/tp Ada Bo');
  await until(() => Math.hypot(h.engine.players.get(a.you).body.pos[0] - pb.pos[0], h.engine.players.get(a.you).body.pos[2] - pb.pos[2]) < 0.01);
  await ticks(h, 2);
  assert.ok(a.of('pos').some((m) => Math.abs(m.pos[0] - pb.pos[0]) < 0.01), 'Ada\'s game is moved');
  say(host, '/tp Bo');
  await until(() => Math.abs(h.engine.players.get(host.you).body.pos[0] - pb.pos[0]) < 0.01);

  say(host, '/admin Ada');
  await until(() => h.host.server.players[a.you].admin === true);
  await until(() => b.of('player').some((m) => m.id === a.you && m.admin));
  say(a, '/weather clear'); // Ada is an admin now
  await until(() => h.engine.weather.type === 'clear');

  say(host, '/rename Bo Bea Two');
  await until(() => h.host.server.players[b.you].name === 'Bea Two');
  await until(() => a.of('player').some((m) => m.id === b.you && m.name === 'Bea Two'));
  say(host, '/rename Bea Two Ada');
  await wait(host, /taken/);
  assert.equal(h.host.server.players[b.you].name, 'Bea Two');

  say(host, '/kick Bea Two');
  await until(() => !h.host.sessions.has(b.you));
  await until(() => b.of('closing').length === 1 && /removed you/.test(b.last('closing').reason));
  await wait(a, /^Bea Two was removed/);

  let saved = 0;
  h.host.save = () => { saved++; };
  say(host, '/save');
  await until(() => saved === 1);
  await wait(host, /^Saved/);
});

test('unknown commands and /help answer with the list', async () => {
  const { host } = await three();
  say(host, '/dance');
  await wait(host, /Unknown command \/dance/);
  for (const l of HELP) await wait(host, new RegExp(`^${l.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`));
  const before = host.of('chat').length;
  say(host, '/help');
  await until(() => host.of('chat').length >= before + HELP.length);
});

test('a command naming nobody says so', async () => {
  const { h, host } = await three();
  say(host, '/mode Zed creative');
  await wait(host, /Nobody called Zed is playing/);
  say(host, '/mode Ada flying');
  await wait(host, /survival or creative/);
  await ticks(h, 1);
});

test('a player sending many lines at once is told to slow down', async () => {
  const { a, b } = await three();
  for (let i = 0; i < 12; i++) say(a, `line ${i}`);
  await wait(a, /^Slow down/);
  await wait(b, /^<Ada> line 7$/);
  assert.ok(!heard(b, /^<Ada> line 8$/));
});

test('an admin cannot remove the host', async () => {
  const { h, host, a } = await three();
  say(host, '/admin Ada');
  await wait(a, /admin/i);
  say(a, '/kick Hana');
  await wait(a, /^You can't remove the host\.$/);
  await ticks(h, 3);
  assert.ok(h.engine.players.has(host.you), 'the host is still playing');
});

// ---------- More commands (step 5): the Server app's console runs these as the server ----------
test('/list says who is playing', async () => {
  const { h } = await three();
  assert.deepEqual(h.host.command('list'), ['3 of 10 playing: Hana (admin), Ada, Bo']);
});

test('/unadmin takes the admin mark away, also from someone who is away, never from the host', async () => {
  const { h, a, b } = await three();
  h.host.command('/admin Ada');
  assert.equal(h.host.server.players[a.you].admin, true);
  a.sc.send({ m: 'bye' });
  await until(() => !h.host.sessions.has(a.you));
  assert.deepEqual(h.host.command('/unadmin ada'), ['Ada is no longer an admin.']);
  assert.equal(h.host.server.players[a.you].admin, false);
  assert.deepEqual(h.host.command('/unadmin Ada'), ['Ada is not an admin.']);
  assert.deepEqual(h.host.command('/unadmin Hana'), ['The host is always an admin.']);
  assert.deepEqual(h.host.command('/unadmin Zed'), ['Nobody called Zed has played here.']);
  // /admin works for someone who is away too.
  assert.deepEqual(h.host.command('/admin Ada'), []);
  assert.equal(h.host.server.players[a.you].admin, true);
  assert.ok(b.you);
});

test('/remove takes a player off the server: they need a new invite, and their name is free', async () => {
  const { h, a, b } = await three();
  assert.deepEqual(h.host.command('/remove Bo'), ['Bo was taken off the server. They need a new invite to come back.']);
  await until(() => !h.host.sessions.has(b.you));
  await until(() => b.of('closing').length === 1);
  assert.equal(h.host.server.players[b.you], undefined);
  const back = await join(h, 'Bo', { identity: b.identity, invite: false });
  assert.match(back.last('refuse').reason, /need an invite/);
  const other = await join(h, 'Bo');
  assert.ok(other.you, 'the name is free for another player');
  assert.deepEqual(h.host.command('/remove Hana'), ['You can\'t remove the host.']);
  assert.deepEqual(h.host.command('/remove Zed'), ['Nobody called Zed has played here.']);
  assert.ok(a.you);
});

test('/invites lists the invites still waiting and /revoke drops them', async () => {
  let now = 1e12;
  const h = await setup({ clock: () => now });
  assert.deepEqual(h.host.command('/invites'), ['No invites are waiting.']);
  h.host.makeInvite({ name: 'Sam', days: 3 });
  h.host.makeInvite({ days: 1 });
  h.host.makeInvite({ name: 'Old', days: 1 });
  now += 1.5 * 24 * 3600 * 1000; // the one-day invites have run out
  assert.deepEqual(h.host.command('/invites'), ['Invites waiting:', 'Sam: 2 days left']);
  h.host.makeInvite({ days: 1 });
  assert.deepEqual(h.host.command('/invites'), ['Invites waiting:', 'Sam: 2 days left', '(any name): 1 day left']);
  assert.deepEqual(h.host.command('/revoke sam'), ['Dropped 1 invite for Sam.']);
  assert.deepEqual(h.host.command('/revoke Sam'), ['No invite is waiting for Sam.']);
  assert.deepEqual(h.host.command('/revoke'), ['Say whose invite, e.g. /revoke Sam, or /revoke all.']);
  assert.deepEqual(h.host.command('/revoke all'), ['Dropped 1 invite.']);
  assert.deepEqual(h.host.command('/invites'), ['No invites are waiting.']);
});

test('/say tells everyone, and /difficulty changes it for the world', async () => {
  const { h, a } = await three();
  assert.deepEqual(h.host.command('/say Back in five minutes'), []);
  await wait(a, /^Back in five minutes$/);
  assert.deepEqual(h.host.command('/say'), ['Say what to tell everyone, e.g. /say Back soon.']);
  assert.deepEqual(h.host.command('/difficulty hard'), ['The difficulty is now hard.']);
  assert.equal(h.engine.difficulty, 'hard');
  assert.deepEqual(h.host.command('/difficulty brutal'), ['Say peaceful, easy, normal or hard, e.g. /difficulty easy.']);
  // A difficulty the settings name follows the command, so a restart does not put the old one back.
  h.host.applySettings({ ...h.host.settings, difficulty: 'easy' });
  h.host.command('/difficulty normal');
  assert.equal(h.host.settings.difficulty, 'normal');
});

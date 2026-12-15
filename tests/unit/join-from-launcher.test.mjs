// Started by the launcher straight into a server, the list of servers shared with the launcher,
// and asking the launcher to start the game again in a server's setup (multiplayer step 5).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mergeServer, restartRequest, wsUrl } from '../../src/client/multiplayer.js';
import { makeInvite } from '../../src/net/invite.js';
import { RemoteEngine } from '../../src/client/remote.js';
import { makeIdentity } from '../../src/net/secure.js';
import { setup, join, pair } from './hosthelp.mjs';

const require = createRequire(import.meta.url);
const { parseLaunchArgs, joinQueryFor } = require('../../desktop/launch-args.js');
const { serversPath, joinRequestText } = require('../../desktop/player-files.js');

const FP = 'bh-' + 'a'.repeat(26);
const invite = () => makeInvite({ server: 'Saturday Crew', addresses: ['192.168.1.5:47474', '100.64.0.9:47474'], fingerprint: FP, secret: 'abcdefgh12345678', expires: 0 });

test('the launcher\'s server arguments open the game joining that server', () => {
  const inv = invite();
  const launch = parseLaunchArgs(['--player-name', 'Sam', '--server-address=192.168.1.5:47474', `--server-fingerprint=${FP}`, `--server-invite=${inv}`]);
  assert.deepEqual(launch.server, { address: '192.168.1.5:47474', fingerprint: FP, invite: inv });
  const q = new URLSearchParams(joinQueryFor(launch));
  assert.equal(q.get('join'), 'ws://192.168.1.5:47474');
  assert.equal(q.get('fp'), FP);
  assert.equal(q.get('invite'), inv);
  assert.equal(q.get('name'), 'Sam');
  // Separate values, a ws:// address and no invite work too.
  const again = parseLaunchArgs(['--server-address', 'ws://[fd7a::1]:47474', '--server-fingerprint', FP]);
  assert.deepEqual(again.server, { address: '[fd7a::1]:47474', fingerprint: FP, invite: null });
  assert.equal(new URLSearchParams(joinQueryFor(again)).has('invite'), false);
});

test('without a whole, plain server address and fingerprint the game opens at its title', () => {
  assert.equal(parseLaunchArgs([]).server, null);
  assert.equal(joinQueryFor(parseLaunchArgs([])), '');
  for (const args of [
    ['--server-address=192.168.1.5:47474'],
    [`--server-fingerprint=${FP}`],
    ['--server-address=evil.example/path?x=1', `--server-fingerprint=${FP}`],
    ['--server-address=host', `--server-fingerprint=${FP}`],
    ['--server-address=192.168.1.5:47474', '--server-fingerprint=bh-short'],
  ]) assert.equal(parseLaunchArgs(args).server, null, args.join(' '));
  // An invite that is not one is left out; the server is still joined (a known player needs none).
  assert.equal(parseLaunchArgs(['--server-address=a.b:1', `--server-fingerprint=${FP}`, '--server-invite=hello']).server.invite, null);
});

test('the servers list is the launcher\'s when the launcher names its folder', () => {
  assert.equal(serversPath('/l', '/g/data'), path.join('/l', 'servers.json'));
  assert.equal(serversPath(null, '/g/data'), path.join('/g/data', 'servers.json'));
});

test('remembering a server keeps what the launcher wrote about it, and drops the used invite', () => {
  const list = [
    { fingerprint: 'bh-' + 'b'.repeat(26), name: 'Other', address: 'x:1', last: 5 },
    { fingerprint: FP, name: 'Old name', address: '192.168.1.5:47474', addresses: ['192.168.1.5:47474'], invite: 'bh-invite:xyz', added: 3, profileId: 'p1', allowedMods: ['h'], last: null },
  ];
  const out = mergeServer(list, { fingerprint: FP, name: 'Saturday Crew', address: 'ws://100.64.0.9:47474' }, 99);
  assert.deepEqual(out[0], { fingerprint: FP, name: 'Saturday Crew', address: 'ws://100.64.0.9:47474', addresses: ['192.168.1.5:47474'], added: 3, profileId: 'p1', allowedMods: ['h'], last: 99 });
  assert.equal(out.length, 2);
  assert.equal(out[1].name, 'Other');
  assert.deepEqual(mergeServer([], { fingerprint: FP, name: '', address: 'a:1' }, 7), [{ fingerprint: FP, name: 'Server', address: 'a:1', last: 7 }]);
});

test('an address the launcher wrote without ws:// still joins', () => {
  assert.equal(wsUrl('192.168.1.5:47474'), 'ws://192.168.1.5:47474');
  assert.equal(wsUrl('ws://a:1'), 'ws://a:1');
  assert.equal(wsUrl('wss://a:1'), 'wss://a:1');
});

test('what the game asks the launcher for names the server, where it is and the invite', () => {
  const inv = invite();
  assert.deepEqual(restartRequest(new URLSearchParams({ invite: inv })), { fingerprint: FP, address: '192.168.1.5:47474', invite: inv });
  assert.deepEqual(restartRequest(new URLSearchParams({ join: 'ws://10.0.0.2:5', fp: FP })), { fingerprint: FP, address: '10.0.0.2:5', invite: null });
  assert.equal(restartRequest(new URLSearchParams({ join: 'ws://10.0.0.2:5' })), null, 'a server not known by its key cannot be asked for');
  // The file the desktop app leaves for the launcher: only those fields, and when.
  assert.deepEqual(JSON.parse(joinRequestText({ fingerprint: FP, address: 'a:1', invite: inv, extra: 1 }, 1234)), { fingerprint: FP, address: 'a:1', invite: inv, at: 1234 });
  assert.equal(joinRequestText({ fingerprint: 'nope', address: 'a:1' }, 1), null);
  assert.equal(joinRequestText(null, 1), null);
});

test('a refusal says in a word when the game version or the mods are what differs', async () => {
  const mods = [{ id: 'gears', name: 'Gears', version: '2.0.0', environment: 'both' }];
  const h = await setup({ info: { name: 'Test world', version: '2.6.0-test', mods } });
  assert.equal((await join(h, 'Ada')).last('refuse').code, 'mods');
  assert.equal((await join(h, 'Bo', { hello: { version: '2.5.3', mods } })).last('refuse').code, 'version');
  const noInvite = (await join(h, 'Cy', { invite: false, hello: { mods } })).last('refuse');
  assert.match(noInvite.reason, /need an invite/);
  assert.equal(noInvite.code, undefined);
});

test('the game that was refused knows that word', async () => {
  const h = await setup();
  const [c, s] = pair();
  h.host.connect(s);
  await assert.rejects(RemoteEngine.connect({
    conn: c, invite: h.host.makeInvite({}), identity: await makeIdentity(), version: '0.0.1', mods: [], name: 'Old', sink: () => {},
  }), (err) => err.code === 'version' && /This server plays Blockhaven/.test(err.message));
});

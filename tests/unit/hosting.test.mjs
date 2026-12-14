// Invite friends' server process (desktop/hosting.js) with a stand-in process: which world it serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';

const require = createRequire(import.meta.url);
const { createHosting } = require('../../desktop/hosting.js');

function fakeFork() {
  let child = null;
  const calls = [];
  const fork = (file, args) => {
    calls.push(args);
    child = new EventEmitter();
    child.postMessage = (m) => setImmediate(() => {
      if (m.type === 'localToken') child.emit('message', { type: 'localToken', token: 't' });
      if (m.type === 'stop') child.emit('exit', 0);
    });
    child.kill = () => child.emit('exit', 1);
    setImmediate(() => child.emit('message', { type: 'ready', fingerprint: 'f', ways: [] }));
    return child;
  };
  return { fork, calls, crash: () => child.emit('exit', 1) };
}

test('a world being served is known by its id until the server ends', async () => {
  const f = fakeFork();
  const hosting = createHosting({ fork: f.fork, serverPath: 'x', gameVersion: '2.6.0' });
  assert.equal(hosting.serves('w1'), false);
  await hosting.start({ worldId: 'w1', worldDir: '/tmp/none', name: 'W' });
  assert.equal(hosting.serves('w1'), true);
  assert.equal(hosting.serves('w2'), false);
  await hosting.stop();
  assert.equal(hosting.serves('w1'), false);
  await hosting.start({ worldId: 'w1', worldDir: '/tmp/none', name: 'W' });
  f.crash();
  assert.equal(hosting.serves('w1'), false, 'a crashed server serves nothing');
});

test('the server gets the game\'s mods manifest', async () => {
  const f = fakeFork();
  const hosting = createHosting({ fork: f.fork, serverPath: 'x', gameVersion: '2.6.0', modsManifest: '/tmp/mods.json' });
  await hosting.start({ worldId: 'w1', worldDir: '/tmp/none', name: 'W' });
  assert.deepEqual(f.calls[0].slice(-2), ['--mods', '/tmp/mods.json']);
  await hosting.stop();
  const without = fakeFork();
  const plain = createHosting({ fork: without.fork, serverPath: 'x', gameVersion: '2.6.0' });
  await plain.start({ worldId: 'w1', worldDir: '/tmp/none', name: 'W' });
  assert.equal(without.calls[0].includes('--mods'), false);
  await plain.stop();
});

// Invites (multiplayer step 2): text a host sends a friend, naming the server, where to reach it,
// the server's fingerprint and a one-time secret.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeInvite, readInvite } from '../../src/net/invite.js';

const sample = {
  server: 'Connor’s world',
  addresses: ['192.168.1.23:47474', '100.101.102.103:47474', 'mini-pc.tail1234.ts.net:47474', '203.0.113.5:47474'],
  fingerprint: 'bh-abcdefghijklmnopqrstuvwxyz',
  secret: 'Zq3xV9mK2pL8nR4tW7yB1cD6',
  expires: Date.UTC(2026, 11, 20),
};

test('an invite reads back', () => {
  const text = makeInvite(sample);
  assert.ok(text.startsWith('bh-invite:'));
  assert.ok(text.length < 600, `invite is ${text.length} characters`);
  assert.deepEqual(readInvite(text), sample);
  // Pasted with spaces or a line break around it still reads.
  assert.deepEqual(readInvite(`  ${text}\n`), sample);
});

test('garbage is not an invite', () => {
  assert.equal(readInvite('hello'), null);
  assert.equal(readInvite('bh-invite:'), null);
  assert.equal(readInvite('bh-invite:!!!!'), null);
  assert.equal(readInvite(null), null);
  const bad = (o) => readInvite(makeInvite({ ...sample, ...o }));
  assert.equal(bad({ addresses: [] }), null);
  assert.equal(bad({ addresses: 'x' }), null);
  assert.equal(bad({ fingerprint: 'nope' }), null);
  assert.equal(bad({ secret: '' }), null);
  assert.equal(bad({ expires: 'soon' }), null);
  assert.equal(bad({ server: 5 }), null);
});

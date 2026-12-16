// The secure channel (multiplayer step 2): the server proves it is the one the invite names, the
// client proves its key, and every message after the handshake is encrypted and can't be replayed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeIdentity, fingerprint, clientHandshake, serverHandshake, b64, unb64,
} from '../../src/net/secure.js';
import { encode, decode, MAX_MESSAGE } from '../../src/net/protocol.js';

// Two ends of an in-memory connection. `tap` sees every raw message the client end sends.
function pair() {
  const ends = [0, 1].map(() => ({ cbs: [], closed: false, sent: [] }));
  const make = (me, other) => ({
    send(data) { if (me.closed || other.closed) return; me.sent.push(data); queueMicrotask(() => other.cbs.forEach((cb) => cb(data))); },
    onMessage(cb) { me.cbs.push(cb); },
    close() { me.closed = true; other.closed = true; },
    get closed() { return me.closed; },
    inject(data) { me.cbs.forEach((cb) => cb(data)); },
    sent: me.sent,
  });
  return [make(ends[0], ends[1]), make(ends[1], ends[0])];
}

const nextMessage = (sc) => new Promise((resolve) => sc.onMessage(resolve));

test('a handshake between two Node ends exchanges messages both ways', async () => {
  const server = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  const [cs, ss] = await Promise.all([
    clientHandshake(c, client, await fingerprint(server.publicKey)),
    serverHandshake(s, server),
  ]);
  assert.equal(ss.clientKey, client.publicKey);
  const gotS = nextMessage(ss.conn);
  cs.send({ m: 'chat', text: 'hello' });
  assert.deepEqual(await gotS, { m: 'chat', text: 'hello' });
  const gotC = nextMessage(cs);
  ss.conn.send({ m: 'chat', from: null, text: 'welcome' });
  assert.deepEqual(await gotC, { m: 'chat', from: null, text: 'welcome' });
  // On the wire the text is not readable.
  const frame = c.sent[c.sent.length - 1];
  assert.ok(frame instanceof Uint8Array);
  assert.ok(!new TextDecoder().decode(frame).includes('hello'));
});

test('messages arrive in the order they were sent', async () => {
  const server = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  const [cs, ss] = await Promise.all([
    clientHandshake(c, client, await fingerprint(server.publicKey)), serverHandshake(s, server),
  ]);
  const got = [];
  const done = new Promise((resolve) => ss.conn.onMessage((m) => { got.push(m.i); if (got.length === 50) resolve(); }));
  for (let i = 0; i < 50; i++) cs.send({ m: 'act', i });
  await done;
  assert.deepEqual(got, [...Array(50).keys()]);
});

test('a server whose fingerprint differs is refused', async () => {
  const server = await makeIdentity(), other = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  serverHandshake(s, server).catch(() => {});
  await assert.rejects(clientHandshake(c, client, await fingerprint(other.publicKey)),
    { message: 'This is not the server the invite is for' });
  assert.ok(c.closed);
});

test('a client signature over another transcript is refused', async () => {
  const server = await makeIdentity();
  const [c, s] = pair();
  const result = serverHandshake(s, server);
  // A hand-made client that signs the wrong bytes.
  const subtle = globalThis.crypto.subtle;
  const eph = await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
  const id = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const reply = new Promise((resolve) => c.onMessage(resolve));
  c.send(JSON.stringify({ hs: 1, e: b64(new Uint8Array(await subtle.exportKey('raw', eph.publicKey))), n: b64(crypto.getRandomValues(new Uint8Array(32))) }));
  await reply;
  const sig = new Uint8Array(await subtle.sign('Ed25519', id.privateKey, new TextEncoder().encode('some other transcript')));
  c.send(JSON.stringify({ k: b64(new Uint8Array(await subtle.exportKey('raw', id.publicKey))), s: b64(sig) }));
  await assert.rejects(result, { message: 'The player key could not be checked' });
  assert.ok(s.closed);
});

test('the server can refuse a client key it does not accept', async () => {
  const server = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  clientHandshake(c, client, await fingerprint(server.publicKey)).catch(() => {});
  await assert.rejects(serverHandshake(s, server, () => false), { message: 'The player key could not be checked' });
});

test('a replayed frame closes the connection', async () => {
  const server = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  const [cs, ss] = await Promise.all([
    clientHandshake(c, client, await fingerprint(server.publicKey)), serverHandshake(s, server),
  ]);
  const got = [];
  ss.conn.onMessage((m) => got.push(m));
  cs.send({ m: 'act', a: { type: 'jump' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(got.length, 1);
  s.inject(c.sent[c.sent.length - 1]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(got.length, 1);
  assert.ok(s.closed);
});

test('a frame changed on the way closes the connection', async () => {
  const server = await makeIdentity(), client = await makeIdentity();
  const [c, s] = pair();
  const [cs, ss] = await Promise.all([
    clientHandshake(c, client, await fingerprint(server.publicKey)), serverHandshake(s, server),
  ]);
  const got = [];
  ss.conn.onMessage((m) => got.push(m));
  cs.send({ m: 'act', a: { type: 'jump' } });
  await new Promise((r) => setTimeout(r, 20));
  const forged = Uint8Array.from(c.sent[c.sent.length - 1]);
  forged[7] += 1; forged[forged.length - 1] ^= 1;
  s.inject(forged);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(got.length, 1);
  assert.ok(s.closed);
});

test('a fingerprint is bh- and 26 base32 characters, the same for the same key', async () => {
  const id = await makeIdentity();
  const f = await fingerprint(id.publicKey);
  assert.match(f, /^bh-[a-z2-7]{26}$/);
  assert.equal(await fingerprint(id.publicKey), f);
  assert.notEqual(await fingerprint((await makeIdentity()).publicKey), f);
  assert.deepEqual(unb64(b64(new Uint8Array([0, 255, 7]))), new Uint8Array([0, 255, 7]));
});

test('protocol messages encode and decode; anything else is refused', () => {
  assert.deepEqual(decode(encode({ m: 'chat', text: 'hi' })), { m: 'chat', text: 'hi' });
  assert.equal(decode('not json'), null);
  assert.equal(decode('[1,2]'), null);
  assert.equal(decode('{"text":"no name"}'), null);
  assert.equal(decode('"x"'.padEnd(MAX_MESSAGE + 10, ' ')), null);
  assert.throws(() => encode({ m: 'chat', text: 'x'.repeat(MAX_MESSAGE) }));
});

test('a flood before the handshake is cut off at once', async () => {
  const server = await makeIdentity();
  const [, s] = pair();
  const hs = serverHandshake(s, server, null, { timeout: 60000 });
  const failed = hs.then(() => false, () => true);
  for (let i = 0; i < 50; i++) s.inject('x'.repeat(100));
  assert.ok(s.closed, 'many frames close the connection');
  assert.ok(await failed);
});

test('a large frame before the handshake is cut off at once', async () => {
  const server = await makeIdentity();
  const [, s] = pair();
  const hs = serverHandshake(s, server, null, { timeout: 60000 });
  const failed = hs.then(() => false, () => true);
  s.inject('x'.repeat(100000));
  assert.ok(s.closed, 'a 100 KB frame closes the connection');
  assert.ok(await failed);
});

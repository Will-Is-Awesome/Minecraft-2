// The secure channel between a game and a server (multiplayer step 2). WebCrypto only, so the same
// file runs in Node (the server) and in the page (the game).
//
// Every server and every player has an identity: an Ed25519 key pair. A server's fingerprint is a
// short text of its public key, carried in invites, so a game knows it reached the right server.
//
// The handshake, over any connection { send, onMessage, close, onClose? }:
//   1. client -> { hs: 1, e: its fresh X25519 key, n: 32 random bytes }
//   2. server -> { e: its fresh X25519 key, k: its Ed25519 key, s: signature over (1, e, k) }
//   3. the client checks the fingerprint of k and the signature
//   4. client -> { k: its Ed25519 key, s: signature over everything so far and its key }
//   5. both derive one AES-256-GCM key per direction with HKDF from the X25519 secret, salted with
//      a hash of the transcript. Each later frame is counter (8 bytes) | ciphertext; a counter that
//      does not go up, or a frame that does not decrypt, closes the connection.

const subtle = globalThis.crypto.subtle;
const utf8 = new TextEncoder();
const LABEL_SERVER = utf8.encode('blockhaven handshake 1 server');
const LABEL_CLIENT = utf8.encode('blockhaven handshake 1 client');
const HANDSHAKE_TIMEOUT = 10000;
const MAX_FRAME = (1 << 20) + 64;
// What a server takes from a connection before the handshake is done and handed off: the two
// handshake messages (under 2000 characters each), and the first few encrypted messages (hello).
const BEFORE_HANDSHAKE = { frames: 6, bytes: 64 * 1024 };

export function b64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function unb64(text) {
  if (typeof text !== 'string') throw new Error('not base64');
  const s = atob(text);
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

const raw = async (key) => new Uint8Array(await subtle.exportKey('raw', key));

export async function makeIdentity() {
  const pair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  return {
    publicKey: b64(await raw(pair.publicKey)),
    privateKey: b64(new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey))),
  };
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

export async function fingerprint(publicKeyB64) {
  return fingerprintOf(new Uint8Array(await subtle.digest('SHA-256', unb64(publicKeyB64))));
}

// The fingerprint text of a key's SHA-256 (for Node code that hashes without waiting).
export function fingerprintOf(hash) {
  let out = '', bits = 0, value = 0;
  for (const byte of hash) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5 && out.length < 26) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
    if (out.length === 26) break;
  }
  return 'bh-' + out;
}

function asBytes(d) {
  if (d instanceof Uint8Array) return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  return null;
}

function asText(d) {
  if (typeof d === 'string') return d;
  const b = asBytes(d);
  return b ? new TextDecoder().decode(b) : null;
}

// Takes every message from a connection: during the handshake one at a time with next(), after it
// all of them through the function given to handOff(). With `limit` (the server's side, where
// anyone can connect), more than limit.frames messages or limit.bytes in all before handOff()
// close the connection: a stranger can't make the server hold what they send before proving anything.
function inbox(conn, limit = null) {
  const queue = [], waiters = [];
  let sink = null, closed = false, onClosed = null, frames = 0, bytes = 0;
  conn.onMessage((d) => {
    if (sink) { sink(d); return; }
    if (closed) return;
    if (limit) {
      frames += 1;
      bytes += typeof d === 'string' ? d.length : (d?.byteLength ?? 0);
      if (frames > limit.frames || bytes > limit.bytes) {
        try { conn.close(); } catch { /* already gone */ }
        ended();
        return;
      }
    }
    if (waiters.length) waiters.shift().resolve(d);
    else queue.push(d);
  });
  const ended = () => {
    if (closed) return;
    closed = true;
    for (const w of waiters.splice(0)) w.reject(new Error('The connection closed'));
    if (onClosed) onClosed();
  };
  if (typeof conn.onClose === 'function') conn.onClose(ended);
  return {
    next(timeout) {
      if (queue.length) return Promise.resolve(queue.shift());
      if (closed) return Promise.reject(new Error('The connection closed'));
      return new Promise((resolve, reject) => {
        const w = { resolve: (d) => { clearTimeout(timer); resolve(d); }, reject: (e) => { clearTimeout(timer); reject(e); } };
        const timer = setTimeout(() => {
          const i = waiters.indexOf(w);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error('The connection timed out'));
        }, timeout);
        waiters.push(w);
      });
    },
    handOff(fn) { sink = fn; for (const d of queue.splice(0)) fn(d); },
    whenClosed(fn) { onClosed = fn; if (closed) fn(); },
  };
}

async function readJson(box, timeout) {
  const text = asText(await box.next(timeout));
  if (text == null || text.length > 2000) throw new Error('The handshake failed');
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('The handshake failed'); }
  if (!o || typeof o !== 'object') throw new Error('The handshake failed');
  return o;
}

function bytesOf(text, length) {
  let b;
  try { b = unb64(text); } catch { throw new Error('The handshake failed'); }
  if (b.length !== length) throw new Error('The handshake failed');
  return b;
}

const signer = (identity) => subtle.importKey('pkcs8', unb64(identity.privateKey), { name: 'Ed25519' }, false, ['sign']);
const verify = async (keyBytes, sig, data) => {
  try {
    const key = await subtle.importKey('raw', keyBytes, { name: 'Ed25519' }, false, ['verify']);
    return await subtle.verify('Ed25519', key, sig, data);
  } catch { return false; }
};
const sign = async (identity, data) => new Uint8Array(await subtle.sign('Ed25519', await signer(identity), data));

async function deriveKeys(ephPrivate, peerEph, transcript) {
  const peer = await subtle.importKey('raw', peerEph, { name: 'X25519' }, false, []);
  const shared = await subtle.deriveBits({ name: 'X25519', public: peer }, ephPrivate, 256);
  const base = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const salt = await subtle.digest('SHA-256', transcript);
  const key = (label) => subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(label) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { toServer: await key('blockhaven to server'), toClient: await key('blockhaven to client') };
}

const ivOf = (n) => {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setBigUint64(4, BigInt(n));
  return iv;
};

// The encrypted connection after a handshake: send(obj), onMessage(cb(obj)), onClose(cb), close().
function secureConn(conn, box, sendKey, recvKey) {
  let sent = 0, received = 0, closed = false;
  let sending = Promise.resolve(), receiving = Promise.resolve();
  const listeners = [], closeListeners = [], early = [];
  const close = () => {
    if (closed) return;
    closed = true;
    try { conn.close(); } catch { /* already gone */ }
    for (const cb of closeListeners.splice(0)) cb();
  };
  const deliver = (obj) => {
    if (!listeners.length) { early.push(obj); return; }
    for (const cb of listeners) cb(obj);
  };
  const receive = async (d) => {
    if (closed) return;
    const bytes = asBytes(d);
    if (!bytes || bytes.length < 8 + 16 || bytes.length > MAX_FRAME) return close();
    const n = Number(new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0));
    if (n <= received) return close();
    let plain;
    try { plain = await subtle.decrypt({ name: 'AES-GCM', iv: ivOf(n) }, recvKey, bytes.subarray(8)); } catch { return close(); }
    if (closed) return;
    received = n;
    let obj;
    try { obj = JSON.parse(new TextDecoder().decode(plain)); } catch { return close(); }
    deliver(obj);
  };
  box.handOff((d) => { receiving = receiving.then(() => receive(d)); });
  // The connection went: what already arrived is still read before this side closes.
  box.whenClosed(() => { receiving = receiving.then(close, close); });
  return {
    send(obj) {
      if (closed) return;
      const n = ++sent;
      const data = utf8.encode(JSON.stringify(obj));
      sending = sending.then(async () => {
        const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: ivOf(n) }, sendKey, data));
        if (closed) return;
        const head = new Uint8Array(8);
        new DataView(head.buffer).setBigUint64(0, BigInt(n));
        conn.send(concat(head, cipher));
      }).catch(close);
    },
    onMessage(cb) {
      listeners.push(cb);
      for (const obj of early.splice(0)) cb(obj);
    },
    onClose(cb) { if (closed) cb(); else closeListeners.push(cb); },
    close,
    // Close once what was sent has gone out (a refusal, a goodbye).
    end() { sending = sending.then(close, close); return sending; },
    get closed() { return closed; },
  };
}

// The game's side. Resolves to the encrypted connection, or rejects with a sentence for the player.
export async function clientHandshake(conn, identity, expectFingerprint, { timeout = HANDSHAKE_TIMEOUT } = {}) {
  const box = inbox(conn);
  try {
    const eph = await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
    const myEph = await raw(eph.publicKey);
    const nonce = globalThis.crypto.getRandomValues(new Uint8Array(32));
    conn.send(JSON.stringify({ hs: 1, e: b64(myEph), n: b64(nonce) }));
    const reply = await readJson(box, timeout);
    const serverEph = bytesOf(reply.e, 32), serverKey = bytesOf(reply.k, 32), serverSig = bytesOf(reply.s, 64);
    if (await fingerprint(reply.k) !== expectFingerprint) throw new Error('This is not the server the invite is for');
    const t1 = concat(LABEL_SERVER, myEph, nonce, serverEph, serverKey);
    if (!await verify(serverKey, serverSig, t1)) throw new Error('The server could not prove who it is');
    const myKey = unb64(identity.publicKey);
    const t2 = concat(LABEL_CLIENT, myEph, nonce, serverEph, serverKey, myKey);
    conn.send(JSON.stringify({ k: identity.publicKey, s: b64(await sign(identity, t2)) }));
    const keys = await deriveKeys(eph.privateKey, serverEph, t2);
    return secureConn(conn, box, keys.toServer, keys.toClient);
  } catch (err) {
    try { conn.close(); } catch { /* already gone */ }
    throw err;
  }
}

// The server's side. verifyClient(publicKeyB64) may refuse a key (return false). Resolves to
// { conn, clientKey }.
export async function serverHandshake(conn, identity, verifyClient = null, { timeout = HANDSHAKE_TIMEOUT } = {}) {
  const box = inbox(conn, BEFORE_HANDSHAKE);
  try {
    const hello = await readJson(box, timeout);
    if (hello.hs !== 1) throw new Error('The handshake failed');
    const clientEph = bytesOf(hello.e, 32), nonce = bytesOf(hello.n, 32);
    const eph = await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
    const myEph = await raw(eph.publicKey);
    const myKey = unb64(identity.publicKey);
    const t1 = concat(LABEL_SERVER, clientEph, nonce, myEph, myKey);
    conn.send(JSON.stringify({ e: b64(myEph), k: identity.publicKey, s: b64(await sign(identity, t1)) }));
    const proof = await readJson(box, timeout);
    const clientKey = bytesOf(proof.k, 32), clientSig = bytesOf(proof.s, 64);
    const t2 = concat(LABEL_CLIENT, clientEph, nonce, myEph, myKey, clientKey);
    if (!await verify(clientKey, clientSig, t2)) throw new Error('The player key could not be checked');
    if (verifyClient && !await verifyClient(proof.k)) throw new Error('The player key could not be checked');
    const keys = await deriveKeys(eph.privateKey, clientEph, t2);
    return { conn: secureConn(conn, box, keys.toClient, keys.toServer), clientKey: proof.k };
  } catch (err) {
    try { conn.close(); } catch { /* already gone */ }
    throw err;
  }
}

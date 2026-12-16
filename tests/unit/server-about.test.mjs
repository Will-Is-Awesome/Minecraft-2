// What a server says about itself before anyone joins (multiplayer step 5): GET /about on its
// port, signed with its key, and GET /mods/<id> for the mod files friends' launchers fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { start } from '../../src/server/main.mjs';
import { fingerprint, makeIdentity, clientHandshake } from '../../src/net/secure.js';
import { openSocket } from '../../src/net/socket.js';
import { readInvite } from '../../src/net/invite.js';
import { until } from './hosthelp.mjs';

const VERSION = '2.6.0-test';
const MODS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mods');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-about-'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** A plain GET (or another method) to the server: { status, type, body (Buffer) }. */
function get(port, url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withMods() {
  const dir = tmp();
  const man = JSON.parse(fs.readFileSync(path.join(MODS, 'api20', 'blockhaven.mod.json'), 'utf8'));
  const archive = path.join(dir, 'api20-1.0.0.bhmod');
  fs.writeFileSync(archive, Buffer.from('the bytes of the mod file as the launcher holds it'));
  const manifest = path.join(dir, 'mods.json');
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, mods: [
    { id: 'api20', name: man.name, version: man.version, path: path.join(MODS, 'api20'), source: archive, kind: 'archive', entrypoints: man.entrypoints },
    { id: 'api20_client', name: 'Client test', version: '1.0.0', path: path.join(MODS, 'api20_client'), source: path.join(MODS, 'api20_client'), kind: 'folder',
      entrypoints: JSON.parse(fs.readFileSync(path.join(MODS, 'api20_client', 'blockhaven.mod.json'), 'utf8')).entrypoints },
  ] }));
  const server = await start({ world: path.join(dir, 'world'), port: 0, version: VERSION, onLog: () => {}, seed: 11, gen: { type: 'flat' }, mods: manifest, upnp: false, announce: false });
  return { server, archive, man };
}

test('a server says what it runs, signed with its key, to anyone who asks', async () => {
  const { server, archive, man } = await withMods();
  try {
    const nonce = crypto.randomBytes(16).toString('hex');
    const r = await get(server.port, `/about?nonce=${nonce}`);
    assert.equal(r.status, 200);
    assert.match(r.type, /application\/json/);
    const answer = JSON.parse(r.body.toString());
    assert.deepEqual(Object.keys(answer).sort(), ['body', 'publicKey', 'signature']);
    // The key is the server's own (the fingerprint invites carry), and the signature is over the body as sent.
    assert.equal(await fingerprint(answer.publicKey), server.host.fingerprint);
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(answer.publicKey, 'base64').toString('base64url') }, format: 'jwk' });
    assert.equal(crypto.verify(null, Buffer.from(answer.body), key, Buffer.from(answer.signature, 'base64')), true);
    const { about, nonce: echoed } = JSON.parse(answer.body);
    assert.equal(echoed, nonce);
    const bytes = fs.readFileSync(archive);
    assert.deepEqual(about, {
      name: server.host.info.name, version: VERSION, protocol: 1, online: 0, max: 10, allowClientMods: false,
      mods: [
        { id: 'api20', name: man.name, version: man.version, environment: 'both', sha256: sha(bytes), size: bytes.length },
        { id: 'api20_client', name: 'Client test', version: '1.0.0', environment: 'client', sha256: null, size: null },
      ],
    });
    assert.ok(!r.body.toString().includes(server.host.identity.privateKey));
    // What changes while it runs is in the next answer.
    server.host.applySettings({ maxPlayers: 4, allowClientMods: true });
    const again = JSON.parse(JSON.parse((await get(server.port, `/about?nonce=${nonce}`)).body.toString()).body).about;
    assert.deepEqual([again.max, again.allowClientMods], [4, true]);
    for (const bad of ['/about', '/about?nonce=short', '/about?nonce=zzzzzzzzzzzzzzzzzzzz', `/about?nonce=${'a'.repeat(65)}`]) assert.equal((await get(server.port, bad)).status, 400, bad);
  } finally { await server.stop(); }
});

test('a server hands out the mod files it holds, and nothing else', async () => {
  const { server, archive } = await withMods();
  try {
    const r = await get(server.port, '/mods/api20');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'application/octet-stream');
    assert.deepEqual(r.body, fs.readFileSync(archive));
    for (const [url, status] of [['/mods/api20_client', 404], ['/mods/nope', 404], ['/mods/..%2Fworld%2Fserver.json', 404], ['/mods/api20/../../x', 404],
      ['/mods/', 404], ['/', 426], ['/world/server.json', 426], ['/server.json', 426]]) {
      assert.equal((await get(server.port, url)).status, status, url);
    }
    assert.equal((await get(server.port, '/mods/api20', 'POST')).status, 405);
    assert.equal((await get(server.port, '/about?nonce=aaaaaaaaaaaaaaaa', 'DELETE')).status, 405);
  } finally { await server.stop(); }
});

test('games still join on the same port, and a taken port still says so', async () => {
  const { server } = await withMods();
  try {
    const invite = readInvite(server.host.makeInvite({ name: 'Ada' }));
    const conn = await openSocket(`ws://127.0.0.1:${server.port}`);
    const id = await makeIdentity();
    const sc = await clientHandshake(conn, id, invite.fingerprint);
    const msgs = [];
    sc.onMessage((m) => msgs.push(m));
    sc.send({ m: 'hello', version: VERSION, mods: [{ id: 'api20', name: 'x', version: '1.0.0', environment: 'both' }], key: id.publicKey, name: 'Ada', invite: invite.secret });
    await until(() => msgs.some((m) => m.m === 'welcome' || m.m === 'refuse'));
    assert.equal(msgs.find((m) => m.m === 'welcome' || m.m === 'refuse').m, 'welcome');
    const about = JSON.parse(JSON.parse((await get(server.port, '/about?nonce=aaaaaaaaaaaaaaaa')).body.toString()).body).about;
    assert.equal(about.online, 1);
    await assert.rejects(start({ world: path.join(tmp(), 'w'), port: server.port, version: VERSION, onLog: () => {}, upnp: false, announce: false }), (err) => err.code === 'EADDRINUSE');
  } finally { await server.stop(); }
});

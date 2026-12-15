// What a server tells anyone who asks, before joining (multiplayer step 5): plain HTTP on the
// server's own port, beside the games' connections.
//
//   GET /about?nonce=<16-64 hex>  -> { body, publicKey, signature }: body is the text of
//       { about, nonce }, signed with the server's key (Ed25519). A friend's launcher checks the
//       key against the invite's fingerprint, so it knows the game version and mods to get ready
//       come from the server it was invited to. about = { name, version, protocol, online, max,
//       allowClientMods, mods: [{ id, name, version, environment, sha256, size }] }.
//   GET /mods/<id>                -> that mod's .bhmod file, for mods no catalog has.
//
// A mod's file is the one the launcher's mods manifest names (`source`, when `kind` is 'archive');
// a mod kept as a folder has none (sha256 and size null) and cannot be sent. Nothing else on the
// computer is reachable here: ids are matched against the mods the server runs, never used as paths.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PROTOCOL } from '../net/protocol.js';

const MOD_ID = /^[a-z][a-z0-9_]{1,63}$/;
const NONCE = /^[0-9a-f]{16,64}$/;

/** The mod files a launcher manifest names: Map id -> { file, sha256, size }. Unreadable ones are left out. */
export function modArchives(manifestFile) {
  const out = new Map();
  if (!manifestFile) return out;
  let data;
  try { data = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch { return out; }
  for (const m of Array.isArray(data?.mods) ? data.mods : []) {
    if (!m || typeof m.id !== 'string' || !MOD_ID.test(m.id) || m.kind !== 'archive' || typeof m.source !== 'string') continue;
    try {
      const bytes = fs.readFileSync(m.source);
      out.set(m.id, { file: m.source, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), size: bytes.length });
    } catch { /* gone: listed without a file */ }
  }
  return out;
}

/** The request handler for a server's port. host: the Host; version: the game version; archives: modArchives(). */
export function aboutHandler({ host, version, archives = new Map() }) {
  const key = crypto.createPrivateKey({ key: Buffer.from(host.identity.privateKey, 'base64'), format: 'der', type: 'pkcs8' });
  const about = () => ({
    name: host.info.name, version, protocol: PROTOCOL, online: host.online().length, max: host.settings.maxPlayers,
    allowClientMods: host.settings.allowClientMods === true,
    mods: (host.info.mods || []).map((m) => {
      const a = archives.get(m.id);
      return { id: m.id, name: m.name || m.id, version: m.version, environment: m.environment || 'both', sha256: a ? a.sha256 : null, size: a ? a.size : null };
    }),
  });
  const end = (res, status, text = '') => {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(text);
  };
  return (req, res) => {
    const [pathname, query = ''] = String(req.url || '').split('?');
    const known = pathname === '/about' || pathname.startsWith('/mods/');
    if (!known) return end(res, 426, 'Upgrade Required');
    if (req.method !== 'GET') return end(res, 405, 'Method Not Allowed');
    if (pathname === '/about') {
      const nonce = new URLSearchParams(query).get('nonce');
      if (!nonce || !NONCE.test(nonce)) return end(res, 400, 'nonce must be 16 to 64 hex digits');
      const body = JSON.stringify({ about: about(), nonce });
      const signature = crypto.sign(null, Buffer.from(body), key).toString('base64');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(JSON.stringify({ body, publicKey: host.identity.publicKey, signature }));
    }
    const id = pathname.slice('/mods/'.length);
    const a = MOD_ID.test(id) ? archives.get(id) : null;
    if (!a) return end(res, 404, 'Not Found');
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': a.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const stream = fs.createReadStream(a.file);
    stream.on('error', () => res.destroy());
    return stream.pipe(res);
  };
}

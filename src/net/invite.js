// Invite text (multiplayer step 2): 'bh-invite:' and the invite as base64url JSON. It names the
// server, the addresses to try, the server's fingerprint and a one-time secret. Node and page.

const PREFIX = 'bh-invite:';

function toB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch { return null; }
}

export function makeInvite({ server, addresses, fingerprint, secret, expires }) {
  const json = JSON.stringify({ server, addresses, fingerprint, secret, expires });
  return PREFIX + toB64url(new TextEncoder().encode(json));
}

// The invite in a piece of text, or null when it is not a whole, well-formed invite.
export function readInvite(text) {
  if (typeof text !== 'string') return null;
  text = text.trim();
  if (!text.startsWith(PREFIX)) return null;
  const bytes = fromB64url(text.slice(PREFIX.length));
  if (!bytes) return null;
  let o;
  try { o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const { server, addresses, fingerprint, secret, expires } = o;
  if (typeof server !== 'string' || server.length > 100) return null;
  if (!Array.isArray(addresses) || !addresses.length || addresses.length > 8
    || !addresses.every((a) => typeof a === 'string' && a.length > 0 && a.length < 200)) return null;
  if (typeof fingerprint !== 'string' || !/^bh-[a-z2-7]{26}$/.test(fingerprint)) return null;
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(secret)) return null;
  if (typeof expires !== 'number' || !Number.isFinite(expires)) return null;
  return { server, addresses, fingerprint, secret, expires };
}

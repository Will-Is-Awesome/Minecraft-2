// Helpers for the host's tests (multiplayer step 2): a Host over an engine on a flat world, and
// players joining it through an in-memory connection with the real handshake and messages.
import { Engine } from '../../src/engine/engine.js';
import { Host } from '../../src/server/host.js';
import { makeIdentity, fingerprint, clientHandshake } from '../../src/net/secure.js';
import { readInvite } from '../../src/net/invite.js';

export const VERSION = '2.6.0-test';

export function pair() {
  const ends = [0, 1].map(() => ({ cbs: [], closeCbs: [], closed: false }));
  const make = (me, other) => ({
    // What was sent before a close still arrives, as on a real socket.
    send(data) { if (me.closed) return; queueMicrotask(() => other.cbs.forEach((cb) => cb(data))); },
    onMessage(cb) { me.cbs.push(cb); },
    onClose(cb) { me.closeCbs.push(cb); },
    close() {
      for (const end of [me, other]) {
        if (end.closed) continue;
        end.closed = true;
        queueMicrotask(() => end.closeCbs.forEach((cb) => cb()));
      }
    },
  });
  return [make(ends[0], ends[1]), make(ends[1], ends[0])];
}

export async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 2));
  }
}

export async function setup(opts = {}) {
  const engine = new Engine({ seed: 3, genSettings: { type: 'flat' }, sink: () => {} });
  const identity = await makeIdentity();
  const host = new Host({
    engine, folder: null, info: { name: 'Test world', version: VERSION, mods: [] }, identity,
    viewDistance: 2, addresses: () => ['127.0.0.1:47474'], ...opts,
  });
  return { engine, host, fp: await fingerprint(identity.publicKey) };
}

/** Join a player. With `identity` and no invite, a returning player. */
export async function join(h, name, { identity = null, invite = true, hello = {} } = {}) {
  const [c, s] = pair();
  h.host.connect(s);
  const id = identity || await makeIdentity();
  const sc = await clientHandshake(c, id, h.fp);
  const client = { sc, msgs: [], identity: id, raw: c };
  client.of = (m) => client.msgs.filter((x) => x.m === m);
  client.last = (m) => client.of(m).at(-1);
  sc.onMessage((m) => client.msgs.push(m));
  const secret = invite ? readInvite(h.host.makeInvite({ name })).secret : undefined;
  sc.send({ m: 'hello', version: VERSION, mods: [], key: id.publicKey, name, invite: secret, ...hello });
  await until(() => client.msgs.some((m) => m.m === 'welcome' || m.m === 'refuse'));
  client.welcome = client.last('welcome');
  client.you = client.welcome?.you;
  return client;
}

/** Run n server ticks, then wait for what they sent to arrive. */
export const ticks = async (h, n) => {
  for (let i = 0; i < n; i++) { h.host.tick(0.05); await new Promise((r) => setTimeout(r, 0)); }
  await new Promise((r) => setTimeout(r, 30));
};

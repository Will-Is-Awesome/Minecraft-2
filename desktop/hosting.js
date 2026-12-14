// Invite friends (multiplayer step 2): the desktop app runs the open world's server in its own
// process (src/server/main.mjs in an Electron utility process), on port 47474 or the next free one.
// The game's page joins it as the host and asks it for invites; stopping tells every player "The
// host stopped the server", saves, and ends the process.
const nodeNet = require('net');

const FIRST_PORT = 47474;
const PORTS_TRIED = 20;
const STOP_WAIT_MS = 6000;

/** The first port from FIRST_PORT that nothing listens on. */
function freePort(first = FIRST_PORT) {
  const tryPort = (port) => new Promise((resolve) => {
    const srv = nodeNet.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, () => srv.close(() => resolve(true)));
  });
  return (async () => {
    for (let p = first; p < first + PORTS_TRIED; p++) if (await tryPort(p)) return p;
    throw new Error('No free port for the server (47474 to 47493 are all in use).');
  })();
}

/**
 * fork(modulePath, args): starts the server process (utilityProcess.fork). serverPath: main.mjs.
 * modsManifest: the launcher's mods manifest the game runs with (null: no mods).
 * onExit(code): the server ended (stopped or crashed).
 */
function createHosting({ fork, serverPath, gameVersion, modsManifest = null, onExit = () => {} }) {
  let run = null; // { child, worldId, port, fingerprint, ways, log, waiters }

  const ask = (msg, answer, timeoutMs = 10000) => new Promise((resolve, reject) => {
    if (!run) { reject(new Error('Not hosting')); return; }
    const timer = setTimeout(() => { run?.waiters.delete(w); reject(new Error('The server did not answer.')); }, timeoutMs);
    const w = { type: answer, done: (m) => { clearTimeout(timer); resolve(m); } };
    run.waiters.add(w);
    run.child.postMessage(msg);
  });

  return {
    /** Start the server on a world folder; resolves to { port, fingerprint, token, ways }. */
    async start({ worldId, worldDir, name }) {
      if (run) throw new Error('Already hosting a world.');
      const port = await freePort();
      const args = ['--world', worldDir, '--port', String(port), '--name', String(name || 'Blockhaven world'), '--game-version', gameVersion];
      if (modsManifest) args.push('--mods', modsManifest); // the game's mods run on its server too
      const child = fork(serverPath, args);
      run = { child, worldId, port, fingerprint: null, ways: null, log: [], waiters: new Set(), exited: null };
      const me = run;
      me.exited = new Promise((resolve) => child.once('exit', (code) => {
        if (run === me) run = null;
        for (const w of me.waiters) w.done({ type: 'exit', code });
        resolve(code);
        onExit(code);
      }));
      child.on('message', (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.type === 'log') { me.log.push(String(m.text)); if (me.log.length > 200) me.log.shift(); }
        if (m.type === 'ready') { me.fingerprint = m.fingerprint; me.ways = m.ways || null; }
        if (m.type === 'ways') me.ways = m.ways;
        for (const w of [...me.waiters]) if (w.type === m.type) { me.waiters.delete(w); w.done(m); }
      });
      const ready = await new Promise((resolve, reject) => {
        const w = { type: 'ready', done: (m) => (m.type === 'exit' ? reject(new Error(me.log.at(-1) || 'The server could not start.')) : resolve(m)) };
        me.waiters.add(w);
        setTimeout(() => { if (me.waiters.delete(w)) { child.kill(); reject(new Error('The server did not start in time.')); } }, 30000);
      });
      const { token } = await ask({ type: 'localToken' }, 'localToken');
      return { port, fingerprint: ready.fingerprint, token, ways: me.ways };
    },

    status() {
      return run ? { running: true, worldId: run.worldId, port: run.port, fingerprint: run.fingerprint, ways: run.ways } : { running: false };
    },

    async invite({ name = null, days = 7 } = {}) {
      const m = await ask({ type: 'invite', name, days }, 'invite');
      if (m.type === 'exit') throw new Error('The server stopped.');
      return m.text;
    },

    /** Tell every player, save, and end the process (killed if it takes too long). */
    async stop(reason = 'The host stopped the server.') {
      const me = run;
      if (!me) return;
      me.child.postMessage({ type: 'stop', reason });
      const timer = setTimeout(() => me.child.kill(), STOP_WAIT_MS);
      await me.exited;
      clearTimeout(timer);
    },

    get running() { return Boolean(run); },

    /** True while a server runs on this world: then only that server writes its folder. */
    serves(worldId) { return Boolean(run) && run.worldId === worldId; },
  };
}

module.exports = { createHosting, freePort };

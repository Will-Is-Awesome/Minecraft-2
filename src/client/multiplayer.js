// The title screen's Multiplayer panel (multiplayer step 2): servers joined before, servers found on
// the home wifi (desktop), and a box to paste an invite. Joining starts the page afresh on the
// server (main.js joins from the query: ?join=<ws url>&fp=<fingerprint>&invite=<text>&name=<name>).
// The servers joined before are kept in servers.json (desktop) or localStorage (browser).
import { readInvite } from '../net/invite.js';

const SERVERS_KEY = 'blockhaven.servers';
const NAME_KEY = 'blockhaven.playerName';
const MAX_SERVERS = 50;

const host = () => window.blockhavenHost || null;
function store() {
  return host()?.serversFile || { read: () => localStorage.getItem(SERVERS_KEY), write: (t) => localStorage.setItem(SERVERS_KEY, t) };
}

/** The servers joined before, latest first: [{ fingerprint, name, address, last }]. */
export function savedServers() {
  try {
    const list = JSON.parse(store().read() || '[]');
    return Array.isArray(list) ? list.filter((s) => s && typeof s.fingerprint === 'string' && typeof s.address === 'string') : [];
  } catch { return []; }
}

function writeServers(list) {
  try { store().write(JSON.stringify(list.slice(0, MAX_SERVERS))); } catch { /* not kept */ }
}

/**
 * The list with this server first, joined at `now`. The launcher shares the list and writes more
 * about a server than the game does (its other addresses, the installation it plays in): all of
 * that is kept, except the invite, which joining has used up.
 */
export function mergeServer(list, { fingerprint, name, address }, now) {
  const { invite: _used, ...known } = list.find((s) => s.fingerprint === fingerprint) || {};
  return [{ ...known, fingerprint, name: String(name || 'Server').slice(0, 100), address, last: now }, ...list.filter((s) => s.fingerprint !== fingerprint)];
}

/** Remember a server joined (its name and the address that worked), latest first. */
export function rememberServer({ fingerprint, name, address }) {
  if (!fingerprint || !address) return;
  writeServers(mergeServer(savedServers(), { fingerprint, name, address }, Date.now()));
}

/** A saved address as the URL to connect to (the launcher writes host:port, the game the URL). */
export const wsUrl = (address) => (/^wss?:\/\//.test(address) ? address : `ws://${address}`);

/**
 * What to ask the launcher for when this game cannot join the server the page's query names
 * (another game version or other mods): { fingerprint, address, invite }, or null when the query
 * does not say which server it is.
 */
export function restartRequest(params) {
  const inv = readInvite(params.get('invite'));
  const fingerprint = params.get('fp') || inv?.fingerprint || null;
  const address = (params.get('join') || '').replace(/^wss?:\/\//, '') || inv?.addresses[0] || null;
  if (!fingerprint || !address) return null;
  return { fingerprint, address, invite: inv ? params.get('invite') : null };
}

export function forgetServer(fingerprint) {
  writeServers(savedServers().filter((s) => s.fingerprint !== fingerprint));
}

/** The name the player joins with: the launcher's, else the one typed here, else Player. */
export function playerName() {
  const h = host();
  if (h?.launched && h.playerName) return h.playerName;
  return localStorage.getItem(NAME_KEY) || h?.playerName || 'Player';
}

/** The page query that joins a server. */
export function joinQuery({ url = null, fingerprint = null, invite = null, name = playerName() }) {
  const q = new URLSearchParams();
  if (url) q.set('join', url);
  if (fingerprint) q.set('fp', fingerprint);
  if (invite) q.set('invite', invite);
  q.set('name', name);
  return `?${q}`;
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/**
 * Fill the Multiplayer panel. go(query): start the page on the server. Returns refresh().
 * Expects #mp-list, #mp-empty, #mp-found, #mp-found-list, #mp-invite, #mp-join, #mp-error, #mp-name.
 */
export function buildMultiplayer({ go }) {
  const $ = (id) => document.getElementById(id);
  const error = (text) => { $('mp-error').textContent = text || ''; $('mp-error').hidden = !text; };
  const nameBox = $('mp-name');
  const launched = Boolean(host()?.launched && host()?.playerName);
  nameBox.value = playerName();
  nameBox.disabled = launched;
  nameBox.title = launched ? 'Your name comes from the launcher.' : '';
  nameBox.addEventListener('change', () => {
    const v = nameBox.value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
    nameBox.value = v || 'Player';
    localStorage.setItem(NAME_KEY, nameBox.value);
  });

  const join = () => {
    const text = $('mp-invite').value.trim();
    if (!text) { error('Paste the invite your host sent you.'); return; }
    const inv = readInvite(text);
    if (!inv) { error('That is not an invite. An invite starts with bh-invite:'); return; }
    if (inv.expires < Date.now()) { error('This invite has expired. Ask the host for a new one.'); return; }
    error('');
    go(joinQuery({ invite: text, name: nameBox.value || playerName() }));
  };
  $('mp-join').addEventListener('click', join);
  $('mp-invite').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } });

  // The wifi list follows the announcements while the panel is open.
  setInterval(() => { if (!$('t-multi-panel')?.hidden) renderFound(); }, 2000);

  function refresh() {
    error('');
    $('mp-invite').value = '';
    const list = $('mp-list');
    const servers = savedServers();
    list.replaceChildren();
    $('mp-empty').hidden = servers.length > 0;
    list.hidden = servers.length === 0;
    for (const s of servers) {
      const row = el('div', 'world-row');
      const info = el('div', 'world-text');
      info.append(el('b', 'world-title', s.name), el('span', 'world-meta', `${s.address.replace(/^wss?:\/\//, '')} · ${s.last ? `joined ${new Date(s.last).toLocaleDateString()}` : 'not joined yet'}`));
      const actions = el('div', 'world-actions');
      const play = el('button', 'small primary', 'Join');
      play.addEventListener('click', () => go(joinQuery({ url: wsUrl(s.address), fingerprint: s.fingerprint, name: nameBox.value || playerName() })));
      const remove = el('button', 'small secondary', 'Remove');
      remove.addEventListener('click', () => { forgetServer(s.fingerprint); refresh(); });
      actions.append(play, remove);
      row.append(info, actions);
      list.append(row);
    }
    renderFound();
  }

  // Servers found on the home wifi (desktop; they announce themselves).
  function renderFound() {
    let found = [];
    try { found = host()?.lan?.found?.() || []; } catch { /* none */ }
    const mine = host()?.gameVersion;
    $('mp-found').hidden = found.length === 0;
    const fl = $('mp-found-list');
    fl.replaceChildren();
    for (const f of found) {
      const row = el('div', 'world-row');
      const info = el('div', 'world-text');
      const other = mine && f.version && f.version !== mine ? ` · plays Blockhaven ${f.version} (you have ${mine})` : '';
      info.append(el('b', 'world-title', f.name), el('span', 'world-meta', `On your wifi · ${f.address}${other}`));
      const btn = el('button', 'small primary', 'Join');
      btn.addEventListener('click', () => {
        if (!savedServers().some((s) => s.fingerprint === f.fingerprint)) { error(`To join ${f.name}, ask the host for an invite and paste it below.`); return; }
        go(joinQuery({ url: `ws://${f.address}`, fingerprint: f.fingerprint, name: nameBox.value || playerName() }));
      });
      const actions = el('div', 'world-actions');
      actions.append(btn);
      row.append(info, actions);
      fl.append(row);
    }
  }
  return refresh;
}

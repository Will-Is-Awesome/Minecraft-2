// The pause menu's Invite friends (multiplayer step 2). In a desktop single-player world it opens
// the world to friends: the world is saved, its server starts in its own process (desktop
// hosting.js), and the page joins it as the host (?join=…&token=…&fp=…&hosting=<world id>). On the
// host's game the panel shows the ways in, makes invites, lists who is playing, and stops inviting
// (the server tells everyone and saves; the world reopens in single-player).
const host = () => window.blockhavenHost || null;
export const OUTSIDE_NOTE = 'Friends outside your home can join only if the router lets them in.';

/** Why Invite friends can't be used here, or null when it can. */
export function whyNot({ mods }) {
  if (!host()?.hosting) return 'Invite friends works in the desktop app.';
  if (mods > 0) return 'Mods can\'t be used online yet (they come online in a later update). Start Blockhaven without mods to invite friends.';
  return null;
}

/** The ways in as lines: [{ kind, label, addr, ok, why }]. */
export function wayLines(ways, port) {
  const list = ways?.list || [];
  const wifi = list.filter((a) => a.kind === 'wifi'), ts = list.filter((a) => a.kind === 'tailscale');
  const out = [];
  if (wifi.length) for (const a of wifi) out.push({ kind: 'Home wifi', addr: `${a.label}:${port}`, ok: true });
  else out.push({ kind: 'Home wifi', addr: '', ok: false, why: 'This computer is not on a home network.' });
  if (ts.length) for (const a of ts) out.push({ kind: 'Tailscale', addr: `${a.label}:${port}`, ok: true });
  else out.push({ kind: 'Tailscale', addr: '', ok: false, why: 'Tailscale is not running on this computer. Friends in your tailnet could join through it.' });
  const net = ways?.internet || { state: 'off' };
  if (net.state === 'open') out.push({ kind: 'Internet', addr: net.external ? `${net.external}:${port}` : 'open', ok: true, why: net.external ? null : 'The router opened the port, but did not say its public address.' });
  else if (net.state === 'checking') out.push({ kind: 'Internet', addr: '', ok: null, why: 'Asking the router to let friends in…' });
  else out.push({ kind: 'Internet', addr: '', ok: false, why: `The router did not open the port. ${OUTSIDE_NOTE}` });
  return out;
}

/**
 * Wire the pause menu. ctx: { $, remote, worldId, worldName, mods, hostingWorld (the world id when
 * this page is the host's game), showPanel, beforeStart() (stow and save), onError(text) }.
 * Returns { open() } for the host's game.
 */
export function setupInviteFriends(ctx) {
  const { $, remote, hostingWorld } = ctx;
  const btn = $('invite-friends'), why = $('invite-why');
  const h = host();
  // A friend's game on someone's server has nothing to invite with.
  if (remote && !hostingWorld) return { open() {} };
  btn.hidden = false;
  if (!remote) {
    const reason = whyNot({ mods: ctx.mods });
    btn.disabled = Boolean(reason);
    why.hidden = !reason;
    why.textContent = reason || '';
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = 'Opening your world…';
      try {
        ctx.beforeStart();
        const r = await h.hosting.start(ctx.worldId, ctx.worldName);
        if (!r.ok) throw new Error(r.error);
        const { port, fingerprint, token } = r.value;
        const q = new URLSearchParams({ join: `ws://127.0.0.1:${port}`, token, fp: fingerprint, hosting: ctx.worldId, name: ctx.playerName });
        location.href = `${location.pathname}?${q}`;
      } catch (err) {
        if (ctx.onFailed) ctx.onFailed();
        btn.disabled = false;
        btn.textContent = 'Invite friends';
        why.hidden = false;
        why.textContent = `Could not open the world: ${err.message}`;
      }
    });
    return { open() {} };
  }

  // The host's own game.
  const error = (t) => { $('if-error').hidden = !t; $('if-error').textContent = t || ''; };
  const renderWays = () => {
    const st = h.hosting.status();
    const box = $('if-ways');
    box.replaceChildren(...wayLines(st.ways, st.port).map((w) => {
      const row = document.createElement('div');
      row.className = 'if-way';
      const k = document.createElement('b');
      k.textContent = w.kind;
      const a = document.createElement('span');
      a.className = 'addr';
      a.textContent = w.addr;
      const m = document.createElement('span');
      m.className = `mark ${w.ok ? 'ok' : w.ok === false ? 'no' : ''}`;
      m.textContent = w.ok ? '✓' : w.ok === false ? '✗' : '…';
      row.append(k, a, m);
      if (w.why) {
        const y = document.createElement('span');
        y.className = 'why';
        y.textContent = w.why;
        row.append(y);
      }
      return row;
    }));
  };
  const renderOnline = () => {
    const box = $('if-online');
    const list = [...remote.roster.values()].sort((a, b) => (a.id === remote.you ? -1 : b.id === remote.you ? 1 : a.name.localeCompare(b.name)));
    box.replaceChildren(...list.map((p) => {
      const row = document.createElement('div');
      row.textContent = p.id === remote.you ? `${p.name} (you)` : p.name;
      return row;
    }));
  };
  let timer = null;
  const open = () => {
    error('');
    renderWays();
    renderOnline();
    ctx.showPanel('invite-panel');
    clearInterval(timer);
    timer = setInterval(() => { if ($('invite-panel').hidden) { clearInterval(timer); return; } renderWays(); renderOnline(); }, 1000);
  };
  btn.addEventListener('click', open);
  $('if-invite').addEventListener('click', async () => {
    error('');
    $('if-invite').disabled = true;
    try {
      const r = await h.hosting.invite($('if-name').value.trim() || null);
      if (!r.ok) throw new Error(r.error);
      $('if-text').value = r.value;
      $('if-result').hidden = false;
      $('if-name').value = '';
    } catch (err) {
      error(`Could not make an invite: ${err.message}`);
    } finally {
      $('if-invite').disabled = false;
    }
  });
  $('if-copy').addEventListener('click', async () => {
    $('if-text').select();
    try { await navigator.clipboard.writeText($('if-text').value); } catch { document.execCommand?.('copy'); }
    $('if-copy').textContent = 'Copied';
    setTimeout(() => { $('if-copy').textContent = 'Copy'; }, 1500);
  });
  $('if-stop').addEventListener('click', async () => {
    $('if-stop').disabled = true;
    $('if-stop').textContent = 'Stopping…';
    await ctx.stop();
  });
  return { open };
}

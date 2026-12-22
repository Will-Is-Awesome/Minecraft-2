// Which players' mods may join a server (mod API 2.0). Runs in Node and in the page.
// A mod is { id, name, version, environment: 'both' | 'client' | 'server' }. A server's 'both' mods
// must be on the player at the same version; its 'server' mods run only there; a 'client' mod is
// the player's choice (the same version if they have it) and one the server lacks joins only when
// the server allows client mods.

const MAX_MODS = 500;
const okMod = (m) => m && typeof m === 'object' && typeof m.id === 'string' && m.id.length <= 64 && typeof m.version === 'string' && m.version.length <= 64;
const nameOf = (m) => String(m.name || m.id).slice(0, 80);

/**
 * The first difference between the server's mods and a player's, as words, or null when they match.
 * failed: [{ id, name, error }] mods the server has but could not load, named with their reason.
 */
export function modsDiffer(server, player, { allowClientMods = false, failed = [] } = {}) {
  if (!Array.isArray(player) || player.length > MAX_MODS || !player.every(okMod)) return 'Your game sent a mod list the server cannot read';
  const mine = new Map(player.map((m) => [m.id, m]));
  const theirs = new Set();
  for (const s of server) {
    theirs.add(s.id);
    const p = mine.get(s.id);
    if (s.environment === 'server') continue;
    if (!p) { if (s.environment === 'client') continue; return `It needs ${nameOf(s)} ${s.version}`; }
    if (p.version !== s.version) return `It runs ${nameOf(s)} ${s.version}; you have ${p.version.slice(0, 40)}`;
  }
  for (const p of player) {
    if (theirs.has(p.id)) continue;
    if (p.environment === 'client' && allowClientMods) continue;
    const broke = failed.find((f) => f.id === p.id);
    if (broke) return `${nameOf(broke)} did not load on the server (${String(broke.error || 'no reason given').slice(0, 200)})`;
    return `It does not run ${nameOf(p)}`;
  }
  return null;
}

/** The refusal a player sees for a difference. */
export function refusal(difference) { return `This server runs different mods. ${difference}.`; }

/** A mod list as a hello or a welcome carries it. */
export function modList(mods) {
  return mods.map((m) => ({ id: m.id, name: m.name || m.id, version: m.version, environment: m.environment || 'both' }));
}

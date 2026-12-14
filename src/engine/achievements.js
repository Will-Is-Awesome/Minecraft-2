// Achievements in the engine: each player's tracker (PlayerState.tracker) is fed from what that
// player does. Earned only in Survival (what was earned before stays earned in Creative). Each
// unlock is an ACHIEVEMENT event to that player, and the engine asks its host to save soon
// (engine.onSaveSoon); the host writes the installation's record once that save has succeeded.
import { BIOME_KEYS } from '../biomes.js';
import { UNDER_KEYS } from '../achievements.js';
import { emitServer as emitModEvent, armorOf } from '../modding.js';
import { EV } from './events.js';

function unlocked(engine, ps, ids) {
  for (const id of ids) engine.send(ps.id, EV.ACHIEVEMENT, { id });
  if (engine.onSaveSoon) engine.onSaveSoon();
}

/** Feed one event (type, data as Tracker.handle takes them) to a player's tracker. */
export function track(engine, ps, type, data) {
  if (!ps || ps.body.mode !== 'survival') return;
  const got = ps.tracker.handle(type, data);
  if (got.length) unlocked(engine, ps, got);
}

/** A mod's own achievement (api.achievements): earned only in Survival, once. */
export function grant(engine, ps, id) {
  if (!ps || ps.body.mode !== 'survival' || !ps.tracker.grant(id)) return false;
  unlocked(engine, ps, [id]);
  return true;
}

/** Once a second while simulating: where the player is, for the biome, depth and height achievements. */
export function placeChecks(engine, ps) {
  const body = ps.body;
  if (body.mode !== 'survival' || body.dead) return;
  const { world } = engine;
  const [px, py, pz] = body.pos;
  const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
  track(engine, ps, 'biome', BIOME_KEYS[world.biomeAt(x, z)]);
  const u = world.terrain.under(x, y, z);
  if (u !== 0) track(engine, ps, 'under', UNDER_KEYS[u - 1]);
  if (!body.onGround) return;
  track(engine, ps, 'y', { y: py, sea: world.sea });
  const island = world.terrain.sample(x, z).island;
  if (island && py >= island.base) track(engine, ps, 'island');
}

/** The armor a player wears counts for the armor achievements (a world from before achievements). */
export function trackArmor(engine, ps) {
  track(engine, ps, 'armor', ps.inv.armor.map((s) => (s ? s.id : null)));
}

/**
 * Mods hear armorChanged (mod API 1.4, any game mode) when the pieces worn change: put on, taken
 * off, broken, lost on death. Checked every frame once the world is ready; wear alone is not a
 * change. The first check only remembers what is worn.
 */
export function armorCheck(engine, ps) {
  const key = ps.inv.armor.map((s) => (s ? s.id : '')).join();
  if (ps.wornKey === undefined || ps.wornKey === null) { ps.wornKey = key; return; }
  if (key === ps.wornKey) return;
  ps.wornKey = key;
  emitModEvent('armorChanged', { ...armorOf(ps.inv.armor), player: ps });
}

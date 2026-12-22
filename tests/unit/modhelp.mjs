// Helpers for unit tests of the mod API: load one mod through the real loader, and
// connect a small stand-in for the running game.
//
//   const r = await loadMod('t_ore', `export default (api) => { api.worldgen.addOre({ block: 'STONE' }); }`);
//   assert.equal(r.ok, true);
//   fakeGame({ world: { sea: 100, terrain: { under: () => 2 } } });
//
// Every mod source must be different text: a module is imported once per URL.
globalThis.window ||= {};
const modding = await import('../../src/modding.js');

/** A loadMods entry for one mod: `main` module source, `content` an object for content.json. */
export function modEntry(id, main, { modApi = '^2.0.0', content } = {}) {
  const entrypoints = {};
  if (content !== undefined) entrypoints.content = `data:application/json,${encodeURIComponent(JSON.stringify(content))}`;
  if (main !== undefined) entrypoints.main = `data:text/javascript,${encodeURIComponent(main)}`;
  return { id, name: id, version: '1.0.0', modApi, base: 'file:///x/', entrypoints };
}

/** Load one mod (modApi defaults to ^2.0.0; opts.sides as loadMods takes them, default the server side). Returns its record: { id, ok, error, ... }. */
export async function loadMod(id, main, opts = {}) {
  const loaded = await modding.loadMods([modEntry(id, main, opts)], opts.sides ? { sides: opts.sides } : undefined);
  return loaded[loaded.length - 1];
}

/** Connect a stand-in game (world sea 192, seed 1; survival player), with `over` on top. */
export function fakeGame(over = {}) {
  const g = { world: { sea: 192, seed: 1 }, player: { mode: 'survival' }, ...over };
  modding.connectServer(g);
  modding.connectClient(g);
  return g;
}

/**
 * Connect a stand-in server (2.0) with one player, Pat, whose player game is `game` (what a
 * handle's members work on: player, inv, refresh, heldTool, grantAchievement, ...). `over`: the
 * server's own members (world, entities, sound, placeAs). Returns Pat's PlayerState-like record,
 * to send as an event's `player`; api.players.byName('Pat') is Pat's handle.
 */
export function fakeServer(game, over = {}) {
  const ps = { id: 'p', name: 'Pat', inv: game.inv ?? {}, body: game.player ?? {}, tracker: {} };
  modding.connectServer({ engine: { players: new Map([['p', ps]]) }, players: () => [ps], player: () => game, ...over });
  modding.connectClient(null);
  return ps;
}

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
export function modEntry(id, main, { modApi = '^1.3.0', content } = {}) {
  const entrypoints = {};
  if (content !== undefined) entrypoints.content = `data:application/json,${encodeURIComponent(JSON.stringify(content))}`;
  if (main !== undefined) entrypoints.main = `data:text/javascript,${encodeURIComponent(main)}`;
  return { id, name: id, version: '1.0.0', modApi, base: 'file:///x/', entrypoints };
}

/** Load one mod (pass modApi: null for a mod that declares none, as the desktop game does). Returns its record: { id, ok, error, ... }. */
export async function loadMod(id, main, opts = {}) {
  const loaded = await modding.loadMods([modEntry(id, main, opts)]);
  return loaded[loaded.length - 1];
}

/** Connect a stand-in game (world sea 192, seed 1; survival player), with `over` on top. */
export function fakeGame(over = {}) {
  const g = { world: { sea: 192, seed: 1 }, player: { mode: 'survival' }, ...over };
  modding.connectGame(g);
  return g;
}

// A second mod (tests/e2e/modapi14.mjs): hears block events, the player's and other mods' scripts'.
export default function (api) {
  if (api.side !== 'server') return;
  const rec = { api, broken: [], placed: [] };
  window.__api13late = rec;
  api.events.on('blockBroken', (e) => rec.broken.push({ id: e.id, by: e.by }));
  api.events.on('blockPlaced', (e) => rec.placed.push({ id: e.id, by: e.by }));
}

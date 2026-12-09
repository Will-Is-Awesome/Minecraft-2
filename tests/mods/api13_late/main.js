// Written for mod API 1.3: hears block events, which must stay the player's only (tests/e2e/modapi14.mjs).
export default function (api) {
  const rec = { api, broken: [], placed: [] };
  window.__api13late = rec;
  api.events.on('blockBroken', (e) => rec.broken.push({ id: e.id, by: e.by }));
  api.events.on('blockPlaced', (e) => rec.placed.push({ id: e.id, by: e.by }));
}

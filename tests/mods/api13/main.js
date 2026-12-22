// Test mod for mod API 1.3's features on 2.0 (tests/e2e/modapi.mjs): records the events the game
// sends and hands its server-side api to the test on window.__api13.
export default function (api) {
  if (api.side !== 'server') return;
  const rec = { api, craft: [], smelt: [], bucketFilled: [], chunks: [] };
  window.__api13 = rec;
  // A slab with no full block: two of it never join.
  api.blocks.register('loose_step', { name: 'Loose Step', shape: 'slab', texture: '#c8c0b0' });
  api.events.on('craft', (e) => { rec.craft.push({ id: e.id, count: e.count, player: e.player?.name }); if (rec.onCraft) rec.onCraft(e); });
  api.events.on('smelt', (e) => {
    rec.smelt.push({ id: e.id, count: e.count, player: e.player?.name });
    if (rec.onSmelt) rec.onSmelt(e);
    if (e.id === api.id('api13:pearl')) e.player.achievements.grant('first_pearl');
  });
  api.events.on('bucketFilled', (e) => rec.bucketFilled.push({ x: e.x, y: e.y, z: e.z, id: e.id, item: e.item }));
  api.events.on('chunkGenerated', (e) => rec.chunks.push({ height: e.height, seaLevel: e.seaLevel }));
}

// Test mod for the mod API 1.4 features, on mod API 2.0 (tests/e2e/modapi14.mjs): records what the
// game sends and hands its apis to the test on window.__api14: api (the server side), client (the
// client side) and me() (the single-player's own player, as a handle).
export default function (api) {
  const rec = (window.__api14 ||= { broken: [], placed: [], armor: [], useSeen: [], keys: 0, wild: [], panel: null, players: [] });
  if (api.side === 'server') {
    rec.api = api;
    rec.me = () => api.players.list()[0];
    api.events.on('blockBroken', (e) => rec.broken.push({ x: e.x, y: e.y, z: e.z, id: e.id, by: e.by, player: e.player?.name ?? null }));
    api.events.on('blockPlaced', (e) => rec.placed.push({ x: e.x, y: e.y, z: e.z, id: e.id, by: e.by, player: e.player?.name ?? null }));
    api.events.on('armorChanged', (e) => rec.armor.push({ helmet: e.helmet, chestplate: e.chestplate, leggings: e.leggings, boots: e.boots }));
    // Listeners run newest first: this one hears a click after the one below.
    api.events.on('useItem', (e) => { if (window.__watchUse) rec.useSeen.push(e.defaultPrevented); });
    api.events.on('useItem', (e) => { if (window.__preventUse) e.preventDefault(); });
    api.events.on('playerJoined', (e) => rec.players.push(e.player.name));
    // A wild bush in the middle of each new chunk that has grass there.
    const wild = api.id('api14:bush~wild'), grass = api.id('GRASS');
    api.events.on('chunkGenerated', (e) => {
      const x = e.x0 + 8, z = e.z0 + 8, y = e.topY(x, z);
      if (e.getBlock(x, y, z) === grass && e.getBlock(x, y + 1, z) === 0) { e.setBlock(x, y + 1, z, wild); rec.wild.push([x, y + 1, z]); }
    });
    return;
  }
  rec.client = api;
  api.keys.register('Toggle test panel', 'KeyM', () => { rec.keys++; if (rec.panel) rec.panel.show(rec.keys % 2 === 0); });
  api.keys.register('Bag', 'KeyE', () => {});
  api.events.on('ready', () => {
    rec.panel = api.ui.panel({ corner: 'top-right', width: 96, height: 64 });
    const g = rec.panel.canvas.getContext('2d');
    g.fillStyle = '#3070c0'; g.fillRect(0, 0, 96, 64);
    rec.panel.text('API 1.4 <b>panel</b>');
  });
}

// Test mod for mod API 1.4 (tests/e2e/modapi14.mjs): records what the game sends and hands its api
// to the test on window.__api14.
export default function (api) {
  const rec = { api, broken: [], placed: [], armor: [], useSeen: [], keys: 0, wild: [], panel: null };
  window.__api14 = rec;
  api.events.on('blockBroken', (e) => rec.broken.push({ x: e.x, y: e.y, z: e.z, id: e.id, by: e.by }));
  api.events.on('blockPlaced', (e) => rec.placed.push({ x: e.x, y: e.y, z: e.z, id: e.id, by: e.by }));
  api.events.on('armorChanged', (e) => rec.armor.push(e));
  // Listeners run newest first: this one hears a click after the one below.
  api.events.on('useItem', (e) => { if (window.__watchUse) rec.useSeen.push(e.defaultPrevented); });
  api.events.on('useItem', (e) => { if (window.__preventUse) e.preventDefault(); });
  // A wild bush in the middle of each new chunk that has grass there.
  const wild = api.id('api14:bush~wild'), grass = api.id('GRASS');
  api.events.on('chunkGenerated', (e) => {
    const x = e.x0 + 8, z = e.z0 + 8, y = e.topY(x, z);
    if (e.getBlock(x, y, z) === grass && e.getBlock(x, y + 1, z) === 0) { e.setBlock(x, y + 1, z, wild); rec.wild.push([x, y + 1, z]); }
  });
  api.keys.register('Toggle test panel', 'KeyM', () => { rec.keys++; if (rec.panel) rec.panel.show(rec.keys % 2 === 0); });
  api.keys.register('Bag', 'KeyE', () => {});
  api.events.on('ready', () => {
    rec.panel = api.ui.panel({ corner: 'top-right', width: 96, height: 64 });
    const g = rec.panel.canvas.getContext('2d');
    g.fillStyle = '#3070c0'; g.fillRect(0, 0, 96, 64);
    rec.panel.text('API 1.4 <b>panel</b>');
  });
}

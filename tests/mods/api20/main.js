// API 2.0 test mod (tests/e2e/modsonline.mjs, invite-friends.electron.mjs): one script on both sides.
// Server: counts each player's beacons (world data); a machine counts ticks in its block memory and
// lights a lamp on top at 20; a beacon broken is toasted to the player who broke it, by name;
// 'ping' is answered to its sender only; 'ask' gets the sender's name and count; a join is told to
// everyone. Client: a key that pings, a panel, and what it hears, on window.__api20.
export default (api) => {
  if (api.side === 'server') {
    globalThis.__api20server = api;
    const beacon = api.id('api20:beacon'), machine = api.id('api20:machine');
    api.events.on('blockPlaced', (e) => {
      if (e.id === machine) api.storage.set('machines', [...api.storage.get('machines', []), [e.x, e.y, e.z]]);
      if (e.id !== beacon || !e.player) return;
      const placed = api.storage.get('placed', {});
      placed[e.player.name] = (placed[e.player.name] || 0) + 1;
      api.storage.set('placed', placed);
      api.net.send(e.player, 'placed', placed[e.player.name]);
    });
    api.events.on('blockBroken', (e) => {
      if (e.id === beacon && e.player) e.player.toast(`${e.player.name} broke a beacon`);
    });
    api.events.on('tick', () => {
      for (const [x, y, z] of api.storage.get('machines', [])) {
        if (api.world.getBlock(x, y, z) !== machine) continue;
        const mem = api.blocks.memory(x, y, z), n = (mem.get() || 0) + 1;
        mem.set(n);
        if (n === 20) api.world.setBlock(x, y + 1, z, 'api20:lamp');
      }
    });
    api.events.on('playerJoined', (e) => api.net.sendAll('joined', e.player.name));
    api.net.on('ping', (data, player) => player.toast(`pong ${player.name}`));
    api.net.on('ask', (data, player) => api.net.send(player, 'answer', { you: player.name, placed: api.storage.get('placed', {})[player.name] || 0, echo: data }));
    return;
  }
  const seen = (globalThis.__api20 = { side: api.side, beacon: api.id('api20:beacon'), heard: [], panel: null });
  for (const name of ['placed', 'joined', 'answer']) api.net.on(name, (data) => seen.heard.push([name, data]));
  api.keys.register('Ping the test server', 'KeyP', () => api.net.send('ping', 1));
  api.events.on('ready', () => {
    api.net.send('ask', 'hi');
    seen.panel = api.ui.panel({ corner: 'top-left', width: 64, height: 32 });
    seen.panel.text('API 2.0');
  });
};

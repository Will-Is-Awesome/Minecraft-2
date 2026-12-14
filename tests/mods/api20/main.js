// API 2.0 test mod: the same script on the server side and the client side.
// Server: counts the beacons each player places (world data), answers 'ask' with the count, and
// tells every player when someone joins. Client: asks with a key-free message from 'ready' and
// keeps what it hears on window.__api20 for the tests.
export default (api) => {
  if (api.side === 'server') {
    const beacon = api.id('api20:beacon');
    api.events.on('blockPlaced', (e) => {
      if (e.id !== beacon || !e.player) return;
      const placed = api.storage.get('placed', {});
      placed[e.player.name] = (placed[e.player.name] || 0) + 1;
      api.storage.set('placed', placed);
      api.net.send(e.player, 'placed', placed[e.player.name]);
    });
    api.events.on('playerJoined', (e) => api.net.sendAll('joined', e.player.name));
    api.net.on('ask', (data, player) => api.net.send(player, 'answer', { you: player.name, placed: api.storage.get('placed', {})[player.name] || 0, echo: data }));
  } else {
    const seen = (globalThis.__api20 = { side: api.side, beacon: api.id('api20:beacon'), heard: [] });
    for (const name of ['placed', 'joined', 'answer']) api.net.on(name, (data) => seen.heard.push([name, data]));
    api.events.on('ready', () => api.net.send('ask', 'hi'));
  }
};

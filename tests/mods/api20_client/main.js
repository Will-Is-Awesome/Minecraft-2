// A client-only mod: it runs on a player's own game and never on a server.
export default (api) => { globalThis.__api20Client = { side: api.side }; };

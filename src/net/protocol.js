// What a game and a server say to each other (multiplayer step 2). Every message is a JSON object
// { m: '<name>', ...fields } of at most MAX_MESSAGE bytes. Runs in Node and in the page.
//
// client -> server
//   hello   { version, mods, key, name, invite?, localToken? }  mods: [{ id, name, version, environment }]
//   act     { a }                       an engine action, as in step 1
//   chat    { text }                    1-256 characters; '/' starts an admin command
//   bye     {}
//   mod     { mod, name, data }         a mod's message (api.net), data JSON of at most 4096 characters
// server -> client
//   welcome { server, you, name, seed, gen, ruins, spawn, time, weather, difficulty, players, viewDistance, pvp,
//             ids, mods }                ids: the world's mod id table; mods: the server's mods
//   refuse  { reason, code? }           plain words, shown to the player; code 'version' or 'mods' when that differs
//   edits   { cx, cz, list }            a chunk's edits, once when the client comes near it
//   block   { x, y, z, id }             a block changed
//   ents    { t, mobs, items, players } positions, 20 times a second
//   self    { ...PlayerState fields }   the player's own state, when it changes
//   pos     { pos, vel, n }             the server moved this player (n: this placement's number; the game's
//                                       moves carry it as `at`, and moves naming an older one are dropped)
//   ev      { type, data }              an engine event for this player
//   world   { time, weather, difficulty, viewDistance, pvp }
//   joined  { id, name, admin } / left { id, name, why }
//   player  { id, name, admin }         a player's name or admin mark changed
//   chat    { from, text }              from null: a server message
//   closing { reason }
//   mod     { mod, name, data }         a mod's message (api.net)

export const PORT = 47474;
export const PROTOCOL = 1;
export const MAX_MESSAGE = 1 << 20;
export const MAX_CHAT = 256;

export const TO_SERVER = ['hello', 'act', 'chat', 'bye', 'mod'];
export const TO_CLIENT = ['welcome', 'refuse', 'edits', 'block', 'ents', 'self', 'pos', 'ev', 'world',
  'joined', 'left', 'player', 'chat', 'closing', 'mod'];

// Text of a message. Throws when it is too big to send.
export function encode(msg) {
  const text = JSON.stringify(msg);
  if (text.length > MAX_MESSAGE) throw new Error(`message ${msg && msg.m} is too big`);
  return text;
}

// A message from text, or null when the text is not one.
export function decode(text) {
  if (typeof text !== 'string' || text.length > MAX_MESSAGE) return null;
  let msg;
  try { msg = JSON.parse(text); } catch { return null; }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.m !== 'string') return null;
  return msg;
}

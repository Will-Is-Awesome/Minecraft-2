# Multiplayer step 2: play over the network — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends in other houses play one world together: a server process runs the engine from step 1, each player's game is a client of it, with invites, identity, chat, a player list, names over heads, the ways in, Invite friends in the pause menu, a Multiplayer screen, and the world saved as a folder.

**Architecture:**
- **Every hosted world runs in a separate Node process.** `src/server/main.mjs` runs an `Engine` (step 1) plus a `Host` that talks to clients over WebSocket. The game starts it for Invite friends (Electron `utilityProcess`). The Server app (step 5) will start the same file. Single-player with nobody invited stays exactly as in 2.5: the engine runs in the page.
- **A client builds terrain itself.** Generation is deterministic for a seed and game version, so a joining game generates terrain locally (its own worker pool, as today). The server sends:
  - the seed and settings;
  - each chunk's edits (`world.mods` entries) when the client comes near it;
  - every block change after that.
- **What the server sends besides blocks:** creature, item and player positions at 20 per second (the client smooths between them), the player's own state when it changes, and the engine's events.
- **What the client sends:** actions, as in step 1. Its own movement is walked locally and reported with `move`; the server checks the move and corrects the client only when it refuses one.
- **The client side mirrors the engine's surface.** `src/client/remote.js` exposes a `RemoteEngine` with the same members `main.js` uses (`world`, `entities`, `weather`, `time`, `players`, `act`, `tick`, ...). `main.js` picks `Engine` or `RemoteEngine` once at start and is otherwise unchanged.

**Tech Stack:** Browser ES modules; Node 22 (global `WebSocket` client, `crypto.subtle`); the `ws` package for the WebSocket server; Electron 45 `utilityProcess`; `node --test`; headless Chromium e2e with a Node host in the same test process.

**Spec:** `docs/superpowers/specs/2026-12-12-multiplayer-design.md` (sections 1 to 5 and 10; "Order of building" step 2; "Calls made"; "Decided after the review").

## Global Constraints

- Single-player with nobody invited plays exactly as 2.5.3 and step 1. Every existing unit and e2e test passes unchanged. Frame work stays within 10% of step 1.
- Desktop worlds become folders (format 3). A 2.5 world file is converted the first time it is opened, and the 2.5 file stays untouched beside the folder. The browser version keeps its format 2 storage, because it is not a multiplayer target (spec Non-goals).
- Online play requires the same game version on both ends (exact string match). In step 2 online play also requires **no mods**:
  - A game with mods loaded can't open Invite friends; it says mods come online in a later update.
  - A server refuses a client that has mods loaded.
  - Mod API 2.0 is step 3.
- An invite is always needed, also on the home wifi. The host's own game needs none: it uses a one-time local token. Invites are one-time and expire after 7 days. The server proves its identity (the fingerprint in the invite). The client proves its key. Traffic is encrypted after the handshake.
- No Blockhaven-run service. No third-party service is contacted for addresses: the public address comes from the router (UPnP) or is shown as unknown.
- Up to 10 players. Shared world, time and weather; own inventory, health, hunger, air, game mode and achievements; PvP off.
- Files under `src/engine/`, `src/net/` and `src/server/` use no `document`, `window`, `localStorage` or `requestAnimationFrame`. `src/server/` may use Node modules; `src/net/` runs in both Node and the page.
- No version bump. Branch `claude/project-thread-0kpgr7`. No PR unless Connor asks. No AI model names in commits, code or docs. Everything original.

## Review Focus

1. **A client that walks into a block another player just placed** is put back where the server has it, without falling through the world, and keeps playing. Test in Task 6.
2. **A player who disconnects with a chest open and stacks on the cursor and in the crafting grid** loses nothing: on rejoin they are in the inventory, as a closed world would give them back. Test in Task 4.
3. **Two players taking the last stack from one chest at the same moment** can't both get it. Test in Task 4.
4. **A reused invite, an expired invite, a forged server, or a second key claiming a taken name** are each refused with a plain message, and nobody joins as somebody else. Test in Task 3 (crypto) and Task 8 (invites).
5. **The server stopping or crashing** saves what it can, and every client sees "The server closed" and returns to the title screen, never a frozen world. Test in Task 5 (stop) and Task 6 (client side).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/save/format3.js` | Pure: split a format 2 save into world, players and regions; join them back; region keys |
| `src/engine/engine.js` | Gains `loadPlayer`, `removePlayer`, `serializeParts`, per-player spawn of remote players, sounds with a place broadcast to everyone |
| `src/world.js` | Tracks which chunks' edits changed since the last save (`editedSince`) |
| `src/net/protocol.js` | Message names and shapes, limits, `encode`/`decode` |
| `src/net/secure.js` | Keys, fingerprints, the handshake, and encrypted frames (WebCrypto; Node and page) |
| `src/net/invite.js` | Make and read `bh-invite:` text |
| `src/server/host.js` | `Host`: sessions, joining, names and keys (`server.json`), invites, what each client is sent, chat and admin commands, saving |
| `src/server/folder.js` | Read and write a world folder (Node fs) |
| `src/server/ways.js` | Addresses (wifi, Tailscale), UPnP port mapping and public address, wifi announcements |
| `src/server/main.mjs` | The server process: arguments, Engine + Host + WebSocket server, tick and save loops, stop |
| `src/client/remote.js` | `RemoteEngine`: the client's mirror of the engine over a connection |
| `src/client/players.js` | Other players: figures, held items, names over heads |
| `src/client/chat.js` | Chat (T), server messages, player list (Tab) |
| `src/client/multiplayer.js` | The title screen's Multiplayer list, pasting invites, servers found on wifi, joining |
| `src/client/invite-friends.js` | The pause menu's Invite friends panel |
| `desktop/main.js`, `desktop/preload.js` | World folders, identity key file, starting and stopping the server process, wifi discovery |
| `tests/unit/*.test.mjs`, `tests/e2e/multiplayer.mjs` | New tests |

## Interfaces used by every task

```js
// src/net/protocol.js — every message is { m: '<name>', ...fields }, JSON, at most 1 MiB.
// client -> server
//   hello   { version, mods: [], key: <public key b64>, name, invite?: <secret>, localToken?: <token> }
//   act     { a: <action as in step 1> }
//   chat    { text }                                  1-256 characters; '/' starts an admin command
//   bye     {}
// server -> client
//   welcome { you: <player id>, name, seed, gen, spawn, time, weather, difficulty, players: [{ id, name, admin }], viewDistance }
//   refuse  { reason }                                plain words, shown to the player
//   edits   { cx, cz, list: [[index, blockId], ...] }  a chunk's edits, once when the client comes near it
//   block   { x, y, z, id }                           a block changed (the edit list of its chunk changed too)
//   ents    { t, mobs: [[id, type, x, y, z, yaw, hurt]], items: [[id, itemId, x, y, z]], players: [[id, x, y, z, yaw, pitch, held, flags]] }
//   self    { ...PlayerState fields the client draws: inv, armor, selected, cursor, grid, tableGrid, screen, health, hunger, saturation, air, mode, dead }
//   pos     { pos, vel }                              the server moved this player (respawn, refused move, teleport)
//   ev      { type, data }                            an engine event for this player (EV.*)
//   world   { time, weather, difficulty }             every second, and on change
//   joined  { id, name, admin } / left { id, name, why }
//   chat    { from: <name> | null, text }             null: a server message
//   closing { reason }
export const PORT = 47474;
export const PROTOCOL = 1;
```

```js
// src/net/secure.js (WebCrypto, Node and page)
export async function makeIdentity()                -> { publicKey: b64, privateKey: b64 }   // Ed25519 raw / pkcs8
export async function fingerprint(publicKeyB64)     -> string                                // 'bh-' + 26 base32 chars of SHA-256
export async function clientHandshake(conn, identity, expectFingerprint) -> SecureConn
export async function serverHandshake(conn, identity, verifyClient)     -> { conn: SecureConn, clientKey }
// conn: { send(Uint8Array|string), onMessage(cb), close() }. SecureConn: { send(obj), onMessage(cb), close() }
```

```js
// src/server/host.js
export class Host {
  constructor({ engine, folder, info: { name, version, mods }, identity, clock, log })
  connect(conn) -> Session            // runs the handshake and hello; refuses or adds the player
  tick(dt)                            // engine.tick, then sends what changed to each session
  makeInvite({ name, days = 7 }) -> string   // bh-invite text
  localToken() -> string              // for the host's own game
  stop(reason) -> Promise             // closing to everyone, save
  players /* Map<id, { name, key, admin, session }> */
}
```

```js
// src/client/remote.js
export class RemoteEngine {   // what main.js uses of Engine, over a connection
  static async connect({ url, invite, identity, version, mods, sink }) -> RemoteEngine   // throws Error(reason) when refused
  world; entities; weather; time; difficulty; spawn; players /* Map with LOCAL -> mirrored PlayerState */;
  act(LOCAL, a) -> predicted result   // see Task 6
  tick(dt); observe(); serialize() -> null; onClose /* (reason) => void */
}
```

---

### Task 1: The world in parts (format 3), in the engine

**Files:**
- Create: `src/save/format3.js`
- Modify: `src/engine/engine.js`, `src/world.js`, `src/engine/player-state.js`
- Test: `tests/unit/format3.test.mjs`, `tests/unit/engine.test.mjs`

**Interfaces:**
- `split(save2) -> { world, players: { host: record }, regions: { 'rx,rz': { 'cx,cz': [[i, id], ...] } } }`. `world` holds `format: 3`, seed, spawn, mode, difficulty, time, weather, tiles and growth. A player record holds what `PlayerState.serializeInto` writes. A region is 32×32 chunks.
- `join(parts) -> save2`: the inverse, for the `host` player.
- `Engine.serializeParts({ all = false }) -> parts`: holds every player (by id; `LOCAL` is written as `host`) and only the regions whose chunks changed since the last call, unless `all`.
- `Engine.loadPlayer(id, record)` adds a player from a record, the way `addPlayer` loads a save.
- `Engine.removePlayer(id) -> record`: returns what the cursor and grids held to the inventory first (as closing does), then the record.
- `World.editedSince` (a `Set` of chunk keys) is cleared by `serializeParts`.

- [ ] **Step 1: Write the failing tests:**
  - `split then join gives back the same save`: deep-equal on the JSON text of a format 2 save with edits in two regions, tiles, growth, a cursor and a spill.
  - `serializeParts writes only changed regions`.
  - `a removed player's cursor and grid come back in their record`.
  - `two players load and save separately`.
- [ ] **Step 2: Run** `node --test tests/unit/format3.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `split`/`join` are pure; the engine builds parts from `serialize()` and each player's `serializeInto`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `save: the world in parts (format 3)`.

### Task 2: Desktop worlds are folders

**Files:**
- Create: `src/server/folder.js`
- Modify: `desktop/main.js`, `desktop/preload.js`, `src/worlds.js`, `src/main.js`
- Test: `tests/unit/folder.test.mjs`

**Interfaces:**
- `readFolder(dir) -> parts | null` and `writeFolder(dir, parts)`.
  - Layout: `world.json`, `players/<id>.json`, `regions/r.<rx>.<rz>.json`.
  - Each file is written to `<file>.tmp` and then renamed.
  - Regions not in `parts` are left as they are.
- `convertFile(file2, dir)`: makes the folder from a 2.5 file and never changes the file.
- The desktop app keeps worlds in `<userData>/worlds-v3/<id>/`. `worldFiles.read(id)` returns a format 2 save, joined from the folder (converted first if only the 2.5 file exists). `worldFiles.writeParts(id, parts)` writes the folder.
- `src/main.js` writes `engine.serializeParts()` when `worlds.savesToFolders` is set, and `serialize()` otherwise (browser).

- [ ] **Step 1: Write the failing tests:**
  - `a folder round-trips parts`.
  - `converting a 2.5 file leaves it byte-identical`.
  - `a write that dies between files leaves the last whole state`: write, then a `.tmp` left behind, then read.
  - `unchanged regions are not rewritten` (mtime).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `desktop/main.js` requires `src/server/folder.js` through a tiny CommonJS shim or dynamic `import()`. The IPC stays synchronous, as today.
- [ ] **Step 4: Run** `npm test`, `node tests/e2e/storage.mjs` (browser path unchanged). Expected: PASS.
- [ ] **Step 5: Check in Electron:** under `xvfb-run`, launch the game with a 2.5 world file in a temporary `userData`, play, quit. The folder exists, the file is unchanged, and the world reopens. Expected: as described.
- [ ] **Step 6: Commit** `desktop: worlds are folders`.

### Task 3: The secure channel and invites

**Files:**
- Create: `src/net/protocol.js`, `src/net/secure.js`, `src/net/invite.js`
- Test: `tests/unit/secure.test.mjs`, `tests/unit/invite.test.mjs`

**Interfaces:**
- See "Interfaces used by every task". The handshake:
  1. The client sends a fresh X25519 public key and a nonce.
  2. The server answers with its X25519 public key, its Ed25519 public key, and its signature over both public keys and the nonce.
  3. The client checks that signature and that `fingerprint(serverKey)` equals the one expected.
  4. The client sends its Ed25519 public key and its signature over the transcript.
  5. Both sides derive two AES-256-GCM keys with HKDF (one per direction). Each frame is `counter(8) | ciphertext`; a counter that does not increase closes the connection.
- `makeInvite({ server, addresses, fingerprint, secret, expires }) -> 'bh-invite:' + base64url(JSON)` and `readInvite(text) -> object | null`. Invite text is under 600 characters for 4 addresses.

- [ ] **Step 1: Write the failing tests:**
  - `a handshake between two Node ends exchanges messages both ways`.
  - `a server whose fingerprint differs is refused` (the client throws `Error('This is not the server the invite is for')`).
  - `a client signature over another transcript is refused`.
  - `a replayed frame closes the connection`.
  - `an invite reads back`, `garbage is not an invite`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** with `globalThis.crypto.subtle` only.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `net: secure channel and invites`.

### Task 4: The host: sessions over the engine

**Files:**
- Create: `src/server/host.js`
- Modify: `src/engine/engine.js`, `src/engine/blocks-rules.js`, `src/engine/use-rules.js`, `src/engine/screens.js` (where sounds and particles go)
- Test: `tests/unit/host.test.mjs` (two clients over an in-memory connection pair)

**Interfaces:**
- `Host` as above.
- `server.json` in the folder holds:
  - `players`: id, name, public key, admin, first and last seen;
  - `invites`: a secret's hash, name, expiry, used;
  - `identity`: the server's key pair.
- A player's id is the first 16 characters of their key's fingerprint, and the host's own game plays as `host`.
- Sessions:
  - When a player joins: `welcome`, then `edits` for every chunk within `viewDistance` of them, nearest first, 8 chunks per tick. After that: `edits` as they move into range, `block` for every change in range, `ents` for things within `viewDistance` 20 times a second, `self` when their state changed (compared by JSON at most 10 times a second), and `ev` for their events.
  - Sounds and particles with a position go to every player within 32 blocks; sounds without one go to their player only.
- On leave, `engine.removePlayer` runs, the record is saved, and `left` goes to everyone.
- Chunks around every player are generated on the server: at most 4 a tick, with no meshing.

- [ ] **Step 1: Write the failing tests:**
  - `two players see each other's block changes`.
  - `a chunk's edits are sent once, before its block changes`.
  - `the last chest stack taken by two players at once goes to one` (Review Focus 3).
  - `a player leaving with a chest open, a cursor stack and grid items gets them back on rejoin` (Review Focus 2).
  - `a far player does not hear a near player's footsteps`.
  - `entities near a player are in their ents, far ones are not`.
  - `a joined player stays in the player list until they leave`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Events from the engine sink are queued per player. Engine actions are applied in arrival order (single-threaded), which settles Focus 3.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `server: host and sessions`.

### Task 5: The server process

**Files:**
- Create: `src/server/main.mjs`
- Modify: `package.json` (dependency `ws`), `desktop/build.mjs` if the packager needs telling
- Test: `tests/unit/server.test.mjs` (starts the server in-process on port 0, connects with Node's global `WebSocket`)

**Interfaces:**
- Run as `node src/server/main.mjs --world <folder> [--port 47474] [--name <text>] [--view 8]`, or `start({ world, port, name, view, version, onLog }) -> { port, host, stop() }` for tests and the game.
- The tick loop is fixed at 20 Hz: `engine.tick(0.05)`. A late tick runs at most 4 catch-up steps.
- It saves every 30 seconds and on stop. On `SIGINT`/`SIGTERM`, on a parent message `stop`, or when the parent disconnects, it sends `closing` to everyone, saves, and exits 0.
- An uncaught error is logged, saving is attempted, and the process exits 1.
- Logs go to stdout as lines. The game reads them as `{ type: 'log' | 'ready' | 'addresses' | 'invite', ... }` over `process.parentPort` when it is a utility process.

- [ ] **Step 1: Write the failing tests:**
  - `a client joins with an invite and gets welcome`.
  - `a second use of the invite is refused`.
  - `stop sends closing, saves, and the world folder reopens with the player's record`.
  - `a client with mods is refused` (`refuse.reason` mentions mods).
  - `a client with another game version is refused` (reason names both versions).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `server: the server process`.

### Task 6: The client: playing on a server

**Files:**
- Create: `src/client/remote.js`
- Modify: `src/main.js` (choose the engine at start; no saving and no single-player-only UI when remote), `src/entities.js` (a mirror mode with no simulation), `tests/e2e/lib.mjs` (start a Node server for a test)
- Test: `tests/unit/remote.test.mjs` (`RemoteEngine` against a `Host` over in-memory connections, in Node), `tests/e2e/multiplayer.mjs`

**Interfaces:**
- `?join=<ws url>&invite=<text>` (or the Multiplayer screen, Task 8) makes `main.js` use `RemoteEngine`. The page shows "Joining <server>…" until `welcome` and the edits of the chunk it stands in have arrived.
- Predicted results of `act`:
  - `move`: `{}`; corrections arrive as `pos`.
  - `break`/`place`/`use`/`slot`/...: `true` / `{ spent: true }`, with the real result following as `block`, `self` and `ev`.
  - `screen.open` returns `true`, and the screen opens on `ev SCREEN { kind, pos }` with `self.screen.data`.
- The client world never ticks fluids, growth or random ticks; it only applies `block`. Creatures and items are moved toward their latest `ents` positions over 100 ms.
- `HURT` carries the knockback, which the client adds to its own body's velocity.
- `ACHIEVEMENT` events go into the installation's achievements record at once, with the server's name as the world (spec "Calls made": server achievements stay with the installation the player joined with).
- On `closing`, or when the connection drops, the client shows "The server closed" (or the drop's reason) with a button back to the title. Any open screen closes.

- [ ] **Step 1: Write the failing tests:**
  - Unit: `a remote player's block change appears in the other's world`.
  - Unit: `a refused move puts the client back` (Review Focus 1: the step into a block placed by another player).
  - Unit: `the mirrored inventory follows a crafting click`.
  - e2e `multiplayer.mjs`, with two pages in one browser against a Node server:
    - each sees the other's figure move;
    - A places a block and B sees it;
    - both open one chest and see each other's change;
    - B breaks a block A placed;
    - stopping the server shows "The server closed" on both (Review Focus 5).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` and the single-player e2e files `smoke`, `crafting`, `containers`, `doors`, then `multiplayer.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `client: play on a server`.

### Task 7: Seeing each other: figures, names, chat, list, admin

**Files:**
- Create: `src/client/players.js`, `src/client/chat.js`
- Modify: `src/entities.js` (figure geometry), `src/main.js`, `index.html`, `style.css`, `src/settings.js` (the chat key, default T), `src/server/host.js` (chat and commands)
- Test: `tests/unit/commands.test.mjs`, `tests/e2e/multiplayer.mjs`

**Interfaces:**
- Other players are an original blocky figure: head, body, arms and legs, coloured from a hash of their name, holding their held item. Their name shows over their head (a DOM label placed each frame, hidden behind blocks by a raycast twice a second).
- Chat:
  - T opens a one-line input. Enter sends, Escape closes.
  - The last 8 lines show for 10 seconds; all of them show while the input is open.
- Tab held shows the player list, with names and "admin".
- Server messages: X joined, X left, X died (with the cause's words), X earned <achievement>.
- Admin commands (host and admins; everyone else gets "Only admins can do that"):
  - `/mode <name> survival|creative`
  - `/tp <name>` (to them), `/tp <name> <name>`
  - `/time day|night|<0-1>`, `/weather clear|rain|storm`
  - `/kick <name>`, `/admin <name>`, `/rename <name> <new name>`, `/save`, `/help`.

- [ ] **Step 1: Write the failing tests:**
  - Unit: each command for an admin and refused for others; unknown commands answer with `/help` text.
  - e2e:
    - B sees "A joined";
    - A's chat line reaches B;
    - Tab lists both;
    - A's name label is over A's figure on B's screen;
    - `/mode B creative` from the host changes B.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `node tests/e2e/multiplayer.mjs`, `node tests/e2e/smoke.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `client: other players, chat and the player list`.

### Task 8: Joining: identity, invites, the Multiplayer screen

**Files:**
- Create: `src/client/multiplayer.js`
- Modify: `index.html`, `style.css`, `src/title.js`, `desktop/main.js`, `desktop/preload.js` (identity key file; the list of joined servers), `src/server/host.js` (invite rules)
- Test: `tests/unit/host.test.mjs` (invite rules), `tests/e2e/multiplayer.mjs` (the screen)

**Interfaces:**
- Where the identity is kept:
  - Desktop: `identity.json` in the launcher's data folder when the launcher passes `--launcher-dir`, else in the game's `userData`. One key per launcher (spec "Calls made").
  - Browser: in `localStorage`.
  - Preload exposes `identity.read() -> text | null` and `identity.write(text)`.
- The title screen gets **Multiplayer**, beside Singleplayer. It shows:
  - servers joined before (name, last address, Join, Remove);
  - servers found on the home wifi (desktop);
  - a box to paste an invite.
- Joining a found server that has no invite says "Ask the host for an invite".
- Invite rules, all in plain words:
  - A secret works once and expires.
  - An invite made for a name gives that name.
  - A key already on the server joins with no invite.
  - A new key without an invite is refused.
  - A name taken by another key is refused: "That name is taken on this server".
- On a version mismatch the screen says "This server plays Blockhaven <x>; you have <y>". Joining through the launcher comes in step 5.

- [ ] **Step 1: Write the failing tests:**
  - Unit: `an expired invite is refused`, `a used invite is refused`, `a known key joins without an invite`, `a taken name is refused`, `an invite for a name gives that name`.
  - e2e: pasting an invite on the Multiplayer screen joins, and the server is listed afterwards.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `node tests/e2e/multiplayer.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `client: identity, invites and the Multiplayer screen`.

### Task 9: The ways in

**Files:**
- Create: `src/server/ways.js`
- Modify: `src/server/main.mjs`, `desktop/main.js` (listening for wifi announcements)
- Test: `tests/unit/ways.test.mjs` (a fake router answering SSDP and SOAP on localhost; a fake announcement)

**Interfaces:**
- `addresses() -> [{ kind: 'wifi' | 'tailscale', host, label }]`:
  - wifi: private IPv4 from `os.networkInterfaces()`;
  - tailscale: an interface address in 100.64.0.0/10. The machine name comes from `tailscale status --json` when that command exists; otherwise the address is shown.
- `openPort(port, { timeoutMs = 3000 }) -> { ok, external: 'a.b.c.d' | null, close() }`: UPnP IGD (SSDP M-SEARCH, then `AddPortMapping` and `GetExternalIPAddress`). It can be turned off.
- `announce({ name, port, fingerprint })`: a UDP multicast on 239.255.47.47:47475 every 2 seconds. `listen(cb)` hears announcements; the desktop app exposes them to the Multiplayer screen.
- The server includes every address in its invites, in the order wifi, tailscale, internet.
- No outside reachability check: the game says "Friends outside your home can join only if the router lets them in" when UPnP fails.

- [ ] **Step 1: Write the failing tests:**
  - `a fake router maps the port and gives the public address`.
  - `no router answers within the timeout`.
  - `an announcement is heard`.
  - `a Tailscale address is listed as tailscale`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** with `node:dgram`, `node:http` and `node:os` only.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `server: ways in`.

### Task 10: Invite friends

**Files:**
- Create: `src/client/invite-friends.js`
- Modify: `desktop/main.js`, `desktop/preload.js`, `src/main.js`, `index.html`, `style.css`
- Test: an Electron-driven check, `tests/e2e/invite-friends.electron.mjs` (run by hand; Playwright `_electron` under `xvfb-run`, see the launcher's CLAUDE.md)

**Interfaces:**
- **Invite friends** is in the pause menu of a desktop single-player world. It is disabled, with the reason, in the browser and when mods are loaded. Pressing it:
  1. saves the world folder;
  2. starts `src/server/main.mjs` on it in a `utilityProcess` (port 47474, or the next free one);
  3. reloads the page as a client of `ws://127.0.0.1:<port>` with the local token;
  4. opens the Invite friends panel.
- The panel shows:
  - the ways in, each with ✓, or ✗ and a one-line reason;
  - "Make an invite" (an optional name; the invite text with a Copy button; "works once, for 7 days");
  - who is online;
  - "Stop inviting".
- "Stop inviting" or quitting the game stops the server (`closing`: "The host stopped the server") and reopens the world in single-player.
- Pause no longer stops the world while hosting, because the server runs on its own.

- [ ] **Step 1: Write the check:**
  - launch, create a world, press Invite friends;
  - the panel shows a wifi address;
  - make an invite;
  - a second Chromium page joins with it;
  - the host sees "joined";
  - Stop inviting returns the host to single-player with the world intact.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it, and `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `game: Invite friends`.

### Task 11: Docs, the full run, the speed check

**Files:**
- Modify: `CLAUDE.md`, `docs/handoff.md`, `tests/e2e/run.mjs` (include `multiplayer.mjs`)

- [ ] **Step 1: Run every e2e file one at a time** (or the full run in the background). Expected: PASS.
- [ ] **Step 2: Measure** single-player frame work and chunk work against step 1, with the method in the step 1 log. Expected: within 10%.
- [ ] **Step 3: Measure** a server with 10 simulated clients walking (Node script): tick time and bytes sent per client per second. Expected: tick under 25 ms, under 50 KB/s per client while walking.
- [ ] **Step 4: Update docs.**
  - `CLAUDE.md`: Layout gets `src/net/`, `src/server/` and `src/client/` files; Commands gets running a server by hand and `multiplayer.mjs`; Pitfalls gets that the client world never ticks.
  - `docs/handoff.md`: step 2 built on the branch; what step 3 needs.
- [ ] **Step 5: Commit** `docs: multiplayer step 2`.

---

## After this plan

Step 3 is mod API 2.0 (mods on both sides, `api.net`, mod data in the world folder). Moving single-player's engine off the page into a worker can happen with it or before release; it is not needed for network play, because a hosted world already runs in its own process.

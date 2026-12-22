# Multiplayer step 3: mod API 2.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mods run on a server and on each player's game from one script, told which side they are on, with players in every event and messages between the sides, so that step 4 can move Haven Unbound online.

**Architecture:** `src/modding.js` keeps one registry per process (blocks, items, recipes, ids) and gains two *sides*, each with its own listeners and its own copy of the API: the server side works on the engine (every player), the client side on the player's own game (the mirror world on a server, the page's world in single-player). A process that has both (single-player) runs each mod's init twice, server first; registering is shared, so the second init gets the first one's ids. Mod data and the id table move into the world (format 2 save fields, format 3 `world.json`). The server process loads the host's mods; a joining game loads its mods only after the welcome gives it the server's id table.

**Tech Stack:** Browser ES modules and Node (the same `modding.js`), Electron 45 utility process, `node --test`, Playwright e2e.

**Spec:** `/mnt/project-files/multiplayer/2026-12-12-multiplayer-design.md` §7 (mod API 2.0), §6 ("Mods only for your own screen"), "Calls made while writing this" (mod ids move into the world folder), "Decided after the review". Step 2's plan and log: `docs/superpowers/plans/2026-12-13-multiplayer-2-network-play.md`, `/mnt/project-files/multiplayer/step-2-build-log.md`.

## Global Constraints

- Mod API version **2.0.0** (`MOD_API_VERSION`). A mod whose `modApi` range does not include 2.0.0 does not load: its error reads `Made for mod API <range>; this game runs mods made for mod API 2.0`.
- 1.x mods never run on this game (Connor, 2026-12-12). The compatibility branches for mods written before 1.3 and 1.4 (`writtenBefore13`, `writtenBefore14`, `old`, `pre14`) are removed; 2.0 keeps everything 1.4 offers unless this plan moves it to one side.
- Calling a member on the wrong side throws `Error('<mod id>: <member> works only on the <server|client> side')`.
- `api.net` payloads: JSON only, at most **4096** characters as JSON; names match `/^[a-z][a-z0-9_]{0,63}$/`. A client's mod messages count towards the host's existing 400 messages a second.
- Single-player with nobody invited plays as step 2 does, and frame work stays within 10% of step 2 (`/tmp/perfm/frame.mjs` method in the step 2 log).
- No AI model names in commits, code or docs; no `Co-Authored-By` line naming the model.
- Open no pull request; nothing in `releases/`, no version bump.
- One browser-like process at a time in the cloud; e2e files one by one, each call under 10 minutes.

## Review Focus

1. **A mod handler that throws on the server** (in an event, a tick, a net message from a player): the server keeps running, that handler is disabled and reported, other mods and players carry on.
2. **A modified client sending mod messages**: too big, not JSON-able, an unknown mod or name, thousands a second. Each is dropped or the client is kicked under the existing rate limit; the server never throws.
3. **Single-player runs both sides in one page**: no event reaches a mod twice (blockBroken once, chunkGenerated once), registering on the second side returns the same ids, `api.net` messages still arrive (a microtask later), and `ready` comes once per side.
4. **Joining with different mods**: missing mod, other version, an extra mod, a screen-only (client) mod. The refusal names what differs in one sentence.
5. **A world saved with mods, opened without one of them**: its id table and that mod's stored data are kept and written back unchanged, so adding the mod again restores its blocks and data.

---

### Task 1: Mod API 2.0 only (1.x refused, compatibility removed)

**Files:**
- Modify: `src/modding.js`, `desktop/launch-args.js` (read `environment` with `modApi`), `desktop/main.js` (pass `environment` to the page)
- Modify: `tests/mods/*/blockhaven.mod.json` (`"modApi": "^2.0.0"`), `tests/unit/modding.test.mjs`, `tests/unit/modding14.test.mjs`, `tests/unit/modhelp.mjs`
- Test: `tests/unit/modding.test.mjs`

**Interfaces:**
- Produces: `MOD_API_VERSION = '2.0.0'`; `supportsApi(modApi: string) -> boolean` (exported; true when the range includes 2.0.0, using the same range rules as the launcher: `^`, `~`, `>=`, `x`, plain versions; no range means false); `loadMods(mods)` records `{ ok: false, error }` for a 1.x mod and registers nothing for it.

- [ ] **Step 1: Write the failing tests** in `modding.test.mjs`:
  - `a mod made for mod API 1.4 is refused with a clear reason`: `loadMods([{ id: 'old', modApi: '^1.4.0', entrypoints: {} }])` → `loadedMods` entry `ok === false`, `error === 'Made for mod API ^1.4.0; this game runs mods made for mod API 2.0'`.
  - `supportsApi reads ranges`: `^2.0.0`, `>=1.4.0`, `2.x` → true; `^1.4.0`, `~1.3.0`, `''`, `undefined` → false.
- [ ] **Step 2: Run** `node --test tests/unit/modding.test.mjs`. Expected: both fail.
- [ ] **Step 3: Implement.** `MOD_API_VERSION = '2.0.0'`, `supportsApi`, the refusal at the top of `loadMods`'s loop. Remove `writtenBefore*`, `old`, `pre14` and every branch they guard, keeping the 1.4 behaviour (strict checks, `events` options, `tool: 'held'`, pillar, furnace/storage, wild crops, `returns`, `deep`). Remove the 1.x-only tests in both unit files (those named for "before 1.3"/"written before 1.4" behaviour); convert the rest to `modApi: '^2.0.0'`. `desktop/launch-args.js` `readModApi(dir)` becomes `readManifestFields(dir) -> { modApi, environment }` (`environment` one of `client`, `server`, `both`; anything else `both`).
- [ ] **Step 4: Run** `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0: refuse 1.x mods, drop their compatibility`.

### Task 2: Sides

**Files:**
- Modify: `src/modding.js`, `src/main.js` (connect each side; client events), `src/engine/engine.js` (`modGame` → `modServer()`), `src/boot.js` (which sides load)
- Test: `tests/unit/modding-sides.test.mjs` (new)

**Interfaces:**
- Consumes: Task 1's `loadMods`.
- Produces:
  - `loadMods(mods, { sides: ['server'] | ['client'] | ['server', 'client'], read })`: per mod, content is applied once per process, then `init(api)` runs once per side, server first. `read(url) -> Promise<string>` reads a mod file (default: `fetch`; the server passes an `fs` reader for `file:` URLs). A mod with `environment: 'client'` runs only on a client side, `'server'` only on a server side.
  - `connectServer(engine)` and `connectClient(client)` replace `connectGame`. `client`: `{ world, player (body), inv, selected(), raycast(reach), sneaking(), toast(text), sound(name, opts), panel(...), tileColor(tile), getTime(), worldId }`.
  - `emitServer(event, payload, opts)` and `emitClient(event, payload)` replace `emit`; `emitSoon` stays for the server side.
  - `api.side`: `'server'` or `'client'`.
- Which members work where (anything not listed works on both):
  - Server only: `world.setBlock`, `breakBlock`, `placeBlock`, `container`, `dropItem`, `setTime`; `blocks.memory`; `storage`; `achievements.grant`, `achievements.has` (moved to player handles in Task 3, the old names throw `use player.achievements`); `api.players` (Task 3).
  - Client only: `ui.toast`, `ui.sound`, `ui.panel`, `keys.register`, `api.player` (Task 3 makes it read-only).
  - Both: registering (`blocks/items/recipes/crops/worldgen/achievements.register`; on the second side of a both-sides process each returns the id the first registered and changes nothing), every reading member of `world` (`getBlock`, `isLoaded`, `topY`, `biome`, `light`, `getTime`, `isNight`, `seed`, `height`, `seaLevel`, `underBiome`, `nameOf`), `blocks.info`, `blocks.drops`, `items.info`, `recipes.smeltResult`, `recipes.fuelTime`, `biomes`, `id`, `isBlock`, `vanilla`, `log`, `warn`, `resolveUrl`, `events.on`.
- Events: server side `ready`, `tick` ({ dt }, each engine tick), `blockBroken`, `blockPlaced`, `useItem`, `craft`, `smelt`, `bucketFilled`, `armorChanged`, `playerJoined`, `playerLeft` (Task 3), `chunkGenerated`. Client side `ready` (this game's world is ready), `tick` ({ dt }, each frame while playing), `chunkGenerated` only in a process with no server side. `events.on` refuses an event its side never sends: `<mod id>: events.on: "<event>" is not sent on the <side> side`.

- [ ] **Step 1: Write the failing tests** (`modding-sides.test.mjs`, with a stand-in engine and client from `modhelp.mjs`):
  - `a both-sides process runs init once per side, server first, with the same ids`: a script registering `thing` records `[api.side, id]`; expect `[['server', N], ['client', N]]`.
  - `a server-only member on the client throws naming it`: client `api.world.setBlock(0,0,0,'STONE')` throws `/world.setBlock works only on the server side/`.
  - `a client-only member on the server throws naming it`: server `api.ui.toast('x')` throws `/ui.toast works only on the client side/`.
  - `an event goes to its side only`: server and client both listen to `tick`; `emitServer('tick', {dt:1})` reaches only the server listener.
  - `events.on refuses an event the side never sends`: client `events.on('blockBroken')` throws.
  - `a client-only mod does not run on a server side`: `environment: 'client'` with `sides: ['server']` → init not called, `loadedMods` entry `ok: true, skipped: 'client'`.
- [ ] **Step 2: Run** `node --test tests/unit/modding-sides.test.mjs`. Expected: fail.
- [ ] **Step 3: Implement** in `modding.js`: a `sides` record `{ server: { listeners, game }, client: { listeners, game } }`; `createApi(mod, base, pending, life, side, shared)`; a guard `onSide(member, side)` used by every side-bound member. Content applied once (first side). `GEN_HOOKS` emits `chunkGenerated` to the server side's listeners when the process has a server side, else to the client side's. `engine.modServer()` returns what the server side needs (world, entities, players map access, send, time, placeAs, grant). `main.js`: single-player connects both; a game on a server connects only the client; client `tick`/`ready` go through `emitClient`; the engine's `emitModEvent` imports become `emitServer`. `boot.js` loads with `sides: ['server','client']` (Task 6 changes joining).
- [ ] **Step 4: Run** `npm test`, then `node tests/e2e/modapi.mjs` and `node tests/e2e/modapi14.mjs` (their test mods converted to 2.0 in Task 1, their scripts adjusted to the side rules here: a script's world changes under `api.side === 'server'`, its toasts and keys under `'client'`). Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0: sides`.

### Task 3: Players

**Files:**
- Modify: `src/modding.js`, `src/engine/engine.js`, `src/engine/blocks-rules.js`, `src/engine/use-rules.js`, `src/engine/screens.js`, `src/engine/achievements.js`, `src/engine/player-state.js` (a `name`), `src/server/host.js` (names, join/leave events), `src/main.js` (local player's name; `playerJoined` once ready)
- Test: `tests/unit/modding-players.test.mjs` (new), `tests/unit/host.test.mjs`

**Interfaces:**
- Consumes: Task 2's sides and `engine.modServer()`.
- Produces:
  - A *player handle* (server side), one per mod and player, the same object every time: `{ id, name, online, position(), eye(), look(), teleport(x,y,z), raycast(reach=5), stats(), heal(n), feed(food, sat), damage(n, {cause}), heldItem(), count(ref), give(ref,n), take(ref,n), armor(), wearTool(n), toast(text), sound(name, pos), achievements: { grant(key), has(key) } }`. Same meanings as 1.4's `api.player`/`api.achievements`. After the player leaves, `online` is false and every method but `id`/`name` throws `<mod id>: player <name> is not online`.
  - `api.players` (server): `{ list() -> handle[], byName(name) -> handle | null }`.
  - Every server event about a player carries `player`: `blockBroken`/`blockPlaced` (null when `by` is a mod), `useItem`, `craft`, `smelt`, `bucketFilled`, `armorChanged`, `playerJoined`, `playerLeft`. Single-player's player is `engine.players.get(LOCAL)` named as `playerName()`.
  - `api.player` on the client: you, reading only: `position, eye, look, raycast, stats, heldItem, count, armor`. The rest throw `<mod id>: player.<member> works only on the server side (use the event's player there)`. `api.player` on the server throws `<mod id>: api.player is the client's own player; on the server use the event's player or api.players`.
- [ ] **Step 1: Write the failing tests**:
  - `events carry the player who did it`: an engine with players A and B; B breaks a block; the server-side `blockBroken` payload's `player.name === 'B'`.
  - `a handle acts on its own player`: `handle.give('DIRT', 3)` adds 3 dirt to that player's inventory only.
  - `a handle of a player who left says so`: after `engine.removePlayer`, `handle.online === false` and `handle.give` throws `/is not online/`.
  - `playerJoined and playerLeft reach server mods` (host.test: join and leave a client; the mod hears both with the name).
  - `achievements are each player's own`: `a.achievements.grant('x')` makes `a.achievements.has('x')` true and `b.achievements.has('x')` false.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement.** The engine's emit sites pass `ps`; `modding.js` turns `ps` into the listening mod's handle (handles cached per mod in a `Map<playerId, handle>`, dropped on `playerLeft`). `PlayerState` gets `name` (from `addPlayer(id, saved, { name })`; the host passes the session's name).
- [ ] **Step 4: Run** `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0: players`.

### Task 4: Mod data and ids live in the world

**Files:**
- Modify: `src/modding.js` (storage on the engine; `setIdTable(table)`, `idTable()`), `src/engine/engine.js` (`modData`, `ids` in `serializeParts`, `serialize`, load), `src/save/format3.js` (`world.modData`, `world.ids` carried by `split`/`join`), `src/worlds.js` (one-time import of a world's old `modStoreKey` entry), `src/main.js`, `src/server/main.mjs`
- Test: `tests/unit/format3.test.mjs`, `tests/unit/modding-world.test.mjs` (new)

**Interfaces:**
- Produces:
  - `engine.modData`: `{ <modId>: { <key>: value } }`, saved as `world.modData` (format 3) / `save.modData` (format 2). `api.storage.get/set` (server side) read and write it; a mod's data is kept whether or not that mod is loaded.
  - `engine.ids`: the world's id table `{ blocks: { 'mod:key': id }, items: {...} }`, saved as `world.ids` / `save.ids`.
  - `setIdTable(table)` (before `loadMods`): allocation reads and writes this table instead of local storage; `idTable()` returns it. Without a call, the installation's local-storage table is used, as today.
- Rules:
  - Single-player: on load, `engine.ids` starts as the installation table merged with the world's `ids` (the installation's entries win; a world entry for a key the installation lacks is kept); every save writes the merged table. `modData` loads from the world; a world with none takes its old local-storage store once (then that key is removed on the next successful save).
  - Server process: `setIdTable(parts.world.ids || {})` before loading mods; saving writes the table back.
- [ ] **Step 1: Write the failing tests**:
  - `mod data saves with the world and survives a mod that is not loaded`: set data for mods `a` and `b`; save parts; load into a new engine with only `a` loaded; save again; `b`'s data is unchanged.
  - `the id table travels in world.json`: `split`/`join` keep `ids` and `modData`.
  - `allocation uses the table it was given`: `setIdTable({ blocks: { 'm:x': 200 }, items: {} })`, register `m:x` → 200.
  - `a 2.5 world's local mod store is taken once` (stand-in localStorage).
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0: mod data and ids in the world`.

### Task 5: Messages between the sides (`api.net`)

**Files:**
- Modify: `src/modding.js`, `src/net/protocol.js` (`mod` both ways), `src/server/host.js`, `src/client/remote.js`, `src/main.js` (single-player loop)
- Test: `tests/unit/modding-net.test.mjs` (new), `tests/unit/host.test.mjs`

**Interfaces:**
- Produces:
  - Client: `api.net.send(name, data)`, `api.net.on(name, fn(data))`.
  - Server: `api.net.on(name, fn(data, player))`, `api.net.send(player, name, data)`, `api.net.sendAll(name, data)`.
  - Wire: `{ m: 'mod', mod, name, data }` both ways. A message reaches only the same mod's handlers on the other side. Data is checked when sent (`<mod id>: net.send: data must be JSON of at most 4096 characters`) and again by the receiver (dropped silently). Receiving handlers that throw are disabled and reported, as event handlers are.
  - `connectNet({ toServer(mod,name,data), toClient(playerId|null, mod,name,data) })`: wired by the host (server process), by the remote engine (client), or by `main.js` as a local loop delivering a microtask later (single-player).
- [ ] **Step 1: Write the failing tests**:
  - `a client message reaches the server handler with its player` (host.test, real handshake).
  - `a server message reaches one player, sendAll reaches all`.
  - `a message for another mod or name reaches nobody`.
  - `oversized or non-JSON data is refused on send and dropped on receipt` (raw `{m:'mod'}` with 5000-character data from a client: no handler runs, no throw).
  - `single-player delivers both ways a microtask later`.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0: messages between sides`.

### Task 6: Mods on servers

**Files:**
- Modify: `src/server/main.mjs` (`--mods <launcher mods manifest>`; loads with `sides: ['server']` and an fs reader), `src/server/host.js` (mod check in hello; welcome carries `ids` and `mods`), `src/client/remote.js` (hello sends `[{ id, version, environment }]`), `src/boot.js` and a new `src/client/joining.js` (on `?join`/`?invite`: connect, `setIdTable(welcome.ids)`, then `loadMods(mods, { sides: ['client'] })`; `main.js` takes the open connection from `joining.js`), `src/client/invite-friends.js` (mods no longer block it), `desktop/hosting.js` and `desktop/main.js` (pass the game's mods manifest to the server)
- Test: `tests/unit/host.test.mjs`, `tests/e2e/invite-friends.electron.mjs`

**Interfaces:**
- Produces:
  - `host.info.mods`: `[{ id, version, environment }]` of the server's loaded mods (client ones listed, not run).
  - Mod check (`modsDiffer(serverMods, playerMods) -> string | null`, in `src/net/mods.js`): every server mod that is not `client` must be on the player at the same version; the player may not have a mod the server lacks, except a `client` mod when the server allows it (`server.json` `allowClientMods`, default false); a `client` mod the server lists must match its version if the player has it. Refusal text: `This server runs different mods. <first difference>.` where the difference reads `It needs <name> <version>`, `It runs <name> <version>; you have <version>`, or `It does not run <name>`.
  - Welcome: `ids` (the world's table), `mods`.
- [ ] **Step 1: Write the failing tests**:
  - `modsDiffer` table: same lists → null; missing → `It needs …`; other version → `It runs …`; extra → `It does not run …`; extra client mod with/without `allowClientMods`.
  - host.test `a player with other mods is refused with what differs`, `a player with the same mods joins and the welcome carries the id table`.
  - invite-friends.electron: with the test mod `tests/mods/api20` loaded through a mods manifest, Invite friends is offered, a friend page with the same mod joins, and a block the mod registers has the same id on both.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement** per Interfaces. Remove step 2's "Mods can't be used online yet" refusals (host hello, `whyNot`).
- [ ] **Step 4: Run** `npm test`; `xvfb-run -a node tests/e2e/invite-friends.electron.mjs`. Expected: pass.
- [ ] **Step 5: Commit** `mods on servers`.

### Task 7: The game's mod e2e tests on 2.0, and two sides online

**Files:**
- Create: `tests/mods/api20/` (a two-sided test mod: a block, a machine-like tick that counts in block memory, a `net` ping, a panel, a key, `playerJoined`), `tests/e2e/modsonline.mjs`
- Modify: `tests/e2e/modapi.mjs`, `tests/e2e/modapi14.mjs` (2.0 and the side rules; checks of 1.x-only behaviour removed), `tests/e2e/mods.mjs` (now: published 1.0.0 Haven Unbound files are refused with the Task 1 reason, the game still starts), `tests/e2e/run.mjs` (skips `mods2.mjs` with a note until step 4 moves the mods to 3.0), `CLAUDE.md`
- Test: `tests/e2e/modsonline.mjs`

- [ ] **Step 1: Write** `modsonline.mjs` on the `multiplayer.mjs` pattern (a server in the test process with `tests/mods/api20` loaded, two pages):
  - `both players see the mod's block placed by the server` (same id, same block).
  - `the server's tick runs the machine and both see it` (block memory count goes up; a block it sets appears on both pages).
  - `a key on A sends a message the server answers to A only` (A's toast; B none).
  - `events name the player` (B breaks the mod's block; the server-side handler's toast to B names B).
  - `the panel shows on each player's own screen`.
- [ ] **Step 2: Run** `node tests/e2e/modsonline.mjs`. Expected: pass (Tasks 2-6 built it; a failure is a bug in them).
- [ ] **Step 3: Run** `modapi.mjs`, `modapi14.mjs`, `mods.mjs` one by one. Expected: pass.
- [ ] **Step 4: Commit** `tests: mods on 2.0 and online`.

### Task 8: Modding-Support for 2.0

Repository `Minecraft-2-Modding-Support`, branch `claude/project-thread-0kpgr7`.

**Files:**
- Modify: `docs/api.md` (2.0: sides, players, `net`, the member table from Task 2, events per side, `environment`), `docs/roadmap.md`, `docs/versions.md`, `docs/mod-format.md` (`environment`: `client` = screen-only), `lib/api-versions.js` (`{ api: '2.0.0', game: '2.6.0' }`, features for `api.net`, `api.players`, `api.side`), `schemas/blockhaven.mod.schema.json` (`environment` described), `templates/` (new mods use `^2.0.0`), every example (`modApi: "^2.0.0"`, scripts on the side rules), `CLAUDE.md`
- Create: `docs/moving-to-2.0.md` (a 1.4 mod to 2.0, member by member), `examples/two_sided/` (a server-side machine, a client panel, a message each way)
- Test: `test/bhmod.test.js`

- [ ] **Step 1: Write the failing tests**: `bhmod validate` on `examples/two_sided` passes; a mod with `modApi: "^1.4.0"` gets the warning `made for mod API 1.x, which game 2.6 and later do not run`; `environment: "client"` validates and anything else outside client/server/both is an error.
- [ ] **Step 2: Run** `npm test`. Expected: fail.
- [ ] **Step 3: Implement** per Files.
- [ ] **Step 4: Run** `npm test`; `npm run test:game` if it can run here (it needs the launcher; note if not). Expected: pass.
- [ ] **Step 5: Commit** `mod API 2.0 docs, schema, validation and examples`.

### Task 9: Docs, full run, speed, review

**Files:**
- Modify: game `CLAUDE.md` (mod API now 2.0, sides, `modsonline.mjs`, mods2 skipped until step 4), `docs/handoff.md` ("Where things stand" step 3; Haven Unbound 2.x can't run on this branch until step 4)

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Full e2e in the cloud (background, then reruns one by one). Expected: every file passes or fails as on step 2 in this container (drawing "settles", workers "under 50 ms").
- [ ] **Step 3:** Measure single-player frame work against step 2 (`57fdb7e`) with the step 2 method. Expected: within 10%.
- [ ] **Step 4:** Final whole-branch review, one fix pass, ledger, push.

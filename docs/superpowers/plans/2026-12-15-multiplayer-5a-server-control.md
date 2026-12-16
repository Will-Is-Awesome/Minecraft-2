# Multiplayer step 5A: server settings, rules and the control channel (game) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the game's server process everything the Server app needs to run and steer it: saved settings, the gameplay rules the design lists, a control channel, and tools to bring a world in and take it out.

**Architecture:** Step 5 of the design is three pieces that each work alone: 5A (this plan, game repository), 5B the Server app (Blockhaven-Multiplayer-Server, its own plan), 5C the launcher's Servers section and joining (launcher and game, its own plan). 5A adds `src/server/settings.js` (one cleaned settings object kept in `server.json`), rules on the `Engine` (`engine.rules`), and messages on the server process's existing parent channel (`main.mjs`). The Server app starts `src/server/main.mjs` from an installed game version, as the game does for Invite friends.

**Tech Stack:** Node ES modules, `ws`, node:test, Playwright e2e (`tests/e2e/multiplayer.mjs`).

**Spec:** `/mnt/project-files/multiplayer/2026-12-12-multiplayer-design.md` (section 9, "The Blockhaven Server app", and section 2 for copying worlds).

## Global Constraints

- Branch `claude/project-thread-0kpgr7`. No pull request, no version bump, nothing published.
- Invite friends keeps working unchanged: every setting has a default that is today's behaviour (10 players, view 8, save every 30 s, invites 7 days, PvP off, keep inventory off, mobs on, day and weather running, no spawn protection, client mods not allowed).
- Settings (design section 9): server name, welcome message, max players, port, open port automatically, show on home wifi, difficulty, default game mode, PvP, keep inventory on death, mob spawning, day and night cycle, weather, spawn protection radius, how far players can see (a cap), autosave interval, invite expiry, allow screen-only mods.
- A setting from a file is never trusted: wrong types and out-of-range numbers fall back to the default or are clamped.
- Client code must not write game state; rules live in `src/engine/` and `src/server/`.
- No AI model names in commits, code or docs.

## Review Focus

1. **A broken or old `server.json`.** Settings missing, of the wrong type, or absurd (`maxPlayers: -1`, `viewDistance: 9999`, a name of 10,000 characters): the server starts with sane values and says nothing alarming.
2. **A setting changed while people play.** Lowering max players below those online kicks nobody; a lower view cap, PvP and the rules take effect without a restart; port and wifi announcement say they need a restart.
3. **Spawn protection and the host.** Admins and the host build at spawn; others cannot break, place, pour or till there, their game shows the block as it is on the server, and they are told why at most once every few seconds.
4. **PvP off means off.** With PvP off no path lets a player's action damage another player (attack, mods aside); with it on, armor counts and a dead player's attack does nothing.
5. **The control channel under a dead parent or junk messages.** A message of an unknown type or with wrong fields is ignored; the server never throws from the channel.

---

### Task 1: Settings in `server.json`

**Files:** Create `src/server/settings.js`, `tests/unit/server-settings.test.mjs`. Modify `src/server/host.js`, `src/server/main.mjs`, `tests/unit/host.test.mjs`.

**Interfaces — Produces:**
- `DEFAULTS` (frozen): `{ name: null, welcome: '', maxPlayers: 10, port: 47474, upnp: true, announce: true, difficulty: null, defaultMode: null, pvp: false, keepInventory: false, mobSpawning: true, dayCycle: true, weatherCycle: true, spawnProtection: 0, viewDistance: 8, saveEvery: 30, inviteDays: 7, allowClientMods: false }` (`null`: the world's own value).
- `cleanSettings(raw) -> settings`: every key present; limits `maxPlayers` 1–50, `port` 1024–65535, `spawnProtection` 0–64, `viewDistance` 2–12, `saveEvery` 10–3600, `inviteDays` 1–365, `name` ≤ 40 and `welcome` ≤ 200 characters, `difficulty` one of the engine's or null, `defaultMode` `survival`/`creative`/null.
- `RESTART_KEYS = ['port', 'upnp', 'announce']`.
- `Host` takes `settings` (cleaned) and has `host.settings`, `host.applySettings(next) -> { changed: [keys], restart: [keys] }`; `serverFile()` writes `settings`. `start()` in `main.mjs` reads `server.json`'s settings; explicit arguments (`port`, `name`, `view`, `upnp`, `announce`) win, so Invite friends is unchanged.

- [ ] **Step 1: failing tests.** `cleanSettings({})` deep-equals `DEFAULTS`; `cleanSettings({ maxPlayers: -1, viewDistance: 9999, name: 'x'.repeat(10000), pvp: 'yes', saveEvery: 0 })` gives 1, 12, a 40-character name, `false`, 10. In `host.test.mjs`: with `settings.maxPlayers: 1` a second player is refused with `The server is full (1 players).`; with `welcome: 'Hi'` a joining player gets chat `Hi`; `makeInvite()` with `inviteDays: 2` expires in 2 days; `applySettings({ maxPlayers: 1 })` with two online keeps both.
- [ ] **Step 2:** run, expect fail. **Step 3:** implement. **Step 4:** `npm test` passes.
- [ ] **Step 5:** commit `server settings kept in server.json`.

### Task 2: Rules on the engine

**Files:** Modify `src/engine/engine.js`, `src/entities.js` (the spawning guard), `src/server/host.js` (settings → rules, difficulty and default mode), tests `tests/unit/engine-rules.test.mjs` (new).

**Interfaces — Produces:** `engine.rules = { pvp: false, keepInventory: false, mobSpawning: true, dayCycle: true, weatherCycle: true }` (plain, defaults as shown; single-player never changes them). `Host.applySettings` copies the five rules, sets `engine.difficulty` and `engine.newMode` when not null.

- [ ] **Step 1: failing tests:** with `dayCycle: false`, `engine.tick(1)` leaves `engine.time`; with `weatherCycle: false` the weather's kind does not change over 2,000 ticks from a state where it otherwise would (seeded as the weather tests do); with `mobSpawning: false` no creature appears over a night where the same seed gives some; with `keepInventory: true` a player who dies keeps every stack and nothing drops, and with it off the stacks drop as today.
- [ ] **Step 2–4:** fail, implement, `npm test`.
- [ ] **Step 5:** commit `server rules: day, weather, mobs, keep inventory`.

### Task 3: Spawn protection

**Files:** Modify `src/server/host.js` (`act`), `tests/unit/host.test.mjs`.

Within `spawnProtection` blocks of the world's spawn (across, any height), a player who is not the host or an admin has `dig`, `break`, `place` and `bucket` refused before the engine sees them; `use` passes (chests, doors and mods' blocks work at spawn). The refused block is sent back to that player (`block` message with what the server has, and the cell in front of the face for a place), and they get the toast `Only admins can build near the spawn` at most once every 3 seconds.

- [ ] Failing tests: radius 8, Bo (not admin) breaks at spawn: block stays, Bo gets a `block` message for it and the toast once for two tries; Ada (admin) breaks it; Bo breaks at 9 blocks.
- [ ] Implement, `npm test`, commit `spawn protection`.

### Task 4: PvP

**Files:** Modify `src/engine/blocks-rules.js` (`attack` takes `{ playerId }`), `src/engine/engine.js` (`act`'s `attack`), `src/net/protocol.js`, `src/client/players.js` (a ray against the other players' figures), `src/main.js` (left click on a player sends `attack` with `playerId`), `tests/unit/engine-pvp.test.mjs`, `tests/e2e/multiplayer.mjs`.

**Interfaces:** `engine.act(id, { t: 'attack', playerId })`: refused unless `rules.pvp`, both alive, target within `REACH + 1.5`, the attacker's cooldown passed, target in Survival. Damage: the held tool's `dmg` or 1, through `body.damage(n, null, 'mob')` so armor counts, with the usual knockback away from the attacker.

- [ ] Failing unit tests: PvP off: no damage. On: 1 damage bare-handed; a sword's `dmg`; armor reduces; out of reach, cooldown, dead attacker, Creative target: none. e2e: with PvP on, A left-clicks B's figure and B's health drops; off, it does not.
- [ ] Implement, tests, commit `PvP as a server setting (off by default)`.

### Task 5: The control channel and console commands

**Files:** Modify `src/server/main.mjs`, `src/server/commands.js`, `src/server/host.js`; tests `tests/unit/server-control.test.mjs` (new, drives `control(server, msg)` directly), `tests/unit/commands.test.mjs`.

**Interfaces — Produces** (`export function control(server, msg, tell)` in `main.mjs`, used for parent messages; every answer carries the request's `id` if it had one):
- `{ type: 'status' }` → `{ type: 'status', name, version, port, fingerprint, ways, settings, mods, failedMods, online: [{ id, name, admin, mode }], players: [{ id, name, admin, first, last, online }], invites: [{ name, expires, used }] (unused, unexpired first), saved: <ms of last save> }`.
- `{ type: 'command', text }` → `{ type: 'command', lines }` (run as the console, as an admin).
- `{ type: 'settings', settings }` → `{ type: 'settings', settings, changed, restart }` (cleaned, applied, written to `server.json`).
- `{ type: 'save' }` → `{ type: 'saved', at }`.
- existing `stop`, `invite` (default days from settings), `localToken` unchanged.
- pushed without being asked: `{ type: 'players' }` when someone joins, leaves, or is renamed (the app then asks for status), `log`, `ways`, `ready`.
- New commands: `/unadmin <name>`, `/remove <name>` (kick, and forget their key so the name is free; their player file stays), `/invites` (lists waiting invites by name and days left), `/revoke <name>` (drops waiting invites for that name), `/say <text>`, `/difficulty <level>`, `/list`.

- [ ] Failing tests for each message and command, including junk (`{ type: 'settings', settings: 'x' }`, `{ type: 7 }`, `null`): no throw, no answer or an `error` answer.
- [ ] Implement, `npm test`, commit `server control channel and more admin commands`.

### Task 6: World tools

**Files:** Create `src/server/worldtool.mjs`, `tests/unit/worldtool.test.mjs`. Modify `CLAUDE.md`.

`node src/server/worldtool.mjs import --from <2.5 save file | world folder> --to <new folder>` (a file is converted with `convertFile`, a folder copied; refuses a non-empty target) and `export --from <server world folder> --to <new folder> [--player <id or name>]` (a single-player world folder: the chosen player's record becomes `host`; without `--player` the server's `host` record; `server.json` is left out). Both print one JSON line `{ ok, name, seed, players }` or `{ ok: false, error }` and never touch `--from`.

- [ ] Failing tests on temporary folders: a format 2 file imports to a folder the server's `readFolder` reads with the same seed and edits; export with `--player Sam` gives a folder whose `host` record is Sam's; a non-empty `--to` is refused; `--from` is byte-identical afterwards.
- [ ] Implement, `npm test`, commit `world import and export tool`.

### Task 7: Docs and the full run

- [ ] `CLAUDE.md` (settings, rules, control channel, worldtool), `docs/handoff.md`, `src/net/protocol.js` comments.
- [ ] `npm test`; e2e `multiplayer.mjs`, `modsonline.mjs`, `mods2online.mjs`, `smoke.mjs`, the electron Invite friends test; then the whole e2e run in the background.
- [ ] Final whole-branch review of 5A by a fresh reviewer, one fix pass, push.

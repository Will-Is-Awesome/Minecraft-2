# Blockhaven (the game)

A voxel sandbox game ("Block Haven"). Browser ES modules in `src/`, wrapped in Electron (`desktop/`)
for the builds players get through the launcher. No bundler and no framework.

## Commands

```bash
npm test                      # unit tests (node --test), about 580, fast
node tests/e2e/<file>.mjs     # one end-to-end file in headless Chromium
npm run test:e2e              # every e2e file in turn; takes well over 10 minutes
npm start                     # the game in Electron
```

- `tests/e2e/mods.mjs`, `mods2.mjs` and `mods2online.mjs` need a Blockhaven-Mods checkout.
  `BLOCKHAVEN_MODS_REPO=<mods>/repository node tests/e2e/mods.mjs` checks that the published
  Haven Unbound files (made for mod API 1.x) are refused and the game still starts.
  `BLOCKHAVEN_MODS=<mods>/mods node tests/e2e/mods2.mjs` tests the 3.x sources in single-player
  (about 210 checks, well over 10 minutes; `MODS2_ONLY=brassworks,base` runs only those sections),
  and `BLOCKHAVEN_MODS=<mods>/mods node tests/e2e/mods2online.mjs` all 16 on a server with three
  players. `run.mjs` runs both when `BLOCKHAVEN_MODS` is set. A mod keeps its data in the world
  (`engine.modData`), not in browser storage.
- Lighting: `tests/unit/light.test.mjs` (how sky light spreads) and `tests/e2e/light.mjs` (held light, block
  sounds rendered offline).
- Multiplayer: `tests/e2e/multiplayer.mjs` (three games in one browser on a server in the test
  process) and, by hand, `xvfb-run -a node tests/e2e/invite-friends.electron.mjs` (the desktop app's
  Invite friends; `run.mjs` skips `*.electron.mjs`) and `xvfb-run -a node tests/e2e/join-from-launcher.electron.mjs`
  (started by the launcher into a server that refuses it). Run a server by hand:
  `node src/server/main.mjs --world <folder> [--port 47474] [--flat] [--no-upnp] [--no-announce]`.
  Bring a world in or out: `node src/server/worldtool.mjs import|export --from <..> --to <new folder>
  [--player <name>]` (prints one line of JSON).
- Ruins: `tests/unit/ruins.test.mjs` (placing, loot, every chest reachable on foot), `tests/e2e/ruins.mjs`
  (alone, then two players on a server). `node tools/ruin-shots.mjs --out <folder> [--kinds hall,well]
  [--views out,in] [--seed 7]` photographs them in the real game, about 10 s a picture.
- Mod API (2.0): `tests/e2e/modapi.mjs` covers what 1.3 brought, `modapi14.mjs` what 1.4 added, both
  in single-player; `modsonline.mjs` a two-sided mod on a server with two players (test mods in
  `tests/mods/`; `api20` is the two-sided one). Unit tests: `tests/unit/modding*.test.mjs`
  (`modding-sides`, `-players`, `-world`, `-net` for 2.0).

## Pitfalls

- Run one browser-like process at a time (Chromium e2e or Electron). Two at once run a cloud
  container out of memory. Don't run `npm test` during an e2e run either.
- In a cloud session run e2e files one by one, or the full run in the background; a single call
  times out at 10 minutes.
- Never `assert.deepEqual` large typed arrays (chunk data); it hangs. Compare lengths and a hash
  or loop.
- Under a headless Linux container Electron needs `xvfb-run` and `--no-sandbox`.
- Client code (`main.js`, `ui.js`, `src/client/`) must not write game state; send an engine action instead.
  `tests/unit/boundary.test.mjs` checks (a deliberate exception carries `// boundary: <why>`).
- `engine.rules` (PvP, keep inventory, mob spawning, day and weather cycles) and `engine.mayBuild`
  are set only by a server's host; single-player plays with their defaults (inventory kept on death).
- On a server the game's world is a mirror: it never ticks the rules (no fluids, growth, spawning or
  item physics in the page). Everything arrives from the server; only the player's own walking is
  done locally and checked by the server.
- On the owner's Windows machine, e2e screenshots show the 3D view black (Chromium 159 with
  SwiftShader); checks that read pixels only mean something in a Linux cloud container.

## Layout

- `src/engine/`: the game's rules (the multiplayer server engine). `Engine` owns the world,
  creatures, weather, time and every player's state (`PlayerState`); it changes only through
  `engine.act(playerId, action)` and `engine.tick(dt)`, and reports to each player as events
  (`events.js`). It uses no window and runs in Node. `main.js`, `ui.js` and `src/client/` are the
  player's game: they read state, send actions and play events.
- `src/net/` (Node and page): the protocol, the encrypted channel and keys (`secure.js`), invites.
  `src/server/` (Node only): `main.mjs` (the server process), `host.js` (players, what each is sent,
  invites, `server.json`), `settings.js` (a server's settings, cleaned and kept in `server.json`;
  every default is how Invite friends behaves), `commands.js` (admin commands), `folder.js` (world
  folders), `ways.js` (addresses, UPnP, wifi announcements), `worldtool.mjs`, `about.js` (the same
  port answers `GET /about`, signed, and `GET /mods/<id>` for the launcher). `control` in `main.mjs`
  is what the Server app sends a running server (status, command, settings, save, invite); a new
  setting needs a default in `settings.js`, a line in `Host.applySettings` and a control test. `src/client/`: `remote.js` (`RemoteEngine`, the engine's
  surface over a connection), `players.js`, `chat.js`, `multiplayer.js` (the title's Multiplayer
  screen), `invite-friends.js`. `src/save/format3.js`: a world as a folder. `desktop/hosting.js` runs
  Invite friends' server in a utility process.
- `src/modding.js`: the mod API (currently 2.0; a mod made for 1.x is refused with the reason). A
  mod's script runs on a server side (the engine's rules, every player as a handle) and a client side
  (a player's own game); single-player runs both in the page, server first, sharing registrations.
  `connectServer`/`connectClient`/`connectNet` wire the sides; `src/net/mods.js` decides whether a
  player's mods match a server's. Its public docs live in Minecraft-2-Modding-Support
  (`docs/api.md`); change both together, and add the feature to that repository's examples.
- `src/ruins/`: ruins (2.7). `plan.js` decides where they stand from the seed alone, never from loaded
  chunks, so one can span several and every player's game agrees; `surface.js` draws the kinds on a
  `Kit` (`kit.js`, front to the north); `loot.js` fills a chest when it is first touched
  (`World.dataAt`); `guard.js` keeps ruins away from what was changed in worlds from before 2.7
  (`save.ruins`, saved once and sent to players in `welcome`). `ground.js` must give the same ground
  as `gen.js` Pass 1: change both together. The small `tower` and `well` features stand only in old worlds.
- `src/gen.js`, `terrain.js`, `biomes.js`, `features.js`: world generation. `blocks.js`, `items.js`,
  `recipes.js`, `content.js`: content tables. `world.js`, `sections.js`, `mesher.js`, `workers.js`:
  chunks and meshing.
- `releases/`: the version list the launcher reads from `main`. Written by CI; see `releases/README.md`.
- `docs/superpowers/specs` and `plans`: the 2.5 design and its seven section plans.
- `docs/handoff.md`: the cross-repository picture.

## Publishing

Merging a change to `version` in `package.json` into `main` publishes that version to players: the
Desktop builds workflow builds all platforms, creates the GitHub release and tag `v<version>`, and
commits `releases/`. The merged pull request's title becomes the changelog players see, so title
version-bump pull requests for players. Versions with `-snapshot.N` are snapshots; a plain version
is a release and is offered to every player as an update. Don't bump the version unless asked.

## The whole project

This repository is one of six. The shared picture (how they fit, where things stand, what is
parked, decisions made and why) is in the game repository: [docs/handoff.md](https://github.com/Will-Is-Awesome/Minecraft-2/blob/main/docs/handoff.md).
Read it when a task touches more than this repository.

## Working with the owner

- Open a pull request only when asked. Never create releases or tags by hand unless asked.
- Don't watch or subscribe to pull requests; the owner reports problems.
- Merging to `main` can publish to players (see "Publishing" above). Say so before asking for a merge.
- When you settle something the owner didn't decide, list it in your final message as a ruling,
  with what it costs if wrong, and list what you did not verify.
- All art, names and content are original. Never recreate a specific existing game's content.
- No AI model names in commits, code or docs.

## Keep this file current

This file and `docs/handoff.md` in the game repository are how the next session learns the
project. In the same pull request as your work, update this file when commands, layout, publishing
steps or pitfalls here change, and update the handoff's "Where things stand", "Parked" and
"Decisions" sections when a version ships, something is parked or picked up, or a decision is made.
Keep both short: state facts that will still be true next month, link to docs for detail, and
delete what stopped being true.

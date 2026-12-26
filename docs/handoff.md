# Blockhaven project handoff

The cross-repository picture for anyone (person or AI session) picking this project up. Written on
2026-12-08 at the end of a long working thread, so that nothing has to be explained again.

**How to use this.** Each repository has a `CLAUDE.md` at its root, which Claude Code loads by
itself at the start of a session on that repository. Those files hold what is specific to one
repository: commands, layout, pitfalls, how it publishes. This document holds what is shared:
how the repositories fit, where things stand, what is parked, and the decisions already made.
Read this first, then the `CLAUDE.md` of the repository you are working in.

**Keep it current.** Update "Where things stand", "Parked" and "Decisions" in the same pull request
as the work that changes them, and the repository's `CLAUDE.md` when its commands, layout,
publishing steps or pitfalls change. Add a dated line rather than a story; delete what is no longer
true. If a new repository joins, give it a `CLAUDE.md` and a row below.

## The repositories

All under `github.com/Will-Is-Awesome`.

| Repository | What it is | Reaches players when |
| --- | --- | --- |
| `Minecraft-2` | The game, Block Haven. Browser ES modules in Electron. Implements the mod API. | `version` in `package.json` changes on `main` |
| `Minecraft-2-Launcher` | Installs game versions, manages installations, mods and modpacks, starts the game. | `version` in `package.json` changes on `main` |
| `Minecraft-2-Modding-Support` | `bhmod` CLI, schemas, templates, examples, public mod docs. | Docs are read from `main` |
| `Blockhaven-Mods` | The 16 Haven Unbound mods and their catalog (`repository/`). | `repository/` changes on `main` |
| `Blockhaven-Modpacks` | The Haven Unbound pack and its catalog. | `repository/` changes on `main` |
| `Blockhaven-Multiplayer-Server` | The Server app (on its branch `claude/project-thread-0kpgr7`; `main` is still the README). | `version` in `package.json` changes on `main` (the first merge releases 0.1.0) |

How they connect:

- The launcher reads the game's version list from `Minecraft-2/releases/` on `main`, and the mod
  and pack catalogs from `repository/index.json` on `main` of the mods and modpacks repositories.
  Formats: the launcher's `docs/`, and `docs/content-index.md` in modding support.
- The launcher starts the game following `docs/launch-contract.md` (launcher), handing it the
  installation's enabled mods.
- A mod says which game it fits with `gameVersions` and `modApi` in `blockhaven.mod.json`. The
  launcher uses that to pick mod versions per installation.
- A mod API change spans three repositories: implement in the game (`src/modding.js`, tests in
  `tests/e2e/modapi.mjs`), document in modding support (docs, schemas, validation, example), then
  use in the mods.
- The mods are tested from the game repository (`tests/e2e/mods.mjs`, `mods2.mjs`).

## Where things stand (2026-12-26)

| Thing | Version | Notes |
| --- | --- | --- |
| Game, in work | 2.7 | Ruins and underground structures. See "Ruins" below. No version bump yet. |
| Game, latest release | 2.6.0 | Multiplayer and mod API 2.0. See "Multiplayer" below. |
| Game, last without multiplayer | 2.5.3 | Look and feel: sky light reaches mountain pockets, held light sources, lower block sounds. |
| Game, before that | 2.5.2 | Fixes only: closed doors and trapdoors block light; items on slabs and closed trapdoors drawn lit. |
| Game, earlier | 2.5.1 | Mod API 1.4 only, no new content. Design `docs/superpowers/specs/2026-12-09-mod-api-1.4-design.md`, plan beside the 2.5 plans. |
| Game, earlier still | 2.5.0 | Mod API 1.3. All seven sections of the 2.5 design. Same game files as 2.5.0-snapshot.7. |
| Game, previous release | 2.4.0 | Mod API 1.2. Its worlds do not open in 2.5 and stay playable in 2.4. |
| Launcher | 0.9.0 | Servers page: joins a friend's server with its game version and mods. 0.8.0 offers mod updates, 0.7.0 matches mod versions to the game version. |
| Server app | 0.1.0 | First release. Makes and runs servers (Blockhaven-Multiplayer-Server). |
| Mods | 1.0.0 (game 2.4.0), 2.0.0 (game `>=2.5.0-snapshot.7`, API `^1.3.0`), 2.1.x (game `>=2.5.1`, API `^1.4.0`), 3.0.0 (game `>=2.6.0-snapshot.1`, API `^2.0.0`) | All published. 2.1.x is 12 mods (four at 2.1.1); the other 4 stay 2.0.0 there. 3.0.0 is all 16 |
| Haven Unbound pack | 1.0.0, 2.0.0, 2.1.0, 2.1.1 and 3.0.0 | All published. 2.1.x serves game 2.5.1 to 2.5.x, 3.0.0 serves 2.6 and newer |

Game 2.5 was designed in one document (`docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`)
and built in seven sections, one snapshot each: engine, world generation, blocks/items/ores,
crafting and smelting, armor/farming/doors/buckets, achievements, mod API 1.3. The plans are in
`docs/superpowers/plans/`.

The mods 2.0 and launcher 0.7 design is in Blockhaven-Mods:
`docs/superpowers/specs/2026-12-08-mods-2.0-and-launcher-version-matching-design.md`, with an
inventory of every mod against game 2.5 beside it. Plans are in each repository's
`docs/superpowers/plans/`.

Game 2.5.2 is a fix update (the owner wants small 2.5.x fix updates and new content in 2.6). Mods
2.1.1 (deepvein_ores, brassworks, runic_arcana, hearthside_kitchen) and pack 2.1.1 went out with it
and fix four mod quirks.

2.5.0 was released on the owner's word before anyone had played snapshot 7, the 2.0.0 mods or
launcher 0.7.0 on real hardware. Expect fixes from play: a game fix is 2.5.2, a mod fix is 2.1.1
(or 2.0.1 if game 2.5.0 needs it too; published versions never change).

The mods 2.1 plan (each mod on mod API 1.4) is `docs/superpowers/plans/2026-12-09-haven-unbound-2.1.md`
in Blockhaven-Mods; `docs/api-gaps.md` there lists the gaps 1.4 closed and the ones still open.
The launcher re-matches mods only when an installation's game version changes, so players already
on 2.5.1 press "Match mods to this version" once to get 2.1.0.

### Multiplayer (game 2.6.0)

Released on 2026-12-22 on the owner's word, after the owner played a Windows test build: game 2.6.0,
launcher 0.9.0, Server app 0.1.0, mods and pack 3.0.0, published together (no snapshot went out
first). Join codes through a relay (step 7 of the design) are still to come.

Design approved by the owner on 2026-12-12: `docs/superpowers/specs/2026-12-12-multiplayer-design.md`
(server engine, network play, invites, ways in, mod API 2.0, Haven Unbound 3.0, Server app, launcher
Servers section). Built in steps, one plan each. Step 1, the engine split (plan `docs/superpowers/plans/2026-12-12-multiplayer-1-engine-split.md`):
the rules live in `src/engine/` and single-player plays through them, with nothing a player sees
changed. Step 2, network play (plan
`docs/superpowers/plans/2026-12-13-multiplayer-2-network-play.md`): desktop worlds are folders (format
3), a hosted world runs in its own Node process (`src/server/main.mjs`), games join with one-time
invites over an encrypted WebSocket, with chat, a player list, names over heads, admin commands, the
Multiplayer screen, the ways in (home wifi, Tailscale, the router via UPnP) and Invite friends in the
pause menu. Online play needs the same game version. Step 3, mod API 2.0 (plan `docs/superpowers/plans/2026-12-14-multiplayer-3-mod-api-2.md`): a mod's script runs on
a server side and a client side, players are handles, `api.net` carries messages between the sides,
mod data and the id table live in the world, a server checks players' mods and sends its ids, and
Invite friends runs the host's mods. Game 2.6 refuses 1.x mods with the reason, so it
needs Haven Unbound 3.0 (step 4): all 16 mods are 3.0.0 on mod API 2.0
(what a mod does for a player is done for that player; machines and waystones are the world's; the
minimap is a client mod), and the pack is 3.0.0. `tests/e2e/mods2online.mjs` plays the pack with three players on a server. The authors' guide is
Modding-Support's `docs/moving-to-2.0.md`. Step 5 is three pieces. 5A (plan
`docs/superpowers/plans/2026-12-15-multiplayer-5a-server-control.md`): the server keeps its settings
in `server.json` (`src/server/settings.js`), the world has rules a server sets (PvP, keep inventory,
mob spawning, day and weather cycles, spawn protection), the server process answers a control
channel (`control` in `src/server/main.mjs`: status, command, settings, save, invite) and
`src/server/worldtool.mjs` brings worlds in and out. 5B (Blockhaven-Multiplayer-Server) is the Server app: an Electron app that makes, runs and
looks after servers, each a launcher installation in the app's own folder, with ways in, invites,
players, settings, mods, worlds in and out, backups, a tray icon and its own updates. 5C (the game and the launcher): a server answers `GET /about` on its port (what it
runs, signed with its key) and `GET /mods/<id>` (its mod files); the launcher's Servers page takes
an invite, asks the server what it runs, keeps a hidden installation per server with exactly its
game version and mods (asking once before taking a mod that is the host's own file), and starts the
game with `--launcher-dir` and `--server-*` so it joins by itself. The launcher and the game share
`<launcher folder>/servers.json` and one identity key. A game refused for its version or mods
leaves `join-request.json` and quits; the launcher starts it again in the server's setup. New content moves to 2.7.
Known after step 2: the server makes new chunks on its main thread, so when many players explore new
ground at once about 1 tick in 20 takes ~50 ms (`tests/perf/server-load.mjs`); moving generation off
that thread is open. The server trusts players' movement more than a public server should (height,
walls between steps, fall damage); fine for friends-only servers.

**Ruins (2.7).** Design `docs/superpowers/specs/2026-12-22-ruins-design.md`, in three steps, each ending
with in-game pictures for the owner. Step 1 (2026-12-26, on `claude/project-thread-4dsd7u`): seven surface
ruins with loot, Lamplighter blocks. To come: step 2, underground structures, lighting the cold lamps and
the Keeper; step 3, journals, maps, cores, the Great Vault, achievements and loot for mods (API 2.1).

## Parked

- **Join codes** (multiplayer step 7): joining by a short code through a relay.
- **Snapshot versions of mods.** The launcher can pick them; `tools/check.mjs` and the `^3.0.0` ranges
  in Blockhaven-Mods and the pack would have to accept them first.

## Decisions already made

These were settled; don't reopen them without a reason.

**By the owner**

- Multiplayer (2026-12-12): one engine runs the world for everyone; the Server app and an in-game
  "Invite friends" both run it. Invites always needed; per-launcher keys, no accounts. Haven
  Unbound works online on day one (mod API 2.0, 1.x mods don't run on 2.6). Multiplayer is 2.6.0.
- Ruins and underground structures lead 2.7 (2026-12-22); design approved 2026-12-26. The owner wants
  pictures of every structure when it is ready.

- Mods for 2.5 build on the game's own content: anything the game has is dropped from the mods, and
  they keep or add only what the game lacks.
- The launcher must know which mod versions fit which game versions and use the right ones.
- Old mod and pack versions stay published so older game versions keep working.
- Fixes and small changes go out in 2.5.x updates (2.5.2 next); new content waits for 2.6 (2026-12-09).
- 2.5.3 is a look-and-feel polish (2026-12-09): sky light fixed so mountain pockets are not black
  (the light queue lost cells once it grew), gentler half-shade, a held block that gives off light
  lights the player's surroundings as far as the same block placed, and lower block sounds with a
  distinct texture per material. Pictures and sound clips Connor approved: project files `polish-2.5.3/`.
- Mod API 1.4 ships as game 2.5.1: API only, no new content (2026-12-09). It adds block memory and
  mod storage blocks on top of the 13 gaps.
- While a mod is missing, what its storage blocks hold and their memory are kept in the save and
  come back with the mod (2026-12-09).
- Mods 2.1 (2026-12-09): the campfire stays instant (no furnace screen); Brassworks machines and the
  Timberwright crate hold items behind the game's chest screen.

**Rulings made during the work, reported to the owner, not objected to**

Mods 2.0.0:
- 16 achievements (the design said about 20).
- Skyglass Shard replaced by earlier materials in the lift, waystone, return scroll, sea lamp and
  bronze builder's wand recipes; the architect's wand and wand of blinking keep it.
- Zinc ore at y 115-195 (tier 3), deep zinc at y 12-44. Lumina ore at y 8-36 (tier 2).
- Fully Fitted is earned by crafting a full armor set (the API cannot see worn armor). 2.1.0: by
  wearing a full set of one metal in Survival.
- Silver gear may equal skyglass on a single number but never exceeds it. Hoes do damage 1, like
  the game's.
- Wild berry bushes are ripe crop blocks on grass in forest biomes. 2.1.0: the crop's wild form;
  bushes already in old worlds stay the old kind.
- The harvester replants at the seed stage for free. The drill stops at water, at Brassworks
  machines and at any mod block that is not an ore. 2.1.0: a replant takes one seed from the
  harvest when it holds one, for mod crops too; the drill stops at water, unbreakable blocks and any
  `interactive` block, is fuelled only by hand (never from its slots), and takes stackable furnace
  fuels worth at least 8 blocks (4 seconds of burning a block): not lava buckets, logs or planks.
- The builder's wand fills only empty cells, never a cell the player overlaps, and won't copy
  waystones, campfires, altars or machines. Lifts stay copyable. 2.1.0: it places as the player
  does (over flowers, not crops), copies pillars lying the same way, and leaves the click to any
  `interactive` block.
- Tree felling stops at 256 logs and 1024 leaves. Vein mining respects tool tier.
- Cartographer HUD draws through the page's `document` (2.0.0 only). 2.1.0 uses a 192 x 224 HUD
  panel and a mod key; as a panel cannot be resized, M switches close view, wide view and hidden.
- An installation moved back from 2.5.1 to 2.5.0 gets the 2.0.0 mods again: machines keep working,
  but what Brassworks machines and crates hold is lost (2.0.0 has no storage blocks).
- 2.1.0 version numbers: 2.1.0, not 3.0.0, because no block or item was removed. Deep zinc keeps
  its own band (y 12-44) as the deep form of a second zinc row.

Mod API 1.4 (2026-12-09):
- A mod whose `modApi` is below 1.4 gets exactly what 2.5.0 gave it: 1.4 fields ignored, `pillar`
  refused, and blocks a script places or breaks with events never reach it.
- Block memory holds up to 4096 characters of JSON and is lost when the block becomes any other
  block, even another of the same mod. One HUD panel per mod, 16-256 pixels a side; 16 keys per mod;
  a mod key whose default the game or an earlier mod uses starts unbound.

Launcher 0.7.0:
- Mods installed from a file are never touched. A pack version that would overwrite one is skipped
  with an explanation.
- The game-update prompt plans mod changes without downloading. Background "replace" updates defer
  mod changes to the next launch, which asks first.
- Editing an installation's version applies the mod plan before saving the version, so a failure
  leaves the old version with the old mods.

- Haven Unbound 3.0 (multiplayer step 4, 2026-12-15, rulings to be confirmed by the owner): what a
  mod keeps for one player is kept under that player's name (`last:Ada`); a world from before
  multiplayer hands its single list to its maker (the first to use it) and it is theirs from then on.
  Machines and waystones are everyone's; a harvester's achievement goes to who placed it. Sleeping
  and the daybreak rune change the time for everyone.
- Server rules (multiplayer step 5A, 2026-12-15, rulings to be confirmed by the owner): on a server a
  death drops what the player carried and wore where they died, unless the server keeps inventories
  (single-player still keeps them, as always); the drops vanish after 5 minutes like any dropped
  item. PvP is off unless the server turns it on. Spawn protection lets only the host and admins
  build near the spawn; chests, doors and mods' machines still work there.
- The server numbers each time it puts a player somewhere (`pos.n`); the game's moves name the last
  one it heard of (`move.at`) and older ones are dropped, so a teleport is never undone by movement
  on its way. Both ends must have this (the same game version is required to join anyway).

## Known and left as is

Small things found in review and deliberately not fixed. Fix them if they come up in play.

- Mods: fixed in 2.1.1 (Brass Tacks from uncrafting, old wild bushes popping, the harvester
  skipping pumpkins, no wand flowers without Verdant Wilds). "A tree's last log is free when the axe
  breaks" was a 2.0.0 quirk: from 2.1.0 the game wears the axe, and the hit that breaks it still fells
  that log, as when the player breaks a block. Brass Tacks is not earned by a craft of exactly 36
  brass ingots (could be four blocks taken apart); the next alloying earns it.
- Game: coloured glass is not see-through (needs a translucent pass; 2.6 material); from inside a
  cave longer than 128 blocks its far end is not drawn (a speed trade-off). Ladders let light through.
- Launcher: newer pack zips are downloaded while planning; the catalog can be up to 10 minutes old
  at launch; a disk-write failure midway through applying a plan is not rolled back; a recorded
  "catalog" origin is trusted without re-checking the file; one failing catalog source makes the
  whole plan offline.
- Mod API 1.4: "Reset keys" in Controls also forgets the key choices of mods not loaded at the
  time.
- `edges.mjs`: the two "rebuilds no other section" checks failed now and then on the owner's Windows
  machine. From 2.5.2 they count only rebuilds near the corner; not yet re-run on Windows.
- `shapes.mjs` and other e2e checks with wall-clock waits flake now and then in the cloud too (seen:
  "walking forward up five stairs rises by 5"); a re-run passes.
- One e2e check (eating food in `mods2.mjs`) failed once and never again after its wait was changed
  from wall-clock to game time.

## Not verified anywhere yet

- Play on real hardware; Windows and macOS builds of the game and launcher beyond CI building them.
- The packaged launcher against real GitHub downloads, and its self-update, for 0.7.0.
- Changing an installation's folder and game version in the same edit.
- Modding-Support's `npm run test:game` stops at the title screen on game 2.6 (it presses a Play
  button from game 2.2's title and injects a 2.2 save); the script needs rewriting. The 16 mods and
  the game's own test mods cover the API meanwhile.

## How the owner likes to work

- Plain outcomes first; they test by playing and report back. They are not reading code.
- Larger work goes: design conversation, a written design they approve, a plan, then building with
  an independent review before it is called done. Small fixes just get done.
- Pull requests only when asked; no releases, tags or version bumps unless asked; no watching pull
  requests.
- The final message of a piece of work lists the rulings made, what each costs if wrong, and what
  was not verified.
- Say plainly when merging something will publish it to players.
- Everything is original: no content, names or art from a specific existing game.

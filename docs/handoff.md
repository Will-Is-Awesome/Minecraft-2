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
| `Blockhaven-Multiplayer-Server` | Empty so far (README only). | - |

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

## Where things stand (2026-12-08)

| Thing | Version | Notes |
| --- | --- | --- |
| Game, latest release | 2.4.0 | Mod API 1.2 |
| Game, latest snapshot | 2.5.0-snapshot.7 | Mod API 1.3. All seven sections of the 2.5 design are built. |
| Launcher | 0.7.0 | Released. Matches mod versions to the game version. |
| Mods | 1.0.0 (game 2.4.0) and 2.0.0 (game `>=2.5.0-snapshot.7`, API `^1.3.0`) | Both published |
| Haven Unbound pack | 1.0.0 and 2.0.0 | Both published |

Game 2.5 was designed in one document (`docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`)
and built in seven sections, one snapshot each: engine, world generation, blocks/items/ores,
crafting and smelting, armor/farming/doors/buckets, achievements, mod API 1.3. The plans are in
`docs/superpowers/plans/`.

The mods 2.0 and launcher 0.7 design is in Blockhaven-Mods:
`docs/superpowers/specs/2026-12-08-mods-2.0-and-launcher-version-matching-design.md`, with an
inventory of every mod against game 2.5 beside it. Plans are in each repository's
`docs/superpowers/plans/`.

Waiting on the owner: playing the 2.0.0 mods, snapshot 7 and launcher 0.7.0 on real hardware.
Expect fixes from that; mod fixes need 2.0.1 (published versions never change).

## Parked

- **The 2.5.0 release.** Not authorised. It is a version bump in the game, and it is offered to
  every player as an update, so only on the owner's word. When it happens, check whether the mods'
  `gameVersions` (`>=2.5.0-snapshot.7`) and docs that say "snapshot" need a pass.
- **Blockhaven-Multiplayer-Server.** The repository exists and is empty. What to build there has
  not been discussed; start with a design conversation.
- **Mod API 1.4.** `docs/api-gaps.md` in Blockhaven-Mods lists 13 things the 2.0.0 mods wanted and
  could not do (no way to see worn armor, no HUD drawing or key input, no wild crops, no mod
  furnace, script block changes send no events, and more), each with its workaround. It is the
  natural input for the next API version.

## Decisions already made

These were settled; don't reopen them without a reason.

**By the owner**

- Mods for 2.5 build on the game's own content: anything the game has is dropped from the mods, and
  they keep or add only what the game lacks.
- The launcher must know which mod versions fit which game versions and use the right ones.
- Old mod and pack versions stay published so older game versions keep working.

**Rulings made during the work, reported to the owner, not objected to**

Mods 2.0.0:
- 16 achievements (the design said about 20).
- Skyglass Shard replaced by earlier materials in the lift, waystone, return scroll, sea lamp and
  bronze builder's wand recipes; the architect's wand and wand of blinking keep it.
- Zinc ore at y 115-195 (tier 3), deep zinc at y 12-44. Lumina ore at y 8-36 (tier 2).
- Fully Fitted is earned by crafting a full armor set (the API cannot see worn armor).
- Silver gear may equal skyglass on a single number but never exceeds it. Hoes do damage 1, like
  the game's.
- Wild berry bushes are ripe crop blocks on grass in forest biomes.
- The harvester replants at the seed stage for free. The drill stops at water, at Brassworks
  machines and at any mod block that is not an ore.
- The builder's wand fills only empty cells, never a cell the player overlaps, and won't copy
  waystones, campfires, altars or machines. Lifts stay copyable.
- Tree felling stops at 256 logs and 1024 leaves. Vein mining respects tool tier.
- Cartographer HUD draws through the page's `document`, the one place a mod steps outside the API.

Launcher 0.7.0:
- Mods installed from a file are never touched. A pack version that would overwrite one is skipped
  with an explanation.
- The game-update prompt plans mod changes without downloading. Background "replace" updates defer
  mod changes to the next launch, which asks first.
- Editing an installation's version applies the mod plan before saving the version, so a failure
  leaves the old version with the old mods.

## Known and left as is

Small things found in review and deliberately not fixed. Fix them if they come up in play.

- Mods: Brass Tacks is also earned by uncrafting a brass block; wild bushes pop when a neighbouring
  block changes; the harvester skips pumpkins; the growth wand makes no flowers without Verdant
  Wilds; a tree's last log is free when the axe breaks.
- Launcher: newer pack zips are downloaded while planning; the catalog can be up to 10 minutes old
  at launch; a disk-write failure midway through applying a plan is not rolled back; a recorded
  "catalog" origin is trusted without re-checking the file; one failing catalog source makes the
  whole plan offline.
- One e2e check (eating food in `mods2.mjs`) failed once and never again after its wait was changed
  from wall-clock to game time.

## Not verified anywhere yet

- Play on real hardware; Windows and macOS builds of the game and launcher beyond CI building them.
- The packaged launcher against real GitHub downloads, and its self-update, for 0.7.0.
- Changing an installation's folder and game version in the same edit.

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

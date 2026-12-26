# Ruins step 1: surface ruins

**Goal:** seven kinds of ruin with loot chests stand on the surface of new and existing worlds.

**Spec:** `docs/superpowers/specs/2026-12-22-ruins-design.md`. Steps 2 (underground, cold lamps, the
Keeper) and 3 (the trail, achievements, mod API for loot) get their own plans.

**Architecture:** a ruin is planned whole from the seed, settings and terrain sampler alone, never
from loaded chunks, so any chunk can ask which ruins touch it and write only its own cells. The
order chunks load in therefore cannot matter, and a player's game (which generates the world itself
from the server's seed) gets the same ruins as the server.

## Constraints

- Generation stays exact arithmetic (no trig, exp, log, pow) and deterministic per seed and settings.
- New block ids and tiles go at the end. Player edits are never overwritten.
- Existing worlds: no ruin within 4 chunks of a chunk edited before the world first opened in 2.7;
  that list is saved and never grows. Small towers and wells stay where they were in those worlds.
- `structures: false` (and Flat) has no ruins. Loot on a server is shared.
- No version bump; no mod API change in this step.

## Files

- `src/ruins/ground.js`: `Ground(seed, settings, terrain)`, `.at(x, z)`: the exact ground height
  before caves, for any column.
- `src/ruins/kit.js`: `Kit`, the canvas a ruin is drawn on (local cells, one of four turns, chests).
- `src/ruins/surface.js`: `SURFACE`, the table of the seven kinds and their builders.
- `src/ruins/plan.js`: `RuinPlan`, `.touching(cx, cz)`, `.chestAt(x, y, z)`, `.nearest(kind, x, z)`.
- `src/ruins/loot.js`: `LOOT` (levels 1-5) and `rollLoot(level, rnd)`.
- `src/ruins/guard.js`: `ruinsOf(save)`: what a save says about ruins, worked out for older ones.
- Changed: `gen.js` (shared detail noise), `world.js` (placing, claims, loot on first touch),
  `features.js` (towers and wells only in older worlds), `blocks.js`, `textures.js`, `recipes.js`,
  `engine.js`, `format3.js`, `server/host.js`, `client/remote.js`.
- `tools/ruin-shots.mjs`: pictures of every kind in the real game.

## Tasks

- [x] 1. Ground: `Ground.at` equals `generateColumn(...).surf` with caves off, over several seeds and
      world types.
- [x] 2. Lamplighter blocks: bricks (slab, stairs), worn bricks, carved niche, paving, dark metal, old lamp.
- [x] 3. Kit and plan: turns, clears, determinism, no two ruins overlap, spacing measured.
- [x] 4. World: a ruin is the same in three chunk orders; edits survive; trees stay out; walls stand on ground.
- [x] 5. Loot: a chest fills once on first opening, drops its loot if broken unopened, never refills
      after a save and load.
- [x] 6. Existing worlds: the guard is derived once, saved in both formats and sent to players.
- [x] 7. The seven builders, each checked for a reachable chest, and looked at in the game.
- [x] 8. End to end: alone and with two players on a server. Review. Docs.

## Review focus

- A chest broken by something other than a player's hand (lava, a mod) still gives its loot.
- A world saved by 2.6 with a base beside an old tower keeps the tower.
- A ruin on a cave mouth or a cliff edge does not float.
- A player joining a server sees the server's ruins, in an old world too.
- Loot never names an item that does not exist, and a worn tool never has 0 left.

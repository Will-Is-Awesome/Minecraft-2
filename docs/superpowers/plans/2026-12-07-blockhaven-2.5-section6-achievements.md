# Blockhaven 2.5 Section 6: Achievements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 50 achievements in six groups, earned per world in Survival, with a toast and a sound, an Achievements screen in the pause menu (key J) and on the title screen, and one record for the whole installation that survives deleting a world; ship as `2.5.0-snapshot.6`.

**Architecture:** The achievement list and all unlock rules are plain data and one `Tracker` class in `src/achievements.js` (no DOM, runs under Node). `src/main.js` hands the tracker small events at the places where things already happen (a block broken, a stack crafted, a mob killed), so nothing is polled except the player's own position once a second. The tracker's state is one optional save field. The installation record is a second small module (`src/achievement-record.js`) over a text store: a file through the desktop preload, or localStorage. Both screens draw the same rows from one pure function.

**Tech Stack:** Browser ES modules, no bundler; Node's test runner for `tests/unit`; Playwright for `tests/e2e`; Electron main and preload scripts in `desktop/` (CommonJS).

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 6: achievements (snapshot 6)".

## Global Constraints

- Block and item ids are append-only. This section adds no blocks, items, tiles or recipes; no existing id, key or tile changes.
- No build step, no new dependencies: plain ES modules that load in the browser and in Node tests.
- Saves are the seed plus the player's changed blocks. The new save field (`achievements`) is optional when reading; worlds from snapshots 1–5 open. `worlds.FORMAT` stays 2.
- `MOD_API_VERSION` stays `'1.2.0'` and the `api` object handed to mods gains nothing. All 16 mods load: `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` passes.
- The launcher (0.5.0, 0.6.0) starts the game with no launcher change: new desktop code lives in the game's own `desktop/` files only.
- Nothing per frame may scan loaded chunks. Achievement triggers come from events; the only per-frame work is adding the distance moved to a counter.
- Budgets hold: `tests/e2e/workers.mjs` worst chunk work under 50 ms in one task; memory under 600 MB extrapolated at render distance 32; one draw call per chunk (two with water).
- Names and wording are Blockhaven's own. Do not reuse another game's achievement names. Any art is drawn by code (CSS or `src/textures.js`); no image files.
- Tests: never `assert.deepEqual` large typed arrays (compare with `Buffer.equals`); only one browser can run at a time in this container, so run e2e files one after another and never run `npm test` during an e2e run. Screenshots only under `BLOCKHAVEN_SHOTS`.
- Commits: imperative subject, no model names in code or commit messages beyond the trailer the dispatch gives. Commit as soon as the suites pass.
- UI text is plain and short. The exact strings in this plan are used verbatim.

## Review Focus

1. **A record that cannot be read or written.** `achievements.json` missing, empty, not JSON, JSON of the wrong shape, or the disk or browser storage full. Expected: the title screen and the world still open, achievements still unlock and are saved with the world, the bad file is kept aside and not silently destroyed, and the record fills in again from the worlds as they are opened. Pinned in Task 3.
2. **Several unlocks at the same moment, or with a screen open.** Opening an older world with a full inventory, or crafting at a table. Expected: every toast is shown, one after another, above the inventory and the pause menu; none is lost and the sounds do not pile up. Pinned in Task 4.
3. **Creative.** Flying 10,000 blocks, taking items from the palette, placing 1,000 blocks, then switching to Survival. Expected: nothing unlocked and no counter moved while in Creative; what was earned before is kept. Pinned in Task 4 (the tracker has no notion of game mode; `main.js` gates every event).
4. **The same achievement in two worlds, and worlds that go away.** Earned in world A, then in world B; A renamed; A deleted. Expected: the record keeps A's name as it was then and the first date, B shows it as earned in B, and deleting A removes nothing. Pinned in Task 3.
5. **A save whose `achievements` field is not what this snapshot wrote.** Ids from a mod that is no longer loaded or from a later version, counters that are negative or text, `earned` as an array. Expected: the world opens, what is known is kept, unknown ids are written back untouched but not listed or counted. Pinned in Task 2.

## Decisions

Choices the spec leaves open, decided here. Each is also marked "Decision:" in its task.

- 50 achievements: 7 Getting Started, 10 Mining and Smelting, 10 Exploring, 8 Building, 8 Farming and Cooking, 7 Survival; 3 are hidden. Reason: the spec says about 50 in six groups, a few hidden.
- No achievement API for mods in this snapshot. The list has a `mod` field, `registerAchievement(def, modId)` and `removeModAchievements(modId)` exist inside the game, the screens list a mod's achievements only while it is loaded, and the record keeps ids it does not know. `api.achievements` (register and grant) is section 7. Reason: `MOD_API_VERSION` must stay `1.2.0`, and section 7 then only has to expose what is already built and tested.
- "Item obtained" means the item is in the player's inventory or armor slots while in Survival. Things carried over from Creative, or held in a world from snapshots 1–5, count the next time the inventory changes (and at once when an older world is first opened). Reason: an older survival world should not have to find its iron pickaxe again, and the game cannot tell how a carried item was got.
- "Item smelted" counts when the player takes the result out of a furnace, not when the furnace finishes. Reason: furnaces run with nobody there.
- "Crop harvested" is breaking the ripe stage of Wheat, Carrot, Potato, Tomato or Flax by hand. Pumpkins are counted through Pumpkin Pie. Reason: a grown pumpkin is the same block as a wild one.
- "Mob defeated" counts kills by the player's own hits only. Reason: a Hollow that dies another way was not defeated.
- Distance is horizontal movement of any kind in Survival; a single jump of more than 3 blocks in one frame (a mod's teleport, a respawn) is not counted.
- Depth marks scale with a Custom sea level (as ore depths do); height marks are a fixed number of blocks above sea level, capped at y 480.
- Biomes and underground biomes are checked once a second at the player's position only.
- The record stores the world's name at the moment of first earning; renaming or deleting the world later does not change it. It is merged with what is stored on every write (earliest date wins), so two browser tabs do not lose each other's entries.
- When a world is opened, anything it has earned that the record lacks is added to the record. Reason: a lost or damaged record heals itself.
- A record file that is not valid JSON is renamed `achievements.bad.json` before a new one is written.
- The desktop file logic is a small Node module (`desktop/achievements-file.js`) so it can be unit tested without Electron.
- In a world, the Achievements screen is a panel of the pause menu, so the game is paused while it is open. J opens it from play and J again returns to play; Back returns to the pause menu.
- The new key action defaults to J. If a player's saved bindings already use J for something else, Achievements starts as "Not bound" instead of making a clash.
- Toasts appear at the top centre, above every screen, for 3 s each (1.2 s while more are waiting), each with the sound.
- Rows show a badge drawn in CSS, coloured by group, not an item icon. Reason: the title screen has no texture atlas loaded.
- Hidden achievements show as `???` until earned in this world, or (on the title screen, and for the "earned elsewhere" tag) in any world.
- Mod achievements are listed after the six groups under the heading `Mods`.
- The total ("23 of 50") counts the achievements listed now: the game's 50 plus those of loaded mods.
- The hoe fix (carried fix 5) keeps the game's own list of plants a hoe clears exactly as it is and adds: any replaceable, non-fluid cross-shaped block registered by a mod. Reason: mods cannot register saplings or crops in API 1.2, and the snapshot 5 choice that mushrooms, shrubs and reeds stop the hoe stays.
- The climb fix (carried fix 1): the player climbs only while the column under the centre of the body holds the ladder (or an open trapdoor straight above one).

---

### Task 1: Fixes carried from the snapshot 5 review

**Files:**
- Modify: `src/player.js` (`inClimbable`, the sneak branch on a ladder), `src/recipes.js` (`fuelReturn`), `src/farming.js` (`tillsThrough`), `src/main.js` (bucket press, `window.game.useBlocked`)
- Test: `tests/unit/climbing.test.mjs`, `tests/unit/recipes.test.mjs`, `tests/unit/blockdata.test.mjs`, `tests/unit/farming.test.mjs`, `tests/e2e/buckets.mjs`

**Interfaces:**
- Consumes: `Body.move` in `src/physics.js` (sets `onGround` only when a downward move is stopped: line 165), `isKnownItem` in `src/items.js`, `REPLACEABLE`, `isFluid`, `refreshBlockTables` in `src/blocks.js`; a mod block's def has `mod: <mod id>`.
- Produces:
  - `Player.inClimbable()`: true only when a cell in the column `(floor(pos.x), floor(pos.z))`, from the feet to the top of the body, holds a block with `climb`, or an open trapdoor whose cell below has `climb`.
  - On a ladder, sneaking gives vertical speed `-CLIMB_SPEED` when `onGround` was true after the last move, else `0`.
  - `fuelReturn(id) → item id | null`: null also when the item's `returns` is not a known item.
  - `tillsThrough(id) → boolean` in `src/farming.js`: `TILL_THROUGH.has(id)`, or the def has `mod`, `shape === 'cross'`, is replaceable and is not a fluid. `tillAt` uses it. `TILL_THROUGH` is unchanged.
  - `main.js`: a right-click press with a bucket sets `mouse.useBlocked = useBucket()`. `window.game.useBlocked` (getter) reads `mouse.useBlocked`, for tests.

Each fix was checked against the code as it is: (1) `inClimbable` walks every cell the body's box overlaps; (2) `v[1] = 0` while sneaking makes `dy = 0`, so `move` leaves `onGround` false and the sneak edge guard (which needs `onGround`) is skipped; (3) `fuelReturn` returns `ITEMS[id]?.returns ?? null` with no check; (4) the press handler sets `useBlocked = true` whatever `useBucket()` returns (nothing visible changes in the unmodded game, since a bucket neither places nor is eaten; the test reads the flag); (5) `TILL_THROUGH` is a fixed set of the game's own ids.

- [ ] **Step 1: Write the failing unit tests**:
  - `climbing.test.mjs`:
    - `a body beside a ladder does not climb`: wall and five ladders as `wallWithLadder(w, 8, 5)`; a player at `[6.8, Y, Z + 0.5]` (the body reaches 0.1 into the ladder's cell, the centre is in the next cell) holds jump for 2 s: `onLadder` is false on every step and the feet never rise above `Y + 1.3`.
    - `sneaking on the floor of a ladder cell stays on the ground`: a player standing in the ladder's cell holds sneak for 0.5 s: after the first step `onGround` is true on every step and the feet stay at `Y`.
    - `sneaking does not walk off an edge inside a ladder cell`: the ladder's cell is at the edge of a 3-deep pit (dig the cells south of it); the player sneaks south for 2 s and is still over the floor block (`pos[2] < Z + 1.3`, feet at `Y`). (The tighter climb zone alone may make this one pass; the test before it pins the sneak change by itself.)
    - `sneaking half way up still holds still`: after climbing 2 blocks, 1 s of sneak moves the feet less than 0.01.
    - The existing tests (five-block climb, 3 blocks a second, slide down unhurt, the roof hatch both ways, the chunk border) pass unchanged.
  - `recipes.test.mjs`: `a fuel's container must be a real item`: with `ITEMS[I.LAVA_BUCKET].returns` set to `99999` (restored in `finally`), `fuelReturn(I.LAVA_BUCKET) === null`; unchanged, it is `I.BUCKET`.
  - `blockdata.test.mjs`: with the same change, a furnace with 1 Raw Iron and 1 Lava Bucket lights, the fuel slot is `null` afterwards and never holds id `99999`.
  - `farming.test.mjs`: `a hoe clears a mod's plant`: put `{ ...BLOCKS[B.TALL_GRASS], name: 'Mod Grass', mod: 'test' }` at block id 200 and a solid mod cube (`{ ...BLOCKS[B.STONE], mod: 'test' }`) at 201, `refreshBlockTables()` (both restored in `finally`); `tillAt` under the first returns true, the plant is gone and `onBlockBroken` was called once with 200; under the cube returns false. The existing test `a hoe tills through tall grass, flowers and wild crops only` passes unchanged.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail (the body floats up the ladder; `onGround` false; `99999`; the mod plant stops the hoe).
- [ ] **Step 3: Implement** the four source changes above.
- [ ] **Step 4: Extend `tests/e2e/buckets.mjs`**: holding an empty Iron Bucket and aiming at stone, `rightDown()` → `window.game.useBlocked === false`; aiming at a water source → `true`; `rightUp()` → `false`. Run it against the code before the `main.js` change to see the first check fail, then make the change.
- [ ] **Step 5: Run** `npm test`, `node tests/e2e/buckets.mjs`, `node tests/e2e/doors.mjs`, `node tests/e2e/farming.mjs` — expected: all pass.
- [ ] **Step 6: Commit** — `Fix five things found in the snapshot 5 review`.

---

### Task 2: The achievement list and the tracker

**Files:**
- Create: `src/achievements.js`
- Test: `tests/unit/achievements.test.mjs` (new)

**Interfaces:**
- Consumes: `B`, `BLOCKS` in `src/blocks.js`; `I`, `ITEMS`, `isKnownItem` in `src/items.js`; `WOODS`, `STONES`, `COLOURS`, `CROPS`, `SMELTING`, `ARMOR_SETS`, `TOOL_TYPES`, `toolKey`, `armorKey` in `src/content.js`; `BIOME_KEYS` in `src/biomes.js`. No DOM, no `window`.
- Produces (all exported from `src/achievements.js`):
  - `GROUPS`: `[['start', 'Getting Started'], ['mining', 'Mining and Smelting'], ['exploring', 'Exploring'], ['building', 'Building'], ['farming', 'Farming and Cooking'], ['survival', 'Survival']]`.
  - `UNDER_KEYS = ['crystal_caverns', 'mossy_hollows', 'ember_depths']` (by `UNDER` id minus 1).
  - `ACHIEVEMENTS`: the rows of the table below, in table order, each `{ id, group, name, hint, hidden?, on, ...rule }`, frozen. Mod rows are appended after them with `mod: <mod id>` and `group: 'mods'`.
  - `registerAchievement(def, modId) → id`: adds `{ id: '<modId>:<def.key>', name, hint, hidden, mod: modId, group: 'mods', on: 'grant' }`; `key` must match `/^[a-z][a-z0-9_]{0,63}$/`, `name` and `hint` must be non-empty text (name at most 40 characters, hint at most 80), and the id must be new; otherwise it throws. `removeModAchievements(modId)` removes that mod's rows. Neither is reachable from the mod `api` in this snapshot.
  - `class Tracker`:
    - `constructor(saved)`: `saved` is `save.achievements` or anything else. Reads `saved.earned` (`{ id: time in ms }`, kept when the time is a finite number above 0) and `saved.progress` (`{ id: number | string[] }`). Entries for ids not in `ACHIEVEMENTS` are kept as they are and written back by `serialize()`. Anything of the wrong type is dropped.
    - `earned: Map<id, ms>`; `has(id) → boolean`.
    - `handle(type, data, now = Date.now()) → string[]`: feeds one event and returns the ids earned by it, in list order (the same empty array when none). Only rows not yet earned whose `on === type` are looked at (keep them in a `Map` by type, built once and trimmed as rows are earned).
    - `grant(id, now = Date.now()) → boolean`: earns a listed achievement directly (for mods in section 7, and tests).
    - `serialize() → { earned: { id: ms }, progress: { id: number | string[] } }`: `progress` holds only unearned rows that have any.
  - `viewRows(record, tracker) → { earned: number, total: number, groups: [{ title, rows: [{ id, name, text, state: 'earned' | 'locked' | 'hidden', tag: string, mod: string | null }] }] }`: what both screens draw. `record` is `{ id: { world, at } }` (Task 3); `tracker` is the world's, or `null` on the title screen.
    - Title screen (`tracker` null): a row is `earned` when the record has it, with text `Earned in <world> · <date>`; else `locked` with its hint, or `hidden` (name `???`, text `Hidden until earned`) when the row is hidden.
    - In a world: `earned` when the tracker has it, with text `Earned · <date>`; else `locked` with its hint and `tag: 'earned elsewhere'` when the record has it; a hidden row that neither has is `hidden`.
    - `<date>` is `new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })`.
    - Groups are the six in order, then `Mods` when any mod row is listed. `total` is the number of rows listed, `earned` those in state `earned`.

**Events and rules.** `handle(type, data)` takes these, and a row's rule fields mean:

| `on` | `data` | Rule fields |
| --- | --- | --- |
| `item` | item or block id now held | `ids`: earned when the id is one of them. `all`: earned when every id in `all` has been held (progress: the ids so far). |
| `place`, `break`, `craft`, `smelt` | `{ id, count = 1, y }` | `ids` (only these count; absent: every id counts), `n` (default 1: the total count needed; progress: the count so far), `all` (every id once), `top: true` (`place` only: `data.y === data.top`). |
| `harvest` | crop key (`'WHEAT'`) | `n`, or `all` (crop keys). |
| `armor` | the four worn ids, `null` for an empty slot | `pieces: n` (at least n worn); `set: 'any'` or a set key (four pieces of one set); `mixed: true` (four pieces of four different sets). No progress. |
| `biome`, `under` | key | `n`: that many different keys (progress: the keys so far). |
| `y` | `{ y, sea }` | `frac`: `y <= sea * frac`. `above`: `y >= Math.min(sea + above, 480)`. |
| `island` | none | earned on the first event. |
| `kill` | mob type (`'buck'`, `'hollow'`) | `type`, `n`. |
| `distance` | blocks moved, a number | `n` (progress: the total). An event that is not a finite number in `0..3` is ignored. |
| `grant` | — | never earned by an event, only by `grant(id)`. |

**The list.** "H" marks hidden rows. Ids written as groups mean: *logs* `WOODS` logs; *stone tools* the five `toolKey(type, stone)` items; *torches* `B.TORCH` and every wall torch; *ingots* the outputs of `SMELTING`; *Emberforged tools* the five `toolKey(type, ember)` items; *doors* every block with `door`; *ladders* every block with `climb`; *stained glass* `GLASS_<colour>` for `COLOURS`; *stone bricks* `<KEY>_BRICKS` for `STONES`; *hoes* every `HOE_` item; *first stages* `<block>_0` for `CROPS`; *field crops* the five crop keys with a `ripe` drop.

| id | Group | Name | Hint | `on` and rule | |
| --- | --- | --- | --- | --- | --- |
| `first_timber` | start | First Timber | Break a log. | `break`, ids *logs* | |
| `place_to_work` | start | A Place to Work | Craft a Crafting Table. | `craft`, ids `B.CRAFTING_TABLE` | |
| `tool_in_hand` | start | Tool in Hand | Craft a Wooden Pickaxe. | `craft`, ids `I.PICK_WOOD` | |
| `harder_edge` | start | Harder Edge | Craft any stone tool. | `craft`, ids *stone tools* | |
| `small_flame` | start | Small Flame | Place a torch. | `place`, ids *torches* | |
| `first_fire` | start | First Fire | Craft a Furnace. | `craft`, ids `B.FURNACE` | |
| `somewhere_to_keep_it` | start | Somewhere to Keep It | Craft a Chest. | `craft`, ids `B.CHEST` | |
| `black_seam` | mining | Black Seam | Get some Coal. | `item`, ids `I.COAL` | |
| `out_of_the_fire` | mining | Out of the Fire | Take an ingot out of a furnace. | `smelt`, ids *ingots* | |
| `alloyed` | mining | Alloyed | Make a Bronze Ingot. | `item`, ids `I.BRONZE_INGOT` | |
| `iron_resolve` | mining | Iron Resolve | Craft an Iron Pickaxe. | `craft`, ids `I.PICK_IRON` | |
| `three_colours` | mining | Three Colours | Find a Ruby, a Sapphire and a Topaz. | `item`, all `I.RUBY`, `I.SAPPHIRE`, `I.TOPAZ` | |
| `shard_of_sky` | mining | Shard of Sky | Find a Skyglass Shard. | `item`, ids `I.SHARD` | |
| `heart_of_the_depths` | mining | Heart of the Depths | Take an Embersteel Ingot out of a furnace. | `smelt`, ids `I.EMBERSTEEL_INGOT` | |
| `emberforged` | mining | Emberforged | Craft any Emberforged tool. | `craft`, ids *Emberforged tools* | |
| `furnace_keeper` | mining | Furnace Keeper | Take 100 smelted items out of furnaces. | `smelt`, n 100 | |
| `thousand_strikes` | mining | A Thousand Strikes | Break 1,000 blocks. | `break`, n 1000 | |
| `stretch_your_legs` | exploring | Stretch Your Legs | Travel 1,000 blocks. | `distance`, n 1000 | |
| `far_afield` | exploring | Far Afield | Travel 10,000 blocks. | `distance`, n 10000 | |
| `change_of_scenery` | exploring | Change of Scenery | Visit 5 biomes. | `biome`, n 5 | |
| `well_travelled` | exploring | Well Travelled | Visit 15 biomes. | `biome`, n 15 | |
| `every_horizon` | exploring | Every Horizon | Visit all 31 biomes. | `biome`, n `BIOME_KEYS.length` | |
| `below_the_roots` | exploring | Below the Roots | Stand half way down to bedrock. | `y`, frac 0.5 | |
| `rock_bottom` | exploring | Rock Bottom | Stand at the bottom of the world. | `y`, frac 0.04 | |
| `thin_air` | exploring | Thin Air | Stand 128 blocks above sea level. | `y`, above 128 | |
| `the_three_deeps` | exploring | The Three Deeps | Enter Crystal Caverns, Mossy Hollows and Ember Depths. | `under`, n 3 | |
| `feet_on_a_cloud` | exploring | Feet on a Cloud | Stand on a sky island. | `island` | H |
| `stone_on_stone` | building | Stone on Stone | Place 100 blocks. | `place`, n 100 | |
| `raised_by_hand` | building | Raised by Hand | Place 1,000 blocks. | `place`, n 1000 | |
| `knock_first` | building | Knock First | Place a door. | `place`, ids *doors* | |
| `rung_by_rung` | building | Rung by Rung | Place a ladder. | `place`, ids *ladders* | |
| `coloured_light` | building | Coloured Light | Craft any stained glass. | `craft`, ids *stained glass* | |
| `dressed_stone` | building | Dressed Stone | Craft any stone bricks. | `craft`, ids *stone bricks* | |
| `lamplighter` | building | Lamplighter | Craft a Copper or Silver Lantern. | `craft`, ids `B.LANTERN_COPPER`, `B.LANTERN_SILVER` | |
| `ceiling_of_the_world` | building | Ceiling of the World | Place a block at the top of the world. | `place`, top | H |
| `turned_earth` | farming | Turned Earth | Craft a hoe. | `craft`, ids *hoes* | |
| `seed_in_the_ground` | farming | Seed in the Ground | Plant a crop on farmland. | `place`, ids *first stages* | |
| `first_harvest` | farming | First Harvest | Harvest a ripe crop. | `harvest`, n 1 | |
| `full_barn` | farming | Full Barn | Harvest 100 ripe crops. | `harvest`, n 100 | |
| `five_fields` | farming | Five Fields | Harvest Wheat, Carrot, Potato, Tomato and Flax. | `harvest`, all *field crops* | |
| `daily_loaf` | farming | Daily Loaf | Craft Bread. | `craft`, ids `I.BREAD` | |
| `hot_meal` | farming | Hot Meal | Take cooked food out of a furnace. | `smelt`, ids `I.MEAT_COOKED`, `I.BAKED_POTATO`, `I.ROASTED_CARROT` | |
| `harvest_supper` | farming | Harvest Supper | Craft Tomato Soup and Pumpkin Pie. | `craft`, all `I.TOMATO_SOUP`, `I.PUMPKIN_PIE` | |
| `venison_tonight` | survival | Venison Tonight | Defeat a Bramblebuck. | `kill`, type `buck`, n 1 | |
| `stand_your_ground` | survival | Stand Your Ground | Defeat a Hollow. | `kill`, type `hollow`, n 1 | |
| `night_watch` | survival | Night Watch | Defeat 25 Hollows. | `kill`, type `hollow`, n 25 | |
| `second_skin` | survival | Second Skin | Wear a piece of armor. | `armor`, pieces 1 | |
| `head_to_toe` | survival | Head to Toe | Wear a full set of one kind of armor. | `armor`, set `any` | |
| `walking_furnace` | survival | Walking Furnace | Wear a full Emberforged set. | `armor`, set `EMBER` | |
| `patchwork_knight` | survival | Patchwork Knight | Wear four pieces from four different sets. | `armor`, mixed | H |

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/achievements.test.mjs`:
  - `the list`: 50 rows; per group 7, 10, 10, 8, 8, 7; ids and names unique; ids match `/^[a-z][a-z0-9_]*$/`; exactly `feet_on_a_cloud`, `ceiling_of_the_world` and `patchwork_knight` are hidden; every name is at most 40 characters and every hint at most 80 and ends with a full stop.
  - `every rule can be met`: each `craft` id is the output of a `RECIPES` row; each `smelt` id an output of `SMELTS`; each `item` id passes `isKnownItem`; each `place` and `break` id is a registered block; `kill` types are in `MOB_TYPES`; `harvest` keys are `CROPS` keys with `ripe`; `set` keys are in `ARMOR_SETS`; `n` for biomes is at most `BIOME_KEYS.length`.
  - `one event earns one achievement once`: `handle('break', { id: B.LOG })` returns `['first_timber']`; the same again returns `[]` (and the two empty results are the same array object).
  - `counts`: 99 `place` events earn nothing, the 100th returns `['stone_on_stone']`; a `place` with `count: 5` adds 5; `thousand_strikes` after 1000 `break` events of mixed ids.
  - `all-of rules`: Ruby then Topaz earn nothing, Sapphire earns `three_colours`; the same id twice does not count twice; `harvest_supper`, `five_fields` and `the_three_deeps` likewise.
  - `armor`: `[I.HELMET_LEATHER, null, null, null]` earns `second_skin` only; four iron pieces earn `head_to_toe`; four Emberforged pieces earn `head_to_toe` and `walking_furnace` in list order; leather, copper, bronze and iron pieces together earn `patchwork_knight` and not `head_to_toe`; a pickaxe id in a slot counts as nothing.
  - `height and depth`: with `sea: 192`, `y: 96` earns `below_the_roots` and `y: 97` does not; `y: 7.6` earns `rock_bottom`; `y: 320` earns `thin_air` and 319 does not; with `sea: 64`, `y: 32` earns `below_the_roots`; with `sea: 320`, `thin_air` needs `y >= 448`.
  - `distance ignores jumps`: 1000 events of `1` earn `stretch_your_legs`; events of `5000`, `-1`, `NaN` and `'9'` add nothing.
  - `kills`: 24 hollow kills and one buck kill earn `stand_your_ground` and `venison_tonight`; the 25th hollow earns `night_watch`.
  - `progress survives a save`: after 60 `place` events, `new Tracker(JSON.parse(JSON.stringify(t.serialize())))` needs 40 more; earned ids and their times are the same; `serialize().progress` has no entry for an earned row.
  - `a damaged save field` (Review Focus 5): `new Tracker(x)` for `undefined`, `null`, `'x'`, `[]`, `{ earned: [] }`, `{ earned: { first_timber: 'yes', small_flame: -5 } }` and `{ progress: { stone_on_stone: -3, far_afield: 'far', five_fields: 7 } }` earns nothing and does not throw; `{ earned: { 'gone_mod:thing': 123, from_later: 5 }, progress: { 'gone_mod:thing': 4 } }` round-trips those entries through `serialize()` unchanged while `viewRows` neither lists nor counts them.
  - `mod rows`: `registerAchievement({ key: 'deep', name: 'Deep', hint: 'Go deep.' }, 'testmod')` returns `'testmod:deep'`; `viewRows` gains a `Mods` group and `total` is 51; `grant('testmod:deep')` earns it; `removeModAchievements('testmod')` puts the total back to 50 and a tracker that earned it still serializes it; a bad key, an empty name, a 41-character name or a second registration of the same key throws.
  - `viewRows`: with an empty record and no tracker, 50 rows, `earned: 0`, three rows in state `hidden` named `???`; with a record entry `{ world: 'Home', at: 0 }` for `first_timber`, that row's text starts `Earned in Home · `; in a world whose tracker lacks it, the row is `locked` with `tag: 'earned elsewhere'`; a hidden row in the record but not in the tracker is `locked` with its real name and the tag; earned in the tracker, its text starts `Earned · `.
- [ ] **Step 2: Run** `npm test` — expected: FAIL, `src/achievements.js` not found.
- [ ] **Step 3: Implement** `src/achievements.js`.
- [ ] **Step 4: Run** `npm test` — expected: all pass.
- [ ] **Step 5: Commit** — `Fifty achievements and the rules that earn them`.

---

### Task 3: The record for the whole installation

**Files:**
- Create: `src/achievement-record.js`, `desktop/achievements-file.js`
- Modify: `desktop/main.js` (two IPC handlers), `desktop/preload.js` (`achievementsFile`)
- Test: `tests/unit/achievement-record.test.mjs` (new), `tests/unit/achievements-file.test.mjs` (new)

**Interfaces:**
- Consumes: `app.getPath('userData')` in `desktop/main.js` (the game's data folder; the launcher points it at `<game dir>/data`); `MAX_NAME` in `src/worlds.js`.
- Produces:
  - `desktop/achievements-file.js` (CommonJS, Node only): `FILE = 'achievements.json'`, `MAX_BYTES = 1048576`; `readAchievements(dir) → string | null` (null when missing, unreadable or larger than `MAX_BYTES`); `writeAchievements(dir, text) → null | string` (an error message): refuses text that is not a string or is over `MAX_BYTES`; makes `dir`; if the file there now is not valid JSON, renames it `achievements.bad.json` (replacing an older one); writes `achievements.json.tmp`, then renames it over the file.
  - IPC (synchronous, as the world files are): `blockhaven:achievements-read` → text or null; `blockhaven:achievements-write` (text) → null or the error message. Preload: `window.blockhavenHost.achievementsFile = { read(), write(text) }`.
  - `src/achievement-record.js`:
    - `RECORD_KEY = 'blockhaven-achievements-v1'`.
    - A store is `{ read() → string | null, write(text) → void (throws when it cannot) }`. `defaultStore()`: the host's `achievementsFile` when there is one (a write that returns a message throws it), else localStorage under `RECORD_KEY`.
    - Stored text: `{ "version": 1, "earned": { "<id>": { "world": "<name>", "at": <ms> } } }`.
    - `readRecord(store = defaultStore()) → { id: { world, at } }`: an empty object for missing, unparseable or wrongly shaped text; an entry is kept when `world` is a string (cut to `MAX_NAME`) and `at` is a finite number of at least 0. Never throws.
    - `noteEarned(entries, store = defaultStore()) → { record, ok }`: `entries` is `[{ id, world, at }]`. Reads the stored record, adds each id it lacks, and for an id it has keeps whichever entry has the earlier `at`; writes only when something changed. A failed write is caught, logged with `console.warn` once per session, and reported as `ok: false`; `record` is the merged one either way.

- Decision: the record is merged with what is stored on every write (earliest date wins).
- Decision: a record file that is not valid JSON is renamed `achievements.bad.json` before a new one is written.

- [ ] **Step 1: Write the failing unit tests**:
  - `achievements-file.test.mjs` (load the module with `createRequire`; a fresh folder under `os.tmpdir()` per test):
    - `read gives null for a missing file and the text for a written one`; `write makes the folder`; no `.tmp` file is left after a write.
    - `a file that is not JSON is kept aside` (Review Focus 1): write `{oops` straight to `achievements.json`, then `writeAchievements(dir, '{"version":1,"earned":{}}')`: `achievements.bad.json` holds `{oops` and the file holds the new text. A valid file is replaced with no `.bad` file made.
    - `bad input is refused`: a number, and a string of `MAX_BYTES + 1` characters, return a message and change nothing; a file over `MAX_BYTES` reads as null.
  - `achievement-record.test.mjs` (a memory store `{ text, read, write }`):
    - `an empty or damaged store reads as no achievements` (Review Focus 1): `null`, `''`, `'{oops'`, `'[]'`, `'{"earned":[]}'`, `'{"version":1,"earned":{"a":{"world":5,"at":1},"b":{"world":"W","at":"x"},"c":{"world":"W","at":7}}}'` → `{}` for the first five, only `c` for the last.
    - `the first world and date are kept` (Review Focus 4): `noteEarned([{ id: 'first_timber', world: 'A', at: 100 }])`, then the same id from world `'B'` at 200 → the record says `A`, 100, and the second call does not write (count the store's writes). An entry with an earlier `at` than the stored one replaces it.
    - `nothing is ever removed`: after noting three ids, `noteEarned([])` and a note for a fourth leave all four; there is no function that deletes an entry (the module exports only `RECORD_KEY`, `defaultStore`, `readRecord`, `noteEarned`).
    - `two writers do not lose each other's entries`: two stores' worth of notes made through the same memory store, interleaved, end with the union.
    - `a store that cannot be written` (Review Focus 1): `write` throws → `noteEarned` returns `ok: false` with the merged record and does not throw; `read` throwing gives `{}`.
    - `ids the game does not know are kept`: `'gone_mod:thing'` survives a read and a later write.
    - `a long world name is cut to 40 characters`.
- [ ] **Step 2: Run** `npm test` — expected: FAIL, modules not found.
- [ ] **Step 3: Implement** `desktop/achievements-file.js`, the two IPC handlers, the preload entry and `src/achievement-record.js`.
- [ ] **Step 4: Run** `npm test` — expected: all pass. Check `node -e "require('./desktop/achievements-file.js')"` loads without Electron.
- [ ] **Step 5: Commit** — `Keep one achievements record for the whole installation`.

---

### Task 4: Earning achievements in a world

**Files:**
- Modify: `src/main.js` (tracker, events, save field, record, `window.game.achievements`), `src/items.js` (`Inventory.onHeld`), `src/screens.js` (`CraftGrid.onCraft`, `furnaceSlots(f, onTake)`), `src/ui.js` (`crafted`, `smelted`, `changed` callbacks; `achievementToast`), `src/entities.js` (`onMobKilled`), `src/audio.js` (`achievement`), `src/modding.js` (rollback), `index.html`, `style.css`
- Test: `tests/unit/crafting.test.mjs`, `tests/unit/blockdata.test.mjs`, `tests/unit/entities.test.mjs`, `tests/unit/armor.test.mjs`, `tests/e2e/achievements.mjs` (new)

**Interfaces:**
- Consumes: `Tracker`, `ACHIEVEMENTS`, `UNDER_KEYS`, `removeModAchievements` (Task 2); `readRecord`, `noteEarned` (Task 3); `breakBlock`, `placeBlock`, `useBucket`, the frame loop's `prev` position, `writeSave`, `worlds.getWorld` in `src/main.js`; `world.biomeAt`, `world.terrain.under`, `world.terrain.sample(x, z).island` (`{ base, top }` or null), `world.sea`, `WH`.
- Produces:
  - `Inventory.onHeld: ((id) => void) | null`: called for an id whenever items of it go into the inventory (`addTo` when any went in, `useUp` for the item given back) and for every held stack and worn piece in `noteHeld()`. The constructor's own `noteHeld()` runs before any hook is set.
  - `CraftGrid.onCraft: ((stack) => void) | null`, called by `take()` with the output stack (so also once per set in `takeAll`).
  - `furnaceSlots(f, onTake = null)`: the output ref's `set(s)` calls `onTake(id, taken)` when the output's count went down, with the id it held and by how much.
  - `UI` game options gain `crafted(id, count)`, `smelted(id, count)` and `changed()`: `crafted` from both grids' `onCraft` and from each bulk craft in `RecipeBook.craft`; `smelted` from the furnace screen's output slot; `changed` at the end of `afterChange`.
  - `EntityManager.onMobKilled: ((type) => void) | null`, called by `killMob` only when the kill came through `hurtMob` (`killMob(m, byPlayer = false)`).
  - `audio.play('achievement')`: three rising triangle notes, 660, 880 and 1320 Hz, 0.1 s apart, 0.18 s each, volume 0.2, no random pitch. Not added to the mod API's sound list.
  - `ui.achievementToast(name)`: queues a toast in `#ach-toast` (`<div id="ach-toast" hidden><small>Achievement earned</small><b></b></div>`, fixed at the top centre, `z-index` above the inventory, the pause menu and `#cursor-item`). Each is shown for 3 s, or 1.2 s while more are waiting, and plays `achievement` when it appears. `ui.toastQueue` (the names waiting, for tests).
  - `main.js`:
    - `const tracker = new Tracker(save?.achievements)`; `save.achievements = tracker.serialize()` in `writeSave`.
    - `track(type, data)`: does nothing unless `player.mode === 'survival'`; otherwise, for each id from `tracker.handle(type, data)`: `ui.achievementToast(name)`, then one `noteEarned` call for them all with the world's current name and the earned time, then `writeSave()`.
    - Events sent: `break` in `breakBlock` (`{ id }`), and there also `harvest` (the crop's key) when the broken block's def has `crop` with `next === null` and its crop has a `ripe` drop in `CROPS`; `place` in `placeBlock` and for a poured bucket (`{ id, y, top: WH - 1 }`); `craft` from `crafted`; `smelt` from `smelted`; `item` from `inv.onHeld` and for a bucket filled into the held slot; `armor` (the four worn ids) from `changed` and after `player.onArmorBreak`; `kill` from `entities.onMobKilled`; `distance` each simulated frame with the horizontal distance moved; and once a second while simulating: `biome` (`BIOME_KEYS[world.biomeAt(x, z)]`), `under` (when `world.terrain.under(x, y, z)` is not 0: `UNDER_KEYS[u - 1]`), `y` (`{ y: player.pos[1], sea: world.sea }`, only while `player.onGround`), and `island` (only while `player.onGround` and the column's `island` exists with `player.pos[1] >= island.base`).
    - On load: for every id the tracker has earned that `readRecord()` lacks, one `noteEarned` with the world's name and the saved time. Then, when the save exists, has no `achievements` field and the mode is Survival: `inv.noteHeld()` and one `armor` event (an older world's carried items count).
    - `window.game.achievements = { tracker, track, record: () => readRecord() }`.
  - `src/modding.js` `rollback(modId)` also calls `removeModAchievements(modId)`.

- Decision: "item obtained" is "is in the inventory or armor slots while in Survival" (see Decisions).
- Decision: smelting counts on taking the output; harvest is a ripe field crop broken by hand; kills are the player's own.
- Decision: an unlock saves the world at once, so a crash cannot leave the record ahead of the world by more than the toast.

- [ ] **Step 1: Write the failing unit tests**:
  - `crafting.test.mjs`: `onCraft` is called once with the output stack by `take()`, three times by a `takeAll` that crafts three sets, and not at all when the grid matches nothing; `onHeld` is called with the id by `inv.add` when something went in and not when nothing fitted, by `useUp` with the Bowl, and by `noteHeld()` for each held and worn id.
  - `blockdata.test.mjs`: with `furnaceSlots(f, onTake)`, `clickSlot` on the output holding 5 ingots calls `onTake(I.IRON_INGOT, 5)`; a right-click taking half calls it with 3; putting nothing in (the slot is take-only) calls nothing.
  - `entities.test.mjs`: `hurtMob` that brings a mob to 0 calls `onMobKilled('hollow')` once; `killMob(m)` on its own does not.
  - `armor.test.mjs`: no change in behaviour; add `noteHeld calls onHeld for worn pieces`.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** the hooks in `items.js`, `screens.js`, `ui.js`, `entities.js`, the sound, the toast element and its style, and the `modding.js` line.
- [ ] **Step 4: Wire `main.js`** as listed above.
- [ ] **Step 5: Write `tests/e2e/achievements.mjs`** (a fresh survival world; `ids = () => [...game.achievements.tracker.earned.keys()]`):
  - Break a log with `game.breakBlock` → `first_timber` earned; `#ach-toast` is visible and its `<b>` reads `First Timber`; `audio.play` was called with `achievement` (wrap it as `doors.mjs` wraps `door`); `game.achievements.record().first_timber.world` is the world's name.
  - Craft a Crafting Table from the book in the inventory screen → `place_to_work`, and the toast is drawn above the inventory (`document.elementFromPoint` at the toast's centre is inside `#ach-toast`).
  - `several at once` (Review Focus 2): one `page.evaluate` that sends six different earning events → `ui.toastQueue.length + 1 === 6` straight after; after 9 s the queue is empty, the toast is hidden, all six are earned, and `achievement` was played six times.
  - `Creative earns nothing` (Review Focus 3): switch to Creative with the Game tab's button; place a torch, break a log, give and hold a Ruby (`inv.add` then an inventory click), send 400 frames of movement by teleporting 2 blocks at a time, put an Iron Helmet in `inv.armor[0]` (Creative shows no armor slots) → `ids()` and `tracker.serialize().progress` are unchanged. Switch back to Survival → still unchanged, and what was earned before is still earned; one inventory click then earns `second_skin` (the helmet is worn in Survival now).
  - Smelt: put Raw Iron and Coal in a furnace, advance 9 s with `world.tickFurnaces`, nothing earned; take the ingot → `out_of_the_fire`.
  - Harvest: ripe wheat broken → `first_harvest`; `WHEAT_CROP_1` broken → nothing; farmland trampled under ripe wheat → nothing.
  - Kill: `entities.hurtMob` on a spawned Bramblebuck until it dies → `venison_tonight`; a Hollow removed with `entities.killMob` → nothing.
  - Position: teleport onto the ground at `y <= 96` in a dug shaft, wait 1.2 s → `below_the_roots`; the same height while not on the ground (falling) earns nothing.
  - Save and reload: the same ids are earned, `stone_on_stone` progress is kept, no toast is shown on load.
  - `the record heals` (Review Focus 1): clear `localStorage['blockhaven-achievements-v1']`, reload the world → the record holds every id the world has earned, with this world's name. Set it to `'{oops'` and reload → the same, and no error is logged. With `Storage.prototype.setItem` made to throw for that key, an unlock still shows its toast and is in `tracker.earned`, one warning is logged and no error.
  - `an older world` : a save object as snapshot 5 wrote it (no `achievements`; inventory holding Coal and an Iron Pickaxe; an iron helmet worn), built the way `farming.mjs` builds its snapshot 4 save → opens with no errors and earns `black_seam` and `second_skin` on load (and not `iron_resolve`, which needs crafting).
  - No errors logged in any run.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/achievements.mjs`, `node tests/e2e/crafting.mjs`, `node tests/e2e/containers.mjs`, `node tests/e2e/armor.mjs`; with `BLOCKHAVEN_SHOTS` set, take a screenshot of a toast over the world and one over the inventory and look at them.
- [ ] **Step 7: Commit** — `Earn achievements in Survival, with a toast and a sound`.

---

### Task 5: The Achievements screens and the J key

**Files:**
- Create: `src/achievements-ui.js`
- Modify: `src/settings.js` (`KEY_ACTIONS`, `clean`), `src/main.js` (pause-menu panel, key, controls list), `src/title.js` (button and panel), `index.html`, `style.css`
- Test: `tests/unit/settings.test.mjs` (new), `tests/e2e/achievements.mjs`, `tests/e2e/smoke.mjs`

**Interfaces:**
- Consumes: `viewRows`, `GROUPS` (Task 2); `readRecord` (Task 3); `window.game.achievements.tracker` (Task 4); `showPanel`, `bound`, `lock`, the `pointerlockchange` handler and `renderControlsHelp` in `src/main.js`; `PANELS` and `show` in `src/title.js`; `loadedMods`.
- Produces:
  - `src/achievements-ui.js`: `renderAchievements(root, { record, tracker = null })` fills `root` with: a count line (`<p class="ach-count">`) reading `23 of 50` on the title screen and `12 of 50 in this world` in a world; then per group an `<h3>` and a list of rows `<div class="ach-row earned|locked|hidden" data-id="…">` holding a badge (`<i class="ach-badge g-<group>">`, drawn in CSS: a filled lozenge when earned, an outline when locked, a `?` when hidden), the name, the text, and `<span class="ach-tag">earned elsewhere</span>` when the row has a tag. Text goes in with `textContent` only (world names are the player's own text).
  - `KEY_ACTIONS` gains `['achievements', 'Achievements', 'KeyJ']` after `inventory`. `clean` for `keys`: an action the stored value does not have gets its default, unless another stored action already uses that key, in which case it gets `''` (shown as `Not bound`).
  - `index.html`: in `#main-panel`, `<button id="open-achievements" class="secondary">Achievements</button>` between Settings and Save and quit; a third pause panel `<div class="panel achievements" id="ach-panel" hidden><h2>Achievements</h2><div id="ach-screen"></div><button class="secondary back">Back</button></div>`. On the title screen, `<button id="t-achievements" class="secondary">Achievements</button>` between Singleplayer and Settings, and a panel `id="t-ach"` with `<h2>Achievements</h2>`, `<div id="t-ach-screen">` and a Back button with `data-back="t-main"`.
  - `main.js`: `showPanel` knows `ach-panel`. The button renders the screen (this world's tracker and a fresh `readRecord()`) and shows the panel. While playing, the `achievements` key renders it, shows the panel and leaves pointer lock (the pause menu then opens on that panel). While the panel is shown, the same key calls `lock()` (back to play) and Escape or Back shows the main panel. The key does nothing in the inventory, on the death screen, or while a key binding is being captured in Settings. `renderControlsHelp` gains `[k('achievements'), 'achievements']` after the inventory row.
  - `title.js`: `PANELS` gains `t-ach`; the button renders with `tracker: null` and shows it.

- Decision: J opens the panel and J again resumes; the game is paused meanwhile.
- Decision: a clash with a saved binding leaves Achievements not bound.

- [ ] **Step 1: Write the failing unit test** `tests/unit/settings.test.mjs`: `clean` of the `keys` setting with `{}` gives `achievements: 'KeyJ'`; with `{ drop: 'KeyJ' }` gives `drop: 'KeyJ'` and `achievements: ''`; with `{ achievements: 'KeyK' }` keeps `KeyK`; every other default is unchanged; `keyLabel('')` is `Not bound`.
- [ ] **Step 2: Run** `npm test` — expected: FAIL (`achievements` is undefined).
- [ ] **Step 3: Implement** `settings.js`, `src/achievements-ui.js`, the markup and styles, and the `main.js` and `title.js` wiring.
- [ ] **Step 4: Extend `tests/e2e/achievements.mjs`**:
  - In a world with `first_timber` earned: press `KeyJ` while playing → `#ach-panel` is visible, `game.state === 'menu'`, the count line reads `1 of 50 in this world`, there are six `<h3>` in the order of `GROUPS` and 50 rows; the `first_timber` row has class `earned` and text starting `Earned · `; the `small_flame` row is `locked` and shows `Place a torch.`; the three hidden rows show `???` and `Hidden until earned`. Press `KeyJ` again → the panel is hidden and the game is playing (where pointer lock is available; otherwise check `lock` was asked for, as the inventory tests do).
  - Pause menu: the Achievements button opens the same panel; Back returns to the main panel; opening Settings and capturing a new key for Achievements with J pressed does not open the panel.
  - `earned elsewhere` (Review Focus 4): with a record entry for `small_flame` from world `Other` put in storage before the page loads, the in-world row is `locked` with the tag `earned elsewhere`; a hidden row in the record shows its real name with the tag.
  - Title screen (`startGame({ query: '', title: true })` with the record seeded with 2 entries, one of them `gone_mod:thing`): the Achievements button is between Singleplayer and Settings; the panel's count reads `1 of 50`; the earned row reads `Earned in Other · ` and a date; Back returns to the title.
  - `deleting a world keeps the record` (Review Focus 4): create a world from the title screen, earn `first_timber`, save and quit, rename nothing, delete the world from the world list → the title's Achievements panel still reads `Earned in <that name>`.
  - A world name of `<b>x</b>` in the record is shown as text (`#t-ach-screen b` matches nothing but the markup's own).
- [ ] **Step 5: Update `tests/e2e/smoke.mjs`** where it lists the title or pause buttons or the key actions, if it does.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/achievements.mjs`, `node tests/e2e/smoke.mjs`, `node tests/e2e/storage.mjs`; with `BLOCKHAVEN_SHOTS` set, take screenshots of the in-world panel and the title panel at UI scale 100% and 150% and look at them: rows do not overflow the panel, the list scrolls, earned, locked and hidden rows are told apart at a glance.
- [ ] **Step 7: Commit** — `Achievements screens in the pause menu and on the title screen`.

---

### Task 6: Play-through, mods, and 2.5.0-snapshot.6

**Files:**
- Modify: `README.md`, `package.json`, `package-lock.json` (both version entries), whatever tuning the play-through calls for (rule numbers and hints in `src/achievements.js`)
- Test: `tests/e2e/mods.mjs` (extend), `tests/e2e/achievements.mjs` (extend)

**Interfaces:**
- Consumes: everything above.
- Produces: version `2.5.0-snapshot.6`; README paragraph; owner screenshots.

- [ ] **Step 1: Scripted survival play-through** (a scratch script, not committed), using real key presses and clicks on the canvas and the screens (teleporting, setting the time and speeding growth with `world.randomTicks` are allowed; `tracker.grant` and `track` are not): punch a tree, craft planks, a table, a wooden then a stone pickaxe, torches, a furnace and a chest; mine coal, smelt copper and tin into bronze; craft a hoe, plant and harvest wheat, bake Bread; kill a Bramblebuck, wear a leather piece; place a door and a ladder; walk through at least five biomes; go down a shaft below y 96; climb to y 320 if the seed has ground that high. Expected at the end: all seven Getting Started, and at least two from each other group, each with its toast seen in a screenshot. Record where it stalls or an achievement cannot be earned as its hint says (in particular whether any terrain reaches `thin_air`'s y 320 and whether a sky island is found; if Standard worlds have no ground at 320 within 2,000 blocks of spawn on three seeds, lower `above` to the highest value that all three reach and change the hint to match). Fix what stalls; report what was changed and why.
- [ ] **Step 2: Mods.** `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` — expected: 16 of 16 load. Extend it: `window.blockhaven.modApi === '1.2.0'` and a mod's `api` has no `achievements` key (probe mod); with all mods loaded the in-world screen lists 50 achievements and no `Mods` heading; breaking a log earns `first_timber` with its toast; a mod's own `ui.toast` still shows in `#block-name` while an achievement toast is up; a vanilla hoe tills through a cross-shaped mod plant set on grass (carried fix 5; pick the first mod block with `shape: 'cross'`) and logs no errors.
- [ ] **Step 3: Old worlds.** In `tests/e2e/achievements.mjs`, open a save from each of snapshots 1 to 5 (the save objects `crafting.mjs` and `farming.mjs` build for snapshots 3 and 4 and the snapshot 5 one from Task 4; for snapshots 1 and 2, the snapshot 3 object without `seen`, `grid`, `cursor` and `tiles`): each opens with no errors, saves with an `achievements` field, and opens again.
- [ ] **Step 4: Budgets and suites.** `npm test`; `npm run test:e2e`; the mods suite; `node tests/e2e/workers.mjs` and `node tests/e2e/memory.mjs` on their own, recording worst chunk-work time (under 50 ms) and extrapolated memory (under 600 MB); `node tests/e2e/drawing.mjs` (one draw call per chunk, two with water). `npm run build:linux` and the desktop start check used for snapshot 5 (`xvfb-run`, `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`, a fresh `--game-dir`): reaches the title showing `2.5.0-snapshot.6`; the Achievements panel reads `0 of 50`; create a world, break a log, save and quit; `<game dir>/data/achievements.json` holds `first_timber` with the world's name; start again: the title's panel reads `1 of 50`; delete the world: still `1 of 50`; put `{oops` in the file, start, earn another: `achievements.bad.json` exists and the new file is valid. Record unit count and e2e count.
- [ ] **Step 5: Version and README.** `2.5.0-snapshot.6` in `package.json` and both `package-lock.json` entries. README: a snapshot 6 paragraph under "2.5 snapshots" (50 achievements in six groups and what kinds of things earn them, three hidden, earned per world and only in Survival, the toast and sound, J and the pause menu, the title screen's record with the world and date of first earning and its total, that it survives deleting a world and where it is kept (`achievements.json` in the data folder, or the browser's storage), "earned elsewhere", items carried into Survival counting, snapshot 1–5 worlds open, the five fixes from Task 1 in a sentence, mod API still 1.2 with mod achievements arriving in 1.3), and the Features, Controls (J; Esc row) and Code layout (`src/achievements.js`, `src/achievement-record.js`, `src/achievements-ui.js`, `desktop/achievements-file.js`) sections updated.
- [ ] **Step 6: Owner screenshots** under `BLOCKHAVEN_SHOTS`: a toast in the world, the in-world screen with some earned and an "earned elsewhere" tag, the title screen's panel with a total. Say where they are in the final report.
- [ ] **Step 7: Commit** — `Blockhaven 2.5.0-snapshot.6`.

---

## Spec coverage

| Spec line | Task |
| --- | --- |
| About 50, in six named groups | 2 |
| Per world; unlock only in Survival; switching modes keeps earlier ones | 2 (state), 4 (mode gate, save field) |
| One overall record: union, first world and date, survives deleting a world | 3, 4 (writes), 5 (delete check) |
| Title-screen Achievements button and screen with a total | 5 |
| Mod achievements listed while that mod is loaded | 2 (registry, `Mods` group), 4 (rollback); the mod-facing API is section 7 |
| Stored in `achievements.json` in the data folder, or localStorage | 3 |
| In a world: that world's progress, "earned elsewhere" tag | 2 (`viewRows`), 5 |
| Toast at the top with a sound | 4 |
| Screen from the pause menu and key J; locked hints; a few hidden | 5 |
| Triggers: item obtained, block placed/broken, recipe crafted, item smelted, crop harvested, armor worn, biome entered, height/depth reached, mob defeated, distance travelled | 2 (rules), 4 (events) |
| Carried fixes from the snapshot 5 review | 1 |
| Snapshot 6, mods checked, old worlds open, budgets, desktop start, README, version | 6 |

## Open questions

None. Everything the spec leaves open is decided in "Decisions" above and marked "Decision:" where it is built.

# Blockhaven 2.5 Section 7: Mod API 1.3 and Docs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give mods everything 2.5 added (shaped recipes, smelting, fuels, slabs and stairs, armor, crops, achievements, world facts, biome lookups, craft and smelt events) as mod API 1.3, keep every older mod loading with its old meanings, document it in the modding-support repo, and ship `2.5.0-snapshot.7`.

**Architecture:** All of the API stays in `src/modding.js`, which only validates what a mod hands it and writes rows into tables the game already reads (`RECIPES`, `SMELTS`, `FUELS`, `BLOCKS`, `ITEMS`, the achievement list), so nothing new runs per frame. The game learns which API a mod was written for from the mod's own `blockhaven.mod.json`, read by the game's desktop code, because the launchers do not pass it. Every new registration is checked strictly, fails with a message naming the mod and the field, and is undone by one rollback.

**Tech Stack:** Browser ES modules, no bundler; Node's test runner for `tests/unit`; Playwright for `tests/e2e`; Electron main and preload scripts in `desktop/` (CommonJS); the modding-support repo is CommonJS with `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 7: mod API 1.3 and docs (snapshot 7, then release)", with "Tool tiers" in section 3 and the Constraints.

## Global Constraints

- Always `cd /home/user/Minecraft-2` first. Work on branch `claude/zen-keller-cs32st`. Do not push.
- Browser ES modules, no bundler, no build step, no new dependencies.
- `worlds.FORMAT` stays 2. Worlds from snapshots 1–6 open. Block and item ids from snapshot 6 are unchanged; ids are append-only.
- Names, wording and art are Blockhaven's own: never copy another game's content. Textures are drawn by code (no image files for the game; a mod's colour textures in tests).
- Every mod-supplied string (mod, block, item and achievement names, hints, error messages) is shown as text, never as markup: `textContent` or a DOM property, never `innerHTML`.
- Mods run on the main thread. `chunkGenerated` hooks keep working and stay deterministic for a seed, world type and settings. Nothing new per frame may scan chunks.
- Existing mods keep loading: `^1.0`, `^1.1` and `^1.2` mods load with their old meanings. All 16 load unchanged: `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` passes. No change to the 16 mods, the modpack or the launcher (0.5.0, 0.6.0): new desktop code lives in the game's own `desktop/` files.
- Budgets hold: `tests/e2e/workers.mjs` worst chunk work under 50 ms in one task; memory under 600 MB extrapolated at render distance 32; one draw call per chunk (two with water).
- Tests: unit tests with `npm test` (node:test); e2e files run one at a time (one browser in this container) and never while `npm test` runs; never `assert.deepEqual` on large typed arrays (compare with `Buffer.equals` or a hash). Screenshots only under `BLOCKHAVEN_SHOTS`.
- Commits: a plain imperative sentence, ending with the two trailer lines given in the implementer rules. No model names anywhere in code, docs or commit messages. Commit as soon as the suites named in the task pass.
- README is kept current (Task 8 writes the snapshot 7 text; a task that changes what the README says about something fixes that sentence).
- UI text and error messages are plain and short. Exact strings in this plan are used verbatim.

**Mod API 1.3, exact names** (every task uses these; "ref" is a number, a vanilla name or `"mod:key"`):

| Member | Shape |
| --- | --- |
| `api.apiVersion` | `'1.3.0'` |
| `api.recipes.add({ output, pattern, key })` | Shaped. `output`: ref or `[ref, count 1–64]`. `pattern`: 1–3 rows of 1–3 characters, space = empty. `key`: `{ <char>: ref or [refs] }`. `{ output, inputs }` stays shapeless, as before |
| `api.recipes.addSmelting({ input, output })` | `input`: ref or `[refs]`; `output`: ref or `[ref, count 1–64]` |
| `api.recipes.addFuel({ item, seconds })` | `seconds`: whole number 1–3200 |
| `api.blocks.register(key, { shape: 'slab' or 'stairs', full?, … })` | Returns the first form's id (bottom slab, north stairs). Other forms are named `mod:key~top`, `mod:key~e`, `mod:key~s`, `mod:key~w`. `full` (slab only): the cube two halves make |
| `api.items.register(key, { armor: { slot, points, durability } })` | `slot`: `'helmet'`, `'chestplate'`, `'leggings'`, `'boots'`; `points` 1–10; `durability` 1–10000 |
| `api.items.register(key, { tool: { type: 'hoe', … } })` | `hoe` joins `pickaxe`, `axe`, `shovel`, `sword` |
| `api.crops.register(key, { name, stages, seed, drops, youngDrops? })` | `stages`: 2–8 textures; `seed`: an item of this mod; drops: `[[ref, min, max], …]`. Returns stage 0's id; later stages are `mod:key~1` … |
| `api.achievements.register(key, { name, hint, hidden? })` | Returns `'mod:key'`. `grant(key)` and `has(key)` return booleans |
| `api.world.height`, `api.world.seaLevel`, `api.world.underBiome(x, y, z)` | 512; the world's sea level; an underground biome key or `null` |
| `api.biomes.keys`, `api.biomes.underground`, `api.biomes.info(key)` | 31 keys; 3 keys; `{ key, name, id, underground, precipitation, spawnable }` or `null` |
| Events | `craft` and `smelt`: `{ id, count }`; `bucketFilled`: `{ x, y, z, id, item }`; `chunkGenerated` payload gains `height` and `seaLevel` |
| `content.json` | `recipes` (either form), `smelting: […]`, `fuels: […]`, `crops: { key: def }`, `achievements: { key: def }` |

Errors from these read `<mod id>: <section>[<n>].<field>: <problem>` or `<mod id>: <section>.<key>.<field>: <problem>` (`n` counts that mod's calls from 0), e.g. `api13: recipes[1].key.Q: Unknown block/item "nope"`.

## Review Focus

1. **An older mod whose declared API never reaches the game.** Launchers 0.5.0 and 0.6.0 pass a mod's id, name, version, folder and entrypoints, not its `modApi`. Once the game is 1.3, a mod with no known range must still get the old meanings (tier 3 is skyglass, ore heights +144), or the 16 mods silently change. Pinned in Task 2 (the desktop code reads the mod's own manifest; no range means "before 1.3") and Task 8 (the real desktop build, both launchers).
2. **A mod that fails part-way.** A bad reference in its last recipe, a crop whose seed does not exist, an achievement name of 41 characters. Expected: that mod is listed as failed with a message naming it and the field; none of its blocks, items, recipes, smelting, fuels, crops, achievements or listeners remain; the other mods load. Pinned in Tasks 2–5 (each kind) and Task 6 (a broken mod beside a good one, on the real screens).
3. **Text from a mod that looks like markup.** A block called `<b>x</b>`, an item called `<img src=x onerror=…>`, an achievement or mod name with tags. Expected: shown letter for letter; no element is created, no script runs. The recipe book builds its rows with `innerHTML` today. Pinned in Task 6.
4. **A world that used a mod which is now gone or failing.** Its slabs, stairs and crops in the world, its achievements earned. Expected: the world opens with no errors, the blocks read as air (as mod blocks always have), the earned ids stay in the save and the record, and the total goes back to the achievements listed now. Pinned in Task 5 (tracker and screens) and Task 6 (reopen without the mod).
5. **Two things claiming one place.** A mod smelting something the game already smelts, a fuel that is already a fuel, a shaped recipe with the same layout as an earlier one, the same key registered twice, a seed that already plants something, a grant of another mod's achievement or in Creative. Expected: one stated outcome each (first one wins with a warning; an error; the recipe book's pick wins; `false`), never a crash or a silent change to the game's own content. Pinned in Tasks 3, 4 and 5.

## Decisions

Choices the spec leaves open, decided here. Each is also marked "Decision:" in its task.

- **Which API a mod was written for** comes from the `modApi` range in its own `blockhaven.mod.json`. The game's desktop code reads it from the mod's folder (the launchers do not pass it). The first version number in the range decides: `^1.2.0` and `>=1.0.0` are "before 1.3". A mod with no readable range counts as before 1.3. Reason: every mod that exists today is before 1.3, and getting this wrong changes them silently.
- **What "before 1.3" changes:** tool and block tier 3 and above means skyglass; ore `minY`/`maxY` are shifted by +144 and capped as they always were. For a mod declaring 1.3: tiers are 1–7 as written, and ore heights are real heights from 1 to 495, written for sea level 192 and scaled with a Custom world's sea level like the game's own ores. Nothing else depends on the declared version: an older mod may call any new member (the `bhmod` tool warns).
- **Shaped recipes** use the existing `api.recipes.add` with `pattern` and `key`. They match anywhere in the grid and mirrored, like the game's own. A pattern may not have an empty first or last row or column.
- **Smelting and fuel clashes:** if the input already smelts into something, or the item is already a fuel, the earlier one stays, the mod's entry is skipped with a warning in the log, and the mod still loads. Reason: a mod should not fail because another mod got there first, and should not change the game's own furnace.
- **`craft` and `smelt` events** fire when the player takes the result (once per take, with the count), the same moments achievements count. `smelt` does not fire when a furnace finishes with nobody there.
- **Buckets:** scooping sends a new event, `bucketFilled`. Pouring keeps sending `blockPlaced`. Reason: `blockBroken` means the player broke a block; older mods listening to it should not start hearing about water.
- **Slabs and stairs** are drawn with the mod's own textures, cannot be transparent, and take 2 and 4 block ids. Two slab halves join into a full block only when the slab names one with `full`.
- **Armor from mods** protects and wears exactly like the game's. **Crops from mods** grow by the game's rules (farmland only, light 9, faster when wet). Neither counts for the game's own achievements (Second Skin, First Harvest and the like): those count the game's own content, and a mod adds its own achievements.
- **`hoe`** is allowed as a mod tool type. Reason: a mod with crops will want one, and it is one word.
- **Achievements:** a mod registers up to 100, each with a name of at most 40 characters and a hint of at most 80. It can grant and query only its own. A grant counts only in Survival (it returns `false` in Creative), shows the toast, and goes into the installation's record like any other. They are listed under "Mods", counted in the total while the mod is loaded, and removed if the mod fails to load.
- **The game's own 50 cannot be changed by a mod:** the exported list becomes frozen and holds only the game's rows; mod rows live in a separate private list.
- **`height` and `seaLevel` are also on the `chunkGenerated` payload.** Reason: generation hooks run before the world API is ready.
- **"Biome lookups by name"** is read as: the list of biome keys, and facts about a biome from its key, plus the underground biome at a position. Finding the nearest biome of a given name is not built.
- **Checks are strict for everything new** (a wrong type or range is an error, not a silent default). The old forms keep their old leniency so no existing mod starts failing.
- **The five mod recipes that share a layout with an earlier recipe** (Compact Blocks' coal block, Forgewright's copper and bronze axes, Timberwright's birch and pine planks) stay as they are: laid out by hand they make the earlier recipe's result, and picked in the recipe book they make their own. This is documented. Reason: the fix is in the mods (shaped recipes, now possible), which are out of scope. `bhmod validate` gains a warning for two shapeless recipes with the same ingredients.
- **A mod cannot hurt creatures through the API,** so the question of a mod's kill counting as the player's only arises for a mod reaching into `window.game`, which is not part of the API. No code; the docs say so.
- **Custom and Flat worlds** where some achievements cannot be earned (no caves, no ores, one biome): documented in the README, no code.
- **`nameOf`, doors and light** are documented, not changed: `nameOf` gives the key of a block's first form (`FURNACE_N`, `OAK_DOOR_LNLC`), while `api.id('FURNACE')` and `api.id('OAK_DOOR')` work; a door half set alone, or two halves of different doors, goes at the next block update beside it; closed doors let light through.
- **Polish from the snapshot 6 review:** J on the pause menu's main panel opens Achievements. A date is shown only from 1 Jan 1970 to the end of year 9999; outside that the row reads "Earned in Home" with no date. The installation's record is written after the world has saved, not before, so a world whose save failed never sees its own achievement as "earned elsewhere".
- **Found while planning:** the recipe book puts item names into the page as markup. Fixed in Task 6.
- **Test mods** live in `tests/mods/api13` (uses every 1.3 feature), `tests/mods/api12` (written the old way: none of the 16 real mods uses tier 3, so this one pins it) and `tests/mods/api13_broken` (fails at its last step). `tests/e2e/modapi.mjs` runs with the normal e2e files and needs no outside repo.
- **Modding-support repo:** API 1.3 is listed against game 2.5.0. The list of vanilla names the `bhmod` tool accepts is generated from the game's source, since 2.5 has about 970 names.

---

### Task 1: Polish from the snapshot 6 review

**Files:**
- Modify: `src/main.js` (keydown handler, `track`, `writeSave`, the record block), `src/achievements.js` (`dateOf`, `viewRows`)
- Test: `tests/unit/achievements.test.mjs`, `tests/e2e/achievements.mjs`

**Interfaces:**
- Consumes: `showAchievements()`, `showPanel`, `bound`, `settingsScreen.capturing`, `saveSoon()`, `writeSave()`, `tracker`, `readRecord`, `noteEarned`, `worldName()` in `src/main.js`; `SAVE_PREFIX` (`'blockhaven-world2:'`) in `src/worlds.js`.
- Produces:
  - Key: while `state === 'menu'`, the menu is shown, `#main-panel` is shown, `ready` is true and no key is being captured, the `achievements` key (not a repeat) calls `showAchievements()`.
  - `viewRows`: a date is written only when `0 <= at <= 253402300799999`. Otherwise the text is `Earned in <world>` (title screen) or `Earned` (in a world), with no ` · ` part.
  - `main.js`: `function unlocked(ids: string[])`: a toast for each id, `recordPending = true`, `saveSoon()`. `track` calls it. `function syncRecord()`: every id the tracker has earned that `readRecord()` lacks goes to one `noteEarned` call with the world's name and the earned time; it runs once at load (as the block there does now) and after each `writeSave` that succeeded while `recordPending` was true (which it then clears). `track` no longer calls `noteEarned` itself.

- Decision: the record follows a successful save (see Decisions).

- [ ] **Step 1: Write the failing unit tests** in `achievements.test.mjs`: `a date out of range is left out`: record `{ first_timber: { world: 'Home', at: 9e15 } }`, no tracker → that row's text is exactly `Earned in Home`; with `at: 0` it still starts `Earned in Home · `; a tracker whose `earned` map holds `first_timber` at `9e15` gives exactly `Earned`; no row's text contains `Invalid Date`.
- [ ] **Step 2: Run** `npm test` — expected: the new test fails (`Invalid Date`).
- [ ] **Step 3: Implement** the `achievements.js` change.
- [ ] **Step 4: Extend `tests/e2e/achievements.mjs`** (run it before the `main.js` change to see these fail):
  - Open the pause menu on its main panel and press `KeyJ` → `#ach-panel` is visible; pressing it while a key is being captured in Settings does nothing.
  - `a failed save` : with `Storage.prototype.setItem` made to throw for keys starting `blockhaven-world2:`, break a log in a fresh Survival world → the toast shows, the tracker has `first_timber`, `#save-note` has class `warn`, and `game.achievements.record().first_timber` is undefined. Reload the page (the patch is gone) → the tracker lacks `first_timber`, and its row in the panel is `locked` with no `earned elsewhere` tag. Break a log again → after `await Promise.resolve()` the record has it with this world's name.
  - Existing checks that read the record in the same synchronous step as the unlock now wait one microtask first.
- [ ] **Step 5: Implement** the `main.js` changes.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/achievements.mjs`, `node tests/e2e/smoke.mjs` — expected: all pass.
- [ ] **Step 7: Commit** — `Fix three things found in the snapshot 6 review`.

---

### Task 2: API 1.3 base: version, old and new meanings, world facts, biome lookups

**Files:**
- Create: `tests/unit/modhelp.mjs`, `tests/unit/modding.test.mjs`, `tests/unit/launch-args.test.mjs`
- Modify: `desktop/launch-args.js` (`readModsManifest`), `desktop/main.js` (the `mods` list given to the page), `src/modding.js`, `src/gen.js` (mod ore heights), `src/world.js` (`runGenHooks` context), `tests/unit/gen.test.mjs`, `tests/e2e/mods.mjs`

**Interfaces:**
- Consumes: `modTier` in `src/content.js`; `scaleY`, `oreY`, `generateColumn` in `src/gen.js`; `WH` in `src/consts.js`; `BIOME_KEYS`, `BIOME_NAMES`, `BIOMES`, `UNDER_NAMES` in `src/biomes.js`; `UNDER_KEYS` in `src/achievements.js`; `world.sea`, `world.terrain.under(x, y, z)` (0, or 1–3); `isKnownItem` in `src/items.js`; `loadMods`, `connectGame`, `rollback`, `createApi` in `src/modding.js`.
- Produces:
  - `readModsManifest(file)`: each entry gains `modApi`: the `modApi` of `<mod folder>/blockhaven.mod.json` when that is a string of at most 64 characters, else `null` (file missing, not JSON, wrong type). `desktop/main.js` passes it on as `mods[i].modApi`.
  - `export const MOD_API_VERSION = '1.3.0'`.
  - `export const writtenBefore13 = (mod) => boolean`: true unless `mod.modApi` is a string whose first `<digits>.<digits>` is 1.3 or higher. It replaces `usesOldTiers`.
  - Inside `createApi(mod, base, pending)`, for the later tasks: `old` (`writtenBefore13(mod)`); `fail(where, problem)`: throws `new Error(`${mod.id}: ${where}: ${problem}`)`; `refAt(where, ref) → id`: `resolve(ref)`, failing through `fail(where, <resolve's message>)`, and with `fail(where, 'no such block or item')` when the id is not `isKnownItem`; `intAt(where, v, min, max) → number`: fails with `must be a whole number from <min> to <max>` otherwise; `late(fn)`: queues a step run when the mod's `init` has finished (`pending.lateResolve`); `onRollback(fn)`: `fn` runs if this mod is rolled back (newest first, before the existing clean-up).
  - Ores: `EXTRA_ORES` rows hold heights for sea level 192. Before 1.3: `minY = max(1, o.minY ?? 4) + 144`, `maxY = min(127, o.maxY ?? 64) + 144`, the other fields clamped as now. For 1.3: `minY` and `maxY` through `intAt` 1–495 (defaults 148 and 208), `minY` above `maxY` fails at `ores[n].minY`, `veinsPerChunk` 0–64, `size` 1–32, all strict. `gen.js` uses `scaleY(o.minY, sea)` and `scaleY(o.maxY, sea)` for mod ores.
  - Tiers, for 1.3: a block's `tier` 0–7 and a tool's `tier` 1–7 through `intAt`, as written. Before 1.3: unchanged (`modTier`).
  - `api.world.height` (getter: `WH`, works before a world is loaded), `api.world.seaLevel` (getter: the loaded world's `sea`), `api.world.underBiome(x, y, z)` (`UNDER_KEYS[u - 1]` or `null`).
  - `api.biomes`: `keys` and `underground` (frozen copies of `BIOME_KEYS` and `UNDER_KEYS`); `info(key)`: for a surface key `{ key, name, id, underground: false, precipitation: 'rain' | 'snow' | 'none', spawnable }`, for an underground key `{ key, name, id: 1–3, underground: true }`, else `null`.
  - `runGenHooks` context, and so the `chunkGenerated` payload, gains `height: WH` and `seaLevel: this.sea`.
  - `tests/unit/modhelp.mjs`: `loadMod(id, main, { modApi = '^1.3.0', content } = {}) → Promise<{ ok, error }>` sets `globalThis.window ||= {}`, loads one mod through `loadMods` (`main` is module source as text, given as a `data:text/javascript,` entrypoint; `content` an object given as a `data:application/json,` entrypoint; `base: 'file:///x/'`) and returns its record. `fakeGame(over = {})` calls `connectGame` with `{ world: { sea: 192, seed: 1 }, player: { mode: 'survival' }, ...over }` and returns it.

- Decision: no readable range means before 1.3; the first version number in the range decides.
- Decision: old meanings are tier 3+ = skyglass and ore heights +144; 1.3 heights are real, 1–495.

- [ ] **Step 1: Pin today's mod ore output.** In `gen.test.mjs` add `mod ore heights keep their place`: compute a SHA-1 of the blocks of `generateColumn(7, 0, 0, [{ block: 200, count: 8, minY: 4, maxY: 40, size: 5 }], <Standard settings>)` with the code as it is, and put the hash in the test as a constant. Then change the test's input to `minY: 148, maxY: 184` (it fails until Step 4).
- [ ] **Step 2: Write the failing unit tests**:
  - `launch-args.test.mjs` (load with `createRequire`; a temp folder per test): a manifest entry whose folder holds `blockhaven.mod.json` with `"modApi": "^1.1.0"` → `modApi === '^1.1.0'`; no manifest file, a file of `{oops`, `"modApi": 5`, and a 65-character string → `null`, and the mod is still listed.
  - `modding.test.mjs`:
    - `which API a mod was written for`: `writtenBefore13` is true for `{}` and for `modApi` of `'^1.0.0'`, `'^1.1.0'`, `'^1.2.0'`, `'>=1.0.0'`, `''`, `42`; false for `'^1.3.0'`, `'1.3.0'`, `'>=1.3.0'`, `'^1.4.0'`, `'^2.0.0'`.
    - `an older mod keeps its meanings` (`modApi: '^1.2.0'`, and again with none): a block and a pickaxe with `tier: 3` get tier 6; `addOre({ block, minY: 4, maxY: 40 })` gives an `EXTRA_ORES` row with 148 and 184; `maxY: 500` gives 271; no heights gives 148 and 208; `{ output, inputs }` of 4 items has no `pattern` and `needsTable` false, of 5 items true, of 12 `isBulk` true.
    - `a 1.3 mod is read as written`: `tier: 3` stays 3, `tier: 7` stays 7; `addOre({ block, minY: 150, maxY: 190 })` gives 150 and 190; `tier: 9` fails with `<id>: blocks.<key>.tier: must be a whole number from 0 to 7`; `minY: 0` and `minY: 200, maxY: 100` fail at `ores[0].minY`.
    - `a mod that fails leaves nothing` (Review Focus 2): a mod that registers a block, an item, a recipe and an ore, calls nothing wrong, then throws `new Error('boom')` → `ok` false, `error` `'boom'`; no `BLOCKS` entry with its `mod`, no `ITEMS` entry, no `RECIPES` or `EXTRA_ORES` row with its `mod`, `creativeItems()` has none of its ids; a mod loaded in the same `loadMods` call after it is `ok`. A failing 1.3 ore (`minY: 0`) rolls back the same way.
    - `the api says 1.3.0`; `world facts`: `api.world.height === 512` before any `fakeGame`; with `fakeGame({ world: { sea: 100, terrain: { under: () => 2 } } })`, `seaLevel === 100` and `underBiome(0, 0, 0) === 'mossy_hollows'`; with `under: () => 0`, `null`. `api.world.height = 1` leaves it 512.
    - `biomes`: `api.biomes.keys` has 31 entries starting `ocean`, `plains`, is frozen; `info('desert')` is `{ key: 'desert', name: 'Desert', id: 6, underground: false, precipitation: 'none', spawnable: false }`; `info('ember_depths')` is `{ key: 'ember_depths', name: 'Ember Depths', id: 3, underground: true }`; `info('Desert')`, `info('nowhere')` and `info(7)` are `null`.
- [ ] **Step 3: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 4: Implement** the changes above. The existing test in `content.test.mjs` (a probe with no `modApi` gets tier 6) passes unchanged.
- [ ] **Step 5: Update `tests/e2e/mods.mjs`**: `hostFor` passes `modApi: man[id].modApi`; the check `window.blockhaven.modApi is still 1.2.0` becomes `is 1.3.0`; add `with every mod loaded, mod ores sit where they did` (there are 9 `EXTRA_ORES` rows, each with `minY >= 145` and `maxY <= 271`, and each equal to its `content.json` heights plus 144). None of the 16 mods writes a tier of 3, so the tier is pinned on the probe mod in the file's second half (it has no `modApi`): it registers a pickaxe with `tier: 3`, which has tier 6, and its `chunkGenerated` handler records `c.height` and `c.seaLevel`: 512 and the world's sea level.
- [ ] **Step 6: Run** `npm test`, the mods suite, `node tests/e2e/workers.mjs` — expected: all pass, 16 of 16 mods load.
- [ ] **Step 7: Commit** — `Start mod API 1.3: the declared version, world facts and biome lookups`.

---

### Task 3: Shaped recipes, smelting, fuels, and the craft, smelt and bucket events

**Files:**
- Modify: `src/recipes.js` (export the `shaped` builder), `src/modding.js` (`recipes`, `applyContent`, the events comment), `src/main.js` (three `emitModEvent` calls)
- Test: `tests/unit/modding.test.mjs`, `tests/e2e/mods.mjs`

**Interfaces:**
- Consumes: from Task 2, inside `createApi`: `fail`, `refAt`, `intAt`, `late`, `onRollback`; `loadMod` in `tests/unit/modhelp.mjs`. From the game: `shaped(out, pattern, key)` (builds `{ out, pattern, key, in }`), `RECIPES`, `SMELTS` (rows `{ in: id | { any, label }, out: [id, count] }`), `smeltResult(id)`, `FUELS` (a `Map` id → seconds), `fuelTime(id)`, `matchGrid(cells, w)`, `recipeMatches`, `needsTable` in `src/recipes.js`; `stackLimit` in `src/items.js`; the `crafted(id, count)` and `smelted(id, count)` callbacks and `useBucket` in `src/main.js` (`scoop` returns `{ x, y, z, filled }`; the fluid's id is `ITEMS[filled].pours`).
- Produces:
  - `export function shaped(out, pattern, key)` in `src/recipes.js` (unchanged otherwise).
  - `api.recipes.add(recipe)`: with `pattern`, a shaped recipe, pushed as `{ ...shaped(out, pattern, keyIds), mod: mod.id }` (an array in `key` becomes `{ any: ids, label: 'any of <n>' }`). Checks: `output` a ref or `[ref, count]` with count 1–64; `pattern` an array of 1 to 3 strings of 1 to 3 characters whose first and last rows and columns each hold a non-space; every non-space character is in `key`, every `key` entry is one non-space character and is used. Without `pattern`: as now, but a missing or wrongly shaped `output` or `inputs` fails with `recipes[n].output: …` or `recipes[n].inputs[j]: …` instead of a type error; counts keep their old leniency.
  - `api.recipes.addSmelting({ input, output })`: pushes `{ in, out, mod }` onto `SMELTS`. Output count 1–64 and at most the output's stack limit. If any input id already has a `smeltResult`, nothing is pushed and `console.warn` gets `[<mod id>] smelting[<n>]: <input name> already smelts into <result name>; skipped`.
  - `api.recipes.addFuel({ item, seconds })`: `FUELS.set(id, seconds)` with `onRollback` to delete it. `seconds` through `intAt` 1–3200. Already a fuel: skipped with `[<mod id>] fuels[<n>]: <name> is already a fuel; skipped`.
  - `content.json`: `recipes` rows of either form; `smelting` and `fuels` arrays, read by `applyContent`.
  - `rollback` also removes the mod's `SMELTS` rows.
  - Events: `craft` `{ id, count }` from `crafted`; `smelt` `{ id, count }` from `smelted`; `bucketFilled` `{ x, y, z, id, item }` when a bucket scoops (`id` the fluid's block id, `item` the filled bucket's id). All three are sent in any game mode, before the achievement tracking of the same moment.

- Decision: a smelting input or fuel that already exists keeps the earlier entry; the mod's is skipped with a warning.
- Decision: `craft` and `smelt` fire per take; scooping sends `bucketFilled`, never `blockBroken`.

- [ ] **Step 1: Write the failing unit tests** in `modding.test.mjs`:
  - `a shaped recipe matches its pattern`: `{ output: ['m:gear', 2], pattern: ['I ', 'II'], key: { I: 'IRON_INGOT' } }` → `matchGrid` on a 2×2 grid with iron at cells 0, 2, 3 returns that recipe, and so does its mirror (cells 1, 2, 3); four irons do not; `needsTable` is false; `in` is `[[I.IRON_INGOT, 3]]`. A 3-wide pattern has `needsTable` true. A key of `['LOG', 'BIRCH_LOG']` accepts either.
  - `a shaped recipe that is wrong is refused` (each loads with `ok` false and this `error`, and leaves no recipe): `pattern: []` → `m: recipes[0].pattern: must be 1 to 3 rows`; `['IIII']` → `…: a row must be 1 to 3 characters`; `[' I', ' I']` → `…: the first column is empty`; `['IX']` with key `{ I }` → `m: recipes[0].key.X: missing`; key `{ I, Q }` with `Q` unused → `m: recipes[0].key.Q: not used in the pattern`; `key: { I: 'nope' }` → `m: recipes[0].key.I: Unknown block/item "nope"`; `output: ['STONE', 65]` → `m: recipes[0].output: must be a whole number from 1 to 64`.
  - `an old recipe with no inputs says so`: `{ output: ['STONE', 1] }` → `m: recipes[0].inputs: must be a list of [name, count]`.
  - `smelting`: `{ input: 'GRAVEL', output: ['m:grit', 2] }` → `smeltResult(B.GRAVEL)` is `[<grit id>, 2]`; `input: ['GRAVEL', 'ASH']` smelts both; `{ input: 'SAND', output: 'STONE' }` (Review Focus 5) leaves `smeltResult(B.SAND)` as `[B.GLASS, 1]`, the mod `ok`, and one warning containing `already smelts into Glass`; `output: ['STONE', 0]` fails at `m: smelting[0].output`.
  - `fuels`: `{ item: 'm:grit', seconds: 30 }` → `fuelTime` 30; `{ item: 'COAL', seconds: 1 }` leaves `fuelTime(I.COAL)` 64 with a warning; `seconds: 0`, `2.5` and `'9'` fail at `m: fuels[0].seconds`.
  - `content.json carries all three`: a mod with only `content` (`recipes` with one shaped row, `smelting`, `fuels`) registers them.
  - `a failing mod's furnace entries go` (Review Focus 2): a mod that adds a smelting row and a fuel and then throws → `smeltResult` of its input is `null` and `fuelTime` of its item is 0.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** `recipes.js` and `modding.js`.
- [ ] **Step 4: Extend `tests/e2e/mods.mjs`** (the probe mod in its second half; run it before the `main.js` change to see these fail): the probe listens for `craft`, `smelt` and `bucketFilled` and records them. Crafting the probe's twelve-item recipe from the table's book sends one `craft` with the output id and count 1; taking 3 ingots out of a furnace (set `f.output`, open the furnace screen, click the output slot) sends one `smelt` with count 3; scooping water sends one `bucketFilled` with the source's cell, `id` `B.WATER` and `item` `I.WATER_BUCKET`, and still no `blockBroken`; pouring still sends `blockPlaced` only.
- [ ] **Step 5: Implement** the `main.js` calls.
- [ ] **Step 6: Run** `npm test`, the mods suite, `node tests/e2e/crafting.mjs`, `node tests/e2e/containers.mjs`, `node tests/e2e/buckets.mjs` — expected: all pass.
- [ ] **Step 7: Commit** — `Let mods add shaped recipes, smelting and fuels, and hear crafting and smelting`.

---

### Task 4: Slabs, stairs, armor, hoes and crops from mods

**Files:**
- Modify: `src/modding.js` (`blocks.register`, `items.register`, `items.info`, new `crops`, `applyContent`), `src/main.js` (`placement`: the two slab-joining tests)
- Test: `tests/unit/modding.test.mjs`

**Interfaces:**
- Consumes: from Task 2, inside `createApi`: `fail`, `refAt`, `intAt`, `late`, `onRollback`, `qualify`, `texture`, `tierOf`, `names`, `allocate`; `loadMod`. From the game: `defineBlock`, `BLOCKS`, `blockBoxes`, `refreshBlockTables`, `blockDrops` in `src/blocks.js` (a slab def has `shape: 'slab'`, `half: 'bottom' | 'top'`, `slabs: { bottom, top }`; a stairs def `shape: 'stairs'`, `facing: 'n' | 'e' | 's' | 'w'`, `stairs: { n, e, s, w }`; both `opaque: false, solid: true, lightOp: 15, replaceable: false`; `base` is the full block's id; a def's `item` is what picking the block gives; a drop of `{ rolls: [[id, min, max], …] }` rolls each); `ITEMS`, `isArmorFor`, `maxDur`, `pickItem`, `creativeItems` in `src/items.js` (an armor item has `armor: { slot: 0–3, points, dur }` and `stack: 1`; an item with `plants: <block id>` plants it on farmland); `tickCrop(world, x, y, z, rnd)` in `src/farming.js` (a crop stage's def has `crop: { key, stage, next: id | null }`, `support: false`, `replaceable: false`, and `onRandomTick`); `armorPoints` in `src/armor.js`; `blockDefsForMesher` in `src/mesher.js`.
- Produces:
  - `blocks.register` accepts `shape: 'slab'` and `'stairs'`. A slab registers `mod:key` (bottom) and `mod:key~top`; stairs `mod:key` (north) and `mod:key~e`, `~s`, `~w`. Each form has its own entry in `names` and in the id table under that name, the def fields above, `mod`, `key` (its own form name) and the def's textures, hardness, tool, tier, light, gravity and sound. Forms after the first have `drop` and `item` set to the first form's id and `creative: false`; `drops` in the def applies to every form. `transparent: true` fails with `<mod>: blocks.<key>.transparent: slabs and stairs cannot be transparent`. `full` (slab only, resolved late): a block whose shape is `cube`, stored as `base` on both forms; otherwise `<mod>: blocks.<key>.full: must be a full cube block`. Returns the first form's id.
  - `main.js` `placement`: two slabs join only when `def.base !== undefined` (both tests).
  - `items.register`: `tool.type` may be `'hoe'`. `armor: { slot, points, durability }` gives `armor: { slot: <index>, points, dur }`, `stack: 1`, `category: 'tools'`; `slot` must be one of the four names, `points` 1–10, `durability` 1–10000; an item with both `armor` and `tool` fails at `items.<key>.armor`. `items.info` gains `armor: { slot: <name>, points, durability } | null`.
  - `api.crops.register(key, def) → id`: `stages` an array of 2–8 textures, one block each, named `mod:key`, `mod:key~1` … in the cross shape with the fields above, `name` on every stage, `creative: false`, `onRandomTick` calling `tickCrop`. Late: `seed` must be an item this mod registered that plants nothing yet (else `crops.<key>.seed: must be an item of this mod` / `already plants a crop`); it gets `plants: <stage 0>` and every stage gets `item: <seed>`; the last stage drops `{ rolls }` from `drops` (a non-empty list of `[ref, min, max]`, `max` defaulting to `min`, whole numbers 0–64, `min <= max`), the others from `youngDrops` (default `[[seed, 1, 1]]`). `content.json`: `crops: { key: def }`.

- Decision: slabs and stairs cannot be transparent; halves join only with `full`.
- Decision: mod armor and crops follow the game's rules and do not count for the game's own achievements.

- [ ] **Step 1: Write the failing unit tests** in `modding.test.mjs` (call `refreshBlockTables()` after loading, as `loadMods` does):
  - `a mod slab`: `register('step', { shape: 'slab', texture: '#888888', hardness: 2, tool: 'pickaxe' })` returns an id with `shape` `slab`, `half` `bottom`; `api.id('m:step~top')` is a second id with `half` `top`, `drop` and `item` the first id, `pickItem(top, true)` the first id; `blockBoxes` of the two are the same arrays as `blockBoxes(B.STONE_SLAB)` and `blockBoxes(B.STONE_SLAB_TOP)`; both have `base` undefined; `creativeItems()` lists the first only; `api.world.nameOf(top) === 'm:step~top'`; `blockDefsForMesher()` gives both a non-zero `shapeSet`.
  - `a slab that names its full block`: with `full: 'm:rock'` (a cube registered after it in the same mod) both forms have `base` the rock's id; `full: 'TORCH'` fails with `m: blocks.step.full: must be a full cube block`.
  - `mod stairs`: four ids with `facing` n, e, s, w sharing one `stairs` table; boxes the same arrays as `B.STONE_STAIRS_N` … `_W`; the last three drop the first.
  - `transparent: true` on either shape fails with the message above; `shape: 'door'` fails with `m: blocks.x.shape: must be cube, cross, slab or stairs`.
  - `mod armor`: `armor: { slot: 'chestplate', points: 4, durability: 120 }` → `isArmorFor(id, 1)` true and `(id, 0)` false, `maxDur(id)` 120, `armorPoints([null, { id, count: 1 }, null, null])` 4, stack 1, `api.items.info(id).armor` is `{ slot: 'chestplate', points: 4, durability: 120 }`; `slot: 'hat'`, `points: 0`, `points: 11` and `durability: 0` each fail at `m: items.<key>.armor.<field>`.
  - `a mod hoe`: `tool: { type: 'hoe', tier: 3 }` registers with `tool.type` `hoe`; `type: 'spoon'` still fails.
  - `a mod crop`: `crops.register('reed', { name: 'Tidereed', stages: ['#113311', '#226622', '#44aa44'], seed: 'm:reed_seed', drops: [['m:fibre', 1, 2], ['m:reed_seed', 1, 2]] })` returns stage 0; `m:reed~1` and `m:reed~2` exist; stage 0's `crop.next` is stage 1's id and the last's is `null`; `ITEMS[seed].plants` is stage 0; every stage's `item` is the seed; `blockDrops(last, () => 0)` is `[[fibre, 1], [seed, 1]]` and `blockDrops(stage0, () => 0)` is `[[seed, 1]]`; with a fake world (`getBlock`, `setBlock`, `getLight` giving `{ sky: 15, block: 0 }`, wet farmland below) `tickCrop(world, x, y, z, () => 0)` turns stage 0 into stage 1, and on the last stage changes nothing.
  - `a crop that is wrong is refused` (Review Focus 5): `stages` of 1 or 9 → `m: crops.reed.stages: must be 2 to 8 textures`; `seed: 'WHEAT_SEEDS'` → `m: crops.reed.seed: must be an item of this mod`; two crops with one seed → `…: already plants a crop`; `drops: []`, `[['m:fibre', 3, 1]]` and `[['nope', 1, 1]]` fail at `m: crops.reed.drops…`; a crop key equal to a block key of the mod → `m:reed is already registered`.
  - `a failing mod's shapes and crops go` (Review Focus 2): a mod registering a slab, stairs, armor and a crop and then throwing leaves no `BLOCKS` entry with its `mod` (all 2 + 4 + 3 forms read as Air's def) and no item.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** `modding.js` and the `main.js` guard.
- [ ] **Step 4: Run** `npm test`, the mods suite, `node tests/e2e/shapes.mjs`, `node tests/e2e/farming.mjs`, `node tests/e2e/armor.mjs` — expected: all pass.
- [ ] **Step 5: Commit** — `Let mods add slabs, stairs, armor, hoes and crops`.

---

### Task 5: Achievements for mods

**Files:**
- Modify: `src/achievements.js` (the lists), `src/modding.js` (`achievements`, `applyContent`), `src/main.js` (`achievementName`, `connectGame`)
- Test: `tests/unit/achievements.test.mjs`, `tests/unit/modding.test.mjs`, `tests/e2e/achievements.mjs`, `tests/e2e/mods.mjs`

**Interfaces:**
- Consumes: from Task 1: `unlocked(ids)` in `src/main.js`. From Task 2: `fail`, `intAt`, `loadMod`, `fakeGame`. From the game: `registerAchievement(def, modId) → id`, `removeModAchievements(modId)`, `Tracker` (`grant(id) → boolean`, `has(id)`), `viewRows(record, tracker)` in `src/achievements.js`; `tracker`, `player.mode` in `src/main.js`; `need()` in `src/modding.js`; `startGame({ host, modsDir, title })` in `tests/e2e/lib.mjs`.
- Produces:
  - `src/achievements.js`: `ACHIEVEMENTS` is frozen and holds only the game's 50 rows. Mod rows are kept in a private list. `export function allAchievements() → row[]` (a new array: the game's, then mod rows in registration order); `export const achievementById = (id) => row | undefined`. `viewRows` and `Tracker` use them. `registerAchievement` also refuses a `modId` that does not match `/^[a-z][a-z0-9_]{1,63}$/`.
  - `api.achievements.register(key, { name, hint, hidden })` → `'mod:key'`. Checked here before `registerAchievement`: `name` text of 1–40 characters, `hint` of 1–80, `hidden` a boolean or absent, at most 100 per mod (`<mod>: achievements.<key>: a mod can add at most 100`), a key used twice (`<mod>: achievements.<key>: already registered`). Errors read `<mod>: achievements.<key>.<field>: …`. `content.json`: `achievements: { key: def }`.
  - `api.achievements.grant(key) → boolean` and `has(key) → boolean`: `key` is this mod's key or its full id; anything else (another mod's, the game's, unknown) throws `<mod>: achievements: unknown achievement "<key>"`. Both need a loaded world.
  - `connectGame` object gains `grantAchievement(id) → boolean` (false unless `player.mode === 'survival'` and `tracker.grant(id)`; then `unlocked([id])`) and `hasAchievement(id) → boolean`.

- Decision: a mod grants only its own, only in Survival; the game's list is frozen.

- [ ] **Step 1: Write the failing unit tests**:
  - `achievements.test.mjs`: `the game's list cannot be changed`: `Object.isFrozen(ACHIEVEMENTS)`; `ACHIEVEMENTS.push({})` and `ACHIEVEMENTS[0].name = 'x'` throw; after `registerAchievement({ key: 'deep', name: 'Deep', hint: 'Go deep.' }, 'testmod')`, `ACHIEVEMENTS.length` is 50, `allAchievements().length` 51, `achievementById('testmod:deep').mod === 'testmod'` and that row is frozen; `removeModAchievements('start')` and `('')` remove nothing; a `modId` of `'a:b'` or `''` throws; a mod key `first_timber` gives `'testmod:first_timber'` and leaves the game's row alone. The existing tests pass with `allAchievements()` where they counted mod rows.
  - `modding.test.mjs`:
    - `a mod's achievements are listed and counted`: after `register('pearl', { name: 'Pearl Diver', hint: 'Smelt a pearl.' })`, `viewRows({}, null)` has a last group `Mods` with that row and `total` 51.
    - `grant and has` with `fakeGame({ grantAchievement: (id) => (calls.push(id), true), hasAchievement: () => false })`: `grant('pearl')` and `grant('m:pearl')` both pass `'m:pearl'`; `grant('first_timber')`, `grant('other:x')` and `grant('nope')` throw `m: achievements: unknown achievement "…"` (Review Focus 5).
    - `wrong ones are refused`: a 41-character name → `m: achievements.pearl.name: must be text of 1 to 40 characters`; an empty hint; `hidden: 'yes'`; the same key twice; the 101st.
    - `a failing mod's achievements go` (Review Focus 2): register two, then throw → `allAchievements().length` is 50 again.
    - `a world that earned a removed mod's achievement` (Review Focus 4): a `Tracker` built from `{ earned: { 'gone:pearl': 5 } }` serializes it unchanged, and `viewRows` neither lists nor counts it.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** `achievements.js`, `modding.js` and the `main.js` hooks.
- [ ] **Step 4: Extend the e2e tests**:
  - `tests/e2e/achievements.mjs`, with a probe mod written to a temp folder (as `mods.mjs` writes its probe) that registers `pearl` (`Pearl Diver`) and a hidden `baron`, and puts `grant` and `has` on `window.__probe`:
    - In a Survival world the pause menu's panel has a seventh heading `Mods`, 52 rows and the count `0 of 52 in this world`; the hidden row reads `???`.
    - `__probe.grant('pearl')` returns true → the toast's `<b>` reads `Pearl Diver`, the count is `1 of 52 in this world`, the record has `probe:pearl` with the world's name; a second grant returns false; in Creative `grant('baron')` returns false and earns nothing.
    - Title screen (`title: true`, the same host, the record seeded with `probe:pearl` from world `Other`): the panel reads `1 of 52`, has the `Mods` heading, and that row's text starts `Earned in Other · `.
    - The same world opened with no mods (Review Focus 4): no errors, 50 rows, no `Mods` heading, `tracker.serialize().earned` still has `probe:pearl`, and the title panel reads `0 of 50`.
  - `tests/e2e/mods.mjs`: the check `a mod's api has no achievements key` becomes `a mod's api has achievements, biomes and crops`; with all 16 mods the panel still lists 50 and no `Mods` heading.
- [ ] **Step 5: Run** `npm test`, `node tests/e2e/achievements.mjs`, the mods suite — expected: all pass.
- [ ] **Step 6: Commit** — `Let mods add and grant achievements`.

---

### Task 6: The test mods, end to end, and names shown as text

**Files:**
- Create: `tests/mods/api13/blockhaven.mod.json`, `tests/mods/api13/content.json`, `tests/mods/api13/main.js`, `tests/mods/api12/blockhaven.mod.json`, `tests/mods/api12/content.json`, `tests/mods/api13_broken/blockhaven.mod.json`, `tests/mods/api13_broken/content.json`, `tests/mods/api13_broken/main.js`, `tests/e2e/modapi.mjs`
- Modify: `src/ui.js` (`RecipeBook.render`: the rows), any other place Step 2 finds

**Interfaces:**
- Consumes: the API table in Global Constraints (Tasks 2–5 built it); `startGame({ query, host, modsDir, init, title })`, `check`, `summary` in `tests/e2e/lib.mjs` (`modsDir` is served at `/_mods/`; a host mod entry is `{ id, name, version, modApi, base: `${base}_mods/<id>/`, entrypoints }`); `window.game` (`world`, `player`, `inv`, `ui`, `entities`, `achievements.tracker`, `useHeld(hit)`, `breakBlock(hit)`, `placeBlock`, `openBlock(x, y, z)`); `loadedMods` in `/src/modding.js`; how `tests/e2e/crafting.mjs` clicks a grid, `containers.mjs` a furnace, `farming.mjs` grows a crop (`tickCrop` with `rnd` of 0), `shapes.mjs` places slabs and stairs.
- Produces: the three mods and `tests/e2e/modapi.mjs`, which `npm run test:e2e` picks up by its name. A mod's `blockhaven.mod.json` is `{ "schemaVersion": 1, "id", "name", "version", "description", "gameVersions", "modApi", "entrypoints": { "content": "content.json", "main": "main.js" } }`; the folder is named after the id.

**The good mod, `api13`** (`"name": "API <b>1.3</b> test"`, `"version": "1.0.0"`, `"modApi": "^1.3.0"`, `"gameVersions": ">=2.5.0-0"`; colour textures only). In `content.json`:

| Kind | Entries |
| --- | --- |
| Blocks | `pearl_brick` (cube, name `<b>Pearl</b> Brick`, pickaxe, tier 3), `pearl_step` (slab, `full: api13:pearl_brick`), `pearl_stairs` (stairs), `pearl_ore` (cube, pickaxe, tier 3, drops `api13:pearl`) |
| Items | `pearl` (name `Pearl <img src=x onerror="window.__xss=1">`), `reed_seed`, `reed_fibre`, `pearl_helm` (armor: helmet, 2 points, durability 80), `pearl_hoe` (tool: hoe, tier 3, durability 150) |
| Recipes | shaped `pearl_brick` ×4 from `['PP', 'PP']`; shaped `pearl_hoe` from `['PP', ' S', ' S']` (S: `STICK`); shapeless `pearl_step` ×6 from 3 `pearl_brick` |
| Smelting, fuels | `GRAVEL` → `pearl`; `reed_fibre` burns 16 s |
| Crop | `tidereed`: 3 stages, seed `reed_seed`, drops `[['api13:reed_fibre', 1, 2], ['api13:reed_seed', 1, 2]]` |
| Ores | `pearl_ore`, `veinsPerChunk: 8`, `minY: 150`, `maxY: 190`, `size: 5` |
| Achievements | `first_pearl` (name `<i>Pearl</i> Diver`, hint `Take a Pearl out of a furnace.`), `reed_baron` (hidden) |

`main.js` records every `craft`, `smelt` and `bucketFilled` event and each `chunkGenerated` payload's `height` and `seaLevel` on `window.__api13`, grants `first_pearl` on a `smelt` of `pearl`, and exposes `api` there for the test.

**The old-style mod, `api12`** (`"modApi": "^1.2.0"`, `content.json` only): a block `old_rock` (pickaxe, `tier: 3`), an item `old_pick` (tool: pickaxe, `tier: 3`), an ore of `old_rock` with `minY: 4`, `maxY: 40`, and a recipe `{ output: ['api12:old_pick', 1], inputs: [['api12:old_rock', 3], ['STICK', 2]] }`.

**The broken mod, `api13_broken`** (`"modApi": "^1.3.0"`): its `content.json` registers one of everything (a slab, an item, a shaped recipe, a smelting row for `ASH`, a fuel, a crop with its seed, an achievement); its `main.js` then adds `{ output: 'api13_broken:thing', pattern: ['Q'], key: { Q: 'nope' } }`.

- [ ] **Step 1: Write the two mods and `tests/e2e/modapi.mjs`** (a fresh Survival world, the three mods in the host list, the broken one first, each entry's `modApi` taken from its manifest). Checks:
  - Loading (Review Focus 2): `api13` is `ok`; `api13_broken` is not, with `error` exactly `api13_broken: recipes[1].key.Q: Unknown block/item "nope"`; no block, item, recipe, smelting row, fuel or achievement of `api13_broken` exists (`smeltResult(B.ASH)` is `null`); `#mods-info` reads `2 mods loaded · 1 failed: …`; `window.blockhaven.modApi === '1.3.0'`.
  - Meanings (Review Focus 1): `api12:old_rock` and `api12:old_pick` have tier 6, the `EXTRA_ORES` row for `old_rock` is 148 to 184, and its five-item recipe has no pattern and needs a crafting table; `pearl_ore` has tier 3 (not 6) and its row is 150 to 190; in the chunks loaded round the spawn at least one `pearl_ore` exists and every one is at y 150–190; every recorded `chunkGenerated` payload has `height` 512 and `seaLevel` equal to `world.sea`; `api.world.height`, `seaLevel`, `underBiome` and `api.biomes.info('plains').name === 'Plains'`.
  - Shaped recipes, by clicks: four pearls in the inventory's 2×2 grid give 4 `pearl_brick`, and one `craft` event with that id and count 4; at a crafting table the hoe's pattern and its mirror both give the hoe; three pearls in a row give nothing.
  - Furnace: Gravel in the input and Reed Fibre as fuel, 9 s of `world.tickFurnaces`, take the Pearl → one `smelt` event, the toast's `<b>` text is exactly `<i>Pearl</i> Diver`, and `first_harvest` and `second_skin` are not earned by anything in this file.
  - Slab and stairs: a `pearl_step` placed on the ground and a second on its top face make one `pearl_brick`; a step placed against the upper half of a wall is `api13:pearl_step~top`; stairs placed looking north, east, south and west are the four forms; breaking `~e` in Survival drops the first form; the player standing on a bottom step has feet 0.5 above its cell's floor.
  - Armor: the helm clicked into the helmet slot of the inventory screen → `armorPoints(inv.armor) === 2` and the shields row is shown.
  - Farming: holding `pearl_hoe`, `useHeld` on grass makes farmland; `reed_seed` plants stage 0 on it and is refused on dirt; `tickCrop` with `rnd` 0 twice makes it `api13:tidereed~2`; breaking it drops Reed Fibre; trampling the farmland pops the crop off.
  - Bucket: scooping a water source sends one `bucketFilled`.
  - Names as text (Review Focus 3), after opening the inventory with a pearl held (recipe book rows), selecting the pearl brick in the hotbar (the name toast), and opening the pause menu's Achievements panel: `window.__xss` is undefined; `document.querySelector('img[src="x"]')` is null; no `<b>` or `<i>` in `#recipes`, `#block-name`, `#mods-info` or `#ach-screen` has a text of `Pearl` or `1.3`; a recipe row's `.rname` text contains `<img src=x`; `#mods-info`'s `title` contains `API <b>1.3</b> test`.
  - Save and reopen with the mods: the placed step, stairs and crop read back with the same ids. Reopen with no mods (Review Focus 4): no errors, those cells read 0, the panel lists 50, `tracker.serialize().earned` still has `api13:first_pearl`.
  - Title screen (`title: true`, the three mods): the status line names the failed mod as text; the Achievements panel has a `Mods` heading and reads `1 of 52`.
  - The only console errors in any run are the loader's own lines for `api13_broken`.
- [ ] **Step 2: Run** `node tests/e2e/modapi.mjs` — expected: the names-as-text checks fail (the recipe row is built with `innerHTML`); everything else passes. If anything else fails, the fault is in the task that built it: fix it there and say so in the report. Search `src/` for other places a block, item, mod or achievement name reaches `innerHTML` or an HTML string and list them.
- [ ] **Step 3: Fix** `RecipeBook.render` (build the row's children as elements; names and ingredient labels through `textContent` and the `title` property) and any other place found.
- [ ] **Step 4: Run** `node tests/e2e/modapi.mjs`, `node tests/e2e/crafting.mjs`, `node tests/e2e/containers.mjs`, `npm test`, the mods suite — expected: all pass.
- [ ] **Step 5: Commit** — `Check mod API 1.3 end to end with two test mods and show mod names as text`.

---

### Task 7: The modding-support repo: docs, versions and `bhmod validate`

**Files** (in `/home/user/minecraft-2-modding-support`, branch `claude/zen-keller-cs32st`; `cd` there for this task only):
- Create: `scripts/vanilla-names.mjs`, `lib/vanilla-names.json`
- Modify: `docs/api.md`, `docs/versions.md`, `docs/roadmap.md`, `lib/api-versions.js`, `lib/content.js`, `schemas/content.schema.json`, `bin/bhmod.js` (only to pass the manifest's `modApi` to `checkContent`), `README.md` if it names the API version
- Test: `test/bhmod.test.js`

**Interfaces:**
- Consumes: the API table in Global Constraints; the game's source at `/home/user/Minecraft-2/src` (`modding.js` is the reference for every member; `B` in `blocks.js`, `I` in `items.js`); `API_VERSIONS`, `FEATURES`, `checkApiUse`, `oldestApi` in `lib/api-versions.js`; `checkContent(modDir, modId, content, knownRefs)` in `lib/content.js`.
- Produces:
  - `API_VERSIONS` gains `{ api: '1.3.0', game: '2.5.0' }`. `FEATURES` gains, all `since: '1.3.0'`: `api.achievements`, `api.biomes`, `api.crops`, `api.recipes.addSmelting`, `api.recipes.addFuel`, `api.world.height`, `api.world.seaLevel`, `api.world.underBiome`, and the events `craft`, `smelt` and `bucketFilled`.
  - `scripts/vanilla-names.mjs <game folder>` writes `lib/vanilla-names.json`: `{ "game": "<version from the game's package.json>", "blocks": [...Object.keys(B)], "items": [...Object.keys(I)] }`, sorted. Run it against `/home/user/Minecraft-2`.
  - `checkContent(modDir, modId, content, knownRefs, { modApi } = {})`: accepts `shape` `slab` and `stairs`, tool type `hoe`, item `armor`, recipes with `pattern` and `key`, and the sections `smelting`, `fuels`, `crops` and `achievements`, with the same rules and limits as the game (the table above and the limits in it). A name in the 2.5 list but not the 2.4 list, or any of those new things, when the oldest API the mod's `modApi` allows is below 1.3 (or it has none) → a warning ending `needs mod API 1.3 (game 2.5.0+); see docs/versions.md`. A name in neither list is still an error. Two shapeless recipes in one file with the same ingredients → the warning `recipes[<i>] and recipes[<j>] use the same ingredients: laid out by hand only the first can be made; give one a pattern`.

**What the docs say** (plain, short sentences; the existing pages' style):
- `docs/api.md`, retitled "Mod API 1.3": the version table gains 2.5 / 1.3; every row of the API table above, with one example each for a shaped recipe, a crop and an achievement; `content.json` sections; the error format and that a failed mod is removed whole.
- A section "What declaring 1.3 changes": tiers (1 wood, 2 stone, 3 copper, 4 bronze, 5 iron, 6 skyglass, 7 emberforged; below 1.3, 3 means skyglass); ore heights (the world is 512 tall, sea level 192; below 1.3 the old 4–127 range is moved up by 144); the game reads the first version number of `modApi`; a mod with none is read as before 1.3.
- A section "Differences in game 2.5": 31 biome keys (the first nine unchanged) and three underground ones; grid crafting (old recipes are shapeless; more than four items need a crafting table; more than nine craft from the recipe book at a table; two recipes with the same ingredients, and how the book picks); `smelt` and `craft` fire when the player takes the result; pouring a bucket sends `blockPlaced` and scooping sends `bucketFilled`, never `blockBroken`; `nameOf` gives a block's first form (`FURNACE_N`, `CHEST_N`, `OAK_DOOR_LNLC`, `OAK_TRAPDOOR_BNC`, `LADDER_N`) while `api.id('FURNACE')` and `api.id('OAK_DOOR')` work; a door is two halves (`OAK_DOOR_LNLC` below, `OAK_DOOR_UNLC` above) and a half set alone, or two halves of different doors, goes at the next block update beside it; closed doors, trapdoors and ladders let light through; mod armor and crops do not count for the game's own achievements; achievements are earned only in Survival; `window.game` is not part of the API, and a creature killed through it counts as the player's kill; mod names are always shown as plain text.
- Vanilla names: the short list stays for 2.2–2.4, with a pointer to `lib/vanilla-names.json` for 2.5.
- `docs/versions.md`: the 2.5 / 1.3 row, what to declare (`"modApi": "^1.3.0"`, `"gameVersions": ">=2.5.0"`), a "Differences in game 2.5" pointer, feature checks for the new members. `docs/roadmap.md`: 1.3 moves to Done with what it really holds; the old "Next" items stay under Next without a version number.

- [ ] **Step 1: Write the failing tests** in `test/bhmod.test.js`: `oldestApi('^1.3.0') === '1.3.0'` and `gameFor('1.3.0') === '2.5.0'`; code using `api.crops.register` with `"modApi": "^1.2.0"` gives one warning naming `api.crops` and `^1.3.0`, none with `^1.3.0`, none when guarded by `if (api.crops)`; `on('smelt'` warns below 1.3; a content file with a slab, an armor item, a shaped recipe, `smelting`, `fuels`, a crop and an achievement has no errors and no warnings under `^1.3.0`, and one warning for each under `^1.2.0`; `IRON_INGOT` is accepted (with a warning under `^1.2.0`) and `NOT_A_THING` is an error; a pattern row of four characters, a crop with one stage, an armor `points` of 11 and an achievement name of 41 characters are errors naming the field; the same-ingredients warning for `[['COAL', 9]]` twice; `lib/vanilla-names.json` holds `OAK_DOOR` in blocks and `BUCKET` in items.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** the script, the generated file, `lib/`, the schema and the `bin/bhmod.js` line.
- [ ] **Step 4: Write the docs.** Check every member and limit against `/home/user/Minecraft-2/src/modding.js` as it is on the branch; where the code differs from this plan, the code wins and the report says so.
- [ ] **Step 5: Run** `npm test`; `node bin/bhmod.js validate /home/user/Minecraft-2/tests/mods/api13` (no errors, no warnings); the same for each of the 16 in `/home/user/blockhaven-mods/mods` (no errors; the only new warnings are the same-ingredients ones for Forgewright).
- [ ] **Step 6: Commit** in that repo, on `claude/zen-keller-cs32st`, and do not push — `Document mod API 1.3 and check mods against it`.

---

### Task 8: Compatibility, README, and 2.5.0-snapshot.7

**Files:**
- Modify: `README.md`, `package.json`, `package-lock.json` (both version entries), `src/modding.js` (the header comment and JSDoc only, if stale)
- Test: every suite; scratch scripts (not committed)

**Interfaces:**
- Consumes: everything above; `npm run build:linux` (`dist/Blockhaven-linux-x64/blockhaven`); `node desktop/launcher-release.mjs --type snapshot` (writes `dist/launcher/`); the launcher's source at tags `v0.5.0` and `v0.6.0` in `/home/user/minecraft-2-launcher` (`src/core/launcher.js`: `new Launcher({ home })`, `installVersion`, `installModpack`, `modsFor`, `launch`); the 16 mods in `/home/user/blockhaven-mods` and the Haven Unbound pack in `/home/user/blockhaven-modpacks/repository`.
- Produces: version `2.5.0-snapshot.7`; the README; owner screenshots; a report of what was run.

- [ ] **Step 1: README.** A snapshot 7 paragraph under "2.5 snapshots": mod API 1.3 and what a mod can now add (in the words of the Decisions list), that older mods load unchanged with their old meanings, the three fixes from Task 1, that mod names are always shown as text. In the Modding section: an "API 1.3" entry after 1.2 with the new members, the events, and where the docs are. In the achievements text: mods' achievements under "Mods" and in the total while loaded; and this, verbatim: "In a Flat, Single Biome or Custom world some achievements cannot be earned (a Flat world has no caves, ores or other biomes; a Custom world may have ores, caves, trees or sky islands turned off). They stay listed, and can still be earned in another world." Also: the five mod recipes that share a layout are made from the recipe book. Code layout: `tests/mods/`, `tests/e2e/modapi.mjs`.
- [ ] **Step 2: Version.** `2.5.0-snapshot.7` in `package.json` and both `package-lock.json` entries.
- [ ] **Step 3: Suites.** `npm test`; then each file in `tests/e2e/` on its own, one after another (`achievements`, `armor`, `buckets`, `containers`, `crafting`, `doors`, `drawing`, `edges`, `farming`, `lava`, `memory`, `modapi`, `shapes`, `smoke`, `storage`, `workers`, `worldtypes`), then the mods suite. Record the unit count, the checks per e2e file, worst chunk work (under 50 ms), extrapolated memory (under 600 MB) and draw calls.
- [ ] **Step 4: The real desktop build.** `npm run build:linux`. With Playwright's `_electron` under `xvfb-run` (`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`), a fresh `--game-dir`, and a `--mods-manifest` file (`{ "schemaVersion": 1, "mods": [{ id, name, version, path, entrypoints }] }`, no `modApi` in it, as the launchers write it) listing `tests/mods/api13`, `tests/mods/api12`, `tests/mods/api13_broken` and, from the 16, `deepvein_ores`: the title shows `2.5.0-snapshot.7` and names the failed mod; in a new world `api13:pearl_ore` has tier 3 and its ore row is 150 to 190, `api12:old_pick` has tier 6 and its ore row is 148 to 184, and every Deepvein ore row is its `content.json` heights plus 144 (Review Focus 1: the build read each mod's own manifest); granting `first_pearl` writes `api13:first_pearl` into `<game dir>/data/achievements.json`; after a restart the title's panel reads `1 of 52`.
- [ ] **Step 5: The compatibility matrix.** For each of `v0.5.0` and `v0.6.0`: unpack that tag with `git -C /home/user/minecraft-2-launcher archive <tag> | tar -x -C <scratch>/<tag>` (the launcher repo itself is not changed), give it `node_modules` (link the repo's; `npm ci` there if a module is missing), serve `dist/launcher/` and the two content repositories from a local static server, and with that tag's `Launcher` and a fresh home: install `2.5.0-snapshot.7`, install Haven Unbound, confirm `modsFor` lists 16 mods with no issues against mod API 1.3.0, and launch. Then start the same command line under Playwright's `_electron` and check that all 16 are `ok`, a world opens with no errors, breaking a log earns First Timber, and all 9 mod ore rows are their `content.json` heights plus 144. Report per launcher: installed, resolved, launched, checked. What this container cannot run, to be said in the report: the launchers' own windows and packaged builds (AppImage, .deb, Windows and macOS), real downloads from GitHub (the local server stands in), and the launcher's self-update.
- [ ] **Step 6: Owner screenshots** under `BLOCKHAVEN_SHOTS`, with the `api13` mod loaded: a world with the mod's slab, stairs and a ripe crop; the inventory with the mod's helmet worn and its recipes in the book; the Achievements panel with the "Mods" group and a mod achievement earned; the title screen's panel with its total. Look at each; say where they are in the report.
- [ ] **Step 7: Commit** — `Blockhaven 2.5.0-snapshot.7`.

---

## Spec coverage

| Spec line (section 7) | Task |
| --- | --- |
| Shaped recipes (`pattern` + `key`), smelting recipes, fuels | 3 |
| Block shapes `slab` and `stairs`; armor items; crops (growth stages and drops) | 4 |
| Achievements (register and grant); listed while the mod is loaded | 5 |
| Read-only `api.world.height` and `api.world.seaLevel`; biome lookups by name | 2 |
| A `craft`/`smelt` event | 3 |
| Old `{ output, inputs }` recipes become shapeless grid recipes (table above four items) | Done in snapshot 4; pinned in 2 |
| Ore `minY`/`maxY` below 1.3 shifted by +144 | Done in snapshot 2 for every mod; made to depend on the declared version in 2 |
| Old tier numbers remapped | Done in snapshot 3; kept working once the game is 1.3 in 2 |
| `MOD_API_VERSION = '1.3.0'`; `^1.0`, `^1.1`, `^1.2` mods still load | 2, 8 |
| Modding-support repo: `docs/api.md`, `docs/versions.md`, `lib/api-versions.js` | 7 |
| The 16 mods checked | 2–6 (the mods suite in every task), 8 |
| Compatibility matrix: 16 mods, launchers 0.5.0 and 0.6.0 | 8 |
| Carried: snapshot 6 polish | 1 |
| Carried: clean failure and full rollback of every new registration | 2–5, 6 |
| Carried: mod achievement rows on both screens; names with markup as text | 5, 6 |
| Carried: the game's own achievements cannot be changed | 5 |
| Carried: bucket event, book-only recipes, `hurtMob`, `nameOf`, doors, light, Custom and Flat worlds | 3 (event), 7 and 8 (docs) |
| Snapshot 7: version, suites, desktop build, screenshots | 8 |

## Open questions

None block the work. Three calls the owner may want to look at, all in "Decisions": "biome lookups by name" is built as facts about a biome from its key, not a search for the nearest one; the five mod recipes that share a layout are documented rather than changed; and a mod's armor and crops do not count for the game's own achievements.

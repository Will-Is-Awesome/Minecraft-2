# Blockhaven 2.5 Section 5: Armor, Farming, Doors and Buckets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add farming (farmland, working hoes, six crops, foods), six armor sets with damage reduction and wear, doors, trapdoors and ladders with real collision, and iron buckets for water and lava; ship as `2.5.0-snapshot.5`.

**Architecture:** Everything a block must remember is in its block id: a crop's growth stage, wet or dry farmland, a door's half, facing, hinge and open state. Ids are saved as edits already, so nothing new is stored per block and the mesher (which runs in workers and sees only block defs) needs no new data. Thin panels are axis-aligned boxes in `src/shapes.js`, so the existing boxed mesh path, collision and ray cast handle them. Growth and wetness run on the existing random ticks. Each feature's rules live in a small module with no DOM (`src/farming.js`, `src/armor.js`, `src/doors.js`, `src/buckets.js`) that `src/main.js` wires to the mouse; the mod API stays 1.2.0.

**Tech Stack:** Browser ES modules, no bundler; Node's test runner for `tests/unit`; Playwright for `tests/e2e`.

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 5: armor, farming, doors and buckets (snapshot 5)".

## Global Constraints

- Block and item ids are append-only. New blocks are registered with `addBlock` after `CHEST_W` (16730), new items with `addItem` after `HOE_SKY` (323), in the order of this plan's tasks. No existing id, key or tile changes. New block tiles come from `newTile` (next free: 378, range 256..767); item sprites follow 816.
- No key may exist in both `B` and `I` (mods' `api.id('NAME')` looks in `B` first): crop blocks are `WHEAT_CROP_n`, the item is `WHEAT`.
- No build step, no new dependencies: plain ES modules that load in the browser and in Node tests.
- Saves are the seed plus the player's changed blocks. New save fields (`armor`, `growth`) are optional when reading; worlds from snapshots 1–4 open. `worlds.FORMAT` stays 2.
- Generation stays deterministic. New decor entries go at the **end** of a biome's decor list in `src/biomes.js`, so every feature that generates today keeps its column (`pickFeature` walks the list in order).
- Textures are 32×32, drawn by code in `src/textures.js`, original art in the existing style. No image files. Names, art and layouts are Blockhaven's own; do not copy another game's.
- `MOD_API_VERSION` stays `'1.2.0'`. All 16 mods load: `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` passes. Mods' `useItem` handlers run first and `preventDefault()` stops every new right-click action.
- Nothing per frame may scan loaded chunks. Crop growth and farmland wetness happen only in `onRandomTick`.
- Budgets hold: `tests/e2e/workers.mjs` worst chunk work under 50 ms in one task; memory under 600 MB extrapolated at render distance 32; one draw call per chunk (two with water).
- Tests: never `assert.deepEqual` large typed arrays (compare with `Buffer.equals`); only one browser can run at a time in this container, so run e2e files one after another and never run `npm test` during an e2e run.
- Commits: imperative subject, no model names in code or commit messages beyond the trailer the dispatch gives. Commit as soon as the suites pass.
- UI text is plain and short. The exact strings in this plan are used verbatim.

## Review Focus

1. **A door that cannot be whole.** Placed where the cell above is blocked or at the world top; one half broken; the block under it dug out; a mod overwriting one half. Expected: it is not placed and not used up, or both halves go and exactly one door drops (none in Creative); never half a door, never two. Pinned in Task 4.
2. **Armor and the items it is made of.** A piece that breaks in the middle of a hit; hits that land while the player is invulnerable; saving and reloading while wearing armor; dying; a save with no `armor` field or with something that is not armor in an armor slot. Expected: the breaking hit is still reduced, ignored hits wear nothing, worn pieces come back with their durability, nothing is duplicated or lost. Pinned in Task 3.
3. **Crops whose farmland goes away.** Jumped on, dug out from under them, or replaced. Expected: the crop pops off and drops what its stage drops, once; and a hungry player holding carrots can still plant them. Pinned in Task 1.
4. **A bucket used where it cannot work.** On flowing water or lava, with a full inventory and a stack of empty buckets, into the other fluid, in Creative. Expected: nothing is picked up from a flowing block; a filled bucket that does not fit drops at the feet; fluids never delete each other; Creative changes the world and not the stack. Pinned in Task 6.
5. **A ladder or panel at an awkward place.** A ladder whose wall is in the next chunk while that chunk is not loaded; its wall removed; a door or trapdoor toggled so that it would close on the player. Expected: the ladder stays while its wall cannot be seen, drops once when the wall really goes, and a panel that would overlap the player does not move. Pinned in Tasks 4 and 5.

---

### Task 1: Farmland, hoes and crops

**Files:**
- Create: `src/farming.js`
- Modify: `src/content.js` (`CROPS`), `src/blocks.js` (blocks, `blockDrops` rolls), `src/items.js` (items, drops), `src/biomes.js` and `src/features.js` (wild crops), `src/world.js` (crop support rule, saved sapling stages), `src/main.js` (hoe, planting, trample, `save.growth`), `src/textures.js` (32 block tiles, 9 sprites)
- Test: `tests/unit/farming.test.mjs` (new), `tests/unit/registry.test.mjs`, `tests/unit/content.test.mjs`, `tests/unit/growth.test.mjs`, `tests/unit/features.test.mjs`, `tests/e2e/farming.mjs` (new)

**Interfaces:**
- Consumes: `addBlock`, `newTile`, `plant`, `def` in `src/blocks.js`; `addItem` in `src/items.js`; `World.randomTicks`, `updateFall`, `onBlockBroken` in `src/world.js`; `useTool`, `placeBlock`, `updateUse` in `src/main.js`.
- Produces:
  - `CROPS` in `src/content.js`: rows `{ key, name, block, stages, seed, ripe, young, wild, wildDrops }` as in the table below (`seed` and drop ids are `I` keys; drops are `[key, min, max]`).
  - Blocks, registered in this order from 16731: `FARMLAND`, `FARMLAND_WET`, `WHEAT_CROP_0..3`, `CARROT_CROP_0..3`, `POTATO_CROP_0..3`, `TOMATO_CROP_0..3`, `FLAX_CROP_0..3`, `PUMPKIN_VINE_0..2`, `PUMPKIN`, `WILD_WHEAT`, `WILD_CARROT`, `WILD_POTATO`, `WILD_TOMATO`, `WILD_FLAX` (31 blocks, last 16761).
    - Farmland: full cubes, `farmland: true` (`wet: true` on the wet one), own top tile each, dirt sides and bottom, hardness 0.6, tool `shovel`, sound `dirt`, drop `B.DIRT`, `creative: false`.
    - Crop stages: cross plants with `crop: { key, stage, next }` (`next`: the next stage's id; `null` on the last stage of the five 4-stage crops; `B.PUMPKIN` on `PUMPKIN_VINE_2`), not replaceable, `creative: false`, one tile per stage.
    - `PUMPKIN`: cube with side and top tiles, hardness 1, tool `axe`, sound `wood`, category `plants`, drops itself. Wild crops: cross plants, category `plants`.
  - `blockDrops` understands `drop: { rolls: [[id, min, max, chance = 1], ...] }`: each roll that passes its chance gives `min + floor(rnd() * (max - min + 1))`, left out when 0.
  - Items, in this order from 324: `WHEAT_SEEDS`, `WHEAT`, `CARROT` (food 2, sat 1.2), `POTATO` (food 1, sat 0.6), `TOMATO_SEEDS`, `TOMATO` (food 2, sat 1.2), `FLAX_SEEDS`, `FLAX_FIBRE`, `PUMPKIN_SEEDS`. An item that plants has `plants: <stage 0 block id>`.
  - `src/farming.js` (imports `src/blocks.js` only; sets `onRandomTick` on farmland and crop defs when loaded; `src/world.js` imports it):
    - `WET_RANGE = 4`, `CROP_LIGHT = 9`, `CROP_CHANCE_WET = 0.6`, `CROP_CHANCE_DRY = 0.2`, `TRAMPLE_FALL = 1.1`.
    - `isFarmland(id) → boolean`; `isWet(world, x, y, z) → boolean`: any water (source or flowing) with `|dx| ≤ 4`, `|dz| ≤ 4` at `y` or `y + 1`.
    - `tillAt(world, x, y, z) → boolean`: `GRASS` or `DIRT` becomes `FARMLAND_WET` when `isWet`, else `FARMLAND`. The cell above must be air or a replaceable non-fluid block; a plant there is removed first and reported through `world.onBlockBroken`.
    - `tickFarmland(world, x, y, z)`: swaps wet and dry to match `isWet`. `tickCrop(world, x, y, z, rnd)`: with light (sky or block) of at least 9 in its own cell and farmland below, advances to `crop.next` when `rnd() <` 0.6 on wet farmland or 0.2 on dry.
    - `trample(world, x, y, z, fall) → boolean`: farmland at that cell becomes `DIRT` when `fall > 1.1`.
  - `World.updateFall`: a block with `crop` whose block below is not farmland is removed and reported through `onBlockBroken`.
  - `World.serializeGrowth() → object` and `World.loadGrowth(saved)`: the sapling stages as `{ "x,y,z": stage }`; loading keeps an entry only where the saved edits hold a sapling and the stage is a whole number from 1 to `SAPLING_STAGES - 1`. Saved as `save.growth`.
  - `main.js`: `placeableId(stack) → block id | null` (the stack's own id for a block, else the item's `plants`); a crop is placed only on farmland; holding right-click with a hoe on grass or dirt tills every 0.22 s (the block-placing rhythm), costs one durability and plays `dig` with `mat: 'dirt'`; `player.onLand` calls `trample` for the cell under the player's feet; `window.game.useHeld(hit?) → boolean` runs the right-click press on a look hit, for tests.

| Crop | Stage blocks | Seed item | Ripe drops | Unripe drops | Wild form and its drops |
| --- | --- | --- | --- | --- | --- |
| Wheat | `WHEAT_CROP_0..3` | `WHEAT_SEEDS` | Wheat 1, Wheat Seeds 1–3 | Wheat Seeds 1 | `WILD_WHEAT`: Wheat Seeds 1–2 |
| Carrot | `CARROT_CROP_0..3` | `CARROT` | Carrot 2–4 | Carrot 1 | `WILD_CARROT`: Carrot 1–2 |
| Potato | `POTATO_CROP_0..3` | `POTATO` | Potato 2–4 | Potato 1 | `WILD_POTATO`: Potato 1–2 |
| Tomato | `TOMATO_CROP_0..3` | `TOMATO_SEEDS` | Tomato 2–3, Tomato Seeds 1–2 | Tomato Seeds 1 | `WILD_TOMATO`: Tomato 1, Tomato Seeds 1–2 |
| Flax | `FLAX_CROP_0..3` | `FLAX_SEEDS` | Flax Fibre 1–2, Flax Seeds 1–3 | Flax Seeds 1 | `WILD_FLAX`: Flax Seeds 1–2 |
| Pumpkin | `PUMPKIN_VINE_0..2`, then `PUMPKIN` | `PUMPKIN_SEEDS` | the Pumpkin block | Pumpkin Seeds 1 | the `PUMPKIN` block itself |

Tall Grass drops Wheat Seeds 1 with chance 0.12 (it drops nothing today).

Wild crops, appended to the decor lists (chance per column): `wild_wheat` Plains 0.004, Meadow 0.003, Highland Steppe 0.003, Savanna 0.002; `wild_carrot` Forest 0.002, Birch Forest 0.002, Taiga 0.0015; `wild_potato` Mountains 0.002, Highland Steppe 0.002, Shrubland 0.002, Tundra 0.001; `wild_tomato` Rainforest 0.003, Savanna 0.002, Shrubland 0.002; `wild_flax` Meadow 0.004, Plains 0.002, Birch Forest 0.002; `wild_pumpkin` Amber Woods 0.003, Forest 0.001, Plains 0.001. All stand on the `GRASSY` ground set, plus `B.SNOW` for `wild_potato`.

- Decision: stages are block ids, not per-block data, so they are saved as edits and drawn by the workers with no new plumbing.
- Decision: growth timing. A cell gets a random tick every 68 s on average and a crop needs three advances: about 6 minutes on wet farmland, about 17 on dry. Light is the stored light level, so crops under open sky also grow at night, and torches (light 9 or more) grow crops underground.
- Decision: the pumpkin vine turns into the Pumpkin block in its own cell; there is no stem that keeps fruiting.
- Decision: farmland never reverts on its own and animals do not trample it. Only a landing of more than 1.1 blocks does: a jump (1.26) tramples, stepping down one block (1.0) does not.
- Decision: farmland is made with a hoe in any mode and is not in the creative palette.
- Decision: sapling stages are saved too (`save.growth`). Crops do not share the mechanism, but the fix is one optional field.
- Decision: a hungry player aiming at a valid planting spot plants; anywhere else the same right-click eats.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/farming.test.mjs` (flat world as in `growth.test.mjs`):
  - `a hoe target becomes farmland`: `tillAt` on grass and on dirt returns true and leaves `B.FARMLAND`; on stone, sand and coarse dirt returns false; with a stone block above returns false; with tall grass above the grass is gone and `onBlockBroken` was called once with `B.TALL_GRASS`.
  - `water within 4 blocks wets farmland`: water at `dx = 4` → `tillAt` leaves `B.FARMLAND_WET`; at `dx = 5` → `B.FARMLAND`; flowing water counts; water one block above counts, two above does not. Removing the water and calling `tickFarmland` gives `B.FARMLAND`; putting it back gives `B.FARMLAND_WET`.
  - `a crop advances on wet farmland faster than on dry`: `tickCrop` with `rnd = () => 0.5` advances `WHEAT_CROP_0` on wet farmland and not on dry; with `() => 0.1` advances on both; with light 8 (roof on, no torch) advances on neither; with a torch beside it advances.
  - `every crop reaches its last stage and stops`: for each `CROPS` row, three advances from stage 0 give the last stage block (the Pumpkin vine gives `B.PUMPKIN`), and a fourth changes nothing.
  - `crops grow through random ticks`: 16 wheat on wet farmland are all `WHEAT_CROP_3` within 60000 `randomTicks(0.05, 0, 0, rnd)` calls with a seeded generator.
  - `drops`: for each row, `blockDrops` of the last stage with `() => 0` and `() => 0.999` gives the table's minimum and maximum; stage 0 gives the unripe drop; `blockDrops(B.TALL_GRASS, () => 0.11)` is `[[I.WHEAT_SEEDS, 1]]` and with `() => 0.12` is `[]`.
  - `a crop whose farmland goes pops off once` (Review Focus 3): ripe wheat on farmland; (a) `trample(..., 1.26)` then `world.tick(0.05)`: the cell below is `B.DIRT`, the crop cell is air, `onBlockBroken` was called exactly once with `B.WHEAT_CROP_3`; (b) the same after `setBlock` of the farmland to air; (c) to stone. `trample(..., 1.0)` changes nothing.
  - `a crop cannot stand on dirt`: `setBlock` of a crop onto grass, then a tick, leaves air.
  - `stages survive a save`: a world with `WHEAT_CROP_2` and `FARMLAND_WET`, rebuilt from `serializeMods()`, has the same two ids.
- [ ] **Step 2: Extend the existing tests**:
  - `registry.test.mjs`: the pinned key list gains the 31 keys in order; `B.FARMLAND === 16731`, `B.WILD_FLAX === 16761`; `I.WHEAT_SEEDS === 324`, `I.PUMPKIN_SEEDS === 332`; no key is in both `B` and `I`.
  - `content.test.mjs`: the creative palette gains exactly `B.PUMPKIN`, the five wild crops and the nine items; the reachability helper follows `plants` (an item that plants gives the drops of every stage of its crop, and `B.PUMPKIN` for the vine) and the missing list is unchanged.
  - `growth.test.mjs`: `sapling stages survive a save`: advance a sapling to stage 2, `loadGrowth(serializeGrowth())` on a world built from the same edits, one more advance grows the tree; an entry at a cell that is not a sapling, or with stage 0, 3 or `"x"`, is dropped.
  - `features.test.mjs`: every wild crop and the Pumpkin generate in at least one of their biomes over a sampled area; a chunk generated before and after this task has the same trees (compare the positions of log blocks in a fixed Forest chunk against a list recorded before the change).
- [ ] **Step 3: Run** `npm test` — expected: the new tests fail (`src/farming.js` not found, unknown keys).
- [ ] **Step 4: Implement** `CROPS`, the blocks, items, drops, `src/farming.js`, the `World` changes, the decor entries and textures.
- [ ] **Step 5: Wire `main.js`**: hoe, `placeableId`, the planting rule, trample, `save.growth`, `useHeld`.
- [ ] **Step 6: Write `tests/e2e/farming.mjs`**: give a stone hoe and wheat seeds; `useHeld` on grass next to water → wet farmland and the hoe's durability is one lower; plant on it → `WHEAT_CROP_0` and one seed fewer; planting on grass does nothing; with hunger 10 and carrots held, right-click on farmland plants and on stone eats; set the crop to stage 3, break it → wheat and seeds on the ground; jump on the farmland → dirt and the crop's drops; save, reload: the stage block and farmland are as left; no errors logged.
- [ ] **Step 7: Run** `npm test`, `node tests/e2e/farming.mjs`, then `node tools/atlas-sheet.mjs` and look at the new tiles. Expected: all pass; each crop reads as four distinct heights, wet farmland is clearly darker than dry.
- [ ] **Step 8: Commit** — `Farmland, working hoes and six crops`.

---

### Task 2: Foods and what the crops make

**Files:**
- Modify: `src/items.js`, `src/recipes.js`, `src/main.js` (eating gives back the container), `src/textures.js` (6 sprites)
- Test: `tests/unit/recipes.test.mjs`, `tests/unit/content.test.mjs`, `tests/unit/crafting.test.mjs`, `tests/e2e/farming.mjs`

**Interfaces:**
- Consumes: the Task 1 items; `shaped`, `shapeless`, `SMELTS`, `ANY_PLANKS` in `src/recipes.js`.
- Produces:
  - Items, in this order from 333: `BREAD` (food 5, sat 6), `BAKED_POTATO` (5, 5), `ROASTED_CARROT` (4, 4.8), `BOWL`, `TOMATO_SOUP` (7, 8.4; stack 16; `returns: I.BOWL`), `PUMPKIN_PIE` (8, 6.4).
  - An item's `returns: <item id>`: what is left when one is used up. `Inventory.useUp(slot) → stack | null`: takes one from the slot; the returned item goes into that slot when it is now empty, else anywhere in the inventory; gives back what did not fit. Eating calls it and drops the result at the player's feet.
  - Recipes: Bread = `WWW` (three Wheat in a row) → 1; Bowl = `P P` / ` P ` (any planks) → 4; Tomato Soup = shapeless Bowl + 3 Tomato → 1; Pumpkin Pie = shapeless Pumpkin + 2 Wheat → 1; Pumpkin Seeds = shapeless Pumpkin → 4.
  - Smelts: Potato → Baked Potato; Carrot → Roasted Carrot.

- Decision: soup comes in a bowl that is given back, the one intermediate part this section adds. The same `returns` field carries the empty bucket in Task 6.
- Decision: Flax Fibre has one use in this snapshot, stitching leather armor (Task 3).

- [ ] **Step 1: Write the failing tests**: each recipe above matches when laid out, and `no two recipes match the same grid` still passes; `needsTable` is false for Tomato Soup and Pumpkin Pie and true for Bread; `smeltResult(I.POTATO)` is `[I.BAKED_POTATO, 1]` and `smeltResult(I.CARROT)` is `[I.ROASTED_CARROT, 1]`; `useUp` on a stack of one soup leaves a Bowl in that slot; on a stack of three with a free slot leaves two soups and one Bowl; with no free slot returns `{ id: I.BOWL, count: 1 }`; on an apple leaves nothing behind; the reachability missing list is unchanged and `I.TOMATO_SOUP`, `I.PUMPKIN_PIE`, `I.BREAD` are reachable; the ids are 333 to 338 in the order given.
- [ ] **Step 2: Run** `npm test` — expected: the new assertions fail.
- [ ] **Step 3: Implement** the items, recipes, smelts, `useUp` and the eating path.
- [ ] **Step 4: Extend `tests/e2e/farming.mjs`**: craft Bread from the book at a crafting table; smelt a Potato; eat Tomato Soup with a full inventory → hunger rises by 7 and one Bowl item entity is at the player.
- [ ] **Step 5: Run** `npm test`, `node tests/e2e/farming.mjs` — expected: all pass.
- [ ] **Step 6: Commit** — `Bread, soup, pie and baked crops`.

---

### Task 3: Armor

**Files:**
- Create: `src/armor.js`
- Modify: `src/content.js` (`ARMOR_SETS`), `src/items.js` (items, `maxDur`, `Inventory.armor`), `src/screens.js` (`makeStack` uses `maxDur`), `src/recipes.js`, `src/player.js`, `src/entities.js` (Hide, damage cause), `src/main.js` (save, load, wiring, break toast), `src/ui.js`, `index.html`, `style.css`, `src/textures.js` (24 sprites, shield HUD icon)
- Test: `tests/unit/armor.test.mjs` (new), `tests/unit/entities.test.mjs`, `tests/unit/recipes.test.mjs`, `tests/unit/content.test.mjs`, `tests/unit/crafting.test.mjs`, `tests/e2e/armor.mjs` (new)

**Interfaces:**
- Consumes: `I.FLAX_FIBRE` (Task 1); `I.LEATHER` and the ingots; `clickSlot`, `quickMove` and slot refs with `accepts`; `Player.damage(amount, knock, cause, force)`.
- Produces:
  - `ARMOR_SETS` in `src/content.js`, in this order: `{ key, name, material, points: [helmet, chestplate, leggings, boots], dur }` from the table. `ARMOR_PIECES = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS']`, durability factors `[1, 1.5, 1.3, 1.1]` (rounded).
  - Items from 339, set by set and piece by piece: `HELMET_LEATHER`, `CHESTPLATE_LEATHER`, `LEGGINGS_LEATHER`, `BOOTS_LEATHER`, then `_COPPER`, `_BRONZE`, `_IRON`, `_SKY`, `_EMBER` (24 items, last `BOOTS_EMBER` = 362). Each has `stack: 1`, `category: 'tools'` and `armor: { slot: 0..3, points, dur }`; named `<Set> Helmet`, `Chestplate`, `Leggings`, `Boots`.
  - `maxDur(id) → number | undefined` in `src/items.js` (a tool's or an armor piece's); `makeStack`, `Inventory.addTo` and the durability bar use it.
  - `Inventory.armor: (stack | null)[4]`; `new Inventory(saved, seen, armor)`; `serializeArmor()`. `serialize()` is unchanged. `take`, `remove` and `countOf` never touch armor; `noteHeld` includes it. Loading puts a stack in slot `i` only if it is armor for that slot; `Inventory.misplaced: stack[]` holds the rest for the caller to give back.
  - `src/armor.js`: `REDUCED = new Set(['mob', 'fall', 'lava', 'cactus'])`; `armorPoints(stacks) → 0..20`; `class Armor { constructor(stacks); points(); absorb(amount, cause) → { dealt, broke: stack[] } }`.
  - `Player.armor: Armor | null`. `Player.damage` calls `absorb` after its own early returns. Causes passed by callers: `'mob'` (entities), `'fall'`, `'cactus'`, `'lava'`, `'drown'`, `'starve'`, `'void'`; a mod's `api.player.damage` passes none.
  - A Bramblebuck drops Hide 1–2 as well as its meat.
  - Save: `save.armor = inv.serializeArmor()`.
  - UI: in Survival, a column of four slots left of the inventory grid (`id="armor-slots"`, titles `Helmet`, `Chestplate`, `Leggings`, `Boots` when empty); shift-click on armor in the inventory moves it to its empty slot, shift-click on a worn piece moves it to the inventory. HUD: `id="armor"` in the left cell of the stat row above the hearts: ten shields, each two points (full, half, empty), hidden at 0 points. Toast when a piece breaks: `Your <item name> broke!`.

| Set | Material | Helmet | Chestplate | Leggings | Boots | Points | Reduction | Durability (H / C / L / B) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Leather | Leather + Flax Fibre | 1 | 2 | 2 | 1 | 6 | 24% | 50 / 75 / 65 / 55 |
| Copper | Copper Ingot | 1 | 3 | 3 | 1 | 8 | 32% | 90 / 135 / 117 / 99 |
| Bronze | Bronze Ingot | 2 | 4 | 3 | 1 | 10 | 40% | 140 / 210 / 182 / 154 |
| Iron | Iron Ingot | 2 | 5 | 4 | 2 | 13 | 52% | 200 / 300 / 260 / 220 |
| Skyglass | Skyglass Shard | 3 | 6 | 5 | 2 | 16 | 64% | 340 / 510 / 442 / 374 |
| Emberforged | Embersteel Ingot | 4 | 7 | 6 | 3 | 20 | 80% | 520 / 780 / 676 / 572 |

**Damage formula.** Each point removes 4% (1/25). For a cause in `REDUCED` and a whole-number `amount`: `n = amount * (25 - points) + carry`; `dealt = floor(n / 25)`; `carry = n % 25` (whole numbers, kept on the `Armor` between hits, so no rounding drift). Then every worn piece loses `max(1, floor(amount / 4))` durability; a piece at 0 or below is removed and listed in `broke`. Other causes: `dealt = amount`, no wear. A hit reduced to 0 still knocks back, wears the armor and starts the 0.5 s of invulnerability, but does not flash or play the hurt sound.

**Recipes** (M is the set's material): Helmet `MMM` / `M M`; Chestplate `M M` / `MMM` / `MMM`; Leggings `MMM` / `M M` / `M M`; Boots `M M` / `M M`. Leather pieces put one Flax Fibre (F) in the gap: `LLL` / `LFL`; `LFL` / `LLL` / `LLL`; `LLL` / `LFL` / `L L`; `LFL` / `L L`.

- Decision: the tasks are ordered farming, foods, armor (not armor first) because leather armor needs Flax Fibre.
- Decision: cactus damage is reduced like a mob's; the void, drowning, starving and damage dealt by mods are not.
- Decision: armor is kept on death, as the inventory is today, and stays worn in Creative (where the slots are not shown).
- Decision: armor is put on in the inventory screen only; right-clicking with a piece in hand does nothing.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/armor.test.mjs`:
  - `points`: each set's four pieces total the table's Points; a full emberforged set is 20; an empty set is 0; a mixed set adds up.
  - `a full emberforged set lets through 20%`: ten `absorb(3, 'mob')` calls deal 6 in total, as 0, 1, 0, 1, 1, 0, 1, 0, 1, 1.
  - `leather`: `absorb(10, 'fall')` with the full leather set deals 7, the next deals 8 (carry 15, then 5).
  - `drowning, starving, the void and unnamed causes are not reduced and wear nothing`.
  - `wear`: `absorb(3, 'mob')` takes 1 from each worn piece; `absorb(12, 'fall')` takes 3; an empty slot is skipped.
  - `a piece that breaks still protects for that hit` (Review Focus 2): a full iron set whose helmet has 1 durability left; `absorb(5, 'mob')` deals `floor(5 * 12 / 25) = 2`, `broke` holds the helmet, slot 0 is `null`, and `points()` is now 11.
  - `Player.damage wears nothing while invulnerable`: two `damage(3, null, 'mob')` calls in a row change durability once and health once.
  - `a hit reduced to 0 does not call onHurt and does set invuln`.
  - `armor survives a save`: `new Inventory(inv.serialize(), [...inv.seen], inv.serializeArmor())` has the same four stacks with their `dur`; a save with no armor gives four empty slots; a pickaxe in slot 0, boots in slot 0 and an unknown id are not worn, and the first two are in `misplaced`.
  - `take, remove and countOf leave worn armor alone`.
  - `clickSlot` on an armor ref refuses a piece for another slot and a non-armor item; `quickMove` from the inventory with the armor refs first puts a helmet in the helmet slot, and into the hotbar when that slot is taken.
- [ ] **Step 2: Extend the existing tests**: `entities.test.mjs` — over 200 Bramblebuck kills every kill drops 1 or 2 Hide and both counts occur; `recipes.test.mjs` — all 24 pieces match their pattern and nothing else does, and a crafted piece has full durability; `content.test.mjs` — `MOB_DROPS` gains `I.HIDE` and the missing list becomes `['B.WATER', 'B.EMBERGLASS']`; `I.HELMET_LEATHER === 339`, `I.BOOTS_EMBER === 362`.
- [ ] **Step 3: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 4: Implement** `ARMOR_SETS`, the items, `src/armor.js`, the `Inventory` and `Player` changes, the causes at every `damage` call, Hide, and the recipes.
- [ ] **Step 5: Implement the UI and the save**: armor slots, shields, the break toast, `save.armor`, and on load giving `misplaced` stacks back to the inventory or dropping them at the player's feet.
- [ ] **Step 6: Write `tests/e2e/armor.mjs`**: give a full iron set; shift-click each piece → four armor slots filled and `#armor` shows 6 full shields and one half; `player.damage(5, null, 'mob')` → health 18; `player.damage(2, null, 'drown')` after the invulnerability → health 16; save, reload → the same pieces with the same durability and the same shields; set health to 0 and respawn → the armor is still worn; switch to Creative and back → still worn; a helmet with 1 durability breaks on the next hit, the toast reads `Your Iron Helmet broke!` and the count of every other item is unchanged; a snapshot 4 save (no `armor`) opens with no errors and no shields.
- [ ] **Step 7: Run** `npm test`, `node tests/e2e/armor.mjs`; take a screenshot of the inventory with armor on and of the HUD and look at them.
- [ ] **Step 8: Commit** — `Six armor sets that reduce damage and wear out`.

---

### Task 4: Thin panels and doors

**Files:**
- Create: `src/doors.js`
- Modify: `src/shapes.js`, `src/blocks.js`, `src/mesher.js`, `src/textures.js` (18 tiles; `itemIcon` uses `def.icon`), `src/world.js` (door rule in `updateFall`, `scheduleAround`), `src/main.js` (placement, toggle, `pickBlock`, `window.game.audio`), `src/audio.js` (`door`), `src/recipes.js`
- Test: `tests/unit/shapes.test.mjs`, `tests/unit/mesher.test.mjs`, `tests/unit/registry.test.mjs`, `tests/unit/doors.test.mjs` (new), `tests/unit/recipes.test.mjs`, `tests/e2e/doors.mjs` (new)

**Interfaces:**
- Consumes: `shapeBoxes`, `shapeFaces`, `coverMask` in `src/shapes.js`; `refreshBlock`, `addBlock`, `BOXES`, `COVER` in `src/blocks.js`; the boxed path in `src/mesher.js`; `Body.eachBox` and `raycast` in `src/physics.js` (unchanged: they read `BOXES`); `placement`, `placeBlock`, `opensScreen` in `src/main.js`.
- Produces:
  - `src/shapes.js`: `THIN = new Set(['door', 'trapdoor', 'ladder'])`; `PANEL` (3 px thick, full height): `n` `[[0,0,0],[1,1,3/16]]`, `e` `[[13/16,0,0],[1,1,1]]`, `s` `[[0,0,13/16],[1,1,1]]`, `w` `[[0,0,0],[3/16,1,1]]`. `shapeBoxes` for `shape: 'door'` returns `[PANEL[side]]`, where `side` is `facing` when closed and, when open, the side to the left of `facing` for `hinge: 'l'` (n→e, e→s, s→w, w→n) or to its right for `hinge: 'r'`.
  - `facing` is the side of the cell the closed door lies on, which is the side the player placed it from. Left and right are as seen from that side, looking at the door.
  - Thin blocks: `opaque: false`, `solid: true`, `lightOp: 0`; `COVER[id]` is 0 (nothing attaches to them) and the mesher's `hides[id]` is 0 (they never hide a neighbour's face). `SHAPE` in `src/mesher.js` maps all three to the boxed path.
  - `src/blocks.js`: `addDoor(key, name, opts) → id` registers 32 blocks in this order: half (`L` lower, `U` upper), then facing (`N`, `E`, `S`, `W`), then hinge (`L`, `R`), then closed `C` / open `O`; keys `<KEY>_<half><facing><hinge><state>`, for example `OAK_DOOR_LNLC`. `B[key]` is the first. Each def has `door: true`, `state: { half, facing, hinge, open }`, `variants` (shared) and `item` (the id held in the inventory: the first); only the first is in the creative palette; lower halves drop `item`, upper halves drop nothing; `toggle: true`; `icon`: the upper tile.
  - `withState(id, changes) → id`: the block of the same kind with those `state` fields changed, for any block with `variants`.
  - Doors, registered in this order from 16762: `OAK_DOOR`, `BIRCH_DOOR`, `PINE_DOOR`, `REDWOOD_DOOR`, `ACACIA_DOOR`, `PALM_DOOR`, `MANGROVE_DOOR`, `MAPLE_DOOR`, `IRON_DOOR` (288 blocks, last 17049). Wood: hardness 3, tool `axe`, sound `wood`, category `wood`. Iron: hardness 5, tool `pickaxe`, sound `stone`, category `utility`. No tier on any of them. Two tiles per kind (upper, lower).
  - `src/doors.js`:
    - `doorPlacement(world, hit, id, look) → { lower: { p, id }, upper: { p, id } } | null`: `p` is the placement cell as for any block; needs a whole top face below, both cells replaceable and `p.y + 1` inside the world. `facing = facingFromLook(-look.x, -look.z)`. Hinge: if a door with the same facing stands in the cell on exactly one side, the far side from it; else the half of the cell's width the aim point is in.
    - `toggleAt(world, x, y, z, blocked) → { open: boolean } | null`: flips `open` on a block with `toggle`, and on a door's other half; `blocked(p, boxes)` (does the player or a mob overlap?) is asked for each new panel first, and a yes changes nothing.
  - `World.updateFall`: a lower door half needs a whole top face below and the same kind's upper half above; an upper half needs the same kind's lower half below. Otherwise it is removed and reported through `onBlockBroken`. `scheduleAround` also queues the cell below when it holds a door.
  - `main.js`: a right-click press on a block with `toggle` (not sneaking) calls `toggleAt` and plays `door` (`{ mat: 'wood' | 'metal', open, pos }`), and a held right-click does not build onto it; `placement` returns `also: { p, id }` for the upper half and `placeBlock` checks and sets both; `pickBlock` picks `def.item` when a block has one; `window.game.audio`.
  - Recipes: `PP` / `PP` / `PP` of one species' planks → 3 of its door; the same with Iron Ingots → 3 Iron Doors.

- Decision: 32 ids a door instead of per-block data; 451 ids for this whole section out of 7,845 free.
- Decision: doors and trapdoors let light through whether open or closed, and nothing (torches, ladders) attaches to them.
- Decision: door art is symmetric left to right (a centred pull), because the boxed mesh maps a tile by position and a hinge on the other side would otherwise mirror it.
- Decision: iron doors differ in hardness only; any tool or a bare hand breaks any door and gets it back.
- Decision: a door item is the block id of its first state, shown as a flat icon, and stacks to 64 like other blocks.

- [ ] **Step 1: Write the failing unit tests**:
  - `shapes.test.mjs`: the door boxes for `n` closed, `n` open with hinge `l` (the `e` panel) and hinge `r` (the `w` panel), and all sixteen states lie on a cell edge and are 3/16 thick; `coverMask` is not used for them: `COVER[B.OAK_DOOR] === 0` and `solidFace(B.OAK_DOOR, fi)` is false for all six faces.
  - `mesher.test.mjs`: a stone cube beside a closed door still has its face on that side in the mesh; a door's own mesh has six faces; a door at a section border (x = 15, and y = 15 with its upper half in the next section) meshes both halves.
  - `registry.test.mjs`: the pinned list gains the 288 keys, built in the test from literal arrays in the order above; `B.OAK_DOOR === 16762`, `B.IRON_DOOR === 17018`; `withState(B.OAK_DOOR, { open: true })` is the key `OAK_DOOR_LNLO`; only nine new palette entries.
  - `tests/unit/doors.test.mjs`:
    - `a door is two blocks`: `doorPlacement` on flat ground gives the lower and upper ids of one kind with the same facing and hinge; looking south from the north gives `facing: 'n'`.
    - `the hinge follows the aim point, and pairs with a neighbour`: aim at the left and right halves; a second door beside the first gets the opposite hinge.
    - `a door that cannot be whole is not placed` (Review Focus 1): a block in the upper cell, the world top, a bottom slab below, water in the lower cell is fine (replaceable) → `null`, `null`, `null`, placed.
    - `one door drops however it goes`: for each of: break the lower half, break the upper half, remove the block below, `setBlock` stone over the upper half — after `world.tick(0.05)` neither cell holds a door and the `blockDrops` of everything reported through `onBlockBroken`, plus those of the half the test itself broke, total exactly one door. With `setBlock` stone over the lower half the upper half goes and the total is zero (the door was replaced, not broken).
    - `toggling moves both halves and is saved`: `toggleAt` on either half opens both; a world rebuilt from `serializeMods()` has the open ids; toggling again closes both.
    - `a panel does not close on a body` (Review Focus 5): with `blocked` returning true, `toggleAt` returns `null` and both ids are unchanged.
    - `a closed door blocks and an open one lets through`: a `Body` walking north to south through the doorway stops at the panel when closed and passes when open; it cannot pass a closed door at a chunk border (x = 15 / 16) either.
    - `water flows around a door, not through its cell`.
  - `recipes.test.mjs`: each of the nine door recipes matches only its own door.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** `THIN`, `PANEL`, the door boxes, `addDoor`, `withState`, the mesher flags and the nine doors with their tiles.
- [ ] **Step 4: Implement** `src/doors.js`, the `World` rule, the recipes, the sound and the `main.js` wiring.
- [ ] **Step 5: Write `tests/e2e/doors.mjs`**: place an Oak Door by right-click on the ground → two blocks, one door fewer; walk into it: the player stops; right-click: it opens, `audio.play` was called with `door`, and the player walks through; a placement under a low ceiling places nothing and uses nothing; break the upper half in Survival → one door item entity; stand in the doorway and right-click the open door → it stays open; save and reload with a door open → still open; the outline box matches the panel (`lookHit().block.box`); the crafting book makes three doors from six planks.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/doors.mjs`, `node tests/e2e/workers.mjs`; take screenshots of a closed and an open door of two species and the iron door, and look at them. Expected: all pass; chunk work stays under 50 ms.
- [ ] **Step 7: Commit** — `Doors that open, close and keep their state`.

---

### Task 5: Trapdoors and ladders

**Files:**
- Modify: `src/shapes.js`, `src/blocks.js`, `src/doors.js`, `src/player.js` (climbing), `src/world.js` (unloaded wall), `src/main.js` (placement), `src/recipes.js`, `src/textures.js` (9 tiles)
- Test: `tests/unit/shapes.test.mjs`, `tests/unit/registry.test.mjs`, `tests/unit/doors.test.mjs`, `tests/unit/climbing.test.mjs` (new), `tests/unit/mesher.test.mjs`, `tests/e2e/doors.mjs`

**Interfaces:**
- Consumes: `THIN`, `PANEL`, `withState`, `toggleAt`, `addFacing`, the `attach` rule in `World.updateFall` (wall torches), `solidFace`, `faceOf` (Task 4 and before).
- Produces:
  - `shapeBoxes`: `shape: 'trapdoor'` is `[PANEL[facing]]` when open, else the flat hatch: `bottom` `[[0,0,0],[1,3/16,1]]`, `top` `[[0,13/16,0],[1,1,1]]`. `shape: 'ladder'` is a 2 px panel on its wall's side: `n` `[[0,0,0],[1,1,2/16]]`, `e` `[[14/16,0,0],[1,1,1]]`, `s` `[[0,0,14/16],[1,1,1]]`, `w` `[[0,0,0],[2/16,1,1]]`.
  - `addTrapdoor(key, name, opts) → id`: 16 blocks, in order half (`B` bottom, `T` top), facing (`N`, `E`, `S`, `W`), closed `C` / open `O`; keys such as `OAK_TRAPDOOR_BNC`; `state: { half, facing, open }`, `variants`, `item`, `toggle: true`, every state drops `item`. `facing` is the side the hatch stands against when open.
  - Trapdoors from 17050, in `WOODS` order: `OAK_TRAPDOOR` … `MAPLE_TRAPDOOR` (128 blocks, last 17177); hardness 3, tool `axe`, sound `wood`, category `wood`, one tile each.
  - `LADDER` through `addFacing('LADDER', ...)`: `LADDER_N`, `LADDER_E`, `LADDER_S`, `LADDER_W` (17178..17181), named by the side its wall is on; `shape: 'ladder'`, `attach` pointing at the wall (`n`: `[0, -1]`), `climb: true`, `cutout` tile, hardness 0.4, tool `axe`, sound `wood`, category `utility`.
  - Placement (`main.js`): a trapdoor takes the top half when the click is on an underside or the upper half of a side face (as slabs do); its `facing` is the clicked block's side for a side face, else `facingFromLook(look.x, look.z)`. A ladder goes only against a side face that is whole (`solidFace`), in the cell in front of it; clicks on tops and undersides place nothing.
  - `World.updateFall`: a block with `attach` is left alone while the chunk holding its wall is not loaded (`state < LIT`). This covers wall torches too.
  - `src/player.js`: `CLIMB_SPEED = 3` (blocks per second); `Player.onLadder: boolean` (the body touches a block with `climb`, not flying, not in a fluid). On a ladder there is no gravity: vertical speed is `+3` while jump is held or the player is pushing forward against a wall, `0` while sneaking, otherwise `-3`; `fallDist` is 0.
  - Recipes: `PPP` / `PPP` of one species' planks → 2 of its trapdoor; `S S` / `SSS` / `S S` (sticks) → 3 Ladders.

- Decision: trapdoors need no support and stay when the block beside them goes; ladders need their wall, like wall torches.
- Decision: a ladder is a solid 2 px panel (real collision, as the spec asks); the player climbs by being in its cell, so the panel only keeps bodies off the wall.
- Decision: climbing costs no hunger, and open trapdoors are not climbable.

- [ ] **Step 1: Write the failing unit tests**:
  - `shapes.test.mjs` and `registry.test.mjs`: the hatch and ladder boxes above; an open trapdoor's box equals the door panel of its facing; `B.OAK_TRAPDOOR === 17050`, `B.LADDER === B.LADDER_N === 17178`, `B.LADDER_W === 17181`; nine new palette entries (eight trapdoors, one ladder).
  - `mesher.test.mjs`: a stone cube behind a ladder and under a closed bottom trapdoor keeps its face (a culled face would show as a hole through the rungs).
  - `doors.test.mjs`: `toggleAt` on a bottom trapdoor facing `e` stands it against the east side and back; a body walks over a closed bottom trapdoor (3 px step), stands on a closed top one, and falls through an open one; the state survives `serializeMods()`; breaking any state drops one trapdoor.
  - `tests/unit/climbing.test.mjs` (a real `World` and `Player`, stepped at 1/60 s):
    - `holding forward climbs a five-block ladder onto the wall`: within 5 s the player stands on top of the wall, `onGround`.
    - `the climb is 3 blocks a second`: after 1 s of climbing the feet are 3 ± 0.2 higher.
    - `sneaking holds still; letting go slides down at 3 blocks a second and does not hurt`: a 12-block descent in Survival ends with health 20.
    - `no ladder, no climb`: the same wall without the ladder is not climbed.
    - `a ladder drops once when its wall goes`: remove the wall block, tick → air and one `onBlockBroken` call with a ladder id.
    - `a ladder at a chunk border` (Review Focus 5): ladder at x = 15 on a wall at x = 16; it is climbed; with chunk (1, 0) never loaded, a `setBlock` next to the ladder and a tick leave it in place; once the chunk is loaded and the wall is air, the next update removes it.
    - `a ladder cannot hang on a door, a slab's open side or air`: placement gives `null`.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** the shapes, `addTrapdoor`, the blocks and tiles, placement, the `attach` guard and the recipes.
- [ ] **Step 4: Implement climbing** in `Player.update`.
- [ ] **Step 5: Extend `tests/e2e/doors.mjs`**: build a 6-block pillar, place six ladders by right-click on its side, hold forward → the player ends on top; place a trapdoor over a hole, stand on it, open it → the player falls through; a ladder's outline box is the 2 px panel; no errors logged.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/doors.mjs`, `node tests/e2e/shapes.mjs`; take a screenshot of a ladder on a wall with a torch nearby and of an open and a closed trapdoor, and look at them.
- [ ] **Step 7: Commit** — `Trapdoors and climbable ladders`.

---

### Task 6: Buckets

**Files:**
- Create: `src/buckets.js`
- Modify: `src/items.js` (3 items), `src/recipes.js` (recipe, fuel, `fuelReturn`), `src/blockdata.js` (fuel that returns a container), `src/physics.js` (`raycastSource`), `src/main.js`, `src/textures.js` (3 sprites)
- Test: `tests/unit/buckets.test.mjs` (new), `tests/unit/blockdata.test.mjs`, `tests/unit/recipes.test.mjs`, `tests/unit/content.test.mjs`, `tests/unit/farming.test.mjs`, `tests/e2e/buckets.mjs` (new)

**Interfaces:**
- Consumes: an item's `returns` (Task 2); `isWet`, `tickFarmland` (Task 1); `light(f)` and `stepFurnace` in `src/blockdata.js`; `FUELS`, `fuelTime`; `World.setBlock`, `hardenLava`, `onBlockBroken`.
- Produces:
  - Items from 363: `BUCKET` (`Iron Bucket`, stack 16), `WATER_BUCKET` (`Water Bucket`, stack 1, `returns: I.BUCKET`, `pours: B.WATER`), `LAVA_BUCKET` (`Lava Bucket`, stack 1, `returns: I.BUCKET`, `pours: B.LAVA`). `BUCKET` has `scoops: true`.
  - Recipe: `I I` / ` I ` (Iron Ingots) → 1 Iron Bucket.
  - `FUELS.set(I.LAVA_BUCKET, 800)` (the longest: a Block of Coal is 576). `fuelReturn(id) → item id | null` in `src/recipes.js`: the item's `returns`.
  - `src/blockdata.js`: when a fuel with a `fuelReturn` is lit, the fuel slot then holds one of the returned item. Such a fuel is lit only from a stack of one.
  - `raycastSource(world, origin, dir, maxDist) → { x, y, z, id } | null` in `src/physics.js`: the first water or lava **source** on the ray before any block the ordinary ray cast would hit; flowing fluid is passed through.
  - `src/buckets.js`:
    - `scoop(world, eye, dir, reach) → { x, y, z, filled: item id } | null`: sets the source cell to air and says which bucket it fills (`I.WATER_BUCKET` or `I.LAVA_BUCKET`).
    - `pour(world, hit, fluid) → [x, y, z] | null`: the cell is the one a block would be placed in. It must be air, a plant (removed and reported through `onBlockBroken` for water; burned with no drops for lava) or the same fluid flowing; a source of the same fluid, the other fluid, or anything else gives `null`.
  - `main.js`, on a right-click **press** only: an empty bucket scoops; the stack loses one and the filled bucket goes into that slot when the stack is now empty, else into the inventory, else to the player's feet. A full bucket pours and the slot becomes an Iron Bucket. In Creative the world changes and the stack does not. Sounds: `splash` for water, `place` with `mat: 'stone'` for lava.

- Decision: lava bucket burn time 800 s (100 items).
- Decision: taking a source leaves a hole that the neighbours' flow fills; sources never re-form, so water is not infinite.
- Decision: a bucket is never emptied into the other fluid; lava next to water hardens by the existing rule.
- Decision: buckets act once per click, not while the button is held, so one click cannot fill and empty.

- [ ] **Step 1: Write the failing unit tests**:
  - `blockdata.test.mjs`: `a lava bucket burns 800 s and leaves the bucket`: 1 Raw Iron + 1 Lava Bucket; after 8 s the output is 1 Iron Ingot, the fuel slot is `{ id: I.BUCKET, count: 1 }`, `burn` is 792; `remove` hands back the bucket once; a furnace with nothing to smelt does not light the bucket; `serialize` and load mid-burn keep the bucket and the burn; `one lava bucket smelts 100 items` (100 Raw Iron in two stacks fed in turn).
  - `recipes.test.mjs`: the bucket recipe matches and the Bowl recipe (same shape, planks) still matches only the Bowl; `fuelTime(I.LAVA_BUCKET) === 800` and it is the largest value in `FUELS`; `fuelReturn(I.LAVA_BUCKET) === I.BUCKET`, `fuelReturn(I.COAL) === null`; `stackLimit` is 16, 1 and 1; ids 363 to 365.
  - `tests/unit/buckets.test.mjs`:
    - `a source is scooped and a flowing block is not` (Review Focus 4): a pool with one source and its flow; aimed at the source → the cell is air and `filled` is `I.WATER_BUCKET`; aimed so that only flowing water is on the ray → `null` and no block changed; aimed through flowing water at a source behind it → that source; a stone block in front of the source → `null`. The same for lava.
    - `pouring makes a source`: onto the top of stone → `B.WATER` in the cell above; into flowing water → a source; onto tall grass → the grass is reported once and replaced.
    - `fluids do not delete each other`: `pour` water into a lava cell and lava into a water cell → `null`, nothing changed; lava poured beside water, then `world.tick` until the lava queue runs → `B.EMBERGLASS`.
    - `pouring into a source of the same fluid does nothing`.
    - `a scooped source's neighbours settle`: after scooping the only source of a puddle and ticking, no water is left.
  - `farming.test.mjs`: `bucket water wets farmland`: `pour` water 4 blocks from dry farmland, `tickFarmland` → `B.FARMLAND_WET`; scoop it, tick the water away, `tickFarmland` → `B.FARMLAND`.
  - `content.test.mjs`: the reachability helper knows that an Iron Bucket gives both full buckets; the missing list is still `['B.WATER', 'B.EMBERGLASS']`.
- [ ] **Step 2: Run** `npm test` — expected: the new tests fail.
- [ ] **Step 3: Implement** the items, recipe, fuel, the `blockdata.js` rule, `raycastSource`, `src/buckets.js` and the `main.js` wiring.
- [ ] **Step 4: Write `tests/e2e/buckets.mjs`**: with 3 Iron Buckets in one slot and every other slot full, right-click a water source → 2 buckets in the slot and one Water Bucket item entity at the player (nothing lost); with room, the Water Bucket is in the inventory; right-click the ground → a water source and the slot is an Iron Bucket; holding the button does not scoop it back; right-click flowing water with an empty bucket → nothing changes; in Creative the stack is unchanged after scooping and pouring; put a Lava Bucket in a furnace with Raw Iron by shift-click (it goes to the fuel slot), advance 9 s → an ingot and an Iron Bucket in the fuel slot; break the furnace → the bucket drops once; save and reload with a Water Bucket held → still held.
- [ ] **Step 5: Run** `npm test`, `node tests/e2e/buckets.mjs`, `node tests/e2e/containers.mjs`, `node tests/e2e/lava.mjs` — expected: all pass.
- [ ] **Step 6: Commit** — `Iron buckets for water and lava`.

---

### Task 7: Play-through, mods, and 2.5.0-snapshot.5

**Files:**
- Modify: `README.md`, `package.json`, `package-lock.json` (both version entries), whatever tuning the play-through calls for (`src/farming.js` constants, `src/content.js` tables, decor chances)
- Test: `tests/e2e/mods.mjs` (extend), `tests/e2e/farming.mjs` (extend)

**Interfaces:**
- Consumes: everything above.
- Produces: version `2.5.0-snapshot.5`; README paragraph.

- [ ] **Step 1: Scripted survival play-through** (a scratch script, not committed), using real key presses and clicks on the canvas and the screens (teleporting and setting the time are allowed; growth may be sped up by calling `world.randomTicks` in a loop): find wild wheat or break tall grass for seeds → craft a hoe → till beside water, plant, grow, harvest, bake Bread and eat it; hunt Bramblebucks for Hide → Leather; grow Flax → a leather piece; smelt iron → an iron chestplate, wear it, take a Hollow's hit and a fall and compare with the table; craft a door, a trapdoor and ladders and build a hut with a ladder to its roof; craft a bucket, carry water to a dry field, and smelt with a Lava Bucket. Record where it stalls or needs a guess (seed supply, time to a first harvest, Hide per armor set). Fix what stalls; report what was changed and why.
- [ ] **Step 2: Mods.** `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` — expected: 16 of 16 load. Extend it: with all mods loaded, a vanilla hoe still tills and a vanilla door still toggles; with a Builders Wand held (its `useItem` handler calls `preventDefault()`), a right-click on a door does not toggle it; Hearthside Kitchen's wheat and tomatoes and the vanilla ones are separate items that both exist; breaking tall grass 400 times with that mod loaded drops vanilla Wheat Seeds and logs no errors.
- [ ] **Step 3: Old worlds.** In `tests/e2e/farming.mjs`, load a snapshot 4 save object (no `armor`, no `growth`; inventory with a stone hoe; an edit holding a sapling): the world opens, the hoe tills, the sapling is there, no errors are logged. Open one saved world from each of snapshots 1 to 4 if earlier test fixtures hold them.
- [ ] **Step 4: Budgets and suites.** `npm test`; `npm run test:e2e`; the mods suite; `node tests/e2e/workers.mjs` and `node tests/e2e/memory.mjs` on their own, recording worst chunk-work time (under 50 ms) and extrapolated memory (under 600 MB); `node tests/e2e/drawing.mjs` (one draw call per chunk, two with water); `npm run build:linux` and the desktop start check used for snapshot 4 (reaches the title showing `2.5.0-snapshot.5`, creates a world, tills a block, saves and quits). Record unit count and e2e count.
- [ ] **Step 5: Version and README.** `2.5.0-snapshot.5` in `package.json` and both `package-lock.json` entries. README: a snapshot 5 paragraph under "2.5 snapshots" (hoes and farmland, wet and dry growth times, the six crops and where their wild forms grow, the foods, Hide and the six armor sets with their reduction and what armor does not stop, doors, trapdoors and ladders, buckets and the Lava Bucket as fuel, sapling stages now saved, snapshot 1–4 worlds open and gain wild crops in regenerated terrain, mod API still 1.2), and the Features, Controls and Code layout sections updated (right-click: till, plant, open doors, fill and empty buckets; the four new modules).
- [ ] **Step 6: Commit** — `Blockhaven 2.5.0-snapshot.5`.

---

## Spec coverage

| Spec line | Task |
| --- | --- |
| Four armor slots; six sets; leather from hide, a deer drop | 3 |
| Shields above the hearts; reduces mobs, falls, lava (full emberforged about 80%); not drowning or hunger; pieces wear out | 3 |
| Hoe makes farmland; wet within 4 blocks of water; faster when wet; needs light | 1 |
| Six crops with visible stages; wild versions; tall grass drops wheat seeds; harvest gives crop plus seeds | 1 |
| Bread, baked potato, roasted carrot, tomato soup, pumpkin pie | 2 |
| Flax fibre for leather armor stitching | 1 (item), 3 (use) |
| Jumping on farmland turns it to dirt | 1 |
| Doors for eight woods plus iron: two tall, thin, right-click with a sound, hinge from placement | 4 |
| Trapdoors per species; ladders | 5 |
| New shapes with matching hitbox and collision; open state saved | 4, 5 |
| Bucket picks up and places water and lava sources; stacks 16 empty, 1 full | 6 |
| Lava bucket is the longest fuel and returns the bucket; bucket water wets farmland | 6 |
| Carried over: hoes till; trapdoors and ladders; crop stages saved; sapling stages saved | 1, 5 |
| Snapshot 5, mods checked, old worlds open, budgets | 7 |

## Open questions

None. Everything the spec leaves open is decided above and marked "Decision:".

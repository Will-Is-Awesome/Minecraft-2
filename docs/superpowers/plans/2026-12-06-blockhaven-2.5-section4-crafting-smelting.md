# Blockhaven 2.5 Section 4: Crafting and Smelting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the recipe list with grid crafting (2×2 in the inventory, 3×3 at a crafting table) and a recipe book, and add a working furnace and a chest whose contents are saved with the world; ship as `2.5.0-snapshot.4`.

**Architecture:** Recipes become data in a new `src/recipes.js` (shaped, shapeless, smelting, fuels) with a pure grid matcher; `src/items.js` keeps items and the inventory. Furnaces and chests keep their contents in a new per-world store, `src/blockdata.js`, keyed by position and saved in the world file. Screens other than the inventory live in a new `src/screens.js`, built on one slot-click routine shared with the inventory. Mods' `{ output, inputs }` recipes keep loading unchanged as shapeless recipes; the mod API stays 1.2.0 until section 7.

**Tech Stack:** Browser ES modules, no bundler; Node's test runner for `tests/unit`; Playwright for `tests/e2e`.

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 4: crafting and smelting (snapshot 4)".

## Global Constraints

- Block and item ids are append-only from main at `a917d19`: new blocks are registered with `addBlock` after `EMBERGLASS`; new items with `addItem` after the last existing one. No existing id, key or tile changes.
- No build step: plain ES modules that load in the browser and in Node tests.
- Saves are the seed plus the player's changed blocks. New save fields (`tiles`, `seen`, `grid`) are optional when reading, so snapshot 1–3 worlds open. `worlds.FORMAT` does not change.
- Textures are 32×32 drawn by code in `src/textures.js`, original art in the existing style. No image files.
- `MOD_API_VERSION` stays `'1.2.0'`. All 16 mods in `/home/user/blockhaven-mods/mods` keep loading and their recipes stay craftable: `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` passes.
- Budgets from earlier sections hold: `tests/e2e/workers.mjs` under 50 ms, memory under 600 MB, `npm test` and `npm run test:e2e` pass.
- Tests: never `assert.deepEqual` large typed arrays (compare with `Buffer.equals`); one browser at a time; never run `npm test` while an e2e run is going.
- Commits: imperative subject, no model names, each ending with the two attribution lines given in the dispatch. Commit as soon as the suites pass.
- UI text is plain and short. The exact strings in this plan are used verbatim.

## Review Focus

1. **Two recipes matching one grid.** A player lays out a pattern and gets the wrong thing. Expected: no arrangement of items matches more than one recipe. Pinned in Task 1 (`no two recipes match the same grid`).
2. **Items lost when a screen closes.** Closing the inventory, table, furnace or chest screen (E, Esc, death, quitting to title, the page closing) with items in the crafting grid or on the cursor. Expected: they return to the inventory, or drop at the player's feet if it is full; nothing vanishes. Pinned in Task 3 (unit) and Task 6 (e2e).
3. **Furnace or chest destroyed other than by the player's pickaxe.** Lava, a falling block landing, a mod calling `setBlock`, or the lit and unlit furnace swapping. Expected: contents drop when the block truly goes, and never drop or duplicate on the lit/unlit swap. Pinned in Task 4.
4. **A world saved while a furnace is mid-smelt, or opened after a mod that added an item is removed.** Expected: progress and fuel resume; unknown item ids in furnace, chest and grid slots are dropped silently on load, as the inventory already does. Pinned in Task 4.
5. **Old mod recipes with more than nine items in total.** They cannot fit a 3×3 grid. Expected: still craftable, straight from the recipe book at a crafting table. Pinned in Task 1 (`bulk`) and checked against the real mods in Task 6.

---

### Task 1: Recipe data and the grid matcher

**Files:**
- Create: `src/recipes.js`
- Modify: `src/items.js` (recipes move out; `Inventory` keeps `canCraft`/`craft` for bulk recipes), `src/modding.js` (import `RECIPES` from the new module), `src/ui.js` (import only; the list screen keeps working until Task 3)
- Test: `tests/unit/recipes.test.mjs` (new), `tests/unit/content.test.mjs` (reachability keeps passing with smelting counted)

**Interfaces:**
- Consumes: `B`, `BLOCKS`, `BLOCK_KEYS` from `src/blocks.js`; `I`, `ITEMS`, `itemDef`, `matches` from `src/items.js`; `STONES`, `WOODS`, `COLOURS`, `STORAGE`, `SMELTING`, `TIERS`, `GOLD_TOOLS`, `TOOL_TYPES`, `toolKey`, `planksKey` from `src/content.js`.
- Produces (all exported from `src/recipes.js`):
  - `RECIPES`: array. A shaped recipe is `{ out: [id, n], pattern: string[], key: { [char]: ingredient }, in: [[ingredient, count]...] }` (`in` is derived from the pattern, for display and counting; a space in a pattern is an empty cell). A shapeless recipe is `{ out, in }` where each count is that many cells. Mods keep pushing `{ out, in, mod }`.
  - `recipeSize(r) → { w, h, cells }`: pattern width and height, or for shapeless the total item count as `cells` with `w = h = 0`.
  - `needsTable(r) → boolean`: shaped wider or taller than 2, or shapeless with more than 4 items.
  - `isBulk(r) → boolean`: shapeless with more than 9 items in total.
  - `matchGrid(cells, w) → recipe | null`: `cells` is a row-major array of item ids or `null`, `w` is 2 or 3. Shaped patterns match anywhere in the grid and mirrored left to right; every other cell must be empty. Shapeless matches when the non-empty cells are exactly the recipe's items, one per cell. Bulk recipes never match.
  - `SMELTS`: array of `{ in: ingredient, out: [id, n] }`; `smeltResult(id) → [id, n] | null`.
  - `FUELS`: `Map<itemId, seconds>`; `fuelTime(id) → seconds` (0 when not a fuel). `SMELT_SECONDS = 8`.
  - `ingredientsOf(r) → ingredient[]` (unique), `discovered(r, seen: Set<number>) → boolean` (true when any ingredient matches any id in `seen`).

**Recipe table (the decisions; the implementer writes the data):**

| What | Form |
| --- | --- |
| Planks ×4 | shapeless, 1 log of that wood |
| Stick ×4 | `P` over `P`, any planks |
| Torch ×4 | coal or charcoal over stick |
| Crafting Table | 2×2 any planks |
| Furnace | ring of 8 any cobblestone, centre empty |
| Chest | ring of 8 any planks, centre empty |
| Pickaxe | `MMM` / ` S ` / ` S ` |
| Axe | `MM` / `MS` / ` S` |
| Shovel | `M` / `S` / `S` |
| Sword | `M` / `M` / `S` |
| Hoe | `MM` / ` S` / ` S` |
| Polished X ×4 | 2×2 raw X; X Bricks ×4: 2×2 polished X |
| Cobbled Slate, Cobbled Deepstone | shapeless, 1 raw → 1 cobbled |
| Slab ×6 | three of the base in a row |
| Stairs ×4 | `X  ` / `XX ` / `XXX` |
| Stained glass ×8, terracotta ×8 | ring of 8 Glass (or Clay blocks) around the colour source |
| Storage block | 3×3 of the item; back: shapeless, 1 block → 9 |
| Bronze Ingot ×4 | shapeless, 3 copper ingots + 1 tin ingot |
| Copper/Silver Lantern | torch in the centre, ingots above, below, left and right |
| Bricks | 2×2 Brick items; Clay block: 2×2 Clay Balls |
| Mud, Salt, Snow, Ice Bricks ×4 | 2×2 of their base |
| Lamp, Glow Lamp, Mossy Cobblestone, Snow Block, Leather | shapeless, as today |

Removed (they become smelting): everything that used coal as a stand-in for heat (ingots, venison, glass, stone from cobblestone, brick from clay ball, raw stone from cobbled forms), "Bricks from clay blocks", "Bricks from cobblestone", and charcoal from two logs.

**Smelting table:** each `SMELTING` raw metal → its ingot; Sand, Red Sand and Black Sand → Glass; each stone family's cobbled form → its raw stone; Clay Ball → Brick; any log → Charcoal; Raw Venison → Roast Venison; Sandstone → Polished Sandstone and Red Sandstone → Polished Red Sandstone (the stone-family conversions).

**Fuels (seconds):** Coal 64, Charcoal 64, Coal storage block (if `STORAGE` has one) 576, any log 12, any planks 6, any plank slab 3, Stick 2, sapling 2.

- [ ] **Step 1: Write the failing tests** in `tests/unit/recipes.test.mjs`:
  - `a pickaxe pattern matches in a 3×3 grid and not in a 2×2`: planks `MMM`, sticks in the middle column → `I.PICK_WOOD`; the same items in other cells → `null`.
  - `a pattern matches anywhere and mirrored`: the axe in both left and right positions and mirrored; a stick recipe in each of the four positions of a 2×2 and six of a 3×3.
  - `extra items stop a match`: a valid pattern plus one more item → `null`.
  - `any-of ingredients mix`: a pickaxe from three different planks; a furnace from mixed cobblestones.
  - `shapeless ignores position`: bronze from 3 copper + 1 tin in any cells; 4 copper → `null`.
  - `no two recipes match the same grid`: for every non-bulk recipe, lay it out (first option of each any-of, top-left, in a 3×3) and assert `matchGrid` returns that same recipe (the first match wins, so a recipe shadowed by an earlier one fails here). Repeat with the last option of each any-of.
  - `needsTable`: Stick false, Crafting Table false, Pickaxe true, Furnace true, 5-item shapeless true.
  - `bulk`: a pushed `{ out, in: [[B.STONE, 12]] }` is bulk, never matches, and `needsTable` is true.
  - `every survival thing is still obtainable`: starting from blocks that generate and mob drops, closing over crafting **and** smelting reaches every block and item not marked `creative: false` (extend the existing reachability helper in `content.test.mjs`; keep its current exceptions list unchanged except for removing entries this task makes obtainable).
  - `smelting and fuels`: `smeltResult(I.RAW_IRON)` is `[I.IRON_INGOT, 1]`; `smeltResult(B.SAND)` is `[B.GLASS, 1]`; `smeltResult(I.STICK)` is `null`; `fuelTime(I.COAL) === 64`, `fuelTime(B.PLANKS) === 6`, `fuelTime(B.STONE) === 0`.
  - `discovered`: with `seen = new Set([I.STICK])` the torch and every tool are discovered and the furnace is not.
  - `the old coal stand-ins are gone`: no recipe has `I.COAL` or the coal-or-charcoal ingredient as an input except Torch.
- [ ] **Step 2: Run** `node --test tests/unit/recipes.test.mjs` — expected: fails, `src/recipes.js` not found.
- [ ] **Step 3: Implement `src/recipes.js`** per the Interfaces block and tables; move `RECIPES` and the ingredient helpers (`ANY_*`) out of `src/items.js`, re-exporting `RECIPES` from `items.js` so old imports keep working. `Inventory.canCraft`/`craft` keep working from `r.in` (used for bulk recipes and by the list screen until Task 3).
- [ ] **Step 4: Run** `npm test` — expected: all pass.
- [ ] **Step 5: Commit** — `Recipes as grid patterns, with smelting and fuels`.

---

### Task 2: Crafting Table, Furnace and Chest blocks

**Files:**
- Modify: `src/blocks.js`, `src/textures.js`, `src/main.js` (placement facing), `src/recipes.js` (nothing new; the Task 1 recipes now resolve)
- Test: `tests/unit/registry.test.mjs`, `tests/unit/content.test.mjs`

**Interfaces:**
- Consumes: `addBlock`, `tiledDef`, the stairs' facing convention (`facingFromLook`) in `src/main.js`.
- Produces:
  - `addFacing(key, defFor) → void` in `src/blocks.js`: registers four blocks `KEY_N`, `KEY_E`, `KEY_S`, `KEY_W` (in that order); `B[KEY]` is an alias of `KEY_N`; each def has `facing`, `facings: { n, e, s, w }` (ids) and `base` (the N id); the E/S/W forms are `creative: false` and drop the N form. `defFor(facing)` returns the def with the front texture on that side.
  - Blocks, registered in this order after `EMBERGLASS`: `CRAFTING_TABLE` (one block; distinct top, side and bottom tiles; `category: 'utility'`, hardness as planks, tool `axe`, `use: 'table'`), `FURNACE` (four facings; hardness as cobblestone, tool `pickaxe`, tier 1, `use: 'furnace'`, `data: 'furnace'`), `FURNACE_LIT` (four facings; all `creative: false`, drop `FURNACE`, emit light 13, same `use` and `data`), `CHEST` (four facings; hardness as planks, tool `axe`, `use: 'chest'`, `data: 'chest'`).
  - `litFurnace(id, lit: boolean) → id` in `src/blocks.js`: the same facing in the other state.
  - Placement: a block with `facings` is placed with its front towards the player.
- Ten new tiles in the block tile range, drawn in `src/textures.js`: crafting table top/side/bottom, furnace front/front-lit/side/top, chest front/side/top.

- [ ] **Step 1: Write the failing tests**: ids of every block that existed at `a917d19` are unchanged (extend the pin test's fixture with the new keys at the end); `B.FURNACE === B.FURNACE_N`; `litFurnace(B.FURNACE_E, true) === B.FURNACE_LIT_E` and back; `BLOCKS[B.FURNACE_LIT_S].drop === B.FURNACE`; `EMIT[B.FURNACE_LIT_N] === 13`; the creative palette has exactly three new entries (Crafting Table, Furnace, Chest); all three are reachable in the survival reachability test.
- [ ] **Step 2: Run** `npm test` — expected: the new assertions fail.
- [ ] **Step 3: Implement** `addFacing`, the blocks, the textures and facing on placement.
- [ ] **Step 4: Run** `npm test`; then `node tools/atlas-sheet.mjs` over the new tiles and look at the sheet. Expected: tests pass; the three blocks read as a workbench, a stone furnace with a dark mouth (glowing when lit) and a banded wooden chest.
- [ ] **Step 5: Commit** — `Crafting table, furnace and chest blocks`.

---

### Task 3: Inventory crafting grid and the recipe book

**Files:**
- Create: `src/screens.js` (slot helpers and the crafting logic shared by all screens)
- Modify: `src/ui.js`, `index.html`, `style.css`, `src/main.js` (save `seen` and `grid`, discovery on pickup, death and quit paths), `src/items.js` (`Inventory` helpers)
- Test: `tests/unit/crafting.test.mjs` (new), `tests/e2e/crafting.mjs` (new)

**Interfaces:**
- Consumes: `matchGrid`, `needsTable`, `isBulk`, `discovered`, `RECIPES` (Task 1).
- Produces (`src/screens.js`, no DOM in these so they unit-test in Node):
  - `class CraftGrid { constructor(w) ; cells: (stack|null)[] ; result() → { recipe, out: [id, n] } | null ; take() → stack | null ; takeAll(inv) → number crafted ; fill(recipe, inv) → boolean ; returnTo(inv) → stack[] }`. `take()` removes one item from every non-empty cell and returns the output stack. `takeAll` repeats while the result is the same recipe and the output fits in `inv`. `fill` first returns the grid to the inventory, then moves one set of ingredients from the inventory into the cells (any-of ingredients use whatever the inventory holds), returning false and leaving the grid empty when the inventory lacks them or the recipe does not fit this grid. `returnTo` empties the grid into `inv` and returns the stacks that did not fit.
  - `clickSlot(ref, cursor, right) → cursor` where `ref` is `{ get(), set(stack|null), accepts?(stack) → boolean, takeOnly?: boolean }`: the existing pick up / place / merge / swap / split-half / place-one rules from `UI.slotClick`, generalised; a `takeOnly` slot (crafting or furnace output) only gives, and only when the cursor is empty or holds the same item with room.
  - `quickMove(ref, targets: ref[]) → void`: shift-click; moves the whole stack into the target slots, merging first.
  - `Inventory.seen: Set<number>`, filled by `Inventory.add` and by loading; `Inventory.serialize()` is unchanged and `seen` is saved separately as `save.seen` (array). The inventory's 2×2 grid is saved as `save.grid` and restored on load.
- UI (`src/ui.js`, `index.html`):
  - Survival inventory: left column as today; right column is **Crafting**: the 2×2 grid, an arrow, the output slot, and below it the **Recipe book**.
  - Recipe book: lists recipes where `discovered(r, inv.seen)`; craftable-now first, then the rest in `RECIPES` order; a search box (`id="recipe-search"`, same key handling as the palette search); each row shows the output icon, name, `×n`, and ingredient icons with counts as today. Rows that need a table show the note `needs a crafting table` and are disabled in the inventory. Click calls `fill`; shift-click calls `fill` then `takeAll` and puts the results in the inventory. Bulk recipes craft straight from the inventory on click (at a table only).
  - Notes under the panel, verbatim: `Click a recipe to lay it out · Shift-click to craft all` and `Click to pick up / place · right-click to split · Shift-click to move · E to close`.
  - Creative mode: the palette as today, no grid.
- `window.game.ui` gains `grid` (the inventory `CraftGrid`) and `craftFromBook(recipe, all)` for tests.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/crafting.test.mjs`:
  - `taking the output uses one of each cell`; `a tool keeps full durability when crafted`.
  - `takeAll stops when ingredients run out, and when the inventory is full without losing items` (count every item before and after).
  - `fill pulls one set, prefers what is held for any-of, and fails cleanly when short`.
  - `fill refuses a 3×3 recipe in a 2×2 grid`.
  - `returnTo gives everything back and reports what did not fit`.
  - `clickSlot`: each of the eight existing behaviours (table-driven from the current `slotClick` code), plus `takeOnly`.
  - `quickMove merges before using empty slots`.
  - `seen grows on add and survives save and load`; `a saved grid comes back`.
  - `unknown item ids in a saved grid are dropped`.
- [ ] **Step 2: Run** `node --test tests/unit/crafting.test.mjs` — expected: fails, module not found.
- [ ] **Step 3: Implement** `src/screens.js` and the `Inventory` changes; rebuild the inventory screen on them; remove `UI.renderRecipes`'s direct crafting.
- [ ] **Step 4: Write `tests/e2e/crafting.mjs`** (using `tests/e2e/lib.mjs`): give the player a log; open the inventory; the book shows Planks and not Furnace; click Planks, take the output, 4 planks arrive; craft sticks, then check a Pickaxe row is disabled with `needs a crafting table`; put items in the grid, press E, and the items are back in the inventory; fill the inventory completely, put one item in the grid, close, and one item entity exists at the player; close with an item on the cursor likewise; total item count is conserved in each case.
- [ ] **Step 5: Run** `npm test`, then `node tests/e2e/crafting.mjs`, then `npm run test:e2e`. Expected: all pass. Take a screenshot of the survival inventory with a recipe laid out and look at it.
- [ ] **Step 6: Commit** — `Craft in a 2×2 grid with a recipe book`.

---

### Task 4: Block data — furnace and chest contents

**Files:**
- Create: `src/blockdata.js`
- Modify: `src/world.js` (owns a `BlockData`, calls it from `setBlock`, ticks furnaces), `src/main.js` (save and load `tiles`, drop contents, tick call), `src/worlds.js` only if the save writer filters fields
- Test: `tests/unit/blockdata.test.mjs` (new)

**Interfaces:**
- Consumes: `smeltResult`, `fuelTime`, `SMELT_SECONDS` (Task 1); `litFurnace`, `BLOCKS[id].data` (Task 2).
- Produces (`src/blockdata.js`):
  - `class BlockData { constructor(saved?) ; get(x, y, z) → data | undefined ; ensure(x, y, z, type) → data ; remove(x, y, z) → stack[] ; serialize() → object ; tickFurnaces(dt, world) → void }`.
  - Furnace data: `{ type: 'furnace', input, fuel, output, burn, burnMax, cook }` (stacks or `null`; seconds). Chest data: `{ type: 'chest', slots: Array(27) }`.
  - `stepFurnace(f, dt) → boolean lit`: pure. While `burn > 0` it counts down. If the input smelts and the output has room for the result: when `burn` is 0 and there is fuel, consume one fuel and set `burn = burnMax = fuelTime`; while burning, `cook += dt`, and at `SMELT_SECONDS` move one item to the output and reset `cook`. If the input cannot smelt or the output is full, `cook` falls back to 0 and no new fuel is lit. Large `dt` is processed in steps of at most 1 s so nothing is skipped.
  - `World.data: BlockData`; `World.setBlock` — when the old block has `data` and the new block's `data` differs, it calls `world.onDataRemoved(x, y, z, stacks)` with `data.remove(...)`; swapping `FURNACE_*` and `FURNACE_LIT_*` keeps the data. `World.tickFurnaces(dt)` steps every furnace whose chunk is loaded and swaps the block to its lit or unlit form when the state changes (the swap is not recorded as a new kind of edit: it goes through `setBlock` like any other).
  - Save: `save.tiles = world.data.serialize()`; load drops entries whose block at that position has no matching `data` type and stacks whose item id is unknown.
  - `main.js`: `world.onDataRemoved` spawns the stacks as item entities at the block; `tickFurnaces` runs each frame the world is not paused.

- [ ] **Step 1: Write the failing tests** in `tests/unit/blockdata.test.mjs`:
  - `a furnace smelts one item in 8 s and uses fuel`: 1 raw iron + 1 coal; after 8 s output is 1 iron ingot, coal is gone, `burn` is 56.
  - `one coal smelts 8 items`; `a stick smelts a quarter of an item and progress is lost when fuel runs out` (cook returns to 0 once not burning with no fuel left).
  - `no fuel is lit when nothing can smelt` and `when the output is full or holds a different item`.
  - `a 60 s step equals sixty 1 s steps`.
  - `the block is lit while burning and unlit after` (through `World.tickFurnaces` on a real `World`, light at a neighbouring cell rises and falls).
  - `the lit/unlit swap keeps contents and calls onDataRemoved zero times`.
  - `breaking a furnace or chest hands back every stack once` (via `setBlock` to air); `lava flowing into a chest's cell` and `a falling block replacing it` do the same, if either can replace a solid block in this engine — otherwise assert they cannot.
  - `a mod-style setBlock over a chest drops its contents`.
  - `serialize and load round-trip mid-smelt` (burn, burnMax, cook, all three slots, 27 chest slots).
  - `loading drops unknown item ids and entries whose block is gone`.
  - `furnaces in unloaded chunks do not tick`.
- [ ] **Step 2: Run** `node --test tests/unit/blockdata.test.mjs` — expected: fails, module not found.
- [ ] **Step 3: Implement** `src/blockdata.js` and the `World` and `main.js` wiring.
- [ ] **Step 4: Run** `npm test` — expected: all pass.
- [ ] **Step 5: Commit** — `Furnace and chest contents that live in the world`.

---

### Task 5: Table, furnace and chest screens

**Files:**
- Modify: `src/screens.js`, `src/ui.js`, `index.html`, `style.css`, `src/main.js` (right-click opens; pointer lock and pause handling as for the inventory; controls help text)
- Test: `tests/e2e/containers.mjs` (new), `tests/unit/crafting.test.mjs` (shift-click routing)

**Interfaces:**
- Consumes: `CraftGrid`, `clickSlot`, `quickMove` (Task 3); `World.data`, furnace and chest data (Task 4); `BLOCKS[id].use` (Task 2).
- Produces:
  - Right-clicking a block with `use` opens its screen instead of placing the held block; holding sneak (the existing sneak key, if the game has one; otherwise no bypass) places as normal. Works in survival and creative.
  - `UI.openScreen(kind, pos?)`, `UI.closeScreen()`, `UI.screen` (`null | 'inventory' | 'table' | 'furnace' | 'chest'`); E and Esc close any screen; walking more than 6 blocks from the block or the block disappearing closes it.
  - **Crafting table:** title `Crafting Table`; 3×3 grid, output, the recipe book with every discovered recipe enabled; the player's 27 slots and hotbar below. The 3×3 grid is not saved: closing returns its items.
  - **Furnace:** title `Furnace`; input slot over fuel slot, a flame between them that drains with `burn / burnMax`, an arrow that fills with `cook / SMELT_SECONDS`, and the output slot (`takeOnly`); the fuel slot only accepts fuels. The screen redraws while open. Shift-click from the inventory sends a fuel to the fuel slot when the input cannot take it, anything that smelts to the input, and anything else nowhere.
  - **Chest:** title `Chest`; 27 slots over the player's 27 and hotbar; shift-click moves between the two.
  - Taking from a furnace's output counts as holding the item for discovery.
  - `window.game.openBlock(x, y, z)` for tests.
  - Controls help: the inventory line reads `inventory & crafting`; add `right-click: open tables, furnaces and chests`.

- [ ] **Step 1: Write the failing unit tests**: furnace shift-click routing (coal with an empty input → fuel; raw iron → input; stone → stays); chest shift-click both ways with merging.
- [ ] **Step 2: Write `tests/e2e/containers.mjs`**: place a crafting table, open it, craft a wooden pickaxe from the book with shift-click and by hand-laid pattern; close with items in the grid and count them back. Place a furnace, put in raw iron and coal, close the screen, advance 9 s of game time, reopen: one ingot, the block is the lit form and lights the room, and after the fuel runs out it is the unlit form. Place a chest, store three stacks, save, reload the page, reopen: the same three stacks. Break the chest: three item entities, each stack once. Break a furnace mid-smelt: input, fuel and output drop. Walk 7 blocks away with the chest open: the screen closes. Each scenario asserts the total count of every item is conserved.
- [ ] **Step 3: Run** both — expected: fail (no screens).
- [ ] **Step 4: Implement** the screens and the right-click path.
- [ ] **Step 5: Run** `npm test`, `node tests/e2e/containers.mjs`, `npm run test:e2e`. Take screenshots of the three screens and of a lit furnace in a dark room, and look at them.
- [ ] **Step 6: Commit** — `Crafting table, furnace and chest screens`.

---

### Task 6: Play-through, mods, and 2.5.0-snapshot.4

**Files:**
- Modify: `README.md`, `package.json`, `package-lock.json` (both version entries), whatever tuning the play-through calls for in `src/recipes.js`
- Test: `tests/e2e/mods.mjs` (extend), `tests/e2e/crafting.mjs` (extend)

**Interfaces:**
- Consumes: everything above.
- Produces: version `2.5.0-snapshot.4`; README paragraph.

- [ ] **Step 1: Scripted survival play-through** (a scratch script, not committed): from nothing, using only real clicks on the screens' slots and book rows (teleporting is allowed for travel): logs → planks → crafting table → wooden pickaxe → cobblestone → furnace → smelt raw copper with planks as fuel → copper pickaxe → iron → iron pickaxe; store spares in a chest. Record where it stalls or needs a guess. Fix what stalls (fuel times, recipe yields); report what was changed and why.
- [ ] **Step 2: Mods.** For each of the 16 mods, list its recipes with their grid size and whether any is bulk. Extend `tests/e2e/mods.mjs`: every mod recipe is either matched by `matchGrid` when laid out, or is bulk and crafts from the book at a table; at least one mod recipe is crafted end to end through the table screen. `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs` — expected: all pass, 16 of 16 load.
- [ ] **Step 3: Old worlds.** In `tests/e2e/crafting.mjs`, load a save object without `tiles`, `seen` or `grid` (a snapshot 3 shape) holding an inventory with planks: the world opens, the book shows stick recipes (discovery is seeded from what the inventory holds), and no errors are logged.
- [ ] **Step 4: Budgets and suites.** `npm test`; `npm run test:e2e`; the mods suite; `npm run build:linux` and the desktop start check used for snapshot 3 (reaches the title showing `2.5.0-snapshot.4`, creates a world, crafts planks, saves and quits). Record: unit count, e2e count, `workers.mjs` worst chunk-work time, memory.
- [ ] **Step 5: Version and README.** `2.5.0-snapshot.4` in `package.json` and both `package-lock.json` entries. README: a snapshot 4 paragraph (grids, recipe book and discovery, crafting table, furnace with fuels and what smelts, chest, contents saved and dropped on break, the coal stand-in recipes removed, mods' recipes keep working), and the Features and Controls lines updated.
- [ ] **Step 6: Commit** — `Blockhaven 2.5.0-snapshot.4`.

# Blockhaven 2.5 Section 3: Blocks, Items and Ores — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Take the base game from 86 blocks and 19 items to about 280 blocks and about 90 items: slab and stair shapes, stone and wood families, colour blocks, eleven ores with a seven-tier tool ladder, lava, and saplings that grow. Ships as 2.5.0-snapshot.3.

**Architecture:** Content is declared in tables and expanded by family helpers (one stone family row yields raw, cobbled, polished, bricks, slabs and stairs), so blocks, textures, drops and recipes for a family come from one place. Two new block shapes (`slab`, `stairs`) are described by a shared list of boxes that the mesher, collision and aiming all read. Lava is a second fluid running on the existing fluid queue with its own speed and reach. Everything new is appended: no existing block id, item id or tile index moves.

**Tech Stack:** Browser ES modules (no bundler), WebGL2, `node --test`, Playwright with software-rendered Chromium for in-browser tests.

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 3: blocks, items and ores (snapshot 3)", plus its Intent, Anti-goals and Constraints.

## Global Constraints

- **Ids are append-only.** Every block id, item id and tile index that exists at commit `f37f1e0` keeps its value and meaning. New blocks take ids in `VANILLA_HIGH` (16384–24575) after the 48 natural blocks, in the order this plan lists them. New items take ids from 275 up (below 1024, where mod items start).
- **Tiles.** Vanilla tiles grow from 0–255 to 0–1023 (`VANILLA_TILES = { first: 0, last: 1023 }`); mod tiles start at 1024. New block tiles use 256–767, new item sprites 768–1023. Existing item sprites stay at `80 + (id - 256)`.
- **Original content.** Names, textures and item sets are Blockhaven's own. Do not reuse another game's block names where a distinct one is given in this plan; use the plan's names verbatim.
- **Textures** are 32×32, drawn by code in `src/textures.js`, in the existing style. No image files.
- **No build step.** Plain ES modules that run in the browser, in workers and in `node --test`.
- **Determinism.** Generation for a seed, world type and settings is identical on every machine and independent of chunk load order. `terrain.js`, `gen.js` and `features.js` use no `Math.random`, `Date`, or transcendental `Math` functions (the existing source-scan tests enforce this).
- **Underground heights scale with sea level:** ore bands are given for sea level 192 and pass through `scaleY(y192, sea)` from `src/gen.js`, so every ore exists in every world, including Custom worlds with sea 64 or 320.
- **Mods:** mod API stays 1.2.0. All 16 mods in `/home/user/blockhaven-mods/mods` keep loading (`BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs`).
- **Tool tiers:** wood 1, stone 2, copper 3, bronze 4, iron 5, skyglass 6, emberforged 7. For mods declaring `modApi` below 1.3 (all mods today), tier 3 on a tool or block is read as 6; 1 and 2 are unchanged.
- **Budgets:** mean column generation under 40 ms (`npm test` prints it); chunk work per main-thread task under 50 ms (`tests/e2e/workers.mjs`); block and light data at render distance 32 under 600 MB (`tests/e2e/memory.mjs`); title screen ready within 8 s in the e2e browser (new check in Task 1).
- **Tests:** `npm test` and `npm run test:e2e` pass at the end of every task. Only one browser runs at a time in this container: never start two e2e runs at once.
- **Commits:** one or more per task, message in the imperative, no model names in messages or code.

## Stand-ins and deferrals (decided here)

- **Crafting table, furnace and chest** are not added in this section. Their screens are section 4's work; a block that cannot be opened is a stub. Buried caches stay out until then too.
- **Recipes stay in the list-crafting screen** for this snapshot (section 4 replaces it with grids). Smelting has an interim list recipe: raw metal + coal gives the ingot, as "meat + coal" does today.
- **Hoes** exist as tools; tilling is section 5.
- **Trapdoors and ladders** belong with doors in section 5.

## Review Focus

1. **A world or inventory saved in snapshot 2 opens unchanged.** Pinned-id test: every block and item key that exists at `f37f1e0` maps to the same number (Task 1).
2. **A mod tool or block declared with tier 3 still means "top tier".** A mod pickaxe of tier 3 can mine Skyglass Ore and a mod block of tier 3 needs a skyglass pickaxe (Task 1).
3. **Full blocks beside slabs and stairs keep their faces.** No see-through holes where a cube meets a partial block; a slab's hidden bottom face is not drawn against a cube below (Task 2).
4. **Walking up stairs and onto slabs works without jumping,** and the player cannot get stuck inside a stair when one is placed under their feet (Task 2).
5. **Fluids settle.** Lava poured on a slope stops spreading within its reach and the queue empties; lava meeting water across a chunk border makes the same blocks whichever chunk loaded first; a lava source next to an unloaded chunk does not throw (Task 5).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/blocks.js` | Block ids, tile ids, definitions, lookup tables. Gains the family helpers and the new shapes' data. |
| `src/shapes.js` (new) | `shapeBoxes(def)`: the boxes that make up a slab or stair, read by mesher, physics and aiming. |
| `src/content.js` (new) | The tables: stone families, wood species, colours, ores, metals, gems, tool tiers. Pure data plus small helpers; imported by blocks, items, textures and gen. |
| `src/items.js` | Item ids and definitions, tool sets, recipes, inventory. |
| `src/textures.js` | Tile drawing. Gains family generators (polished, bricks, cobbled, planks, ore overlay, stained glass, terracotta, sprites by material). |
| `src/mesher.js` | Meshes slabs and stairs from `shapeBoxes`; lava. |
| `src/physics.js`, `src/player.js` | Collision with partial blocks, step-up, lava contact. |
| `src/world.js` | Fluid rules for lava, random block ticks, sapling growth. |
| `src/gen.js` | Ore bands, lava in Ember Depths. |
| `src/ui.js` | Creative palette with categories and search. |
| `src/modding.js` | Tile range, tier mapping. |

---

### Task 1: Registry groundwork — tiles, ids, tiers, palette

**Files:**
- Create: `src/content.js`, `tests/unit/content.test.mjs`
- Modify: `src/blocks.js`, `src/items.js`, `src/modding.js`, `src/textures.js`, `src/ui.js`, `src/main.js` (`canHarvest` only if needed), `index.html`/CSS for the palette, `tests/e2e/smoke.mjs`
- Test: `tests/unit/content.test.mjs`, `tests/e2e/smoke.mjs`, mods suite

**Interfaces:**
- Produces, in `src/content.js`:
  - `TIERS`: array of `{ key, name, tier, speed, dur, dmg, material }` in ladder order, exactly:

    | key | name | tier | speed | dur | dmg |
    | --- | --- | --- | --- | --- | --- |
    | wood | Wooden | 1 | 2 | 60 | 0 |
    | stone | Stone | 2 | 4 | 132 | 1 |
    | copper | Copper | 3 | 5 | 200 | 1 |
    | bronze | Bronze | 4 | 6 | 320 | 2 |
    | iron | Iron | 5 | 7 | 480 | 2 |
    | sky | Skyglass | 6 | 8 | 900 | 3 |
    | ember | Emberforged | 7 | 10 | 1600 | 4 |

    and `GOLD_TOOLS = { key: 'gold', name: 'Gilded', tier: 2, speed: 11, dur: 48, dmg: 1 }` (fast and fragile, off the ladder).
  - `TOOL_TYPES = ['pickaxe', 'axe', 'shovel', 'sword', 'hoe']`.
  - `modTier(t)`: `t >= 3 ? 6 : t` (used for mods declaring `modApi` below 1.3).
- Produces, in `src/blocks.js`: `VANILLA_TILES = { first: 0, last: 1023 }`; `nextBlockId()`-style allocator `addBlock(key, def)` that appends in `VANILLA_HIGH` after the natural blocks and records `B[key]`; `BLOCK_KEYS[id]` (reverse lookup); block def gains `category` (`'natural' | 'stone' | 'wood' | 'ores' | 'colour' | 'plants' | 'utility'`).
- Produces, in `src/items.js`: `addItem(key, name, extra)` appending from id 275 with `tile` from 768 up; item def gains `category` (`'tools' | 'materials' | 'food'`); `CREATIVE_ITEMS` becomes `creativeItems()` returning `[{ id, category }]` in registry order.
- Consumes: existing `B`, `T`, `I`, `ITEMS`, `allocate` in `modding.js`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/content.test.mjs`:
  - `'ids from snapshot 2 are pinned'`: a literal table in the test of every `B` key (86 entries) and `I` key (19 entries) with its number at `f37f1e0` (generate it once with `git show f37f1e0:src/blocks.js` evaluated in node and paste the literal); assert each still matches, and `T` keys likewise.
  - `'tool tiers are the ladder'`: `TIERS.map(t => t.tier)` equals `[1,2,3,4,5,6,7]`; `ITEMS[I.PICK_SKY].tool.tier === 6`; `ITEMS[I.PICK_STONE].tool.tier === 2`.
  - `'mod tier 3 reads as skyglass'`: `modTier(3) === 6`, `modTier(2) === 2`, `modTier(1) === 1`, `modTier(5) === 6`.
  - `'vanilla tiles end at 1023 and mods start at 1024'`.
- [ ] **Step 2: Run** `node --test tests/unit/content.test.mjs` — expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
  - `src/content.js` with the tables above.
  - `blocks.js`: tile range, `addBlock`, `BLOCK_KEYS`, `category` on existing defs (first 38 and the 48 natural blocks get the category that fits; unknown → `'natural'`).
  - `items.js`: existing three tool sets keep their ids (`PICK_WOOD + ti*3 + k`) and take their stats from `TIERS` (wood, stone, sky); `addItem`; `creativeItems()`.
  - `modding.js`: mod tiles from `VANILLA_TILES.last + 1`; apply `modTier` to `def.tier` of mod blocks and `tool.tier` of mod items when the mod's declared `modApi` is below 1.3; `api.blocks.info`/`api.items.info` report the stored (mapped) tier.
  - Existing vanilla block tiers: `B.ORE` (Skyglass Ore) and `B.SKYGLASS_CRYSTAL` become tier 5 (needs iron); everything at tier 1 stays 1.
- [ ] **Step 4: Creative palette.** In `src/ui.js`, the creative inventory shows a row of category tabs (All, Natural, Stone, Wood, Ores, Colour, Plants, Utility, Tools, Materials, Food) and a search field filtering by name (case-insensitive substring). The grid scrolls inside the panel. Tabs are buttons with `aria-pressed`; the field has a visible label "Search". Typing in the field must not trigger game key bindings.
- [ ] **Step 5: e2e.** In `tests/e2e/smoke.mjs` add: title screen ready within 8 s of navigation (measure in a `title: true` start); in creative, opening the inventory shows tabs; choosing "Stone" shows only stone-category entries; typing "birch" leaves only entries whose title contains "Birch".
- [ ] **Step 6: Mod check.** Add to `tests/e2e/mods.mjs` (or a unit test of `modding.js` if it can run in node): a mod item `{ tool: { type: 'pickaxe', tier: 3 } }` reports tier 6 and `canHarvest` of Skyglass Ore is true with it; a mod block with `tier: 3` reports 6.
- [ ] **Step 7: Run** `npm test`, `npm run test:e2e`, the mods suite — all pass.
- [ ] **Step 8: Commit** "Registry groundwork: tile range, tier ladder, creative palette tabs".

---

### Task 2: Slab and stair shapes

**Files:**
- Create: `src/shapes.js`, `tests/unit/shapes.test.mjs`
- Modify: `src/blocks.js`, `src/mesher.js`, `src/physics.js`, `src/player.js`, `src/main.js` (placement, aiming outline), `src/light.js` only if needed, `tests/unit/mesher.test.mjs`, `tests/e2e/edges.mjs` or new `tests/e2e/shapes.mjs`
- Test: `tests/unit/shapes.test.mjs`, `tests/unit/mesher.test.mjs`, `tests/e2e/shapes.mjs`

**Interfaces:**
- Consumes: `addBlock` (Task 1).
- Produces, in `src/shapes.js`:
  - `shapeBoxes(def)` → array of `[[x0,y0,z0],[x1,y1,z1]]` in block space, or `null` for a full cube.
    - `shape: 'slab'`, `half: 'bottom'` → `[[[0,0,0],[1,0.5,1]]]`; `half: 'top'` → `[[[0,0.5,0],[1,1,1]]]`.
    - `shape: 'stairs'`, `facing: 'n'|'e'|'s'|'w'` (the side the high step is on; +x east, +z south) → the bottom half box plus a top-half box covering the half of the block toward `facing`.
- Produces, in `src/blocks.js`:
  - `addSlab(baseKey)` → registers `<BASE>_SLAB` (bottom) and `<BASE>_SLAB_TOP`, named "`<Base name>` Slab"; `addStairs(baseKey)` → `<BASE>_STAIRS_N/E/S/W`, named "`<Base name>` Stairs". Both copy the base block's tiles, hardness, tool, tier, sound and category. The top slab and the E/S/W stairs drop the bottom slab / N stairs and are hidden from the creative palette (`creative: false`).
  - Def fields: `shape`, `half`, `facing`, `base` (the full block's id). Slabs and stairs have `opaque: false`, `solid: true`, `lightOp: 15`.
  - `blockBox(id)` keeps returning one box for torches and plants; new `blockBoxes(id)` returns the list for any block (`null` for a full cube).
  - First users, registered in this task so the shapes can be tested: `STONE_SLAB`, `STONE_STAIRS_*`, `PLANKS_SLAB`, `PLANKS_STAIRS_*` (base `B.STONE`, `B.PLANKS`).
- [ ] **Step 1: Failing unit tests** (`tests/unit/shapes.test.mjs`, `tests/unit/mesher.test.mjs`):
  - `shapeBoxes` returns the boxes above for each half and facing; the four stair facings are the 90° rotations of one another.
  - Mesh of a lone bottom slab in air: 6 faces (36 vertices), all y within `[oy, oy + 0.5]`.
  - Mesh of a lone stair in air: no two faces overlap, and the total drawn area equals the surface area of the union of its two boxes (compute it in the test from `shapeBoxes`: the sum of both boxes' areas minus twice the face they share).
  - A stone cube with a bottom slab on top of it: neither the cube's top face nor the slab's bottom face is drawn. A cube **beside** a bottom slab keeps its side face. A cube **under a top slab** keeps its top face, and the top slab's bottom face is drawn.
  - A slab's top face is lit by the light of its own cell's upper neighbour when it is a top slab, and for a bottom slab by the brightest of the six neighbours (the cell itself is dark because `lightOp` is 15). Assert a bottom slab under open sky has a top face with sky light 15/15, not 0.
- [ ] **Step 2: Run** the two files — expected: FAIL.
- [ ] **Step 3: Implement the mesher.** For blocks with `shapeBoxes`, emit each box's faces, skipping a face only where it lies on the cell boundary and the neighbour hides it (an opaque cube, or a partial block whose own boxes cover that whole boundary face), and skipping the internal faces shared between a shape's own boxes. UVs follow position (a half-height side shows half the tile). A full cube next to a partial block keeps its face unless the partial block covers that whole boundary face (bottom of a bottom slab, top of a top slab, the back and bottom of stairs). Faces not on the cell boundary take the brightest light of the six neighbouring cells; boundary faces take the neighbour's light as cubes do. `blockDefsForMesher()` carries the boxes so workers produce identical meshes (extend the existing "worker job and inline build produce identical vertex data" test with a stair).
- [ ] **Step 4: Collision and aiming.** `physics.js`: entities collide with each box of a partial block, not the whole cell. Add step-up: when horizontal movement on the ground is blocked by an obstacle no more than 0.5 high with room above it, the entity rises onto it instead of stopping (player and mobs). The ray cast returns the nearest hit among a block's boxes, with that box as `box` for the outline.
- [ ] **Step 5: Placement** (`main.js`):
  - Slab: placed as top when the click is on the lower face of a block or on the upper half of a side face, else bottom. Placing a slab item onto the same kind of slab that occupies the other half replaces it with the base block.
  - Stairs: facing is the direction the player looks (the high step is away from the player).
  - A partial block may not be placed where it would intersect the player's box (same rule as cubes today, using the boxes).
- [ ] **Step 6: e2e** `tests/e2e/shapes.mjs`: build a five-step stone staircase and walk the player forward with only the forward key: the player's y rises by 5 without a jump; place a bottom slab then the same slab on it and read back `B.STONE`; break a top slab and receive one `STONE_SLAB` item; the picked block of a top slab is the bottom slab item; a screenshot under `BLOCKHAVEN_SHOTS` of stairs in the four facings with slabs.
- [ ] **Step 7: Run** `npm test`, `npm run test:e2e` — pass. Report chunk work per task from `workers.mjs`.
- [ ] **Step 8: Commit** "Slab and stair shapes".

---

### Task 3: Stone, wood, earth and colour families

**Files:**
- Modify: `src/content.js`, `src/blocks.js`, `src/items.js`, `src/textures.js`, `src/features.js` (sapling drops only), `tests/unit/content.test.mjs`, `tests/unit/biomes.test.mjs` if counts are asserted there
- Test: `tests/unit/content.test.mjs`, `tests/e2e/smoke.mjs`

**Interfaces:**
- Consumes: `addBlock`, `addSlab`, `addStairs`, `addItem`.
- Produces, in `src/content.js`:
  - `STONES`: rows `{ key, name, base, cobbled }` for `STONE` (cobbled: existing `COBBLE`), `SLATE` (Cobbled Slate), `DEEPSTONE` (Cobbled Deepstone), `GRANITE`, `LIMESTONE`, `BASALT`, `MARBLE`, `SANDSTONE`, `RED_SANDSTONE` (no cobbled form for the last six).
  - `WOODS`: rows `{ key, name, log, leaves }` for `OAK` (existing `LOG`, `LEAVES`, `PLANKS`), `BIRCH`, `PINE`, `REDWOOD`, `ACACIA`, `PALM`, `MANGROVE`, `MAPLE` (name "Amber Maple").
  - `COLOURS`: twelve rows `{ key, name, rgb, source }`:

    | key | name | source (the item that makes the colour) |
    | --- | --- | --- |
    | WHITE | White | `FLOWER_WHITE` |
    | GREY | Grey | `ASH` |
    | BLACK | Black | `I.COAL` |
    | RED | Red | `FLOWER_RED` |
    | ORANGE | Orange | `FLOWER_ORANGE` |
    | YELLOW | Yellow | `FLOWER_YELLOW` |
    | GREEN | Green | `FERN` |
    | CYAN | Cyan | `CORAL_AZURE` |
    | BLUE | Blue | `FLOWER_BLUE` |
    | VIOLET | Violet | `FLOWER_VIOLET` |
    | PINK | Pink | `CORAL_ROSE` |
    | BROWN | Brown | `MUSHROOM_TAN` |

- Blocks registered, in this order (ids follow Task 2's):
  1. Per stone family: Cobbled (where listed and not existing), `POLISHED_<KEY>` ("Polished Slate"), `<KEY>_BRICKS` ("Slate Bricks"; for STONE the key is `STONE_BRICKS`), then slab and stairs of the raw block, of the bricks, and of the cobbled form where there is one. (Stone's raw slab and stairs exist from Task 2: do not register them twice.)
  2. Per wood: `<KEY>_PLANKS` (oak uses existing `PLANKS`, renamed "Oak Planks"), `<KEY>_SAPLING` (cross plant, `drop` itself, category plants), plank slab and stairs (oak's exist from Task 2).
  3. Colour: `GLASS_<COLOUR>` ("Red Stained Glass": like Glass but tinted, drops itself), `TERRACOTTA_<COLOUR>` ("Red Terracotta", hardness 1.25, pickaxe tier 1).
  4. Building: `MOSSY_COBBLE` ("Mossy Cobblestone"), `MUD_BRICKS`, `SALT_BRICKS`, `SNOW_BRICKS`, `ICE_BRICKS`, `LANTERN_COPPER` ("Copper Lantern", emit 14, cube with cutout texture, hardness 0.5), `LANTERN_SILVER` ("Silver Lantern", emit 15), `GLOW_LAMP` ("Glowcap Lamp", emit 13).
  5. Plants: `FLOWER_PINK` ("Rosette"), `FLOWER_CYAN` ("Tidebloom"), `TALL_FERN`, `CATTAIL`, `CACTUS_FLOWER` ("Cactus Bloom"), `BARREL_CACTUS` (cube like Cactus, shorter texture), `VINE_TUFT` ("Hanging Vines", cross), `MUSHROOM_RED` ("Russet Mushroom"), `CORAL_VIOLET` ("Violet Coral").
- Items: `CLAY_BALL` ("Clay Ball"), `BRICK_ITEM` ("Brick"), `CHARCOAL`, `HIDE`, `LEATHER`.
- Behaviour changes: Clay drops 4 Clay Balls; every leaves block drops its own species' sapling at 5% (pine and redwood included, replacing `drop: null`) and oak leaves keep the apple chance; Glass drops itself.
- Recipes added to `RECIPES` (list crafting, interim):
  - Planks: 1 log of a species → 4 planks of that species. Sticks: 2 of any planks → 4. Existing recipes that take `B.PLANKS` or `ANY_LOG` accept any species (`ANY_PLANKS`, `ANY_LOG` extended to all eight).
  - Slab: 3 base → 6 slabs. Stairs: 6 base → 4 stairs. Polished: 4 raw → 4 polished. Bricks: 4 polished → 4 bricks. Mossy Cobblestone: 1 cobble + 1 Moss.
  - Stained glass: 8 Glass + 1 source → 8. Terracotta: 8 Clay + 1 source → 8.
  - Clay Ball + Coal → Brick (interim smelt); 4 Brick → 1 `B.BRICK`; 4 Clay Ball → 1 Clay. Log + Log → 1 Charcoal (interim). Torch accepts Coal or Charcoal. Hide → Leather is 1:1 (interim; nothing drops Hide until mobs are revisited).
  - Mud Bricks: 4 Mud; Salt Bricks: 4 Salt Block; Snow Bricks: 4 Snow; Ice Bricks: 4 Packed Ice. Lanterns: 1 Torch + 4 of the metal's ingot (recipe added in Task 4 when ingots exist; register the blocks now). Glowcap Lamp: 1 Glass + 1 Glowcap Cap.

- [ ] **Step 1: Failing tests** in `tests/unit/content.test.mjs`:
  - Every family row yields its blocks: for each stone, `B['POLISHED_' + key]`, bricks, slabs and four stairs exist with the base's tool and tier; for each wood, planks, sapling, slab, stairs.
  - Names are unique across all blocks and items (no two share a display name), and no name is empty.
  - Every block with a visible shape has `top`, `side`, `bottom` tiles within 0–1023 that `textures.js` actually draws (reuse the approach of the existing "every tile is drawn" test in `biomes.test.mjs`, fixing its blind spot for tile 0 noted in section 2).
  - Every recipe's inputs and output are known items; every craftable family member is reachable from natural blocks (walk the recipe graph from the set of blocks the generator or drops can produce and assert planks, slabs, stairs, polished, bricks, stained glass and terracotta of every family are reached).
  - Block count: `creativeItems()` lists at least 230 blocks at the end of this task.
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** tables, registration and recipes.
- [ ] **Step 4: Textures.** Add generators so a family's tiles derive from its base palette: `polished(base)` (smooth, faint border), `bricks(base)` (running bond, mortar a darker shade), `cobbled(base)`, `planks(wood palette)`, `sapling(wood)`, `stainedGlass(rgb)`, `terracotta(rgb)`. Each new plant, lantern and lamp gets its own drawing. Item sprites for the five items.
- [ ] **Step 5: Look at them.** Render the atlas region 256–767 to a PNG (extend the existing texture-sheet script or add `tools/atlas-sheet.mjs --from 256 --to 767 --out FILE`) and place one of each new block in a row in the game (extend the smoke test's "every natural block placed" check to all blocks, with a screenshot under `BLOCKHAVEN_SHOTS`). Open both images. Fix anything that reads as noise, is too dark to tell apart from its neighbour, or tiles badly. Record the two paths in the report.
- [ ] **Step 6: Run** `npm test`, `npm run test:e2e`, mods suite — pass.
- [ ] **Step 7: Commit** "Stone, wood and colour families".

---

### Task 4: Ores, metals, gems and the tool ladder

**Files:**
- Modify: `src/content.js`, `src/blocks.js`, `src/items.js`, `src/textures.js`, `src/gen.js`, `src/main.js` (harvest gate message), `tests/unit/gen.test.mjs`, `tests/unit/content.test.mjs`
- Test: `tests/unit/gen.test.mjs`, `tests/unit/content.test.mjs`, `tests/e2e/smoke.mjs`

**Interfaces:**
- Consumes: `TIERS`, `GOLD_TOOLS`, `TOOL_TYPES`, `addBlock`, `addItem`, `scaleY`, `terrain.sample(x,z).temp`, `STONE_FAMILY`, `UNDER` regions from `biomes.js`.
- Produces, in `src/content.js`, `ORES` (bands at sea level 192; `tier` is the pickaxe tier needed; `veins` per chunk and `size` are starting values to tune in Task 6):

  | key | block name | y from–to | tier | drops | veins | size | where |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | COAL | Coal Ore (existing `COAL_ORE`) | 8–330 | 1 | `I.COAL` | 14 | 10 | anywhere in rock, including mountains |
  | COPPER | Copper Ore | 120–200 | 2 | Raw Copper | 9 | 8 | |
  | TIN | Tin Ore | 110–190 | 2 | Raw Tin | 7 | 7 | |
  | IRON | Iron Ore | 40–150 | 3 | Raw Iron | 8 | 7 | |
  | SILVER | Silver Ore | 30–110 | 4 | Raw Silver | 3 | 5 | |
  | GOLD | Gold Ore | 10–70 | 4 | Raw Gold | 3 | 6 | ×3 veins and band up to 200 in Badlands |
  | RUBY | Ruby Ore | 8–60 | 5 | Ruby | 2 | 4 | columns with `temp > 0.25` |
  | SAPPHIRE | Sapphire Ore | 8–60 | 5 | Sapphire | 2 | 4 | `temp < -0.25` |
  | TOPAZ | Topaz Ore | 8–60 | 5 | Topaz | 2 | 4 | otherwise |
  | SKYGLASS | Skyglass Ore (existing `ORE`) | 5–40 | 5 | `I.SHARD` | 2 | 5 | also Skyglass Spires, as today |
  | EMBERSTONE | Emberstone Ore | 4–24 | 6 | Raw Emberstone | 3 | 5 | Ember Depths region only |

- Blocks: for each new ore, `<KEY>_ORE` (in stone) and `DEEP_<KEY>_ORE` (in deepstone; placed when the replaced block is `DEEPSTONE`), also `DEEP_COAL_ORE` and `DEEP_SKYGLASS_ORE`; Emberstone has one form, `EMBERSTONE_ORE`, drawn in basalt. Hardness 3 (deep forms 4.5). Storage blocks: `COAL_BLOCK`, `COPPER_BLOCK`, `TIN_BLOCK`, `BRONZE_BLOCK`, `IRON_BLOCK`, `SILVER_BLOCK`, `GOLD_BLOCK`, `RUBY_BLOCK`, `SAPPHIRE_BLOCK`, `TOPAZ_BLOCK`, `SKYGLASS_BLOCK`, `EMBERSTEEL_BLOCK` (names "Block of Copper" etc.; category ores).
- Items: `RAW_COPPER`, `RAW_TIN`, `RAW_IRON`, `RAW_SILVER`, `RAW_GOLD`, `RAW_EMBERSTONE`; `COPPER_INGOT`, `TIN_INGOT`, `BRONZE_INGOT`, `IRON_INGOT`, `SILVER_INGOT`, `GOLD_INGOT`, `EMBERSTEEL_INGOT` ("Embersteel Ingot"); `RUBY`, `SAPPHIRE`, `TOPAZ`. Tools: the five types for copper, bronze, iron, ember and gold, plus `HOE_WOOD`, `HOE_STONE`, `HOE_SKY` (keys `PICK_COPPER`, `AXE_BRONZE`, `HOE_EMBER`, `SWORD_GOLD` and so on; names "Copper Pickaxe", "Emberforged Hoe", "Gilded Sword"). Hoes: speed as the tier's, damage 1.
- Recipes (list crafting, interim):
  - Raw metal + Coal (or Charcoal) → its ingot. 3 Copper Ingot + 1 Tin Ingot → 4 Bronze Ingot. Raw Emberstone + Coal → Embersteel Ingot.
  - Tools as today's pattern with the tier's material (planks, cobble of any family, Copper/Bronze/Iron Ingot, Skyglass Shard, Embersteel Ingot, Gold Ingot): pickaxe 3 + 2 sticks, axe 3 + 2, shovel 1 + 2, sword 2 + 1, hoe 2 + 2.
  - Storage block: 9 of the item → 1 block, and 1 block → 9.
  - Lanterns (blocks from Task 3): 1 Torch + 4 Copper Ingot → Copper Lantern; 1 Torch + 4 Silver Ingot → Silver Lantern.
- Generation (`gen.js`): replace the two-ore pass with a table-driven pass over `ORES`. An ore replaces any `STONE_FAMILY` block (Emberstone replaces Basalt and Magma Rock inside Ember Depths). Bands pass through `scaleY`. The vein count scales with `settings.oreRichness` as vanilla ores do today. Mod ores (`extraOres`) keep their current behaviour and must not shift vanilla ore positions (existing test). Keep the per-ore hash streams independent so adding an ore later does not move the others.
- Harvest gate: breaking a block with too low a tier already drops nothing; add a one-line toast the first time in a session ("This needs a better pickaxe."), not on every hit.

- [ ] **Step 1: Failing tests:**
  - `gen.test`: over 64 chunks of a Standard world every ore in `ORES` occurs at least once, only inside its scaled band (±1 for rounding), and only replacing rock; Emberstone occurs only in columns whose underground region is Ember Depths; rubies only where `temp > 0.25`, sapphires only where `temp < -0.25`.
  - `gen.test`: the same with `{ type: 'custom', sea: 64 }` and `sea: 320`: every ore still occurs, inside the scaled band.
  - `gen.test`: deep forms appear exactly where the replaced block was Deepstone (regenerate the column with ores off, or with richness 0, and compare).
  - `gen.test`: column generation mean stays under 40 ms; determinism and seam tests still pass.
  - `content.test`: every tier has all five tools with the table's stats; each ore's `tier` can be met by a pickaxe craftable from ores of lower tier (walk: wood → stone → copper/tin → bronze → iron → skyglass → ember) so the ladder has no gap; storage block recipes round-trip.
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** tables, blocks, items, recipes, generation.
- [ ] **Step 4: Textures:** `ore(hostTile, fleck rgb, pattern)` overlay generator for both hosts; storage blocks; sprites: `rawOre(rgb)`, `ingot(rgb)`, `gem(rgb)`, and tool sprites generated from the existing wooden tool shapes with the tier's palette (hoe is a new shape). Render the sheet (tiles 256–1023) and open it; record the path.
- [ ] **Step 5: e2e** (`smoke.mjs`): in survival, a wooden pickaxe breaks Copper Ore and gets nothing; a stone pickaxe gets Raw Copper; crafting Raw Copper + Coal gives a Copper Ingot; the toast appears once.
- [ ] **Step 6: Print an ore census:** extend `tools/biome-map.mjs --stats` or add `tools/ore-census.mjs --seed N --chunks 256` printing blocks per chunk for each ore. Put the output in the report.
- [ ] **Step 7: Run** `npm test`, `npm run test:e2e`, mods suite — pass.
- [ ] **Step 8: Commit** "Ores, metals, gems and the tool ladder".

---

### Task 5: Lava

**Files:**
- Modify: `src/blocks.js`, `src/world.js`, `src/mesher.js`, `src/physics.js`, `src/player.js`, `src/entities.js`, `src/gen.js`, `src/textures.js`, `src/main.js` (overlay, death message if any), `tests/unit/gen.test.mjs`
- Create: `tests/unit/fluids.test.mjs`, `tests/e2e/lava.mjs`

**Interfaces:**
- Consumes: `addBlock`, the fluid queue in `world.js` (`waterQueue`, `updateWater`, `waterLevel`, `flowId`).
- Produces, in `src/blocks.js`: `B.LAVA` (source) and three flowing levels registered with `addBlock` (`LAVA_FLOW_1..3`); `isLava(id)`, `lavaLevel(id)` (source 4, flowing 3..1, else 0), `lavaFlowId(level)`; `isFluid(id)`; `B.EMBERGLASS` ("Emberglass": hardness 12, pickaxe tier 5, opaque, dark glassy texture). Lava def: `shape: 'fluid'`, `emit: 15`, `lightOp: 15`, not solid, replaceable, no drop, `hardness: -1`.
- Rules:
  - Lava updates every 0.75 s (water: 0.25 s) and reaches 3 blocks from a source on flat ground (water: 7); it falls like water.
  - When lava and water come to touch (either one moving, or a block update beside them): a **flowing** lava block becomes Basalt; a lava **source** becomes Emberglass. Water is unchanged. The result depends only on the blocks present, not on which one updated first.
  - An entity whose box touches lava takes 4 damage every 0.5 s (player in survival; mobs too) and moves as in water but slower (half water's speed). Dropped items touching lava are removed.
  - With the head in lava the screen shows an orange overlay (like the water overlay).
  - Lava is drawn in the solid pass at full brightness (the mesher's existing `anim` 5), surface 2/16 below the block top for a source, lower for flowing levels as water does.
- Generation: inside the Ember Depths region, cave air at or below `scaleY(14, sea)` becomes lava source, and the Magma Rock stand-in from section 2 stays as the rock around it. Elsewhere no lava generates.

- [ ] **Step 1: Failing unit tests** (`tests/unit/fluids.test.mjs`, using a small in-memory `World` as `streaming.test.mjs` does):
  - A lava source on a flat stone floor spreads to exactly the cells within 3 steps and then the queue empties; ticking further changes nothing.
  - A lava source above a 5-deep shaft falls to the bottom and spreads there.
  - Flowing lava next to a water source becomes Basalt; a lava source next to water becomes Emberglass; the same final blocks result when the water is placed first and when the lava is placed first.
  - The same across a chunk border, with the two chunks ensured in either order.
  - A lava source at the edge of loaded chunks ticks without throwing and does not create chunks.
  - Removing the source drains the flow (as water does).
  - Water's behaviour is unchanged (re-assert the existing water expectations: reach 7, tick 0.25 s).
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** blocks, rules, meshing, contact damage, overlay.
- [ ] **Step 4: Generation** and its tests in `gen.test.mjs`: lava appears only in Ember Depths columns at or below the scaled level; generated lava is at rest (a generated chunk queues no fluid updates until something changes next to it); column generation mean stays under 40 ms.
- [ ] **Step 5: e2e** `tests/e2e/lava.mjs`: place a lava source in creative and wait: it spreads 3 and stops; in survival standing in it costs health; pour water beside it and read back Emberglass; a screenshot under `BLOCKHAVEN_SHOTS` of a lit lava pool in a dark cave.
- [ ] **Step 6: Run** `npm test`, `npm run test:e2e` — pass.
- [ ] **Step 7: Commit** "Lava".

---

### Task 6: Saplings, tuning and the snapshot

**Files:**
- Modify: `src/world.js`, `src/features.js`, `src/main.js`, `src/gen.js` (tuning only), `README.md`, `package.json`, `package-lock.json`, tests as needed
- Create: `tests/unit/growth.test.mjs`

**Interfaces:**
- Consumes: the tree writers behind `FEATURES`/`TREES` in `features.js`; `WOODS`.
- Produces, in `src/world.js`: `randomTicks(dt, cx, cz, rnd)`: each 0.05 s game tick, for every loaded chunk within 6 chunks of `(cx, cz)` at state LIT, pick 3 random cells in each non-empty section and call the block's `onRandomTick` if it has one. `rnd` is injectable for tests; the game passes `Math.random` (growth is play, not generation, so it need not be deterministic).
- Sapling rule: on a random tick, a sapling with light (sky or block) of at least 9 above it and soil below (Grass, Dirt, Coarse Dirt, Mud, Moss; Sand kinds for palm; Mud or water-adjacent for mangrove) advances a hidden stage; on the third advance it tries to grow its species' tree at that spot using the same writer generation uses, replacing only air, plants and the sapling itself. If the trunk's space is blocked it stays a sapling and tries again later. Mean time to grow in good conditions: 3–8 minutes; state the measured figure in the report. Redwood grows the single-trunk variant from one sapling.
- Grown trees are written with `world.setBlock`, so they are saved as edits and mesh like any edit.

- [ ] **Step 1: Failing tests** (`tests/unit/growth.test.mjs`): with an injected `rnd`, a sapling on grass under open sky becomes that species' log within a bounded number of ticks, for all eight species; a sapling in darkness (light 4) never grows; a sapling under a stone ceiling 2 above stays a sapling; growth never replaces a non-replaceable block (surround the spot with glass and compare before/after outside the tree's cells); random ticks touch no chunk beyond 6 from the centre.
- [ ] **Step 2: Run** — expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` — pass.
- [ ] **Step 5: Play it and tune.** In a survival Standard world, go from nothing to an iron pickaxe using only what the world gives, and note every point where progress stalled or a recipe was unobtainable; fix those. Check with the ore census that a player digging a 2-wide tunnel 200 blocks long at each band's middle meets each ore of that band at least once on average (gems and emberstone: one in three tunnels); adjust `veins`/`size` in `ORES`. Report the final table.
- [ ] **Step 6: Carry-overs from section 2's review that touch this section's code:**
  - New logs now have plank recipes (done in Task 3): confirm for all eight.
  - `oreRichness: 0` in a Custom world also removes mod ores (`gen.js`).
  - Flat worlds stay ore-free (ruling from section 2); state it in the README's world type notes.
- [ ] **Step 7: Budgets and suites.** Run and report: `npm test` (column generation mean), `node tests/e2e/workers.mjs` (chunk work per task), `node tests/e2e/memory.mjs`, `node tests/e2e/drawing.mjs` (draw calls), title-ready time, the mods suite, `npm run build:linux` and the desktop start check used in section 2 (`xvfb-run`, with `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`). All within the Global Constraints' budgets.
- [ ] **Step 8: Version and notes.** `package.json` and both `package-lock.json` entries to `2.5.0-snapshot.3`; README: a snapshot-3 paragraph (shapes, families, ores and tiers, lava, saplings, and that crafting is still the list screen until snapshot 4).
- [ ] **Step 9: Commit** "Blockhaven 2.5.0-snapshot.3".

# Blockhaven 2.5 Section 2: World Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 9-biome generator with a new one: 31 surface biomes and 3 underground ones, taller and more varied terrain, three cave kinds, layered stone, eight tree species, small structures, biome colour tints, and seven world types including Custom. Ships as 2.5.0-snapshot.2.

**Architecture:** Generation stays a pure function that runs in workers: `generateColumn(seed, cx, cz, extraOres, settings)`. A new `terrain.js` samples climate, height and biome for any (x, z); `biomes.js` is a data table; `gen.js` builds the column from them. Decoration (trees, plants, structures) stays on the main thread in `World.populate`, because it crosses chunk borders and must run before mod `chunkGenerated` hooks, but the shapes move to a pure `features.js`. World type and settings are one normalised object (`gensettings.js`) stored in the world's list entry.

**Tech Stack:** Browser ES modules, no bundler; Web Workers; `node --test` unit tests; Playwright e2e (one browser at a time).

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 2: world generation". Read "Anti-goals", "Constraints" and the note under the ore table about anchoring to sea level too.

## Global Constraints

- Generation is deterministic for a given seed, world type and settings. No `Math.random`, no `Date`, no iteration over unordered state in `terrain.js`, `gen.js` or `features.js`.
- `terrain.js`, `biomes.js`, `gen.js`, `features.js` and `gensettings.js` import nothing that touches the DOM, `World` or `main.js`. They must run in a worker and under Node.
- Names, textures and biomes are original. Do not copy another game's block names, art or biome layouts.
- Textures are 32×32 and drawn by code in `src/textures.js`, in the existing style. No image files.
- No build step. Plain ES modules.
- World height 512 (`WH`). Bedrock at y 0. Nothing solid is generated above `WH - 16`.
- Default sea level 192. A world's sea level comes from its settings (64–320), never from the `SEA` constant, in any code this plan touches.
- Underground heights (stone layers, cave kinds, ore bands, mod ores) are written for sea level 192 and scaled by `sea / 192`. Above the sea, heights are offsets from sea level.
- Existing block ids 0–47 keep their meaning. New vanilla blocks use ids 16384–24575. Mods' high range starts at 24576. Mod ids 64–255 are unchanged.
- Mod API stays 1.2.0. `api.world.biome()` returns the same key as before for the nine old biomes: `ocean`, `plains`, `forest`, `birch_forest`, `taiga`, `tundra`, `desert`, `badlands`, `mountains`.
- All 16 mods in `/home/user/blockhaven-mods/mods` still load (`BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs`).
- The world type and settings are saved with the world and cannot be changed after creation.
- Budgets: a column generates in under 40 ms on average in Node (128 columns, Standard); chunk work per main-thread task stays under 50 ms (`tests/e2e/workers.mjs`); memory stays under 600 MB extrapolated (`tests/e2e/memory.mjs`).
- Commit messages end with the two trailer lines given in the dispatch. No model names in code.
- Not in this section (do not add): lava, new ores, slabs, stairs, chests, saplings, crafting changes. Where the spec's section 2 needs one of them, this plan says what stands in.

**Stand-ins decided here:**
- Lava does not exist until section 3. Ember Depths and Ashlands use a glowing `MAGMA` rock block instead of lava pools; section 3 adds the pools.
- Buried caches need chests (section 4). They are left out; boulders, fallen logs, desert wells and ruined towers are in.
- Only coal and skyglass ore exist. They may replace any stone-family block. Section 3 adds the rest.

## Review Focus

1. **A column far from the origin** (x or z beyond ±1,000,000, and negative coordinates): terrain must be continuous across chunk borders with no seams or repeats. Test in Task 3.
2. **Extreme Custom settings together** (sea 64 with height scale 2; sea 320 with height scale 2; every biome but one disallowed; all densities 0): generation must not throw, must stay inside 0..`WH - 16`, and must leave a place to spawn. Tests in Tasks 3 and 8.
3. **A world entry with missing, unknown or malformed `gen`** (older snapshot-1 entries have `{ type: 'standard' }`; a hand-edited file may hold anything): it loads as Standard, or with bad fields replaced by defaults, and never throws. Test in Task 1.
4. **Trees and structures at chunk borders and near the world top:** nothing is cut off at a border whichever chunk loads first, and nothing is written outside 1..`WH - 1`. Test in Task 6.
5. **Spawn in worlds with little land** (Archipelago, Single Biome: Deep Ocean, Flat): the player starts on solid ground above water, or on the sea floor only if no land exists within the search. Test in Task 8.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/gensettings.js` (new) | World types, the settings shape, defaults, `normalizeGen`, labels |
| `src/biomes.js` (new) | Biome ids, names, keys and per-biome data (surface blocks, tints, decoration tables, height character) |
| `src/terrain.js` (new) | `Terrain` class: climate, height, biome, river and tint for any (x, z) |
| `src/gen.js` (rewrite) | Build one column: density, surface, stone layers, caves, underground biomes, ores |
| `src/features.js` (new) | Pure shapes: trees, giant mushrooms, plants, structures, written through a `place` callback |
| `src/blocks.js`, `src/textures.js`, `src/items.js` | New natural blocks, their tiles, creative list |
| `src/mesher.js`, `src/renderer.js` | Per-vertex biome tint |
| `src/world.js`, `src/workers.js`, `src/jobs-worker.js`, `src/main.js`, `src/weather.js`, `src/modding.js` | Carry settings, use `Terrain`, world sea level, biome keys |
| `src/worlds.js`, `src/title.js`, `index.html`, `style.css` | Create World: type picker, Custom settings, list label |
| `tools/biome-map.mjs` (new) | Writes a top-down PNG of biomes and heights for tuning, in Node |

---

### Task 1: World types and settings

**Files:**
- Create: `src/gensettings.js`, `tests/unit/gensettings.test.mjs`
- Modify: `src/worlds.js` (`createWorld`)

**Interfaces:**
- Produces:
  - `WORLD_TYPES`: ordered array of `{ key, label, hint }` with keys `standard`, `large_biomes`, `towering`, `archipelago`, `flat`, `single_biome`, `custom`, and labels exactly `Standard`, `Large Biomes`, `Towering`, `Archipelago`, `Flat`, `Single Biome`, `Custom`.
  - `DEFAULT_GEN`: frozen `{ type: 'standard', sea: 192, heightScale: 1, roughness: 1, biomeSize: 1, tempBias: 0, humBias: 0, biomes: null, caveDensity: 1, oreRichness: 1, treeDensity: 1, structures: true, skyIslands: true, landBias: 0, flat: false }`.
  - `GEN_RANGES`: `{ sea: [64, 320], heightScale: [0.5, 2], roughness: [0.5, 2], biomeSize: [0.25, 4], tempBias: [-1, 1], humBias: [-1, 1], caveDensity: [0, 2], oreRichness: [0, 3], treeDensity: [0, 3], landBias: [-1, 1] }`.
  - `normalizeGen(input, biomeKeys) → settings`: always returns a complete, frozen settings object. `biomeKeys` is the array of valid surface biome keys (passed in so this file does not import `biomes.js`).
  - `genLabel(settings, biomeName) → string` for the Worlds list.
  - `worlds.createWorld({ ..., gen })` stores `normalizeGen(gen, …)`.

- [ ] **Step 1: Write failing tests** in `tests/unit/gensettings.test.mjs`:
  - `normalizeGen(undefined, KEYS)`, `normalizeGen(null, KEYS)`, `normalizeGen('x', KEYS)`, `normalizeGen({ type: 'nope' }, KEYS)` each deep-equal `DEFAULT_GEN`.
  - `normalizeGen({ type: 'standard' }, KEYS)` deep-equals `DEFAULT_GEN` (the snapshot-1 entry shape).
  - Presets: `large_biomes` → `biomeSize: 2`, everything else default; `towering` → `heightScale: 1.8, roughness: 1.6`; `archipelago` → `landBias: -0.55`; `flat` → `flat: true, structures: false, skyIslands: false, treeDensity: 0, caveDensity: 0`; `single_biome` with `biomes: ['desert']` keeps exactly that one key, and with a missing or invalid list becomes `['plains']`.
  - A preset type ignores other fields passed with it: `normalizeGen({ type: 'towering', sea: 100 }, KEYS).sea === 192`.
  - `custom`: numbers are clamped to `GEN_RANGES` (`sea: 9999` → 320, `sea: 'abc'` → 192, `sea: 100.6` → 101 since sea is an integer; `heightScale: NaN` → 1); `biomes` is filtered to known keys, and an empty result becomes `null` (all allowed); booleans accept only `true`/`false`, anything else is the default; `landBias` and `flat` cannot be set through `custom` (they stay 0 and false).
  - The result is frozen and has exactly the keys of `DEFAULT_GEN`.
  - `genLabel`: `Standard`; `Single Biome: Desert` (with the name passed in); `Custom`.
- [ ] **Step 2:** Run `npm test`; the new tests fail.
- [ ] **Step 3:** Implement `src/gensettings.js`. Change `worlds.createWorld` to take `gen` and store the normalised object (import the biome keys from `biomes.js` in Task 2; until then pass an empty array, which Task 2 replaces).
- [ ] **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit: `World types and generation settings`.

---

### Task 2: Natural blocks, textures and the biome table

**Files:**
- Modify: `src/blocks.js`, `src/textures.js`, `src/items.js` (`CREATIVE_ITEMS`), `src/modding.js` (`BLOCK_IDS`, saved-id check), `src/worlds.js`
- Create: `src/biomes.js`, `tests/unit/biomes.test.mjs`
- Test: `tests/e2e/smoke.mjs`

**Interfaces:**
- Produces in `blocks.js`:
  - `VANILLA_HIGH = { first: 16384, last: 24575 }`; `HIGH_BLOCK_IDS.first` stays 16384 for `isBlockId`; a new `MOD_HIGH_BLOCK_IDS = { first: 24576, last: 65535 }` is what `modding.js` hands out.
  - New `B` entries, ids assigned in this order from 16384: `SLATE, DEEPSTONE, GRANITE, LIMESTONE, BASALT, MARBLE, SANDSTONE, RED_SANDSTONE, COARSE_DIRT, MUD, CLAY, BLACK_SAND, PACKED_ICE, SALT_BLOCK, MOSS, ASH, MAGMA, REDWOOD_LOG, REDWOOD_LEAVES, ACACIA_LOG, ACACIA_LEAVES, PALM_LOG, PALM_LEAVES, MANGROVE_LOG, MANGROVE_LEAVES, MAPLE_LOG, MAPLE_LEAVES, GLOWCAP_STEM, GLOWCAP_CAP, PETRIFIED_LOG, FOSSIL_STONE, SKYGLASS_CRYSTAL, CAVE_CRYSTAL, CORAL_ROSE, CORAL_AZURE, CORAL_GOLD, FERN, REEDS, SHRUB, DRY_GRASS, FLOWER_BLUE, FLOWER_WHITE, FLOWER_VIOLET, FLOWER_ORANGE, MUSHROOM_TAN, MUSHROOM_SPOTTED, GLOWSHROOM, CAVE_MOSS_TUFT`.
  - `STONE_FAMILY: Uint8Array(BLOCK_ID_LIMIT)` flagging `STONE, SLATE, DEEPSTONE, GRANITE, LIMESTONE, BASALT, MARBLE` (what ores and caves treat as rock).
  - A `tint` field on block defs: `'none'` (default), `'grass'` or `'leaf'`. Grass top and tall grass, fern, shrub get `'grass'`; every leaves block except `MAPLE_LEAVES` and `GLOWCAP_CAP` gets `'leaf'`.
- Produces in `biomes.js`:
  - `BIOME`: ids. The first nine keep their numbers (`OCEAN 0 … MOUNTAINS 8`). Then, in order: `DEEP_OCEAN, WARM_REEF, FROZEN_OCEAN, RIVER, BEACH, MEADOW, REDWOOD_RAINFOREST, SWAMP, SAVANNA, SHRUBLAND, SALT_FLATS, RAINFOREST, MANGROVE_COAST, GLACIER, ALPINE_PEAKS, HIGHLAND_STEPPE, SKYGLASS_SPIRES, GLOWCAP_HOLLOW, ASHLANDS, AMBER_WOODS, PETRIFIED_FOREST, SKYREACH` (31 in all, ids 0–30).
  - `UNDER = { NONE: 0, CRYSTAL_CAVERNS: 1, MOSSY_HOLLOWS: 2, EMBER_DEPTHS: 3 }`.
  - `BIOME_NAMES[id]` (display names exactly as in the spec table; id 3 stays `Birch Forest`), `BIOME_KEYS[id]` (lower-case, underscores; the first nine as listed in Global Constraints), `SURFACE_BIOME_KEYS`.
  - `BIOMES[id] = { top, filler, fillDepth, underwaterTop, grass: [r,g,b], leaf: [r,g,b], decor: [[feature, chancePerColumn], …], precip: 'rain' | 'snow' | 'none', spawnable: boolean }`. Feature names are the ones Task 6 defines.

- [ ] **Step 1: Write failing tests** in `tests/unit/biomes.test.mjs`:
  - `Object.keys(BIOME).length === 31`; ids are 0..30 with no gaps; `BIOME.OCEAN === 0 … BIOME.MOUNTAINS === 8`.
  - `BIOME_KEYS.slice(0, 9)` equals the nine keys in Global Constraints.
  - Every `BIOMES[id]` has a `top` and `filler` that are real block ids (`BLOCKS[id].name !== 'Air'`), `grass` and `leaf` arrays of three numbers in 0..255, a `precip` from the allowed set, and decoration chances that sum to less than 1.
  - Every new `B` id is in 16384..24575, ids are unique, and each has a def whose `top`, `side`, `bottom` tiles are distinct from the Air def's (i.e. a texture was assigned).
  - `isBlockId` is true for every new id.
- [ ] **Step 2:** `npm test`; fails.
- [ ] **Step 3:** Add the blocks. Properties to pin:
  - Stones: `tool: 'pickaxe'`, `tier: 1`, hardness — slate 1.8, deepstone 3, granite 1.8, limestone 1.2, basalt 2, marble 1.8, sandstone 1, red sandstone 1. Each drops itself.
  - `MAGMA`: `emit: 10`, hardness 2, pickaxe tier 1. `GLOWCAP_CAP`: `emit: 9`. `GLOWSHROOM`: cross, `emit: 7`. `CAVE_CRYSTAL`: cube, cutout, not opaque, `emit: 8`, sound `glass`. `SKYGLASS_CRYSTAL`: cube, cutout, not opaque, `emit: 5`, pickaxe tier 2, drops item 258 (the existing skyglass shard).
  - `BLACK_SAND`: gravity, shovel. `MUD`, `CLAY`, `COARSE_DIRT`, `ASH`, `MOSS`: shovel. `PACKED_ICE`: opaque, pickaxe. `SALT_BLOCK`: pickaxe.
  - Logs like `LOG`; leaves like `LEAVES`. `PETRIFIED_LOG`: pickaxe tier 1, hardness 2.5, sound `stone`. `FOSSIL_STONE`: like stone, drops itself.
  - Corals: cube, hardness 0.6, sound `stone`. Plants: `plant(…)`.
- [ ] **Step 4:** Draw a tile for each new block in `src/textures.js` (add `T` entries after the existing ones, below the crack tiles' range or after tile 80's item block as that file already arranges). Grass top, tall grass, fern, shrub and all `'leaf'`-tinted leaves are redrawn in **neutral grey-green luminance** so a tint multiplies cleanly (Task 5 applies the tint; until Task 5 lands they look greyish, which is expected mid-plan).
- [ ] **Step 5:** Add every new block to `CREATIVE_ITEMS`. In `modding.js`, hand out high ids from `MOD_HIGH_BLOCK_IDS`; a saved mod block id inside `VANILLA_HIGH` is given a fresh id (same path as the existing "saved id now out of range" handling). Add a unit or e2e check for that remap.
- [ ] **Step 6:** Write `src/biomes.js`. Give `worlds.createWorld` the real `SURFACE_BIOME_KEYS`.
- [ ] **Step 7:** Extend `tests/e2e/smoke.mjs`: place each new block once in a row near the player through `window.game.world.setBlock`, wait for meshes, assert no page errors and that `getBlock` reads each id back. Save a screenshot to the scratch directory named in the dispatch for the controller to look at.
- [ ] **Step 8:** `npm test`, `node tests/e2e/smoke.mjs`, and the mods suite pass.
- [ ] **Step 9:** Commit: `Natural blocks for the new generator, and the biome table`.

---

### Task 3: Terrain sampler

**Files:**
- Create: `src/terrain.js`, `tests/unit/terrain.test.mjs`, `tools/biome-map.mjs`

**Interfaces:**
- Consumes: `normalizeGen` output; `BIOME`, `BIOMES`, `BIOME_KEYS`.
- Produces:
  - `new Terrain(seed, settings)`; `terrain.sea`.
  - `terrain.sample(x, z) → { height, biome, temp, hum, river, amp, island }`:
    - `height`: surface y before 3D detail (a float); for water biomes it is the sea floor.
    - `biome`: a `BIOME` id.
    - `temp`, `hum`: −1..1 after bias.
    - `river`: 0..1, how deep inside a river channel.
    - `amp`: strength of 3D detail noise at this column (overhangs and cliffs).
    - `island`: `null`, or `{ base, top }` y range of a Skyreach island over this column.
  - `terrain.tint(x, z) → { grass, leaf }`, each packed RGB565, blended over biome borders (average of `BIOMES[b].grass` over a 9-point stencil at ±4 blocks).
  - `terrain.under(x, y, z) → UNDER id`.
  - `terrain.findSpawn() → [x, z]`: spiral search in steps of 8, up to 8000 probes, for a column with `BIOMES[b].spawnable`, height in `sea + 2 … sea + 40`, and `river === 0`; falls back to the highest column seen.
  - `tools/biome-map.mjs`: `node tools/biome-map.mjs --seed 1 --type standard --size 4096 --step 8 --out map.png` writes a biome-colour map and a height map side by side (write the PNG with `zlib` from Node's standard library; no new dependency).

**Design decided here:**
- Fields (all 2D fbm from the existing `Noise`): continentalness, erosion, peaks-and-valleys (ridged), temperature, humidity, and a low-frequency "weirdness" that selects invented biomes. Horizontal frequencies are divided by `biomeSize`.
- Height = sea + continental curve + mountains(continent, erosion, ridges) × `heightScale`, plus small detail × `roughness`. `landBias` shifts continentalness. Cap at `WH - 16 - 24`. Standard mountains peak near y 420.
- Rivers: where |river noise| is under a width that narrows with altitude, pull height down toward `sea - 3` and mark `river`. No rivers above `sea + 90` or in ocean.
- Biome choice, in order: ocean kinds by depth and temperature; `RIVER` where `river > 0.5` and height < sea; `BEACH` on low coast; high biomes by height (`ALPINE_PEAKS` above `sea + 150`, `MOUNTAINS` above `sea + 85`, `HIGHLAND_STEPPE` on high, low-erosion plateaus); otherwise the nearest biome in (temp, hum) space from a table of ideal points, with invented biomes taking over where weirdness is high. `SKYREACH` marks columns where an island exists and `skyIslands` is on.
- `settings.biomes` (allowed list): a disallowed land biome is replaced by the nearest allowed land biome in (temp, hum). Water biomes are replaced only if no water biome is allowed, in which case height is raised to `sea + 4`. `flat`: height `sea`, biome `PLAINS`, no rivers, `amp` 0.
- Biome borders blend height: `height` is computed from continuous fields only, never from the chosen biome id, except small per-biome offsets (swamp, salt flats flatten toward `sea + 1`; badlands terrace) blended by a smooth weight.

- [ ] **Step 1: Write failing tests** in `tests/unit/terrain.test.mjs` (seed 12345 unless stated; "sample area" = an 8192 × 8192 square centred on the origin, step 16):
  - Determinism: two `Terrain` objects with the same seed and settings give identical `sample` and `tint` at 500 points; a different seed differs at more than 90% of them.
  - Standard variety: all 31 biomes occur; none except the ocean kinds together exceeds 20% of samples; ocean kinds together are 20–45%; each land biome is at least 0.15%.
  - Standard heights: max is 380–470; min ≥ 40; at least 5% of land is above `sea + 85`.
  - Continuity: |height(x+1, z) − height(x, z)| ≤ 6 for 20,000 random points, including points with |x|, |z| up to 2,000,000 and negative values.
  - Rivers: at least 0.5% of samples have `biome === RIVER`, and every one of those has height < sea.
  - `large_biomes`: the mean run length of equal biome along 50 scan lines is 1.6–2.4× Standard's.
  - `towering`: the 95th-percentile land height is at least 60 above Standard's; nothing above `WH - 40`.
  - `archipelago`: ocean kinds are 70–92%, and land exists.
  - `flat`: every sample is `{ height: 192, biome: PLAINS, river: 0, island: null }`.
  - `single_biome` desert: every sample's biome is `DESERT`.
  - Custom `biomes: ['taiga', 'ocean']`: only those two (plus nothing else) occur.
  - Custom `sea: 64, heightScale: 2` and `sea: 320, heightScale: 2`: no throw; heights within 1..`WH - 40`; `findSpawn()` returns finite numbers.
  - `skyIslands: false`: no `SKYREACH`, every `island` is null.
  - `findSpawn()` for Standard lands on a spawnable biome above sea; for `single_biome` `deep_ocean` it returns finite numbers.
  - `tint`: at a point 200 blocks inside a large single-biome world it equals that biome's packed colour; values always fit in 16 bits.
- [ ] **Step 2:** `npm test`; fails.
- [ ] **Step 3:** Implement `Terrain`. Tune parameters until the tests pass.
- [ ] **Step 4:** Write `tools/biome-map.mjs`. Run it for `standard`, `large_biomes`, `towering` and `archipelago` (seed 1, size 4096, step 8) into the scratch directory from the dispatch. Look at the images and retune until: biomes form coherent regions (no speckle), cold and hot biomes are not adjacent without a temperate band, rivers are continuous lines reaching the sea, and mountains form ranges. Report the image paths.
- [ ] **Step 5:** `npm test` passes; record the mean time of `sample()` in the report.
- [ ] **Step 6:** Commit: `Terrain sampler: climate, heights, rivers and 31 biomes`.

---

### Task 4: Column generator

**Files:**
- Rewrite: `src/gen.js`
- Modify: `src/workers.js` (`runJob`), `src/jobs-worker.js` (comment), `src/world.js` (`generate`, `request`, `climate`/`biomeAt`, `addColumn`), `src/main.js` (pool init, world construction), `tests/unit/gen.test.mjs`, `tests/unit/workers.test.mjs`, `tests/unit/streaming.test.mjs`

**Interfaces:**
- Consumes: `Terrain`, `BIOMES`, `UNDER`, `STONE_FAMILY`, `normalizeGen`.
- Produces:
  - `generateColumn(seed, cx, cz, extraOres, settings) → { blocks: ColumnStore, surf: Int16Array(256), ground: Uint16Array(256), biome: Uint8Array(256), grassTint: Uint16Array(256), leafTint: Uint16Array(256) }`.
  - `scaleY(y192, sea) = Math.max(1, Math.round(y192 * sea / 192))` for underground heights; `oreY(yOld, sea) = scaleY(yOld + 144, sea)`.
  - Worker init message gains `settings`; the `gen` reply gains `grassTint`, `leafTint` (transferred).
  - `new World(seed, mods, settings)`; `world.settings`, `world.sea`, `world.terrain`; `world.biomeAt(x, z)` and `world.climate(x, z)` (returns `terrain.sample`) keep working. `Chunk` gains `grassTint`, `leafTint`.
  - `re-exported from world.js`: `BIOME`, `BIOME_NAMES` (now from `biomes.js`), so existing imports keep working.

**Design decided here:**
- Density: `terrain.sample` on a 5 × 5 lattice per chunk (every 4 blocks, bilinear) for height and amp; biome, river and island per column from the nearest lattice point refined by one direct `sample` only where the four corners disagree. 3D detail noise on the existing coarse grid, strength `amp × roughness`.
- Surface: `BIOMES[b].top / filler / fillDepth / underwaterTop`; snow line by temperature and height; badlands clay bands as today; `BEACH` and river banks sand or gravel.
- Stone by depth (y for sea 192, scaled with `scaleY`): deepstone below 48, slate 48–110, stone above; the boundaries dither over ±3 blocks by hash. Pockets from two low-frequency 3D noises: granite and limestone in the stone layer, basalt and marble in slate and deepstone; basalt also under `ASHLANDS`.
- Caves, each scaled by `caveDensity` (0 removes all): winding tunnels (the existing two-noise intersection) from y 8 to the surface; caverns (one low-frequency 3D noise above a threshold) between scaled y 30 and 130; lava-lit chambers below scaled y 30, floored with `MAGMA` patches. Caves never open under water (`isWater` above ⇒ keep) and stop 6 blocks below the surface in water biomes.
- Underground biomes (`terrain.under`) dress cave surfaces inside this column only: Crystal Caverns put `CAVE_CRYSTAL` on floors and ceilings (about 6% of exposed cells); Mossy Hollows put `MOSS` on floors with `CAVE_MOSS_TUFT` or `GLOWSHROOM` above (about 20% and 3%); Ember Depths put `MAGMA` in floors and walls (about 10%) and turn nearby stone to `BASALT`.
- Skyreach: where `sample.island` is set, a second solid body between `island.base` and `island.top` (grass, dirt, stone), tapering to a point below.
- Skyglass Spires: `SKYGLASS_CRYSTAL` pillars 6–30 blocks tall on about 1.5% of columns (in-column only), with a 3 × 3 base where neighbours inside the same chunk allow.
- Ashlands: `BLACK_SAND` surface, `BASALT` columns 2–9 tall on about 4% of columns, `MAGMA` patches in hollows.
- Ores: `vein()` replaces any `STONE_FAMILY` block. Coal: count `16 × oreRichness`, old-world y 6–110 via `oreY`; skyglass ore: `4 × oreRichness`, old y 4–34, and `2 × oreRichness` extra under `SKYGLASS_SPIRES`. Mod ores as today through `oreY`, clamped. Counts are rounded with a hash so fractional richness is deterministic.
- `flat`: bedrock, stone up to `sea - 4`, 3 dirt, grass at `sea`; no caves, ores or water.
- `surf` is the top non-air, non-water block (an island top where there is one); `ground` is its id.

- [ ] **Step 1: Rewrite `tests/unit/gen.test.mjs`** (keep the storage-shape tests that still apply). Seed 12345, Standard unless stated:
  - Determinism: `generateColumn` twice gives byte-equal section data and equal `surf`, `biome`, tints. Through the pool's inline path and through `runJob` likewise.
  - Seams: for 40 chunk pairs sharing an edge, |`surf` difference| across the shared edge ≤ 8 for at least 95% of edge columns.
  - y 0 is bedrock everywhere; nothing non-air above `WH - 16`; `surf[i]` is the true top non-air non-water cell.
  - Stone layers: over 64 columns, cells with y < 40 that are rock are mostly deepstone (> 80%); between 60 and 100 mostly slate (> 60%); the count of plain `STONE` below y 40 is under 5%.
  - Caves: over 64 land columns, air cells below `surf - 8` are 2–18% of the volume; with `caveDensity: 0`, under 0.1%.
  - No water cell has air directly beside or below it underground (a flooded cave check): 0 such cells below `sea - 8` over 64 columns.
  - Ores: coal and skyglass ore both occur; with `oreRichness: 0` neither occurs; with 3, coal count is 2.4–3.6× the Standard count over 64 columns.
  - Mod ore: `extraOres: [{ block: 200, count: 8, minY: 10, maxY: 40, size: 5 }]` appears only between `oreY(10, 192)` and `oreY(40, 192)`; with `sea: 96`, only between `oreY(10, 96)` and `oreY(40, 96)`.
  - `flat`: every column is bedrock, stone, 3 dirt, grass at 192, air above.
  - `sea: 64` and `sea: 320` with `heightScale: 2`: no throw, invariants above hold.
  - Far away: chunk (125000, −125000) generates and satisfies the invariants.
  - Each of the three underground biomes' marker blocks (`CAVE_CRYSTAL`, `MOSS`, `MAGMA`) occurs somewhere in a 24 × 24 chunk area (find a seed/area where each occurs and pin it).
  - Speed: mean over 128 Standard columns under 40 ms (print the figure).
- [ ] **Step 2:** `npm test`; fails.
- [ ] **Step 3:** Implement `gen.js`. Thread `settings` through `runJob`, the pool init in `main.js`, `World` (constructed with the world entry's `gen` via `normalizeGen`), `request`/`generate`/`addColumn`.
- [ ] **Step 4:** Replace `SEA` with `world.sea` in `World.populate` and anywhere else in `world.js` that reads it for generation. Leave `main.js` spawn and weather for Task 8.
- [ ] **Step 5:** Update `workers.test.mjs` and `streaming.test.mjs` for the new signature. `npm test` passes.
- [ ] **Step 6:** `node tests/e2e/smoke.mjs` and `node tests/e2e/workers.mjs` pass (run one after the other). Trees will be sparse or wrong in new biomes until Task 6; that is expected.
- [ ] **Step 7:** Commit: `New column generator: layered stone, three cave kinds, underground biomes, sky islands`.

---

### Task 5: Biome tints in the mesher

**Files:**
- Modify: `src/mesher.js`, `src/renderer.js`, `src/world.js` (edit paths that build a mesh inline), `tests/unit/mesher.test.mjs`
- Test: `tests/e2e/smoke.mjs`

**Interfaces:**
- Consumes: `Chunk.grassTint`, `Chunk.leafTint` (Uint16Array(256), RGB565); block `tint` field.
- Produces:
  - `blockDefsForMesher()` adds `tint: Uint8Array` (0 none, 1 grass, 2 leaf).
  - `packSection(world, cx, sy, cz)` result gains `G` and `F`: `Uint16Array(18 * 18)` of grass and leaf tints for the section's columns plus a one-column border (neighbour chunk values; the centre chunk's edge value where a neighbour is missing).
  - `buildSectionMesh(P, L, ox, oy, oz, defs, G, F)`; when `G`/`F` are omitted, tint is white. The mesh job message carries `G` and `F`.
  - Vertex format: `STRIDE` goes from 9 to 12, adding `r, g, b` (0..1) at the end. The renderer multiplies the texture colour by it.

**Design decided here:**
- A vertex's tint is the average of the four columns that touch that corner, so colour blends smoothly between columns.
- Grass block: tint applies to the top face only. The side texture keeps its drawn colours (its green fringe is drawn mid-green and left untinted).
- Water is not tinted in this section.

- [ ] **Step 1: Failing unit tests:** a single `GRASS` cube with `G` all one colour has that colour on its top-face vertices and white on side and bottom faces; a `LEAVES` cube has the `F` colour on all faces; a `STONE` cube is white everywhere; with `G` differing between two adjacent columns, the shared top corner carries the average; vertex count × 12 equals the array length.
- [ ] **Step 2:** `npm test`; fails.
- [ ] **Step 3:** Implement in the mesher, the renderer's attribute setup and shader, and every caller of `packSection`/`buildSectionMesh` (worker job and inline).
- [ ] **Step 4:** Extend `smoke.mjs`: the game loads, a mesh's vertex array length is a multiple of 12, no page errors. Screenshot a grassy view to the scratch directory.
- [ ] **Step 5:** `npm test`, `node tests/e2e/smoke.mjs`, `node tests/e2e/edges.mjs`, `node tests/e2e/memory.mjs` pass. Report the memory figures (mesh data is not in that budget, but report mesh bytes per chunk before and after from `smoke.mjs` if it already prints them).
- [ ] **Step 6:** Commit: `Biome tints for grass and leaves`.

---

### Task 6: Trees, plants and structures

**Files:**
- Create: `src/features.js`, `tests/unit/features.test.mjs`
- Modify: `src/world.js` (`populate`, `decor`, remove the old `DECOR` table and tree code), `src/biomes.js` (final decoration tables)
- Test: `tests/e2e/edges.mjs`

**Interfaces:**
- Consumes: `BIOMES[b].decor`, `hash3`, `Chunk.surf/ground/biome`, `world.settings` (`treeDensity`, `structures`), `world.sea`.
- Produces:
  - `FEATURES`: map of feature name → `{ reach, on(groundId) → boolean, build(place, h, ctx) }`.
    - `place(dx, dy, dz, blockId, trunk)` is relative to the block above the anchor's ground.
    - `h(k)` is a deterministic 0..1 hash for this anchor.
    - `ctx = { sea, top }`.
    - `reach` is the largest |dx| or |dz| the feature writes; at most 15.
  - Feature names: trees `oak, birch, pine, redwood, acacia, palm, mangrove, maple`; `glowcap` (giant mushroom), `petrified` (stone trunk, no leaves); plants `grass, fern, shrub, dry_grass, reeds, cactus, deadbush, flower_r, flower_y, flower_b, flower_w, flower_v, flower_o, mushroom_t, mushroom_s`; coral `coral` (underwater, on sand); structures `boulder, fallen_log, well, tower`.
  - `World.populate(c, only)` keeps its signature and its neighbour-canopy mechanism.

**Design decided here:**
- One feature per column at most, chosen as today by a hash against the biome's table. Tree chances are multiplied by `treeDensity`. Structure anchors are rarer and chosen first: `boulder` 1 in 900 columns in rocky or grassy biomes, `fallen_log` 1 in 700 in forest biomes, `well` 1 in 40,000 in Desert and Salt Flats, `tower` 1 in 60,000 on land that is not ocean, river or glacier. `structures: false` removes all four.
- Shapes: oak, birch, pine as today (moved, unchanged). Redwood: 2 × 2 trunk 18–30 tall, narrow tiered canopy in the top third. Acacia: bent trunk 5–7, flat wide canopy. Palm: leaning trunk 6–9, a star of fronds. Mangrove: trunk on 3–4 stilt roots reaching down up to 4 blocks into water or mud. Maple: oak-like, wider, `MAPLE_LEAVES`. Glowcap: stem 5–9, a domed cap radius 3–4. Petrified: a broken trunk 2–6 tall, sometimes with a `FOSSIL_STONE` block at its foot. Boulder: a blob of radius 1–2 of the local stone or `GRANITE`. Fallen log: 3–6 logs of the biome's main tree lying along x or z. Well: a 3 × 3 sandstone ring, 4 posts, a roof, water inside down 3 blocks. Tower: a ruined ring of `COBBLE` and `STONE`, outer size 7 × 7, 5–11 tall, with gaps.
- Coral and reeds may be placed where the column top is under water (`surf < sea`): coral on sand in `WARM_REEF` at depth ≥ 2; reeds only on shore columns at `surf === sea` next to water. All other features need `surf >= sea`.
- `decor()` keeps refusing to overwrite the player's edits. Features write only air, replaceable plants and leaves, except trunks and structure walls (`trunk = true`), and mangrove roots and well water, which may also replace water.
- Nothing is placed at y ≥ `WH - 1`; a tree whose top would pass `WH - 2` is skipped whole.

- [ ] **Step 1: Failing unit tests** in `features.test.mjs`, using a recording `place`:
  - For every feature, 200 anchors: every write has |dx|, |dz| ≤ its `reach` ≤ 15; the same anchor hash gives identical writes; block ids are real.
  - Each tree writes at least 4 trunk blocks and at least 10 leaf (or cap) blocks, and its lowest trunk block is at dy = 0 (mangrove roots may go below).
  - Redwood height is 18–30; palm trunk 6–9.
  - `tower` writes no block outside a 7 × 7 footprint; `well` contains water cells and a ring of `SANDSTONE`.
- [ ] **Step 2: Failing world-level tests** (same file, real `World` with the inline path, as `streaming.test.mjs` does):
  - Border order: generate and populate a 5 × 5 chunk area in two different orders; every block is identical.
  - No write outside 1..`WH - 1` (wrap `decor` or check the result) on a `towering` world.
  - Over a 16 × 16 chunk Standard area chosen to include forest, at least one each of three different log kinds occurs; with `treeDensity: 0` no log block occurs; with `structures: false` and a seed/area pinned to contain a tower or boulder when on, none occurs.
  - A mod gen hook still runs after decoration and sees the tree blocks.
- [ ] **Step 3:** `npm test`; fails.
- [ ] **Step 4:** Implement `features.js`; rewrite `populate` to use it; finalise `BIOMES[b].decor` so each biome looks like its name (forest biomes dense, steppe and tundra sparse, Meadow mostly flowers, Glowcap Hollow glowcaps with a dim canopy, Amber Woods maple, Petrified Forest petrified trunks, Savanna acacia and dry grass, Mangrove Coast mangroves in shallow water).
- [ ] **Step 5:** Use `tools/biome-map.mjs` to find coordinates of six biomes (Redwood Rainforest, Savanna, Mangrove Coast, Glowcap Hollow, Amber Woods, Skyglass Spires). For each, start the game there (`?seed=1` plus a teleport through `window.game.player.pos`), wait for chunks, and save a screenshot to the scratch directory. Look at each and fix anything that reads wrong (floating trunks, trees in water, canopies cut at borders).
- [ ] **Step 6:** `npm test`, `node tests/e2e/edges.mjs`, `node tests/e2e/smoke.mjs`, and the mods suite pass.
- [ ] **Step 7:** Commit: `Eight tree species, plants and small structures`.

---

### Task 7: Create World screen

**Files:**
- Modify: `index.html`, `style.css`, `src/title.js`, `src/worlds.js`
- Create: `tests/e2e/worldtypes.mjs`

**Interfaces:**
- Consumes: `WORLD_TYPES`, `DEFAULT_GEN`, `GEN_RANGES`, `normalizeGen`, `genLabel`, `SURFACE_BIOME_KEYS`, `BIOME_NAMES`.
- Produces: element ids the tests use — `nw-type` (select), `nw-biome` (select, shown for Single Biome), `nw-custom` (panel, shown for Custom), inputs `nw-g-sea`, `nw-g-heightScale`, `nw-g-roughness`, `nw-g-biomeSize`, `nw-g-tempBias`, `nw-g-humBias`, `nw-g-caveDensity`, `nw-g-oreRichness`, `nw-g-treeDensity` (ranges), `nw-g-structures`, `nw-g-skyIslands` (checkboxes), `nw-g-biomes` (a list of checkboxes, one per surface biome, with "All" and "None" buttons), `nw-g-reset` (button).

**Copy decided here:**
- Type select label: `World type`. Each option shows its label; a hint line under the select shows the type's `hint`: Standard `The full world: every biome, caves and mountains.`; Large Biomes `Each biome covers four times the area.`; Towering `Much taller, steeper land that uses the whole height.`; Archipelago `Mostly ocean, with many islands.`; Flat `Flat grass at sea level, for building.`; Single Biome `The whole world is one biome you choose.`; Custom `Choose your own generation settings.`
- Custom labels: `Sea level`, `Terrain height`, `Terrain roughness`, `Biome size`, `Temperature`, `Humidity`, `Caves`, `Ore richness`, `Trees`, `Structures`, `Sky islands`, `Biomes`. Each range shows its current value beside it. Reset button: `Reset to Standard`.
- If no biome is ticked: the list shows `Pick at least one biome` and Create is disabled.
- A note under the panel: `World type and settings can't be changed after the world is made.`
- Worlds list details line gains the `genLabel` text after the difficulty, e.g. `Survival · Normal · Towering · 2 days ago`.

- [ ] **Step 1: Write `tests/e2e/worldtypes.mjs`** (start at the title screen with `startGame({ title: true })`):
  - The type select lists the seven labels in order; Standard is selected; `nw-custom` and `nw-biome` are hidden.
  - Choosing Custom shows the panel with every control at its `DEFAULT_GEN` value; changing sea level to 120 then pressing Reset restores 192.
  - Choosing Single Biome shows `nw-biome` with 31 options.
  - Create a Custom world with sea level 120 and trees 0: the stored entry's `gen` equals `normalizeGen({ type: 'custom', sea: 120, treeDensity: 0 }, …)`; once in the game, `window.game.world.sea === 120`.
  - Quit to the title: the world's row shows `Custom`; the open-world settings screen offers no control for type or generation settings.
  - Create a Flat world: the player stands at y ≈ 193 and the block under them is grass.
  - Unticking every biome disables Create and shows the message.
  - An entry whose `gen` is `{ type: 'standard' }` (seeded into storage before load, snapshot-1 shape) opens without page errors.
  - No page errors anywhere.
- [ ] **Step 2:** Run it; fails.
- [ ] **Step 3:** Implement. Keep the form usable at the test viewport and at 1024 × 640: the Custom panel scrolls inside the dialog. Controls have labels tied to inputs and work by keyboard.
- [ ] **Step 4:** Screenshot the Create World screen with Custom open, to the scratch directory.
- [ ] **Step 5:** `node tests/e2e/worldtypes.mjs`, `node tests/e2e/storage.mjs` pass.
- [ ] **Step 6:** Commit: `Create World: world types and custom generation settings`.

---

### Task 8: Game integration: spawn, weather, sea level, mod biome keys

**Files:**
- Modify: `src/main.js`, `src/weather.js`, `src/modding.js`, `src/entities.js` (only if it reads `SEA` or `BIOME`), `README.md`
- Test: `tests/e2e/worldtypes.mjs`, `tests/e2e/mods.mjs`

**Interfaces:**
- Consumes: `world.terrain.findSpawn()`, `world.sea`, `BIOMES[b].precip`, `BIOME_KEYS`, `BIOME_NAMES`.
- Produces: `biomeKey(id) = BIOME_KEYS[id] || 'plains'` in `modding.js`; the debug overlay shows the new biome names and the world type.

- [ ] **Step 1: Extend `worldtypes.mjs`** — for each of Standard, Towering, Archipelago, Flat, Single Biome (Deep Ocean), and Custom with `sea: 64, heightScale: 2` and `sea: 320, heightScale: 2` (seed fixed): the game reaches `ready`; the player's feet are in air or water, not inside a solid block; for all but Deep Ocean the block below the player is solid and the player is at or above `world.sea`; no page errors after 3 seconds of ticks.
- [ ] **Step 2: Extend `mods.mjs`:** a test mod calls `api.world.biome(x, z)` at the spawn of a `single_biome` desert world and gets `'desert'`; at a Single Biome Meadow world it gets `'meadow'`.
- [ ] **Step 3:** Run; fails.
- [ ] **Step 4:** Implement:
  - `findSpawn` uses `world.terrain.findSpawn()`; the spawn y is found from the generated column as today.
  - Weather: precipitation kind comes from `BIOMES[b].precip`, with snow also above the snow line the generator uses; no rain in `'none'` biomes.
  - Every remaining `SEA` use in `main.js`, `weather.js`, `entities.js` that means "this world's sea level" becomes `world.sea`.
  - Mob spawn rules that named old biomes keep their meaning (deer on grassy biomes, etc.); decide by `BIOMES[b]` data, not id lists.
  - README: a short "World generation" section listing the world types and the biome groups; update the modding note with the full list of biome keys `api.world.biome()` can now return.
- [ ] **Step 5:** `npm test`; `npm run test:e2e`; the mods suite. All pass.
- [ ] **Step 6:** Commit: `Spawn, weather and mod biome keys for the new generator`.

---

### Task 9: Tuning pass, budgets and snapshot

**Files:**
- Modify: whatever tuning needs in `src/terrain.js`, `src/gen.js`, `src/biomes.js`, `src/features.js`; `package.json`, `package-lock.json` (version `2.5.0-snapshot.2`); `README.md`

- [ ] **Step 1:** Run `tools/biome-map.mjs` for all seven types with seeds 1, 2 and 3 into the scratch directory. Check each against the spec: coherent biomes; rivers reach the sea; mountains near y 420 in Standard; Towering uses the full height; Archipelago has many islands.
- [ ] **Step 2:** In the game (one browser), visit and screenshot: a mountain range from a distance, a cave interior of each of the three kinds, each underground biome, a Skyreach island from below, a river mouth, and four biome borders. Fix what looks broken (seams, floating blocks, bare stone where soil should be, tint bands).
- [ ] **Step 3:** Check the anti-goal "a world that looks bigger but plays the same": add a unit test that in Standard, over the 8192² sample area, at least 3% of land columns have terrain above y 300, caves exist below y 48, and Skyreach islands sit at least 40 above the ground under them.
- [ ] **Step 4:** Budgets: `npm test` (gen speed line under 40 ms), `node tests/e2e/workers.mjs` (chunk work per task under 50 ms), `node tests/e2e/memory.mjs` (under 600 MB). Report all three figures. If the gen time is over budget, profile and reduce samples before lowering quality.
- [ ] **Step 5:** Bump the version to `2.5.0-snapshot.2` in `package.json` and both entries in `package-lock.json`. Update the README's version note.
- [ ] **Step 6:** Full run: `npm test`, `npm run test:e2e`, the mods suite, and `npm run build:linux` under xvfb with a start check as in section 1's Task 7. All pass.
- [ ] **Step 7:** Commit: `Blockhaven 2.5.0-snapshot.2`.

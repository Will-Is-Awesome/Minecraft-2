# Blockhaven 2.5 design: a bigger world and more to do in it

## Intent

The owner's words: the game's content is "super limited". 2.5 makes the world far bigger and more varied, fills it with many more blocks, items and ores, and gives players deeper progression through grid crafting, smelting and achievements.

The work ships in sections, each as a snapshot (2.5.0-snapshot.N), so bugs are found and fixed one area at a time.

## Goals

1. World height of 512 blocks.
2. A new world generator with much more variety: about 30 biomes, covering every major real-world biome plus several invented ones.
3. World types to choose from when creating a world, plus a Custom type with adjustable generation settings.
4. Far more blocks and items in the base game (target: about 280 blocks and 200 items, up from 38 and 19).
5. Grid crafting: 2×2 in the inventory, 3×3 at a crafting table.
6. More ores, and a furnace that smelts items into other items.
7. Armor, farming, doors and buckets (asked for by the owner after the first draft).
8. Achievements, per world and across all worlds.
9. Mod API 1.3 so mods can use all of the above, and existing mods keep loading.

## Non-goals

- Moving off Electron or rewriting in another language. Decided: stay. The limit today is single-threaded work, which this update fixes with background threads.
- Opening worlds from 2.4 or earlier. Decided by the owner: they are left behind.
- Multiplayer, villages, new mobs, animal breeding, fences and redstone-like machines. Candidates for later updates.
- Raising the block id limit past 65,536 (the "unlimited ids" idea). Section storage below makes it easier later; it is not done now.

## Anti-goals

- A world that looks bigger but plays the same: the height must be used (deep caves, tall mountains, floating islands).
- Stutter when chunks load, or memory use that makes 32-chunk render distance unusable.
- Copying another game's content. Names, textures and biomes must be original. Grid crafting, furnaces and achievements are genre mechanics; specific recipes shapes may follow common sense (a pickaxe looks like a pickaxe) but block names, art and item sets are Blockhaven's own.
- Silently breaking the 16 Haven Unbound mods.

## Constraints

- Browser ES modules plus the Electron desktop app; no build step for the game's source today. Keep that.
- Saves are the seed plus the player's changed blocks; generation must stay deterministic for a given seed, world type and settings.
- Mods are JavaScript running on the main thread. `chunkGenerated` hooks must keep working and stay deterministic.
- Textures are 32×32, drawn by code in `src/textures.js` (no image files for vanilla). New art follows the same approach and style.
- The launcher (0.5.0, 0.6.0) must install and start 2.5 with no launcher change.

## Approaches

**Chunk storage and threading**
- A. Keep full-height columns on the main thread, just set the height to 512. Simple, but 4× the memory (about 1.1 GB of block data at render distance 32) and 4× the generation and meshing time per chunk, on the thread that also draws frames.
- B. **Chosen.** Split each chunk column into 32 sections of 16×16×16. Each section is stored as one of: a single block id (all air, all stone), an 8-bit palette (up to 256 kinds), or raw 16-bit. Meshes are per section. Generation and meshing run in a pool of Web Workers. Cuts memory to well under A, skips empty sky entirely, and remeshes only the section that changed.
- C. Native engine rewrite. Rejected: rebuilds the whole game and breaks every mod.

**Crafting**
- A. Keep the click-to-craft list and only add a "needs a crafting table" flag. Cheap, but not what was asked for.
- B. **Chosen.** Real grids (2×2 inventory, 3×3 table) with shaped and shapeless recipes, and the current list kept as a recipe book: clicking a recipe fills the grid from the inventory.
- C. Grids with no recipe book. Rejected: players would need outside documentation for about 300 recipes.

**Old worlds**
- Owner's decision: leave them behind (the alternative was freezing the old generator as a "Classic" world type).

## Design

### Section 1: engine (snapshot 1)

- `WH = 512`. Sea level 192: 192 blocks of underground, 320 above for mountains, sky islands and building.
- Chunk column = 32 sections of 16³ with the three storage forms above. `getBlock`/`setBlock` keep their signatures.
- Worker pool (size = cores − 1, capped at 6, minimum 1) for terrain generation and for meshing. The main thread owns the world; section data moves to and from workers as transferable buffers.
- Mod ores (`EXTRA_ORES`) are plain data and are sent to workers. `chunkGenerated` hooks run on the main thread after the worker returns a column, before lighting, as today.
- Lighting works per section with the same sky-light and block-light rules; sky light must not scan 320 empty blocks per column (track the highest non-air section).
- Saves: new format version. Edits stored per chunk column, as now. Worlds list entries gain `format: 2` and the generation settings.
- **Old worlds:** they stay on disk untouched. In the Worlds list they are shown greyed with "Made in 2.4 or earlier — play it with game 2.4" and no Play button. Nothing is migrated, removed or deletable from 2.5.
- **Keeping 2.4 and 2.5 apart.** An installation keeps one data folder when its game version changes, and 2.4 ignores the `format` field, so 2.4 would open a 2.5 world with the old generator and save over it. Therefore 2.5 uses its own worlds list key (`blockhaven-worlds-v2`), its own save keys and folder (`worlds-v2/`), and its own mod id table (`blockhaven-mod-ids-v2`). It reads the 2.4 list read-only, just to show the greyed entries. 2.4 never sees 2.5 worlds.
- Light data is stored per section too, with the same uniform/compact forms as blocks (a fully sky-lit air section costs nothing).
- Performance targets, on the desktop build: no main-thread task longer than 50 ms caused by chunk loading while walking at render distance 12 (measured in this project's test container with software rendering, where today's 2.4 misses it); block plus light data under 600 MB at render distance 32 in a Standard world. Meshes are not in that budget.
- After this section the old generator still runs (stretched to the new sea level) so the snapshot is playable.

### Section 2: world generation (snapshot 2)

**Terrain.** Noise fields for continents, erosion, peaks/valleys, temperature and humidity pick the height and biome. 3D density noise adds overhangs and cliffs. Rivers follow valleys to the sea. Mountains reach about y 420. Biome borders blend heights and colours.

**Underground.** Three cave kinds: winding tunnels, large open caverns, and deep lava-lit chambers near the bottom. Stone changes with depth (regular stone, then slate, then deepstone below y 48) with pockets of granite, limestone, basalt and marble. Bedrock at y 0.

**Biomes (31).**

| Group | Biomes |
| --- | --- |
| Water | Ocean, Deep Ocean, Warm Reef, Frozen Ocean, River, Beach |
| Temperate | Plains, Meadow (flower fields), Forest, Birch Forest, Redwood Rainforest, Swamp |
| Warm and dry | Savanna, Shrubland (Mediterranean scrub), Desert, Badlands, Salt Flats |
| Tropical | Rainforest, Mangrove Coast |
| Cold | Taiga, Tundra, Glacier |
| High | Mountains, Alpine Peaks, Highland Steppe |
| Invented | Skyglass Spires (crystal pillars where skyglass grows), Glowcap Hollow (giant glowing mushrooms, dim canopy), Ashlands (black sand, basalt columns, lava pools), Amber Woods (forest in permanent autumn), Petrified Forest (stone trees, fossils), Skyreach (floating islands high above an ordinary biome) |

Plus three underground biomes picked by depth and humidity: Crystal Caverns, Mossy Hollows, Ember Depths.

Each biome defines: surface and filler blocks, tree and plant list with densities, grass and leaf tint, and height character. Eight tree species: oak, birch, pine, redwood, acacia, palm, mangrove, amber maple; plus giant mushrooms and petrified trunks.

**Small structures** (my addition): boulders, fallen logs, desert wells, ruined stone towers and buried caches with a chest of loot. Rare, deterministic by seed.

**World types** on the Create World screen:

| Type | What it does |
| --- | --- |
| Standard | The generator as described |
| Large Biomes | Biomes 4× the area |
| Towering | Much taller, steeper terrain using the full height |
| Archipelago | Mostly ocean with many islands |
| Flat | Flat grass world at sea level, for building |
| Single Biome | The whole world is one chosen biome |
| Custom | Opens the settings below |

**Custom settings:** sea level (64–320), terrain height scale, terrain roughness, biome size, temperature and humidity bias, which biomes are allowed, cave density, ore richness, tree density, structures on/off, sky islands on/off. Each has a default equal to Standard, and a Reset button.

The type and settings are saved with the world, shown in the Worlds list, and cannot be changed after creation. The seed field stays.

### Section 3: blocks, items and ores (snapshot 3)

**New block shapes:** slab (bottom/top) and stairs (four facings), with matching hitboxes and collision. These join cube, cross, fluid, torch and wall torch.

**Blocks (about 250).**
- Stone families — stone, slate, deepstone, granite, limestone, basalt, marble, sandstone, red sandstone: each as raw, cobbled (where it makes sense), polished, bricks, slab and stairs.
- Wood families for the eight species: log, planks, leaves, sapling, slab, stairs. Saplings grow into trees.
- Earth: dirt, coarse dirt, mud, clay, gravel, sand, red sand, black sand, snow, ice, packed ice, salt block, moss, ash.
- Ores (below), each in the stone of its depth, and a storage block per metal and gem.
- Plants: more flowers, ferns, reeds, cactus variants, mushrooms, vines-as-cross plants, coral.
- Building and colour: bricks, glass and 12 stained glass colours, 12 terracotta colours, lamps, lanterns.
- Functional: crafting table, furnace, chest (27 slots; reuses the furnace's container screen).
- Lava: a second fluid, new in 2.5. It flows slower and less far than water, gives light, and burns the player. Where lava and water meet, the lava turns to basalt (flowing) or obsidian-like "emberglass" (source).

**Ores and tiers.** Depth is measured below sea level (192).

| Ore | Found | Gives |
| --- | --- | --- |
| Coal | Anywhere underground, also in mountains | Fuel, torches |
| Copper | Shallow (y 120–200) | Copper tools, lanterns |
| Tin | Shallow (y 110–190) | Bronze, with copper |
| Iron | Mid (y 40–150) | Iron tools, chests' fittings, buckets later |
| Silver | Mid, rare (y 30–110) | Decorative blocks, lanterns |
| Gold | Deep (y 10–70), common in Badlands | Decorative blocks, fast fragile tools |
| Ruby, Sapphire, Topaz | Deep (y 8–60), one per climate | Gem blocks, trading value later |
| Skyglass | Deep (y 5–40) and Skyglass Spires | Skyglass tools (existing top tier) |
| Emberstone | Ember Depths only (y 4–24) | Emberforged tools (new top tier) |

Ores drop raw ore (metals) or the gem itself. Raw metals must be smelted.

The y values in this document assume sea level 192. Everything underground is anchored to sea level as a fraction of the depth below it: ore bands, stone layers and cave kinds all scale when a Custom world changes the sea level, so every ore exists in every world. Above the sea, heights are offsets from sea level, capped 16 below the world top.

Tool tiers: wood → stone → copper → bronze → iron → skyglass → emberforged, each for pickaxe, axe, shovel, sword and hoe. Higher ores need a high enough pickaxe.

Tier numbers change (wood 1, stone 2, copper 3, bronze 4, iron 5, skyglass 6, emberforged 7). Mods written for the old numbers must keep their meaning: for mods declaring `modApi` below 1.3, tier 3 on a tool or block is read as skyglass (6); 1 and 2 are unchanged.

**Items (about 200):** raw ores, ingots, gems, the tool sets, charcoal, bricks, clay balls, hide and leather, and the armor, seeds, crops, foods and buckets from section 5. Intermediate crafting parts are kept minimal.

Note: the Deepvein Ores mod adds its own copper, tin, silver and bronze. Mod names are namespaced so nothing clashes, but they will duplicate vanilla. Updating the mods is separate work after 2.5.

### Section 4: crafting and smelting (snapshot 4)

- **Inventory:** a 2×2 grid with one output slot. **Crafting table:** right-click opens a 3×3 grid.
- **Recipes** are shaped (a pattern that can sit anywhere in the grid, mirrored allowed) or shapeless. Items left in a grid return to the inventory when the screen closes.
- **Recipe book** beside the grid: every recipe the player has discovered (holding any ingredient once discovers it). Craftable-now recipes sort first. Clicking one fills the grid; shift-click crafts as many as possible. 3×3 recipes show "needs a crafting table" in the inventory.
- **Furnace:** input slot, fuel slot, output slot, with progress and flame indicators. Keeps working while the chunk is loaded, including with the screen closed. Fuels: coal, charcoal, logs, planks, sticks, with different burn times.
- **Smelting recipes:** raw ore → ingot, sand → glass, cobbled stone → stone, clay → brick, log → charcoal, raw meat → cooked meat, plus stone-family conversions. The old "meat + coal" and "sand + coal" list recipes are removed.
- Furnace and chest contents are saved with the world. Breaking one drops its contents.
- Existing vanilla recipes are redrawn as grid patterns.

### Section 5: armor, farming, doors and buckets (snapshot 5)

**Armor**
- Four slots beside the inventory: helmet, chestplate, leggings, boots.
- Six sets: leather, copper, bronze, iron, skyglass, emberforged. Leather comes from hide, a new drop from deer.
- Each piece adds armor points, shown as a row of shields above the hearts. Armor points reduce damage from mobs, falls and lava by a percentage (a full emberforged set: about 80%); they do not reduce drowning or hunger damage.
- Pieces wear out with damage taken. The game is first-person with no player model, so armor is seen in the inventory and HUD only.

**Farming**
- A hoe turns dirt or grass into farmland. Farmland within 4 blocks of water is wet; crops grow faster on wet farmland and need light.
- Crops, each with visible growth stages: wheat, carrots, potatoes, tomatoes, pumpkins and flax. Wild versions appear in fitting biomes; breaking tall grass sometimes drops wheat seeds.
- Harvest gives the crop plus seeds. Foods: bread, baked potato, roasted carrot, tomato soup, pumpkin pie. Flax gives fibre for string-like uses (leather armor stitching, later items).
- Jumping on farmland turns it back to dirt.
- Note: the Hearthside Kitchen mod also adds wheat and tomatoes; same duplication as the ores.

**Doors, trapdoors and ladders**
- A door for each of the eight wood species plus an iron door: two blocks tall, thin, opens and closes on right-click with a sound, hinge side picked from where it's placed. Iron doors are stronger but open by hand too (there is no wiring system).
- Trapdoors (one per wood species): a hatch that flips between flat and upright.
- Ladders (my addition, since the world is now 512 tall): climbable, placed on the side of a block.
- New block shapes for these: door panel, trapdoor, ladder, each with matching hitbox and collision, and an open/closed state saved with the world.

**Buckets**
- An iron bucket picks up a water or lava source block and places it again. Buckets stack empty (16), not full.
- A lava bucket is the longest-burning furnace fuel and returns the empty bucket.
- Water placed from a bucket wets farmland like natural water.

### Section 6: achievements (snapshot 6)

- About 50, in six groups: Getting Started, Mining and Smelting, Exploring (biomes, depth, height), Building, Farming and Cooking, Survival (including armor).
- Per world (my call: they track that world's journey). They unlock only while the player is in Survival; nothing unlocks while in Creative. Switching modes is still allowed and earlier achievements are kept.
- **Across all worlds (asked for by the owner):** the game also keeps one overall record for the installation. An **Achievements** button on the title screen opens a screen listing every achievement as either earned (with the world it was first earned in and the date) or never earned, with a total such as "23 of 50". The record is a union: earning something in any world marks it earned overall, and deleting a world does not remove it. Mod achievements are listed while that mod is loaded. It is stored outside any world (desktop: `achievements.json` in the data folder; browser: localStorage).
- In a world, the Achievements screen shows that world's progress, and marks achievements already earned in another world with a small "earned elsewhere" tag.
- A toast appears at the top when one unlocks, with a sound. An Achievements screen, opened from the pause menu and a key (default J), shows all of them; locked ones show their hint, a few are hidden until earned.
- Triggers come from game events: item obtained, block placed/broken, recipe crafted, item smelted, crop harvested, armor worn, biome entered, height/depth reached, mob defeated, distance travelled.

### Section 7: mod API 1.3 and docs (snapshot 7, then release)

- New in the API: shaped recipes (`pattern` + `key`), smelting recipes, fuels, block shapes `slab` and `stairs`, armor items, crops (growth stages and drops), achievements (register and grant), read-only `api.world.height` and `api.world.seaLevel`, biome lookups by name, and a `craft`/`smelt` event.
- **Existing mods keep loading:**
  - Old `{ output, inputs }` recipes become shapeless grid recipes (table needed when they use more than four items).
  - Ore `minY`/`maxY` from mods declaring `modApi` below 1.3 are shifted by +144 (the sea-level change), so "y 4–40" still means "deep".
  - Old tier numbers are remapped as described under tool tiers.
  - `MOD_API_VERSION = '1.3.0'`; `^1.0`, `^1.1` and `^1.2` mods still load.
- Modding-support repo: `docs/api.md`, `docs/versions.md` and `lib/api-versions.js` (the validate warnings) gain 1.3.
- The 16 Haven Unbound mods are checked after every snapshot, not only at the end. They are in the `Will-Is-Awesome/Blockhaven-Mods` repo (`mods/`), the pack in `Blockhaven-Modpacks`, the docs and `bhmod` tool in `Minecraft-2-Modding-Support`, the launcher in `Minecraft-2-Launcher` (tags `v0.5.0`, `v0.6.0`).
- Before release: rerun the full compatibility matrix (16 mods, launchers 0.5.0 and 0.6.0) on the final snapshot.

## Order and releases

Sections ship in the order above, one snapshot each, each through its own PR. A section can take more than one snapshot if testing finds problems. 2.5.0 is released after section 7.

## Left to the builder

- Exact noise parameters, biome sizes and densities, tuned by eye.
- The full block, item, recipe and achievement lists within the families and counts above.
- Texture art, in the existing drawn-by-code style.
- Worker message format and scheduling.
- Excluding `docs/` from the packaged game (`desktop/build.mjs` ignore list).
- How tests are structured. The game has no test suite today; each section should add Playwright checks for what it builds, as earlier snapshots did ad hoc.

## Calls made by the designer (not decided by the owner)

- Sea level 192.
- 16³ sections with palette storage; worker pool.
- The biome list, tree species, structures and world type list.
- Slabs, stairs, saplings, chests, trapdoors and ladders are in. (Armor, farming, doors and buckets are in by the owner's decision.)
- Lava as a second fluid; the armor sets and how armor reduces damage; the crop list.
- The overall achievements record is per installation, lists where and when each was first earned, and survives deleting a world.
- Ore list, depths and tool tiers, including the new Emberstone tier.
- Recipe discovery in the recipe book.
- Achievements are per world and only unlock in Survival.
- 2.5 keeps its worlds in separate storage so 2.4 can't open and damage them; old worlds can't be deleted from 2.5.
- Old mod tool tier 3 is read as skyglass.
- Underground layers and ore depths scale with a Custom sea level.
- Memory target of 600 MB for block and light data at render distance 32.
- Mod ore heights shifted by +144.
- Version number 2.5.0.

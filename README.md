# Blockhaven

An endless voxel sandbox that runs in the browser. It's written from scratch in plain JavaScript and WebGL2, with no dependencies and no build step. All textures are painted procedurally in code.

## Play

ES modules need to be served over HTTP, so start any static server from the repo root:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> and click **Play**.

Add `?seed=1234` to the URL to explore a specific world. Visiting with a different seed replaces the saved world.

### Desktop app

The game can also run as a standalone desktop app, built with Electron:

```bash
npm install
npm start            # run it in a desktop window
npm run build:win    # dist/Blockhaven-win32-x64.zip   -> Blockhaven.exe
npm run build:mac    # dist/Blockhaven-darwin-arm64.zip and -x64.zip -> Blockhaven.app
npm run build:linux  # dist/Blockhaven-linux-x64.zip   -> blockhaven
npm run build:all    # all of the above
```

Unzip a build and run the program inside it. Keep the other files in the folder next to it. The **Desktop builds** GitHub Actions workflow produces the same zips. Run it from the Actions tab, or push a `v*` tag. `F11` toggles fullscreen, and the game reopens the way it was left.

The builds are unsigned. On Windows, SmartScreen may warn you: choose *More info → Run anyway*. On macOS, right-click the app and choose *Open* the first time.

### Block Haven Launcher

The [launcher](https://github.com/Will-Is-Awesome/Minecraft-2-Launcher) installs and runs desktop builds, keeps several versions side by side, and gives each installation its own worlds, settings and mods. It reads the list of game versions from [`releases/`](releases/README.md) on this repo's `main` branch, and downloads the builds from this repo's GitHub Releases.

To publish a new version, bump `version` in `package.json` and merge it into `main`. The **Desktop builds** workflow sees the unpublished version, builds every platform, creates the GitHub Release and its tag, and updates `releases/`. Pushing a tag such as `v2.4.0` does the same. To publish by hand instead, or to host versions elsewhere, see [releases/README.md](releases/README.md).

When the launcher starts the game, it passes `--game-dir`, `--player-name`, `--width`/`--height`/`--fullscreen`, `--max-memory`, `--mods-manifest` and `--safe-mode` (see `desktop/launch-args.js`). Saves then go in `<game-dir>/data`, so each installation keeps its own world. Without those arguments, the game runs exactly as before.

## Game 2.6

Game 2.6.0 brings multiplayer. Play with friends in three ways: press **Invite friends** in the pause menu of your own world, run a server with the [Block Haven Server app](https://github.com/Will-Is-Awesome/Blockhaven-Multiplayer-Server), or join someone's server from the launcher's **Servers** page or the title's **Multiplayer** screen. Joining takes an invite from the host and the same game version. Worlds made in 2.5 open in 2.6. Mods need a version made for mod API 2.0; Haven Unbound 3.0.0 is.

## Game 2.5

Game 2.5.0 was built in seven snapshots (`2.5.0-snapshot.N`), each described below, and its game files are the same as snapshot 7's. 2.5 has a 512-block-tall world with sea level at 192. Worlds made in 2.4 or earlier are not opened by 2.5 (they stay in storage, greyed out, and play in 2.4). Run the tests with `npm test` (unit) and `npm run test:e2e` (browser).

Snapshot 2 (`2.5.0-snapshot.2`) brings the new world generator: 31 biomes, mountains up to about y 420, rivers, three kinds of cave with layered stone and three underground biomes, sky islands, eight tree species and small structures, biome-tinted grass and leaves, and world types (Standard, Large Biomes, Towering, Archipelago, Flat, Single Biome, Custom) on the Create World screen. A world made in snapshot 1 opens as a Standard world with all of its terrain made by the new generator: only the player's block edits are saved, so they stay where they were and may now float or be buried. `node tools/biome-map.mjs --out map.png` draws a world's biomes and heights.

Snapshot 3 (`2.5.0-snapshot.3`) brings blocks, items and ores: 246 blocks in the creative palette (371 registered) and 68 items. Slabs and stairs come in every stone, brick and plank; nine stone families (Stone, Slate, Deepstone, Granite, Limestone, Basalt, Marble, Sandstone, Red Sandstone) each have polished and brick forms; all eight woods have planks, slabs, stairs and a sapling; twelve colours of stained glass and terracotta, lanterns and more plants. Stained glass is opaque with a tinted pattern for now. Eleven ores (coal, copper, tin, iron, silver, gold, ruby, sapphire, topaz, skyglass and Emberstone, the last only in the basalt of Ember Depths) feed a seven-tier tool ladder: wood, stone, copper, bronze, iron, skyglass and emberforged, with raw metal smelted with coal in the crafting list for now. Lava lies at rest deep in Ember Depths, spreads 3 blocks when disturbed, burns away plants, and hardens to Basalt or Emberglass where it meets water. Saplings grow into their tree after about five minutes in light on soil (a redwood sapling grows a single trunk). Crafting is still the recipe list until snapshot 4. Worlds from snapshot 1 or 2 open, but terrain is regenerated from the seed and only your edits are saved, so ores move, new plants appear and lava appears in ground you already explored. Rendering got a large speed-up since snapshot 2, and it is in this snapshot: one draw call per chunk, chunks outside the view skipped, and caves far from you not drawn. From inside a cave longer than 128 blocks the far end of the cave is not drawn. `node tools/ore-census.mjs` counts a world's ores (with `--tunnels N`, what a tunnel at each ore's height meets).

Snapshot 4 (`2.5.0-snapshot.4`) brings crafting and smelting. The inventory has a 2×2 crafting grid and the Crafting Table (four planks) a 3×3 one: lay out a recipe's pattern and its output appears. The recipe book beside the grid lists the recipes you have discovered (any recipe with an ingredient you have held), the ones you can make first, with a search box: click a recipe to lay it out, or shift-click it to craft as many as you can. Recipes too big for the 2×2 grid say "needs a crafting table". When two recipes share a layout, the one you picked from the book wins. The Furnace (eight cobblestone) smelts one item every 8 seconds with any fuel: coal and charcoal burn for 64 s, a block of coal 576 s, logs 12 s, planks 6 s, plank slabs 3 s, sticks and saplings 2 s. It turns raw metals into ingots (Emberstone now smelts with any fuel, not only coal), sand into glass, cobblestone, cobbled slate and cobbled deepstone back into their stone, clay balls into bricks, logs into charcoal, venison into roast venison and sandstone into polished sandstone, and it glows while it burns. The Chest (eight planks) holds 27 stacks. What furnaces and chests hold is saved with the world and drops when the block is broken or replaced, and whatever is left in a grid or on the cursor when a screen closes goes back to your inventory, or drops at your feet if it is full. The old recipes that used coal as a stand-in for heat (ingots, glass, stone, bricks, roast venison) are gone, and so is charcoal from two logs: those are smelted now. Mods' recipes keep working: each one shows in the book, and old mod recipes of more than nine items craft straight from the book at a crafting table. Worlds from earlier snapshots open, and their recipe book starts from what the inventory holds. Torches on walls now attach to the block, and the outline of a torch fits its shape (aim boxes can lean).

Snapshot 5 (`2.5.0-snapshot.5`) brings farming, armor, doors and buckets. Hoes (in every tool tier) turn grass or dirt into farmland: right-click it, or aim at tall grass, a flower or a wild crop on top and the hoe clears it first. Farmland is wet within 4 blocks of water (at its level or one above), and a crop needs light 9 to grow: on wet farmland a crop is ripe in about 6 minutes, on dry farmland in about 17. Jumping on farmland, or landing on it from a fall, turns it back to dirt, and a crop whose farmland goes pops off. Six crops show their stages as they grow: Wheat, Carrot, Potato, Tomato, Flax and Pumpkin. Their wild forms grow in the world, wheat in plains, meadows, savannas and highland steppes, carrots in forests, birch forests and taiga, potatoes in tundra, mountains, shrubland and highland steppes, tomatoes in savannas, shrubland and rainforests, flax in plains, birch forests and meadows, and pumpkins in plains, forests and Amber Woods; tall grass now and then drops Wheat Seeds. A ripe crop gives its harvest and seeds back. Bread (three wheat at a crafting table), Baked Potato and Roasted Carrot (smelted), Tomato Soup (in a bowl you get back) and Pumpkin Pie are the new foods. Bramblebucks drop Hide, which crafts into Leather. Armor comes in six sets, Leather (leather stitched with Flax Fibre), Copper, Bronze, Iron, Skyglass and Emberforged, worn in four slots beside the inventory, with shields shown above the hearts. Each point takes 4% off hits from mobs, falls, lava and cactus, from 24% for a full leather set to 80% for a full emberforged one; it does nothing against drowning, starving, the void or damage from mods. Pieces wear with each hit they soften and break when worn out. Doors in the eight woods and iron are two blocks tall: right-click to open or close one (the hinge is set by where you place it, and two side by side make a pair); a door, or a trapdoor, never closes on you. Trapdoors in the eight woods sit in the top or bottom half of a block and open against their side. Ladders hang on a wall: you climb them, hold still on them while sneaking and slide down without fall damage. An open trapdoor straight above a ladder is climbed too, so a roof hatch over a ladder takes you onto the roof. The Iron Bucket (three ingots) picks up a water or lava source and pours it back somewhere else, and bucket water wets farmland like any other. A Lava Bucket is the longest-burning fuel, 800 s, and the furnace hands the empty bucket back. Saplings now keep how far they have grown when the world is saved. Worlds from snapshots 1 to 4 open, and terrain regenerated from the seed gains wild crops. The mod API is still 1.2: mods' `useItem` handlers run first and `preventDefault()` stops tilling, planting, doors and buckets, and pouring a bucket sends `blockPlaced`.

Snapshot 6 (`2.5.0-snapshot.6`) brings achievements: 50 of them in six groups (Getting Started, Mining and Smelting, Exploring, Building, Farming and Cooking, Survival), earned by breaking and placing blocks, crafting, taking things out of a furnace, harvesting ripe crops, wearing armor, defeating creatures, visiting biomes, climbing high or going deep, and travelling a long way. Three are hidden until you earn them. They are earned per world and only in Survival; what a world earned stays earned if you switch it to Creative, and items you took in Creative count once you are back in Survival. Each one shows a toast at the top of the screen with a short chime. Press J, or choose **Achievements** in the pause menu, to see this world's progress and the hints for the rest; one earned in another world is tagged "earned elsewhere". The title screen's **Achievements** shows the installation's record: everything earned in any world, with the world and the date it was first earned, and the total. The record survives deleting a world. The desktop app keeps it in `achievements.json` in its data folder; a browser keeps it in its storage. Worlds from snapshots 1 to 5 open, and what they carry and wear counts when they are first opened. Five fixes from the snapshot 5 review: a ladder is climbed only from its own column, sneaking on a ladder at floor level no longer slides you off an edge, a fuel whose container is not a real item burns without leaving a bad item behind, a bucket press that does nothing is not spent, and a hoe tills through a mod's plants. The mod API is still 1.2; achievements for mods arrive with API 1.3.

Snapshot 7 (`2.5.0-snapshot.7`) brings mod API 1.3, so mods can now add:
- shaped crafting recipes, which match anywhere in the grid and mirrored, like the game's own
- smelting recipes and fuels
- slabs and stairs, drawn with the mod's own textures. Two halves of a mod slab join into a full block only when the slab names one, and only with the same kind of slab
- armor that protects and wears exactly like the game's
- hoes
- crops that grow by the game's rules: on farmland, in light 9, faster when wet
- achievements of their own
- facts about the world (its height and sea level, the biomes and the underground biome at a spot)
- the new `craft`, `smelt` and `bucketFilled` events, which fire when you take a crafted or smelted result and when you scoop with a bucket

Achievements for mods are here: a mod's achievements are listed under "Mods" on both Achievements screens and counted in the total while the mod is loaded. They are earned only in Survival, go into the installation's record like the game's own, and are removed if the mod fails to load. A mod's armor and crops do not count for the game's own achievements. In a Flat, Single Biome or Custom world some achievements cannot be earned (a Flat world has no caves, ores or other biomes; a Custom world may have ores, caves, trees or sky islands turned off). They stay listed, and can still be earned in another world.

Older mods load unchanged, with their old meanings. A mod written before 1.3, or one that does not say, keeps its tool tiers (3 and above is skyglass), its ore heights for the old world (144 is added) and its old leniency. If one of its recipes names no real block or item, that recipe is left out with a warning, and the mod still loads. A 1.3 mod gets strict checks: a wrong type or range is an error that names the mod and the field. All 16 Haven Unbound mods load unchanged. A mod that smelts something the game already smelts, or adds a fuel that is already one, has that entry skipped with a warning. When a mod's shaped recipe has the same layout as an earlier one, the earlier one wins in the grid, and the recipe book can still pick the mod's. So five Haven Unbound recipes are made from the recipe book: Compact Blocks' coal block, Forgewright's copper and bronze axes, and Timberwright's birch and pine planks. Laid out by hand, they make the earlier recipe's result.

Three fixes from the snapshot 6 review: J opens Achievements from the pause menu's main panel too, an earned date that is out of range is left out instead of showing "Invalid Date", and the installation's record is written after the world has saved, so a world whose save failed never sees its own achievement as "earned elsewhere". One more fix: the recipe book used to put item names into the page as markup, so a mod item named with an image tag and a script could run that script. Mod names (of mods, blocks, items and achievements) are now always shown as text. Worlds from snapshots 1 to 6 open.

Game 2.5.3 polishes how the game looks and sounds, with nothing new: pockets and overhangs on steep mountains are no longer pitch black (sunlight now reaches everywhere it should, and half-shade is softer), a torch or other light-giving block held in your hand lights up your surroundings, and placing, breaking and walking on blocks sounds lower and different for each material.

Game 2.5.2 is a fix update with nothing new (the Haven Unbound 2.1.1 mod fixes came out alongside it): closed doors and closed trapdoors now block light, so a shut room is dark and a closed roof hatch shades the room below (open ones, and ladders, still let light through), and a dropped item lying on a slab or a closed trapdoor is drawn with the light around it instead of black.

## Mods

Since 2.2.0 the desktop game loads mods (mod API **1.0**). Mods can add blocks (with PNG or colour textures, light, tools and drops), items (food and tools), crafting recipes and ore veins. They can do this with a JSON file, with JavaScript, or both. Scripted mods also get events (`ready`, `tick`, `blockBroken`, `blockPlaced`). Mod blocks and items keep stable ids per installation, so saves survive mod changes.

Game 2.3.0 adds mod API **1.1**:
- the running world and player: blocks, time, biome, light, teleporting, health, inventory and the held tool
- `useItem` and `chunkGenerated` events
- per-world mod storage, toasts and sounds

Game 2.4.0 adds mod API **1.2**, with much more room for mods:
- **Blocks:** about 49,000 more ids. Worlds store each block in 16 bits, so block ids are 0–255 and 16384–65535. Mods get 64–255 first, then 16384 and up.
- **Items:** ids 1024–16383 first, then 65536 and up, with no practical limit.
- **Textures:** a 4,096-tile atlas, with about 4,000 tiles for mods (was 144).
- `api.isBlock(id)` says whether a numeric id is a block. Use it instead of checking `id < 256`.

Game 2.5.0 adds mod API **1.3** (from `2.5.0-snapshot.7`):
- **Recipes:** `api.recipes.add({ output, pattern, key })` for shaped recipes (the old `{ output, inputs }` form stays shapeless), `api.recipes.addSmelting({ input, output })` and `api.recipes.addFuel({ item, seconds })`. An output count above the item's stack limit is an error, not capped down: in a shaped recipe, in a smelting recipe, and in a 1.3 mod's shapeless recipe (whose counts must be whole numbers from 1 to 64).
- **Blocks:** `shape: 'slab'` (with `full`, the block two halves make) and `shape: 'stairs'`. Their other forms are `mod:key~top` and `mod:key~e`, `~s`, `~w`. `gravity` is refused on slabs and stairs.
- **Items:** `armor: { slot, points, durability }`, and `hoe` as a tool type.
- **Crops:** `api.crops.register(key, { name, stages, seed, drops, youngDrops })`.
- **Achievements:** `api.achievements.register(key, { name, hint, hidden })`, `grant(key)` and `has(key)`, for the mod's own achievements only.
- **World:** `api.world.height`, `api.world.seaLevel` and `api.world.underBiome(x, y, z)`; `api.biomes.keys`, `api.biomes.underground` and `api.biomes.info(key)`.
- **Events:** `craft` and `smelt` (`{ id, count }`, sent once the items have reached the cursor or the inventory), `bucketFilled` (`{ x, y, z, id, item }`), and `height` and `seaLevel` on the `chunkGenerated` payload.
- **content.json:** shaped `recipes`, `smelting`, `fuels`, `crops` and `achievements`.
- **Checks:** a 1.3 ore's `block` must be a block. The members new in 1.3 (shaped recipes, smelting, fuels, crops, registering achievements) must be called while the mod loads, not from `ready` or later. A mod that fails to load has its `api` stop working: registering anything through it is an error.
- A mod says which API it was written for with `modApi` in its `blockhaven.mod.json`; the desktop game reads it from the mod's folder. Before 1.3 (or no range), tiers and ore heights keep their old meanings. For a 1.3 mod, tiers are 1–7 as written and ore heights are real heights from 1 to 495, written for sea level 192 and moved with a Custom world's sea level like the game's own ores.
- In 2.5 the game's own blocks and textures take more room, so mods get block ids 64–255, then 24576 and up (about 41,000 in all), and about 3,000 textures.

Game 2.5.1 adds mod API **1.4** and changes nothing else in the game:
- **Blocks:** `shape: 'pillar'` (lies along the side it is placed against; forms `~x` and `~z`), `furnace: true` (the game's Furnace screen, four facings, a lit front), `storage: true` (the chest screen, 27 stacks), `interactive: true`, and `textures.front` / `frontLit`.
- **Content:** an ore's `deep` form for Deepstone, a crop's `wild` form (and `wildDrops`), an item's `returns` (what is left after eating or burning one).
- **Memory and containers:** `api.blocks.memory(x, y, z)` keeps a small value on one of the mod's blocks; `api.world.container(x, y, z)` reads and changes what chests, furnaces and mod storage hold. A missing mod's storage and memory are kept in the save until it is back.
- **HUD and keys:** `api.ui.panel({ corner, width, height })`, one small canvas per mod in a corner, hidden with the HUD; `api.keys.register(name, defaultKey, fn)`, rebindable under Mods in Controls.
- **Player and world:** `api.player.armor()`, an `armorChanged` event and `damage(n, { cause })` that armor softens; `api.recipes.smeltResult` and `fuelTime`; `interactive`, `item` and `crop` in `api.blocks.info`; `api.world.placeBlock` (as the player) and `breakBlock(..., { tool: 'held' })`; `{ events: true }` on `setBlock` and `breakBlock` sends `blockBroken` / `blockPlaced` with `by`; `useItem` has `defaultPrevented`.
- A mod whose `modApi` is below 1.4 sees exactly what 2.5.0 gave it. A 1.4 mod declares `"modApi": "^1.4.0"` and `"gameVersions": ">=2.5.1"`.

The reference for every 1.3 and 1.4 member, with examples and what changed from 1.2, is in the Modding Support repo's `docs/api.md` and `docs/versions.md`.

The 16-mod [Haven Unbound](https://github.com/Will-Is-Awesome/Blockhaven-Modpacks) pack, from [Blockhaven-Mods](https://github.com/Will-Is-Awesome/Blockhaven-Mods), is built on it.

Players install mods in the launcher. Mod authors should start in the [Modding Support repo](https://github.com/Will-Is-Awesome/Minecraft-2-Modding-Support), which has the format, the API reference, templates and the `bhmod` tool. In the game, `src/boot.js` loads mods before `src/main.js` starts, and `src/modding.js` implements the API. A failing mod is skipped and listed in the main menu.

`api.world.biome(x, z)` (and `c.biome(x, z)` in `chunkGenerated`) returns one of these 31 keys. The first nine are the ones mods have always seen, and they keep their meaning:

`ocean`, `plains`, `forest`, `birch_forest`, `taiga`, `tundra`, `desert`, `badlands`, `mountains`, `deep_ocean`, `warm_reef`, `frozen_ocean`, `river`, `beach`, `meadow`, `redwood_rainforest`, `swamp`, `savanna`, `shrubland`, `salt_flats`, `rainforest`, `mangrove_coast`, `glacier`, `alpine_peaks`, `highland_steppe`, `skyglass_spires`, `glowcap_hollow`, `ashlands`, `amber_woods`, `petrified_forest`, `skyreach`

Sky islands report `skyreach`. Treat a key you don't know as "somewhere else", since later versions may add more.

## World generation

You pick a world type when you create a world. It is saved with the world and can't be changed later.

- **Standard:** the full world: every biome, caves and mountains.
- **Large Biomes:** each biome covers four times the area.
- **Towering:** much taller, steeper land that uses the whole height.
- **Archipelago:** mostly ocean, with many islands.
- **Flat:** flat grass at sea level, for building. Flat worlds have no ores.
- **Single Biome:** the whole world is one biome you choose.
- **Custom:** sea level (64 to 320), height, roughness, biome size, temperature and humidity, caves, ore and tree amounts, structures, sky islands, and which biomes may appear.

The biomes come in groups:
- **Water:** Ocean, Deep Ocean, Warm Reef, Frozen Ocean, River
- **Shore:** Beach, Mangrove Coast
- **Temperate:** Plains, Meadow, Forest, Birch Forest, Amber Woods, Shrubland
- **Wet:** Swamp, Rainforest, Redwood Rainforest
- **Dry and hot:** Desert, Savanna, Badlands, Salt Flats, Petrified Forest, Ashlands
- **Cold:** Taiga, Tundra, Glacier
- **High:** Mountains, Alpine Peaks, Highland Steppe
- **Strange:** Skyglass Spires, Glowcap Hollow, Skyreach (floating islands)

Underground there are three more places, found by depth and how wet the land above is: Crystal Caverns, Mossy Hollows and Ember Depths. The debug screen (`F3`) shows the biome you are in, the cave biome if you are in one, and the world type.

New worlds start you on dry ground, never on a sky island. If there is no land nearby (Archipelago, or a world of only ocean biomes), you start swimming at the water surface. Rain and snow follow the biome: snow in cold biomes and high on mountains, no rain in dry ones.

## Features

**World**
- Infinite 3D terrain, 512 blocks tall, with cliffs, overhangs, winding caves and underground pockets (see World generation below)
- 31 biomes, from oceans and reefs to rainforests, salt flats and floating sky islands
- Eight kinds of tree that also grow from saplings, cacti, ferns, mushrooms, flowers, vines, shrubs and wild crops; eleven ores, from coal and copper to gems and Emberstone; lava deep underground

**A living world**
- Real flood-fill lighting: sunlight and warm torch/lamp light spread and fade, so caves and nights are genuinely dark
- Day/night cycle (20 minutes), sun, moon and drifting clouds
- Weather: rain, snow in cold biomes, and thunderstorms with lightning and thunder
- Flowing water, falling sand and gravel, and plants or torches that pop off when their support is removed
- Doors, trapdoors and ladders you can climb; buckets that carry water and lava
- Swaying leaves and grass, rippling water, smooth lighting and ambient occlusion

**Survival mode**
- Health, hunger, fall damage, drowning, lava and cactus damage
- Armor in six sets, from leather to emberforged, that takes up to 80% off hits from mobs, falls, lava and cactus and wears out
- Farming: till soil with a hoe, plant six crops (wheat, carrots, potatoes, tomatoes, flax and pumpkins) that grow faster near water, and cook bread, baked potatoes, roasted carrots, tomato soup and pumpkin pie
- Mining takes time and depends on the right tool; blocks drop items you pick up
- 36-slot inventory with stacking, a 2×2 crafting grid and a recipe book of the recipes you have discovered; a crafting table for 3×3 recipes, a furnace that smelts with any fuel and chests that keep their contents: tools in seven tiers, smelted metals, torches, glass, bricks, cooked food and more
- Tools wear out; eat by holding right-click
- Keep-inventory on death
- 50 achievements in six groups, earned per world in Survival, with a toast and a chime, a screen in the pause menu (J) and the installation's record on the title screen; a loaded mod's achievements are listed under "Mods" and counted in the total

**Creatures**
- Bramblebuck: a passive antlered grazer that wanders, flees when hit and drops venison and hide
- Hollow: a hostile shadow figure that stalks you at night or in dark caves and dissolves in sunlight

**Also**
- Creative mode with every block and item, flying and no danger (switch per world in Settings)
- Difficulty per world: Peaceful (no Hollows, health and hunger refill), Easy, Normal and Hard
- Synthesized sound effects, rain ambience, thunder and a generative ambient soundtrack
- Settings, from the title screen or the pause menu:
  - **Video**: render distance (up to 32 chunks), field of view, brightness, resolution scale, max framerate, clouds, particles, waving plants and water, smooth distant textures, view bobbing, FOV effects, fullscreen
  - **Controls**: mouse sensitivity, invert mouse, hold or toggle sneak and sprint, rebindable keys
  - **Audio**: master, music, effects and weather volume
  - **Interface**: UI scale (auto or 75–200%), FPS and coordinates display, crosshair, damage flash
  - **Game**: name, game mode and difficulty of the current world
- Sprint FOV boost, view bobbing, sneaking that stops you walking off edges
- A title screen with **Singleplayer**, **Achievements**, **Settings** and (in the desktop app) **Quit game**. Singleplayer lists your saved worlds, each with its own name: play, rename or delete them, or create a new one. **Save and quit to title** in the pause menu goes back there
- Automatic saving (world edits, inventory, stats, time and weather). The desktop app keeps each world in its own file in its data folder (`worlds/`); a browser keeps them in its storage, which holds a few MB per site

## Controls

Default keys; all except the mouse, 1–9 and Esc can be changed in Settings → Controls.

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump / swim up |
| Ctrl or R | Sprint |
| Shift | Sneak (fly down while flying) |
| Left click | Mine / attack |
| Right click | Place block / plant seeds / till with a hoe / open a crafting table, furnace or chest / open or close a door or trapdoor / fill or empty a bucket / eat (hold) |
| Shift + right click | Place a block against a crafting table, furnace, chest, door or trapdoor |
| E | Inventory and crafting |
| J | Achievements (this world's progress) |
| Q / Ctrl+Q | Drop one / drop stack |
| 1–9, mouse wheel | Select hotbar slot |
| Middle click | Pick block |
| F or Space ×2 | Toggle flying (creative) |
| F1 | Hide the HUD |
| F3 | Debug info |
| Esc | Pause menu (Resume, Settings, Achievements, Save and quit) |

## Code layout

| File | Purpose |
| --- | --- |
| `src/boot.js` | Entry point: loads mods, then starts the game |
| `src/modding.js` | Mod loader and mod API |
| `src/main.js` | Game loop, input, survival/creative rules, chunk streaming, save/load |
| `src/settings.js`, `src/settings-ui.js` | Player settings (defaults, limits, saving) and the Settings screen built from them |
| `src/world.js` | Terrain, biomes, caves, decoration, flowing water, falling blocks, random ticks (crops, saplings), edits |
| `src/light.js` | Sky and block light flood-fill engine |
| `src/mesher.js` | Chunk → vertex mesh with smooth lighting, AO, plants, torches, water |
| `src/renderer.js` | WebGL2 shaders and drawing (world, entities, weather, sky, clouds) |
| `src/physics.js` | AABB collision, raycasts |
| `src/player.js` | Player movement and survival stats |
| `src/entities.js` | Creatures and their AI, dropped items, particles |
| `src/items.js` | Items, tools, food and the inventory |
| `src/recipes.js` | Crafting recipes, the grid matcher, smelting and fuels |
| `src/screens.js` | Crafting grids and slot rules for the inventory, table, furnace and chest screens |
| `src/blockdata.js` | Furnace and chest contents and smelting |
| `src/farming.js` | Tilling, wet and dry farmland, crop growth and trampling |
| `src/armor.js` | Armor points, how much of a hit armor takes, and wear |
| `src/doors.js` | Door, trapdoor and ladder placement, opening and closing, and whether a door stands |
| `src/buckets.js` | Scooping and pouring water and lava with buckets |
| `src/achievements.js` | The 50 achievements, the rules that earn them, a world's progress and the rows the screens show |
| `src/achievement-record.js` | The installation's record of achievements earned in any world |
| `src/achievements-ui.js` | The Achievements screens in the pause menu and on the title screen |
| `src/weather.js` | Weather cycle, lightning, rain and snow |
| `src/audio.js` | Synthesized sound effects and music |
| `src/ui.js` | HUD, the inventory and recipe book, and the table, furnace and chest screens |
| `src/textures.js` | Procedural 32px texture atlas with mipmaps, item sprites and HUD icons |
| `src/blocks.js` | Block and texture registry |
| `src/consts.js` | Shared world constants |
| `src/noise.js` | Seeded RNG, hashing and simplex noise |
| `desktop/main.js` | Electron entry point for the desktop app; serves mod files |
| `desktop/launch-args.js` | Parses the launcher's arguments and mod list |
| `desktop/achievements-file.js` | Reads and writes `achievements.json` in the desktop app's data folder |
| `desktop/preload.js` | Exposes launcher info to the game (`window.blockhavenHost`) |
| `desktop/launcher-release.mjs` | Publishes desktop builds as launcher versions (`releases/`) |
| `releases/` | The launcher's version list (builds are on GitHub Releases) |
| `desktop/build.mjs` | Packages the desktop app for each platform |
| `tests/unit/` | Unit tests (`npm test`) |
| `tests/e2e/` | Browser tests, one file per area (`npm run test:e2e`); `tests/e2e/modapi.mjs` checks mod API 1.3 end to end with the test mods |
| `tests/mods/` | Test mods: `api13` uses every 1.3 feature, `api12` is written the old way, `api13_broken` fails at its last step |

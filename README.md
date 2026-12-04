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

Unzip a build and run the program inside it. Keep the other files in the folder next to it. The **Desktop builds** GitHub Actions workflow produces the same zips. Run it from the Actions tab, or push a `v*` tag. `F11` toggles fullscreen.

The builds are unsigned. On Windows, SmartScreen may warn you: choose *More info → Run anyway*. On macOS, right-click the app and choose *Open* the first time.

## Features

**World**
- Infinite 3D terrain, 128 blocks tall, with cliffs, overhangs, winding caves and underground pockets
- Biomes: plains, forest, birch forest, taiga, snowy tundra with frozen lakes, desert, banded-clay badlands, snow-capped mountains and oceans
- Oak, birch and pine trees, cacti, tall grass, flowers and dry shrubs; coal and skyglass ore veins

**A living world**
- Real flood-fill lighting: sunlight and warm torch/lamp light spread and fade, so caves and nights are genuinely dark
- Day/night cycle (20 minutes), sun, moon and drifting clouds
- Weather: rain, snow in cold biomes, and thunderstorms with lightning and thunder
- Flowing water, falling sand and gravel, and plants or torches that pop off when their support is removed
- Swaying leaves and grass, rippling water, smooth lighting and ambient occlusion

**Survival mode**
- Health, hunger, fall damage, drowning and cactus damage
- Mining takes time and depends on the right tool; blocks drop items you pick up
- 36-slot inventory with stacking and a recipe-book crafting screen (no grid to memorize): tools in three tiers, torches, glass, bricks, cooked food and more
- Tools wear out; eat by holding right-click
- Keep-inventory on death

**Creatures**
- Bramblebuck: a passive antlered grazer that wanders, flees when hit and drops venison
- Hollow: a hostile shadow figure that stalks you at night or in dark caves and dissolves in sunlight

**Also**
- Creative mode with every block and item, flying and no danger (switch per world in Settings)
- Synthesized sound effects, rain ambience, thunder and a generative ambient soundtrack
- Settings for render distance, field of view, mouse sensitivity, sound and music volume
- Sprint FOV boost, view bobbing, sneaking that stops you walking off edges
- Automatic saving (world edits, inventory, stats, time and weather)

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump / swim up |
| Ctrl or R | Sprint |
| Shift | Sneak (fly down while flying) |
| Left click | Mine / attack |
| Right click | Place block / eat (hold) |
| E | Inventory and crafting |
| Q / Ctrl+Q | Drop one / drop stack |
| 1–9, mouse wheel | Select hotbar slot |
| Middle click | Pick block |
| F or Space ×2 | Toggle flying (creative) |
| F3 | Debug info |
| Esc | Pause |

## Code layout

| File | Purpose |
| --- | --- |
| `src/main.js` | Game loop, input, survival/creative rules, chunk streaming, save/load |
| `src/world.js` | Terrain, biomes, caves, decoration, flowing water, falling blocks, edits |
| `src/light.js` | Sky and block light flood-fill engine |
| `src/mesher.js` | Chunk → vertex mesh with smooth lighting, AO, plants, torches, water |
| `src/renderer.js` | WebGL2 shaders and drawing (world, entities, weather, sky, clouds) |
| `src/physics.js` | AABB collision, raycasts |
| `src/player.js` | Player movement and survival stats |
| `src/entities.js` | Creatures and their AI, dropped items, particles |
| `src/items.js` | Items, tools, food, recipes and the inventory |
| `src/weather.js` | Weather cycle, lightning, rain and snow |
| `src/audio.js` | Synthesized sound effects and music |
| `src/ui.js` | HUD and inventory/crafting screen |
| `src/textures.js` | Procedural 32px texture atlas with mipmaps, item sprites and HUD icons |
| `src/blocks.js` | Block and texture registry |
| `src/consts.js` | Shared world constants |
| `src/noise.js` | Seeded RNG, hashing and simplex noise |
| `desktop/main.js` | Electron entry point for the desktop app |
| `desktop/build.mjs` | Packages the desktop app for each platform |

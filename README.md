# Blockhaven

An endless voxel sandbox that runs in the browser. It's written from scratch in plain JavaScript and WebGL2, with no dependencies and no build step. All textures are painted procedurally in code.

## Play

ES modules need to be served over HTTP, so start any static server from the repo root:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> and click **Play**.

Add `?seed=1234` to the URL to explore a specific world. Visiting with a different seed replaces the saved world.

## Features

- Infinite procedurally generated terrain, streamed in 16×16 chunks: oceans, beaches, plains, forests, deserts with cacti, snowy mountains
- Winding caves, ore veins and a bedrock floor
- Break and place 16 block types, including glass, leaves, water and a glowing Sun Lamp
- Smooth ambient occlusion, sky-exposure shading (dark caves, shade under trees) and distance fog
- Day/night cycle with sun, moon and drifting clouds
- Walking, sprinting, jumping, swimming and flying, with proper collision
- Hotbar, block picker (`E`), pick-block (middle click) and a debug overlay (`F3`)
- Adjustable render distance
- Automatic save to `localStorage` (your world edits, position, hotbar and time of day)

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump / swim up |
| Shift | Sprint (fly down while flying) |
| Space ×2 or F | Toggle flying |
| Ctrl | Fly faster |
| Left / right click | Break / place |
| Middle click | Pick block |
| 1–9, mouse wheel | Select hotbar slot |
| E | Block picker |
| F3 | Debug info |
| Esc | Pause |

## Code layout

| File | Purpose |
| --- | --- |
| `src/main.js` | Game loop, input, UI, chunk streaming, save/load |
| `src/world.js` | Chunk storage, terrain/cave/tree generation, block edits |
| `src/mesher.js` | Chunk → vertex mesh with face culling and ambient occlusion |
| `src/renderer.js` | WebGL2 shaders and drawing (world, water, sky, clouds, outline) |
| `src/player.js` | Player physics and voxel raycasting |
| `src/textures.js` | Procedural texture atlas and isometric hotbar icons |
| `src/blocks.js` | Block and texture registry |
| `src/noise.js` | Seeded RNG, hashing and simplex noise |

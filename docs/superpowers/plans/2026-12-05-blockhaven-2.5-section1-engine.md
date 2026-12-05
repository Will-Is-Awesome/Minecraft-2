# Blockhaven 2.5 Section 1 (Engine) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 512-block-tall world that loads without stutter: sectioned chunk storage, background generation and meshing, and separate storage for 2.5 worlds, shipped as 2.5.0-snapshot.1.

**Architecture:** Each chunk column holds 32 sections of 16³ in a `ColumnStore` (uniform value, 8-bit palette, or raw). Terrain generation moves to a DOM-free `gen.js` that runs in a Web Worker pool (and inline as a fallback); meshes are built per section, also in workers, from padded 18³ snapshots packed on the main thread. Populate, mod hooks and lighting stay on the main thread.

**Tech Stack:** Browser ES modules (no bundler), WebGL2, module Web Workers, Electron desktop shell (`app://game/`), `node --test` for unit tests, Playwright (pre-installed, `require('playwright')`) for end-to-end tests.

**Spec:** `docs/superpowers/specs/2026-12-05-blockhaven-2.5-design.md`, "Section 1: engine". Read it before starting.

## Global Constraints

- `WH = 512`, sea level `SEA = 192`, sections are 16×16×16, 32 per column.
- Section storage forms: single block id, 8-bit palette (up to 256 kinds), raw 16-bit. Light uses the same idea (uniform or raw 8-bit).
- Worker pool size = `navigator.hardwareConcurrency − 1`, capped at 6, minimum 1.
- `getBlock(x, y, z)` and `setBlock(x, y, z, id)` keep their signatures and return values.
- Generation is deterministic for a seed: a column generated in a worker equals the same column generated inline.
- `chunkGenerated` mod hooks run on the main thread after generation and before lighting, as today. `EXTRA_ORES` are sent to workers as plain data.
- The old generator keeps running this section, with the same terrain shape relative to sea level.
- No bundler and no new runtime dependencies. Source stays plain ES modules loadable from `app://game/` and from a static file server.
- 2.5 never writes to 2.4's storage: its keys are `blockhaven-worlds-v2`, `blockhaven-current-world-v2`, `blockhaven-world2:<id>`, `blockhaven-mod-ids-v2`, `blockhaven-mod-store2:<id>`, and the desktop folder is `<userData>/worlds-v2/`.
- Old worlds are shown greyed with the exact text `Made in 2.4 or earlier — play it with game 2.4`, with no Play, Rename or Delete.
- Performance: no main-thread task over 50 ms caused by chunk loading while walking at render distance 12; block plus light data under 600 MB at render distance 32.
- Mod API stays `1.2.0` in this section. The 16 Haven Unbound mods (`Will-Is-Awesome/Blockhaven-Mods`, `mods/`) must still load and pass their checks.
- Commits end with the two attribution lines the session specifies. No model names in code or commits.

## Review Focus

1. **Editing at a section or chunk edge** (y = 15/16, x or z = 0/15): the neighbouring section's mesh must update too, with no hole or stale face. Test in Task 4.
2. **The top and bottom of the world:** placing at y = 511, breaking at y = 1, calls with y = −1 or 512, and standing above y = 400. No exception; `setBlock` returns false out of range. Tests in Tasks 2 and 3.
3. **Workers missing or failing** (no `Worker`, a worker throws, a worker never answers): the game falls back to inline work and still loads. Test in Task 5.
4. **Results for chunks that are gone:** flying fast or quitting to the title while jobs are in flight must not resurrect unloaded chunks, leak GPU buffers or throw. Test in Task 5.
5. **Damaged or unexpected stored data:** the old `blockhaven-worlds` key holding invalid JSON or a non-array, and a v2 save missing fields, must leave the title screen working. Test in Task 6.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/consts.js` (modify) | World dimensions: adds `SH = 16`, `NS = WH / SH` |
| `src/sections.js` (create) | `ColumnStore`: sectioned storage for one column of block ids or light |
| `src/gen.js` (create) | Pure terrain generation for one column (no DOM, no `World`) |
| `src/jobs-worker.js` (create) | Worker entry: handles `gen` and `mesh` jobs |
| `src/workers.js` (create) | `WorkerPool` with inline fallback |
| `src/world.js` (modify) | `Chunk` on `ColumnStore`; async column pipeline; populate/hooks/light orchestration |
| `src/light.js` (modify) | Reads/writes through `ColumnStore`; sky scan starts at the top occupied section |
| `src/mesher.js` (modify) | `packSection` (main thread) and `buildSectionMesh` (pure, worker-safe) |
| `src/renderer.js` (modify) | Per-section meshes |
| `src/main.js` (modify) | Chunk streaming with job queue |
| `src/worlds.js`, `src/title.js`, `src/modding.js`, `desktop/main.js`, `desktop/preload.js` (modify) | v2 storage; greyed old worlds |
| `src/package.json` (create) | `{ "type": "module" }` so Node tests can import `src/*.js` |
| `tests/unit/*.test.mjs`, `tests/e2e/*.mjs`, `tests/e2e/lib.mjs` (create) | Tests |

---

### Task 1: Test scaffolding and `ColumnStore`

**Files:**
- Create: `src/package.json`, `src/sections.js`, `tests/unit/sections.test.mjs`
- Modify: `package.json` (scripts), `src/consts.js`, `desktop/build.mjs` (ignore list)

**Interfaces:**
- Produces, from `src/consts.js`: `SH = 16`, `NS` (= `WH / SH`), and `idx` unchanged: `idx(x, y, z) = (y * 16 + z) * 16 + x`.
- Produces, from `src/sections.js`:
  - `class ColumnStore { constructor(kind: 'block' | 'light', fill = 0) }`
  - `get(i: number): number` and `set(i: number, v: number): void`, where `i` is `idx(lx, y, lz)`
  - `top: number` — index of the highest section that is not uniform `fill`, or −1
  - `uniform(s: number): number | null` — the section's single value, or null
  - `fillSection(s: number, v: number): void`
  - `readSection(s: number, out: Uint16Array | Uint8Array): void` — writes 4096 values
  - `compact(): void` — re-encodes every section to its smallest form
  - `bytes(): number` — bytes held by section arrays
  - `toTransfer(): { kind, fill, sections: Array<number | { pal: Uint16Array, idx: Uint8Array } | Uint16Array | Uint8Array> }` and `static fromTransfer(t): ColumnStore`; `ColumnStore.buffers(t): ArrayBuffer[]` lists the buffers to transfer.

- [ ] **Step 1: Add scaffolding.** `src/package.json` with `{ "type": "module" }`. In root `package.json` add scripts `"test": "node --test tests/unit/"` and `"test:e2e": "node tests/e2e/run.mjs"`. In `desktop/build.mjs` add `/^\/docs($|\/)/` and `/^\/tests($|\/)/` to the `ignore` list. Add `SH` and `NS` to `src/consts.js` (leave `WH = 128` and `SEA = 48` for now).

- [ ] **Step 2: Write the failing tests** in `tests/unit/sections.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ColumnStore } from '../../src/sections.js';
import { idx, WH, NS } from '../../src/consts.js';

test('starts uniform and costs nothing', () => {
  const c = new ColumnStore('block');
  assert.equal(c.get(idx(3, 70, 9)), 0);
  assert.equal(c.bytes(), 0);
  assert.equal(c.top, -1);
});
test('set and get round-trip across forms', () => {
  const c = new ColumnStore('block');
  for (let k = 0; k < 300; k++) c.set(idx(k & 15, 32 + (k >> 8), (k >> 4) & 15), 16384 + k); // >256 kinds: raw
  for (let k = 0; k < 300; k++) assert.equal(c.get(idx(k & 15, 32 + (k >> 8), (k >> 4) & 15)), 16384 + k);
  assert.equal(c.uniform(2), null);
  assert.equal(c.uniform(0), 0);
  assert.equal(c.top, 2);
});
test('palette form uses one byte per block', () => {
  const c = new ColumnStore('block');
  for (let i = 0; i < 4096; i++) c.set(i, 1 + (i % 5));
  c.compact();
  assert.ok(c.bytes() < 4096 + 600, `bytes ${c.bytes()}`);
});
test('a section set back to one value becomes uniform after compact', () => {
  const c = new ColumnStore('block');
  c.set(5, 7); c.set(5, 0); c.compact();
  assert.equal(c.uniform(0), 0); assert.equal(c.bytes(), 0); assert.equal(c.top, -1);
});
test('light store: fill 0xf0 means fully sky-lit and free', () => {
  const l = new ColumnStore('light', 0xf0);
  assert.equal(l.get(idx(0, WH - 1, 0)), 0xf0);
  l.set(idx(1, 1, 1), 0x0e); assert.equal(l.get(idx(1, 1, 1)), 0x0e);
});
test('readSection and transfer round-trip', () => {
  const c = new ColumnStore('block');
  c.set(idx(1, 17, 2), 300); c.fillSection(3, 2);
  const d = ColumnStore.fromTransfer(structuredClone(c.toTransfer()));
  const out = new Uint16Array(4096); d.readSection(1, out);
  assert.equal(out[idx(1, 1, 2)], 300);
  assert.equal(d.uniform(3), 2);
  assert.equal(NS, WH / 16);
});
```

- [ ] **Step 3: Run** `npm test`. Expected: FAIL, `Cannot find module .../src/sections.js`.

- [ ] **Step 4: Implement `ColumnStore`** in `src/sections.js`. A section upgrades uniform → palette → raw on `set` as needed; it only downgrades in `compact()`. `top` is maintained on `set`/`fillSection`/`compact`. The light kind has two forms only (uniform, raw `Uint8Array(4096)`).

- [ ] **Step 5: Run** `npm test`. Expected: 6 passing.

- [ ] **Step 6: Commit** `Add sectioned column storage and a unit test runner`.

---

### Task 2: Chunks on `ColumnStore` (still 128 tall), plus the end-to-end harness

Behaviour must not change in this task. It swaps every direct array access for the store and brings the mod checks into the repo so later tasks can run them.

**Files:**
- Modify: `src/world.js`, `src/light.js`, `src/mesher.js`, `src/textures.js` (one `.data[` use — check whether it is chunk data; leave it if it is image data), `src/modding.js` if it touches chunk arrays
- Create: `tests/e2e/lib.mjs`, `tests/e2e/run.mjs`, `tests/e2e/smoke.mjs`, `tests/e2e/mods.mjs`

**Interfaces:**
- Consumes: `ColumnStore` (Task 1).
- Produces: `Chunk.blocks: ColumnStore('block')`, `Chunk.lights: ColumnStore('light', 0)`. `Chunk.data` and `Chunk.light` no longer exist.
- Produces, from `tests/e2e/lib.mjs`: `startGame({ query = '?seed=e2e', host = null, viewport }) -> Promise<{ page, errors: string[], close() }>` — serves the repo root on a free port, launches Chromium with `--use-gl=swiftshader --enable-unsafe-swiftshader`, optionally injects `window.blockhavenHost = host` before load, waits for `window.game && window.game.ready`. `check(name, ok, info)` and `summary()` (exits non-zero on any failure).
- Produces: `tests/e2e/run.mjs` runs every `tests/e2e/*.mjs` except `lib.mjs`/`run.mjs`/`mods.mjs` one at a time (the container cannot run several browsers at once) and exits non-zero if any fails. `mods.mjs` runs only when `BLOCKHAVEN_MODS` (path to a `mods/` folder) is set.

- [ ] **Step 1: Write `tests/e2e/lib.mjs` and `tests/e2e/smoke.mjs`.** Smoke assertions, all in `?seed=e2e`:
  - `window.game.ready` within 120 s, no page errors.
  - `world.getBlock(sx, 0, sz) === B.BEDROCK`; `world.getBlock(sx, -1, sz) === B.BEDROCK`; `world.getBlock(sx, WH, sz) === B.AIR`.
  - `world.setBlock(sx, WH, sz, B.STONE) === false` and `world.setBlock(sx, -1, sz, B.STONE) === false`.
  - Placing `B.STONE` two blocks above the surface at spawn reads back, and `world.getLight` under it has `sky < 15`.
  - A torch placed in a dug hole gives `getLight(...).block === 14` at its cell.
  - A fingerprint: FNV-1a hash of `getBlock` over the 16×WH×16 spawn chunk, printed as `FINGERPRINT <hex>`.
- [ ] **Step 2: Run** `node tests/e2e/smoke.mjs` on the untouched code. Expected: PASS. Record the fingerprint in the test as `const BEFORE_STORE = '<hex>'` and assert equality.
- [ ] **Step 3: Port the mod compatibility check** to `tests/e2e/mods.mjs`: given `BLOCKHAVEN_MODS`, compute the load set and order from each `blockhaven.mod.json` (`gameVersions` and `modApi` satisfied by the game's `package.json` version and `MOD_API_VERSION`, required dependencies present, dependencies first), pass the mods as `host.mods` (`{ id, name, version, base, entrypoints }`, served at `/_mods/<id>/`), then assert: every mod `ok` in `loadedMods`; every block and item key in each `content.json` registered; every mod block can be `setBlock`-placed and read back; and no page errors. Use a tiny semver-range check sufficient for `^x.y.z` and `>=x.y.z` (no new dependency).
- [ ] **Step 4: Switch `Chunk` to stores** and replace every `c.data[i]`, `c.light[i]`, `d[i]`, `L[i]` on chunk arrays in `world.js`, `light.js` and `mesher.js` with `blocks.get/set` and `lights.get/set`. In `generate`, fill a local `Uint16Array(CS*CS*WH)` as today and load it into the store section by section at the end, then `compact()`. Light sources loop (`for i < d.length` in `light.js`) iterates only sections where `uniform(s) === null` or the uniform block emits.
- [ ] **Step 5: Run** `npm test` and `node tests/e2e/smoke.mjs`. Expected: PASS with the same fingerprint.
- [ ] **Step 6: Run** `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs`. Expected: 16 mods load, all checks pass.
- [ ] **Step 7: Commit** `Store chunk blocks and light in sections; add end-to-end tests`.

---

### Task 3: 512-tall world and the generator as a pure module

**Files:**
- Create: `src/gen.js`, `tests/unit/gen.test.mjs`
- Modify: `src/consts.js` (`WH = 512`, `SEA = 192`), `src/world.js`, `src/light.js`, `src/main.js`, `tests/e2e/smoke.mjs`

**Interfaces:**
- Produces, from `src/gen.js` (imports only `noise.js`, `consts.js`, `sections.js`, `blocks.js` id constants):
  - `climate(noise: Noise, x: number, z: number): { base, amp, biome, temp }`
  - `generateColumn(seed: number, cx: number, cz: number, extraOres: Array<{ block, count, minY, maxY, size }>): { blocks: ColumnStore, surf: Int16Array(256), ground: Uint16Array(256), biome: Uint8Array(256) }` — terrain, caves, surface, bedrock and ore veins. No player edits, no decoration.
  - `BIOME`, `BIOME_NAMES` (re-exported from `world.js` so existing imports keep working).
  - `OLD_SEA = 48` and `oreY(y: number): number` = `y + (SEA - OLD_SEA)`.
- `World.generate(cx, cz)` becomes: call `generateColumn`, wrap in a `Chunk`, apply player edits, register, run neighbour canopies. `World.climate`/`biomeAt` delegate to `gen.js`.

Stretch rules (the spec: same terrain shape relative to sea level):
- Surface heights are already `SEA`-relative; keep those formulas.
- The height-limit term `Math.max(0, y - (WH - 28)) * 1.2` stays as written (it now only bites near y 484).
- Below the old world's floor the column is stone with the same cave noise; bedrock only at y = 0.
- The 3D noise grids must not be allocated for the whole 512: generate detail noise only from `y = 0` to `maxSurface + 8` for the column, and treat everything above as air sections (`fillSection(s, AIR)` — which is already the default).
- Vanilla veins: coal `oreY(6)..oreY(110)`, skyglass `oreY(4)..oreY(34)`, with counts unchanged. Every `EXTRA_ORES` range is passed through `oreY` (all loadable mods predate this change).
- Snow-line and other `SEA + n` literals in `world.js` and `main.js` are already relative; leave them.

- [ ] **Step 1: Write failing unit tests** in `tests/unit/gen.test.mjs`:
  - `generateColumn(1234, 0, 0, [])` twice gives equal stores (compare `readSection` for all `NS` sections).
  - Bedrock: every `(lx, 0, lz)` is `B.BEDROCK`; `(0, 1, 0)` is not bedrock.
  - For 16 columns around the origin: every `surf[i]` is between `SEA - 40` and `SEA + 110`; `blocks.top <= ((max surf + 24) >> 4)`.
  - Sections wholly above the surface are free: `blocks.bytes()` for a column is below `120_000`.
  - Ores: with `extraOres = [{ block: 200, count: 40, minY: 4, maxY: 40, size: 4 }]`, block 200 appears, and only at `y` in `oreY(4) - 4 .. oreY(40) + 4`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, `gen.js` not found.
- [ ] **Step 3: Move generation into `src/gen.js`** and set `WH = 512`, `SEA = 192`. Follow the stretch rules above.
- [ ] **Step 4: Light.** In `LightEngine.initChunk`, start every downward sky scan at `(c.blocks.top + 1) * 16 - 1` (and the neighbours' own `top`), treating everything above as full sky. Create `c.lights` as `new ColumnStore('light', 0)` and `fillSection(s, 0xf0)` for every section above this chunk's `blocks.top`; sideways spread into such a section is then a no-op.
- [ ] **Step 5: Update `tests/e2e/smoke.mjs`:** drop the fixed fingerprint; assert spawn `y > SEA`, `world.topSolidY` at spawn is within 60 of `SEA`, a block placed at `y = WH - 1` reads back, a block broken at `y = 1` becomes air, and that `Chunk.lights.bytes() + Chunk.blocks.bytes()` averaged over loaded chunks is below `140_000`.
- [ ] **Step 6: Check literals.** `grep -n "128\b" src/*.js` and fix anything that meant the world height (clouds, fog, spawn search, `topSolidY` loops). Cloud height becomes `SEA + 112`.
- [ ] **Step 7: Run** `npm test`, `node tests/e2e/smoke.mjs`, and the mods check from Task 2 Step 6. Expected: all PASS. (It will be slow to load; that is fixed in Tasks 4–5.)
- [ ] **Step 8: Commit** `World height 512 with sea level 192; terrain generation as a pure module`.

---

### Task 4: Per-section meshes

**Files:**
- Modify: `src/mesher.js`, `src/renderer.js`, `src/world.js` (dirty tracking), `src/main.js` (streaming loop)
- Create: `tests/unit/mesher.test.mjs`, `tests/e2e/edges.mjs`

**Interfaces:**
- Produces, from `src/mesher.js`:
  - `packSection(world: World, cx: number, sy: number, cz: number): { P: Uint16Array(18*18*18), L: Uint8Array(18*18*18) } | null` — the section plus a one-block border from the 26 neighbours. Returns null when the section and its six face neighbours are all uniform air (nothing to draw). Missing neighbour chunks read as stone with light 0, as today; below y 0 is bedrock; above `WH` is air with light `0xf0`.
  - `buildSectionMesh(P, L, ox: number, oy: number, oz: number, defs: BlockDefs): { solid: Float32Array, water: Float32Array }` — pure; `ox, oy, oz` is the section's world origin. Vertex layout (`STRIDE = 9`) unchanged.
  - `blockDefsForMesher(): BlockDefs` — a structured-cloneable snapshot of what the mesher reads from `BLOCKS` (shape, tiles, opaque, cutout, attach, tint flags, fluid levels), indexed by id.
- Produces, on `Chunk`: `meshes: Array<{ solid, water } | null>` of length `NS` (replaces `mesh`), `dirty: Uint32` bitmask of sections needing a rebuild (replaces the boolean), `meshed: boolean` (every section built at least once).
- Produces, on the renderer: `setSectionMesh(chunk, sy, meshData | null)`, `freeChunk(chunk)` frees all sections. The draw loop draws every non-null section mesh.
- `World.markDirty(c, lx, y, lz)` sets the bit for `y >> 4`, plus `(y >> 4) ± 1` when `y & 15` is 0 or 15, in this chunk and in the horizontal neighbours it borders.

- [ ] **Step 1: Write failing unit tests** in `tests/unit/mesher.test.mjs`, building `P`/`L` by hand with `defs` from `blockDefsForMesher()`:
  - One stone block alone in an 18³ of air: `solid.length === 6 * 6 * STRIDE` (six faces, two triangles each), `water.length === 0`.
  - A full 16³ of stone with stone on all borders: `solid.length === 0`.
  - A full 16³ of stone with air above only: `solid.length === 16 * 16 * 6 * STRIDE`.
  - A stone block at local `(0, 0, 0)` with air borders: all six faces present (border cells are read, not skipped).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL (`buildSectionMesh` is not exported).
- [ ] **Step 3: Implement** `packSection`, `buildSectionMesh`, `blockDefsForMesher`; remove `buildMesh`. The module-level `P`/`L` scratch arrays shrink to 18³.
- [ ] **Step 4: Renderer and world.** Per-section meshes and the dirty bitmask as in Interfaces. In `main.js` `updateChunks`, for each chunk in range (nearest first) rebuild its dirty sections (top-down from `blocks.top + 1`), still synchronously within `budgetMs` for now.
- [ ] **Step 5: Write `tests/e2e/edges.mjs`** (Review Focus 1). In `?seed=e2e`, clear a 5×5×5 air pocket whose centre is at a section corner (`y = 16k`, `x` and `z` multiples of 16), wait until no chunk has dirty bits, then:
  - place one stone at the corner cell, wait for clean, and assert the four chunks touching it and both sections `k` and `k − 1` were rebuilt (count calls by wrapping `renderer.setSectionMesh`);
  - break it again and assert the same sections rebuild and their vertex counts return to the earlier values.
- [ ] **Step 6: Run** `npm test`, `node tests/e2e/smoke.mjs`, `node tests/e2e/edges.mjs`. Expected: PASS.
- [ ] **Step 7: Commit** `Mesh and draw chunks per 16-block section`.

---

### Task 5: Worker pool and the async chunk pipeline

**Files:**
- Create: `src/workers.js`, `src/jobs-worker.js`, `tests/e2e/workers.mjs`
- Modify: `src/world.js`, `src/main.js`, `tests/unit/gen.test.mjs`

**Interfaces:**
- Consumes: `generateColumn`, `ColumnStore.toTransfer/fromTransfer/buffers`, `packSection`, `buildSectionMesh`, `blockDefsForMesher`.
- Produces, from `src/workers.js`:
  - `class WorkerPool { constructor({ size?: number, url?: URL, init: object }) }` — default size `Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1))`.
  - `run(type: 'gen' | 'mesh', payload: object, transfer?: ArrayBuffer[]): Promise<object>` — queued, at most one job per worker at a time.
  - `inline: boolean` — true when workers are unavailable or have failed; `run` then does the work on the main thread and resolves on a later microtask.
  - `pending: number`, `dispose(): void` (terminates workers; outstanding promises reject with an `Error` whose `name` is `'Disposed'`).
  - Failure rule: if constructing a worker throws, a worker emits `error`, or a job gets no answer in 20 s, the pool switches to `inline` for good, re-runs the unanswered jobs inline, and logs one `console.warn('Background threads unavailable; loading chunks on the main thread')`.
- Worker protocol (`src/jobs-worker.js`, a module worker):
  - `{ type: 'init', seed, extraOres, defs }`
  - `{ type: 'gen', id, cx, cz }` → `{ id, blocks: <toTransfer>, surf, ground, biome }`
  - `{ type: 'mesh', id, P, L, ox, oy, oz }` → `{ id, solid, water }` (buffers transferred both ways)
  - Errors → `{ id, error: string }`.
- Produces, on `World`:
  - `attachPool(pool: WorkerPool): void`
  - `request(cx: number, cz: number): void` — starts generating a column in the pool unless it exists or is in flight.
  - `advance(cx: number, cz: number): boolean` — moves the column toward `LIT` without blocking: requests it and its 8 neighbours if missing; populates when all 9 exist (running mod hooks); lights when all 9 are populated. Returns true once `LIT`.
  - `ensure(cx, cz, state)` stays synchronous (inline generation) for spawn placement and tests.
  - `World.wanted: (cx, cz) => boolean` — set by `main.js`; a generated column that arrives while not wanted is dropped.
- `main.js` streaming: each frame, for chunks in range nearest first, call `world.advance`; for `LIT` chunks with dirty bits, `packSection` and send `mesh` jobs, at most `2 × pool size` in flight; apply finished meshes with `renderer.setSectionMesh` within `budgetMs`. A mesh result is discarded when its chunk is gone or the section was dirtied again after the snapshot (track a per-section version counter). Sections edited by the player within 2 chunks of the player are meshed inline immediately so block edits never lag.

- [ ] **Step 1: Add a unit test** to `tests/unit/gen.test.mjs`: run `jobs-worker.js` in a `node:worker_threads` Worker via a 10-line shim that maps `self.onmessage/postMessage` (put the shim in the test), send `init` then `gen` for `(3, -2)`, and assert the returned store equals inline `generateColumn(seed, 3, -2, ores)` for all sections, with `ores` containing one extra ore.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, `jobs-worker.js` not found.
- [ ] **Step 3: Implement** `jobs-worker.js` and `WorkerPool` (create workers with `new Worker(new URL('./jobs-worker.js', import.meta.url), { type: 'module' })`).
- [ ] **Step 4: Implement** `World.attachPool/request/advance/wanted` and the streaming loop. `main.js` creates the pool after mods have loaded (so `defs` and `EXTRA_ORES` are final) and calls `pool.dispose()` on quit to title.
- [ ] **Step 5: Write `tests/e2e/workers.mjs`:**
  - Normal run: after load, `pool.inline === false`; teleport the player 40 chunks away and wait until the chunk under them is meshed (≤ 60 s); no page errors.
  - Long tasks (the spec's 50 ms target): with render distance 12, register `new PerformanceObserver` for `longtask`, move the player 8 blocks/s in +x for 20 s by setting `player.pos` each frame, and assert no long task over 50 ms whose window overlaps frames in which chunk results were applied (expose `window.game.chunkWork` = timestamp ranges of streaming work for the test). Print the worst.
  - Fallback (Review Focus 3): add init script `window.Worker = undefined` before load; the game reaches `ready`, `pool.inline === true`, and the warning was logged once.
  - Failing worker: init script wraps `Worker` so every instance dispatches an `error` event after 500 ms; the game still reaches `ready` and the spawn chunk gets meshed.
  - Stale results (Review Focus 4): teleport 100 chunks away and immediately back, five times, then wait for idle: `world.chunks.size` is at most `(2 * (renderDist + 4) + 1) ** 2`, every chunk in `world.chunks` satisfies `world.wanted`, and no page errors. Then click "Save and quit to title" while jobs are in flight (`pool.pending > 0`): no page errors and no unhandled rejections.
- [ ] **Step 6: Run** `npm test`, then `npm run test:e2e`, then the mods check. Expected: all PASS. If the long-task check fails, profile and move the offending work (usually light init or `packSection`) into smaller per-frame slices before continuing.
- [ ] **Step 7: Commit** `Generate and mesh chunks on background threads`.

---

### Task 6: Separate storage for 2.5 worlds; old worlds greyed out

**Files:**
- Modify: `src/worlds.js`, `src/title.js`, `src/modding.js`, `desktop/main.js`, `desktop/preload.js`, `style.css`, `index.html` (only if the row markup needs a hook)
- Create: `tests/e2e/storage.mjs`

**Interfaces:**
- `src/worlds.js` keys become `blockhaven-worlds-v2`, `blockhaven-current-world-v2`, `blockhaven-world2:<id>`. World entries gain `format: 2` and `gen: { type: 'standard' }` (set in `createWorld`; entries missing them are given them on read). Save files written by `main.js` `writeSave` also carry `format: 2`.
- Produces: `worlds.listOldWorlds(): Array<{ name: string, lastPlayed: number | null }>` — reads `blockhaven-worlds` read-only; returns `[]` for missing, unparsable or non-array data; entries without a string `name` are skipped.
- The pre-2.4 migration (`migrate()`, `OLD_*` keys) is removed; `title.js` stops calling it.
- `src/modding.js`: `ID_KEY = 'blockhaven-mod-ids-v2'`; the per-world mod store key prefix becomes `blockhaven-mod-store2:`.
- Desktop: the save folder is `<userData>/worlds-v2`. The IPC names stay the same.

- [ ] **Step 1: Write `tests/e2e/storage.mjs`** (title-screen mode, no `?seed`). Each case seeds `localStorage` in an init script:
  - Old list `[{ id: 'a', name: 'My World', mode: 'survival', difficulty: 'normal', lastPlayed: 1 }]` with save `blockhaven-world:a = '{"seed":1}'`: the Worlds screen shows a row containing `My World` and `Made in 2.4 or earlier — play it with game 2.4`, with zero buttons inside that row. After creating and entering a new world and saving: `blockhaven-worlds` and `blockhaven-world:a` are byte-identical to what was seeded; `blockhaven-worlds-v2` has one entry with `format === 2` and `gen.type === 'standard'`; a key starting `blockhaven-world2:` exists.
  - Old list `'{not json'`, then old list `'{"a":1}'`, then old list `[{ "id": 5 }]` (Review Focus 5): the Worlds screen opens with no old rows and no page errors, and a world can still be created.
  - v2 list containing `[{ id: 'x', name: 'Broken' }]` and no save for it: the row shows, Play starts a fresh world rather than throwing.
- [ ] **Step 2: Run** `node tests/e2e/storage.mjs`. Expected: FAIL on the greyed-row assertions.
- [ ] **Step 3: Implement** the key changes, `listOldWorlds`, the greyed rows (class `world-row old`, listed after the 2.5 worlds), and the desktop folder change.
- [ ] **Step 4: Run** `node tests/e2e/storage.mjs` and `npm run test:e2e`. Expected: PASS.
- [ ] **Step 5: Desktop check.** `npm run build:linux`, start the build under `xvfb-run` with a fresh `--game-dir` containing a 2.4-style `data/worlds/a.json`, create a world, quit: `data/worlds-v2/` holds one file and `data/worlds/a.json` is unchanged. Record the commands and output in the commit body.
- [ ] **Step 6: Commit** `Keep 2.5 worlds apart from 2.4's; show older worlds as unplayable`.

---

### Task 7: Memory check, version, and the snapshot

**Files:**
- Create: `tests/e2e/memory.mjs`
- Modify: `package.json`, `package-lock.json` (version `2.5.0-snapshot.1`), `README.md`

- [ ] **Step 1: Write `tests/e2e/memory.mjs`.** Load `?seed=e2e` at render distance 8, wait until every chunk in range is `LIT`, call `compact()` on each store, and compute the mean of `blocks.bytes() + lights.bytes()` per chunk. Assert `mean × (2 × 32 + 1)² < 600 × 1024 × 1024` (the spec's budget, extrapolated from the sample because the test container cannot load 4,225 chunks in reasonable time). Print the mean and the extrapolated total.
- [ ] **Step 2: Run it.** Expected: PASS. If it fails, the usual cause is light sections staying raw where they could be uniform (fully dark stone interiors, fully lit sky): compact light after `initChunk`.
- [ ] **Step 3: Compact on a schedule:** call `compact()` on a chunk's stores after it is lit, and for edited chunks at most once every 10 s.
- [ ] **Step 4: Version and README.** Set the version to `2.5.0-snapshot.1`. In `README.md`, add a short "2.5 snapshots" note: world height 512, sea level 192, worlds from 2.4 and earlier are not opened, tests run with `npm test` and `npm run test:e2e`.
- [ ] **Step 5: Full run.** `npm test`; `npm run test:e2e`; `BLOCKHAVEN_MODS=/home/user/blockhaven-mods/mods node tests/e2e/mods.mjs`; `npm run build:linux` and start it once under `xvfb-run` (reaches the title screen, creates a world, no errors in the log). Expected: all PASS.
- [ ] **Step 6: Commit** `Blockhaven 2.5.0-snapshot.1`, push the branch, and report. Opening the PR is the owner's call.

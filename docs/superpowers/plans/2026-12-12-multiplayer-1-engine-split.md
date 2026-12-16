# Multiplayer step 1: the server engine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the game's rules out of `src/main.js` into a window-free server engine, with single-player running through it, and nothing a player can see changing.

**Architecture:** A new `src/engine/` holds the rules: one `Engine` owns the world, creatures, weather, time, containers and a map of `PlayerState`s, and changes only through `engine.act(playerId, action)` and `engine.tick(dt)`. It reports what happened as events to a per-player sink. `main.js` becomes the client: it turns input into actions, plays events as sounds, toasts and screens, and *reads* the world, creatures and weather through a `view`. In step 1 the view is the engine's own objects (same page, one copy of the chunks); step 2 swaps in a replica fed over the network without changing the client's side of the boundary.

**Tech Stack:** Browser ES modules, Node `node --test` for unit tests (the engine must import and run in plain Node), headless Chromium e2e in `tests/e2e/`.

**Spec:** `docs/superpowers/specs/2026-12-12-multiplayer-design.md` (sections 1 and 3; "Order of building" step 1).

## Global Constraints

- Nothing visible changes: same screens, keys, sounds, saves, achievements, mod behaviour. Every existing unit test and e2e file passes unchanged, except where a test reached into a function this plan moves (then the test calls the new place, and the check itself is unchanged).
- Single-player is no slower: the e2e frame-time and chunk-work measurements (`window.game.chunkWork`, smoke and workers e2e) stay within 10% of `main` on the same machine.
- Files under `src/engine/` use no `document`, `window`, `localStorage`, `requestAnimationFrame` or `performance`; they import and run in Node. A unit test enforces this.
- Client code (`src/main.js`, `src/ui.js`, new `src/client/`) never changes game state directly: no `world.setBlock`, no writes to inventory slots, `player.health`, containers or the tracker. Everything goes through `engine.act`. A unit test enforces this (Task 9).
- The world save format stays format 2, byte-compatible: a world saved by this branch opens in 2.5.3 and the other way round. (The folder format is step 2.)
- Mod API stays 1.4 with today's behaviour; `tests/e2e/modapi.mjs`, `modapi14.mjs`, `mods2.mjs` pass.
- `window.game` keeps every member e2e tests use today (about 370 uses), delegating to the engine.
- No version bump. Work on branch `claude/project-thread-0kpgr7`; no PR unless Connor asks.
- No AI model names in commits, code or docs.

## Review Focus

1. **A save from 2.5.3 with a cursor stack, a spilled crafting table and misplaced armor** loads with nothing lost (today's load rules in `main.js` lines 340–360 move into the engine). Test in Task 1.
2. **Right-click on a door, a furnace and a bucket in one press** still spends the press the same way (`useBlocked` semantics). Test in Task 3.
3. **Dying with a screen open** closes the screen, drops what the cursor and grid held, and respawns at the spawn. Test in Task 4.
4. **A mod placing a block (`api.world.placeBlock`) next to the player** still checks overlap with the player's body as the engine knows it. Test in Task 8.
5. **Pausing single-player** stops time, furnaces, creatures and growth exactly as today (the engine is ticked only while simulating). Test in Task 7.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/engine.js` | `Engine`: owns world, entities, weather, time, difficulty, players; `act`, `tick`, `serialize` |
| `src/engine/player-state.js` | `PlayerState`: one player's body, inventory, armor, cursor, crafting grid, open screen, tracker, spawn, selected slot; load from and serialize to today's save fields |
| `src/engine/blocks-rules.js` | Breaking, placing (`placement`, `placeBlock`, `placeAs`), tools, drops, harvest hints, toggling doors |
| `src/engine/use-rules.js` | Right-click: mods' `useItem`, open screens, doors, buckets, till, plant, eat, pick block, throw and drop |
| `src/engine/screens.js` | Engine side of screens: open/close, slot clicks, shift-moves, recipe book, creative palette take, furnace/chest checks |
| `src/engine/achievements.js` | Per-player tracking (`track`, place checks once a second), grants, unlock events |
| `src/engine/events.js` | Event names and the sink type |
| `src/client/actions.js` | Client helpers that build action objects from input |
| `src/main.js` | Client: input, rendering, audio, UI, mod panels; owns no rules |
| `src/player.js` | `Player.update` split into `move` and `survive` |
| `src/entities.js` | `EntityManager` takes a list of player bodies instead of one |
| `src/modding.js` | `connectGame` receives engine-side and client-side halves |
| `tests/unit/engine*.test.mjs` | New unit tests |

## Interfaces used by every task

```js
// src/engine/events.js
export const EV = Object.freeze({
  SOUND: 'sound',          // { name, opts }            opts as Audio.play takes them, with pos when placed in the world
  PARTICLES: 'particles',  // { block, x, y, z, n }
  TOAST: 'toast',          // { text }
  ACHIEVEMENT: 'achievement', // { id }                 one per unlock, after the save that holds it
  INVENTORY: 'inventory',  // {}                        the player's inventory, armor, cursor, grid or selection changed
  SCREEN: 'screen',        // { kind, pos } | { kind: null }   a screen opened or closed by the engine
  HURT: 'hurt',            // {}
  ARMOR_BROKE: 'armorBroke', // { stacks }
  DEATH: 'death',          // { cause }
  RESPAWN: 'respawn',      // {}
  LAND: 'land',            // { fall }
});
/** @typedef {(playerId: string, type: string, data: object) => void} Sink */
```

```js
// src/engine/engine.js
export class Engine {
  constructor({ seed, genSettings, save, entry, mode, sink, pool, rnd = Math.random })
  world; entities; weather; time; difficulty; seed; spawn;
  players /* Map<string, PlayerState> */;
  addPlayer(id, saved /* save fields or null */) /* -> PlayerState */
  act(playerId, action) /* -> any (see each action) */
  tick(dt)                  // one simulation step; call only while simulating
  serialize()               // -> today's save object, format 2
}
export const LOCAL = 'local'; // the single-player's player id
```

Actions are plain objects `{ t: '<name>', ... }`. They must be structured-clonable (step 2 sends them over the network), so hits are passed as `{ x, y, z, id, normal: [nx, ny, nz], point: [px, py, pz] | null, box: [...] | null }`, never as live objects.

---

### Task 1: Engine and PlayerState with load and save

**Files:**
- Create: `src/engine/engine.js`, `src/engine/player-state.js`, `src/engine/events.js`
- Modify: `src/main.js` (construct the engine; remove the moved load code)
- Test: `tests/unit/engine.test.mjs`

**Interfaces:**
- Produces: `Engine` (constructor, `addPlayer`, `serialize`), `PlayerState { id, body: Player, inv: Inventory, tracker: Tracker, selected, cursor, grid: CraftGrid, tableGrid: CraftGrid, screen: { kind, pos } | null, mode }`, `PlayerState.serializeInto(save)`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/engine.test.mjs`:
  - `engine round-trips a save`: build a save object with every field `writeSave` writes today (seed, spawn, mode, difficulty, inv, selected, time, weather, seen, grid, armor, player, mods, tiles, growth, achievements); `new Engine({ seed, save, ... })`, `addPlayer(LOCAL, save)`, then `serialize()` deep-equals the input for every field except `cursor` and `spill`.
  - `cursor and spill go back into the inventory`: a save with `cursor: {id: I.COAL, count: 5}` and `spill: [{id: B.STONE, count: 3}]` loads with both in `inv.slots`, and neither in the serialized save.
  - `misplaced armor goes to the inventory`: a save with a sword in the helmet slot loads with the sword in the inventory.
  - `engine imports without a DOM`: read every file under `src/engine/` and assert none matches `/\b(document|window|localStorage|requestAnimationFrame|performance)\b/`.
- [ ] **Step 2: Run** `node --test tests/unit/engine.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Move the world, player, inventory, tracker, weather, time, difficulty and spawn setup from `main.js` (top to "Chunk streaming", and the grid/cursor/spill/misplaced block under "UI") into `Engine` and `PlayerState`. `serialize()` builds exactly the object `writeSave` builds today; `main.js`'s `writeSave` calls `worlds.writeSave(worldId, engine.serialize())`. The `?seed=` and `?mode=` URL parameters stay in `main.js` and are passed in. The engine gets the `WorkerPool` from the client (`pool` option) because workers are created by the page.
- [ ] **Step 4: Run** the unit test, then `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/storage.mjs` and `node tests/e2e/smoke.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: world and player state move out of main.js`.

### Task 2: Breaking and placing

**Files:**
- Create: `src/engine/blocks-rules.js`
- Modify: `src/main.js`, `src/engine/engine.js`
- Test: `tests/unit/engine-blocks.test.mjs`

**Interfaces:**
- Consumes: `Engine`, `PlayerState`, `EV`.
- Produces actions: `{ t: 'select', slot }`; `{ t: 'break', hit }` → `boolean`; `{ t: 'attack', mobId }` → `boolean`; `{ t: 'place', hit, id? }` (a held right-click placing, the old `useOn`) → `boolean`. Engine-side functions `breakTime(ps, def)`, `canHarvest(ps, def)`, `placement(engine, ps, hit, id, look, exact)`, `placeBlock(engine, ps, hit, id, look, by)`, `placeAs(engine, by, item, x, y, z, face, look)`.

Mining timing stays on the client (progress bar, crack, dig sounds), and the client sends `break` when progress reaches 1. The engine accepts a `break` only when the hit is within reach (5 blocks from the player's eye, plus 0.5) and the block at the hit is still the id the client saw; in survival it also needs at least 80% of `breakTime` since the last `break` or `select` for that player at another cell (`ps.mineStart`, set by a `{ t: 'dig', hit }` action sent when mining a new cell starts). A refused break returns `false` and changes nothing.

- [ ] **Step 1: Write the failing tests:** `break with a stone pickaxe drops cobble` (survival, drop spawned in `engine.entities.items`); `break out of reach is refused`; `survival break too soon is refused`; `creative break drops nothing`; `tool wears and breaks` (a pickaxe with `dur: 1` is gone and the sink got `TOAST 'Your tool broke!'` and `SOUND break`); `harvest hint toasts once` (stone by hand twice gives one `TOAST`); `placing a slab on a slab merges`; `placing into the player's body is refused`; `blockBroken and blockPlaced reach mods with by null` (stub `emit` via the existing test helper in `tests/unit/modhelp.mjs`).
- [ ] **Step 2: Run** `node --test tests/unit/engine-blocks.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** by moving `heldTool`, `useTool`, `canHarvest`, `breakTime`, `tryAttack`'s damage part, `breakBlock`, `placement`, `placeBlock`, `placeAs`, `toggleBlock` and `harvestHints` from `main.js`, replacing globals with `(engine, ps)` and `audio.play`/`ui.toast`/`ui.renderHotbar` with sink events (`SOUND`, `TOAST`, `INVENTORY`). `main.js` keeps `updateMining` (timing, sounds while digging, crack) and sends `dig` and `break`.
- [ ] **Step 4: Run** the test and `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/shapes.mjs`, `doors.mjs`, `edges.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: breaking and placing`.

### Task 3: Right-click, buckets, eating, picking, dropping

**Files:**
- Create: `src/engine/use-rules.js`
- Modify: `src/main.js`, `src/engine/engine.js`
- Test: `tests/unit/engine-use.test.mjs`

**Interfaces:**
- Produces actions: `{ t: 'use', hit }` (one right-click press) → `{ spent: boolean, screen: { kind, pos } | null }`, doing in order exactly what `mousedown` button 2 does today: mods' `useItem`, open a block's screen, toggle a door, bucket; `{ t: 'eat' }` → `boolean` (the engine checks 1.4 s of holding since `{ t: 'eatStart' }`, food held, survival, hunger < 20); `{ t: 'pick', hit }`; `{ t: 'throw', all: boolean }`; `{ t: 'bucket', hit }` (scoop or pour, for `useHeld` in tests).
- `window.game.useHeld(hit)` keeps its current contract by calling `use`, then `place` when nothing was spent.

- [ ] **Step 1: Write the failing tests:** `use on a furnace opens it, not when sneaking`; `use on a door toggles and is spent`; `use with an empty bucket scoops and is spent; with nothing in reach is not spent`; `a mod's preventDefault stops the use`; `eat before 1.4 s is refused; after, hunger rises and a bowl is returned`; `hoe tills grass`; `seeds plant only on farmland`; `pick in creative fills the slot with 64`.
- [ ] **Step 2: Run** `node --test tests/unit/engine-use.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** by moving `fireUseItem`, `opensScreen`, `toggles`, `openBlock`, `useOn`, `plantsAt`, `placeableId`, `heldBucket`, `useBucket`, the eating part of `updateUse`, `pickBlock`, `throwItem` and `dropAtFeet`. `main.js` keeps the eat bar and placement cooldown and sends `eatStart`/`eat`/`place`.
- [ ] **Step 4: Run** the test and `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/buckets.mjs`, `farming.mjs`, `lava.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: right-click, buckets, eating`.

### Task 4: Movement on the client, survival in the engine

**Files:**
- Modify: `src/player.js`, `src/engine/engine.js`, `src/main.js`
- Test: `tests/unit/engine-player.test.mjs`, existing `tests/unit/climbing.test.mjs`

**Interfaces:**
- Produces: `Player.move(dt, input) -> { moved: number, landedFall: number }` (everything in today's `update` up to and including `onLand`), `Player.survive(dt, { moved, landedFall }) -> void` (from `invuln` to the end). `Player.update(dt, input)` stays as `survive(dt, move(dt, input))` so existing tests pass.
- Action `{ t: 'move', pos, vel, yaw, pitch, fly, sneaking, sprinting, onGround, moved, landedFall, dt }`. The engine copies the pose into `ps.body`, refuses a move whose horizontal speed is over 1.5 × the fastest allowed for the player's state (flying sprint 22, else 5.6, plus 3 for knockback) and answers with `{ pos }` to snap the client back; then runs `survive` with the reported `moved` and `landedFall`, the peaceful refill, the void check and trample.
- Death: the engine closes the player's screen (stowing grid and cursor as `ui.stow` does today), emits `DEATH`; `{ t: 'respawn' }` respawns at the spawn and emits `RESPAWN`.

- [ ] **Step 1: Write the failing tests:** `move then survive equals update` (same body, same inputs, 200 steps over a cliff: identical health, pos, hunger); `a too-fast move is snapped back`; `fall damage comes from the reported landedFall`; `dying with a grid stack drops it and emits DEATH with the cause`; `respawn puts the body at the spawn with full health`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the split and the engine side. The client keeps its own `Player` for prediction (camera, collision) and sends `move` every frame; it copies health, hunger, air and `dead` from `engine.players.get(LOCAL).body` for the HUD.
- [ ] **Step 4: Run** the tests, `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/edges.mjs`, `armor.mjs`, `lava.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: survival rules for reported movement`.

### Task 5: Screens and inventories in the engine

**Files:**
- Create: `src/engine/screens.js`
- Modify: `src/ui.js`, `src/main.js`
- Test: `tests/unit/engine-screens.test.mjs`

**Interfaces:**
- Slot refs become names: `{ area: 'inv' | 'armor' | 'grid' | 'table' | 'out' | 'tableOut' | 'block', i }` (`block` is the open chest or furnace's slot `i` as `chestSlots`/`furnaceSlots` order them).
- Actions: `{ t: 'screen.open', kind, pos }` → `boolean`; `{ t: 'screen.close' }`; `{ t: 'slot', ref, right, shift }` (one click, `clickSlot` or `quickMove` as today); `{ t: 'book', recipe: index into RECIPES, all }`; `{ t: 'creative.take', id, shift }`; `{ t: 'creative.trash' }`.
- `UI` reads `ps.inv`, `ps.cursor`, `ps.grid`, `ps.tableGrid` and the container through the view, and every mouse handler sends an action, then re-renders on `INVENTORY`. `UI.stow`, `returnAll`, `checkScreen` and `tickScreen` become engine-side (`screens.js`), with `checkScreen` run by `engine.tick` and closing with a `SCREEN { kind: null }` event.
- Crafting and smelting takes call mods' `craft` and `smelt` events and the tracker exactly where `ui.crafted`/`ui.smelted` do today.

- [ ] **Step 1: Write the failing tests:** `click picks up and puts down`; `right click splits`; `shift-click from inventory to chest`; `taking a crafting result fires craft once per take`; `recipe book fills the grid from the inventory`; `armor slot refuses a sword`; `a chest broken while open closes the screen and drops its items`; `walking out of reach closes a furnace screen`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the drawing code in `ui.js`; move the state changes out. `RecipeBook.craft` sends `book`.
- [ ] **Step 4: Run** the tests, `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/crafting.mjs`, `containers.mjs`, `storage.mjs`, `armor.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: screens and inventories`.

### Task 6: Achievements per player

**Files:**
- Create: `src/engine/achievements.js`
- Modify: `src/main.js`, `src/engine/engine.js`
- Test: `tests/unit/engine-achievements.test.mjs`

**Interfaces:**
- Produces: `track(engine, ps, type, data)`, `grant(engine, ps, id) -> boolean`, `placeChecks(engine, ps)` (today's `trackPlace`, run by `engine.tick` once a second per player), `armorCheck(engine, ps)` (today's `noteArmor` and `trackArmor`).
- The engine emits `ACHIEVEMENT { id }` for each unlock and asks its host to save soon (`engine.onSaveSoon`). The client shows the toast at once on the event, and writes the installation record (`noteEarned`) after the save succeeds, as `syncRecord` does today. The record stays a client concern.

- [ ] **Step 1: Write the failing tests:** `breaking a log earns the first achievement in survival only`; `achievements are per player` (two `PlayerState`s, one breaks a log, only that one earns it); `a mod grant in creative is refused`; `armorChanged reaches mods when the worn pieces change`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** by moving `track`, `unlocked`, `trackPlace`, `noteArmor`, `trackArmor`, `harvestKey`, and the `onHeld`/`onMobKilled` hooks.
- [ ] **Step 4: Run** the tests, `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/achievements.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: achievements per player`.

### Task 7: The engine's tick, for any number of players

**Files:**
- Modify: `src/engine/engine.js`, `src/entities.js`, `src/main.js`
- Test: `tests/unit/engine-tick.test.mjs`, existing `tests/unit/entities.test.mjs`

**Interfaces:**
- `engine.tick(dt)` does, in today's order: time of day, `world.tick`, `world.tickFurnaces`, screen checks, random ticks around **each** player's chunk (each chunk at most once per tick), entities, weather (at the first player's eye in step 1, since precipitation is drawn by the client), achievement place checks.
- `EntityManager(world, players /* () => Player[] */, sink)`: mobs chase and attack the nearest living survival player; spawning picks a random player each second; item pickup goes to the player who touches the item (`onPickup(player, id, count, dur)`); sounds go through the sink with a position.
- The client calls `engine.tick(dt)` exactly where `main.js` simulates today (`simulating`), so pausing still stops everything.

- [ ] **Step 1: Write the failing tests:** `random ticks reach chunks near each of two players`; `a chunk shared by two players ticks once`; `a mob targets the nearest survival player`; `an item is picked up by the player who touches it`; `no tick while paused` (client-side: a frame with `state === 'menu'` does not call `engine.tick`; covered in the smoke e2e by checking `timeOfDay` stays still with the menu open).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests, `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/smoke.mjs`, `farming.mjs`, `memory.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `engine: tick for every player`.

### Task 8: Mods connect to both halves

**Files:**
- Modify: `src/modding.js`, `src/main.js`
- Test: existing `tests/unit/modding.test.mjs`, `modding14.test.mjs`; e2e `modapi.mjs`, `modapi14.mjs`, `mods2.mjs`

**Interfaces:**
- `connectGame({ engine, playerId: LOCAL, client: { panel, tileColor, keysDown, sound, toast } })`. Every `api.world`, `api.player`, container, achievement and storage member calls the engine (for `api.player`, the `LOCAL` player's state); `api.ui.toast`/`sound` emit through the sink to that player; `panel`, `tileColor` and key presses stay client-side. Mod events (`emit`) are raised by the engine code moved in Tasks 2–6.
- The Review Focus overlap check: `api.world.placeBlock` uses `placeAs` with the engine's body of every player.

- [ ] **Step 1: Write the failing test** in `tests/unit/engine-mods.test.mjs`: `a mod placing into the player's cell is refused` and `api.player.give reaches the engine inventory and emits INVENTORY`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Run** `node tests/e2e/modapi.mjs`, `modapi14.mjs`, and with a Blockhaven-Mods checkout `BLOCKHAVEN_MODS=../Blockhaven-Mods/mods node tests/e2e/mods2.mjs` and `BLOCKHAVEN_MODS_REPO=../Blockhaven-Mods/repository node tests/e2e/mods.mjs`, one at a time. Expected: PASS.
- [ ] **Step 6: Commit** `engine: mods talk to the engine`.

### Task 9: main.js is only the client; the boundary is enforced

**Files:**
- Create: `src/client/actions.js`, `tests/unit/boundary.test.mjs`
- Modify: `src/main.js`, `CLAUDE.md`, `docs/handoff.md`

**Interfaces:**
- `boundary.test.mjs` reads `src/main.js`, `src/ui.js` and `src/client/*.js` and fails on any of: `.setBlock(`, `.slots[` followed by ` =`, `.armor[` followed by ` =`, `.health =`, `.hunger =`, `tracker.`, `world.data.` writes, `entities.spawnItem(`, `entities.hurtMob(`. Allowed reads are not flagged. (Patterns are a tripwire, not a parser; a deliberate exception gets a `// boundary: <why>` comment on the line, which the test skips.)
- `window.game` keeps today's members, delegating: `world`, `entities`, `weather` → engine's; `player` → the engine's `LOCAL` body (tests set its position; the client's predicted body follows the engine's position whenever the engine moved it); `inv` → `LOCAL` state's inventory; `breakBlock`, `placeBlock`, `useHeld`, `openBlock`, `pickBlock`, `lookHit`, `placeableId`, `spawnAt`, `placeAtSpawn`, `setTime`, `achievements` → engine actions or functions. Add `game.engine`.

- [ ] **Step 1: Write the failing boundary test.** Run `node --test tests/unit/boundary.test.mjs`. Expected: FAIL listing what is left in `main.js`.
- [ ] **Step 2: Move or route the remaining writes** until it passes.
- [ ] **Step 3: Run** `npm test`. Expected: PASS.
- [ ] **Step 4: Run every e2e file one at a time** (or `npm run test:e2e` in the background, see CLAUDE.md pitfalls). Expected: PASS, apart from pixel checks a machine with a black 3D view cannot make.
- [ ] **Step 5: Measure.** Run `node tests/e2e/smoke.mjs` and `workers.mjs` on `main` and on the branch on the same machine; compare the frame and chunk-work numbers they print. Expected: within 10%.
- [ ] **Step 6: Update docs.** `CLAUDE.md` Layout: add `src/engine/` (the rules; no DOM; change state only through `act`) and `src/client/`; Pitfalls: "client code must not write game state; `tests/unit/boundary.test.mjs` checks". `docs/handoff.md`: "Where things stand" gets multiplayer step 1 done on the branch; the design is in `docs/superpowers/specs/2026-12-12-multiplayer-design.md`.
- [ ] **Step 7: Commit** `client: main.js only draws and sends actions`.

---

## After this plan

Step 2 (network play) gets its own plan once this lands: the connection, a replica `view`, other players, chat, invites and identity, the ways in, Invite friends, the Multiplayer screen and the save folder.

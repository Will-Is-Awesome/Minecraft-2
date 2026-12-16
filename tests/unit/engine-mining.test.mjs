// Digging at real frame rates: the player's game (src/client/mining.js) against the engine's
// break-time check, with the engine's clock following the frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import * as rules from '../../src/engine/blocks-rules.js';
import { newMining, mineStep } from '../../src/client/mining.js';
import { B, BLOCKS } from '../../src/blocks.js';
import { I } from '../../src/items.js';

const Y = 193;
function setup() {
  let now = 100;
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'survival', clock: () => now });
  const ps = e.addPlayer(LOCAL, null);
  ps.inv.slots.fill(null);
  ps.body.pos = [8.5, Y, 8.5];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = Y; y < Y + 3; y++) e.world.setBlock(x, y, z, B.AIR);
  return { e, ps, advance: (s) => { now += s; } };
}
// Frames until the block at (8, Y, 6) breaks while held, at fps; Infinity if not within 2000.
function framesToBreak(fps, block, tool = null, onFrame = null) {
  const { e, ps, advance } = setup();
  if (tool) ps.inv.slots[0] = { id: tool, count: 1, dur: 500 };
  e.world.setBlock(8, Y, 6, block);
  const m = newMining();
  const dt = 1 / fps;
  for (let k = 1; k <= 2000; k++) {
    advance(dt);
    if (onFrame) onFrame(k, e, ps);
    const id = e.world.getBlock(8, Y, 6);
    if (id !== block) return k;
    const hit = { hit: [8, Y, 6], id, normal: [0, 0, 1] };
    mineStep(m, Math.min(0.05, dt), {
      hit, held: true, survival: true, hardness: BLOCKS[id].hardness,
      breakTime: () => rules.breakTime(ps, BLOCKS[id]),
      act: (a) => e.act(LOCAL, a), toHit: (b) => ({ x: b.hit[0], y: b.hit[1], z: b.hit[2], id: b.id, normal: b.normal, point: null, box: null }),
    });
  }
  return Infinity;
}
const soft = Object.keys(B).find((k) => BLOCKS[B[k]].hardness === 0 && k !== 'AIR');

for (const fps of [144, 60, 30, 20, 10]) {
  test(`a block that breaks at once breaks by hand at ${fps} fps`, () => {
    assert.ok(framesToBreak(fps, B[soft]) < 10, soft);
  });
}

test('dirt with a fast shovel breaks at 60 fps and at 20 fps', () => {
  const shovel = I.SHOVEL_EMBER ?? I.SHOVEL_IRON;
  assert.ok(framesToBreak(60, B.DIRT, shovel) < 60);
  assert.ok(framesToBreak(20, B.DIRT, shovel) < 30);
});

test('stone with a stone pickaxe takes about its break time', () => {
  const n = framesToBreak(60, B.STONE, I.PICK_STONE);
  const { ps } = setup();
  ps.inv.slots[0] = { id: I.PICK_STONE, count: 1, dur: 500 };
  const want = rules.breakTime(ps, BLOCKS[B.STONE]) * 60;
  assert.ok(n >= want - 2 && n <= want + 3, `${n} frames for ${want}`);
});

test('changing slot while digging does not start the dig over', () => {
  const plain = framesToBreak(60, B.DIRT);
  const switched = framesToBreak(60, B.DIRT, null, (k, e) => { if (k === 10) e.act(LOCAL, { t: 'select', slot: 3 }); });
  assert.ok(switched <= plain + 2, `${switched} frames against ${plain}`);
});

// The registry helpers: addBlock, addItem and the tile table. This file registers throwaway
// entries, so it runs on its own (node --test gives every file its own process).
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, T, BLOCKS, BLOCK_KEYS, VANILLA_HIGH, VANILLA_TILES, addBlock, defineBlock } from '../../src/blocks.js';
import { I, ITEMS, ADDED_ITEM_TILES, addItem } from '../../src/items.js';

test('tile indices in T are all different', () => {
  const seen = new Map();
  for (const [k, v] of Object.entries(T)) {
    assert.ok(!seen.has(v), `T.${k} and T.${seen.get(v)} are both ${v}`);
    seen.set(v, k);
  }
});

test('every visible block uses tiles within the game\'s range', () => {
  for (let id = 0; id < BLOCKS.length; id++) {
    const b = BLOCKS[id];
    if (b.shape === 'none' || b.mod) continue;
    for (const side of ['top', 'side', 'bottom']) {
      const t = b[side];
      assert.ok(Number.isInteger(t) && t >= VANILLA_TILES.first && t <= VANILLA_TILES.last, `${b.name} (${id}).${side} = ${t}`);
    }
  }
});

test('addBlock hands out the next ids in VANILLA_HIGH and records the key', () => {
  const highest = Math.max(...Object.values(B).filter((id) => id >= VANILLA_HIGH.first && id <= VANILLA_HIGH.last));
  const a = addBlock('TEST_BLOCK_A', defineBlock('Test A', T.STONE, T.STONE, T.STONE, { category: 'stone' }));
  const b = addBlock('TEST_BLOCK_B', defineBlock('Test B', T.DIRT, T.DIRT, T.DIRT, { category: 'natural' }));
  assert.equal(a, highest + 1);
  assert.equal(b, a + 1);
  assert.equal(B.TEST_BLOCK_A, a);
  assert.equal(BLOCK_KEYS[a], 'TEST_BLOCK_A');
  assert.equal(BLOCK_KEYS[b], 'TEST_BLOCK_B');
  assert.equal(BLOCKS[b].name, 'Test B');
  assert.throws(() => addBlock('TEST_BLOCK_A', defineBlock('Again', T.STONE)), /already exists/);
  assert.throws(() => addBlock('STONE', defineBlock('Stone again', T.STONE)), /already exists/);
  // A refused key takes no id.
  assert.equal(addBlock('TEST_BLOCK_C', defineBlock('Test C', T.STONE)), b + 1);
});

test('addItem hands out ids from 275 and sprite tiles from 768', () => {
  // The game's own added items come first (CLAY_BALL is the first, at 275 with sprite 768).
  assert.equal(I.CLAY_BALL, 275);
  assert.equal(ITEMS[I.CLAY_BALL].tile, ADDED_ITEM_TILES.first);
  const last = Math.max(...Object.values(I));
  const first = addItem('TEST_ITEM_A', 'Test Item A');
  assert.equal(first, last + 1);
  assert.equal(ITEMS[first].tile, ITEMS[last].tile + 1);
  assert.equal(ADDED_ITEM_TILES.first, 768);
  const tool = addItem('TEST_ITEM_B', 'Test Tool', { tool: { type: 'pickaxe', tier: 2, speed: 4, dur: 10, dmg: 2 } });
  assert.equal(tool, first + 1);
  assert.equal(ITEMS[tool].tile, ITEMS[first].tile + 1);
  assert.equal(ITEMS[tool].stack, 1);
  assert.equal(ITEMS[tool].category, 'tools');
  assert.equal(I.TEST_ITEM_B, tool);
  assert.throws(() => addItem('TEST_ITEM_A', 'Again'), /already exists/);
});

test('addItem takes no id or tile when the definition is refused', () => {
  const before = addItem('TEST_ITEM_C', 'Test Item C');
  assert.throws(() => addItem('TEST_ITEM_BAD', 'Bad', null));
  assert.throws(() => addItem('TEST_ITEM_BAD2', ''));
  assert.ok(!('TEST_ITEM_BAD' in I) && !('TEST_ITEM_BAD2' in I));
  const after = addItem('TEST_ITEM_D', 'Test Item D');
  assert.equal(after, before + 1);
  assert.equal(ITEMS[after].tile, ITEMS[before].tile + 1);
});

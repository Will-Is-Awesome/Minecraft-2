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

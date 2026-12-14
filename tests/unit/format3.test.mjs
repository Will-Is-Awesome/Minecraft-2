// The world in parts (format 3, multiplayer step 2): world info, one record per player, and the
// world's edits split into regions of 32 x 32 chunks, so a big shared world saves only what changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { split, join, regionOf } from '../../src/save/format3.js';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { B } from '../../src/blocks.js';
import { LIT } from '../../src/world.js';

const FLAT = { type: 'flat' };
function engineWithEdits() {
  const e = new Engine({ seed: 7, genSettings: FLAT, save: null, sink: () => {} });
  const ps = e.addPlayer(LOCAL, null);
  e.world.ensure(0, 0, LIT); e.world.ensure(40, 3, LIT);
  e.world.setBlock(3, 200, 3, B.STONE);
  e.world.setBlock(40 * 16 + 2, 200, 3 * 16 + 1, B.DIRT);
  ps.cursor = { id: B.DIRT, count: 2 };
  ps.tableGrid.cells[4] = { id: B.PLANKS, count: 1 };
  return { e, ps };
}

test('regions are 32 x 32 chunks', () => {
  assert.equal(regionOf('0,0'), '0,0');
  assert.equal(regionOf('31,-1'), '0,-1');
  assert.equal(regionOf('40,3'), '1,0');
  assert.equal(regionOf('-33,64'), '-2,2');
});

test('split then join gives back the same save', () => {
  const { e } = engineWithEdits();
  const save = JSON.parse(JSON.stringify(e.serialize()));
  const parts = split(save);
  assert.equal(parts.world.format, 3);
  assert.deepEqual(Object.keys(parts.regions).sort(), ['0,0', '1,0']);
  assert.ok(parts.players.host.cursor && parts.players.host.spill);
  assert.deepStrictEqual(join(JSON.parse(JSON.stringify(parts))), save);
});

test('saveParts writes only changed regions', () => {
  const { e } = engineWithEdits();
  let first;
  e.saveParts((p) => { first = p; });
  assert.deepEqual(Object.keys(first.regions).sort(), ['0,0', '1,0']);
  assert.deepEqual(Object.keys(e.serializeParts().regions), [], 'nothing changed since');
  e.world.setBlock(4, 200, 4, B.STONE);
  const third = e.serializeParts();
  assert.deepEqual(Object.keys(third.regions), ['0,0']);
  assert.equal(third.regions['0,0']['0,0'].length, 2, 'the whole chunk\'s edits');
  assert.deepEqual(Object.keys(e.serializeParts({ all: true }).regions).sort(), ['0,0', '1,0']);
});

test('a removed player\'s cursor and grid come back in their record', () => {
  const { e } = engineWithEdits();
  const ps = e.loadPlayer('sam', null);
  ps.inv.slots.fill(null);
  ps.cursor = { id: B.COBBLE, count: 3 };
  ps.grid.cells[0] = { id: B.PLANKS, count: 2 };
  const rec = e.removePlayer('sam');
  assert.equal(e.players.has('sam'), false);
  assert.equal(rec.cursor, undefined);
  const count = (id) => rec.inv.reduce((t, s) => t + (s && s.id === id ? s.count : 0), 0);
  assert.equal(count(B.COBBLE), 3);
  assert.equal(count(B.PLANKS), 2);
});

test('two players load and save separately', () => {
  const { e } = engineWithEdits();
  const sam = e.loadPlayer('sam', null);
  sam.inv.slots[0] = { id: B.COBBLE, count: 9 };
  sam.body.pos = [5.5, 201, 5.5];
  const parts = e.serializeParts({ all: true });
  assert.deepEqual(Object.keys(parts.players).sort(), ['host', 'sam']);
  const e2 = new Engine({ seed: 7, genSettings: FLAT, save: join(parts), sink: () => {} });
  e2.addPlayer(LOCAL, join(parts));
  const sam2 = e2.loadPlayer('sam', parts.players.sam);
  assert.deepEqual(sam2.inv.slots[0], { id: B.COBBLE, count: 9 });
  assert.deepEqual(sam2.body.pos, [5.5, 201, 5.5]);
});

test('a save that fails writes the same regions again next time', () => {
  const { e } = engineWithEdits();
  assert.throws(() => e.saveParts(() => { throw new Error('EBUSY'); }), /EBUSY/);
  let next;
  e.saveParts((p) => { next = p; });
  assert.deepEqual(Object.keys(next.regions).sort(), ['0,0', '1,0'], 'nothing lost after the failure');
  let after;
  e.saveParts((p) => { after = p; });
  assert.deepEqual(Object.keys(after.regions), [], 'and cleared once written');
});

test('the id table and mod data travel in world.json', () => {
  const save = { format: 2, seed: 1, spawn: [0, 0], mods: {}, ids: { blocks: { 'm:x': 200 }, items: {} }, modData: { m: { n: 3 } } };
  const parts = split(save);
  assert.deepEqual(parts.world.ids, save.ids);
  assert.deepEqual(parts.world.modData, save.modData);
  const back = join(parts);
  assert.deepEqual(back.ids, save.ids);
  assert.deepEqual(back.modData, save.modData);
});

// The server engine (multiplayer step 1): it holds the world and every player's state, loads them
// from a format 2 save and writes the same save back. It runs in Node: no page, no window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Engine, LOCAL } from '../../src/engine/engine.js';
import { B } from '../../src/blocks.js';
import { I } from '../../src/items.js';

const FLAT = { type: 'flat' };
const fresh = (opts = {}) => {
  const e = new Engine({ seed: 7, genSettings: FLAT, save: null, sink: () => {}, ...opts });
  e.addPlayer(LOCAL, null);
  return e;
};
const reload = (save, opts = {}) => {
  const e = new Engine({ seed: save.seed, genSettings: FLAT, save, sink: () => {}, ...opts });
  e.addPlayer(LOCAL, save);
  return e;
};

test('engine round-trips a save', () => {
  const save = fresh().serialize();
  // Give every field something that is not a default.
  save.mode = 'survival'; save.difficulty = 'hard'; save.selected = 4; save.time = 0.42;
  save.inv[0] = { id: B.STONE, count: 12 }; save.inv[5] = { id: I.COAL, count: 3 };
  save.seen = [...new Set([...save.seen, B.STONE, I.COAL])].sort((a, b) => a - b);
  save.grid = [{ id: B.DIRT, count: 2 }, null, null, null];
  save.player = { ...save.player, x: 3.5, y: 200, z: -4.25, yaw: 1, pitch: -0.5, health: 13, hunger: 9, saturation: 1, air: 7 };
  save.spawn = [10.5, -3.5];
  const back = reload(save).serialize();
  for (const k of Object.keys(save)) {
    if (k === 'seen') assert.deepEqual([...back.seen].sort((a, b) => a - b), save.seen, k);
    else assert.deepEqual(back[k], save[k], k);
  }
  assert.equal(back.format, 2);
});

test('cursor and spill go back into the inventory', () => {
  const save = fresh().serialize();
  save.inv = save.inv.map(() => null);
  save.cursor = { id: I.COAL, count: 5 };
  save.spill = [{ id: B.STONE, count: 3 }];
  const e = reload(save);
  const slots = e.players.get(LOCAL).inv.slots.filter(Boolean);
  assert.ok(slots.some((s) => s.id === I.COAL && s.count === 5));
  assert.ok(slots.some((s) => s.id === B.STONE && s.count === 3));
  const back = e.serialize();
  assert.equal(back.cursor, undefined);
  assert.equal(back.spill, undefined);
});

test('misplaced armor goes to the inventory', () => {
  const save = fresh().serialize();
  save.inv = save.inv.map(() => null);
  save.armor = [{ id: I.SWORD_STONE, count: 1, dur: 10 }, null, null, null];
  const ps = reload(save).players.get(LOCAL);
  assert.equal(ps.inv.armor[0], null);
  assert.ok(ps.inv.slots.some((s) => s && s.id === I.SWORD_STONE));
});

test('engine imports without a DOM', () => {
  const dir = new URL('../../src/engine/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(text, /\b(document|window|localStorage|requestAnimationFrame|performance)\b/, f);
  }
});

test('mode and difficulty change through actions', () => {
  const e = new Engine({ seed: 3, genSettings: { type: 'flat' }, mode: 'creative' });
  const ps = e.addPlayer(LOCAL, null);
  ps.body.fly = true;
  assert.equal(e.act(LOCAL, { t: 'mode', mode: 'survival' }), true);
  assert.equal(ps.mode, 'survival');
  assert.equal(ps.body.fly, false, 'no flying in Survival');
  assert.equal(e.act(LOCAL, { t: 'mode', mode: 'spectator' }), false);
  assert.equal(ps.mode, 'survival');
  assert.equal(e.act(LOCAL, { t: 'difficulty', difficulty: 'hard' }), true);
  assert.equal(e.difficulty, 'hard');
  assert.equal(e.act(LOCAL, { t: 'difficulty', difficulty: 'nightmare' }), false);
  assert.equal(e.difficulty, 'hard');
});

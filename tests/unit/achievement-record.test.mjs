// The achievements record for the whole installation (section 6, task 3): src/achievement-record.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../../src/achievement-record.js';
import { RECORD_KEY, readRecord, noteEarned } from '../../src/achievement-record.js';

function memoryStore(text = null) {
  const s = {
    text,
    writes: 0,
    read() { return s.text; },
    write(t) { s.writes++; s.text = t; },
  };
  return s;
}

test('the key and the exports', () => {
  assert.equal(RECORD_KEY, 'blockhaven-achievements-v1');
  assert.deepEqual(Object.keys(mod).sort(), ['RECORD_KEY', 'defaultStore', 'noteEarned', 'readRecord']);
});

test('an empty or damaged store reads as no achievements', () => {
  for (const t of [null, '', '{oops', '[]', '{"earned":[]}']) {
    assert.deepEqual(readRecord(memoryStore(t)), {}, String(t));
  }
  const mixed = '{"version":1,"earned":{"a":{"world":5,"at":1},"b":{"world":"W","at":"x"},"c":{"world":"W","at":7}}}';
  assert.deepEqual(readRecord(memoryStore(mixed)), { c: { world: 'W', at: 7 } });
  assert.deepEqual(readRecord(memoryStore('{"version":1,"earned":{"d":{"world":"W","at":-1},"e":null,"f":{"world":"W","at":1e400}}}')), {});
});

test('the stored text has the documented shape', () => {
  const s = memoryStore();
  noteEarned([{ id: 'first_timber', world: 'A', at: 100 }], s);
  assert.deepEqual(JSON.parse(s.text), { version: 1, earned: { first_timber: { world: 'A', at: 100 } } });
});

test('the first world and date are kept', () => {
  const s = memoryStore();
  const r1 = noteEarned([{ id: 'first_timber', world: 'A', at: 100 }], s);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.record, { first_timber: { world: 'A', at: 100 } });
  assert.equal(s.writes, 1);
  const r2 = noteEarned([{ id: 'first_timber', world: 'B', at: 200 }], s);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.record, { first_timber: { world: 'A', at: 100 } });
  assert.equal(s.writes, 1);
  assert.deepEqual(readRecord(s), { first_timber: { world: 'A', at: 100 } });
  // An earlier date replaces the stored one.
  const r3 = noteEarned([{ id: 'first_timber', world: 'C', at: 50 }], s);
  assert.deepEqual(r3.record, { first_timber: { world: 'C', at: 50 } });
  assert.equal(s.writes, 2);
  assert.deepEqual(readRecord(s), { first_timber: { world: 'C', at: 50 } });
});

test('nothing is ever removed', () => {
  const s = memoryStore();
  noteEarned([{ id: 'a', world: 'W', at: 1 }, { id: 'b', world: 'W', at: 2 }, { id: 'c', world: 'W', at: 3 }], s);
  const before = s.writes;
  assert.deepEqual(Object.keys(noteEarned([], s).record).sort(), ['a', 'b', 'c']);
  assert.equal(s.writes, before);
  noteEarned([{ id: 'd', world: 'X', at: 4 }], s);
  assert.deepEqual(Object.keys(readRecord(s)).sort(), ['a', 'b', 'c', 'd']);
});

test("two writers do not lose each other's entries", () => {
  const s = memoryStore();
  // Two game windows, each noting its own ids, interleaved through one store.
  noteEarned([{ id: 'one_a', world: 'One', at: 10 }], s);
  noteEarned([{ id: 'two_a', world: 'Two', at: 11 }], s);
  noteEarned([{ id: 'one_b', world: 'One', at: 12 }], s);
  noteEarned([{ id: 'two_b', world: 'Two', at: 13 }, { id: 'one_a', world: 'Two', at: 14 }], s);
  assert.deepEqual(readRecord(s), {
    one_a: { world: 'One', at: 10 },
    two_a: { world: 'Two', at: 11 },
    one_b: { world: 'One', at: 12 },
    two_b: { world: 'Two', at: 13 },
  });
});

test('a store that cannot be written', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const s = {
    text: '{"version":1,"earned":{"a":{"world":"W","at":1}}}',
    read() { return this.text; },
    write() { throw new Error('disk full'); },
  };
  let r;
  assert.doesNotThrow(() => { r = noteEarned([{ id: 'b', world: 'X', at: 2 }], s); });
  assert.equal(r.ok, false);
  assert.deepEqual(r.record, { a: { world: 'W', at: 1 }, b: { world: 'X', at: 2 } });
  r = noteEarned([{ id: 'c', world: 'X', at: 3 }], s);
  assert.equal(r.ok, false);
  assert.ok(warn.mock.callCount() <= 1, 'warned at most once per session');
  const broken = { read() { throw new Error('no'); }, write() {} };
  assert.deepEqual(readRecord(broken), {});
});

test('ids the game does not know are kept', () => {
  const s = memoryStore('{"version":1,"earned":{"gone_mod:thing":{"world":"Old","at":5}}}');
  assert.deepEqual(readRecord(s), { 'gone_mod:thing': { world: 'Old', at: 5 } });
  noteEarned([{ id: 'first_timber', world: 'New', at: 9 }], s);
  assert.deepEqual(readRecord(s), {
    'gone_mod:thing': { world: 'Old', at: 5 },
    first_timber: { world: 'New', at: 9 },
  });
});

test('a long world name is cut to 40 characters', () => {
  const long = 'W'.repeat(60);
  const s = memoryStore(JSON.stringify({ version: 1, earned: { a: { world: long, at: 1 } } }));
  assert.equal(readRecord(s).a.world, 'W'.repeat(40));
  const s2 = memoryStore();
  const r = noteEarned([{ id: 'b', world: long, at: 1 }], s2);
  assert.equal(r.record.b.world, 'W'.repeat(40));
  assert.equal(readRecord(s2).b.world, 'W'.repeat(40));
});

test('a store that cannot be read is not written over', (t) => {
  t.mock.method(console, 'warn', () => {});
  let writes = 0;
  const s = { read() { throw new Error('no'); }, write() { writes++; } };
  const r = noteEarned([{ id: 'a', world: 'W', at: 1 }], s);
  assert.equal(r.ok, false);
  assert.deepEqual(r.record, { a: { world: 'W', at: 1 } });
  assert.equal(writes, 0);
});

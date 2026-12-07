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

// Records have no prototype, so ids like 'constructor' are never found by accident.
function same(actual, expected, msg) {
  assert.equal(Object.getPrototypeOf(actual), null, 'a record has no prototype');
  assert.deepEqual({ ...actual }, expected, msg);
}

// A fresh copy of the module, with its own once-per-session warning flag.
let fresh = 0;
const freshModule = () => import(`../../src/achievement-record.js?fresh=${++fresh}`);

test('the key and the exports', () => {
  assert.equal(RECORD_KEY, 'blockhaven-achievements-v1');
  assert.deepEqual(Object.keys(mod).sort(), ['RECORD_KEY', 'defaultStore', 'noteEarned', 'readRecord']);
});

test('an empty or damaged store reads as no achievements', () => {
  for (const t of [null, '', '{oops', '[]', '{"earned":[]}']) {
    same(readRecord(memoryStore(t)), {}, String(t));
  }
  const mixed = '{"version":1,"earned":{"a":{"world":5,"at":1},"b":{"world":"W","at":"x"},"c":{"world":"W","at":7}}}';
  same(readRecord(memoryStore(mixed)), { c: { world: 'W', at: 7 } });
  same(readRecord(memoryStore('{"version":1,"earned":{"d":{"world":"W","at":-1},"e":null,"f":{"world":"W","at":1e400}}}')), {});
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
  same(r1.record, { first_timber: { world: 'A', at: 100 } });
  assert.equal(s.writes, 1);
  const r2 = noteEarned([{ id: 'first_timber', world: 'B', at: 200 }], s);
  assert.equal(r2.ok, true);
  same(r2.record, { first_timber: { world: 'A', at: 100 } });
  assert.equal(s.writes, 1);
  same(readRecord(s), { first_timber: { world: 'A', at: 100 } });
  // An earlier date replaces the stored one.
  const r3 = noteEarned([{ id: 'first_timber', world: 'C', at: 50 }], s);
  same(r3.record, { first_timber: { world: 'C', at: 50 } });
  assert.equal(s.writes, 2);
  same(readRecord(s), { first_timber: { world: 'C', at: 50 } });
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
  same(readRecord(s), {
    one_a: { world: 'One', at: 10 },
    two_a: { world: 'Two', at: 11 },
    one_b: { world: 'One', at: 12 },
    two_b: { world: 'Two', at: 13 },
  });
});

test('a store that cannot be written', async (t) => {
  const m = await freshModule();
  const warn = t.mock.method(console, 'warn', () => {});
  const s = {
    text: '{"version":1,"earned":{"a":{"world":"W","at":1}}}',
    read() { return this.text; },
    write() { throw new Error('disk full'); },
  };
  let r;
  assert.doesNotThrow(() => { r = m.noteEarned([{ id: 'b', world: 'X', at: 2 }], s); });
  assert.equal(r.ok, false);
  same(r.record, { a: { world: 'W', at: 1 }, b: { world: 'X', at: 2 } });
  assert.equal(warn.mock.callCount(), 1, 'the first failure warns');
  r = m.noteEarned([{ id: 'c', world: 'X', at: 3 }], s);
  assert.equal(r.ok, false);
  assert.equal(warn.mock.callCount(), 1, 'warned once per session');
  const broken = { read() { throw new Error('no'); }, write() {} };
  same(m.readRecord(broken), {});
  assert.equal(warn.mock.callCount(), 1, 'a failed read on its own does not warn');
});

test('ids the game does not know are kept', () => {
  const s = memoryStore('{"version":1,"earned":{"gone_mod:thing":{"world":"Old","at":5}}}');
  same(readRecord(s), { 'gone_mod:thing': { world: 'Old', at: 5 } });
  noteEarned([{ id: 'first_timber', world: 'New', at: 9 }], s);
  same(readRecord(s), {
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

test('a store that cannot be read is not written over', async (t) => {
  const m = await freshModule();
  const warn = t.mock.method(console, 'warn', () => {});
  let writes = 0;
  const s = { read() { throw new Error('EBUSY'); }, write() { writes++; } };
  const r = m.noteEarned([{ id: 'a', world: 'W', at: 1 }], s);
  assert.equal(r.ok, false);
  same(r.record, { a: { world: 'W', at: 1 } });
  assert.equal(writes, 0);
  assert.equal(warn.mock.callCount(), 1);
});

test('ids never earned are not found through the prototype', () => {
  const s = memoryStore('{"version":1,"earned":{"a":{"world":"W","at":1}}}');
  const rec = readRecord(s);
  for (const id of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) {
    assert.equal(rec[id], undefined, id);
    assert.equal(id in rec, false, id);
  }
  const r = noteEarned([{ id: 'b', world: 'W', at: 2 }], s);
  assert.equal(r.record.constructor, undefined);
  assert.equal(r.record.toString, undefined);
  same(readRecord(memoryStore(null)), {});
  // 'constructor' can still be earned like any other id.
  noteEarned([{ id: 'constructor', world: 'W', at: 3 }], s);
  assert.deepEqual(readRecord(s).constructor, { world: 'W', at: 3 });
});

test('a record of a newer version reads as no achievements', () => {
  same(readRecord(memoryStore('{"version":2,"earned":{"a":{"world":"W","at":1}}}')), {});
  same(readRecord(memoryStore('{"earned":{"a":{"world":"W","at":1}}}')), {});
});

// The browser's store: localStorage under RECORD_KEY. A value there that is not a record this
// code writes (not JSON, the wrong shape, a newer version) is kept under RECORD_KEY + '-bad'.
function fakeLocalStorage(t, initial = {}) {
  const map = new Map(Object.entries(initial));
  const ls = {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  t.after(() => {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  });
  return ls;
}

test('the browser store reads and writes localStorage', (t) => {
  const ls = fakeLocalStorage(t);
  const r = noteEarned([{ id: 'a', world: 'W', at: 1 }]);
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(ls.map.get(RECORD_KEY)), { version: 1, earned: { a: { world: 'W', at: 1 } } });
  same(readRecord(), { a: { world: 'W', at: 1 } });
  assert.equal(ls.map.has(`${RECORD_KEY}-bad`), false);
});

test('the browser store keeps a value it does not understand aside', (t) => {
  for (const old of ['{oops', '[]', '{"earned":[]}', '{"version":2,"earned":{"a":{"world":"W","at":1}}}']) {
    const ls = fakeLocalStorage(t, { [RECORD_KEY]: old });
    const r = noteEarned([{ id: 'b', world: 'X', at: 2 }]);
    assert.equal(r.ok, true, old);
    assert.equal(ls.map.get(`${RECORD_KEY}-bad`), old, old);
    assert.deepEqual(JSON.parse(ls.map.get(RECORD_KEY)), { version: 1, earned: { b: { world: 'X', at: 2 } } }, old);
  }
  // A good value is replaced with nothing kept aside.
  const ls = fakeLocalStorage(t, { [RECORD_KEY]: '{"version":1,"earned":{"a":{"world":"W","at":1}}}' });
  noteEarned([{ id: 'b', world: 'X', at: 2 }]);
  assert.equal(ls.map.has(`${RECORD_KEY}-bad`), false);
  same(readRecord(), { a: { world: 'W', at: 1 }, b: { world: 'X', at: 2 } });
});

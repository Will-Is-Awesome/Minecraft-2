// Settings (section 6, task 5): the Achievements key and how stored key bindings are cleaned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, KEY_ACTIONS, DEFAULT_KEYS, clean, keyLabel } from '../../src/settings.js';

const KEYS = SETTINGS.find((s) => s.key === 'keys');
const others = (out) => Object.fromEntries(Object.entries(out).filter(([a]) => a !== 'achievements' && a !== 'drop'));
const OLD = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sneak: 'ShiftLeft', sprint: 'ControlLeft',
  inventory: 'KeyE', drop: 'KeyQ', fly: 'KeyF', hideHud: 'F1', debug: 'F3' };

test('Achievements is a key action after inventory, on J', () => {
  const i = KEY_ACTIONS.findIndex(([a]) => a === 'inventory');
  assert.deepEqual(KEY_ACTIONS[i + 1], ['achievements', 'Achievements', 'KeyJ']);
  assert.equal(DEFAULT_KEYS.achievements, 'KeyJ');
});

test('clean keys: a missing action gets its default unless a stored action has that key', () => {
  assert.equal(clean(KEYS, {}).achievements, 'KeyJ');
  const clash = clean(KEYS, { drop: 'KeyJ' });
  assert.equal(clash.drop, 'KeyJ');
  assert.equal(clash.achievements, '');
  assert.equal(clean(KEYS, { achievements: 'KeyK' }).achievements, 'KeyK');
  // Every other default is unchanged.
  for (const v of [{}, { drop: 'KeyJ' }, { achievements: 'KeyK' }, null, 'junk']) {
    const { achievements, drop, ...rest } = DEFAULT_KEYS;
    assert.deepEqual(others(clean(KEYS, v)), rest);
  }
  assert.equal(clean(KEYS, {}).drop, 'KeyQ');
  // A full set of bindings stored before this key existed gets J.
  assert.deepEqual(clean(KEYS, OLD), { ...OLD, achievements: 'KeyJ', chat: 'KeyT', playerList: 'Tab' }); // chat and the player list came in 2.6
  // A deliberately unbound key stays unbound, and frees its default for nobody else.
  assert.equal(clean(KEYS, { achievements: '' }).achievements, '');
  assert.deepEqual(clean(KEYS, null), DEFAULT_KEYS);
});

test('an empty binding reads Not bound', () => {
  assert.equal(keyLabel(''), 'Not bound');
});

test('mod keys (mod API 1.4): stored bindings cleaned, defaults given unless taken', async () => {
  const { clean, assignModKeys, SETTINGS, DEFAULT_KEYS } = await import('../../src/settings.js');
  const s = SETTINGS.find((x) => x.key === 'modKeys');
  assert.deepEqual(clean(s, { 'm:a': 'KeyM', 'm:b': 5, 'm:c': 'x'.repeat(40) }), { 'm:a': 'KeyM', 'm:c': 'x'.repeat(32) });
  assert.deepEqual(clean(s, 'nope'), {});
  const list = [{ id: 'a:map', defaultKey: 'KeyM' }, { id: 'b:map', defaultKey: 'KeyM' }, { id: 'c:bag', defaultKey: 'KeyE' }, { id: 'd:none', defaultKey: '' }];
  assert.deepEqual(assignModKeys({}, list, DEFAULT_KEYS), { 'a:map': 'KeyM', 'b:map': '', 'c:bag': '', 'd:none': '' });
  // What the player chose stays, and its key counts as taken.
  assert.deepEqual(assignModKeys({ 'b:map': 'KeyM', 'old:gone': 'KeyK' }, list, DEFAULT_KEYS), { 'b:map': 'KeyM', 'a:map': '', 'c:bag': '', 'd:none': '', 'old:gone': 'KeyK' });
  // Keys the player can't bind (hotbar digits, Escape, F11), R (sprint) and the right-hand twin of a
  // bound modifier are never a mod's default.
  const odd = [{ id: 'e:7', defaultKey: 'Digit7' }, { id: 'e:esc', defaultKey: 'Escape' }, { id: 'e:r', defaultKey: 'KeyR' }, { id: 'e:shift', defaultKey: 'ShiftRight' }, { id: 'e:0', defaultKey: 'Digit0' }];
  assert.deepEqual(assignModKeys({}, odd, DEFAULT_KEYS), { 'e:7': '', 'e:esc': '', 'e:r': '', 'e:shift': '', 'e:0': 'Digit0' });
});

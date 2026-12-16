// A server's settings (multiplayer step 5): one cleaned object kept in server.json. Nothing read
// from a file is trusted: wrong types fall back to the default, numbers are kept inside limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, cleanSettings, RESTART_KEYS } from '../../src/server/settings.js';

test('nothing given is the defaults, which are how a server behaved before settings', () => {
  assert.deepEqual(cleanSettings({}), { ...DEFAULTS });
  assert.deepEqual(cleanSettings(null), { ...DEFAULTS });
  assert.deepEqual(cleanSettings('junk'), { ...DEFAULTS });
  assert.equal(DEFAULTS.maxPlayers, 10);
  assert.equal(DEFAULTS.viewDistance, 8);
  assert.equal(DEFAULTS.saveEvery, 30);
  assert.equal(DEFAULTS.inviteDays, 7);
  assert.equal(DEFAULTS.pvp, false);
  assert.equal(DEFAULTS.allowClientMods, false);
  assert.throws(() => { DEFAULTS.pvp = true; });
});

test('absurd values are clamped or dropped', () => {
  const s = cleanSettings({ maxPlayers: -1, viewDistance: 9999, name: 'x'.repeat(10000), pvp: 'yes', saveEvery: 0, port: 80, spawnProtection: 1e9, inviteDays: 0, welcome: 'w'.repeat(500), difficulty: 'nightmare', defaultMode: 'god', extra: 1 });
  assert.equal(s.maxPlayers, 1);
  assert.equal(s.viewDistance, 12);
  assert.equal(s.name.length, 40);
  assert.equal(s.pvp, false);
  assert.equal(s.saveEvery, 10);
  assert.equal(s.port, 1024);
  assert.equal(s.spawnProtection, 64);
  assert.equal(s.inviteDays, 1);
  assert.equal(s.welcome.length, 200);
  assert.equal(s.difficulty, null);
  assert.equal(s.defaultMode, null);
  assert.ok(!('extra' in s));
});

test('numbers that are not numbers fall back to the default', () => {
  const s = cleanSettings({ maxPlayers: 'many', port: NaN, viewDistance: null, saveEvery: Infinity, spawnProtection: '5' });
  assert.equal(s.maxPlayers, 10);
  assert.equal(s.port, 47474);
  assert.equal(s.viewDistance, 8);
  assert.equal(s.saveEvery, 30);
  assert.equal(s.spawnProtection, 0);
});

test('good values are kept, whole', () => {
  const s = cleanSettings({ name: '  The Den\u0007 ', welcome: 'Hi\nall', maxPlayers: 4.7, pvp: true, difficulty: 'hard', defaultMode: 'creative', mobSpawning: false, upnp: false, allowClientMods: true });
  assert.equal(s.name, 'The Den');
  assert.equal(s.welcome, 'Hi all');
  assert.equal(s.maxPlayers, 4);
  assert.equal(s.pvp, true);
  assert.equal(s.difficulty, 'hard');
  assert.equal(s.defaultMode, 'creative');
  assert.equal(s.mobSpawning, false);
  assert.equal(s.upnp, false);
  assert.equal(s.allowClientMods, true);
  assert.equal(cleanSettings({ name: '   ' }).name, null);
});

test('port, opening the port and the wifi announcement need a restart', () => {
  assert.deepEqual(RESTART_KEYS, ['port', 'upnp', 'announce']);
});

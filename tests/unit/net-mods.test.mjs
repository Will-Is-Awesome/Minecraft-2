// Mod API 2.0 on servers: a player joins only with the server's mods (src/net/mods.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { modsDiffer, refusal } from '../../src/net/mods.js';

const m = (id, version = '1.0.0', environment = 'both') => ({ id, name: id[0].toUpperCase() + id.slice(1), version, environment });

test('the same mods join', () => {
  assert.equal(modsDiffer([m('gears'), m('ore')], [m('ore'), m('gears')]), null);
  assert.equal(modsDiffer([], []), null);
});

test('a mod the player lacks, at another version, or extra', () => {
  assert.equal(modsDiffer([m('gears', '2.0.0')], []), 'It needs Gears 2.0.0');
  assert.equal(modsDiffer([m('gears', '2.0.0')], [m('gears', '2.0.1')]), 'It runs Gears 2.0.0; you have 2.0.1');
  assert.equal(modsDiffer([], [m('gears')]), 'It does not run Gears');
  assert.equal(refusal('It needs Gears 2.0.0'), 'This server runs different mods. It needs Gears 2.0.0.');
});

test('client mods: optional, extra only when the server allows them', () => {
  assert.equal(modsDiffer([m('map', '1.0.0', 'client')], []), null, 'a client mod of the server is not needed');
  assert.equal(modsDiffer([m('map', '1.0.0', 'client')], [m('map', '1.1.0', 'client')]), 'It runs Map 1.0.0; you have 1.1.0');
  assert.equal(modsDiffer([], [m('map', '1.0.0', 'client')]), 'It does not run Map');
  assert.equal(modsDiffer([], [m('map', '1.0.0', 'client')], { allowClientMods: true }), null);
  assert.equal(modsDiffer([], [m('gears')], { allowClientMods: true }), 'It does not run Gears');
});

test('server mods are not needed on the player', () => {
  assert.equal(modsDiffer([m('rules', '1.0.0', 'server')], []), null);
});

test('a malformed list is refused', () => {
  assert.equal(modsDiffer([], 'nope'), 'Your game sent a mod list the server cannot read');
  assert.equal(modsDiffer([], [{ id: 5 }]), 'Your game sent a mod list the server cannot read');
});

test('a mod that failed to load on the server is named with its reason', () => {
  const failed = [{ id: 'gears', name: 'Gears', error: 'gears: boom' }];
  assert.equal(modsDiffer([], [m('gears')], { failed }), 'Gears did not load on the server (gears: boom)');
  assert.equal(modsDiffer([m('ore')], [m('ore')], { failed }), null, 'a player without it still joins');
});

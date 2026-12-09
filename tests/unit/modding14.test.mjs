// Mod API 1.4: what it adds, and that a mod written for 1.3 or earlier sees no change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './modhelp.mjs';
import { writtenBefore14, emit } from '../../src/modding.js';

// A mod's source that hands its api out as globalThis.__api[id], then runs `body`.
const withApi = (id, body = '') => `export default function (api) { (globalThis.__api ||= {})[${JSON.stringify(id)}] = api; ${body} }`;
const NEW = { modApi: '^1.4.0' }, OLD = { modApi: '^1.3.0' };

test('which API a mod was written for (1.4)', () => {
  for (const modApi of [undefined, '^1.2.0', '^1.3.0', '1.3.9', '', 42]) {
    assert.equal(writtenBefore14(modApi === undefined ? {} : { modApi }), true, String(modApi));
  }
  for (const modApi of ['^1.4.0', '1.4.0', '>=1.4.0', '^1.5.0', '^2.0.0']) assert.equal(writtenBefore14({ modApi }), false, modApi);
});

test('the api says 1.4.0', async () => {
  const r = await loadMod('says14', withApi('says14'), NEW);
  assert.equal(r.ok, true, r.error);
  assert.equal(globalThis.__api.says14.apiVersion, '1.4.0');
});

test('scripted events skip mods written before 1.4', async () => {
  globalThis.__heard = [];
  const listen = (id) => withApi(id, `api.events.on('blockBroken', (p) => globalThis.__heard.push(['${id}', p.x]));`);
  assert.equal((await loadMod('ev_old', listen('ev_old'), OLD)).ok, true);
  assert.equal((await loadMod('ev_new', listen('ev_new'), NEW)).ok, true);
  emit('blockBroken', { x: 1, y: 2, z: 3, id: 1, by: 'someone' }, { scripted: true });
  assert.deepEqual(globalThis.__heard, [['ev_new', 1]]);
  globalThis.__heard = [];
  emit('blockBroken', { x: 2, y: 2, z: 3, id: 1, by: null });
  assert.deepEqual(globalThis.__heard.sort(), [['ev_new', 2], ['ev_old', 2]]);
});

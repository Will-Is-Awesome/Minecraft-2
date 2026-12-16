import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { readModsManifest } = require('../../desktop/launch-args.js');

// A temp folder with a manifest listing one mod; `modJson` is written to the mod's
// blockhaven.mod.json as given (a string), or not at all when undefined.
function manifestWith(modJson) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-launch-'));
  const modDir = path.join(dir, 'probe');
  fs.mkdirSync(modDir);
  if (modJson !== undefined) fs.writeFileSync(path.join(modDir, 'blockhaven.mod.json'), modJson);
  const file = path.join(dir, 'mods.json');
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, mods: [{ id: 'probe', name: 'Probe', version: '1.0.0', path: modDir, entrypoints: { main: 'main.js' } }] }));
  return { file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('each mod carries the modApi its blockhaven.mod.json declares', () => {
  const m = manifestWith(JSON.stringify({ id: 'probe', modApi: '^1.1.0' }));
  try {
    const { mods, errors } = readModsManifest(m.file);
    assert.deepEqual(errors, []);
    assert.equal(mods.length, 1);
    assert.equal(mods[0].modApi, '^1.1.0');
  } finally { m.cleanup(); }
});

for (const [label, json] of [
  ['no blockhaven.mod.json', undefined],
  ['a file that is not JSON', '{oops'],
  ['a modApi that is not a string', JSON.stringify({ id: 'probe', modApi: 5 })],
  ['a modApi of 65 characters', JSON.stringify({ id: 'probe', modApi: '^' + '1'.repeat(64) })],
]) {
  test(`modApi is null for ${label}, and the mod is still listed`, () => {
    const m = manifestWith(json);
    try {
      const { mods } = readModsManifest(m.file);
      assert.equal(mods.length, 1);
      assert.equal(mods[0].id, 'probe');
      assert.equal(mods[0].modApi, null);
    } finally { m.cleanup(); }
  });
}

test('each mod carries the environment its blockhaven.mod.json declares (both when absent or odd)', () => {
  for (const [env, want] of [['client', 'client'], ['server', 'server'], ['both', 'both'], [undefined, 'both'], ['phone', 'both']]) {
    const m = manifestWith(JSON.stringify({ id: 'probe', modApi: '^2.0.0', ...(env ? { environment: env } : {}) }));
    try {
      assert.equal(readModsManifest(m.file).mods[0].environment, want, String(env));
    } finally { m.cleanup(); }
  }
});

// The desktop app's identity and servers files (multiplayer step 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { identityPath, readSmall, writeSmall } = require('../../desktop/player-files.js');
const { parseLaunchArgs } = require('../../desktop/launch-args.js');

test('the identity is kept in the launcher\'s folder when the launcher names it, else in the game\'s', () => {
  assert.equal(identityPath('/l', '/g/data'), path.join('/l', 'identity.json'));
  assert.equal(identityPath(null, '/g/data'), path.join('/g/data', 'identity.json'));
  assert.equal(parseLaunchArgs(['--launcher-dir', '/x/launcher']).launcherDir, path.resolve('/x/launcher'));
  assert.equal(parseLaunchArgs([]).launcherDir, null);
});

test('a small file is written whole, only for this user, and read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-pf-'));
  const file = path.join(dir, 'sub', 'identity.json');
  assert.equal(readSmall(file), null);
  assert.equal(writeSmall(file, '{"a":1}'), null);
  assert.equal(readSmall(file), '{"a":1}');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(writeSmall(file, 'not json'), 'Not JSON');
  assert.equal(readSmall(file), '{"a":1}', 'a bad write leaves the file as it was');
  fs.rmSync(dir, { recursive: true });
});

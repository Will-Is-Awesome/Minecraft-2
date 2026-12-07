// The desktop app's achievements file (section 6, task 3): desktop/achievements-file.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FILE, MAX_BYTES, readAchievements, writeAchievements } = require('../../desktop/achievements-file.js');

const freshDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-ach-'));
const VALID = '{"version":1,"earned":{}}';

test('the names', () => {
  assert.equal(FILE, 'achievements.json');
  assert.equal(MAX_BYTES, 1048576);
});

test('read gives null for a missing file and the text for a written one', () => {
  const dir = freshDir();
  assert.equal(readAchievements(dir), null);
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(readAchievements(dir), VALID);
});

test('write makes the folder', () => {
  const dir = path.join(freshDir(), 'data', 'deeper');
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), VALID);
});

test('no .tmp file is left after a write', () => {
  const dir = freshDir();
  writeAchievements(dir, VALID);
  writeAchievements(dir, '{"version":1,"earned":{"a":{"world":"W","at":1}}}');
  assert.deepEqual(fs.readdirSync(dir).sort(), [FILE]);
});

test('a file that is not JSON is kept aside', () => {
  const dir = freshDir();
  fs.writeFileSync(path.join(dir, FILE), '{oops');
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(fs.readFileSync(path.join(dir, 'achievements.bad.json'), 'utf8'), '{oops');
  assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), VALID);
  // A second bad file replaces the older kept one.
  fs.writeFileSync(path.join(dir, FILE), 'nope');
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(fs.readFileSync(path.join(dir, 'achievements.bad.json'), 'utf8'), 'nope');
});

test('a valid file is replaced with no .bad file made', () => {
  const dir = freshDir();
  writeAchievements(dir, VALID);
  const next = '{"version":1,"earned":{"a":{"world":"W","at":1}}}';
  assert.equal(writeAchievements(dir, next), null);
  assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), next);
  assert.equal(fs.existsSync(path.join(dir, 'achievements.bad.json')), false);
});

test('bad input is refused', () => {
  const dir = freshDir();
  writeAchievements(dir, VALID);
  const n = writeAchievements(dir, 5);
  assert.equal(typeof n, 'string');
  const big = writeAchievements(dir, 'x'.repeat(MAX_BYTES + 1));
  assert.equal(typeof big, 'string');
  assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), VALID);
  assert.deepEqual(fs.readdirSync(dir).sort(), [FILE]);
  // A file over MAX_BYTES reads as null.
  fs.writeFileSync(path.join(dir, FILE), 'x'.repeat(MAX_BYTES + 1));
  assert.equal(readAchievements(dir), null);
});

test('a string over MAX_BYTES in bytes, though not in characters, is refused', () => {
  const dir = freshDir();
  assert.equal(typeof writeAchievements(dir, 'é'.repeat(MAX_BYTES / 2 + 1)), 'string');
  assert.equal(fs.existsSync(path.join(dir, FILE)), false);
});

// Fix round 1: an existing record is never silently replaced.
const BAD = 'achievements.bad.json';

test('a file of the wrong shape or a newer version is kept aside', () => {
  for (const old of ['[]', 'null', '5', '{"earned":[]}', '{"version":1}', '{"version":1,"earned":null}',
    '{"earned":{"a":{"world":"W","at":1}}}', '{"version":2,"earned":{"a":{"world":"W","at":1}}}',
    '{"version":"1","earned":{}}']) {
    const dir = freshDir();
    fs.writeFileSync(path.join(dir, FILE), old);
    assert.equal(writeAchievements(dir, VALID), null, old);
    assert.equal(fs.readFileSync(path.join(dir, BAD), 'utf8'), old, old);
    assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), VALID, old);
  }
});

test('an oversized file is kept aside', () => {
  const dir = freshDir();
  const big = `{"version":1,"earned":{},"pad":"${'x'.repeat(MAX_BYTES)}"}`;
  fs.writeFileSync(path.join(dir, FILE), big);
  assert.equal(readAchievements(dir), null);
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(fs.readFileSync(path.join(dir, BAD), 'utf8'), big);
  assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), VALID);
});

test('a file that exists but cannot be read is not written over', () => {
  const dir = freshDir();
  // A folder where the file should be: it exists, but reading it fails (EISDIR).
  fs.mkdirSync(path.join(dir, FILE));
  fs.writeFileSync(path.join(dir, FILE, 'inside'), 'kept');
  assert.equal(readAchievements(dir), null);
  const msg = writeAchievements(dir, VALID);
  assert.equal(typeof msg, 'string');
  assert.equal(fs.readFileSync(path.join(dir, FILE, 'inside'), 'utf8'), 'kept');
  assert.equal(fs.existsSync(path.join(dir, BAD)), false);
  assert.equal(fs.existsSync(path.join(dir, `${FILE}.tmp`)), false);
});

test('a record this code writes is replaced in place', () => {
  const dir = freshDir();
  fs.writeFileSync(path.join(dir, FILE), '{"version":1,"earned":{"a":{"world":"W","at":1}}}');
  assert.equal(writeAchievements(dir, VALID), null);
  assert.equal(fs.existsSync(path.join(dir, BAD)), false);
});

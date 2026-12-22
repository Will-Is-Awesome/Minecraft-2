// World folders (format 3 on disk): world.json, players/<id>.json, regions/r.<rx>.<rz>.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFolder, writeFolder, convertFile } from '../../src/server/folder.js';
import { split } from '../../src/save/format3.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-folder-'));
const save2 = {
  format: 2, seed: 5, spawn: [0.5, 0.5], mode: 'survival', difficulty: 'normal', inv: [null], selected: 0, time: 0.2,
  weather: { state: 'clear' }, seen: [], grid: [null, null, null, null], armor: [null, null, null, null],
  player: { x: 1, y: 200, z: 1, yaw: 0, pitch: 0, fly: false, health: 20, hunger: 20, saturation: 5, air: 10 },
  mods: { '0,0': [[5, 3]], '40,0': [[7, 2]] }, tiles: {}, growth: {}, achievements: {},
};

test('a folder round-trips parts', () => {
  const dir = path.join(tmp(), 'w');
  const parts = split(save2);
  writeFolder(dir, parts);
  assert.ok(fs.existsSync(path.join(dir, 'world.json')));
  assert.ok(fs.existsSync(path.join(dir, 'players', 'host.json')));
  assert.ok(fs.existsSync(path.join(dir, 'regions', 'r.1.0.json')));
  assert.deepStrictEqual(readFolder(dir), parts);
});

test('no folder reads as null', () => {
  assert.equal(readFolder(path.join(tmp(), 'none')), null);
});

test('converting a 2.5 file leaves it byte-identical', () => {
  const d = tmp();
  const file = path.join(d, 'w.json');
  const text = JSON.stringify(save2);
  fs.writeFileSync(file, text);
  const before = fs.statSync(file).mtimeMs;
  convertFile(file, path.join(d, 'w'));
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.equal(fs.statSync(file).mtimeMs, before);
  assert.deepStrictEqual(readFolder(path.join(d, 'w')), split(save2));
});

test('a write that dies between files leaves the last whole state', () => {
  const dir = path.join(tmp(), 'w');
  writeFolder(dir, split(save2));
  fs.writeFileSync(path.join(dir, 'world.json.tmp'), '{"broken');
  assert.deepStrictEqual(readFolder(dir), split(save2));
});

test('unchanged regions are not rewritten', async () => {
  const dir = path.join(tmp(), 'w');
  const parts = split(save2);
  writeFolder(dir, parts);
  const f = path.join(dir, 'regions', 'r.1.0.json');
  const before = fs.statSync(f).mtimeMs;
  await new Promise((r) => setTimeout(r, 30));
  writeFolder(dir, { ...parts, regions: { '0,0': parts.regions['0,0'] } });
  assert.equal(fs.statSync(f).mtimeMs, before);
  assert.deepEqual(Object.keys(readFolder(dir).regions).sort(), ['0,0', '1,0']);
});

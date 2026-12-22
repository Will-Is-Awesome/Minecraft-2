// The world tool (multiplayer step 5): bringing a single-player world to a server and taking a
// server's world back out. Neither ever changes what it reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { importWorld, exportWorld } from '../../src/server/worldtool.mjs';
import { readFolder, writeFolder, writeServerFile } from '../../src/server/folder.js';
import { start } from '../../src/server/main.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh-worldtool-'));
const TOOL = fileURLToPath(new URL('../../src/server/worldtool.mjs', import.meta.url));
const OLD = {
  format: 2, seed: 5, spawn: [0.5, 0.5], mode: 'survival', difficulty: 'hard', inv: [{ id: 3, count: 9 }], selected: 0, time: 0.2,
  mods: { '0,0': [[7, 2]], '40,-3': [[1, 5]] }, modData: { gears: { n: 1 } },
};
/** Every file under dir with its bytes, to see that a folder was not touched. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p).toString('base64'); } };
  if (fs.statSync(dir).isDirectory()) walk(dir); else out['.'] = fs.readFileSync(dir).toString('base64');
  return out;
}
function serverWorld() {
  const dir = path.join(tmp(), 'srv');
  writeFolder(dir, {
    world: { format: 3, seed: 9, spawn: [0.5, 0.5], gen: { type: 'flat' }, difficulty: 'easy', time: 0.4 },
    players: { host: { inv: [{ id: 1, count: 1 }], mode: 'creative' }, abc123: { inv: [{ id: 4, count: 44 }], mode: 'survival' }, def456: { inv: [{ id: 5, count: 5 }] } },
    regions: { '0,0': { '0,0': [[3, 4]] } },
  });
  writeServerFile(dir, { players: { abc123: { name: 'Sam', key: 'k1' }, def456: { name: 'Bo', key: 'k2' } }, invites: [], identity: { publicKey: 'p', privateKey: 'secret' }, settings: {} });
  return dir;
}

test('a 2.5 world file comes in as a folder a server opens, with its seed, edits and player', async () => {
  const d = tmp(), file = path.join(d, 'old.json'), to = path.join(d, 'world');
  fs.writeFileSync(file, JSON.stringify(OLD));
  const before = snapshot(file);
  const r = importWorld({ from: file, to });
  assert.deepEqual(r, { ok: true, name: 'old', seed: 5, players: 1, fromOldFile: true });
  assert.deepEqual(snapshot(file), before, 'the file is only read');
  const parts = readFolder(to);
  assert.equal(parts.world.seed, 5);
  assert.deepEqual(parts.regions['0,0']['0,0'], [[7, 2]]);
  assert.deepEqual(parts.players.host.inv, [{ id: 3, count: 9 }]);
  const server = await start({ world: to, port: 0, version: 't', onLog: () => {} });
  try {
    assert.equal(server.host.engine.seed, 5);
    assert.equal(server.host.engine.difficulty, 'hard');
    assert.deepEqual(server.host.engine.modData, { gears: { n: 1 } });
  } finally { await server.stop(); }
});

test('a world folder comes in as a copy, without another server\'s server.json or leftovers', () => {
  const from = serverWorld(), to = path.join(tmp(), 'copy');
  fs.writeFileSync(path.join(from, 'world.json.tmp'), 'half');
  const before = snapshot(from);
  const r = importWorld({ from, to });
  assert.deepEqual(r, { ok: true, name: 'srv', seed: 9, players: 3, fromOldFile: false });
  assert.deepEqual(snapshot(from), before);
  assert.deepEqual(Object.keys(snapshot(to)).sort(), ['players/abc123.json', 'players/def456.json', 'players/host.json', 'regions/r.0.0.json', 'world.json'].map((p) => p.split('/').join(path.sep)).sort());
});

test('a server\'s world goes out as a single-player world: the chosen player plays as themselves', () => {
  const from = serverWorld(), d = tmp();
  const before = snapshot(from);
  const byName = exportWorld({ from, to: path.join(d, 'a'), player: 'sam' });
  assert.deepEqual(byName, { ok: true, name: 'srv', seed: 9, players: 3, as: 'Sam' });
  const a = readFolder(path.join(d, 'a'));
  assert.deepEqual(a.players.host.inv, [{ id: 4, count: 44 }], 'Sam\'s things');
  assert.deepEqual(a.players.def456.inv, [{ id: 5, count: 5 }], 'everyone else\'s inventory is kept in the world');
  assert.ok(!fs.existsSync(path.join(d, 'a', 'server.json')), 'no keys or invites go out');
  assert.equal(exportWorld({ from, to: path.join(d, 'b'), player: 'def456' }).as, 'Bo');
  const host = exportWorld({ from, to: path.join(d, 'c') });
  assert.equal(host.as, null);
  assert.deepEqual(readFolder(path.join(d, 'c')).players.host.inv, [{ id: 1, count: 1 }]);
  assert.deepEqual(snapshot(from), before, 'the server\'s world is not touched');
});

test('what cannot be done is refused with a reason, and nothing is written', () => {
  const from = serverWorld(), d = tmp();
  const full = path.join(d, 'full');
  fs.mkdirSync(full);
  fs.writeFileSync(path.join(full, 'mine.txt'), 'x');
  assert.deepEqual(importWorld({ from, to: full }), { ok: false, error: 'That folder is not empty.' });
  assert.deepEqual(fs.readdirSync(full), ['mine.txt']);
  assert.deepEqual(exportWorld({ from, to: full }), { ok: false, error: 'That folder is not empty.' });
  assert.equal(importWorld({ from: path.join(d, 'nothing'), to: path.join(d, 'x') }).ok, false);
  assert.match(importWorld({ from: d, to: path.join(d, 'x') }).error, /no Blockhaven world/i);
  const junk = path.join(d, 'junk.json');
  fs.writeFileSync(junk, '{ not json');
  assert.match(importWorld({ from: junk, to: path.join(d, 'x') }).error, /not a Blockhaven world/i);
  fs.writeFileSync(junk, JSON.stringify({ hello: 1 }));
  assert.match(importWorld({ from: junk, to: path.join(d, 'x') }).error, /not a Blockhaven world/i);
  assert.match(exportWorld({ from, to: path.join(d, 'y'), player: 'Zed' }).error, /Nobody called Zed/);
  assert.match(importWorld({ from, to: path.join(from, 'inside') }).error, /inside/);
  assert.equal(importWorld({}).ok, false);
  assert.ok(!fs.existsSync(path.join(d, 'x')) && !fs.existsSync(path.join(d, 'y')));
  // An empty folder that exists is fine.
  fs.mkdirSync(path.join(d, 'empty'));
  assert.equal(importWorld({ from, to: path.join(d, 'empty') }).ok, true);
});

test('as a program it prints one line of JSON', () => {
  const from = serverWorld(), d = tmp();
  const out = execFileSync(process.execPath, [TOOL, 'export', '--from', from, '--to', path.join(d, 'out'), '--player', 'Sam'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), { ok: true, name: 'srv', seed: 9, players: 3, as: 'Sam' });
  let failed = null;
  try { execFileSync(process.execPath, [TOOL, 'import', '--from', from, '--to', path.join(d, 'out')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { failed = e; }
  assert.equal(failed.status, 1);
  assert.deepEqual(JSON.parse(failed.stdout), { ok: false, error: 'That folder is not empty.' });
  let usage = null;
  try { execFileSync(process.execPath, [TOOL, 'dance'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { usage = e; }
  assert.equal(JSON.parse(usage.stdout).ok, false);
});

// The boundary between the player's game and the rules (multiplayer step 1). The engine
// (src/engine/) runs without a window; the client (main.js, ui.js, src/client/) changes game state
// only through engine.act. These patterns are a tripwire, not a parser: a deliberate exception
// carries a `// boundary: <why>` comment on its line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const files = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)) : []);

const WRITES = [
  [/\.setBlock\(/, 'world.setBlock'],
  [/\.slots\[[^\]]*\]\s*=[^=]/, 'a write to inventory slots'],
  [/\.armor\[[^\]]*\]\s*=[^=]/, 'a write to armor slots'],
  [/\.health\s*=[^=]/, 'a write to health'],
  [/\.hunger\s*=[^=]/, 'a write to hunger'],
  [/\btracker\./, 'the achievement tracker'],
  [/world\.data\.\w+\s*\(/, 'a write to block data'],
  [/entities\.spawnItem\(/, 'entities.spawnItem'],
  [/entities\.hurtMob\(/, 'entities.hurtMob'],
];

test('client code changes game state only through the engine', () => {
  const found = [];
  for (const f of ['src/main.js', 'src/ui.js', ...files('src/client')]) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (/\/\/ boundary:/.test(line) || /^\s*(\/\/|\*)/.test(line)) return;
      for (const [re, what] of WRITES) if (re.test(line)) found.push(`${f}:${i + 1} ${what}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, []);
});

test('the engine uses no window', () => {
  const found = [];
  for (const f of files('src/engine')) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/\b(document|window|localStorage|requestAnimationFrame|performance)\b/.test(line.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, ''))) found.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, []);
});

test('the network and server code uses no window (it runs in Node)', () => {
  const found = [];
  for (const f of [...files('src/net'), ...files('src/server')]) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/\b(document|window|localStorage|requestAnimationFrame)\b/.test(line.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, ''))) found.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, []);
});

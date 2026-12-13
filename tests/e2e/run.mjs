// Runs every end-to-end test file, one at a time (several browsers at once run
// the container out of memory). Exits non-zero if any fails.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const skip = new Set(['lib.mjs', 'run.mjs', 'mods.mjs']);
// *.electron.mjs files drive the desktop app and are run by hand (under xvfb-run on Linux).
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && !f.endsWith('.electron.mjs') && !skip.has(f)).sort();
const failed = [];
for (const f of files) {
  console.log(`== ${f}`);
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit' });
  if (r.status !== 0) failed.push(f);
}
console.log(failed.length ? `FAILED: ${failed.join(', ')}` : `all ${files.length} e2e files passed`);
process.exit(failed.length ? 1 : 0);

// Turns the zips from `npm run build:*` into a version repository the Block Haven
// launcher can install from. Host the output folder on any static web server and
// point the launcher's "Version source" at <url>/version_manifest.json.
//
//   node desktop/launcher-release.mjs [--type release|snapshot|beta|alpha] [--changelog "..."]
//                                     [--merge <existing version_manifest.json path or URL>]
//
// Output: dist/launcher/{version_manifest.json, versions/<version>.json, packages/*.zip}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(dist, 'launcher');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const type = args.type || 'release';
if (!['release', 'snapshot', 'beta', 'alpha'].includes(type)) throw new Error(`Invalid --type ${type}`);

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const modApi = /MOD_API_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src', 'modding.js'), 'utf8'))?.[1] || null;

// Where the program sits inside each platform's zip (see desktop/build.mjs).
const EXECUTABLES = {
  'win32-x64': 'Blockhaven-win32-x64/Blockhaven.exe',
  'linux-x64': 'Blockhaven-linux-x64/blockhaven',
  'darwin-arm64': 'Blockhaven-darwin-arm64/Blockhaven.app/Contents/MacOS/Blockhaven',
  'darwin-x64': 'Blockhaven-darwin-x64/Blockhaven.app/Contents/MacOS/Blockhaven',
};

fs.mkdirSync(path.join(out, 'packages'), { recursive: true });
fs.mkdirSync(path.join(out, 'versions'), { recursive: true });

const packages = {};
const executable = {};
for (const [platform, exe] of Object.entries(EXECUTABLES)) {
  const zip = path.join(dist, `Blockhaven-${platform}.zip`);
  if (!fs.existsSync(zip)) continue;
  const name = `Blockhaven-${version}-${platform}.zip`;
  fs.copyFileSync(zip, path.join(out, 'packages', name));
  const buf = fs.readFileSync(zip);
  packages[platform] = { url: `../packages/${name}`, sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length };
  executable[platform] = exe;
}
if (!Object.keys(packages).length) throw new Error('No dist/Blockhaven-*.zip found. Run npm run build:all first.');

const releaseTime = new Date().toISOString();
const versionJson = { schemaVersion: 1, id: version, type, releaseTime, modApi, changelog: args.changelog || '', packages, launch: { executable } };
fs.writeFileSync(path.join(out, 'versions', `${version}.json`), JSON.stringify(versionJson, null, 2) + '\n');

let manifest = { schemaVersion: 1, latest: {}, versions: [] };
if (args.merge) {
  manifest = /^https?:/.test(args.merge) ? await (await fetch(args.merge)).json() : JSON.parse(fs.readFileSync(args.merge, 'utf8'));
}
manifest.versions = manifest.versions.filter((v) => v.id !== version);
manifest.versions.unshift({ id: version, type, releaseTime, url: `versions/${version}.json` });
manifest.versions.sort((a, b) => Date.parse(b.releaseTime) - Date.parse(a.releaseTime));
manifest.latest = manifest.latest || {};
if (type === 'release') manifest.latest.release = version;
if (type === 'release' || type === 'snapshot') manifest.latest.snapshot = version;
fs.writeFileSync(path.join(out, 'version_manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(`Launcher release ${version} (${type}, mod API ${modApi}) for ${Object.keys(packages).join(', ')} -> ${path.relative(root, out)}/`);

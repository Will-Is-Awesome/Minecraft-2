// Turns the zips from `npm run build:*` into game versions the Block Haven launcher
// can install. Two ways to use it:
//
// 1. Publish to this repository (what the launcher reads by default):
//
//      node desktop/launcher-release.mjs --publish [--type release|snapshot|beta|alpha] [--changelog "..."]
//                                        [--github owner/repo] [--tag v2.3.0]
//
//    Writes releases/versions/<version>.json and updates releases/version_manifest.json
//    (both committed), and stages the zips in dist/launcher/packages/ for upload to the
//    GitHub Release <tag>. The zips are too big for git, so the version files point at
//    the release's download links. A published version never changes: publishing it
//    again with different builds is refused, bump the version instead.
//    See releases/README.md.
//
// 2. A self-hosted folder (any static web server):
//
//      node desktop/launcher-release.mjs [--type ...] [--changelog "..."]
//                                        [--merge <existing version_manifest.json path or URL>]
//
//    Output: dist/launcher/{version_manifest.json, versions/<version>.json, packages/*.zip}
//
// Either way the version file also lists the game's own files as a small `app` package
// (Blockhaven-<version>-app.zip, just app.asar) plus the Electron `runtime` it runs on,
// with Electron's official download links and checksums. Launchers 0.5.0 and newer
// install that runtime once and share it between versions, so each new version is a
// few MB; older launchers keep using the full per-platform zips.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(dist, 'launcher');
const releasesDir = path.join(root, 'releases');

const FLAGS = new Set(['publish']);
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, '');
  if (FLAGS.has(key)) args[key] = true;
  else args[key] = process.argv[++i];
}

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const modApi = /MOD_API_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src', 'modding.js'), 'utf8'))?.[1] || null;
// The type comes from the version unless --type says otherwise: 2.4.0 is a release,
// 2.4.0-alpha.1 an alpha, 2.4.0-beta.1 a beta, and any other prerelease part
// (2.4.0-snapshot.1, 2.4.0-pre.1, 2.4.0-rc.1) a snapshot.
function typeFromVersion(v) {
  const pre = String(v).split('+')[0].split('-').slice(1).join('-').toLowerCase();
  if (!pre) return 'release';
  if (/(^|[.-])alpha([.-]|\d|$)/.test(pre)) return 'alpha';
  if (/(^|[.-])beta([.-]|\d|$)/.test(pre)) return 'beta';
  return 'snapshot';
}
const type = args.type || typeFromVersion(version);
if (!['release', 'snapshot', 'beta', 'alpha'].includes(type)) throw new Error(`Invalid --type ${type}`);

// Where the program sits inside each platform's zip (see desktop/build.mjs).
const EXECUTABLES = {
  'win32-x64': 'Blockhaven-win32-x64/Blockhaven.exe',
  'linux-x64': 'Blockhaven-linux-x64/blockhaven',
  'darwin-arm64': 'Blockhaven-darwin-arm64/Blockhaven.app/Contents/MacOS/Blockhaven',
  'darwin-x64': 'Blockhaven-darwin-x64/Blockhaven.app/Contents/MacOS/Blockhaven',
};

// Where each platform build keeps the game's own files (identical on every platform).
const APP_ASAR = {
  'win32-x64': 'Blockhaven-win32-x64/resources/app.asar',
  'linux-x64': 'Blockhaven-linux-x64/resources/app.asar',
  'darwin-arm64': 'Blockhaven-darwin-arm64/Blockhaven.app/Contents/Resources/app.asar',
  'darwin-x64': 'Blockhaven-darwin-x64/Blockhaven.app/Contents/Resources/app.asar',
};

// The program inside Electron's official zip for each platform.
const RUNTIME_EXECUTABLES = {
  'win32-x64': 'electron.exe',
  'linux-x64': 'electron',
  'darwin-arm64': 'Electron.app/Contents/MacOS/Electron',
  'darwin-x64': 'Electron.app/Contents/MacOS/Electron',
};

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Compare x.y.z[-pre] versions; good enough for picking the newest.
function compareSemver(a, b) {
  const parse = (v) => {
    const [core, pre] = String(v).split('-');
    return { nums: core.split('.').map((n) => Number(n) || 0), pre };
  };
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return (pa.nums[i] || 0) - (pb.nums[i] || 0);
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

function githubRepo() {
  if (args.github) return args.github;
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' }).trim();
  const m = /github\.com[/:]([^/]+\/[^/.]+)/.exec(url);
  if (!m) throw new Error(`Can't tell the GitHub repository from ${url}; pass --github owner/repo`);
  return m[1];
}

const tag = args.tag || `v${version}`;
const base = args.publish ? `https://github.com/${githubRepo()}/releases/download/${tag}/` : '../packages/';

fs.rmSync(path.join(out, 'packages'), { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'packages'), { recursive: true });

const packages = {};
const executable = {};
for (const [platform, exe] of Object.entries(EXECUTABLES)) {
  const zip = path.join(dist, `Blockhaven-${platform}.zip`);
  if (!fs.existsSync(zip)) continue;
  const name = `Blockhaven-${version}-${platform}.zip`;
  fs.copyFileSync(zip, path.join(out, 'packages', name));
  const buf = fs.readFileSync(zip);
  packages[platform] = { url: `${base}${name}`, sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length };
  executable[platform] = exe;
}
if (!Object.keys(packages).length) throw new Error('No dist/Blockhaven-*.zip found. Run npm run build:all first.');

// The app package: app.asar from the builds, which must all hold the same game files.
const asars = Object.keys(packages).map((p) => path.join(dist, APP_ASAR[p])).filter((f) => fs.existsSync(f));
if (!asars.length) throw new Error('No unpacked build found next to the zips (dist/Blockhaven-<platform>/). Run npm run build:all first.');
const asarHashes = new Set(asars.map((f) => sha256(fs.readFileSync(f))));
if (asarHashes.size > 1) throw new Error('The platform builds contain different game files (app.asar). Build them together with npm run build:all.');
const appName = `Blockhaven-${version}-app.zip`;
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-app-'));
  fs.copyFileSync(asars[0], path.join(tmp, 'app.asar'));
  execFileSync('zip', ['-qX', path.join(out, 'packages', appName), 'app.asar'], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
}
const appBuf = fs.readFileSync(path.join(out, 'packages', appName));
const app = { url: `${base}${appName}`, sha256: sha256(appBuf), size: appBuf.length, path: 'app.asar' };

// The runtime: the Electron release the builds were made with, from Electron's own downloads.
async function electronRuntime() {
  const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
  const dl = `https://github.com/electron/electron/releases/download/v${electronVersion}/`;
  const res = await fetch(`${dl}SHASUMS256.txt`);
  if (!res.ok) throw new Error(`Couldn't fetch Electron ${electronVersion}'s checksums (HTTP ${res.status})`);
  const sums = new Map((await res.text()).split('\n').map((l) => /^([a-f0-9]{64}) \*?(\S+)$/.exec(l.trim())).filter(Boolean).map((m) => [m[2], m[1]]));
  const runtimePackages = {};
  const runtimeExecutable = {};
  for (const platform of Object.keys(packages)) {
    const file = `electron-v${electronVersion}-${platform}.zip`;
    if (!sums.has(file)) throw new Error(`Electron ${electronVersion} has no ${file}`);
    runtimePackages[platform] = { url: `${dl}${file}`, sha256: sums.get(file) };
    // The size only drives the progress bar, so a failed lookup is fine.
    try {
      const head = await fetch(`${dl}${file}`, { method: 'HEAD' });
      const size = Number(head.headers.get('content-length'));
      if (head.ok && size) runtimePackages[platform].size = size;
    } catch { /* no size */ }
    runtimeExecutable[platform] = RUNTIME_EXECUTABLES[platform];
  }
  return { name: 'electron', version: electronVersion, packages: runtimePackages, executable: runtimeExecutable };
}

const versionDir = args.publish ? releasesDir : out;
const versionFile = path.join(versionDir, 'versions', `${version}.json`);
const manifestFile = path.join(versionDir, 'version_manifest.json');

let versionJson = null;
if (args.publish && fs.existsSync(versionFile)) {
  const old = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
  const same = JSON.stringify(Object.keys(old.packages).sort()) === JSON.stringify(Object.keys(packages).sort())
    && Object.entries(packages).every(([k, p]) => old.packages[k].sha256 === p.sha256);
  if (!same) {
    throw new Error(`Version ${version} is already published (releases/versions/${version}.json) with different builds. `
      + 'Published versions never change: bump the version in package.json to publish new builds.');
  }
  versionJson = old; // keep its release time, type and changelog
  console.log(`Version ${version} is already published with these builds; nothing changed.`);
} else {
  versionJson = { schemaVersion: 1, id: version, type, releaseTime: new Date().toISOString(), modApi, changelog: args.changelog || '', packages, launch: { executable }, runtime: await electronRuntime(), app };
  fs.mkdirSync(path.dirname(versionFile), { recursive: true });
  fs.writeFileSync(versionFile, JSON.stringify(versionJson, null, 2) + '\n');
}
const { type: publishedType, releaseTime } = versionJson;

let manifest = { schemaVersion: 1, latest: {}, versions: [] };
if (args.publish) {
  if (fs.existsSync(manifestFile)) manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
} else if (args.merge) {
  manifest = /^https?:/.test(args.merge) ? await (await fetch(args.merge)).json() : JSON.parse(fs.readFileSync(args.merge, 'utf8'));
}
manifest.versions = manifest.versions.filter((v) => v.id !== version);
manifest.versions.push({ id: version, type: publishedType, releaseTime, url: `versions/${version}.json` });
manifest.versions.sort((a, b) => Date.parse(b.releaseTime) - Date.parse(a.releaseTime) || compareSemver(b.id, a.id));
// "latest" only moves forward: publishing an older fix (2.2.1 after 2.3.0) doesn't replace it.
manifest.latest = manifest.latest || {};
const newer = (current) => !current || compareSemver(version, current) > 0;
if (publishedType === 'release' && newer(manifest.latest.release)) manifest.latest.release = version;
if ((publishedType === 'release' || publishedType === 'snapshot') && newer(manifest.latest.snapshot)) manifest.latest.snapshot = version;
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');

console.log(`Launcher release ${version} (${publishedType}, mod API ${modApi}) for ${Object.keys(packages).join(', ')} -> ${path.relative(root, versionDir)}/`);
if (args.publish) {
  console.log(`\nNext: upload the builds, then commit releases/ (in that order, so the launcher never lists a version it can't download):\n`
    + `  gh release create ${tag} dist/launcher/packages/* --title "Blockhaven ${version}"${publishedType === 'release' ? '' : ' --prerelease'}\n`
    + `  git add releases && git commit -m "Publish Blockhaven ${version}"`);
}

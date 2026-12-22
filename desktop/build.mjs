// Packages the game into standalone desktop apps under dist/, one zip per platform.
//   node desktop/build.mjs win32 x64
//   node desktop/build.mjs darwin arm64   (Apple Silicon; use x64 for Intel Macs)
//   node desktop/build.mjs linux x64
//   node desktop/build.mjs all
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const targets = process.argv[2] === 'all' || !process.argv[2]
  ? [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64']]
  : [[process.argv[2], process.argv[3] || 'x64']];

for (const [platform, arch] of targets) {
  const [outDir] = await packager({
    dir: root,
    out: dist,
    name: 'Blockhaven',
    executableName: platform === 'linux' ? 'blockhaven' : 'Blockhaven',
    platform,
    arch,
    overwrite: true,
    asar: true,
    prune: true,
    appBundleId: 'com.blockhaven.game',
    // The program file's icon: packager adds .icns for macOS and .ico for Windows.
    icon: path.join(root, 'desktop', 'icons', 'icon'),
    appCategoryType: 'public.app-category.games',
    win32metadata: { ProductName: 'Blockhaven', FileDescription: 'Blockhaven', CompanyName: 'Blockhaven' },
    // Working folders that are not part of the game (.superpowers, .claude) stay out of a build
    // made from a working tree that has them. Of node_modules only `ws` goes in (the server
    // process's WebSocket server).
    ignore: [/^\/node_modules\/(?!ws($|\/))/, /^\/\.superpowers($|\/)/, /^\/\.claude($|\/)/, /^\/dist($|\/)/, /^\/\.git($|\/)/, /^\/\.gitignore$/, /^\/\.github($|\/)/, /^\/releases($|\/)/, /^\/docs($|\/)/, /^\/tests($|\/)/, /^\/desktop\/build\.mjs$/],
  });
  if (!outDir) throw new Error(`Packaging failed for ${platform}-${arch}`);
  const zip = `${path.basename(outDir)}.zip`;
  // -y keeps symlinks intact, which macOS .app bundles rely on.
  execFileSync('zip', ['-qry', zip, path.basename(outDir)], { cwd: dist });
  console.log(`Built dist/${zip}`);
}

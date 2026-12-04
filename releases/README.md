# Game versions for the launcher

The Block Haven launcher lists and installs game versions from this folder. Its default **Version source** is:

```
https://raw.githubusercontent.com/Will-Is-Awesome/Minecraft-2/main/releases/version_manifest.json
```

- `version_manifest.json`: every published version, plus the latest release and snapshot.
- `versions/<version>.json`: one version's builds per platform (download link, SHA-256, size), the program to start, and the mod API it supports.

The builds themselves are attached to this repo's GitHub Releases (tag `v<version>`), because each is over GitHub's 100 MB file limit. The launcher checks every download against its SHA-256 before installing it.

The format is documented in the launcher's [docs/version-format.md](https://github.com/Will-Is-Awesome/Minecraft-2-Launcher/blob/main/docs/version-format.md).

## Publishing a version

**With GitHub Actions (normal way).** Bump `version` in `package.json`, commit, and push a matching tag:

```bash
git tag v2.4.0
git push origin v2.4.0
```

The **Desktop builds** workflow builds Windows, macOS and Linux, creates the release with the zips, then commits the updated version list to the default branch. A version with a prerelease part (`2.4.0-pre.1`) is published as a snapshot; players see it when **Show snapshots** is on.

**By hand.**

```bash
npm run build:all
node desktop/launcher-release.mjs --publish --changelog "What changed"
gh release create v2.4.0 dist/launcher/packages/* --title "Blockhaven 2.4.0"
git add releases && git commit -m "Publish Blockhaven 2.4.0"
```

Create the release before committing `releases/`, so the launcher never lists a version whose files aren't up yet. Options: `--type release|snapshot|beta|alpha`, `--tag`, `--github owner/repo`.

## Rules

- A published version never changes. Running `--publish` again with the same builds changes nothing; with different builds it stops and asks for a new version number. Builds aren't byte-for-byte reproducible, so any rebuild needs a version bump.
- "Latest release" only moves forward: publishing a fix for an older line (2.2.1 after 2.3.0) adds it to the list without replacing 2.3.0 as latest.
- Never delete a release whose version is still listed here; installations using it would no longer be able to download it.

## Hosting versions elsewhere

Without `--publish`, `node desktop/launcher-release.mjs` writes a self-contained folder to `dist/launcher/` (version list, version files and zips) that works from any static web server or a local folder. Point the launcher's **Version source** setting at its `version_manifest.json`.

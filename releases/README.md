# Game versions for the launcher

The Block Haven launcher lists and installs game versions from this folder. Its default **Version source** is:

```
https://raw.githubusercontent.com/Will-Is-Awesome/Minecraft-2/main/releases/version_manifest.json
```

- `version_manifest.json`: every published version, plus the latest release and snapshot.
- `versions/<version>.json`: one version's builds per platform (download link, SHA-256, size), the program to start, and the mod API it supports.

The builds themselves are attached to this repo's GitHub Releases (tag `v<version>`), because each is over GitHub's 100 MB file limit. The launcher checks every download against its SHA-256 before installing it.

Each version is published two ways:

- **Full builds**, one zip per platform (120–160 MB each, almost all of it Electron). Launchers older than 0.5.0 install these.
- **App package plus shared runtime**: `Blockhaven-<version>-app.zip` holds only the game's own files (`app.asar`, under 1 MB). The version file's `runtime` section names the Electron release the builds were made with, linking to Electron's official downloads with the checksums Electron publishes. Launchers 0.5.0 and newer download that runtime once, share it between game versions, and only fetch the app package for each new version.

`launcher-release.mjs` checks that every platform build contains the same `app.asar` before publishing.

The format is documented in the launcher's [docs/version-format.md](https://github.com/Will-Is-Awesome/Minecraft-2-Launcher/blob/main/docs/version-format.md).

## Publishing a version

**With GitHub Actions (normal way).** Bump `version` in `package.json` in a pull request and merge it. When `main` changes, the **Desktop builds** workflow checks whether that version is published yet (whether `releases/versions/<version>.json` exists). If it isn't, the workflow:

1. builds Windows, macOS and Linux;
2. creates the release, which also creates the `v<version>` tag on the merged commit, with the zips;
3. commits the updated version list to the default branch.

The merged pull request's title becomes the version's changelog (shown as "What's new" in the launcher) and the release notes, so give version-bump pull requests a title that says what changed. Merges that don't change the version stop after the check. Pushing a matching tag (`git push origin v2.4.0`) publishes the same way. The workflow's final commit pushes straight to the default branch, so it fails if that branch blocks direct pushes from GitHub Actions. The version number decides the type, and anything but a release is published as a GitHub pre-release:

| Version | Type | In the launcher |
| --- | --- | --- |
| `2.4.0` | release | Offered as an update; "Latest release" installations move to it |
| `2.4.0-snapshot.1`, `2.4.0-pre.1`, `2.4.0-rc.1` | snapshot | Versions → Snapshots; "Latest snapshot" installations move to it |
| `2.4.0-beta.1` | beta | Versions → Beta & Alpha |
| `2.4.0-alpha.1` | alpha | Versions → Beta & Alpha |

Only releases are offered as updates; players install the others themselves. Snapshots show in installation version lists when **Show snapshots** is on in the launcher's settings, betas and alphas when **Show beta and alpha versions** is on.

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

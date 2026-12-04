# Developing PromptJar

```
npm install              # if Electron's download is skipped: node node_modules/electron/install.js
npm start                # run from source
npm test                 # unit tests (store, blanks, links, page lookup, bookmarks, changelog, theme)
npm run test:desktop     # drives the real app with playwright-core (quiet: no window comes to the front)
npm run test:desktop -- gits backup   # only tests whose name contains one of the words
npm run visual           # screenshots of the main windows -> dist/visual/
npm run readme-shots     # the README screenshots -> docs/img/ (needs internet)
npm run installer-art    # installer pictures -> build/*.bmp
npm run dist:win         # installer + portable exe in release/
```

## How it fits together

- `electron/main.cjs` is the only part that touches the disk and the network. The page (`src/`) is sandboxed with no network access and talks to main through `electron/preload.cjs`.
- The library is one JSON file (`Documents\PromptJar\library.json`), written atomically with a `.bak` copy and daily snapshots (`electron/store.cjs`). Every safety copy is also made atomically (temp file, flush, rename).
- Opening the library: a missing file is rebuilt from the `.bak` or the newest daily snapshot (with a notice); a damaged one is set aside as `library.corrupt-*` first; a partly damaged one is kept as `library.repaired-*`. A safety copy that exists but can't be read right now stops the start (read-only) instead of starting fresh. Kept copies stop at 10 of each kind; leftover `*.tmp-*` files are removed at start.
- File format: `version` is the format number. A newer PromptJar may only **add** fields. Older copies keep every field and the newer number they don't know, so nothing is lost when an older copy saves the file.
- First-run tour (`TOUR` in `src/app.js`): shown once on a fresh install (no settings file), never after an update; Help > Take the tour and About replay it. The test runs set `PROMPTJAR_TEST_NO_TOUR=1` except in the tour tests.
- Test-only switches (`PROMPTJAR_GITHUB_API`, `PROMPTJAR_ALLOW_LOCAL_SITES`, `PROMPTJAR_BOOKMARKS_DIR`, `PROMPTJAR_TEST_NO_TOUR`, `PROMPTJAR_TEST_QUIET`, `PROMPTJAR_TEST_UPDATE`) work only from source (`electron/devonly.cjs`, and `quiet.cjs` / `updater.cjs` for the last two); the installed app ignores them. `PROMPTJAR_DATA_DIR` works in both (used to try a packaged build on a test folder).
- GitHub lookups use the public API with no sign-in (`electron/github.cjs`). Website details are read from the page's `<head>` only, never by running the site (`electron/siteinfo.cjs`). Links on this computer or the local network are refused.
- Website pictures are saved once into `site-images\` and shown through the read-only `pjimg://` scheme (`electron/siteimages.cjs`).
- Updates come from GitHub Releases through electron-updater (`electron/updater.cjs`). What's new after an update is read from `CHANGELOG.md`, which ships inside the app.
- Every message (About, updates, What's new) is drawn by the page in PromptJar's style, never as a Windows message box.

## Releasing

1. Add the version to `CHANGELOG.md` (at most 5 items, `Name: what it does for you`) and raise `version` in `package.json`.
2. Write `docs/RELEASE-NOTES-<version>.md`.
3. `npm test`, `npm run test:desktop`, then `npm run dist:win`.
4. `gh release create v<version> --notes-file docs/RELEASE-NOTES-<version>.md` with the installer, its `.blockmap`, the portable exe and `latest.yml`.

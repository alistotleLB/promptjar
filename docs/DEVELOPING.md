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
- The library is one JSON file (`Documents\PromptJar\library.json`), written atomically with a `.bak` copy and daily snapshots (`electron/store.cjs`).
- GitHub lookups use the public API with no sign-in (`electron/github.cjs`). Website details are read from the page's `<head>` only, never by running the site (`electron/siteinfo.cjs`). Links on this computer or the local network are refused.
- Website pictures are saved once into `site-images\` and shown through the read-only `pjimg://` scheme (`electron/siteimages.cjs`).
- Updates come from GitHub Releases through electron-updater (`electron/updater.cjs`). What's new after an update is read from `CHANGELOG.md`, which ships inside the app.
- Every message (About, updates, What's new) is drawn by the page in PromptJar's style, never as a Windows message box.

## Releasing

1. Add the version to `CHANGELOG.md` (at most 5 items, `Name: what it does for you`) and raise `version` in `package.json`.
2. Write `docs/RELEASE-NOTES-<version>.md`.
3. `npm test`, `npm run test:desktop`, then `npm run dist:win`.
4. `gh release create v<version> --notes-file docs/RELEASE-NOTES-<version>.md` with the installer, its `.blockmap`, the portable exe and `latest.yml`.

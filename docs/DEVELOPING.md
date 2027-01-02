# Developing PromptJar

```
npm install              # if Electron's download is skipped: node node_modules/electron/install.js
npm start                # run from source
npm test                 # unit tests (store, blanks, links, page lookup, bookmarks, changelog, theme)
npm run test:desktop     # drives the real app with playwright-core (its windows open behind all others, without taking focus)
npm run test:desktop -- --only "gits: paste a link"   # one desktop check: tests whose name contains these words
npm run test:desktop -- --only gits backup            # several words: tests whose name contains any of them
npm run visual           # screenshots of the main windows -> dist/visual/
npm run visual -- --only 13                           # one scene, by number or name
npm run visual -- some/folder --only 13               # the same, saved to another folder
npm run readme-shots     # the README screenshots -> docs/img/ (needs internet)
npm run installer-art    # installer pictures -> build/*.bmp
npm run dist:win         # installer + portable exe in release/
```

## What the test runs do and leave behind

- A word that matches no test, a screen that doesn't exist or `--only` with nothing after it is an error (exit code 1) and nothing runs. Each run prints how many checks or screens it ran.
- A desktop test also fails on any error the page throws, unless it asks for that one (`expectPageError`), and when it takes more than 5 minutes.
- Each run works in its own temp folder, `promptjar-desk-`, `promptjar-visual-` or `promptjar-shots-` followed by the run's process number (`test/launch.cjs`). It is removed however the run ends. If a run was killed before it could, the next run ends the `electron.exe` processes that name that folder and removes it. No other process or folder is touched.
- The computer's clipboard is never read or changed: the app and the page get a stand-in. Desktop tests also answer every website lookup that isn't for this computer from a local test site, so none of them needs the internet. `npm run readme-shots` does go online.

## How it fits together

- `electron/main.cjs` is the only part that touches the disk and the network. The page (`src/`) is sandboxed with no network access and talks to main through `electron/preload.cjs`.
- The library is one JSON file (`Documents\PromptJar\library.json`), written atomically with a `.bak` copy and daily snapshots (`electron/store.cjs`). Every safety copy is also made atomically (temp file, flush, rename).
- Opening the library: a missing file is rebuilt from the `.bak` or the newest daily snapshot (with a notice); a damaged one is set aside as `library.corrupt-*` first; a partly damaged one is kept as `library.repaired-*`. A safety copy that exists but can't be read right now stops the start (read-only) instead of starting fresh. Kept copies stop at 10 of each kind; leftover `*.tmp-*` files are removed at start.
- File format: `version` is the format number. A newer PromptJar may only **add** fields. Older copies keep every field and the newer number they don't know, so nothing is lost when an older copy saves the file.
- Changed somewhere else (OneDrive, another PC): `electron/store.cjs` compares the file's contents with what it last read or wrote, right before each write, and refuses with `CHANGED`. The page then asks which version to keep; the other one becomes `library.this-version-…` or `library.other-version-…`. Until the choice is made, what is on screen is held in `unsaved-version-<start>.json` in the app's own data folder (not synced), and the next start puts it in the PromptJar folder and says so.
- Anything that swaps the library on screen (a restore, the other version) goes through `withoutSaves` in `src/app.js`, so a late save of the old library can't land on top of the new one.
- Restore ("Check or restore" in the Data menu, `restore` in `src/app.js`): a "please wait" window without buttons blocks the page while the backup is read and while the library is replaced (`whileWaiting`), and closing PromptJar waits for it. A backup's `siteImages` are never kept in `library.json`.
- Before the question whether to replace the library, `showBackup` lists what is in the backup (`#checkOverlay`). It says "can be read" only when nothing was dropped or shortened; otherwise it names the damage. Rows are drawn while scrolling, and the texts of a jar when it is opened.
- Side panel: `showJar` closes it when the jar that opens doesn't hold its item, and `showSaved` puts a newly saved item in an open panel. What was typed in the blanks of a prompt is then kept until that prompt is opened again (`keptBlanks`, in memory only).
- A new item starts in the jar that is open, else in the one last saved to (`startJar`, kept per section in the page's `localStorage` as `pj.lastJar`), else in the first.
- Words in [square brackets] are only offered as blanks (`bracketsOf` in `src/blanks.js` says which ones are left alone). Above 300 lines the text is set directly with a Ctrl+Z step of its own, because Chromium's `insertText` takes minutes for 10,000 lines.
- First-run tour (`TOUR` in `src/app.js`): shown once on a fresh install (no settings file), never after an update; Help > Take the tour and About replay it. The test runs set `PROMPTJAR_TEST_NO_TOUR=1` except in the tour tests.
- Test windows are real, visible and full size, but open behind every other window without taking focus (`PROMPTJAR_TEST_BEHIND=1`, set by `test/desktop.cjs`, `test/visual.cjs` and `scripts/readme-shots.cjs`; `electron/quiet.cjs`). They are lowered by `~/.claude/bin/send-to-back.ps1`; without it they stay see-through. `PROMPTJAR_TEST_QUIET=1`, set by hand, hides them instead. Any new `show()` or `focus()` in `electron/` goes through `quiet`.
- Test-only switches (`PROMPTJAR_GITHUB_API`, `PROMPTJAR_ALLOW_LOCAL_SITES`, `PROMPTJAR_BOOKMARKS_DIR`, `PROMPTJAR_TEST_NO_TOUR`, `PROMPTJAR_TEST_BEHIND`, `PROMPTJAR_TEST_QUIET`, `PROMPTJAR_TEST_UPDATE`) work only from source (`electron/devonly.cjs`, and `quiet.cjs` / `updater.cjs` for the last three); the installed app ignores them. `PROMPTJAR_DATA_DIR` works in both (used to try a packaged build on a test folder).
- GitHub lookups use the public API with no sign-in (`electron/github.cjs`). Website details are read from the page's `<head>` only, never by running the site (`electron/siteinfo.cjs`). Links on this computer or the local network are refused.
- Website pictures are saved once into `site-images\` and shown through the read-only `pjimg://` scheme (`electron/siteimages.cjs`).
- Updates come from GitHub Releases through electron-updater (`electron/updater.cjs`). A downloaded update is installed by PromptJar itself when its last window closes (`installRequested` / `install`, called from `window-all-closed`), never by electron-updater's `autoInstallOnAppQuit`: that is armed only at the moment a download finishes.
- What's new (`electron/changelog.cjs`) always covers every version after the user's own, newest first: a heading per version, at most 5 items each, and "General performance and stability improvements." once at the end (a version with nothing else gets no heading).
  - After updating, and from About and Help: read from the `CHANGELOG.md` inside the app. The version the user came from is kept as `updatedFrom` in `promptjar-settings.json` until the next update. A settings file without `lastVersion` counts as 0.3.0; a damaged one shows only the current version. Never on a fresh install.
  - Before updating (the portable copy too): read from the `CHANGELOG.md` of the new version's tag on GitHub (`raw.githubusercontent.com`, 8 s at most, starts together with the download). If it can't be read or doesn't list the new version: that version's release notes, then a link to GitHub.
  - Tests never go online: `PROMPTJAR_TEST_UPDATE` takes `changelog` (the file's text) and `changelogDelay`.
- Every message (About, updates, What's new) is drawn by the page in PromptJar's style, never as a Windows message box.

## Releasing

1. Add the version to `CHANGELOG.md` (at most 5 items, `Name: what it does for you`) and raise `version` in `package.json`. The tag must include that entry: installed copies read `CHANGELOG.md` from it before updating.
2. Write `docs/RELEASE-NOTES-<version>.md`.
3. `npm test`, `npm run test:desktop`, then `npm run dist:win`.
4. Copy the installer to the fixed name that the README's download button asks for (PowerShell): `Copy-Item release\PromptJar-Setup-<version>.exe release\PromptJar-Setup.exe`. Without this file the button stops working.
5. Publish with all five files:
   `gh release create v<version> --notes-file docs/RELEASE-NOTES-<version>.md release/PromptJar-Setup-<version>.exe release/PromptJar-Setup-<version>.exe.blockmap release/PromptJar-Setup.exe release/PromptJar-<version>-portable.exe release/latest.yml`
6. Check that <https://github.com/alistotleLB/promptjar/releases/latest/download/PromptJar-Setup.exe> downloads the new version.

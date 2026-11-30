# PromptJar (prompt library app)
Owner: Ali. Started 2026-11-26.
Read this before doing anything. Claude updates it at the end of every session.
Repo: https://github.com/alistotleLB/promptjar (PRIVATE)

## One sentence
A pretty, easy-to-use desktop library for prompts, GitHub repos and websites, kept in colored "jars", copied or opened in one click.

## Current state            (rewritten every session, 15 lines max)
Works:   PromptJar 0.4.0 (2026-11-30): 17 design fixes, dark mode, branded About/update windows, plus release prep:
         updates download in the background then offer "Restart to update" / "See what's new"; About shows version,
         a live update line, What's new, Check for updates, licences and copyright; What's new after updating comes
         from CHANGELOG.md (shipped in the app); branded assisted installer (cream/navy art, no "for me/all users" page,
         "Open PromptJar" at the end); dialogs never fall back to Windows message boxes.
Builds:  0.4.0 RELEASED 2026-11-30 (https://github.com/alistotleLB/promptjar/releases/tag/v0.4.0). Repo made PUBLIC (Ali, 2026-11-30). Feed checked: latest.yml matches.
Code:    main = ui-audit-fixes (fast-forwarded), tag v0.4.0.
Tests:   npm test 72/72, test:desktop 46/46 (2026-11-30). No test window came to the front (polled every 200 ms).
         npm run visual: 8 screenshots checked (About light/dark/licences, update ready, What's new before/after, small window).
Broken:  nothing known. Installer pages not looked at by a person yet (only compiled).
Not yet tried by Ali: C5 (design fixes), C6 (About/update windows), C7 (dark mode), C8 (0.4.0 installer).
Waiting on Ali: C8 (install 0.4.0 from the release page).
Next:    Ali runs C8. Not checked: an older installed copy being offered 0.4.0 (0.3.0 could not see the private repo).

## Ali's goals              (his exact words, dated; never reworded)
"I want to create a prompt library app. give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." - Ali, 2026-11-26
"Let's do option A .. but with a more playful design .. something like this .." (with a screenshot of a cream/orange "promptjar" page with pastel jar tiles) - Ali, 2026-11-26
"Everything works great! Yes, a desktop app. Let's also publish it on my github as a new repo" - Ali, 2026-11-26
"let's keep it private for now" - Ali, 2026-11-26
"I want to add a Gits section. Basically a library of Git repositories. When adding a git, I want to be able to add it to a category, just like the prompts. I want the entry to allow me to paste a Github repo link, and then it automatically populates a title and a brief description." - Ali, 2026-11-28
"I want to use it for public repos .. to create a library for my future reference. For your idea suggestions, implement: 1, 2, 3, 5" - Ali, 2026-11-28
"build it .. also, amek sure that the search bar is universal." - Ali, 2026-11-28
"I want to add a websites section. Basically a library of website  URLs. When adding a link, I want to be able to add it to a category, just like the prompts/gits. I want the entry to allow me to paste a link, and then it automatically populates a title and a brief description." - Ali, 2026-11-28
"Also, change the "Add prompt" and "add git" buttons into one universal Add button. Inside it, it gives me the different item options "Prompt, Git, Website"" - Ali, 2026-11-28
"1, 2, 3, 4, 5, 7" / "I agree with your picks." / "Build it" - Ali, 2026-11-28
"Audit the UI design of this project and recommend changes." / "Apply all 17" - Ali, 2026-11-30
"Please revamp the About, and check for updates windows to fit the branding for the app. The same with any of fashioned popups .. Also, when a new update is available, give the user a What's New list." - Ali, 2026-11-30
"Let's create a dark mode for the app." / "I'd like the app to have a manual switch, as well as an option to follow windows." / "go with A" - Ali, 2026-11-30
Claude's reading: Option A = folders (jars) in a sidebar, prompt cards on the right, in the screenshot's style.

## What matters most
Never lose prompts. Then: looks pretty and playful, and finding + copying a prompt is fast and obvious.

## Scope
In: jars, prompt cards, search, favorites, recently used, one-click copy, {blanks}, add/edit/delete, backup/restore, updates.
    Gits: public GitHub repos with auto-filled details, git jars, My note, open/copy link/copy clone, favorites, recent.
Out (for now): accounts, sharing, sync, AI features, phone version. Gits: private repos, GitHub sign-in, status tags,
    refresh button, README preview (ideas 4, 6, 7 not picked), sites other than GitHub.
    Websites: dead-link check (idea 6 not picked), sites needing a login, Firefox bookmarks, exporting to browsers.

## Decisions and why
- Layout: Option A (sidebar of jars + card grid). Why: Ali picked it.
- Style follows Ali's screenshot (cream, navy ink, orange accent, pastel jars). Buttons use darker orange #C8481F. Why: white on #F2683C is 3.1:1, too faint (review).
- Electron, not Tauri. Why: Ali chose it 2026-11-26 after a full comparison; reuses ShotRef's tested shell, updater and test runner; same as ShotRef. Tauri's wins (smaller download, phone app) not needed now. Only the saving part would need rewriting to switch.
- Data in one JSON file in Documents\PromptJar, written only by the main process. Safety: atomic write + fsync, .bak, daily snapshots (14 days), before-restore copy, damaged file kept aside, unreadable file never written over. Why: "never lose prompts".
- {blanks} are 1-40 chars, no space at either end, one line. Why: so code/JSON braces aren't treated as blanks.
- Fonts bundled (Bricolage Grotesque, Figtree, OFL). Why: the page has no network.
- Gits live in the same library.json (repoJars, repos). Why: backup, restore, daily copies and damaged-file handling cover them with no new code.
- Gits have their own jars (starters: AI tools, Video, Apps and code). Why: Claude's call, prompts and repos sort differently; Ali didn't object.
- GitHub lookup runs in the main process with Node's fetch to api.github.com only (no sign-in, 60 lookups/hour). Page stays offline. PROMPTJAR_GITHUB_API points it at a fake server in tests.
- Lookup fills title/description only while those boxes are empty or still hold the last auto text. Why: never overwrite what Ali typed.
- The same repo can't be saved twice (case-insensitive owner/repo); the form offers to open the existing one.
- Universal search: any text in the search box searches all prompts and all gits, grouped Prompts/Gits (current section first). Clicking a view, jar or section clears the search. Why: Ali's N-010; clearing so a click visibly does something (Claude's call).
- Websites (0.3.0) in the same library.json (siteJars, sites); own starter jars Tools / Inspiration / Learning (Claude's call).
- Website details read from the page's <head> in main (no hidden browser, no site code run). Lookups refuse this computer and the local network, checked after DNS and on every redirect. PROMPTJAR_ALLOW_LOCAL_SITES=1 is for tests only.
- Website pictures saved once into Documents\PromptJar\site-images (icon 64 px PNG, preview 480 px JPEG), shown through a read-only pjimg:// scheme. Never inside library.json (it is rewritten on every save and copied daily). Why: Ali agreed to "save a copy on your PC".
- Unused pictures go to site-images\unused and are deleted after 30 days, so older copies of the library keep theirs for a month (Claude's call).
- Backups carry the pictures (base64); restore limit 500 MB; restore only adds pictures, after "Replace library" (Claude's call).
- Saved link = what Ali pasted, with https:// added and tracking bits (utm_, fbclid, gclid) removed. Duplicates are spotted with a looser key (no www, no trailing slash). A redirect target is not saved (could be a login page). (Claude's call.)
- One Add button with a menu Prompt / Git / Website (keys 1/2/3, Ctrl+N). A link on the clipboard is offered on top as "Save copied link" instead of jumping straight to the form, so it never gets in the way of adding a prompt (Claude's call, changed from the idea as worded). Only clipboard text starting with http(s):// or www. counts.
- Bookmark import reads Chrome/Edge bookmark files directly (read-only), folders become jars, details fill in one site about every second; sites waiting carry needsInfo so it resumes after a restart. Bookmark names are never replaced. (Ali agreed.)
- UI audit 2026-11-30 (UI-AUDIT.md): Ali approved all 17. Claude's calls while applying: Cancel closes without asking (only Escape, X and a click outside ask); text the app fills in by itself doesn't count as typing; on cards the clone button says "Copy command" (full "Copy download command" doesn't fit; right-click menu uses the full name); window size is never saved or restored in quiet test runs; dark mode left out (it was the optional bolder idea).
- About and update messages are drawn by the page (pj:dialog IPC), not Windows message boxes; a plain box is used only if the window isn't ready. A message never covers a half-typed form or a question: it waits until that closes. What's new = the GitHub release notes turned into up to 12 plain lines (HTML/Markdown stripped, shown as text only). The Windows file pickers (Back up / Restore) stay native: they are the system's own (Claude's calls).
- Dark mode (2026-11-30, spec docs/superpowers/specs/2026-11-30-dark-mode-design.md): every colour is a token in styles.css :root; a prefers-color-scheme:dark block redefines them. The choice (settings.theme: system/light/dark, junk -> system) drives nativeTheme.themeSource, so page, title bar and menus follow. Colours, soft card outlines, charcoal card buttons and the single cream focus ring were picked by Ali from mockups. Claude's calls: sidebar button cycles Match Windows > Light > Dark; red/green/orange TEXT get lighter dark versions while button fills stay; dialog shadows are soft black in dark; light keeps its one 4.47:1 orange eyebrow (pre-existing, light must not change).
- Release prep 2026-11-30 (Ali: "make sure to implement all of the above before publishing"): updates download in the background on their own (Ali's global rule); a manual check shows the download window. Ready = Later / See what's new / Restart to update; Later installs on close. What's new before updating = GitHub release notes; after updating = CHANGELOG.md, shown once when the version goes up, never on a fresh install (no settings file); a settings file without lastVersion counts as an update from 0.3.0. About: update line (live), What's new, Check for updates (Restart to update when ready), licences, copyright. Dialogs asked before the page is ready wait for it (no Windows message box). Installer: assisted NSIS skinned via build/installer.nsh + BMP art (npm run installer-art); directory/progress pages stay system white (NSIS limit).
- Repo private. Why: Ali's choice. Consequence: the built-in updater can't see releases until the repo is public.

## How to build and run
Install: `npm install` (if Electron's download is skipped: `node node_modules/electron/install.js`)
Run:     `npm start`
Test:    `npm test` (unit, ~1 s) and `npm run test:desktop` (real app via playwright-core, ~75 s). While changing code run only related app tests: `npm run test:desktop -- gits backup` (name contains any word); full set once before handing over.
Build:   `npm run dist:win` -> release/ (about 3 min)
Icon:    `npm run icon` -> build/icon.png
Art:     `npm run installer-art` -> build/installerSidebar.bmp, uninstallerSidebar.bmp, installerHeader.bmp
Look:    `npm run visual [-- --only NN]` -> dist/visual/NN-name.png (quiet, real app; use after any visible change)

## Machine and tool quirks  (add the moment a trap is found)
- npm skips Electron's download -> `node node_modules/electron/install.js` (same as ShotRef).
- `node --test test/` fails on Windows -> use the glob `node --test "test/*.test.cjs"`.
- Desktop test windows used to jump in front of Ali's work -> since 2026-11-28 `test/desktop.cjs` sets `PROMPTJAR_TEST_QUIET=1` (`electron/quiet.cjs`, ignored when packaged; same recipe as ShotRef): the window is shown at its real place but see-through, click-through, unfocusable and never focused. Route any new show()/focus() through `quiet`.
- Rust and the MSVC C++ build tools are NOT installed on this PC (relevant only if Tauri is ever revisited).
- Desktop tests use the real OS clipboard; the copy test restores Ali's clipboard afterwards.
- Electron 45: `clipboard.readText()` in main returns a promise -> `await` it (found 2026-11-28, broke smart Add until fixed).
- The page's CSP blocks inline `style=` attributes, even CSS variables -> use classes (SVG art colours: .f-*/.s-* classes).
- Playwright pretends the system is LIGHT in tests -> call `page.emulateMedia({ colorScheme: null })` to see the real theme (dark-mode tests and screenshots).
- Python `open(p,'w')` on Windows writes CRLF -> use `io.open(..., newline='')`; .gitattributes normalizes to LF anyway.
- Long `python - <<'EOF'` heredocs with curly quotes/apostrophes fail in the Bash tool ("unexpected EOF") -> write the script to the scratchpad and run it, or use Edit.

## Ground rules
Never: delete files without asking, commit or publish without asking, make the repo public without asking.
Storage: build output in release/ (git-ignored).

## Tests and targets
| Test | How to run | Target | Set by | Status |
|------|------------|--------|--------|--------|
| Unit | `npm test` | all pass | Claude | PASS 72/72 2026-11-30 |
| Desktop | `npm run test:desktop` | all pass, 0 console errors | Claude | PASS 46/46 2026-11-30 |
| Packaged app starts | launch release/win-unpacked/PromptJar.exe with PROMPTJAR_DATA_DIR | library.json created | Claude | PASS 2026-11-26 |
| Mockup looks right | Ali: C1 | Ali likes it | Ali | PASS 2026-11-26 ("Everything works great!") |
| Real app | Ali: C2 | works on his PC | Ali | PASS 2026-11-28 ("All is good") |
| Gits | Ali: C3 | works on his PC | Ali | PASS 2026-11-28 ("All work") |
| Websites | Ali: C4 | works on his PC | Ali | PASS 2026-11-28 ("All work, push") |
| Packaged websites lookup | script: release/win-unpacked/PromptJar.exe looks up wikipedia.org | found + saved + picture shows | Claude | PASS 2026-11-28 |
| Packaged real lookup | script: release/win-unpacked/PromptJar.exe looks up openai/whisper | found + saved | Claude | PASS 2026-11-28 |

### Ali's checklists
- C1: prototype/index.html mockup. Result: 2026-11-26 pass, "Everything works great!"
- C2: release/PromptJar-Setup-0.1.0.exe. Result: 2026-11-28 pass, "All is good"
- C3: release/PromptJar-Setup-0.2.0.exe. Gits section + universal search (7 steps). Result: 2026-11-28 pass, "All work .. push"
- C4: release/PromptJar-Setup-0.3.0.exe. Websites, Add menu, bookmark import, backup (8 steps). Result: 2026-11-28 pass, "All work, push"
- C5: `npm start` on branch ui-audit-fixes. The 17 design fixes (10 steps). Result: waiting
- C6: `npm.cmd start` on branch ui-audit-fixes. Help > About PromptJar and Help > Check for updates (4 steps). Result: waiting
- C7: `npm.cmd start` on branch ui-audit-fixes. Dark mode (5 steps: View > Theme each choice; sidebar button cycles; reopen keeps it; Match Windows + flip Windows' colour mode; look over cards, Add menu, a prompt, Edit, Gits, Websites, About). Result: waiting
- C8: release/PromptJar-Setup-0.4.0.exe. Installer looks like PromptJar (welcome art, no 'for me/all users' page, 'Open PromptJar' at the end); after it opens, What's new 0.4.0 shows once; Help > About shows the update line, What's new, Licences. Result: waiting

## Ali's notes               (every request/feedback, word for word)
| Id | Date | Ali's words | Status |
|----|------|-------------|--------|
| N-001 | 2026-11-26 | "give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." | done 2026-11-26 |
| N-002 | 2026-11-26 | "Let's do option A .. but with a more playful design .. something like this .." | done 2026-11-26 |
| N-003 | 2026-11-26 | "Disable all unneeded connectors for this project." | done: Claude Docs off. DaVinci Resolve is user-config, Ali removes it via /mcp. |
| N-004 | 2026-11-26 | "Yes, a desktop app. Let's also publish it on my github as a new repo" | done 2026-11-26 (private repo) |
| N-005 | 2026-11-26 | "Yes, Electron" | done 2026-11-26 |
| N-006 | 2026-11-26 | "1 - Move the delete button here" (screenshot: left of Edit in the prompt view) | done 2026-11-26 |
| N-008 | 2026-11-28 | "I want to add a Gits section. Basically a library of Git repositories. When adding a git, I want to be able to add it to a category, just like the prompts. I want the entry to allow me to paste a Github repo link, and then it automatically populates a title and a brief description." | done 2026-11-28, C3 pass |
| N-009 | 2026-11-28 | "I want to use it for public repos .. For your idea suggestions, implement: 1, 2, 3, 5" | done 2026-11-28 (stars/language/updated; open/copy link/copy clone; My note; favorites/search/recent) |
| N-010 | 2026-11-28 | "also, amek sure that the search bar is universal." | done 2026-11-28. guessed: universal = one search over prompts and gits together |
| N-007 | 2026-11-26 | "2- Add an optional description section that is editable from the edit page, and is visible on the expanded prompt view unter the prompt title." | done 2026-11-26. Claude's calls: max 300 characters, included in search, not shown on cards. |

| N-011 | 2026-11-28 | "I want to add a websites section. Basically a library of website  URLs. When adding a link, I want to be able to add it to a category, just like the prompts/gits. I want the entry to allow me to paste a link, and then it automatically populates a title and a brief description. let me know if you have more ideas to make this feature more useful." | done 2026-11-28, C4 pass |
| N-012 | 2026-11-28 | "Also, change the "Add prompt" and "add git" buttons into one universal Add button. Inside it, it gives me the different item options "Prompt, Git, Website"" | done 2026-11-28, C4 pass |
| N-013 | 2026-11-28 | "1, 2, 3, 4, 5, 7" (icon, preview picture, open/copy/note, favorites/recent/search, smart Add, bookmark import) | built 2026-11-28. guessed: smart Add shows the copied link as the top menu item |
| N-014 | 2026-11-28 | "I agree with your picks." (pictures saved on the PC; bookmark import by ticking folders) | built 2026-11-28 |
| N-015 | 2026-11-30 | "Audit the UI design of this project and recommend changes. Do not change any files until I approve." then "Apply all 17" | built 2026-11-30, waiting on C5 |
| N-016 | 2026-11-30 | "this doesnt seem like the new version" | the fixes had been wiped by the undo command; rebuilt from the session record, committed bc4f4ef on Ali's "Yes, save them" |
| N-017 | 2026-11-30 | "Please revamp the About, and check for updates windows to fit the branding ... Also, when a new update is available, give the user a What's New list." | built 2026-11-30, waiting on C6 |
| N-018 | 2026-11-30 | "Let's create a dark mode for the app." / "I'd like the app to have a manual switch, as well as an option to follow windows." / mockup feedback (softer borders, quieter copy buttons, brighter previews and jars, slimmer search, softer hover, one focus ring) / "Yes, commit and build" | built 2026-11-30, waiting on C7 |

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-26 "Let's do option A": sidebar-of-jars layout.
- 2026-11-26 "Everything works great!": the mockup's look and behavior.
- 2026-11-26 "Yes, Electron": platform.
- 2026-11-26 "let's keep it private for now", changed 2026-11-30 "Make it public": repo is public.
- 2026-11-28 "build it": the Gits design in docs/superpowers/specs/2026-11-28-gits-design.md.
- 2026-11-28 "Build it": the Websites + universal Add design in docs/superpowers/specs/2026-11-28-websites-design.md.

## Lessons
- Recommended Tauri, then switched back to Electron after Ali mentioned ShotRef; Ali was confused. / cause: didn't check his other projects before recommending. / rule: before recommending a platform or tool, check Ali's other projects in My Software - Workspace for what he already uses and why.

- A throwaway probe script set the clipboard to a test link, crashed before restoring it, and Ali's clipboard content was lost (cleared afterwards). / cause: restore wasn't in a finally block. / rule: any script that touches the real clipboard restores it in try/finally; prefer the tests' withClipboard helper.

- Committed this session's work (on a separate local branch) although Ground rules say "never commit without asking". / cause: followed the build plan's commit steps without checking the ground rules. / rule: in this project, work stays uncommitted (or Claude asks first) until Ali says so.

- Gave Ali an "undo" command (git checkout -- . ; git checkout main) in a runnable box; it ran and wiped the uncommitted fixes. / cause: a destructive command offered as a one-click Run block. / rule: never put a command that throws work away in a runnable block; commit work to its side branch (with Ali's yes) before asking him to test.
- npm start fails in Ali's PowerShell (scripts disabled). / rule: tell Ali to run npm.cmd start.

## Handoff                   (replaced each session)
STATE     On branch ui-audit-fixes: dark mode built and committed in 4 steps (b82a417, e0cc97b, 55d2d90, + step 4).
CHANGED   src/styles.css (all colours as tokens + dark block), src/app.js + index.html (SVG art classes, #themeBtn),
          electron/theme.cjs (new), electron/main.cjs (settings.theme, nativeTheme, View > Theme, pj:get/set-theme),
          electron/preload.cjs, tests (theme-css, theme, 3 desktop). Plan/spec in docs/superpowers.
HOW       Opus, inline (no helpers). Screenshots: scratchpad shots.cjs (quiet, emulateMedia null).
UNDO      git revert the 4 dark-mode commits; nothing else depends on them.
OPEN      Windows' own flip only checked via a stand-in (Ali's C7 step 4).

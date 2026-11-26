# PromptJar (prompt library app)
Owner: Ali. Started 2026-11-26.
Read this before doing anything. Claude updates it at the end of every session.
Repo: https://github.com/alistotleLB/promptjar (PRIVATE)

## One sentence
A pretty, easy-to-use desktop library for saving prompts in colored "jars" and copying them in one click.

## Current state            (rewritten every session, 15 lines max)
Works:   PromptJar 0.1.0 desktop app (Electron). Jars, search, favorites, recently used, {blanks} fill-in + copy,
         add/edit/delete prompts, new/edit/delete jars, back up / restore. Saves to Documents\PromptJar\library.json.
Builds:  release/PromptJar-Setup-0.1.0.exe (122 MB), release/PromptJar-0.1.0-portable.exe (111 MB), unsigned (not in git).
Tests:   npm test 20/20, test:desktop 15/15 (2026-11-26, commit 2d212f6). Packaged exe starts and creates library.json.
Broken:  nothing known.
Not yet tried by Ali: installing and using the real app (checklist C2).
Waiting on Ali: C2, since 2026-11-26.
Next:    Ali runs C2. Updates only work once the repo is public and a release is published.

## Ali's goals              (his exact words, dated; never reworded)
"I want to create a prompt library app. give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." - Ali, 2026-11-26
"Let's do option A .. but with a more playful design .. something like this .." (with a screenshot of a cream/orange "promptjar" page with pastel jar tiles) - Ali, 2026-11-26
"Everything works great! Yes, a desktop app. Let's also publish it on my github as a new repo" - Ali, 2026-11-26
"let's keep it private for now" - Ali, 2026-11-26
Claude's reading: Option A = folders (jars) in a sidebar, prompt cards on the right, in the screenshot's style.

## What matters most
Never lose prompts. Then: looks pretty and playful, and finding + copying a prompt is fast and obvious.

## Scope
In: jars, prompt cards, search, favorites, recently used, one-click copy, {blanks}, add/edit/delete, backup/restore, updates.
Out (for now): accounts, sharing, sync, AI features, phone version.

## Decisions and why
- Layout: Option A (sidebar of jars + card grid). Why: Ali picked it.
- Style follows Ali's screenshot (cream, navy ink, orange accent, pastel jars). Buttons use darker orange #C8481F. Why: white on #F2683C is 3.1:1, too faint (review).
- Electron, not Tauri. Why: Ali chose it 2026-11-26 after a full comparison; reuses ShotRef's tested shell, updater and test runner; same as ShotRef. Tauri's wins (smaller download, phone app) not needed now. Only the saving part would need rewriting to switch.
- Data in one JSON file in Documents\PromptJar, written only by the main process. Safety: atomic write + fsync, .bak, daily snapshots (14 days), before-restore copy, damaged file kept aside, unreadable file never written over. Why: "never lose prompts".
- {blanks} are 1-40 chars, no space at either end, one line. Why: so code/JSON braces aren't treated as blanks.
- Fonts bundled (Bricolage Grotesque, Figtree, OFL). Why: the page has no network.
- Repo private. Why: Ali's choice. Consequence: the built-in updater can't see releases until the repo is public.

## How to build and run
Install: `npm install` (if Electron's download is skipped: `node node_modules/electron/install.js`)
Run:     `npm start`
Test:    `npm test` (unit, <1 s) and `npm run test:desktop` (real app via playwright-core, ~30 s)
Build:   `npm run dist:win` -> release/ (about 3 min)
Icon:    `npm run icon` -> build/icon.png

## Machine and tool quirks  (add the moment a trap is found)
- npm skips Electron's download -> `node node_modules/electron/install.js` (same as ShotRef).
- `node --test test/` fails on Windows -> use the glob `node --test "test/*.test.cjs"`.
- Rust and the MSVC C++ build tools are NOT installed on this PC (relevant only if Tauri is ever revisited).
- Desktop tests use the real OS clipboard; the copy test restores Ali's clipboard afterwards.

## Ground rules
Never: delete files without asking, commit or publish without asking, make the repo public without asking.
Storage: build output in release/ (git-ignored).

## Tests and targets
| Test | How to run | Target | Set by | Status |
|------|------------|--------|--------|--------|
| Unit | `npm test` | all pass | Claude | PASS 19/19 2026-11-26 |
| Desktop | `npm run test:desktop` | all pass, 0 console errors | Claude | PASS 14/14 2026-11-26 |
| Packaged app starts | launch release/win-unpacked/PromptJar.exe with PROMPTJAR_DATA_DIR | library.json created | Claude | PASS 2026-11-26 |
| Mockup looks right | Ali: C1 | Ali likes it | Ali | PASS 2026-11-26 ("Everything works great!") |
| Real app | Ali: C2 | works on his PC | Ali | not run |

### Ali's checklists
- C1: prototype/index.html mockup. Result: 2026-11-26 pass, "Everything works great!"
- C2: release/PromptJar-Setup-0.1.0.exe (see Handoff).

## Ali's notes               (every request/feedback, word for word)
| Id | Date | Ali's words | Status |
|----|------|-------------|--------|
| N-001 | 2026-11-26 | "give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." | done 2026-11-26 |
| N-002 | 2026-11-26 | "Let's do option A .. but with a more playful design .. something like this .." | done 2026-11-26 |
| N-003 | 2026-11-26 | "Disable all unneeded connectors for this project." | done: Claude Docs off. DaVinci Resolve is user-config, Ali removes it via /mcp. |
| N-004 | 2026-11-26 | "Yes, a desktop app. Let's also publish it on my github as a new repo" | done 2026-11-26 (private repo) |
| N-005 | 2026-11-26 | "Yes, Electron" | done 2026-11-26 |
| N-006 | 2026-11-26 | "1 - Move the delete button here" (screenshot: left of Edit in the prompt view) | done 2026-11-26 |
| N-007 | 2026-11-26 | "2- Add an optional description section that is editable from the edit page, and is visible on the expanded prompt view unter the prompt title." | done 2026-11-26. Claude's calls: max 300 characters, included in search, not shown on cards. |

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-26 "Let's do option A": sidebar-of-jars layout.
- 2026-11-26 "Everything works great!": the mockup's look and behavior.
- 2026-11-26 "Yes, Electron": platform.
- 2026-11-26 "let's keep it private for now": repo visibility.

## Lessons
- Recommended Tauri, then switched back to Electron after Ali mentioned ShotRef; Ali was confused. / cause: didn't check his other projects before recommending. / rule: before recommending a platform or tool, check Ali's other projects in My Software - Workspace for what he already uses and why.

## Handoff                   (replaced each session)
STATE     PromptJar 0.1.0 desktop app built, tested and pushed to the private repo.
CHANGED   Electron app from the mockup; Opus code review -> saving hardened; installer built.
TESTS     unit 19/19, desktop 14/14, packaged exe starts.
OPEN      Unsigned installer -> Windows SmartScreen warns on first run ("More info" -> "Run anyway").
          Updates need a public repo + `gh release` (no publish script yet; copy ShotRef's scripts/publish-release.mjs when needed).
TRIED     -
FINDINGS  electron-updater can't read releases of a private repo without a token -> keep updater, it stays silent until public.
NEXT      Ali runs C2:
          Build: release/PromptJar-Setup-0.1.0.exe
          1. Run the installer (SmartScreen: More info -> Run anyway) -> PromptJar opens with 11 example prompts.
          2. Add a prompt with a {blank}, close PromptJar, open it again -> your prompt is still there.
          3. "Fill in and copy" on it, type in the blank, Copy prompt, paste into Notepad -> your words are in it.
          4. Open a prompt, click Edit, add a description, save -> it shows under the name. Then click Delete (bottom left) -> it asks before deleting.
          5. Click the pencil next to a jar, delete it, move its prompts to another jar -> no prompt disappears.
          6. Click "Back up" in the sidebar, save the file -> a .json file appears where you saved it.

## Log                       (append only, dated, real numbers; always last)
- 2026-11-26 project file created. Folder was empty. Built clickable mockup of Option A in playful style.
- 2026-11-26 Sonnet design/accessibility review: 8 a11y, 6 usability, 4 JS findings. Applied the a11y + JS fixes and 4 of 6 usability fixes (skipped: Mac shortcut label, "discard changes?" prompt, both fine for a mockup). Browser check passed, 0 console errors.
- 2026-11-26 Ali approved the mockup and chose Electron. Built the app reusing ShotRef's shell/updater/test pattern. First pass: unit 15/15, desktop 11/11.
- 2026-11-26 Opus code review: 3 high, 4 medium, 4 low. All fixed (load errors no longer treated as damage; before-restore copy; daily snapshots; fsync; close asks when saves fail; menu doesn't wipe typing; no count caps; Object.create(null) for blanks; icon in package). Unit 19/19, desktop 14/14, packaged exe starts. Pushed to private repo alistotleLB/promptjar (commit 27ffbd1, main).
- 2026-11-26 Delete moved from the edit form to the prompt view (left of Edit, inline confirm). Optional description (300 chars) in edit form, shown under the title, searchable. Unit 20/20, desktop 15/15. Installer rebuilt.

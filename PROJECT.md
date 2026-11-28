# PromptJar (prompt library app)
Owner: Ali. Started 2026-11-26.
Read this before doing anything. Claude updates it at the end of every session.
Repo: https://github.com/alistotleLB/promptjar (PRIVATE)

## One sentence
A pretty, easy-to-use desktop library for saving prompts in colored "jars" and copying them in one click.

## Current state            (rewritten every session, 15 lines max)
Works:   PromptJar 0.2.0 desktop app (Electron). Prompts: jars, search, favorites, recently used, {blanks} fill-in + copy,
         add/edit/delete, back up / restore. NEW Gits section: paste a GitHub link -> title, description, stars,
         language, "updated" fill in; own git jars; My note; Open on GitHub / Copy link / Copy clone; favorites, recent.
         Search is universal (prompts + gits, whatever section is on screen). Saves to Documents\PromptJar\library.json.
Builds:  release/PromptJar-Setup-0.2.0.exe, release/PromptJar-0.2.0-portable.exe, unsigned (not in git).
Tests:   npm test 28/28, test:desktop 22/22 (2026-11-28). Packaged 0.2.0 exe did a real GitHub lookup and saved it.
Broken:  nothing known.
Not yet tried by Ali: nothing open.
Waiting on Ali: nothing.
Next:    Ali brings the next feature.

## Ali's goals              (his exact words, dated; never reworded)
"I want to create a prompt library app. give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." - Ali, 2026-11-26
"Let's do option A .. but with a more playful design .. something like this .." (with a screenshot of a cream/orange "promptjar" page with pastel jar tiles) - Ali, 2026-11-26
"Everything works great! Yes, a desktop app. Let's also publish it on my github as a new repo" - Ali, 2026-11-26
"let's keep it private for now" - Ali, 2026-11-26
"I want to add a Gits section. Basically a library of Git repositories. When adding a git, I want to be able to add it to a category, just like the prompts. I want the entry to allow me to paste a Github repo link, and then it automatically populates a title and a brief description." - Ali, 2026-11-28
"I want to use it for public repos .. to create a library for my future reference. For your idea suggestions, implement: 1, 2, 3, 5" - Ali, 2026-11-28
"build it .. also, amek sure that the search bar is universal." - Ali, 2026-11-28
Claude's reading: Option A = folders (jars) in a sidebar, prompt cards on the right, in the screenshot's style.

## What matters most
Never lose prompts. Then: looks pretty and playful, and finding + copying a prompt is fast and obvious.

## Scope
In: jars, prompt cards, search, favorites, recently used, one-click copy, {blanks}, add/edit/delete, backup/restore, updates.
    Gits: public GitHub repos with auto-filled details, git jars, My note, open/copy link/copy clone, favorites, recent.
Out (for now): accounts, sharing, sync, AI features, phone version. Gits: private repos, GitHub sign-in, status tags,
    refresh button, README preview (ideas 4, 6, 7 not picked), sites other than GitHub.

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
- Long `python - <<'EOF'` heredocs with curly quotes/apostrophes fail in the Bash tool ("unexpected EOF") -> write the script to the scratchpad and run it, or use Edit.

## Ground rules
Never: delete files without asking, commit or publish without asking, make the repo public without asking.
Storage: build output in release/ (git-ignored).

## Tests and targets
| Test | How to run | Target | Set by | Status |
|------|------------|--------|--------|--------|
| Unit | `npm test` | all pass | Claude | PASS 28/28 2026-11-28 |
| Desktop | `npm run test:desktop` | all pass, 0 console errors | Claude | PASS 22/22 2026-11-28 |
| Packaged app starts | launch release/win-unpacked/PromptJar.exe with PROMPTJAR_DATA_DIR | library.json created | Claude | PASS 2026-11-26 |
| Mockup looks right | Ali: C1 | Ali likes it | Ali | PASS 2026-11-26 ("Everything works great!") |
| Real app | Ali: C2 | works on his PC | Ali | PASS 2026-11-28 ("All is good") |
| Gits | Ali: C3 | works on his PC | Ali | PASS 2026-11-28 ("All work") |
| Packaged real lookup | script: release/win-unpacked/PromptJar.exe looks up openai/whisper | found + saved | Claude | PASS 2026-11-28 |

### Ali's checklists
- C1: prototype/index.html mockup. Result: 2026-11-26 pass, "Everything works great!"
- C2: release/PromptJar-Setup-0.1.0.exe. Result: 2026-11-28 pass, "All is good"
- C3: release/PromptJar-Setup-0.2.0.exe. Gits section + universal search (7 steps). Result: 2026-11-28 pass, "All work .. push"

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

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-26 "Let's do option A": sidebar-of-jars layout.
- 2026-11-26 "Everything works great!": the mockup's look and behavior.
- 2026-11-26 "Yes, Electron": platform.
- 2026-11-26 "let's keep it private for now": repo visibility.
- 2026-11-28 "build it": the Gits design in docs/superpowers/specs/2026-11-28-gits-design.md.

## Lessons
- Recommended Tauri, then switched back to Electron after Ali mentioned ShotRef; Ali was confused. / cause: didn't check his other projects before recommending. / rule: before recommending a platform or tool, check Ali's other projects in My Software - Workspace for what he already uses and why.

## Handoff                   (replaced each session)
STATE     PromptJar 0.2.0 with the Gits section and universal search, built, tested, C3 passed by Ali, committed and pushed.
CHANGED   src/repolink.js (link reading), electron/github.cjs (lookup), store.cjs (repoJars/repos), main/preload (2 IPC),
          index.html + app.js + styles.css (section switch, git cards and dialogs, universal search), tests, README, v0.2.0.
TESTS     unit 28/28, desktop 22/22 (fake GitHub server), packaged exe real lookup of openai/whisper OK.
OPEN      No outside code review this round.
          Unsigned installer -> SmartScreen warning. Updates still need a public repo.
TRIED     -
FINDINGS  Node's fetch in the main process isn't affected by the session request filter, so the page stays offline while main talks to GitHub.
          GitHub's API needs a User-Agent header.
NEXT      Ali brings the next feature.

## Log                       (append only, dated, real numbers; always last)
- 2026-11-26 project file created. Folder was empty. Built clickable mockup of Option A in playful style.
- 2026-11-26 Sonnet design/accessibility review: 8 a11y, 6 usability, 4 JS findings. Applied the a11y + JS fixes and 4 of 6 usability fixes (skipped: Mac shortcut label, "discard changes?" prompt, both fine for a mockup). Browser check passed, 0 console errors.
- 2026-11-26 Ali approved the mockup and chose Electron. Built the app reusing ShotRef's shell/updater/test pattern. First pass: unit 15/15, desktop 11/11.
- 2026-11-26 Opus code review: 3 high, 4 medium, 4 low. All fixed (load errors no longer treated as damage; before-restore copy; daily snapshots; fsync; close asks when saves fail; menu doesn't wipe typing; no count caps; Object.create(null) for blanks; icon in package). Unit 19/19, desktop 14/14, packaged exe starts. Pushed to private repo alistotleLB/promptjar (commit 27ffbd1, main).
- 2026-11-26 Delete moved from the edit form to the prompt view (left of Edit, inline confirm). Optional description (300 chars) in edit form, shown under the title, searchable. Unit 20/20, desktop 15/15. Installer rebuilt.
- 2026-11-28 Ali: "All is good .. I want to add a new feature, I'll do that in a new discussion". C2 recorded as pass.
- 2026-11-28 Gits section (N-008, N-009) + universal search (N-010). Design approved ("build it"). New: repo link reader, GitHub lookup in main, gits in library.json with own jars, git cards/dialogs, search over prompts+gits. Unit 28/28, desktop 22/22 (7 new), packaged 0.2.0 real lookup OK. Installer 0.2.0 built. Not committed.
- 2026-11-28 Ali: "All work .. push". C3 pass. Committed and pushed to main.

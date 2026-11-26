# PromptJar Desktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the approved mockup (prototype/index.html) into a Windows desktop app that saves prompts to a file.

**Architecture:** Electron. Main process (`electron/`) owns the data file and all disk access; the page (`src/`) is sandboxed, has no network, and talks to main only through `window.promptjar` from the preload. Pure logic (`electron/store.cjs`, `src/blanks.js`) is unit-tested with `node:test`; the app is tested end to end with playwright-core's `_electron`. Pattern and versions copied from ShotRef (Electron 45.4.1, electron-builder 26.18.0, playwright-core 1.65.1).

**Tech Stack:** Electron, electron-builder (NSIS + portable), electron-updater, playwright-core (tests), node:test. No UI framework.

**Spec:** docs/design.md, plus the approved mockup prototype/index.html (look is locked).

## Global Constraints
- Look and copy match prototype/index.html after the review fixes (orange buttons #C8481F, ink focus ring, "Fill in and copy").
- Data file: `Documents\PromptJar\library.json`; override with env `PROMPTJAR_DATA_DIR` (tests).
- Never lose prompts: atomic writes, previous file kept as `library.json.bak`, unreadable file is set aside (not overwritten).
- Page has no network; fonts are bundled (Bricolage Grotesque, Figtree woff2, OFL).
- Updater checks GitHub alistotleLB/promptjar; only works once the repo is public. Auto-check failures are silent.
- No new dependencies beyond the ones listed here without asking Ali.

## Review Focus
1. Corrupt or hand-edited library.json → app starts, keeps the bad file as `library.corrupt-<time>.json`, loads `.bak` if valid, else starter set; tells the user once. (store test)
2. Two rapid edits → both saved, last one wins, no half-written file. (store test: writes in sequence; desktop test: edit twice, restart)
3. Prompt text with `{` in code/JSON or a blank value containing `{x}` → not treated as blanks / not re-filled. (blanks test)
4. Deleting a jar that still has prompts → user picks where they go; prompts never vanish silently. (desktop test)
5. Restore from a backup file that isn't a PromptJar file → refused with a plain message, current library untouched. (store test on normalize + desktop test)

---

### Task 1: Data store (main process) + project setup
**Files:** Create `package.json`, `.gitignore`, `electron/store.cjs`, `test/store.test.cjs`.
**Interfaces — Produces:**
- `defaultLibrary(): Library` (5 jars + starter prompts from the mockup)
- `normalizeLibrary(raw: any): Library | null` (null if not a PromptJar library; drops malformed entries; prompts with unknown jarId go to the first jar)
- `loadLibrary(file: string): Promise<{library: Library, notice: string|null}>`
- `saveLibrary(file: string, library: Library): Promise<void>` (copies old file to `.bak`, then atomic write)
- `Library = {app:'promptjar', version:1, jars:[{id,name,color,icon}], prompts:[{id,jarId,title,text,fav,lastUsed,created}]}`; colors ∈ peach, mint, butter, pink, sky, lilac, sand, sage; icons ∈ video, pen, people, chat, doc, star, bulb, code, heart, music.

- [ ] Tests: missing file → default written; save then load round-trips; save keeps `.bak`; corrupt file → set aside + `.bak` loaded + notice; corrupt with no bak → default + notice; normalize rejects `{}` and arrays, drops prompt without title/text.
- [ ] Run `npm test` → fail; implement; → pass. Commit.

### Task 2: Blanks helper (shared)
**Files:** Create `src/blanks.js`, `test/blanks.test.cjs`.
**Produces:** `blanksOf(text): string[]` (unique, in order), `fillBlanks(text, values: Record<string,string>): string` (single pass, empty values keep `{name}`), regex `/\{([^{}\n]+)\}/g`. Works as a browser global `PJBlanks` and as a CommonJS module.
- [ ] Tests: `{topic}` twice → one blank; JSON `{"a":1}` across lines ignored; value `{action}` not re-filled; empty value keeps blank. Commit.

### Task 3: App shell
**Files:** Create `electron/main.cjs`, `electron/preload.cjs`, `electron/updater.cjs`.
**Consumes:** Task 1. **Produces:** `window.promptjar = { load(): Promise<{library, notice, path}>, save(library): Promise<{ok, error?}>, exportBackup(library): Promise<{ok, canceled?, name?, error?}>, importBackup(): Promise<{ok, canceled?, library?, error?}>, showDataFolder(): void, version: string, onMenu(cb) }`.
- Window 1280×820, min 900×600, background #FFF6EE, sandbox + contextIsolation, no navigation/new windows, page network blocked (updater excepted), CSP in the page, single instance, menu: File (Back up…, Restore from backup…, Show data folder, Exit), Help (Check for updates…, auto-check toggle, About).
- Saves are serialized in main (one at a time, latest wins).

### Task 4: Screens
**Files:** Create `src/index.html`, `src/styles.css`, `src/app.js`, `src/fonts/*`. Port from prototype; replace in-memory data with `promptjar.load/save` (save debounced 250 ms, error → toast "Couldn't save. <reason>"). Add: New jar / Edit jar dialog (name, color, icon, Delete jar with "move its prompts to…"), Delete prompt (confirm in dialog), Back up / Restore buttons in sidebar footer, first-run notice from `load().notice`. Remove "Mockup" flag.

### Task 5: Desktop tests + installer
**Files:** Create `test/desktop.cjs`, `build/icon.png` (256 px, from the logo), `scripts/make-icon.cjs`.
- Desktop tests (temp `PROMPTJAR_DATA_DIR`): starts with starter set; add prompt → restart → still there; edit twice quickly → restart → last edit; new jar; delete jar with prompts → moved; fill blanks + copy → clipboard text; search; restore bad file refused; 0 console errors.
- `npm run dist:win` → `release/PromptJar-Setup-<v>.exe` + portable; launch the packaged exe with a temp data dir, confirm library.json is created.

### Task 6: Review, repo, notes
- Code review by a fresh helper; fix real findings; rerun all tests.
- `git init`, private repo `alistotleLB/promptjar` via `gh repo create --private --source . --push`. Installers are not committed (release/ ignored).
- Update PROJECT.md.

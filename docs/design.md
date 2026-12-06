# PromptJar — design (short)
2026-11-26. Status: waiting for Ali's approval.

## What and why
A personal prompt library that looks playful and makes "find a prompt, copy it" take seconds.
Ali's words: "It should look pretty and easy to use." / "Let's do option A .. but with a more playful design".

## Goals
- Prompts kept in colored jars (folders), shown in a sidebar.
- Search across everything (Ctrl K jumps to search).
- One click copies a prompt. Favorites and "Recently used".
- Prompts can have {blanks}; you fill them in before copying.
- Add, edit and move prompts between jars.

## Not doing (for now)
Accounts, sharing, syncing between computers, AI features inside the app.

## Would count as failure
- Losing saved prompts.
- Copying takes more than one or two clicks.
- Looks like a generic office tool.

## Approaches considered
1. **Option A, sidebar library** (picked by Ali) — jars on the left, cards on the right. Scales to many prompts.
2. Option B, search first — fastest copying, weak for browsing.
3. Option C, color gallery — prettiest, crowds past ~100 prompts.
Ali picked A with the playful style from his "promptjar" screenshot.

## Look (from Ali's screenshot)
Cream background, navy ink, orange "Add a prompt" button, pastel jar colors (peach, mint, butter, pink, sky), thick dark outlines on cards and search box, chunky rounded headings (Bricolage Grotesque), friendly body text (Figtree).
Clickable mockup: prototype/index.html (removed 2026-12-06 once the real app replaced it; it is in git history).

## Left to decide before building (Claude's proposals)
- **Platform:** a desktop app for Windows (Tauri or Electron) so it opens like any program and saves to a file on the PC. Simpler alternative: a web page that saves in the browser, but clearing browser data would erase the prompts, which breaks the "never lose prompts" rule.
- **Storage:** one JSON file in Documents\PromptJar, plus an export/import button for backups.
- **New jars:** pick a name, color and icon from a small set.

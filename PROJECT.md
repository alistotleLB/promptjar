# PromptJar (prompt library app)
Owner: Ali. Started 2026-11-26.
Read this before doing anything. Claude updates it at the end of every session.

## One sentence
A pretty, easy-to-use library for saving prompts in colored "jars" and copying them in one click.

## Current state            (rewritten every session, 15 lines max)
Works:   Clickable design mockup only (prototype/index.html). Not a real app yet.
Broken:  Nothing yet. The mockup doesn't save anything; added prompts vanish on reload.
Next:    Ali approves the design (docs/design.md), then pick platform and build.
Not yet tried by Ali: the clickable mockup.
Waiting on Ali: design approval, since 2026-11-26.

## Ali's goals              (his exact words, dated; never reworded)
"I want to create a prompt library app. give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." - Ali, 2026-11-26
"Let's do option A .. but with a more playful design .. something like this .." (with a screenshot of a cream/orange "promptjar" page with pastel jar tiles) - Ali, 2026-11-26
Claude's reading: Option A = folders (jars) in a sidebar on the left, prompt cards on the right. Style = the screenshot: cream background, bold rounded display type, pastel jar colors, dark outlined cards, orange accent.

## What matters most
Looks pretty and playful, and finding + copying a prompt is fast and obvious.

## Scope
In: jars (folders), prompt cards, search, favorites, one-click copy, add/edit a prompt.
Out (for now): accounts, sharing, sync, AI features.

## Decisions and why
- Layout: Option A (sidebar of jars + card grid). Why: Ali picked it.
- Style follows Ali's screenshot exactly (cream, navy ink, orange accent, pastel jars). Why: Ali's reference.
- Prompts can contain {blanks} shown as highlighted pills. Why: Claude's call, makes reusable prompts easy to spot.
- Fonts: Bricolage Grotesque (headings), Figtree (text). Why: Claude's call, matches the chunky rounded look of the screenshot.

## How to build and run
Mockup: open prototype/index.html in a browser (double-click). No build step.

## Machine and tool quirks  (add the moment a trap is found)
- (none yet)

## Ground rules
Never: delete files without asking, commit or publish without asking.

## Tests and targets
| Test | How to run | Target | Set by | Status |
|------|------------|--------|--------|--------|
| Mockup looks right | Ali: checklist C1 | Ali likes it | Ali | not run |

### Ali's checklists
- C1: (see Handoff)

## Ali's notes               (every request/feedback, word for word)
| Id | Date | Ali's words | Status |
|----|------|-------------|--------|
| N-001 | 2026-11-26 | "give me 3 design mockup options. It should look pretty and easy to use. Do not build anything yet." | done 2026-11-26 |
| N-002 | 2026-11-26 | "Let's do option A .. but with a more playful design .. something like this .." | done 2026-11-26 (mockup) |
| N-003 | 2026-11-26 | "Disable all unneeded connectors for this project." | done 2026-11-26: Claude Docs turned off. DaVinci Resolve is a user-config server Claude can't switch off from here. |

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-26 "Let's do option A": sidebar-of-jars layout.

## Lessons
- (none yet)

## Handoff                   (replaced each session)
STATE     Clickable mockup of playful Option A exists. No real app.
CHANGED   Created PROJECT.md, prototype/index.html, docs/design.md. Sonnet helper reviewed it; fixes applied (button contrast, keyboard focus in pop-ups, "Fill in and copy" for prompts with blanks, Recently used order, copy fallback).
TESTS     Checked in browser pane 2026-11-26: card list, fill-in-blanks pop-up, copy, Esc to close, empty-form errors. No console errors.
OPEN      Add/edit only lasts until reload (mockup). "New jar" is a placeholder.
FINDINGS  Orange #F2683C with white text is too low-contrast (3.1:1); buttons use #C8481F (4.8:1). Bright orange kept for logo/accents.
NEXT      Ali reviews the mockup and approves docs/design.md, incl. platform choice (desktop app vs web page).

Ali's checklist C1 (build: prototype/index.html, double-click to open):
1. Click a jar on the left -> only that jar's prompts show.
2. Type "caption" in search -> only matching prompts show.
3. Click a card's "Fill in and copy", type in a blank, click Copy prompt -> paste somewhere shows your words in the prompt.
4. Click the star on a card -> it turns orange and appears under Favorites.
5. Click "Add a prompt", fill it in, save -> it appears in the list.

## Log                       (append only, dated, real numbers; always last)
- 2026-11-26 project file created. Folder was empty. Built clickable mockup of Option A in playful style.
- 2026-11-26 Sonnet design/accessibility review: 8 a11y, 6 usability, 4 JS findings. Applied the a11y + JS fixes and 4 of 6 usability fixes (skipped: Mac shortcut label, "discard changes?" prompt, both fine for a mockup). Browser check passed, 0 console errors.

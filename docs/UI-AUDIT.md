# PromptJar 0.3.0: UI design audit

Date: 2026-11-30. Nothing in the app was changed.

**Main task (worked out from PROJECT.md):** find a saved prompt and copy it in one click, filling in any blanks first. Saving prompts, GitHub projects ("gits") and websites into jars comes second.

**How sure each finding is:**
- **Seen running:** the real app was run quietly (no window ever came to the front) and captured in 54 screenshots. Sizes were small (900×600, the smallest the window allows), normal (1280×820), maximized (1920×1040) and ultrawide (2560×1080), plus 125% and 150% display scaling and dark mode.
- **Judged from code:** read in the code but not tried in the running app.

**Who did what:** I (Claude Opus) did the judging and wrote this report. A Claude Sonnet helper took the screenshots. ChatGPT 6.2 Sol checked the wording, worked out the color contrast numbers and checked Windows and keyboard habits. I checked its answers before using them.

---

## 1. Verdict

PromptJar looks well finished and has real personality. Copying a prompt with the mouse is fast and obvious, the color system holds together, and almost all text is easy to read. The weak spots are a few points where the app works against its own main promise. A half-written prompt can be lost with one stray key, a lot of space goes on headings instead of prompts, and the keyboard path from search to copy is longer than it should be.

**Single most damaging problem:** pressing **Escape**, or clicking the dark area outside an Add or Edit window, closes it at once and throws away everything typed, with no question asked (#1). That breaks the app's first rule, "never lose prompts".

## 2. What already works and should be kept

- **The look.** The cream background, navy outlines, chunky headings and pastel jars feel personal and playful, not like generic office software. Keep the style. Everything below fixes problems inside it.
- **One-click copy on cards.** Prompts without blanks copy straight from the card. Prompts with blanks open, so you fill the blanks first and then copy. Both show a green "Copied" and a small message at the bottom, worded clearly.
- **Blanks are visible.** {Blanks} appear as yellow chips in the card and in the open prompt, and the prompt updates live as you type them in.
- **Readable color.** Every jar color has its own darker text color, and all body text passes the accessibility contrast rules, mostly at 6:1 to 15:1 (4.5:1 is the minimum).
- **Search and empty screens.** One search finds prompts, gits and websites together, grouped by type. The screens for "nothing found" and "empty jar" each say what to do and include a button for it.
- **Safe deleting.** Delete asks inside the window, names what will be deleted, and makes "Keep it" the easy choice.
- **Layout at every size.** Nothing ever needs scrolling sideways, from the smallest window to ultrawide, and the layout holds at 125% and 150% scaling. *Seen running.*
- **The keyboard basics.** Ctrl+K jumps to search, Ctrl+N opens the Add menu, number keys pick from it, and a visible outline marks the selected item.

## 3. Findings, most serious first

Severity: **Critical** blocks the task. **Major** slows or confuses. **Minor** is cosmetic.

### 1. Escape or a click outside throws away a half-written prompt
- **Where:** the Add/Edit windows for a prompt, git, website and jar.
- **Problem:** Escape, or a click on the dimmed background, closes the window right away and everything typed is gone. You can lose a long prompt by brushing a key or clicking just past the window's edge. *Judged from code* (`src/app.js:983` and the background-click line near `:949`): there is no "you have unsaved changes" check.
- **Severity:** Major. It doesn't block copying, but it breaks "never lose prompts".
- **Fix:** when something in the form has changed, Escape, the background and the X all ask first. Ask **inside the same window**, in a red-bordered strip like the existing "Delete this prompt?" one: **"Discard what you typed?"** with the buttons **"Keep editing"** (already selected) and **"Discard"** (red). Use the app's existing question box only if it can bring back the same form, text and cursor, because today it hides the form and Cancel closes everything. If nothing was typed, close without asking, as now.
- **Effort:** Small to Medium. **Risk:** Low. "Keep editing" must leave the form and the cursor exactly as they were.

### 2. Headings take up a quarter of the screen, so you see fewer prompts
- **Where:** the main area at the top of every section.
- **Problem:** at a normal 1280×820 window, the first card starts 224 px down, which is 27% of the height. The title "All prompts" is up to 52 px tall, and the gaps are 32 px under the search bar and 22 px under the title. Only 6 prompts fit, and on the Websites page only 3 cards are fully visible. Finding a prompt means scrolling more than needed. *Seen running.*
- **Fix:**
  - Title size: `clamp(34px,4.2vw,52px)` becomes `clamp(28px,2.4vw,36px)`.
  - Gap under the search bar: 32 px becomes 20 px. Gap under the title: 22 px becomes 16 px.
  - Line under the title: 17 px becomes 15 px, and the space above it 8 px becomes 4 px.
  - The first card then starts at about 165 px, and a third row of cards begins to show at 1280×820.
- **Effort:** Small. **Risk:** Low. It only changes sizes.

### 3. Search can't finish the job from the keyboard
- **Where:** the search box, then the results.
- **Problem:** Ctrl+K and typing works, but then Enter does nothing. To copy the top result you press Tab many times: past the X, the Add button, both sort buttons, the first card's star and its title. Results are also listed by recency, so a prompt whose *title* matches can sit below prompts that only mention the word somewhere in their text. The fastest path to the main task is incomplete. *Judged from code* (`src/app.js:979`: no Enter or arrow-key handling for search; `:233–249`: results sorted by recency only).
- **Fix:**
  - **Enter** in the search box moves to the first result's main button (**Copy prompt**, **Fill in and copy**, **Open on GitHub** or **Open**).
    - For a prompt without blanks, a second Enter copies it.
    - For a prompt with blanks, the second Enter opens it. You type the blanks, then press Enter to copy (this last step already works).
  - **Down arrow** from search does the same.
  - Add the hint **"Enter to pick the first result"**, in grey 13 px, under the line under the title whenever search has text.
  - Inside each group, list title matches first, then the others.
- **Effort:** Small. **Risk:** Low. It adds small behaviour (keys and result order), which is why it's flagged.

### 4. The main copy button looks different on most cards
- **Where:** prompt cards.
- **Problem:** prompts without blanks get a solid dark **Copy prompt** button. Prompts with blanks get a white outlined **Fill in and copy** button that looks like a second-choice action. In a real library most cards have blanks, so the main action looks weak on most of them, and the grid looks uneven (see the ultrawide screenshot: 2 dark buttons among 10 white ones). *Seen running.*
- **Fix:** make **Fill in and copy** look exactly like **Copy prompt**: dark `#1F2230` background, white text, hover `#363A4D`. Add a small pencil icon (18 px) before the words so the two can still be told apart. Remove the yellow hover `#FBE7A6`.
- **Effort:** Small. **Risk:** Low.

### 5. Two orange controls compete at the top left
- **Where:** the Prompts / Gits / Websites switch in the sidebar, and the Add button.
- **Problem:** the selected section is filled with the same orange `#C8481F` as the Add button, so the eye gets two "press me" signals. Orange should mean "create something". *Seen running.*
- **Fix:** the selected section becomes dark `#1F2230` with white text, matching the Recent / A to Z switch. The orange stays only on Add and Save buttons.
- **Effort:** Small. **Risk:** Low.

### 6. Grey Windows scrollbars, and two of them side by side
- **Where:** the sidebar and the main area, at normal size and smaller.
- **Problem:** at 1280×820 the sidebar is slightly too tall, so a plain grey Windows scrollbar appears beside it, next to the main area's own scrollbar. It looks dated next to the playful style, and it makes the sidebar narrower in Prompts than in Gits, so the sidebar shifts when you change section. *Seen running* (N-01 compared with N-02).
- **Fix:**
  - Use thin styled scrollbars everywhere: 10 px wide, a clear track, a rounded `#D9CBBE` handle, and `#B8A99B` on hover.
  - Reserve the scrollbar's space in the sidebar (`scrollbar-gutter: stable`) so the width never changes.
  - Tighten the sidebar so it fits without scrolling at 820 px: gaps 20 → 14 px, and jar rows 9 → 7 px top and bottom.
- **Effort:** Small. **Risk:** Low.

### 7. Small window: Back up, Restore and the save notice disappear, and the prompt window's buttons sit on the edge
- **Where:** 900×600, the smallest size allowed.
- **Problem:** the sidebar cuts off after the jars. Back up, Restore and "Saved on this computer" are only reachable by scrolling, and on the Websites page "Import bookmarks" is also cut off. The open-prompt window fills the screen and its Copy button touches the bottom edge. With more blanks it would be pushed out of sight, so you'd scroll to find Copy. *Seen running* (S-01, S-11).
- **Fix:**
  - The sidebar's bottom area (Back up, Restore, saved notice) stays fixed at the bottom of the sidebar, and only the jar list scrolls.
  - In every window, the row of buttons (Delete / Edit / **Copy prompt**) stays fixed at the bottom while the content above scrolls. It gets a 1 px `#E8D9CC` top line and the window's cream background.
  - For window heights under 700 px: window padding 28 → 20 px, title 32 → 26 px.
- **Effort:** Medium. **Risk:** Low to medium. It touches every window's layout, so each window must be checked once.

### 8. You can't see which website card is selected with the keyboard
- **Where:** website cards, and the orange keyboard outline on all cards.
- **Problem:** on website cards the whole card clips anything drawn outside its edge (it does this to round the picture's corners), so the outline is invisible. On other cards the outline is orange `#F2683C` on cream, which is 2.9:1 and below the 3:1 needed. *Judged from code, numbers checked.*
- **Fix:** draw the outline inside the card edge (`outline-offset: -6px`) in dark `#1F2230`, the same as every other keyboard outline in the app.
- **Effort:** Small. **Risk:** Low.

### 9. No right-click menu, and jar editing is hidden
- **Where:** cards and jars.
- **Problem:** Windows users right-click to find actions, and nothing happens on a card or a jar. The jar's edit pencil is invisible until you hover over the exact row (or Tab to it), so many people will never find it. Moving a prompt to another jar takes Open, then Edit, then Jar, then Save. *Seen running* (no menu; the pencil only shows on hover).
- **Fix:** add a right-click menu.
  - **Prompt card:** **Copy prompt** / **Open** / **Edit** / **Move to jar ▸** / **Add to favorites** / — / **Delete…**
  - **Git and website cards:** the same pattern, with their own actions.
  - **Jar:** **Edit jar…** / **Delete jar…**
  - Also show the jar pencil at 40% opacity on the selected jar row.
- **Effort:** Medium. **Risk:** Low. It reuses actions that exist already.

### 10. Wording that is vague or technical on the main path
- **Where:** several places. *Judged from code.* The full list is in section 6.
- **Fix (most important only):**
  - The line under "All prompts": "12 prompts. Pick one, fill the blanks, copy." becomes **"12 prompts"**. Today an empty jar reads "0 prompts. Pick one, fill the blanks, copy."
  - In the open prompt, the heading "Fill in the blanks" becomes **"Fill in the blanks (optional)"**. The placeholder "Leave empty to keep {action}" becomes **"Leave empty to keep it as {action}"**.
  - The toast "Copied. 2 blanks still empty" becomes **"Copied with 2 blanks unchanged"**. Empty blanks are copied as they are, for example {topic}.
  - "Copy clone" becomes **"Copy download command"**, and its toast becomes **"Download command copied"**.
  - "Try a shorter word." becomes **"Try a title, a jar name, or any word from the prompt."**
  - The duplicate notice's "Open it" becomes **"Show saved one"**. Today it could be read as "open in the browser".
  - "Save copied link" (Add menu) becomes **"Use copied link"**. It opens a form; it doesn't save anything.
- **Effort:** Small. **Risk:** Low. The desktop tests may look for some of the old words, so those tests need the same update.

### 11. Small accessibility gaps
- **Where:** various places. *Judged from code, numbers checked.*
- **Fixes:**
  - "No description" and "Filling in details…" are 3.3:1, too faint. Change their color to `#71737D` with no transparency, which gives 4.7:1.
  - The icon-choice tiles, the "Ctrl K" key hint and the website icon frame have borders at 1.4–1.6:1, which are nearly invisible. Change them to `#807A73`.
  - The "New jar" dashed border goes from `#A39B90` to `#807A73`.
  - In the New jar window, the unselected color tiles get a 2 px `#5B5E6C` border so each tile's edge is visible.
  - The "Ctrl K" hint goes from 12 px to 13 px.
  - The Import button looks clickable while it's disabled. Give it 45% opacity, a not-allowed cursor and no hover change.
- **Effort:** Small. **Risk:** Low.

### 12. Hover feedback missing on some clickable things
- **Where:** the Recent / A to Z buttons, the round X close buttons, the color and icon tiles, and underlined links like "Open it" and "Pause". *Judged from code.*
- **Fix:**
  - Sort buttons: hover background `#FCEBDD`.
  - X buttons: hover background `#FCEBDD`.
  - Tiles: hover lifts them 2 px.
  - Links: hover changes the color to `#C8481F`.
  - Dropdown menus get the hand cursor.
- **Effort:** Small. **Risk:** None.

### 13. Ultrawide and maximized: controls drift apart
- **Where:** the main area at 1920 and 2560 px wide.
- **Problem:** search stops at 640 px but the cards run the full width (7 per row at 2560). Recent / A to Z ends up 1,800 px away from the title, and the Add button floats in the middle-left. *Seen running* (U-01).
- **Fix:** limit the main area's content to 1,640 px wide, left-aligned, so the card grid, title and sort stay together (5 cards per row at most). Push the Add button to the right edge of the top bar so it lines up with the card grid's right edge.
- **Effort:** Small. **Risk:** Low.

### 14. Website cards are tall, and cards without a picture waste space
- **Where:** the Websites grid.
- **Problem:** a picture area of 140 px plus the text makes each card about 380 px tall, so only 3 fit at a normal size. Sites without a preview picture fill the whole 140 px area with just the site's small icon, or a single letter when there is no icon. *Seen running* (N-03).
- **Fix:** picture area 140 → 112 px. With no preview picture, make the area 56 px tall, showing the jar color with the site's icon on the left.
- **Effort:** Small. **Risk:** Low.

### 15. Very long titles stretch cards
- **Where:** prompt, git and website cards.
- **Problem:** a 120-character title makes its whole row of cards much taller, because cards in a row share one height. *Seen running* (U-01, N-02).
- **Fix:** card titles show at most 3 lines, then "…". The full title still shows when the item is opened.
- **Effort:** Small. **Risk:** None.

### 16. The window doesn't remember its size and has no dark mode
- **Where:** the app window. *Judged from code; dark mode seen running* (it doesn't change).
- **Problem:** the app always opens at 1280×820 in the default place, even if you maximized it last time. Most Windows apps remember. With Windows set to dark mode, PromptJar stays bright cream.
- **Fix:**
  - Save the size, position and maximized state when the app closes, and restore them when it opens (keeping it on a screen that still exists).
  - Dark mode is a large job; see section 5.
- **Effort:** Small for remembering the size, Large for dark mode. **Risk:** Low.

### 17. The "Copied" toast covers the bottom row of cards
- **Where:** the bottom middle of the window, for 1.8 seconds after a copy.
- **Problem:** at a normal size it sits on top of the bottom row's buttons. *Seen running* (N-23).
- **Fix:** move it to the bottom right of the main area (24 px from the right and bottom edges) instead of the centre.
- **Effort:** Small. **Risk:** None.

## 4. Top 5: biggest gain for least work, in this order

1. **#1 Ask before throwing away typed text.** Protects the app's number-one promise. Small to Medium.
2. **#3 Enter from search, and title matches first.** Ctrl+K, type, Enter, Enter, and the prompt is copied (with blanks: fill them, then Enter). Small.
3. **#2 Smaller headings and gaps.** More prompts on screen in every section. Small; it only changes sizes.
4. **#4 One look for the copy button.** The main action looks the same on every card. Small.
5. **#11 + #8 Accessibility touch-ups.** Visible borders, a visible keyboard outline, a clear disabled button. Small.

Together these are about half a day of work.

## 5. One bolder idea (optional): a compact list view and a dark theme

**Compact list view.** Add a third option, **List**, next to Recent / A to Z. It shows each item as one 52 px row: jar dot, title, the first line of the prompt and a Copy button on the right. About 12 prompts fit at a normal size instead of 6, which suits a library that grows past 50 or 100 prompts. Cards stay the default. Cost: medium, about 1 day, mostly styling plus one new switch. The app would remember which view you chose.

**Dark theme.** A navy-and-ember version that follows Windows' light/dark setting. Background `#1A1C26`, cards `#242734`, text `#F5EEE6`, outlines `#F5EEE6` at 80%, with the jar colors darkened and their text lightened. Cost: large, 1 to 2 days. Every color has to be checked twice, and the website pictures and the jar tiles each need a dark version. Do this only if you work in dark mode yourself.

## 6. Appendix

**A. Full wording list (ChatGPT review, checked by me).** These were left out of #10 on purpose:
- Renaming "Gits" to "GitHub links". Gits is your own name for the section.
- Changing "Back up / Restore" to "Save backup / Replace from backup". Worth considering: "Restore" doesn't say it replaces everything. Your call.
- Delete buttons naming what they delete: "Delete prompt", "Delete git", "Delete saved website", instead of plain "Delete". Small and safe. Add it to #10 if you like.
- "Look up again" becomes "Check for new details".

**B. Not design, but found along the way (worth a separate fix, not part of this audit):**
- After a successful save, "Prompt saved" appears a moment before the file is actually written. If the save then fails, a separate error appears, so nothing is hidden, but the first message was premature.
- A restore can say "Restored" even if saving the restored library then fails.
- Looking up one GitHub link and then a broken one leaves the first link's description in the form.
- If Windows can't open a link in the browser, the app still says "Opening…".
- Pressing Escape while a "Replace your title?" question is open closes the whole website form (this is part of #1's fix).

**C. Screenshots:** in `C:\Users\USER\AppData\Local\Temp\claude\5ca40ce1a610606e\5714800e-67b2-4762-abc0-c91617c1b85f\scratchpad\shots\` (temporary folder; can be re-made with `shoot.cjs` in that folder).

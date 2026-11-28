# Websites section + universal Add: design

Date: 2026-11-28. Status: waiting for Ali's approval.

## Intent
"I want to add a websites section. Basically a library of website URLs. When adding a link, I want to be able to add it to a category, just like the prompts/gits. I want the entry to allow me to paste a link, and then it automatically populates a title and a brief description." - Ali, 2026-11-28
"Also, change the "Add prompt" and "add git" buttons into one universal Add button. Inside it, it gives me the different item options "Prompt, Git, Website"" - Ali, 2026-11-28
Ideas picked: "1, 2, 3, 4, 5, 7". Approaches: "I agree with your picks." - Ali, 2026-11-28

A third library inside PromptJar, next to Prompts and Gits, for websites Ali wants to find again. Pasting a link should do the typing. One Add button replaces the per-section add buttons.

## Goals
- Paste a link -> title and short description fill in (Ali).
- Each website goes in a jar, like prompts and gits (Ali).
- Idea 1: the site's icon on each card (Ali picked).
- Idea 2: the site's preview picture (its share image) on the card (Ali picked).
- Idea 3: Open in browser, Copy link, and "My note" (Ali picked).
- Idea 4: favorites, recently used, search, same as Gits (Ali picked).
- Idea 5: smart Add: a copied link is offered straight away; a GitHub link goes to Git (Ali picked).
- Idea 7: import bookmarks from Chrome and Edge (Ali picked).
- One Add button with Prompt / Git / Website inside (Ali).

## Non-goals
- Dead-link check (idea 6, not picked).
- Sites that need Ali's login: the app never signs in anywhere and never uses his browser's cookies.
- Firefox / other browsers' bookmarks (only Chrome and Edge). Exporting back to the browser.
- Full-page screenshots, reading-later / archived copies of pages.

## Anti-goals
- Anything that puts prompts or gits at risk. Websites go in the same library.json with the same protection.
- The page going online. The page stays offline; only the main process fetches, and only links Ali pasted or imported.
- library.json getting heavy: pictures must NOT live inside library.json (it is rewritten on every save and copied daily for 14 days).
- Running a site's code. Pages are read as plain text; no hidden browser window, no scripts run.
- Sending Ali's links to a third party (no Google favicon service or similar).

## Approaches
**Where websites are saved (one sensible way):** `siteJars` and `sites` in library.json, like `repoJars`/`repos`. A separate file was rejected for the same reason as for Gits: doubled saving/restore logic, and a backup would no longer hold everything.

**Pictures (Ali agreed with Claude's pick A):**
- A. **Saved copy on the PC (picked).** Icon and a shrunk preview picture are downloaded once into Documents\PromptJar\site-images\. Instant, works offline, survives the site changing, included in backups. About 30-80 KB per site.
- B. Load from the site each time. Rejected: the page would need the network, pictures break offline and when sites change.

**Bookmark import (Ali agreed with Claude's pick A):**
- A. **Pick from a list (picked).** Read Chrome's and Edge's bookmark files directly, show folders with tick boxes, each ticked folder becomes a jar or goes into an existing one. Details fill in quietly in the background.
- B. Everything into one "Imported" jar. Rejected: faster to start but leaves a mess to sort.

**Reading a page's details (Claude's call):** plain download of the page HTML from the main process, then read the `<head>` tags. A hidden browser window would catch more script-built sites, but runs the site's code and is much heavier. Rejected.

## Design

### The universal Add button
The orange button reads **Add** in every section. Clicking it (or Ctrl+N) opens a small menu under it:
```
 [+ Add v]
   ┌──────────────────────────────────┐
   │ 🔗 Save copied link              │  <- only when the clipboard holds a link
   │    example.com · Website         │
   ├──────────────────────────────────┤
   │ 1  Prompt                        │
   │ 2  Git                           │
   │ 3  Website                       │
   └──────────────────────────────────┘
```
- Order is fixed (Prompt, Git, Website) so 1/2/3 always mean the same. The current section's item has the keyboard focus when the menu opens, so Add then Enter does what the old button did. (Claude's call: the brainstorm said "current section first"; a fixed order with focus on the current one keeps the 1/2/3 keys stable.)
- Arrow keys, Enter, Esc, and clicking outside work as expected.
- File menu: "Add…" (Ctrl+N) opens the same menu; "Import bookmarks…" is added. The old "Add a prompt" / "Add a git" menu items go.
- The empty-jar "add" button inside a section keeps going straight to that section's form (no menu).

**Smart Add (idea 5).** When the menu opens, the page asks main for the clipboard text (main reads it with `clipboard.readText()`, only at that moment). If it is a single http(s) link, the menu shows "Save copied link" on top, with the focus on it. It opens the Website form with the link filled in, or the Git form if it is a GitHub repo link. Claude's call: the brainstorm said "goes straight to Website". Showing it as the top menu item instead means a link left on the clipboard never hijacks adding a prompt, and it still takes one Enter.

### Switching sections
The sidebar switch becomes three-way: `Prompts | Gits | Websites`. Under Websites: All websites, Favorites, Recently used, the website jars, "New jar", and an "Import bookmarks" link. Starter jars (Claude's call): "Tools", "Inspiration", "Learning", all empty.

### Adding a website
```
 Add a website
 Link          [ https://example.com/page              ]  Looking up... / Found it
               ┌───────────────┐
               │ preview pic   │  (if the site has one)
               └───────────────┘
 Title         [ (icon) Example page title              ]  (filled in, can be changed)
 Description   [ The site's own short description       ]  (filled in, can be changed)
 Jar           [ Tools v ]
 My note       [ why I saved this...                    ]  (optional)
                                       [Cancel] [Save website]
```
- The lookup starts when a link is pasted or typed (short pause after typing). Accepts links with or without `https://`; `example.com` becomes `https://example.com/`. Only http and https.
- Same rules as Gits: title and description fill in only while empty or still holding the last auto text; lookup failures are said in plain words and Ali can still type and save; limits title 120, description 300, note 2000 characters.
- If nothing comes back (login-only sites, sites that block robots), the title becomes the site name (e.g. "instagram.com") and the form says "This site didn't share its details. Type a title if you like."
- A GitHub repo link pasted here: "This is a GitHub repo. Save it as a git instead?" with a button that moves the link into the Git form. A non-GitHub link pasted in the Git form gets the matching offer to save it as a website.
- A link already saved says "Already in <jar>" and offers to open it. Same link = same address after cleaning: lower-case host, no `www.`, no `#part`, no trailing slash, no `utm_*`/`fbclid`/`gclid` tracking bits. (Claude's call) The saved link is the one Ali gave, with `https://` added if missing and the tracking bits removed. The fuller cleaning (no `www.`, no trailing slash, lower-case host) is only used to spot duplicates, because some sites break without `www.`. It is worked out on the fly, not stored.
- Edit form: same fields, plus a small "Look up again" button that refreshes title, description and pictures (asks before replacing typed text). (Claude's call: cheap, and pictures do go stale.)

### Cards and the website view
Card: preview picture on top (if any; otherwise a soft panel in the jar's color with the site's icon or first letter), then jar tag + star, icon + title, domain in small text, description (2 lines), buttons **Open** and **Copy link**. Using either counts for Recently used. Clicking the title opens the website view: big picture, title, link, description, My note, Open, Copy link, Delete (inline "are you sure"), Edit.

### Search
Universal search covers websites too: title, description, note, link/domain and jar name. Results are grouped Prompts / Gits / Websites, current section first. Placeholder: "Search everything".

### Bookmark import (idea 7)
From File > Import bookmarks… or the sidebar link. Opens a dialog:
```
 Import bookmarks
 From  [ Chrome - Ali (Default) v ]      <- every Chrome/Edge profile found
 ☑ Bookmarks bar                 34 links   ->  [ New jar "Bookmarks bar" v ]
 ☐ Bookmarks bar › Design         12 links   ->  [ New jar "Design" v ]
 ☑ Other bookmarks › AI           20 links   ->  [ Tools v ]
 ...
 54 links, 3 already saved will be skipped.          [Cancel] [Import 51]
```
- Every folder is a row of its own showing only its direct links (subfolders are their own rows). Ticking a folder ticks its subfolders; each row can still be changed. Each row goes to a new jar named after the folder (default) or an existing website jar.
- Titles come from the bookmark names. Links that aren't http/https (javascript:, chrome://, file:) are left out. Links already saved, or repeated in the import, are skipped and counted.
- After import, details fill in in the background: one site about every second, in the order imported. A small line in the sidebar shows "Filling in details… 37 of 51" with a Pause button. Sites waiting for details carry a flag in library.json so the fill-in picks up where it stopped after a restart. A fill-in never replaces a title the bookmark had, only an empty one; it adds description and pictures.
- If no Chrome or Edge bookmarks are found, the dialog says so plainly.
- No cap on how many (Claude's call). The import button shows the rough fill-in time ("about 9 minutes to fill in details"), so a big import isn't a surprise.

### Backup / restore
- Backup still writes one .json file; it now also carries the site pictures (base64) so a backup is complete. library.json itself never holds pictures. With pictures shrunk as below (~40 KB each as base64), 1,000 sites is about 45 MB.
- Restore's size limit goes from 50 MB to 500 MB (Claude's call), so a big library's backup always restores.
- Restore only adds pictures to site-images\, written after Ali confirms "Replace library"; it never deletes any. The restore question mentions all three counts.
- Clean-up on start moves pictures nothing uses into site-images\unused\ and deletes them only after 30 days (Claude's call), so a before-restore copy of the library keeps its pictures for a month.
- Daily snapshots stay library.json only (pictures can be fetched again with "Look up again"). (Claude's call: 14 copies of the pictures would waste space.)

## How it's built (for the builder)
- **Data:** `siteJars` (same shape as jars) and `sites`: `{ id, url, title, description, note, jarId, icon, image, fav, lastUsed, created, needsInfo }`. `icon`/`image` are file names inside site-images\ (pattern `^[a-z0-9]+\.(png|jpg)$`) or ''. `normalizeLibrary` adds starter site jars to older files and drops sites whose url isn't valid http(s).
- **Lookup:** IPC `pj:site-info` (text) in main. Fetch with Node's fetch: http/https only, 10 s timeout, at most 5 redirects, read at most the first 1 MB, `User-Agent` of a normal browser plus "PromptJar". Refuse hosts that are this machine or the local network (localhost, 127.x, 10.x, 172.16-31.x, 192.168.x, 169.254.x, ::1, fc00::/7, after DNS lookup). Read: `og:title` / `twitter:title` / `<title>`; `og:description` / `twitter:description` / `meta name=description`; `og:image` / `twitter:image`; icons from `link rel=icon|apple-touch-icon` (biggest), else `/favicon.ico`. Decode HTML entities, collapse spaces, apply limits. Non-HTML links (PDF, image) get the file name as title.
- **Pictures:** downloaded by main (same fetch rules, max 5 MB), decoded with Electron's `nativeImage` (PNG, JPEG, ICO on Windows; others are skipped and the card falls back to the letter), shrunk (icon 64 px, preview 480 px wide JPEG), saved as `<random>.png|jpg` in site-images\. Deleting a site leaves its files to the start-up clean-up (see Backup / restore). The page shows them through a read-only custom protocol (`pjimg://`) that only serves file names matching the pattern from site-images\; the request filter allows that scheme.
- **Clipboard:** IPC `pj:clipboard-link` returns the clipboard text only if it is one http(s) link (else null).
- **Open:** `pj:open-site` opens only http(s) links with `shell.openExternal`.
- **Bookmarks:** main reads `%LOCALAPPDATA%\Google\Chrome\User Data\*\Bookmarks` and `%LOCALAPPDATA%\Microsoft\Edge\User Data\*\Bookmarks` (JSON, read-only; profile names from `Local State`). It returns the folder list with links; never writes there. Fill-in queue runs in the page (it owns the library), calling `pj:site-info` one at a time with ~1 s between calls; it stops while a restore is running.
- **Env for tests:** `PROMPTJAR_BOOKMARKS_DIR` points bookmark discovery at a fake folder; a test-only switch allows a localhost fake site server in the lookup (never in a normal run).
- **Tests:** unit: link cleaning and duplicates, head-tag reading (entities, fallbacks, missing tags), local-address refusal, site cleaning in normalizeLibrary, bookmark file reading. Desktop: Add menu (keys, focus, smart Add with a link / GitHub link on the clipboard), add a website against a fake site server with icon and preview, Open/Copy/favorites/search, import from a fake bookmarks file with background fill-in, backup and restore with pictures, older library files still open.
- Version 0.3.0.

## Left to the builder
Exact message wording, card styling within the existing look, the sidebar progress line's look, how long the lookup waits after typing, image quality settings.

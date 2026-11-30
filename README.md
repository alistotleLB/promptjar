# PromptJar

A playful desktop library for your AI prompts, GitHub repos and websites. Keep everything in colored jars, find it with one search, and copy or open it in one click. In prompts, words in `{curly brackets}` become blanks you fill in before copying.

- **Prompts**: your prompt library, with blanks, favorites and recently used.
- **Gits**: public GitHub repos. Paste a link and the title, description, stars, language and last update fill in by themselves. Open it on GitHub, copy the link or the download (`git clone`) command.
- **Websites**: any web link. Paste a link and the title, description, site icon and preview picture fill in. Open it, copy the link, add your own note. **Import bookmarks** brings in folders from Chrome or Edge; details fill in quietly in the background.

One **Add** button (Ctrl+N) adds any of the three. If a link is on your clipboard, it offers to save it straight away.

![PromptJar](build/icon.png)

## Your library
- Saved on your computer in `Documents\PromptJar\library.json`; website pictures in `Documents\PromptJar\site-images\`. Nothing is sent anywhere. The only network requests are looking up the GitHub and website links you add (never links on your own computer or local network).
- Every save keeps the previous version as `library.json.bak`, and the first save each day keeps a copy in `snapshots\` (last 14 days).
- **Back up** (sidebar) saves everything, website pictures included, to one file. **Restore** brings one back and keeps a copy of what it replaced.

## For developers
```
npm install
npm start                # run from source
npm test                 # unit tests (store, blanks, repo links, site links, page lookup, bookmarks)
npm run test:desktop     # drives the real app with playwright-core
npm run dist:win         # installer + portable exe in release/
```
If `npm install` skips Electron's download, run `node node_modules/electron/install.js`.

Built with Electron. The page is sandboxed with no network access; all disk, GitHub and website access goes through `electron/main.cjs`. Website pictures reach the page through the read-only `pjimg://` scheme.

# PromptJar

A playful desktop library for your AI prompts. Keep prompts in colored jars, find them with search, and copy them in one click. Words in `{curly brackets}` become blanks you fill in before copying.

![PromptJar](build/icon.png)

## Your prompts
- Saved on your computer in `Documents\PromptJar\library.json`. Nothing is sent anywhere.
- Every save keeps the previous version as `library.json.bak`, and the first save each day keeps a copy in `snapshots\` (last 14 days).
- **Back up** (sidebar) saves a copy anywhere you like. **Restore** brings one back and keeps a copy of what it replaced.

## For developers
```
npm install
npm start                # run from source
npm test                 # unit tests (store, blanks)
npm run test:desktop     # drives the real app with playwright-core
npm run dist:win         # installer + portable exe in release/
```
If `npm install` skips Electron's download, run `node node_modules/electron/install.js`.

Built with Electron. The page is sandboxed with no network access; all disk access goes through `electron/main.cjs`.

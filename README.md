# PromptJar

A playful desktop library for your AI prompts. Keep prompts in colored jars, find them with search, and copy them in one click. Words in `{curly brackets}` become blanks you fill in before copying.

**Gits** is a second library for public GitHub repos: paste a link and the title, description, stars, language and last update fill in by themselves. Open it on GitHub, copy the link or the `git clone` command in one click. Search looks through prompts and gits together.

![PromptJar](build/icon.png)

## Your prompts
- Saved on your computer in `Documents\PromptJar\library.json` (prompts and gits). Your library is never sent anywhere; the only network request is asking GitHub's public API about a repo link you paste.
- Every save keeps the previous version as `library.json.bak`, and the first save each day keeps a copy in `snapshots\` (last 14 days).
- **Back up** (sidebar) saves a copy anywhere you like. **Restore** brings one back and keeps a copy of what it replaced.

## For developers
```
npm install
npm start                # run from source
npm test                 # unit tests (store, blanks, repo links)
npm run test:desktop     # drives the real app with playwright-core
npm run dist:win         # installer + portable exe in release/
```
If `npm install` skips Electron's download, run `node node_modules/electron/install.js`.

Built with Electron. The page is sandboxed with no network access; all disk and GitHub access goes through `electron/main.cjs`.

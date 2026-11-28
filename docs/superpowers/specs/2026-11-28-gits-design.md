# Gits section: design

Date: 2026-11-28. Status: waiting for Ali's approval.

## Intent
"I want to add a Gits section. Basically a library of Git repositories." / "I want to use it for public repos .. to create a library for my future reference." - Ali, 2026-11-28

A second library inside PromptJar for public GitHub repos Ali wants to find again later. Pasting a link should do most of the typing.

## Goals
- Paste a GitHub link -> title and short description fill in by themselves (Ali).
- Each repo goes in a category, like prompts go in jars (Ali).
- Idea 1: stars, main language, "last updated" filled in too (Ali picked).
- Idea 2: one-click Open on GitHub, Copy link, Copy download (clone) command (Ali picked).
- Idea 3: "My note": why Ali saved it, his own words, separate from GitHub's description (Ali picked).
- Idea 5: favorites, search, recently used, same as prompts (Ali picked).

## Non-goals
- Private repos, GitHub sign-in, tokens. (Ali: public only.)
- Status tags, refresh button, README preview (ideas 4, 6, 7: not picked).
- Repos from other sites (GitLab etc.).

## Anti-goals
- Anything that puts the prompts at risk. Repos live in the same file and get the same saving protection.
- Opening the app to the internet in general. Only GitHub's repo lookup is allowed.

## Approaches
1. **Same file, second section (picked, Claude's call).** Add `repoJars` and `repos` to library.json. Backup, restore, daily copies and the damaged-file handling cover repos with no new code.
2. Separate repos.json file. Rejected: doubles the saving and restore logic, and a backup would no longer hold everything.
3. Repos as a kind of prompt in the same jars. Rejected: prompts and repos sort differently, and the cards and buttons are different.

## Design
**Switching sections.** A two-way switch at the top of the sidebar: `Prompts | Gits`. Under Gits the sidebar shows All gits, Favorites, Recently used, then the git jars and "New jar". Search, sort and the big orange button ("Add a git") follow the section you're in.

**Categories (Claude's call).** Gits get their own jars, separate from prompt jars, using the same colors, icons and edit/delete dialog. Starter jars: "AI tools", "Video", "Apps and code", all empty. No repos are pre-filled.

**Adding a git.**
```
 Add a git
 GitHub link   [ https://github.com/owner/repo        ]  Looking up... / Found it
 Title         [ repo-name                            ]  (filled in, can be changed)
 Description   [ GitHub's one-line description        ]  (filled in, can be changed)
               ★ 12.3k · Python · updated 2 weeks ago
 Jar           [ AI tools v ]
 My note       [ why I saved this...                  ]  (optional)
                                        [Cancel] [Save git]
```
- The lookup starts as soon as a link is pasted or typed. It accepts `github.com/owner/repo`, with or without `https://`, `www.`, `.git`, or extra parts like `/tree/main`.
- Title and description fill in only while those boxes are empty or still hold the last auto text, so typing in them is never overwritten.
- If the lookup fails (not found, private, offline, GitHub busy), it says so in plain words and Ali can still type the title and save.
- Pasting a repo that's already saved says "Already in <jar>" and offers to open it.
- Limits: title 120, description 300, note 2000 characters.

**Cards.** Jar tag + star, title, description, a small line (stars · language · updated ...), then three buttons: Open on GitHub, Copy link, Copy clone (`git clone https://github.com/owner/repo.git`). Using any of them counts for Recently used. Clicking the title opens the git view: details, My note, the three buttons, Delete (same inline "are you sure") and Edit.

**Search** covers title, description, note, owner/repo, language and jar name.

**Backup / restore.** Unchanged, they already save the whole file. The restore question mentions both counts ("12 prompts and 5 gits").

## How it's built (for the builder)
- Lookup runs in the main process (the page has no network): IPC `pj:repo-info` with the pasted text. Main parses it to owner/repo (GitHub name rules: owner `[A-Za-z0-9-]{1,39}`, repo `[A-Za-z0-9._-]{1,100}`), calls `https://api.github.com/repos/<owner>/<repo>` with a 10 s timeout, and returns only the fields above. The request filter allows exactly that host. `PROMPTJAR_GITHUB_API` can point it at a fake server for tests.
- GitHub allows 60 lookups an hour without sign-in. A "rate limited" answer becomes "GitHub needs a short break, try again in a few minutes".
- Open on GitHub goes through main with `shell.openExternal`, and only for `https://github.com/` links.
- `normalizeLibrary` accepts old files with no repos (adds starter git jars), drops bad repo entries, and keeps everything else as today. A repo is kept if it has a valid GitHub owner/repo and a title.
- Tests: unit tests for link parsing and repo cleaning; desktop tests for adding a git against a fake GitHub server, the three buttons, favorites, search, and switching sections.

## Left to the builder
Exact wording of messages, number formatting (12.3k), "updated" wording, styling within the existing look.

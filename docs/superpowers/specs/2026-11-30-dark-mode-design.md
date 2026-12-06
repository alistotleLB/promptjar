# Dark mode — short design (2026-11-30)

## Intent
Ali wants PromptJar in dark as well as light, with a manual switch and an option to follow Windows
("I'd like the app to have a manual switch, as well as an option to follow windows." - Ali, 2026-11-30).

## Goals
- Three choices: **Match Windows** (default), **Light**, **Dark**. Remembered between runs.
- Match Windows follows Windows live, while the app is open.
- Dark keeps PromptJar's personality: navy-and-ember, chunky outlines, pastel jars (darkened), orange for "create".
- Every text/background pair still passes 4.5:1 contrast (3:1 for outlines and icons), in both themes.
- Window title bar, right-click menus and native dialogs turn dark too.

## Non-goals / anti-goals
- No per-jar or custom colour themes, no "high contrast" theme.
- Light mode must look exactly as it does today (anti-goal: any visible change to light mode).
- No white flash when the app opens in dark mode.

## Approaches (Ali picked A)
- **A. One set of colour names, two sets of values.** All colours in `styles.css` (and the inline SVG art
  colours) become named tokens; dark mode redefines the tokens. The setting drives Electron's
  `nativeTheme.themeSource`, so CSS just uses `prefers-color-scheme` and native parts follow. Picked: each colour
  lives once, new screens get both looks free.
- B. Separate dark stylesheet swapped in. Rejected: every later change made twice; drifts.
- C. CSS invert filter. Rejected: flips pictures and jar colours, looks cheap.

## Decided with Ali
- Switch lives in **View → Theme** (radio: Match Windows / Light / Dark) and as a small **sun/moon button in the
  sidebar footer** next to Back up / Restore.

## Decided with Ali from the mockups (2026-11-30)
Dark values: page `#1A1C26`, sidebar `#20232F`, cards `#262A38`, text `#F5EEE6`, muted `#B4AFA8`,
preview text and search placeholder `#D2CCC4`.
- **Card borders soft:** `#3E4356` at rest. Bright cream outline only for keyboard focus.
- **Card hover:** a 2px lift, the outline brightens to `#565D75`, and a faint dark shadow (`0 2px 0 rgba(0,0,0,.35)`).
  The whole card is clickable (it opens the prompt), so the card keeps this gentle hover.
- **Copy/Fill buttons on cards:** charcoal `#353A4C` with cream text and a `#4A5066` border; hover `#434A61`
  with a cream border (stronger than the card hover, because it's the copy target).
- **Selected items** (section switch, nav, Recent/A to Z) stay cream with navy text.
- **Search bar:** a 1.5px cream outline (80%) and a slim `0 2px 0 #3E4356` bottom edge at rest. With keyboard focus:
  full-cream border, no bottom edge, and ONE cream ring with a thin dark gap (`outline:2px; outline-offset:2px`).
  The same ring is used for every focused control in dark.
- **Jar colours (bg / text on it):** peach `#8A4630/#FFE3D6`, mint `#2E6A4C/#D9F2E3`, butter `#7A6420/#FFF0C2`,
  sky `#2F5688/#E0ECFC`, lilac `#5A4590/#EEE8FB`; pink, sand and sage are lifted to match. `{blank}` chips are
  `#5C4C17/#FBE7A6`.
- **Orange** (+ Add, Save, star, logo) stays as in light.
- **Both themes:** card previews keep the same space, so the buttons line up at the bottom of every card.

## Claude's calls (Ali can overrule)
- Sidebar button cycles Match Windows → Light → Dark; its icon shows the current choice (monitor / sun / moon)
  and its tooltip names it. Keeps the footer compact.
- Palette starts from docs/UI-AUDIT.md section 5: page `#1A1C26`, sidebar slightly lighter, cards `#242734`,
  text `#F5EEE6`, outlines `#F5EEE6` at ~80%. Selected/"ink" buttons flip to cream with navy text.
  Jar colours become deeper versions of the same hues with light text on them. Final values set by a
  contrast check, not by eye alone.
- Website preview pictures are left as-is (they're photos of real sites); only their frame changes.
- Setting stored in the existing `promptjar-settings.json` as `theme: "system" | "light" | "dark"`.
- Window `backgroundColor` set from the theme before showing, to avoid a flash.

## Left to the builder
Exact token names, exact dark hex values (within the contrast rules), the cycle button's icons.

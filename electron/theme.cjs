/* PromptJar's theme choice: 'system' (Match Windows, the default), 'light' or 'dark'.
 * main.cjs feeds it to Electron's nativeTheme.themeSource, which drives the page's prefers-color-scheme
 * (styles.css has the dark values) and the native title bar and menus. Pure functions, no Electron here. */
const THEMES = ['system', 'light', 'dark'];
const THEME_LABELS = { system: 'Match Windows', light: 'Light', dark: 'Dark' };

const normalizeTheme = v => (THEMES.includes(v) ? v : 'system');
const nextTheme = t => THEMES[(THEMES.indexOf(normalizeTheme(t)) + 1) % THEMES.length];
const isDark = (t, osDark) => { t = normalizeTheme(t); return t === 'dark' || (t === 'system' && osDark); };
/* the window's own background before the page draws: same as --bg in styles.css */
const windowBackground = (t, osDark) => (isDark(t, osDark) ? '#16171D' : '#FFF6EE');
/* the minimise / maximise / close buttons drawn over the top-right corner: on the page's --bg, in its --text colour */
const titleBarOverlay = (t, osDark) => (isDark(t, osDark)
  ? { color: '#16171D', symbolColor: '#F4F2EF', height: 40 }
  : { color: '#FFF6EE', symbolColor: '#1F2230', height: 40 });

module.exports = { THEMES, THEME_LABELS, normalizeTheme, nextTheme, windowBackground, titleBarOverlay };

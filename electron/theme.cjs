/* PromptJar's theme choice: 'system' (Match Windows, the default), 'light' or 'dark'.
 * main.cjs feeds it to Electron's nativeTheme.themeSource, which drives the page's prefers-color-scheme
 * (styles.css has the dark values) and the native title bar and menus. Pure functions, no Electron here. */
const THEMES = ['system', 'light', 'dark'];
const THEME_LABELS = { system: 'Match Windows', light: 'Light', dark: 'Dark' };

const normalizeTheme = v => (THEMES.includes(v) ? v : 'system');
const nextTheme = t => THEMES[(THEMES.indexOf(normalizeTheme(t)) + 1) % THEMES.length];
/* the window's own background before the page draws: same as --bg in styles.css */
const windowBackground = (t, osDark) => {
  t = normalizeTheme(t);
  return (t === 'dark' || (t === 'system' && osDark)) ? '#1A1C26' : '#FFF6EE';
};

module.exports = { THEMES, THEME_LABELS, normalizeTheme, nextTheme, windowBackground };

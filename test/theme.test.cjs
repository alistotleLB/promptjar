const test = require('node:test');
const assert = require('assert/strict');
const { normalizeTheme, nextTheme, windowBackground, THEME_LABELS } = require('../electron/theme.cjs');

test('normalizeTheme keeps the three choices and treats anything else as Match Windows', () => {
  for (const t of ['system', 'light', 'dark']) assert.equal(normalizeTheme(t), t);
  for (const t of [undefined, null, 'blue', 5, 'Dark', {}]) assert.equal(normalizeTheme(t), 'system');
});

test('nextTheme cycles Match Windows -> Light -> Dark -> Match Windows', () => {
  assert.equal(nextTheme('system'), 'light');
  assert.equal(nextTheme('light'), 'dark');
  assert.equal(nextTheme('dark'), 'system');
  assert.equal(nextTheme('junk'), 'light');
});

test('windowBackground matches the page background so opening never flashes', () => {
  assert.equal(windowBackground('system', true), '#16171D');
  assert.equal(windowBackground('system', false), '#FFF6EE');
  assert.equal(windowBackground('light', true), '#FFF6EE');
  assert.equal(windowBackground('dark', false), '#16171D');
});

test('labels are the words shown in the app', () => {
  assert.deepEqual(THEME_LABELS, { system: 'Match Windows', light: 'Light', dark: 'Dark' });
});

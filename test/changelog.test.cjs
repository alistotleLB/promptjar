const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { itemsFor, read, compare } = require('../electron/changelog.cjs');

const MD = '# Changelog\n\nIntro line.\n- not an item\n\n## 0.4.0 - 2026-11-30\n\n- Dark mode: pick a theme.\n- `Code` marks go\n\n## 0.3.0 - 2026-11-28\n- Websites\n';

test('items of one version only', () => {
  assert.deepEqual(itemsFor(MD, '0.4.0'), ['Dark mode: pick a theme.', 'Code marks go']);
  assert.deepEqual(itemsFor(MD, '0.3.0'), ['Websites']);
  assert.deepEqual(itemsFor(MD, '9.9.9'), []);
  assert.deepEqual(itemsFor(null, '0.4.0'), []);
});
test('the shipped CHANGELOG has 1 to 5 items for the current version', () => {
  const v = require('../package.json').version;
  const items = read(v);
  assert.ok(items.length >= 1 && items.length <= 5, v + ': ' + items.length + ' items');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8').includes('## ' + v + ' '));
});
test('the CHANGELOG ships inside the app', () => {
  assert.ok(require('../package.json').build.files.includes('CHANGELOG.md'));
});
test('version compare', () => {
  assert.ok(compare('0.4.0', '0.3.0') > 0);
  assert.ok(compare('0.10.0', '0.9.9') > 0);
  assert.ok(compare('1.0.0', '1.0.0') === 0);
  assert.ok(compare('0.3.0', '0.4.0') < 0);
});

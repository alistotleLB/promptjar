const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findProfiles, readFolders } = require('../electron/bookmarks.cjs');

const url = (name, u) => ({ type: 'url', name, url: u });
const folder = (name, children) => ({ type: 'folder', name, children });

function fakeLocalAppData() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-bm-'));
  const chrome = path.join(root, 'Google', 'Chrome', 'User Data');
  fs.mkdirSync(path.join(chrome, 'Default'), { recursive: true });
  fs.mkdirSync(path.join(chrome, 'Profile 2'), { recursive: true });
  fs.writeFileSync(path.join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Ali' }, 'Profile 2': { name: 'Work' } } } }));
  fs.writeFileSync(path.join(chrome, 'Default', 'Bookmarks'), JSON.stringify({ roots: {
    bookmark_bar: folder('Bookmarks bar', [
      url('Example', 'https://example.com/'),
      url('Script', 'javascript:alert(1)'),
      folder('Design', [url('Dribbble', 'https://dribbble.com/?utm_source=x'), url('Settings', 'chrome://settings'), folder('Fonts', [url('Google Fonts', 'https://fonts.google.com/')])]),
    ]),
    other: folder('Other bookmarks', [url('Wiki', 'https://wikipedia.org')]),
    synced: folder('Mobile bookmarks', []),
  } }));
  fs.writeFileSync(path.join(chrome, 'Profile 2', 'Bookmarks'), '{ broken');
  const edge = path.join(root, 'Microsoft', 'Edge', 'User Data', 'Default');
  fs.mkdirSync(edge, { recursive: true });
  fs.writeFileSync(path.join(edge, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: folder('Favorites bar', [url('A', 'https://a.com/')]) } }));
  return root;
}

test('finds Chrome and Edge profiles with their names', () => {
  const root = fakeLocalAppData();
  const p = findProfiles(root);
  assert.deepEqual(p.map(x => x.label), ['Chrome - Ali (Default)', 'Chrome - Work (Profile 2)', 'Edge (Default)']);
  assert.ok(p.every(x => x.id && x.file.endsWith('Bookmarks')));
});

test('no browsers: an empty list, no error', () => {
  assert.deepEqual(findProfiles(fs.mkdtempSync(path.join(os.tmpdir(), 'pj-bm-none-'))), []);
});

test('folders in tree order, each with only its own web links, cleaned', () => {
  const root = fakeLocalAppData();
  const f = readFolders(findProfiles(root)[0].file);
  assert.deepEqual(f.map(x => [x.path, x.depth, x.links.length]), [
    ['Bookmarks bar', 0, 1],
    ['Bookmarks bar › Design', 1, 1],
    ['Bookmarks bar › Design › Fonts', 2, 1],
    ['Other bookmarks', 0, 1],
  ]);
  assert.deepEqual(f[1].links[0], { title: 'Dribbble', url: 'https://dribbble.com/' });
  assert.equal(f[1].name, 'Design');
});

test('a damaged, locked or missing bookmarks file is told apart from "no bookmarks"', t => {
  const root = fakeLocalAppData(), unreadable = { code: 'BOOKMARKS_UNREADABLE' };
  assert.throws(() => readFolders(findProfiles(root)[1].file), unreadable);
  assert.throws(() => readFolders(path.join(root, 'missing')), unreadable);
  const other = path.join(root, 'other.json');
  fs.writeFileSync(other, '{"something":1}');
  assert.throws(() => readFolders(other), unreadable);
  fs.writeFileSync(other, JSON.stringify({ roots: { bookmark_bar: folder('Bookmarks bar', []) } }));
  assert.deepEqual(readFolders(other), [], 'a readable file with nothing in it');
  t.mock.method(fs, 'readFileSync', () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }); });
  assert.throws(() => readFolders(other), unreadable);
});

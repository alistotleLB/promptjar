const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { changesSince, readNews, fetchNews, newsFromLines, isEmpty, compare } = require('../electron/changelog.cjs');

const GENERAL = '- General performance and stability improvements.\n';
const MD = '# Changelog\n\nIntro line.\n- not an item\n\n'
  + '## 0.6.1 - 2027-01-02\n\n' + GENERAL + '\n'
  + '## 0.6.0 - 2027-01-01\n\n- One: a\n- Two: b\n- Three: c\n- Four: d\n- Five: e\n- Six: f\n' + GENERAL + '\n'
  + '## Unreleased\n- hidden\n\n'
  + '## 0.10.0 - 2027-03-01\n- Ten\n\n'
  + '## 0.5.0 - 2026-12-06\n\n- New look\n- `Code` marks go\n' + GENERAL + '\n'
  + '## 0.4.0 - 2026-11-30\n- Dark mode\n';
const versions = news => news.changes.map(c => c.version);
const answers = text => async () => ({ ok: true, text: async () => text });

test('every version after the one the user has, up to the new one, newest first', () => {
  assert.deepEqual(changesSince(MD, '0.4.0', '0.6.1').map(c => c.version), ['0.6.1', '0.6.0', '0.5.0']);
  assert.deepEqual(changesSince(MD, '0.4.0', '0.10.0').map(c => c.version), ['0.10.0', '0.6.1', '0.6.0', '0.5.0']);
  assert.deepEqual(changesSince(MD, '0.4.5', '0.5.0'), [{ version: '0.5.0', items: ['New look', 'Code marks go', 'General performance and stability improvements.'] }]);
  assert.deepEqual(changesSince(MD, '0.6.1', '0.6.1'), []);
});
test('no usable version to start from: only the new version’s own items', () => {
  for (const since of ['', undefined, null, 'junk', '0.5']) assert.deepEqual(changesSince(MD, since, '0.4.0'), [{ version: '0.4.0', items: ['Dark mode'] }]);
  assert.deepEqual(changesSince(MD, '', '9.9.9'), []);
  assert.deepEqual(changesSince(MD, '0.4.0', 'junk'), []);
  assert.deepEqual(changesSince(null, '0.4.0', '0.6.1'), []);
});

/* readNews reads a file, so these use a temporary one */
const withFile = (text, fn) => { const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'pj-log-')), 'CHANGELOG.md'); fs.writeFileSync(f, text); try { fn(f); } finally { fs.rmSync(path.dirname(f), { recursive: true }); } };

test('several skipped versions: a group each, at most 5 items, the general line once at the end', () => withFile(MD, f => {
  const n = readNews('0.4.0', '0.6.1', f);
  assert.equal(n.since, '0.4.0');
  assert.deepEqual(versions(n), ['0.6.0', '0.5.0'], '0.6.1 has only the general line, so it gets no heading');
  assert.deepEqual(n.changes[0].items, ['One: a', 'Two: b', 'Three: c', 'Four: d', 'Five: e']);
  assert.ok(n.general);
  assert.ok(!JSON.stringify(n.changes).includes('General performance'));
}));
test('one version, and a fix-only version', () => withFile(MD, f => {
  assert.deepEqual(readNews('0.4.0', '0.5.0', f), { version: '0.5.0', since: '', changes: [{ version: '0.5.0', items: ['New look', 'Code marks go'] }], general: true });
  assert.deepEqual(readNews('0.6.0', '0.6.1', f), { version: '0.6.1', since: '', changes: [], general: true });
  assert.ok(!isEmpty(readNews('0.6.0', '0.6.1', f)));
}));
test('no CHANGELOG to read: empty, no error', () => {
  assert.ok(isEmpty(readNews('0.4.0', '0.6.1', path.join(__dirname, 'nowhere.md'))));
});

test('before updating: read from the new version’s own tag on GitHub', async () => {
  let asked = '';
  const n = await fetchNews(async url => { asked = url; return { ok: true, text: async () => MD }; }, '0.4.0', '0.6.1');
  assert.equal(asked, 'https://raw.githubusercontent.com/alistotleLB/promptjar/v0.6.1/CHANGELOG.md');
  assert.deepEqual(versions(n), ['0.6.0', '0.5.0']);
});
test('before updating: anything that goes wrong gives null (the release notes are used then)', async () => {
  assert.equal(await fetchNews(async () => ({ ok: false, text: async () => MD }), '0.4.0', '0.6.1'), null);
  assert.equal(await fetchNews(async () => { throw new Error('offline'); }, '0.4.0', '0.6.1'), null);
  assert.equal(await fetchNews(answers('# Nothing here'), '0.4.0', '0.6.1'), null);
  assert.equal(await fetchNews(answers(MD), '0.4.0', '0.7.0'), null, 'a CHANGELOG that says nothing about the new version itself');
  /* GitHub never answers */
  assert.equal(await fetchNews((u, o) => new Promise((res, rej) => { const t = setTimeout(res, 5000); o.signal.addEventListener('abort', () => { clearTimeout(t); rej(o.signal.reason); }); }), '0.4.0', '0.6.1', 50), null);
  /* a strange version number never becomes part of an address */
  let asked = false;
  assert.equal(await fetchNews(async () => { asked = true; }, '0.4.0', '../../other/main'), null);
  assert.equal(asked, false);
});
test('before updating: a CHANGELOG over 1 MB is not read on', async () => {
  const big = MD + 'x'.repeat(2 * 1024 * 1024);
  assert.equal(await fetchNews(answers(big), '0.4.0', '0.6.1'), null);
  let pulled = 0, cancelled = false;
  const endless = new ReadableStream({ pull: c => { pulled++; c.enqueue(pulled === 1 ? new TextEncoder().encode(MD) : new Uint8Array(65536).fill(32)); if (pulled > 200) c.close(); }, cancel: () => { cancelled = true; } });
  assert.equal(await fetchNews(async () => new Response(endless), '0.4.0', '0.6.1'), null);
  assert.ok(cancelled && pulled < 40);
  assert.deepEqual(versions(await fetchNews(async () => new Response('\ufeff' + MD), '0.4.0', '0.6.1')), ['0.6.0', '0.5.0']);
});
test('release notes as the fallback: the newest version only', () => {
  assert.deepEqual(newsFromLines(['Faster search', 'General performance and stability improvements.'], '0.6.1'), { version: '0.6.1', since: '', changes: [{ version: '0.6.1', items: ['Faster search'] }], general: true });
  assert.ok(isEmpty(newsFromLines([], '0.6.1')));
});

test('the shipped CHANGELOG: every version has 1 to 5 items, the current one included', () => {
  const v = require('../package.json').version;
  const all = changesSince(fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'), '0.0.0', v);
  assert.equal(all[0].version, v);
  for (const c of all) assert.ok(c.items.length >= 1 && c.items.length <= 5, c.version + ': ' + c.items.length + ' items');
  assert.ok(!isEmpty(readNews('', v)));
});
test('the CHANGELOG ships inside the app', () => {
  assert.ok(require('../package.json').build.files.includes('CHANGELOG.md'));
});
test('version compare', () => {
  assert.ok(compare('0.4.0', '0.3.0') > 0);
  assert.ok(compare('0.10.0', '0.9.9') > 0);
  assert.ok(compare('1.0.0', '1.0.0') === 0);
  assert.ok(compare('0.3.0', '0.4.0') < 0);
  assert.ok(compare('0.3.0', 'unknown') > 0); /* a damaged settings file */
  assert.ok(compare('0.3.1', '0.3') > 0);
});

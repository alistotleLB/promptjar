const test = require('node:test');
const assert = require('node:assert');
const { whatsNew } = require('../electron/releasenotes.cjs');

test('GitHub HTML list becomes plain lines', () => {
  const html = '<h2>What&#39;s new</h2><ul><li>Faster <strong>search</strong></li><li>Right-click &amp; move to jar</li></ul><p><strong>Full Changelog</strong>: <a href="x">v0.3.0...v0.4.0</a></p>';
  assert.deepEqual(whatsNew(html), ['Faster search', 'Right-click & move to jar']);
});
test('Markdown bullets: links keep their words, headings and changelog link go', () => {
  const md = "## What's new\n- **Bigger** buttons\n* See [the guide](https://x.y)\n\n**Full Changelog**: https://github.com/a/b/compare/v1...v2";
  assert.deepEqual(whatsNew(md), ['Bigger buttons', 'See the guide']);
});
test('plain paragraphs without bullets still show', () => {
  assert.deepEqual(whatsNew('<p>A calmer look.</p><p>Fixes a crash.</p>'), ['A calmer look.', 'Fixes a crash.']);
});
test('a list of notes (several versions) is joined without repeats', () => {
  assert.deepEqual(whatsNew([{ version: '0.5.0', note: '- One\n- Two' }, { version: '0.4.0', note: '- two\n- Three' }]), ['One', 'Two', 'Three']);
});
test('nothing usable gives an empty list; long lines are cut; at most 12', () => {
  assert.deepEqual(whatsNew(null), []);
  assert.deepEqual(whatsNew(''), []);
  assert.ok(whatsNew('- ' + 'word '.repeat(100))[0].length <= 220);
  assert.equal(whatsNew(Array.from({ length: 20 }, (_, i) => '- item ' + i).join('\n')).length, 12);
});
test('script-looking text stays text (tags stripped, nothing executable kept)', () => {
  const r = whatsNew('<ul><li><img src=x onerror=alert(1)>Safe <script>bad()</script>line</li></ul>');
  assert.equal(r.length, 1); assert.ok(!/[<>]/.test(r[0]));
});

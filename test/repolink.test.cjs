const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseRepoUrl, cloneCommand, repoUrl } = require('../src/repolink.js');
const { fetchRepo } = require('../electron/github.cjs');

test('reads the usual ways a repo link is pasted', () => {
  const want = { owner: 'openai', repo: 'whisper' };
  for (const s of ['https://github.com/openai/whisper', 'github.com/openai/whisper', 'http://www.github.com/openai/whisper/',
    '  https://github.com/openai/whisper.git ', 'https://github.com/openai/whisper/tree/main/whisper', 'https://github.com/openai/whisper?tab=readme',
    'https://github.com/openai/whisper#readme', 'git@github.com:openai/whisper.git'])
    assert.deepEqual(parseRepoUrl(s), want, s);
  assert.deepEqual(parseRepoUrl('https://github.com/a-b/my.repo_1'), { owner: 'a-b', repo: 'my.repo_1' });
});

test('refuses things that are not a repo link', () => {
  for (const s of ['', 'hello', 'https://gitlab.com/a/b', 'https://github.com/openai', 'https://github.com/', 'https://evil.com/github.com/a/b',
    'https://github.com.evil.com/a/b', 'https://github.com/-bad/x', 'https://github.com/a/..', 'https://github.com/a/b c', null, undefined, 42])
    assert.equal(parseRepoUrl(s), null, String(s));
});

test('builds the link and the clone command', () => {
  assert.equal(repoUrl('openai', 'whisper'), 'https://github.com/openai/whisper');
  assert.equal(cloneCommand('openai', 'whisper'), 'git clone https://github.com/openai/whisper.git');
});

const fakeFetch = (status, body) => async () => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test('lookup returns only clean fields', async () => {
  const r = await fetchRepo('openai', 'whisper', { fetch: fakeFetch(200, { name: 'whisper', owner: { login: 'openai' }, description: '  Robust\nspeech   recognition ', stargazers_count: 12345, language: 'Python', pushed_at: '2026-10-01T00:00:00Z', secret: 'x' }) });
  assert.deepEqual(r, { ok: true, info: { owner: 'openai', repo: 'whisper', title: 'whisper', description: 'Robust speech recognition', stars: 12345, language: 'Python', pushedAt: Date.parse('2026-10-01T00:00:00Z') } });
});

test('lookup handles missing fields, not found, busy and offline in plain words', async () => {
  const r = await fetchRepo('a', 'b', { fetch: fakeFetch(200, { description: null, language: null }) });
  assert.deepEqual(r.info, { owner: 'a', repo: 'b', title: 'b', description: '', stars: null, language: '', pushedAt: 0 });
  assert.match((await fetchRepo('a', 'b', { fetch: fakeFetch(404, {}) })).error, /private/);
  assert.match((await fetchRepo('a', 'b', { fetch: fakeFetch(403, {}) })).error, /short break/);
  assert.match((await fetchRepo('a', 'b', { fetch: async () => { throw new Error('offline'); } })).error, /internet/);
  assert.match((await fetchRepo('a/b', 'c')).error, /doesn’t look like/);
});

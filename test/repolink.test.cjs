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

const fakeFetch = (status, body) => async () => new Response(JSON.stringify(body), { status });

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

/* a stand-in for api.github.com that notes every address asked */
const api = routes => { const asked = []; return { asked, fetch: async (url, o) => { asked.push(url); assert.equal(o.redirect, 'manual'); const [status, body, headers] = routes(url, asked.length); return new Response(body, { status, headers }); } }; };
const moved = to => [301, null, { location: to }];
const REPO = JSON.stringify({ name: 'new-name', owner: { login: 'new-owner' } });

test('a renamed repo: the redirect is followed and the new owner and name come back', async () => {
  const a = api(url => (url.endsWith('/repositories/7') ? [200, REPO] : moved('https://api.github.com/repositories/7')));
  const r = await fetchRepo('old-owner', 'old-name', { fetch: a.fetch });
  assert.equal(r.ok, true); assert.equal(r.info.owner, 'new-owner'); assert.equal(r.info.repo, 'new-name');
  assert.equal(a.asked.length, 2);
});

test('redirects never leave the GitHub API, and there are at most three', async () => {
  for (const to of ['https://evil.example/repos/a/b', 'http://api.github.com/repos/a/b', 'https://github.com/a/b', 'https://api.github.com.evil.example/x', 'https://u:p@api.github.com/x']) {
    const a = api(url => (url === 'https://api.github.com/repos/a/b' ? moved(to) : [200, REPO]));
    assert.equal((await fetchRepo('a', 'b', { fetch: a.fetch })).ok, false, to);
    assert.equal(a.asked.length, 1, to);
  }
  const round = api(() => moved('https://api.github.com/round'));
  assert.equal((await fetchRepo('a', 'b', { fetch: round.fetch })).ok, false);
  assert.equal(round.asked.length, 4, 'the first ask and three redirects');
  const three = api((url, n) => (n <= 3 ? moved('/hop/' + n) : [200, REPO]));
  assert.equal((await fetchRepo('a', 'b', { fetch: three.fetch })).ok, true);
});

test('an answer over 1 MB is not read on', async () => {
  const big = api(() => [200, JSON.stringify({ name: 'b', description: 'x'.repeat(2 * 1024 * 1024) })]);
  const r = await fetchRepo('a', 'b', { fetch: big.fetch });
  assert.equal(r.ok, false); assert.match(r.error, /unexpected/);
});

test('a signal stops the lookup', async () => {
  const stop = new AbortController();
  const hang = (url, { signal }) => new Promise((res, rej) => { const t = setTimeout(() => res(new Response(REPO)), 3000); signal.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason); }); });
  setTimeout(() => stop.abort(), 50);
  const t = Date.now();
  assert.equal((await fetchRepo('a', 'b', { fetch: hang, signal: stop.signal })).ok, false);
  assert.ok(Date.now() - t < 1500);
  let asked = false;
  assert.equal((await fetchRepo('a', 'b', { fetch: async () => { asked = true; }, signal: AbortSignal.abort() })).ok, false);
  assert.equal(asked, false);
});

test('a GitHub link may be as long as any other link (2,000 characters)', () => {
  assert.deepEqual(parseRepoUrl('https://github.com/a/b/tree/' + 'x'.repeat(1500)), { owner: 'a', repo: 'b' });
  assert.equal(parseRepoUrl('https://github.com/a/b/tree/' + 'x'.repeat(2100)), null);
});

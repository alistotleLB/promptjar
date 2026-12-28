/* Looks up a public GitHub repo (no sign-in). Runs in the main process only; the page never touches the network.
 * PROMPTJAR_GITHUB_API can point it at a fake server for the tests (source runs only). */
const { validName } = require('../src/repolink.js');
const { devEnv } = require('./devonly.cjs');
const { readCapped } = require('./changelog.cjs');

const API = (devEnv('PROMPTJAR_GITHUB_API') || 'https://api.github.com').replace(/\/+$/, '');
const LIMITS = { title: 120, description: 300, language: 40 };
const MAX_HOPS = 3, MAX_REPLY = 1024 * 1024;

/* only these fields ever leave this file, cleaned. owner and repo are GitHub's own present names (a renamed or moved
 * repo answers under its new ones) */
function pickInfo(j, owner, repo) {
  const o = j && j.owner && typeof j.owner.login === 'string' ? j.owner.login : owner;
  const r = j && typeof j.name === 'string' ? j.name : repo;
  const ok = validName(o, r);
  const pushed = Date.parse(j && (j.pushed_at || j.updated_at));
  return {
    owner: ok ? o : owner,
    repo: ok ? r : repo,
    title: (ok ? r : repo).slice(0, LIMITS.title),
    description: (typeof j.description === 'string' ? j.description.replace(/\s+/g, ' ').trim() : '').slice(0, LIMITS.description),
    stars: Number.isFinite(j.stargazers_count) && j.stargazers_count >= 0 ? Math.floor(j.stargazers_count) : null,
    language: typeof j.language === 'string' ? j.language.slice(0, LIMITS.language) : '',
    pushedAt: Number.isFinite(pushed) ? pushed : 0,
  };
}

/* GitHub's redirects (a renamed repo) are followed by hand, so none can lead anywhere but the API's own address.
 * opts.signal (an AbortSignal) stops the lookup. */
async function fetchRepo(owner, repo, opts) {
  if (!validName(owner, repo)) return { ok: false, error: 'That doesn’t look like a GitHub repo link.' };
  const doFetch = (opts && opts.fetch) || fetch;
  const limit = AbortSignal.timeout((opts && opts.timeout) || 10000);
  const signal = opts && opts.signal ? AbortSignal.any([limit, opts.signal]) : limit;
  let res;
  try {
    const home = new URL(API).origin;
    let url = API + '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
    for (let hop = 0; ; hop++) {
      signal.throwIfAborted();
      res = await doFetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PromptJar' }, redirect: 'manual', signal });
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      const to = res.headers && res.headers.get('location');
      if (res.body) res.body.cancel().catch(() => {});
      const next = to ? new URL(to, url) : null;
      if (!next || hop >= MAX_HOPS || next.origin !== home || next.username || next.password) break; /* said below, by its number */
      url = next.href;
    }
  } catch (e) {
    return { ok: false, error: 'Couldn’t reach GitHub. Check your internet connection, or type the title yourself.' };
  }
  if (res.status === 404) return { ok: false, error: 'GitHub doesn’t know this repo. The link may be wrong, or the repo is private.' };
  if (res.status === 403 || res.status === 429) return { ok: false, error: 'GitHub needs a short break. Try again in a few minutes, or type the title yourself.' };
  if (!res.ok) return { ok: false, error: 'GitHub didn’t answer properly (' + res.status + '). You can type the title yourself.' };
  let j;
  try { j = JSON.parse(await readCapped(res, MAX_REPLY)); } catch (e) { j = null; } /* too long counts as unexpected */
  if (!j || typeof j !== 'object') return { ok: false, error: 'GitHub sent something unexpected. You can type the title yourself.' };
  return { ok: true, info: pickInfo(j, owner, repo) };
}

module.exports = { fetchRepo, pickInfo };

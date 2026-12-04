/* Looks up a public GitHub repo (no sign-in). Runs in the main process only; the page never touches the network.
 * PROMPTJAR_GITHUB_API can point it at a fake server for the tests (source runs only). */
const { validName } = require('../src/repolink.js');
const { devEnv } = require('./devonly.cjs');

const API = (devEnv('PROMPTJAR_GITHUB_API') || 'https://api.github.com').replace(/\/+$/, '');
const LIMITS = { title: 120, description: 300, language: 40 };

/* only these fields ever leave this file, cleaned */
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

async function fetchRepo(owner, repo, opts) {
  if (!validName(owner, repo)) return { ok: false, error: 'That doesn’t look like a GitHub repo link.' };
  const doFetch = (opts && opts.fetch) || fetch;
  let res;
  try {
    res = await doFetch(API + '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo), {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PromptJar' },
      redirect: 'follow',
      signal: AbortSignal.timeout((opts && opts.timeout) || 10000),
    });
  } catch (e) {
    return { ok: false, error: 'Couldn’t reach GitHub. Check your internet connection, or type the title yourself.' };
  }
  if (res.status === 404) return { ok: false, error: 'GitHub doesn’t know this repo. The link may be wrong, or the repo is private.' };
  if (res.status === 403 || res.status === 429) return { ok: false, error: 'GitHub needs a short break. Try again in a few minutes, or type the title yourself.' };
  if (!res.ok) return { ok: false, error: 'GitHub didn’t answer properly (' + res.status + '). You can type the title yourself.' };
  let j;
  try { j = await res.json(); } catch (e) { j = null; }
  if (!j || typeof j !== 'object') return { ok: false, error: 'GitHub sent something unexpected. You can type the title yourself.' };
  return { ok: true, info: pickInfo(j, owner, repo) };
}

module.exports = { fetchRepo, pickInfo };

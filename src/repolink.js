/* GitHub repo links: turn whatever was pasted into { owner, repo }, and back into links.
 * Accepts github.com/owner/repo with or without https://, www., a trailing .git or extra parts (/tree/main, ?tab=...),
 * and git@github.com:owner/repo.git. Names follow GitHub's rules, so nothing odd can reach a URL.
 * Used by the page (as window.PJRepoLink), the main process and the tests (as a CommonJS module). */
(function (root) {
  const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  const REPO = /^[A-Za-z0-9._-]{1,100}$/;

  function validName(owner, repo) {
    return typeof owner === 'string' && typeof repo === 'string' && OWNER.test(owner) && REPO.test(repo) && repo !== '.' && repo !== '..';
  }

  function parseRepoUrl(text) {
    let s = String(text == null ? '' : text).trim();
    if (!s || s.length > 2000) return null;
    let m = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s);
    if (!m) {
      s = s.replace(/^(?:https?:\/\/)?(?:www\.)?/i, '');
      m = /^github\.com\/([^/?#\s]+)\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(s);
    }
    if (!m) return null;
    const owner = m[1], repo = m[2].replace(/\.git$/i, '');
    return validName(owner, repo) ? { owner, repo } : null;
  }

  const repoUrl = (owner, repo) => 'https://github.com/' + owner + '/' + repo;
  const cloneCommand = (owner, repo) => 'git clone ' + repoUrl(owner, repo) + '.git';
  const sameRepo = (a, b) => !!a && !!b && a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();

  const api = { parseRepoUrl, validName, repoUrl, cloneCommand, sameRepo };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PJRepoLink = api;
})(typeof window !== 'undefined' ? window : globalThis);

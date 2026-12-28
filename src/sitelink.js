/* Website links: clean what was pasted into a link worth saving, and spot the same site saved twice.
 * Used by the page (as window.PJSiteLink), the main process and the tests (as a CommonJS module). */
(function (root) {
  const MAX = 2000;
  const TRACKING = /^(utm_[a-z0-9_]*|fbclid|gclid|mc_eid|mc_cid|igshid)$/i;

  /* a link to save, or null. Adds https:// when there is no scheme and drops tracking bits. The #part stays: in many
   * web apps it is the actual page (#/project/42). Only a "jump to this text" highlight (#:~:text=) is dropped. */
  function normalizeSiteUrl(text) {
    let s = String(text == null ? '' : text).trim();
    if (!s || s.length > MAX || /\s/.test(s)) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
    else if (/^[a-z0-9.-]+\.[a-z]{2,}:\d+/i.test(s)) s = 'https://' + s; /* example.com:8080 is a host, not a scheme */
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname;
    if (!host || !(host === 'localhost' || /\.[a-z0-9-]{2,}$/i.test(host) || /^\[.*\]$/.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host))) return null;
    if (u.username || u.password) return null;
    if (/^#?:~:/.test(u.hash) || u.hash === '#') u.hash = '';
    else if (u.hash.includes(':~:')) u.hash = u.hash.slice(0, u.hash.indexOf(':~:'));
    /* tracking bits are cut out of the query as written, so what stays is not encoded again */
    const parts = u.search.slice(1).split('&');
    const kept = parts.filter(p => !TRACKING.test(new URLSearchParams('&' + p).keys().next().value || ''));
    if (kept.length < parts.length) u.search = kept.join('&') ? '?' + kept.join('&') : '';
    let out = u.toString();
    /* a lone "?" with nothing after it goes; "??" and more are a query of their own and stay */
    if (!u.search && !out.includes('#') && out.endsWith('?')) out = out.slice(0, -1);
    return out.length > MAX ? null : out;
  }

  /* same key = same site: ignores www., case of the host, a trailing slash, http vs https and the order of
   * differently-named query parameters (the order of repeated ones counts).
   * A #part that is a page of a web app (#/… or #!…) counts; a jump to a spot on the page (#top) doesn't. */
  function siteKey(url) {
    const n = normalizeSiteUrl(url);
    if (!n) return '';
    const u = new URL(n);
    const q = new URLSearchParams([...u.searchParams.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).toString(); /* by name only; encoded, so a=1&b=2 and a=1%26b%3D2 stay apart */
    const route = /^#[/!]/.test(u.hash) ? u.hash : '';
    return u.hostname.replace(/^www\./, '') + (u.port ? ':' + u.port : '') + u.pathname.replace(/\/+$/, '') + (q ? '?' + q : '') + route;
  }

  function siteDomain(url) {
    const n = normalizeSiteUrl(url);
    return n ? new URL(n).hostname.replace(/^www\./, '') : '';
  }

  const isSameSite = (a, b) => { const ka = siteKey(a); return !!ka && ka === siteKey(b); };

  const api = { normalizeSiteUrl, siteKey, siteDomain, isSameSite };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PJSiteLink = api;
})(typeof window !== 'undefined' ? window : globalThis);

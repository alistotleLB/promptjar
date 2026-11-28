/* Looks up a website's title, description, preview picture and icons by reading the page's <head>.
 * Runs in the main process only; the page never touches the network. No site code is ever run.
 * Never talks to this computer or the local network (checked after DNS, on every redirect).
 * PROMPTJAR_ALLOW_LOCAL_SITES=1 lifts that for the tests' fake sites only. */
const dns = require('dns');
const net = require('net');
const { normalizeSiteUrl, siteDomain } = require('../src/sitelink.js');

const LIMITS = { title: 120, description: 300 };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 PromptJar';
const LOCAL_ERROR = 'PromptJar doesn’t look up links on this computer or your local network. You can type the title yourself.';

/* ---------- addresses ---------- */
function isPrivateAddress(ip) {
  let a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) a = mapped[1];
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return x === 0 || x === 10 || x === 127 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224;
  }
  if (net.isIPv6(a)) return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a);
  return true; /* not an address at all: refuse */
}
const localAllowed = () => process.env.PROMPTJAR_ALLOW_LOCAL_SITES === '1';

async function hostIsPrivate(hostname, lookup) {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (net.isIP(h)) return isPrivateAddress(h);
  const list = await lookup(h);
  return !list.length || list.some(r => isPrivateAddress(r.address));
}
const dnsLookup = h => dns.promises.lookup(h, { all: true });

/* ---------- fetching ---------- */
async function readCapped(res, maxBytes) {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value)); size += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, maxBytes);
}

/* GET with the local-network check on every hop. -> { ok, status, finalUrl, contentType, body } or { ok:false, error } */
async function safeFetch(url, opts = {}) {
  const lookup = opts.lookup || dnsLookup;
  const doFetch = opts.fetch || fetch;
  const maxBytes = opts.maxBytes || 1024 * 1024;
  const signal = AbortSignal.timeout(opts.timeout || 10000);
  let current = url;
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const u = new URL(current);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'That link isn’t a web page.' };
      if (!localAllowed()) {
        let priv;
        try { priv = await hostIsPrivate(u.hostname, lookup); } catch (e) { return { ok: false, error: 'Couldn’t find that site. Check the link, or type the title yourself.' }; }
        if (priv) return { ok: false, error: LOCAL_ERROR };
      }
      const res = await doFetch(current, { redirect: 'manual', signal, headers: { 'User-Agent': UA, Accept: opts.accept || 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en,*;q=0.5' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), current).toString();
        if (res.body) res.body.cancel().catch(() => {});
        continue;
      }
      const body = await readCapped(res, maxBytes);
      return { ok: true, status: res.status, finalUrl: current, contentType: (res.headers.get('content-type') || '').toLowerCase(), body };
    }
    return { ok: false, error: 'That link sends you round in circles (too many redirects).' };
  } catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return { ok: false, error: 'That site took too long to answer. You can type the title yourself.' };
    return { ok: false, error: 'Couldn’t reach that site. Check your internet connection, or type the title yourself.' };
  }
}

/* ---------- reading the <head> ---------- */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·', copy: '©', reg: '®', trade: '™', bull: '•', laquo: '«', raquo: '»' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
const clean = (s, n) => decodeEntities(String(s || '')).replace(/\s+/g, ' ').trim().slice(0, n);

function attrs(tag) {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) out[m[1].toLowerCase()] = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5];
  return out;
}
function absolute(href, base) {
  if (!href || !String(href).trim()) return '';
  try { const u = new URL(decodeEntities(String(href).trim()), base); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : ''; }
  catch (e) { return ''; }
}

/* -> { title, description, image, icons: [{ href, size }] (biggest first), siteName } */
function readHead(html, baseUrl) {
  const end = html.search(/<\/head\s*>|<body[\s>]/i);
  const head = end > 0 ? html.slice(0, end) : html.slice(0, 300000);
  const metas = {};
  let base = baseUrl;
  const baseTag = /<base\s[^>]*>/i.exec(head);
  if (baseTag) { const b = absolute(attrs(baseTag[0]).href || '', baseUrl); if (b) base = b; }
  for (const m of head.matchAll(/<meta\s[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (key && a.content !== undefined && !(key in metas)) metas[key] = a.content;
  }
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const icons = [];
  for (const m of head.matchAll(/<link\s[^>]*>/gi)) {
    const a = attrs(m[0]);
    const rel = (a.rel || '').toLowerCase().split(/\s+/);
    if (!a.href || !(rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed'))) continue;
    const href = absolute(a.href, base);
    if (!href || /\.svg(\?|$)/i.test(href)) continue; /* SVG icons can't be shrunk safely */
    const sz = /(\d+)x\d+/i.exec(a.sizes || '');
    const size = sz ? Number(sz[1]) : rel.some(r => r.startsWith('apple-touch-icon')) ? 180 : 16;
    if (!icons.some(i => i.href === href)) icons.push({ href, size });
  }
  icons.sort((x, y) => y.size - x.size);
  const pick = (...keys) => { for (const k of keys) if (metas[k] && clean(metas[k], 1000)) return metas[k]; return ''; };
  return {
    title: clean(pick('og:title', 'twitter:title') || (t ? t[1] : ''), LIMITS.title),
    description: clean(pick('og:description', 'twitter:description', 'description'), LIMITS.description),
    image: absolute(pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src') || '', base) || '',
    icons,
    siteName: clean(pick('og:site_name', 'application-name'), LIMITS.title),
  };
}

function decodeBody(buf, contentType) {
  let cs = (/charset=([\w-]+)/i.exec(contentType || '') || [])[1];
  if (!cs) cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1')) || [])[1];
  try { return new TextDecoder(cs || 'utf-8').decode(buf); } catch (e) { return new TextDecoder('utf-8').decode(buf); }
}

/* -> { ok:true, info:{ url, title, description, imageUrl, iconUrls, empty } } or { ok:false, error } */
async function fetchSiteInfo(link, opts = {}) {
  const url = normalizeSiteUrl(link);
  if (!url) return { ok: false, error: 'That doesn’t look like a web link yet.' };
  const r = await safeFetch(url, opts);
  if (!r.ok) return r;
  const finalUrl = r.finalUrl;
  const domain = siteDomain(finalUrl) || siteDomain(url);
  const favicon = (() => { try { return new URL('/favicon.ico', finalUrl).toString(); } catch (e) { return ''; } })();
  const blank = { url: finalUrl, title: domain, description: '', imageUrl: '', iconUrls: favicon ? [favicon] : [], empty: true };
  if (r.status === 404 || r.status === 410) return { ok: false, error: 'That page wasn’t found (' + r.status + '). Check the link, or type the title yourself.' };
  if (r.status >= 400) return { ok: true, info: blank }; /* blocked robots, login walls: the site name will do */
  if (!/html|xml/.test(r.contentType) && r.contentType) {
    const last = decodeURIComponent(new URL(finalUrl).pathname.split('/').filter(Boolean).pop() || '');
    return { ok: true, info: { ...blank, title: clean(last, LIMITS.title) || domain, empty: !last } };
  }
  const h = readHead(decodeBody(r.body, r.contentType), finalUrl);
  const iconUrls = h.icons.map(i => i.href);
  if (favicon && !iconUrls.includes(favicon)) iconUrls.push(favicon);
  return { ok: true, info: { url: finalUrl, title: h.title || h.siteName || domain, description: h.description, imageUrl: h.image, iconUrls, empty: !h.title && !h.description } };
}

module.exports = { readHead, isPrivateAddress, safeFetch, fetchSiteInfo, decodeEntities };

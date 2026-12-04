/* Looks up a website's title, description, preview picture and icons by reading the page's <head>.
 * Runs in the main process only; the page never touches the network. No site code is ever run.
 * Never talks to this computer or the local network: the address is checked before asking and again at the
 * moment of connecting (so a name can't switch to a local address in between), on every redirect.
 * PROMPTJAR_ALLOW_LOCAL_SITES=1 lifts that for the tests' fake sites only (source runs; the installed app ignores it). */
const dns = require('dns');
const os = require('os');
const { devEnv } = require('./devonly.cjs');
const net = require('net');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const { normalizeSiteUrl, siteDomain } = require('../src/sitelink.js');

const LIMITS = { title: 120, description: 300 };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 PromptJar';
const LOCAL_ERROR = 'PromptJar doesn’t look up links on this computer or your local network. You can type the title yourself.';

/* ---------- addresses ---------- */
function v4Private(a) {
  const [x, y] = a.split('.').map(Number);
  return x === 0 || x === 10 || x === 127 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224;
}
/* '::ffff:7f00:1' -> [0,0,0,0,0,0xffff,0x7f00,1]; a dotted IPv4 tail is folded into the last two groups */
function v6Groups(a) {
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (tail) { const [p, q, r, s] = tail[1].split('.').map(Number); a = a.slice(0, -tail[1].length) + ((p << 8) | q).toString(16) + ':' + ((r << 8) | s).toString(16); }
  const parts = a.split('::');
  const h = parts[0] ? parts[0].split(':') : [];
  const t = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
  const fill = parts.length > 1 ? 8 - h.length - t.length : 0;
  return [...h, ...Array(Math.max(0, fill)).fill('0'), ...t].map(x => parseInt(x || '0', 16));
}
const v4Of = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
function isPrivateAddress(ip) {
  const a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (net.isIPv4(a)) return v4Private(a);
  if (!net.isIPv6(a)) return true; /* not an address at all: refuse */
  const g = v6Groups(a);
  const zero = (from, to) => g.slice(from, to).every(x => x === 0);
  if (zero(0, 8) || (zero(0, 7) && g[7] === 1)) return true;                 /* :: and ::1 */
  if ((g[0] & 0xfe00) === 0xfc00) return true;                               /* fc00::/7 private */
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; /* link-local, old site-local */
  if ((g[0] & 0xff00) === 0xff00) return true;                               /* multicast */
  /* IPv4 hidden inside IPv6: mapped (::ffff:a.b.c.d), compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d), 6to4 (2002:AABB:CCDD::) */
  if (zero(0, 5) && (g[5] === 0xffff || g[5] === 0)) return v4Private(v4Of(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return v4Private(v4Of(g[6], g[7]));
  if (g[0] === 0x2002) return v4Private(v4Of(g[1], g[2]));
  return false;
}
/* this computer's own addresses (a public IPv6 address of this PC is still this PC), compared in one written form */
const canon = ip => { const a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, ''); return net.isIPv6(a) ? v6Groups(a).join(':') : a; };
function isOwnAddress(ip) {
  const c = canon(ip);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (canon(i.address) === c) return true;
  return false;
}
const blocked = ip => isPrivateAddress(ip) || isOwnAddress(ip);
const localAllowed = () => devEnv('PROMPTJAR_ALLOW_LOCAL_SITES') === '1';
const isLocalName = h => h === 'localhost' || h.endsWith('.localhost');

/* the lookup gives up when the whole request's time is up (a stuck name server must not hold the form or the import) */
function untilAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((res, rej) => {
    if (signal.aborted) { rej(signal.reason); return; }
    const stop = () => rej(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    promise.then(v => { signal.removeEventListener('abort', stop); res(v); }, e => { signal.removeEventListener('abort', stop); rej(e); });
  });
}
async function hostIsPrivate(hostname, lookup, signal) {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (isLocalName(h)) return true;
  if (net.isIP(h)) return blocked(h);
  const list = await untilAborted(lookup(h), signal);
  return !list.length || list.some(r => blocked(r.address));
}
const dnsLookup = h => dns.promises.lookup(h, { all: true });

/* the lookup used while connecting: refuses local answers, so the address checked is the address used */
function guardedLookup(lookup) {
  return (hostname, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    lookup(hostname).then(list => {
      if (!localAllowed() && (!list.length || list.some(r => blocked(r.address)))) { const e = new Error('local address'); e.code = 'PJ_LOCAL'; cb(e); return; }
      if (!list.length) { const e = new Error('not found'); e.code = 'ENOTFOUND'; cb(e); return; }
      if (options && options.all) cb(null, list.map(r => ({ address: r.address, family: r.family })));
      else cb(null, list[0].address, list[0].family);
    }, err => cb(err));
  };
}

/* ---------- fetching ---------- */
/* one GET, no redirects followed. -> { status, location, contentType, body } */
function requestOnce(url, { lookup, signal, headers, maxBytes }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', headers: { ...headers, 'Accept-Encoding': 'gzip, deflate, br' }, lookup: guardedLookup(lookup), signal });
    req.on('error', reject);
    req.on('response', res => {
      const status = res.statusCode || 0;
      const location = res.headers.location || '';
      const contentType = String(res.headers['content-type'] || '').toLowerCase();
      if (status >= 300 && status < 400 && location) { res.resume(); req.destroy(); resolve({ status, location, contentType, body: Buffer.alloc(0) }); return; }
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0, done = false;
      const finish = () => { if (done) return; done = true; req.destroy(); resolve({ status, location: '', contentType, body: Buffer.concat(chunks).subarray(0, maxBytes) }); };
      stream.on('data', c => { chunks.push(c); size += c.length; if (size >= maxBytes) finish(); });
      stream.on('end', finish);
      stream.on('error', e => { if (size) finish(); else if (!done) { done = true; reject(e); } });
    });
    req.end();
  });
}
/* the tests' stand-in for fetch(): same answer shape as requestOnce */
async function viaFetch(doFetch, url, { signal, headers, maxBytes }) {
  const res = await doFetch(url, { redirect: 'manual', signal, headers });
  const location = res.headers.get('location') || '';
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const body = Buffer.from(await res.arrayBuffer()).subarray(0, maxBytes);
  return { status: res.status, location, contentType, body };
}

/* GET with the local-network check on every hop. -> { ok, status, finalUrl, contentType, body } or { ok:false, error } */
async function safeFetch(url, opts = {}) {
  const lookup = opts.lookup || dnsLookup;
  const maxBytes = opts.maxBytes || 1024 * 1024;
  const signal = AbortSignal.timeout(opts.timeout || 10000);
  const headers = { 'User-Agent': UA, Accept: opts.accept || 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en,*;q=0.5' };
  let current = url;
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const u = new URL(current);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'That link isn’t a web page.' };
      if (!localAllowed()) {
        let priv;
        try { priv = await hostIsPrivate(u.hostname, lookup, signal); }
        catch (e) { if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw e; return { ok: false, error: 'Couldn’t find that site. Check the link, or type the title yourself.' }; }
        if (priv) return { ok: false, error: LOCAL_ERROR };
      }
      const r = opts.fetch ? await viaFetch(opts.fetch, current, { signal, headers, maxBytes }) : await requestOnce(current, { lookup, signal, headers, maxBytes });
      if (r.status >= 300 && r.status < 400 && r.location) { current = new URL(r.location, current).toString(); continue; }
      return { ok: true, status: r.status, finalUrl: current, contentType: r.contentType, body: r.body };
    }
    return { ok: false, error: 'That link sends you round in circles (too many redirects).' };
  } catch (e) {
    if (e && e.code === 'PJ_LOCAL') return { ok: false, error: LOCAL_ERROR };
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return { ok: false, error: 'That site took too long to answer. You can type the title yourself.' };
    return { ok: false, error: 'Couldn’t reach that site. Check your internet connection, or type the title yourself.' };
  }
}

/* the work's answer, or the fallback if it takes longer than ms (or fails) */
function withDeadline(promise, ms, fallback) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise(r => { timer = setTimeout(() => r(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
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
  let cs = (/charset=["']?([\w-]+)/i.exec(contentType || '') || [])[1];
  if (!cs) {
    cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1')) || [])[1];
    if (cs && /^utf-?16/i.test(cs)) cs = 'utf-8'; /* a page that can say so in plain text isn't UTF-16 (HTML rule) */
  }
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
    const raw = new URL(finalUrl).pathname.split('/').filter(Boolean).pop() || '';
    let last = raw; try { last = decodeURIComponent(raw); } catch (e) { /* a stray % : keep it as it is */ }
    return { ok: true, info: { ...blank, title: clean(last, LIMITS.title) || domain, empty: !last } };
  }
  const h = readHead(decodeBody(r.body, r.contentType), finalUrl);
  const iconUrls = h.icons.map(i => i.href);
  if (favicon && !iconUrls.includes(favicon)) iconUrls.push(favicon);
  return { ok: true, info: { url: finalUrl, title: h.title || h.siteName || domain, description: h.description, imageUrl: h.image, iconUrls, empty: !h.title && !h.description } };
}

module.exports = { readHead, isPrivateAddress, isOwnAddress, safeFetch, fetchSiteInfo, decodeEntities, withDeadline };

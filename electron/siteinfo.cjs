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
/* everything the IANA special-purpose registries don't call an ordinary public address */
const V4_SPECIAL = new net.BlockList();
for (const [a, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) V4_SPECIAL.addSubnet(a, bits, 'ipv4');
/* inside 2000::/3, where public IPv6 lives (everything outside it is refused): protocol assignments and documentation,
 * less the few of those that are public */
const V6_SPECIAL = new net.BlockList();
for (const [a, bits] of [['2001::', 23], ['2001:db8::', 32], ['3fff::', 20]]) V6_SPECIAL.addSubnet(a, bits, 'ipv6');
const V6_PUBLIC = new net.BlockList();
for (const [a, bits] of [['2001:1::1', 128], ['2001:1::2', 128], ['2001:1::3', 128], ['2001:3::', 32], ['2001:4:112::', 48], ['2001:20::', 28], ['2001:30::', 28]]) V6_PUBLIC.addSubnet(a, bits, 'ipv6');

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
/* IPv4 hidden inside IPv6: mapped (::ffff:a.b.c.d), compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d), 6to4 (2002:AABB:CCDD::).
 * '' when there is none. */
function embeddedV4(g) {
  const zero = (from, to) => g.slice(from, to).every(x => x === 0);
  if (zero(0, 5) && (g[5] === 0xffff || g[5] === 0)) return v4Of(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return v4Of(g[6], g[7]);
  if (g[0] === 0x2002) return v4Of(g[1], g[2]);
  return '';
}
const bare = ip => String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
function isPrivateAddress(ip) {
  const a = bare(ip);
  if (net.isIPv4(a)) return V4_SPECIAL.check(a, 'ipv4');
  if (!net.isIPv6(a)) return true; /* not an address at all: refuse */
  const g = v6Groups(a), v4 = embeddedV4(g);
  if (v4) return V4_SPECIAL.check(v4, 'ipv4'); /* also :: and ::1 */
  if ((g[0] & 0xe000) !== 0x2000) return true; /* private, link-local, multicast, discard, local NAT64 and so on */
  return V6_SPECIAL.check(a, 'ipv6') && !V6_PUBLIC.check(a, 'ipv6');
}
/* this computer's own addresses (a public IPv6 address of this PC is still this PC), compared in one written form */
const canon = ip => { const a = bare(ip); if (!net.isIPv6(a)) return a; const g = v6Groups(a); return embeddedV4(g) || g.join(':'); };
function isOwnAddress(ip) {
  const c = canon(ip);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (canon(i.address) === c) return true;
  return false;
}
const blocked = ip => isPrivateAddress(ip) || isOwnAddress(ip);
/* some VPN and proxy programs answer every name with a stand-in address from 198.18.0.0/15 and pass the traffic on
 * themselves. That is fine as the answer for a name, only while this computer has such a program's own network connection
 * (it has an address in that range too), and never as an address typed in a link. */
const VPN_STAND_IN = new net.BlockList();
VPN_STAND_IN.addSubnet('198.18.0.0', 15, 'ipv4');
const standIn = ip => net.isIPv4(bare(ip)) && VPN_STAND_IN.check(bare(ip), 'ipv4');
const vpnHere = () => Object.values(os.networkInterfaces()).some(list => (list || []).some(i => standIn(i.address)));
const blockedAnswer = ip => blocked(ip) && !(standIn(ip) && !isOwnAddress(ip) && vpnHere());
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
  return !list.length || list.some(r => blockedAnswer(r.address));
}
const dnsLookup = h => dns.promises.lookup(h, { all: true });

/* the lookup used while connecting: refuses local answers, so the address checked is the address used */
function guardedLookup(lookup) {
  return (hostname, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    lookup(hostname).then(list => {
      if (!localAllowed() && (!list.length || list.some(r => blockedAnswer(r.address)))) { const e = new Error('local address'); e.code = 'PJ_LOCAL'; cb(e); return; }
      if (!list.length) { const e = new Error('not found'); e.code = 'ENOTFOUND'; cb(e); return; }
      if (options && options.all) cb(null, list.map(r => ({ address: r.address, family: r.family })));
      else cb(null, list[0].address, list[0].family);
    }, err => cb(err));
  };
}

/* ---------- fetching ---------- */
/* the same rules for every address asked (the first link, each redirect, picture links): a web address with a real host
 * and no name or password in it. -> a URL, or null */
function webUrl(link) {
  let u;
  try { u = new URL(link); } catch (e) { return null; }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || u.href.length > 8000) return null;
  const h = u.hostname;
  return h === 'localhost' || /\.[a-z0-9-]{2,}$/i.test(h) || /^\[.*\]$/.test(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h) ? u : null;
}

/* one GET, no redirects followed. -> { status, location, contentType, body }
 * The one signal covers all of it (name look-up, headers, body, unpacking). A reply that ends early is an error, never
 * half a page; at the size limit both the download and the unpacking stop. */
function requestOnce(url, { lookup, signal, headers, maxBytes }) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', headers: { ...headers, 'Accept-Encoding': 'gzip, deflate, br' }, lookup: guardedLookup(lookup) });
    let res = null, stream = null, done = false;
    const settle = (err, value) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', onAbort);
      if (stream && stream !== res) { res.unpipe(stream); stream.destroy(); }
      if (res) res.destroy();
      req.destroy();
      if (err) reject(err); else resolve(value);
    };
    const onAbort = () => settle(signal.reason);
    const cut = () => settle(new Error('the reply ended early'));
    signal.addEventListener('abort', onAbort);
    req.on('error', e => settle(e));
    req.on('close', () => { if (!res) cut(); });
    req.on('response', reply => {
      res = reply;
      const status = res.statusCode || 0;
      const location = res.headers.location || '';
      const contentType = String(res.headers['content-type'] || '').toLowerCase();
      res.on('error', e => settle(e));
      if (status >= 300 && status < 400 && location) { settle(null, { status, location, contentType, body: Buffer.alloc(0) }); return; }
      res.on('aborted', cut);
      res.on('close', () => { if (!res.complete) cut(); }); /* the unpacker is never told by itself */
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0;
      const whole = () => ({ status, location: '', contentType, body: Buffer.concat(chunks).subarray(0, maxBytes) });
      stream.on('data', c => { if (done) return; chunks.push(c); size += c.length; if (size >= maxBytes) settle(null, whole()); });
      stream.on('end', () => { if (stream === res && !res.complete) cut(); else settle(null, whole()); });
      if (stream !== res) stream.on('error', e => settle(e));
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

/* GET with the local-network check on every hop. -> { ok, status, finalUrl, contentType, body } or { ok:false, error }
 * opts.timeout is for the whole thing; opts.signal (an AbortSignal) stops it at once. */
async function safeFetch(url, opts = {}) {
  const lookup = opts.lookup || dnsLookup;
  const maxBytes = opts.maxBytes || 1024 * 1024;
  const limit = AbortSignal.timeout(opts.timeout || 10000);
  const signal = opts.signal ? AbortSignal.any([limit, opts.signal]) : limit;
  const headers = { 'User-Agent': UA, Accept: opts.accept || 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en,*;q=0.5' };
  let current = url;
  try {
    for (let hop = 0; hop <= 5; hop++) {
      if (signal.aborted) throw signal.reason;
      const u = webUrl(current);
      if (!u) return { ok: false, error: 'That link isn’t a web page.' };
      if (!localAllowed()) {
        let priv;
        try { priv = await hostIsPrivate(u.hostname, lookup, signal); }
        catch (e) { if (signal.aborted) throw e; return { ok: false, error: 'Couldn’t find that site. Check the link, or type the title yourself.' }; }
        if (priv) return { ok: false, error: LOCAL_ERROR };
      }
      const r = opts.fetch ? await untilAborted(viaFetch(opts.fetch, current, { signal, headers, maxBytes }), signal) : await requestOnce(current, { lookup, signal, headers, maxBytes });
      if (r.status >= 300 && r.status < 400 && r.location) { current = new URL(r.location, current).toString(); continue; }
      return { ok: true, status: r.status, finalUrl: current, contentType: r.contentType, body: r.body };
    }
    return { ok: false, error: 'That link sends you round in circles (too many redirects).' };
  } catch (e) {
    if (opts.signal && opts.signal.aborted) return { ok: false, error: 'The lookup was stopped.' };
    if (e && e.code === 'PJ_LOCAL') return { ok: false, error: LOCAL_ERROR };
    if (signal.aborted) return { ok: false, error: 'That site took too long to answer. You can type the title yourself.' };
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

/* The tags of the <head>, found by reading the page once from left to right: a hostile page costs no more than an
 * ordinary one. Comments and what is inside <script> and <style> are skipped, a ">" inside quotes stays part of the
 * value, and it stops at </head> or <body. */
const ATTRS = new Set(['property', 'name', 'itemprop', 'content', 'rel', 'href', 'sizes']); /* the only ones read */
const space = c => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
const letter = c => (c | 32) >= 97 && (c | 32) <= 122;
function scanHead(html, onTag) {
  const n = html.length;
  const closing = { title: /<\/title(?=[\s/>])/gi, script: /<\/script(?=[\s/>])/gi, style: /<\/style(?=[\s/>])/gi };
  let noTitleEnd = false, i = 0;
  const nameEnd = j => { while (j < n) { const c = html.charCodeAt(j); if (space(c) || c === 47 || c === 62) break; j++; } return j; };
  const skipSpace = j => { while (j < n && space(html.charCodeAt(j))) j++; return j; };
  const to = (find, from) => { const at = html.indexOf(find, from); return at < 0 ? n : at + find.length; };
  while (i < n) {
    const p = html.indexOf('<', i);
    if (p < 0) return;
    const c = html.charCodeAt(p + 1);
    if (html.startsWith('<!--', p)) { i = to('-->', p + 2); continue; }
    if (c === 33 || c === 63) { i = to('>', p + 2); continue; } /* <!DOCTYPE …>, <?xml …?> */
    if (c === 47 && letter(html.charCodeAt(p + 2))) {
      const e = nameEnd(p + 2);
      if (html.slice(p + 2, e).toLowerCase() === 'head') return;
      i = to('>', e); continue;
    }
    if (!letter(c)) { i = p + 1; continue; }
    let j = nameEnd(p + 1);
    const tag = html.slice(p + 1, j).toLowerCase();
    if (tag === 'body') return;
    const a = {};
    let closed = false;
    while (j < n) {
      let ch = html.charCodeAt(j);
      if (space(ch) || ch === 47) { j++; continue; }
      if (ch === 62) { closed = true; j++; break; }
      let e = j + 1;
      while (e < n) { ch = html.charCodeAt(e); if (space(ch) || ch === 47 || ch === 62 || ch === 61) break; e++; }
      const name = html.slice(j, e).toLowerCase();
      j = skipSpace(e);
      if (html.charCodeAt(j) !== 61) continue; /* no value */
      j = skipSpace(j + 1);
      const q = html.charCodeAt(j);
      let value;
      if (q === 34 || q === 39) {
        const end = html.indexOf(html[j], j + 1);
        if (end < 0) return; /* the rest of the page is inside the quotes */
        value = html.slice(j + 1, end); j = end + 1;
      } else {
        let end = j;
        while (end < n) { const k = html.charCodeAt(end); if (space(k) || k === 62) break; end++; }
        value = html.slice(j, end); j = end;
      }
      if (ATTRS.has(name)) a[name] = value;
    }
    if (!closed) return;
    i = j;
    if (tag === 'script' || tag === 'style') {
      closing[tag].lastIndex = j;
      const m = closing[tag].exec(html);
      if (!m) return;
      i = m.index;
    } else if (tag === 'title') {
      let inner;
      if (!noTitleEnd) {
        closing.title.lastIndex = j;
        const m = closing.title.exec(html);
        if (m) { inner = html.slice(j, m.index); i = m.index; } else noTitleEnd = true; /* never looked for twice */
      }
      if (inner !== undefined) onTag(tag, a, inner);
    } else onTag(tag, a);
  }
}
function absolute(href, base) {
  if (!href || !String(href).trim()) return '';
  try { const u = new URL(decodeEntities(String(href).trim()), base); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : ''; }
  catch (e) { return ''; }
}

const META = new Set(['og:title', 'twitter:title', 'og:description', 'twitter:description', 'description', 'og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'og:site_name', 'application-name']);
const MAX_ICONS = 100;

/* -> { title, description, image, icons: [{ href, size }] (biggest first), siteName } */
function readHead(html, baseUrl) {
  const metas = {}, links = [];
  let baseTag = null, title = null;
  scanHead(String(html), (tag, a, inner) => {
    if (tag === 'meta') {
      const key = (a.property || a.name || a.itemprop || '').toLowerCase();
      if (META.has(key) && a.content !== undefined && !(key in metas)) metas[key] = a.content;
    } else if (tag === 'link') {
      const rel = (a.rel || '').toLowerCase().split(/\s+/);
      if (links.length < MAX_ICONS && a.href && (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed'))) links.push({ rel, href: a.href, sizes: (a.sizes || '').slice(0, 100) });
    } else if (tag === 'base') { if (!baseTag) baseTag = a; }
    else if (tag === 'title' && title === null) title = inner;
  });
  const base = (baseTag && absolute(baseTag.href || '', baseUrl)) || baseUrl;
  const icons = [], seen = new Set();
  for (const a of links) {
    const href = absolute(a.href, base);
    if (!href || seen.has(href) || /\.svg(\?|$)/i.test(href)) continue; /* SVG icons can't be shrunk safely */
    seen.add(href);
    const sz = /(\d+)x\d+/i.exec(a.sizes);
    const size = sz ? Number(sz[1]) : a.rel.some(r => r.startsWith('apple-touch-icon')) ? 180 : 16;
    icons.push({ href, size });
  }
  icons.sort((x, y) => y.size - x.size);
  const pick = (...keys) => { for (const k of keys) if (metas[k] && clean(metas[k], 1000)) return metas[k]; return ''; };
  return {
    title: clean(pick('og:title', 'twitter:title') || title || '', LIMITS.title),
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

/* -> { ok:true, info:{ url, title, description, imageUrl, iconUrls, empty } } or { ok:false, error }
 * opts.signal (an AbortSignal) stops the lookup at once. */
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
  /* busy or broken for the moment: worth another try later (the bookmark fill-in does that) */
  if ([408, 425, 429].includes(r.status) || r.status >= 500) return { ok: false, error: 'That site isn’t answering properly right now (' + r.status + '). Try again later, or type the title yourself.' };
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

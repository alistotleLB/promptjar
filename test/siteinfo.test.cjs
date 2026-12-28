const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const zlib = require('zlib');
const os = require('os');
const { readHead, isPrivateAddress, isOwnAddress, safeFetch, fetchSiteInfo, withDeadline } = require('../electron/siteinfo.cjs');

let server, base;
const PAGES = {
  '/full': `<!doctype html><html><head><base href="/sub/"><title>Plain title</title>
    <meta property="og:title" content="OG &amp; title"><meta name="description" content="Meta description">
    <meta property="og:description" content="OG description"><meta property="og:image" content="img/big.jpg">
    <link rel="icon" href="/fav16.png" sizes="16x16"><link rel="apple-touch-icon" href="/touch.png">
    <link rel="icon" sizes="64x64" href="/fav64.png"></head><body>hi</body></html>`,
  '/title': '<html><head><title>  A &amp; B&#39;s\n   page &#x2014; x </title><meta name=description content=Short></head></html>',
  '/bare': '<html><body>No head here</body></html>',
};
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/big') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Big</title>' + 'x'.repeat(3 * 1024 * 1024)); return; }
    if (req.url === '/redir') { res.writeHead(302, { location: '/full' }); res.end(); return; }
    if (req.url === '/file.pdf') { res.writeHead(200, { 'content-type': 'application/pdf' }); res.end('%PDF'); return; }
    if (req.url === '/latin') { res.writeHead(200, { 'content-type': 'text/html; charset="iso-8859-1"' }); res.end(Buffer.from('<title>café</title>', 'latin1')); return; }
    if (req.url === '/u16') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<meta charset="utf-16"><title>Plain page</title>'); return; }
    if (req.url === '/a%zz.pdf') { res.writeHead(200, { 'content-type': 'application/pdf' }); res.end('%PDF'); return; }
    if (req.url === '/gone') { res.writeHead(404, { 'content-type': 'text/html' }); res.end('nope'); return; }
    if (req.url === '/blocked') { res.writeHead(403, { 'content-type': 'text/html' }); res.end('robots go away'); return; }
    const p = PAGES[req.url];
    res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); res.end(p || 'not found');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1';
});
after(() => { server.close(); delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES; });

test('readHead: og tags win, relative links resolved against <base>, biggest icon first', () => {
  const h = readHead(PAGES['/full'], 'https://ex.com/page');
  assert.equal(h.title, 'OG & title');
  assert.equal(h.description, 'OG description');
  assert.equal(h.image, 'https://ex.com/sub/img/big.jpg');
  assert.deepEqual(h.icons.map(i => i.href), ['https://ex.com/touch.png', 'https://ex.com/fav64.png', 'https://ex.com/fav16.png']);
});

test('readHead: entities decoded and spaces collapsed; unquoted attributes read', () => {
  const h = readHead(PAGES['/title'], 'https://ex.com/');
  assert.equal(h.title, 'A & B\'s page — x');
  assert.equal(h.description, 'Short');
});

test('readHead: nothing there gives empty strings, never throws', () => {
  const h = readHead('<html><body>', 'https://ex.com/');
  assert.equal(h.title, ''); assert.equal(h.description, ''); assert.equal(h.image, ''); assert.deepEqual(h.icons, []);
  assert.equal(readHead('<meta property="og:image" content="javascript:alert(1)">', 'https://ex.com/').image, '');
});

test('isPrivateAddress knows the local network', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.1.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::5', '::ffff:127.0.0.1'])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700::1111'])
    assert.equal(isPrivateAddress(ip), false, ip);
});

test('fetchSiteInfo: full page found, icon list ends with /favicon.ico', async () => {
  const r = await fetchSiteInfo(base + '/redir');
  assert.equal(r.ok, true);
  assert.equal(r.info.title, 'OG & title');
  assert.equal(r.info.url, base + '/full');
  assert.equal(r.info.imageUrl, base + '/sub/img/big.jpg');
  assert.equal(r.info.iconUrls.at(-1), base + '/favicon.ico');
});

test('fetchSiteInfo: page without details gives the site name and empty:true', async () => {
  const r = await fetchSiteInfo(base + '/bare');
  assert.equal(r.ok, true); assert.equal(r.info.empty, true); assert.equal(r.info.title, '127.0.0.1');
  const b = await fetchSiteInfo(base + '/blocked');
  assert.equal(b.ok, true); assert.equal(b.info.empty, true);
});

test('fetchSiteInfo: a missing page is a plain-words error', async () => {
  const r = await fetchSiteInfo(base + '/gone');
  assert.equal(r.ok, false); assert.match(r.error, /wasn’t found/);
});

test('fetchSiteInfo: a file that is not a page uses its file name', async () => {
  const r = await fetchSiteInfo(base + '/file.pdf');
  assert.equal(r.ok, true); assert.equal(r.info.title, 'file.pdf');
});

test('a big page is cut at 1 MB, not failed', async () => {
  const r = await fetchSiteInfo(base + '/big');
  assert.equal(r.ok, true); assert.equal(r.info.title, 'Big');
});

test('local addresses are refused unless the test switch is on', async () => {
  delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    const r = await fetchSiteInfo(base + '/full');
    assert.equal(r.ok, false); assert.match(r.error, /this computer or your local network/);
    /* a public name that redirects to a local address is refused at the redirect */
    const fakeLookup = async host => (host === 'public.example' ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]);
    const fakeFetch = async url => (url.startsWith('http://public.example') ? new Response(null, { status: 302, headers: { location: base + '/full' } }) : new Response('<title>leak</title>', { headers: { 'content-type': 'text/html' } }));
    const f = await safeFetch('http://public.example/', { lookup: fakeLookup, fetch: fakeFetch });
    assert.equal(f.ok, false); assert.match(f.error, /this computer or your local network/);
  } finally { process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1'; }
});

test('review #1: IPv4 hidden inside IPv6 (hex forms) is local too', () => {
  for (const ip of ['::ffff:7f00:1', '::ffff:c0a8:101', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::a00:1', 'ff02::1', 'fec0::1', '[::ffff:7f00:1]'])
    assert.equal(isPrivateAddress(ip), true, ip);
  assert.equal(isPrivateAddress('::ffff:808:808'), false, 'mapped 8.8.8.8 is public');
});

test('review #1: a bracketed mapped address in the link is refused', async () => {
  delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    const r = await fetchSiteInfo(base.replace('127.0.0.1', '[::ffff:127.0.0.1]') + '/full');
    assert.equal(r.ok, false); assert.match(r.error, /this computer or your local network/);
  } finally { process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1'; }
});

test('review #2: the address is checked when connecting, so a name that changes its answer is refused', async () => {
  delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    let calls = 0;
    const lookup = async () => (++calls === 1 ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]);
    const port = new URL(base).port;
    const r = await safeFetch('http://rebind.test:' + port + '/full', { lookup });
    assert.equal(r.ok, false); assert.match(r.error, /this computer or your local network/);
  } finally { process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1'; }
});

test('review #3: withDeadline gives the fallback when the work is too slow', async () => {
  const slow = new Promise(r => setTimeout(() => r('late'), 500));
  assert.equal(await withDeadline(slow, 50, 'fallback'), 'fallback');
  assert.equal(await withDeadline(Promise.resolve('quick'), 50, 'fallback'), 'quick');
  assert.equal(await withDeadline(Promise.reject(new Error('x')), 50, 'fallback'), 'fallback');
});

test('review #4: a quoted charset is read; utf-16 in a meta tag is read as utf-8', async () => {
  assert.equal((await fetchSiteInfo(base + '/latin')).info.title, 'café');
  assert.equal((await fetchSiteInfo(base + '/u16')).info.title, 'Plain page');
});

test('review #6: a stray % in a file link does not break the lookup', async () => {
  const r = await fetchSiteInfo(base + '/a%zz.pdf');
  assert.equal(r.ok, true); assert.equal(r.info.title, 'a%zz.pdf');
});

test('this computer’s own addresses are refused too (a public IPv6 address of this PC is still this PC)', () => {
  const own = Object.values(require('os').networkInterfaces()).flat().map(i => i.address);
  for (const ip of own) assert.equal(isOwnAddress(ip), true, ip);
  assert.equal(isOwnAddress('8.8.8.8'), false);
});

test('a name server that never answers: the lookup still gives up on time', async () => {
  const saved = process.env.PROMPTJAR_ALLOW_LOCAL_SITES; delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    const t = Date.now();
    const r = await safeFetch('https://stuck.example/', { lookup: () => new Promise(() => {}), timeout: 300 });
    assert.equal(r.ok, false);
    assert.match(r.error, /too long/);
    assert.ok(Date.now() - t < 2000);
  } finally { if (saved !== undefined) process.env.PROMPTJAR_ALLOW_LOCAL_SITES = saved; }
});

/* a server that answers each request the way `handler` says, for the length of one test */
async function withServer(handler, fn) {
  const s = http.createServer(handler);
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  try { await fn('http://127.0.0.1:' + s.address().port); } finally { s.closeAllConnections(); s.close(); }
}
const PAGE = Buffer.from('<html><head><title>Hello</title></head>' + require('crypto').randomBytes(40000).toString('hex'));
const PACK = { gzip: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync };
/* "still waiting" instead of a test that never ends */
const within = (ms, work) => withDeadline(work, ms, 'still waiting');

test('a reply that ends early is a quick, clean error: plain and compressed, however the line is cut', async () => {
  await withServer((req, res) => {
    const [, enc, how] = req.url.split('/');
    const body = PACK[enc] ? PACK[enc](PAGE) : PAGE;
    const head = { 'content-type': 'text/html', ...(PACK[enc] ? { 'content-encoding': enc } : {}) };
    if (how !== 'short') head['content-length'] = body.length; /* 'short': chunked, and the last chunk never comes */
    res.writeHead(200, head);
    res.write(body.subarray(0, Math.floor(body.length / 2)));
    setTimeout(() => (how === 'reset' ? req.socket.resetAndDestroy() : req.socket.end()), 30);
  }, async url => {
    for (const enc of ['plain', 'gzip', 'deflate', 'br']) for (const how of ['end', 'reset', 'short']) {
      const r = await within(4000, safeFetch(url + '/' + enc + '/' + how, { timeout: 3000 }));
      assert.notEqual(r, 'still waiting', enc + ' ' + how);
      assert.equal(r.ok, false, enc + ' ' + how);
      assert.match(r.error, /Couldn’t reach/, enc + ' ' + how);
    }
  });
});

test('compressed data that stops in the middle is an error even when the reply itself looks finished', async () => {
  await withServer((req, res) => {
    const enc = req.url.slice(1), body = PACK[enc](PAGE);
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': enc });
    res.end(body.subarray(0, Math.floor(body.length / 2)));
  }, async url => {
    for (const enc of ['gzip', 'deflate', 'br']) assert.equal((await within(4000, safeFetch(url + '/' + enc, { timeout: 3000 }))).ok, false, enc);
  });
});

test('whole compressed pages are still read', async () => {
  await withServer((req, res) => {
    const enc = req.url.slice(1);
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': enc });
    res.end(PACK[enc](PAGE));
  }, async url => {
    for (const enc of ['gzip', 'deflate', 'br']) {
      const r = await safeFetch(url + '/' + enc);
      assert.equal(r.ok, true, enc); assert.ok(r.body.equals(PAGE), enc);
    }
  });
});

test('one time limit covers a body that trickles forever', async () => {
  let timer;
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
    const z = zlib.createGzip(); z.pipe(res);
    timer = setInterval(() => { z.write('x'); z.flush(); }, 20);
    res.on('close', () => clearInterval(timer));
  }, async url => {
    const r = await within(4000, safeFetch(url + '/', { timeout: 300 }));
    assert.equal(r.ok, false); assert.match(r.error, /too long/);
  });
  clearInterval(timer);
});

test('at the size limit the download and the unpacking both stop', async t => {
  let unpacked = null;
  const real = zlib.createGunzip;
  t.mock.method(zlib, 'createGunzip', (...a) => (unpacked = real(...a)));
  const big = zlib.gzipSync(Buffer.alloc(64 * 1024 * 1024)); /* 64 KB that unpack to 64 MB */
  await withServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); res.end(big); }, async url => {
    const r = await safeFetch(url + '/', { maxBytes: 100000 });
    assert.equal(r.ok, true); assert.equal(r.body.length, 100000);
    assert.equal(unpacked.destroyed, true, 'the unpacker is stopped');
    const after = unpacked.bytesWritten;
    await new Promise(done => setTimeout(done, 100));
    assert.equal(unpacked.bytesWritten, after, 'and takes in no more');
  });
});

test('a signal stops a lookup at once: before it starts, while waiting, and in the middle of the page', async () => {
  await withServer((req, res) => {
    if (req.url === '/silent') return;
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); res.write(zlib.gzipSync(PAGE).subarray(0, 100));
  }, async url => {
    const early = await within(2000, fetchSiteInfo(url + '/silent', { signal: AbortSignal.abort() }));
    assert.equal(early.ok, false); assert.match(early.error, /stopped/);
    for (const where of ['/silent', '/half']) {
      const stop = new AbortController(); setTimeout(() => stop.abort(), 100);
      const t = Date.now(), r = await within(3000, fetchSiteInfo(url + where, { signal: stop.signal }));
      assert.equal(r.ok, false, where); assert.match(r.error, /stopped/, where);
      assert.ok(Date.now() - t < 1500, where);
    }
  });
});

test('special-purpose addresses are refused; ordinary public ones are not', () => {
  for (const ip of ['192.0.0.8', '192.0.2.1', '192.88.99.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '240.0.0.1', '255.255.255.255',
    '64:ff9b:1::1', '100::1', '100:0:0:1::1', '2001:db8::1', '2001::1', '2001:2::1', '3fff::1', '5f00::1', '::ffff:198.18.0.1', '64:ff9b::192.0.2.1', '2002:cb00:7109::1', '::ffff:0:7f00:1', '4000::1'])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['192.0.1.1', '192.0.3.1', '198.17.255.255', '198.20.0.1', '203.0.114.1', '100.128.0.1', '192.31.196.1', '223.255.255.255', '93.184.216.34',
    '2001:4860:4860::8888', '2a00:1450:4001::1', '2620:4f:8000::1', '2001:1::1', '2001:20::1', '::ffff:93.184.216.34', '64:ff9b::5db8:d822'])
    assert.equal(isPrivateAddress(ip), false, ip);
});

test('a redirect or picture link is held to the same rules as the first link', async () => {
  const asked = [];
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const redirectTo = to => async u => { asked.push(u); return u === 'https://start.example/' ? new Response(null, { status: 302, headers: { location: to } }) : new Response('x'); };
  delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    for (const bad of ['https://user:pass@other.example/', 'https://intranet/', 'ftp://other.example/', 'http://198.18.0.1/'])
      assert.equal((await safeFetch('https://start.example/', { lookup, fetch: redirectTo(bad) })).ok, false, bad);
    assert.equal(asked.length, 4, 'none of the bad addresses was asked');
    assert.equal((await safeFetch('https://me@start.example/', { lookup, fetch: redirectTo('/x') })).ok, false, 'a picture link with a name in it');
    assert.equal((await safeFetch('https://start.example/', { lookup, fetch: redirectTo('https://fine.example/') })).ok, true);
  } finally { process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1'; }
});

test('readHead: comments, scripts and styles are ignored', () => {
  const h = readHead('<head><!-- <title>Old</title><meta property="og:title" content="Older"> --><script>var t = "<title>No</title></head>";</script>'
    + '<style>a::after{content:"<meta name=description content=No>"}</style><title>Real</title><meta name="description" content="Yes"></head>', 'https://ex.com/');
  assert.equal(h.title, 'Real'); assert.equal(h.description, 'Yes');
  assert.equal(readHead('<!--><title>After an empty comment</title>', 'https://ex.com/').title, 'After an empty comment');
});

test('readHead: a ">" inside quotes is part of the value', () => {
  const h = readHead('<meta data-x="a>b" property="og:title" content="A > B"><meta name="description" content=\'x -> y\'><link data-t="1>0" rel="icon" href="/i.png">', 'https://ex.com/');
  assert.equal(h.title, 'A > B'); assert.equal(h.description, 'x -> y');
  assert.deepEqual(h.icons.map(i => i.href), ['https://ex.com/i.png']);
});

test('readHead takes the same short time whatever a hostile page holds', () => {
  const MB = 1024 * 1024, fill = s => s.repeat(Math.ceil(MB / s.length)).slice(0, MB);
  const pages = ['<meta ', '<meta a="', '<', '</', '</x', '<!--', '<!', '<title>', '<script>', '<a ', '<meta a=1 ', '&', '<base ', '<link rel=icon ', '<meta property=og:title content=x>'].map(s => [s, fill(s) + '</head>']);
  pages.push(['many icons', Array.from({ length: 30000 }, (_, i) => '<link rel=icon href=i' + i + '>').join('')]);
  pages.push(['long sizes', '<link rel=icon href=a sizes="' + fill('1') + '">']);
  for (const [name, page] of pages) {
    let ms = Infinity; /* the best of five: a busy PC can hold up any single one */
    for (let i = 0; i < 5 && ms >= 100; i++) { const t = performance.now(); readHead(page, 'https://ex.com/'); ms = Math.min(ms, performance.now() - t); }
    assert.ok(ms < 100, name + ' took ' + Math.round(ms) + ' ms');
  }
});

test('a VPN that answers names with a stand-in address (198.18.x.x) does not block lookups; without one, or typed in a link, it is refused', async t => {
  const lookup = async () => [{ address: '198.18.0.7', family: 4 }], ok = async () => new Response('x');
  delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES;
  try {
    let nets = { lan: [{ address: '192.168.1.5', family: 'IPv4' }] };
    t.mock.method(os, 'networkInterfaces', () => nets);
    assert.equal((await safeFetch('https://site.example/', { lookup, fetch: ok })).ok, false, 'no VPN here');
    nets = { ...nets, vpn: [{ address: '198.18.0.1', family: 'IPv4' }] };
    assert.equal((await safeFetch('https://site.example/', { lookup, fetch: ok })).ok, true);
    assert.equal((await safeFetch('https://site.example/', { lookup: async () => [{ address: '198.18.0.1', family: 4 }], fetch: ok })).ok, false, 'this computer itself');
    assert.equal((await safeFetch('https://198.18.0.7/', { lookup, fetch: ok })).ok, false);
    assert.equal((await safeFetch('https://site.example/', { lookup: async () => [{ address: '10.0.0.1', family: 4 }], fetch: ok })).ok, false);
  } finally { process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1'; }
});

test('a site that is busy or broken for the moment is a failure (tried again later); one that refuses robots is not', async () => {
  let status = 200;
  await withServer((req, res) => { res.writeHead(status, { 'content-type': 'text/html' }); res.end('<title>Busy</title>'); }, async url => {
    for (status of [408, 429, 500, 503]) { const r = await fetchSiteInfo(url + '/'); assert.equal(r.ok, false, status); assert.match(r.error, /right now/); }
    for (status of [401, 403]) assert.equal((await fetchSiteInfo(url + '/')).ok, true, status);
  });
});

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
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

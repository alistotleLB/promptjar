const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');

/* plain Node has no Electron: a stand-in picture reader that notes what it was given and how it was shrunk */
const seen = { decoded: 0, resized: [] };
let shown = { width: 16, height: 16 };
const picture = size => ({
  isEmpty: () => false, getSize: () => size,
  resize: o => { seen.resized.push(o); return picture(size); },
  toPNG: () => png(16, 16), toJPEG: () => jpeg(16, 16),
});
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { nativeImage: { createFromBuffer: b => { seen.decoded++; return b.includes('UNREADABLE') ? { isEmpty: () => true } : picture(shown); }, createFromPath: () => { seen.decoded++; return picture(shown); } } } };
const { saveImage, saveFirstIcon, cleanup, exportImages, checkImages, importImages, locate, imageSize } = require('../electron/siteimages.cjs');

/* ---------- smallest files that carry a size ---------- */
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const le16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const le32 = n => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
function png(w, h) {
  const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ihdr, Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])]);
}
function jpeg(w, h) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0x55, 0xff, 0xff, 0xc0, 0, 11, 8]), u16(h), u16(w), Buffer.from([1, 1, 0x11, 0, 0xff, 0xd9])]);
}
const gif = (w, h, fw = w, fh = h) => Buffer.concat([Buffer.from('GIF89a'), le16(w), le16(h), Buffer.from([0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c]), le16(0), le16(0), le16(fw), le16(fh), Buffer.from([0, 2, 0, 0x3b])]);
const bmp = (w, h) => Buffer.concat([Buffer.from('BM'), Buffer.alloc(12), le32(40), le32(w), le32(h), Buffer.alloc(30)]);
/* an icon whose list says 16 x 16, holding a picture that is really w x h */
const ico = inner => Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0]), le32(inner.length), le32(22), inner]);
const webp = (kind, data) => Buffer.concat([Buffer.from('RIFF'), le32(data.length + 12), Buffer.from('WEBP' + kind), le32(data.length), data]);
const bits = (w, h) => { const b = Buffer.alloc(14); b[0] = 0x2f; b.writeUInt32LE(((w - 1) | ((h - 1) << 14)) >>> 0, 1); return b; };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pj-img-'));
const made = [];
const dirFor = () => { const d = tmp(); made.push(d); return d; };
const put = (dir, name, data) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), data); };
const files = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n !== 'unused') : []);

let server, base, asked = [];
const PICS = {
  '/ok.png': png(600, 300), '/tall.png': png(400, 11000), '/wide.png': png(3000, 300), '/huge.png': png(9000, 9000), '/long.png': png(12001, 10),
  '/pic.avif': Buffer.from('\0\0\0\x1cftypavif and more'), '/huge.ico': ico(png(20000, 20000)), '/small.ico': ico(png(32, 32)),
};
before(async () => {
  server = http.createServer((req, res) => { asked.push(req.headers.accept); if (req.url === '/silent') return; res.writeHead(PICS[req.url] ? 200 : 404, { 'content-type': 'image/png' }); res.end(PICS[req.url]); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  process.env.PROMPTJAR_ALLOW_LOCAL_SITES = '1';
});
after(() => { server.closeAllConnections(); server.close(); delete process.env.PROMPTJAR_ALLOW_LOCAL_SITES; for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

test('the size is read from the header of each known kind of picture', () => {
  const size = (buf, type, width, height) => assert.deepEqual(imageSize(buf), { type, width, height }, type + ' ' + width);
  size(png(9000, 7), 'png', 9000, 7);
  size(jpeg(640, 480), 'jpeg', 640, 480);
  size(gif(10, 20), 'gif', 10, 20);
  size(gif(1, 1, 30000, 2), 'gif', 30000, 2);
  size(bmp(33, -44), 'bmp', 33, 44);
  size(ico(png(20000, 30000)), 'ico', 20000, 30000);
  size(ico(Buffer.concat([le32(40), le32(48), le32(96), Buffer.alloc(30)])), 'ico', 48, 48);
  size(webp('VP8X', Buffer.concat([le32(0), Buffer.from([0x0f, 0x27, 0, 0xc7, 0, 0])])), 'webp', 10000, 200);
  size(webp('VP8 ', Buffer.concat([Buffer.from([0, 0, 0, 0x9d, 1, 0x2a]), le16(120), le16(80), Buffer.alloc(8)])), 'webp', 120, 80);
  size(webp('VP8L', bits(16000, 3)), 'webp', 16000, 3);
  for (const junk of [Buffer.from('<svg></svg>'), Buffer.alloc(0), Buffer.alloc(64), PICS['/pic.avif'], jpeg(5, 5).subarray(0, 12), png(5, 5).subarray(0, 20)])
    assert.equal(imageSize(junk), null);
});

test('pictures that are too big or unknown are refused before they are unpacked', async () => {
  const dir = dirFor();
  for (const u of ['/huge.png', '/long.png', '/pic.avif', '/huge.ico']) {
    const was = seen.decoded;
    assert.equal(await saveImage(dir, base + u, 'image'), '', u);
    assert.equal(seen.decoded, was, u + ' was never unpacked');
  }
  assert.deepEqual(files(dir), []);
  assert.match(await saveImage(dir, base + '/small.ico', 'icon'), /\.png$/);
});

test('PNG and JPEG are asked for first; AVIF and WebP are not advertised', async () => {
  asked = [];
  await saveImage(dirFor(), base + '/ok.png', 'image');
  assert.match(asked[0], /^image\/png,image\/jpeg,/);
  assert.doesNotMatch(asked[0], /avif|webp/);
});

test('a preview is limited in height as well as in width', async () => {
  const dir = dirFor();
  for (const [url, size, want] of [['/tall.png', { width: 400, height: 11000 }, { height: 960 }], ['/wide.png', { width: 3000, height: 300 }, { width: 480 }]]) {
    seen.resized = []; shown = size;
    await saveImage(dir, base + url, 'image');
    assert.deepEqual(seen.resized.map(({ quality, ...side }) => side), [want], url);
  }
  shown = { width: 16, height: 16 };
});

test('a signal stops a picture: nothing is kept', async () => {
  const dir = dirFor();
  assert.equal(await saveImage(dir, base + '/ok.png', 'image', { signal: AbortSignal.abort() }), '');
  const stop = new AbortController(); setTimeout(() => stop.abort(), 100);
  const t = Date.now();
  assert.equal(await saveFirstIcon(dir, [base + '/silent', base + '/silent'], { signal: stop.signal }), '');
  assert.ok(Date.now() - t < 2000);
  assert.deepEqual(files(dir), []);
});

test('a write that fails leaves no picture under its final name', async t => {
  const dir = dirFor();
  t.mock.method(fs.promises, 'rename', async () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); });
  await assert.rejects(saveImage(dir, base + '/ok.png', 'image'));
  assert.deepEqual(files(dir), []);
  assert.deepEqual(await importImages(dir, { 'aaaaaaaa.png': png(8, 8).toString('base64') }), { count: 0, failed: 1, bad: 0 });
  assert.deepEqual(files(dir), []);
});

test('restore: only real pictures of the right kind, and only the names asked for', async () => {
  const dir = dirFor(), b64 = b => b.toString('base64');
  const map = { 'good0000.png': b64(png(8, 8)), 'good0000.jpg': b64(jpeg(8, 8)), 'text0000.png': b64(Buffer.from('hello')), 'kind0000.png': b64(jpeg(8, 8)),
    'huge0000.png': b64(png(20000, 20000)), 'cut00000.jpg': b64(jpeg(8, 8).subarray(0, 22)), 'spare000.png': b64(png(8, 8)), '../evil.png': b64(png(8, 8)) };
  const used = new Set(Object.keys(map).filter(n => n !== 'spare000.png'));
  assert.deepEqual(await importImages(dir, map, used), { count: 2, failed: 0, bad: 5 });
  assert.deepEqual(files(dir).sort(), ['good0000.jpg', 'good0000.png']);
});

test('restore: a damaged file is replaced, a good one is left, a set-aside one comes back', async () => {
  const dir = dirFor(), un = path.join(dir, 'unused'), b64 = png(8, 8).toString('base64');
  put(dir, 'half0000.png', png(8, 8).subarray(0, 30));
  put(dir, 'mine0000.png', png(9, 9));
  put(un, 'away0000.png', png(7, 7));
  put(un, 'awful000.png', 'junk');
  const map = { 'half0000.png': b64, 'mine0000.png': b64, 'away0000.png': b64, 'awful000.png': b64 };
  assert.deepEqual(await importImages(dir, map), { count: 3, failed: 0, bad: 0 });
  assert.equal(fs.statSync(path.join(dir, 'half0000.png')).size, png(8, 8).length);
  assert.equal(imageSize(fs.readFileSync(path.join(dir, 'mine0000.png'))).width, 9);
  assert.equal(imageSize(fs.readFileSync(path.join(dir, 'away0000.png'))).width, 7);
  assert.deepEqual(fs.readdirSync(un), []);
});

test('backup: stops as soon as the pictures would be too big, without reading on', async t => {
  const dir = dirFor(), names = ['one00000.png', 'two00000.png', 'three000.png'];
  const g = png(20, 20), big = Buffer.concat([g.subarray(0, 33), Buffer.alloc(3000 - g.length), g.subarray(33)]);
  for (const n of names) put(dir, n, big);
  put(dir, 'broken00.png', Buffer.alloc(300));
  put(dir, 'toobig00.png', Buffer.concat([g.subarray(0, 33), Buffer.alloc(5 * 1024 * 1024), g.subarray(33)]));
  const read = t.mock.method(fs.promises, 'readFile');
  assert.deepEqual(await exportImages(dir, names, 4500), { images: {}, missing: 0, tooBig: true });
  assert.equal(read.mock.callCount(), 1);
  const all = await exportImages(dir, [...names, 'gone0000.png', 'broken00.png', 'toobig00.png'], 13000);
  assert.equal(Object.keys(all.images).length, 3); assert.equal(all.missing, 3, 'the one that is gone and the two a restore would refuse'); assert.ok(!all.tooBig);
  assert.equal(locate(dir, ['one00000.png']), '', 'a name that is not text is no picture');
  assert.equal((await exportImages(dir, [['one00000.png']])).missing, 1);
});

test('tidy: asks which pictures are used again right before each move and delete', async () => {
  const dir = dirFor(), un = path.join(dir, 'unused'), old = new Date(Date.now() - 40 * 864e5);
  put(dir, 'late0000.png', 'x'); put(dir, 'idle0000.png', 'x'); put(un, 'gone0000.png', 'x'); put(un, 'kept0000.png', 'x');
  for (const n of ['gone0000.png', 'kept0000.png']) fs.utimesSync(path.join(un, n), old, old);
  const times = {};
  /* 'late' and 'kept' are taken into use after the tidy first looked at them */
  const used = new Set();
  await cleanup(dir, () => {
    return { has: n => { times[n] = (times[n] || 0) + 1; const answer = used.has(n); if (n === 'late0000.png' || n === 'kept0000.png') used.add(n); return answer; } };
  });
  assert.ok(fs.existsSync(path.join(dir, 'late0000.png')), 'not moved away');
  assert.ok(fs.existsSync(path.join(un, 'kept0000.png')), 'not deleted');
  assert.ok(fs.existsSync(path.join(un, 'idle0000.png')));
  assert.ok(!fs.existsSync(path.join(un, 'gone0000.png')));
});

test('tidy: half-written files older than a day go, newer ones stay', async () => {
  const dir = dirFor(), old = new Date(Date.now() - 2 * 864e5);
  put(dir, 'aaaaaaaa.png.tmp-1-abc', 'x'); put(dir, 'bbbbbbbb.jpg.tmp-2-def', 'x'); put(dir, 'notes.txt', 'mine');
  for (const n of ['aaaaaaaa.png.tmp-1-abc', 'notes.txt']) fs.utimesSync(path.join(dir, n), old, old);
  await cleanup(dir, new Set());
  assert.deepEqual(files(dir).sort(), ['bbbbbbbb.jpg.tmp-2-def', 'notes.txt']);
});

test('tidy and restore never run at the same time', async t => {
  const dir = dirFor();
  put(dir, 'idle0000.png', png(8, 8));
  const order = [];
  const real = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (from, to) => { order.push('tidy moves'); await new Promise(r => setTimeout(r, 50)); order.push('tidy moved'); return real(from, to); });
  const readdir = fs.promises.mkdir;
  t.mock.method(fs.promises, 'mkdir', async (...a) => { if (a[0] === dir) order.push('restore'); return readdir(...a); });
  await Promise.all([cleanup(dir, new Set()), importImages(dir, {})]);
  assert.deepEqual(order, ['tidy moves', 'tidy moved', 'restore']);
});

test('restore: a picture that can not be shown is refused, and one that is here is replaced by the good one', async () => {
  const dir = dirFor(), good = png(20, 20), bad = Buffer.concat([good.subarray(0, 33), Buffer.from('UNREADABLE'), good.subarray(33)]);
  put(dir, 'abcdef123456.png', bad);
  assert.deepEqual(await importImages(dir, { 'abcdef123456.png': good.toString('base64'), 'abcdef123457.png': bad.toString('base64') }), { count: 1, failed: 0, bad: 1 });
  assert.ok(fs.readFileSync(path.join(dir, 'abcdef123456.png')).equals(good));
});

test('looking into a backup: says which pictures are missing or damaged, as a restore would, and writes nothing', async () => {
  const dir = dirFor(), b64 = b => b.toString('base64');
  const map = { 'good0000.png': b64(png(8, 8)), 'text0000.png': b64(Buffer.from('hello')), 'kind0000.png': b64(jpeg(8, 8)), 'number00.png': 7, 'spare000.png': 'junk' };
  assert.deepEqual(await checkImages(map, new Set(['good0000.png', 'text0000.png', 'kind0000.png', 'number00.png', 'gone0000.png', 'toString'])), { missing: 2, bad: 3 });
  assert.deepEqual(await checkImages(null, new Set(['a0000000.png'])), { missing: 1, bad: 0 });
  assert.deepEqual(await checkImages({}, new Set()), { missing: 0, bad: 0 });
  assert.deepEqual(files(dir), []);
});

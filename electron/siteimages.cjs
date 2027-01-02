/* Website pictures (icons and preview pictures), saved once into Documents\PromptJar\site-images.
 * Main process only. Files are named <random>.png|jpg; nothing else is ever read or written here.
 * Pictures no site uses go to site-images\unused and are deleted after 30 days, so an older copy of the
 * library (before-restore copies, daily snapshots) still has its pictures for a month. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { nativeImage } = require('electron');
const { safeFetch } = require('./siteinfo.cjs');
const { IMAGE_NAME, writeAtomic } = require('./store.cjs');

const UNUSED_DAYS = 30;
const SIZES = { icon: [64, 64], image: [480, 960] }; /* [widest, tallest] a saved picture may be */
const MAX_PIXELS = 40e6, MAX_SIDE = 12000; /* bigger ones are never unpacked: a small file can hold a huge picture */
const MAX_BYTES = 5 * 1024 * 1024;
const TEMP_NAME = /^[a-z0-9]{6,40}\.(png|jpg)\.tmp-[\w-]+$/; /* writeAtomic's half-done files */

const unusedDir = dir => path.join(dir, 'unused');
const newName = ext => crypto.randomBytes(8).toString('hex') + '.' + ext;

/* ---------- what a picture file says about itself ---------- */
const PNG_SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_END = Buffer.from([73, 69, 78, 68, 174, 66, 96, 130]); /* 'IEND' and its check sum */
const JPEG_END = Buffer.from([255, 217]);

/* walks the markers the way the JPEG reader does (stray bytes are skipped), up to the one that holds the size */
function jpegSize(b) {
  const n = b.length;
  let i = 2;
  for (;;) {
    while (i < n && b[i] !== 0xff) i++;
    while (i < n && b[i] === 0xff) i++;
    if (i >= n) return null;
    const m = b[i++];
    if (m === 0x00 || m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue; /* markers with nothing after them */
    if (m === 0xd9 || m === 0xda || i + 2 > n) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return i + 7 <= n ? { type: 'jpeg', width: b.readUInt16BE(i + 5), height: b.readUInt16BE(i + 3) } : null;
    i += Math.max(2, b.readUInt16BE(i));
  }
}
/* the logical screen, or the first picture in it when that is bigger */
function gifSize(b) {
  const n = b.length;
  if (n < 13) return null;
  let width = b.readUInt16LE(6), height = b.readUInt16LE(8);
  let i = 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0);
  while (i < n) {
    if (b[i] === 0x2c) {
      if (i + 9 > n) return null;
      width = Math.max(width, b.readUInt16LE(i + 1) + b.readUInt16LE(i + 5));
      height = Math.max(height, b.readUInt16LE(i + 3) + b.readUInt16LE(i + 7));
      return { type: 'gif', width, height };
    }
    if (b[i] !== 0x21) return null;
    i += 2;
    while (i < n && b[i]) i += b[i] + 1;
    i++;
  }
  return null;
}
/* the biggest of the pictures inside: each one's own header counts, not what the icon's list says */
function icoSize(b) {
  const n = b.length, count = n >= 6 ? b.readUInt16LE(4) : 0;
  let width = 0, height = 0;
  for (let k = 0; k < count; k++) {
    const e = 6 + 16 * k;
    if (e + 16 > n) return null;
    const at = b.readUInt32LE(e + 12);
    if (at + 24 > n) return null;
    let w, h;
    if (b.subarray(at, at + 8).equals(PNG_SIGN)) { w = b.readUInt32BE(at + 16); h = b.readUInt32BE(at + 20); }
    else if (b.readUInt32LE(at) === 12) { w = b.readUInt16LE(at + 4); h = Math.ceil(b.readUInt16LE(at + 6) / 2); }
    else { w = Math.abs(b.readInt32LE(at + 4)); h = Math.ceil(Math.abs(b.readInt32LE(at + 8)) / 2); } /* height counts the mask too */
    width = Math.max(width, w); height = Math.max(height, h);
  }
  return count ? { type: 'ico', width, height } : null;
}
function webpSize(b) {
  if (b.length < 30) return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L' && b[20] === 0x2f) { const bits = b.readUInt32LE(21); return { type: 'webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }; }
  return null;
}
/* -> { type, width, height } from the header alone (nothing is unpacked), or null for anything unknown */
function imageSize(b) {
  const n = b.length, start = b.toString('latin1', 0, 12);
  if (n >= 24 && b.subarray(0, 8).equals(PNG_SIGN)) return b.toString('latin1', 12, 16) === 'IHDR' ? { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;
  if (n >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
  if (start.startsWith('GIF87a') || start.startsWith('GIF89a')) return gifSize(b);
  if (n >= 26 && start.startsWith('BM')) {
    return b.readUInt32LE(14) === 12 ? { type: 'bmp', width: b.readUInt16LE(18), height: b.readUInt16LE(20) }
      : { type: 'bmp', width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) };
  }
  if (n >= 4 && b.readUInt32LE(0) === 0x00010000) return icoSize(b);
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return webpSize(b);
  return null;
}
const allowedSize = s => !!s && s.width > 0 && s.height > 0 && s.width <= MAX_SIDE && s.height <= MAX_SIDE && s.width * s.height <= MAX_PIXELS;

/* a whole PNG or JPEG of an allowed size that matches the file name and can be shown (a cut-off file has no end mark) */
const opens = buf => { try { return !nativeImage.createFromBuffer(buf).isEmpty(); } catch (e) { return false; } };
function wholePicture(buf, name) {
  const size = imageSize(buf), type = name.endsWith('.png') ? 'png' : 'jpeg';
  return allowedSize(size) && size.type === type && buf.subarray(Math.max(0, buf.length - 64)).includes(type === 'png' ? PNG_END : JPEG_END) && opens(buf);
}

/* where a picture lives right now ('' if it's gone) */
function locate(dir, name) {
  if (typeof name !== 'string' || !IMAGE_NAME.test(name)) return '';
  for (const p of [path.join(dir, name), path.join(unusedDir(dir), name)]) if (fs.existsSync(p)) return p;
  return '';
}

async function decode(buf) {
  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty() && buf.length > 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) {
    /* .ico: Windows can read it from a file but not from memory */
    const tmp = path.join(os.tmpdir(), 'pj-' + crypto.randomBytes(6).toString('hex') + '.ico');
    try { await fs.promises.writeFile(tmp, buf); img = nativeImage.createFromPath(tmp); }
    finally { fs.promises.unlink(tmp).catch(() => {}); }
  }
  return img;
}

/* download, shrink and keep one picture. -> its file name, or '' if it couldn't be used
 * options.signal (an AbortSignal) stops it; nothing is kept then. */
async function saveImage(dir, url, kind, { signal } = {}) {
  if (!url) return '';
  const r = await safeFetch(url, { maxBytes: MAX_BYTES, timeout: 6000, signal, accept: 'image/png,image/jpeg,image/*;q=0.5,*/*;q=0.4' });
  if (!r.ok || r.status !== 200 || !r.body.length || (signal && signal.aborted)) return '';
  if (!allowedSize(imageSize(r.body))) return ''; /* before anything is unpacked */
  let img;
  try { img = await decode(r.body); } catch (e) { return ''; }
  if (!img || img.isEmpty()) return '';
  const { width, height } = img.getSize();
  if (width < 8 || height < 8) return '';
  const [maxW, maxH] = SIZES[kind] || SIZES.icon;
  const quality = kind === 'image' ? 'good' : 'best';
  /* only the side that is over by more is given, so the proportions stay */
  if (width > maxW || height > maxH) img = img.resize(width / maxW >= height / maxH ? { width: maxW, quality } : { height: maxH, quality });
  const ext = kind === 'image' ? 'jpg' : 'png';
  const data = ext === 'jpg' ? img.toJPEG(75) : img.toPNG();
  if (!data || !data.length || (signal && signal.aborted)) return '';
  await fs.promises.mkdir(dir, { recursive: true });
  const name = newName(ext);
  await writeAtomic(path.join(dir, name), data); /* never a half-written picture under its own name */
  return name;
}

/* try the icons in order (biggest first) until one works */
async function saveFirstIcon(dir, urls, options = {}) {
  for (const u of (urls || []).slice(0, 4)) {
    if (options.signal && options.signal.aborted) break;
    const n = await saveImage(dir, u, 'icon', options);
    if (n) return n;
  }
  return '';
}

/* the tidy and a restore move and write the same files: one at a time */
let queue = Promise.resolve();
function inTurn(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

/* start-up tidy: used pictures back in place, unused ones set aside, old set-aside ones deleted.
 * used: a Set of names, or a function giving the current one (asked again right before each move or delete). */
const cleanup = (dir, used) => inTurn(async () => {
  const isUsed = n => { const set = typeof used === 'function' ? used() : used; return !set || set.has(n); }; /* not known: keep */
  const un = unusedDir(dir);
  const list = async d => { try { return await fs.promises.readdir(d); } catch (e) { return []; } };
  /* what a stopped write left behind */
  const dropTemps = async (d, names) => {
    for (const n of names.filter(x => TEMP_NAME.test(x))) {
      const p = path.join(d, n), st = await fs.promises.stat(p).catch(() => null);
      if (st && st.mtimeMs < Date.now() - 864e5) await fs.promises.unlink(p).catch(() => {});
    }
  };
  const names = await list(dir);
  await dropTemps(dir, names);
  for (const n of names.filter(x => IMAGE_NAME.test(x))) {
    if (isUsed(n)) continue;
    await fs.promises.mkdir(un, { recursive: true });
    const to = path.join(un, n);
    if (isUsed(n)) continue;
    await fs.promises.rename(path.join(dir, n), to).catch(() => {});
    const now = new Date(); await fs.promises.utimes(to, now, now).catch(() => {}); /* the 30 days start now */
  }
  const aside = await list(un);
  await dropTemps(un, aside);
  const cutoff = Date.now() - UNUSED_DAYS * 864e5;
  for (const n of aside.filter(x => IMAGE_NAME.test(x))) {
    const p = path.join(un, n);
    if (isUsed(n)) { if (!fs.existsSync(path.join(dir, n))) await fs.promises.rename(p, path.join(dir, n)).catch(() => {}); continue; }
    const st = await fs.promises.stat(p).catch(() => null);
    if (st && st.mtimeMs < cutoff && !isUsed(n)) await fs.promises.unlink(p).catch(() => {});
  }
});

/* for backups: { images: { name: base64 } of the pictures the library uses, missing: how many couldn't be read }
 * With maxBytes: stops as soon as the pictures would come to more, and gives { images: {}, missing: 0, tooBig: true }. */
async function exportImages(dir, names, maxBytes) {
  const images = {};
  let missing = 0, total = 0;
  for (const n of names) {
    const p = locate(dir, n);
    try {
      if (!p) throw new Error('gone');
      const size = (await fs.promises.stat(p)).size;
      if (size > MAX_BYTES) throw new Error('too big'); /* a restore would refuse it */
      if (Number.isFinite(maxBytes)) {
        total += Math.ceil(size / 3) * 4; /* its size as base64, before it is read */
        if (total > maxBytes) return { images: {}, missing: 0, tooBig: true };
      }
      const buf = await fs.promises.readFile(p);
      if (!wholePicture(buf, n)) throw new Error('damaged'); /* a restore would refuse it: say so now */
      images[n] = buf.toString('base64');
    } catch (e) { missing++; }
  }
  return { images, missing };
}

/* is there a whole picture at p? Throws when something is there but can't be read (locked). */
async function isWhole(p, name) {
  try { return wholePicture(await fs.promises.readFile(p), name); }
  catch (e) { if (e && e.code === 'ENOENT') return false; throw e; }
}

/* the picture in a backup, or null if a restore would refuse it (not a picture, damaged, too big) */
function pictureOf(name, b64) {
  if (!IMAGE_NAME.test(name) || typeof b64 !== 'string' || b64.length > MAX_BYTES / 3 * 4 + 4) return null;
  const buf = Buffer.from(b64, 'base64');
  return buf.length <= MAX_BYTES && wholePicture(buf, name) ? buf : null;
}
/* looks at a backup's pictures without writing any. -> { missing: used but not in it, bad: a restore would refuse them } */
async function checkImages(map, used) {
  let missing = 0, bad = 0;
  for (const name of used) {
    if (!map || typeof map !== 'object' || !Object.hasOwn(map, name)) missing++;
    else if (!pictureOf(name, map[name])) bad++;
    await new Promise(r => setImmediate(r)); /* hundreds of MB: the window stays alive */
  }
  return { missing, bad };
}

/* after a restore: put back pictures that aren't here. A good picture that is here is never replaced.
 * used: a Set of the names the restored library shows; others are left out.
 * -> { count: pictures put back, failed: couldn't be written, bad: refused data (not a picture, damaged, too big) } */
const importImages = (dir, map, used) => inTurn(async () => {
  let count = 0, failed = 0, bad = 0;
  if (!map || typeof map !== 'object') return { count, failed, bad };
  await fs.promises.mkdir(dir, { recursive: true });
  for (const [name, b64] of Object.entries(map)) {
    if (used && !used.has(name)) continue;
    if (!IMAGE_NAME.test(name) || typeof b64 !== 'string') { bad++; continue; }
    const here = path.join(dir, name), aside = path.join(unusedDir(dir), name);
    try {
      if (await isWhole(here, name)) continue;
      if (await isWhole(aside, name)) { await fs.promises.rename(aside, here); count++; continue; }
      const buf = pictureOf(name, b64);
      if (!buf) { bad++; continue; }
      await writeAtomic(here, buf);
      await fs.promises.unlink(aside).catch(() => {}); /* a damaged set-aside copy, if there was one */
      count++;
    } catch (e) { failed++; }
  }
  return { count, failed, bad };
});

module.exports = { saveImage, saveFirstIcon, cleanup, exportImages, checkImages, importImages, locate, imageSize };

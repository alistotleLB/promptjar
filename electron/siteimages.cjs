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
const { IMAGE_NAME } = require('./store.cjs');

const UNUSED_DAYS = 30;
const SIZES = { icon: 64, image: 480 };

const unusedDir = dir => path.join(dir, 'unused');
const newName = ext => crypto.randomBytes(8).toString('hex') + '.' + ext;

/* where a picture lives right now ('' if it's gone) */
function locate(dir, name) {
  if (!IMAGE_NAME.test(name || '')) return '';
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

/* download, shrink and keep one picture. -> its file name, or '' if it couldn't be used */
async function saveImage(dir, url, kind) {
  if (!url) return '';
  const r = await safeFetch(url, { maxBytes: 5 * 1024 * 1024, timeout: 6000, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5' });
  if (!r.ok || r.status !== 200 || !r.body.length) return '';
  let img;
  try { img = await decode(r.body); } catch (e) { return ''; }
  if (!img || img.isEmpty()) return '';
  const { width, height } = img.getSize();
  if (width < 8 || height < 8) return '';
  const max = SIZES[kind] || SIZES.icon;
  let data, ext;
  if (kind === 'image') {
    if (width > max) img = img.resize({ width: max, quality: 'good' });
    data = img.toJPEG(75); ext = 'jpg';
  } else {
    if (width > max || height > max) img = img.resize(width >= height ? { width: max, quality: 'best' } : { height: max, quality: 'best' });
    data = img.toPNG(); ext = 'png';
  }
  if (!data || !data.length) return '';
  await fs.promises.mkdir(dir, { recursive: true });
  const name = newName(ext);
  await fs.promises.writeFile(path.join(dir, name), data);
  return name;
}

/* try the icons in order (biggest first) until one works */
async function saveFirstIcon(dir, urls) {
  for (const u of (urls || []).slice(0, 4)) { const n = await saveImage(dir, u, 'icon'); if (n) return n; }
  return '';
}

/* start-up tidy: used pictures back in place, unused ones set aside, old set-aside ones deleted */
async function cleanup(dir, used) {
  const un = unusedDir(dir);
  let names = [];
  try { names = (await fs.promises.readdir(dir)).filter(n => IMAGE_NAME.test(n)); } catch (e) { return; }
  for (const n of names) {
    if (used.has(n)) continue;
    await fs.promises.mkdir(un, { recursive: true });
    const to = path.join(un, n);
    await fs.promises.rename(path.join(dir, n), to).catch(() => {});
    const now = new Date(); await fs.promises.utimes(to, now, now).catch(() => {}); /* the 30 days start now */
  }
  let old = [];
  try { old = (await fs.promises.readdir(un)).filter(n => IMAGE_NAME.test(n)); } catch (e) { return; }
  const cutoff = Date.now() - UNUSED_DAYS * 864e5;
  for (const n of old) {
    const p = path.join(un, n);
    if (used.has(n)) { await fs.promises.rename(p, path.join(dir, n)).catch(() => {}); continue; }
    const st = await fs.promises.stat(p).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fs.promises.unlink(p).catch(() => {});
  }
}

/* for backups: { images: { name: base64 } of the pictures the library uses, missing: how many couldn't be read } */
async function exportImages(dir, names) {
  const images = {};
  let missing = 0;
  for (const n of names) {
    const p = locate(dir, n);
    try { if (!p) throw new Error('gone'); images[n] = (await fs.promises.readFile(p)).toString('base64'); } catch (e) { missing++; }
  }
  return { images, missing };
}

/* after a restore: write back pictures that aren't here. Never deletes or replaces anything.
 * -> { count: pictures written, failed: pictures that couldn't be written } */
async function importImages(dir, map) {
  if (!map || typeof map !== 'object') return { count: 0, failed: 0 };
  let count = 0, failed = 0;
  await fs.promises.mkdir(dir, { recursive: true });
  for (const [name, b64] of Object.entries(map)) {
    if (!IMAGE_NAME.test(name) || typeof b64 !== 'string' || locate(dir, name)) continue;
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > 5 * 1024 * 1024) continue;
    try { await fs.promises.writeFile(path.join(dir, name), buf); count++; } catch (e) { failed++; }
  }
  return { count, failed };
}

module.exports = { saveImage, saveFirstIcon, cleanup, exportImages, importImages, locate };

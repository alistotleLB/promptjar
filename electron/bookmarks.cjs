/* Reads Chrome's and Edge's bookmarks (read-only) for "Import bookmarks". Main process only.
 * The browsers keep them as JSON in %LOCALAPPDATA%\<browser>\User Data\<profile>\Bookmarks.
 * PROMPTJAR_BOOKMARKS_DIR stands in for %LOCALAPPDATA% in the tests (source runs only). */
const fs = require('fs');
const path = require('path');
const { normalizeSiteUrl } = require('../src/sitelink.js');
const { devEnv } = require('./devonly.cjs');

const BROWSERS = [
  { name: 'Chrome', dir: ['Google', 'Chrome', 'User Data'] },
  { name: 'Edge', dir: ['Microsoft', 'Edge', 'User Data'] },
];
const MAX_FILE = 50 * 1024 * 1024;
const localAppData = () => devEnv('PROMPTJAR_BOOKMARKS_DIR') || process.env.LOCALAPPDATA || '';

function readJson(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_FILE) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { return null; }
}

/* -> [{ id, browser, profile, label, file }] for every profile that has a bookmarks file */
function findProfiles(root = localAppData()) {
  const out = [];
  if (!root) return out;
  for (const b of BROWSERS) {
    const base = path.join(root, ...b.dir);
    let dirs = [];
    try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch (e) { continue; }
    const state = readJson(path.join(base, 'Local State'));
    const names = (state && state.profile && state.profile.info_cache) || {};
    dirs = dirs.filter(d => fs.existsSync(path.join(base, d, 'Bookmarks')))
      .sort((x, y) => (x === 'Default' ? -1 : y === 'Default' ? 1 : x.localeCompare(y, undefined, { numeric: true })));
    for (const d of dirs) {
      const name = names[d] && typeof names[d].name === 'string' ? names[d].name.trim().slice(0, 60) : '';
      out.push({ id: b.name + ':' + d, browser: b.name, profile: d, label: b.name + (name ? ' - ' + name : '') + ' (' + d + ')', file: path.join(base, d, 'Bookmarks') });
    }
  }
  return out;
}

/* -> [{ path, name, depth, links: [{ title, url }] }] in tree order; folders with no links anywhere below are left out.
 * A file that is missing, locked or not bookmarks throws (code 'BOOKMARKS_UNREADABLE'): that is not "no bookmarks". */
function readFolders(file) {
  const data = readJson(file);
  if (!data || !data.roots || typeof data.roots !== 'object') throw Object.assign(new Error('The bookmarks file couldn’t be read.'), { code: 'BOOKMARKS_UNREADABLE' });
  const out = [];
  function walk(node, trail, depth) {
    if (!node || node.type !== 'folder' || !Array.isArray(node.children) || depth > 30) return 0;
    const name = String(node.name || 'Folder').trim().slice(0, 40) || 'Folder';
    const here = [...trail, name];
    const entry = { path: here.join(' › '), name, depth, links: [] };
    for (const c of node.children) {
      if (c && c.type === 'url') {
        const url = normalizeSiteUrl(c.url);
        if (url) entry.links.push({ title: String(c.name || '').replace(/\s+/g, ' ').trim().slice(0, 120), url });
      }
    }
    const at = out.length;
    out.push(entry);
    let below = 0;
    for (const c of node.children) if (c && c.type === 'folder') below += walk(c, here, depth + 1);
    if (!entry.links.length && !below) out.splice(at, 1);
    return entry.links.length + below;
  }
  for (const key of ['bookmark_bar', 'other', 'synced']) walk(data.roots[key], [], 0);
  return out;
}

module.exports = { findProfiles, readFolders };

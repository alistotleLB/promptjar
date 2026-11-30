/* Reads CHANGELOG.md (shipped inside the app) for the "What's new" window shown after an update and from About.
 * Format: "## 0.4.0 - 2026-11-30" headings, each followed by "- item" lines. Plain text only. */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'CHANGELOG.md');
const MAX_ITEMS = 12;

/* text: the CHANGELOG.md contents. Returns the items listed under that version ([] if none). */
function itemsFor(text, version) {
  const out = [];
  let inside = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+\S*)/.exec(line);
    if (h) { if (inside) break; inside = h[1] === version; continue; }
    if (!inside) continue;
    const m = /^\s*[-*]\s+(.+)$/.exec(line);
    if (m) out.push(m[1].replace(/`/g, '').trim());
  }
  return out.filter(Boolean).slice(0, MAX_ITEMS);
}

function read(version) {
  try { return itemsFor(fs.readFileSync(FILE, 'utf8'), version); } catch (e) { return []; }
}

/* compares MAJOR.MINOR.PATCH: <0, 0 or >0 (anything after the numbers is ignored) */
function compare(a, b) {
  const p = v => String(v || '').split(/[.+-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

module.exports = { itemsFor, read, compare };

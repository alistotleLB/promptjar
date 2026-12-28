/* What's new, from CHANGELOG.md: the copy shipped inside the app (after an update, and from About) or the new version's
 * own copy on GitHub (before updating). It always covers every version after the one the user has, newest first.
 * Format: "## 0.4.0 - 2026-11-30" headings, each followed by "- item" lines. Plain text only.
 *
 * What the "What's new" windows show ("news"): { version, since, changes: [{ version, items }], general }
 *   since    the version the user had, when the list covers more than one version ('' = only `version`'s own items)
 *   general  true = "General performance and stability improvements." goes once at the end, whichever versions had it;
 *            a version with nothing else to tell gets no heading. */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'CHANGELOG.md');
const MAX_ITEMS = 5; /* per version */
const MAX_REPLY = 1024 * 1024; /* a longer CHANGELOG.md from GitHub is not read */
const VERSION_OK = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const isGeneral = t => /^general performance and stability improvements\.?$/i.test(t);

/* compares MAJOR.MINOR.PATCH: <0, 0 or >0 (anything after the numbers is ignored) */
function compare(a, b) {
  const p = v => { const n = String(v || '').split(/[.+-]/); return [0, 1, 2].map(i => parseInt(n[i], 10) || 0); };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/* every version after `since`, up to and including `upTo`, newest first: [{ version, items }].
 * Without a usable `since`, only upTo's own section. */
function changesSince(text, since, upTo) {
  if (!VERSION_OK.test(String(upTo))) return [];
  const all = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^##\s/.test(line)) {
      const h = /^##\s+v?(\d{1,4}\.\d{1,4}\.\d{1,4})(?:\s|$)/.exec(line);
      cur = h ? { version: h[1], items: [] } : null;
      if (cur) all.push(cur);
      continue;
    }
    const m = cur && /^\s*[-*]\s+(.+)$/.exec(line);
    if (m) { const item = m[1].replace(/`/g, '').trim(); if (item) cur.items.push(item); }
  }
  const known = VERSION_OK.test(String(since || ''));
  return all.filter(c => c.items.length && (known ? compare(c.version, since) > 0 && compare(c.version, upTo) <= 0 : c.version === upTo))
    .sort((a, b) => compare(b.version, a.version));
}

function toNews(list, since, version) {
  return {
    version, since: list.length > 1 ? since : '',
    changes: list.map(c => ({ version: c.version, items: c.items.filter(t => !isGeneral(t)).slice(0, MAX_ITEMS) })).filter(c => c.items.length),
    general: list.some(c => c.items.some(isGeneral)),
  };
}
const isEmpty = news => !news.changes.length && !news.general;

/* the installed version's What's new; since: the version the user came from ('' or unknown: only this version) */
function readNews(since, version, file) {
  let text = '';
  try { text = fs.readFileSync(file || FILE, 'utf8'); } catch (e) { /* no details then */ }
  return toNews(changesSince(text, since, version), since, version);
}

/* a reply's text, or null when it is longer than max bytes (the rest is never downloaded) */
async function readCapped(res, max) {
  if (!res.body || !res.body.getReader) { const text = await res.text(); return Buffer.byteLength(text) > max ? null : text; }
  const reader = res.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

/* a newer version's What's new, from the CHANGELOG.md of its own tag on GitHub (the release notes miss versions that were
 * skipped or never released on their own). null when it can't be read or doesn't tell about that version; never throws. */
const tagFile = v => 'https://raw.githubusercontent.com/alistotleLB/promptjar/v' + v + '/CHANGELOG.md';
async function fetchNews(doFetch, since, version, timeout) {
  if (!VERSION_OK.test(String(version))) return null;
  try {
    const r = await doFetch(tagFile(version), { signal: AbortSignal.timeout(timeout || 8000) });
    if (!r.ok) return null;
    const text = await readCapped(r, MAX_REPLY);
    if (text === null) return null;
    const list = changesSince(text, since, version);
    return list.length && list[0].version === version ? toNews(list, since, version) : null;
  } catch (e) { return null; }
}
/* the fallback: the newest version's own release notes, already turned into plain lines */
const newsFromLines = (lines, version) => toNews([{ version, items: lines }], '', version);

module.exports = { changesSince, readNews, fetchNews, newsFromLines, isEmpty, compare, readCapped };

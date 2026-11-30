/* Turns GitHub release notes (HTML, Markdown or electron-updater's list of notes) into a short list of plain lines
 * for the "What's new" list. Plain text only: the page shows each line as text, never as HTML. */
const MAX_ITEMS = 12;
const MAX_LEN = 220;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', mdash: '—', ndash: '–' };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return Object.prototype.hasOwnProperty.call(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  });
}
const stripTags = s => s.replace(/<[^>]*>/g, ' ');
/* Markdown decoration: links keep their words, emphasis and code marks go */
const stripMd = s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`)/g, '').replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|$|[.,;:!?])/g, '$1$2');
function tidy(s) {
  let t = stripMd(decode(stripTags(s))).replace(/\s+/g, ' ').trim();
  t = t.replace(/^([-*+•]|\d+[.)])\s+/, '').trim();
  if (t.length > MAX_LEN) t = t.slice(0, MAX_LEN - 1).replace(/\s+\S*$/, '') + '…';
  return t;
}
const isHeading = t => /^(what['’]s (new|changed)|changes|changelog|full changelog|release notes)\b:?$/i.test(t);
const isNoise = t => !t || /^full changelog\b/i.test(t) || /^https?:\/\/\S+$/i.test(t) || /^[-=*_#\s]+$/.test(t);

function fromText(s) {
  if (/<li[\s>]/i.test(s)) {
    const items = [...s.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m => tidy(m[1]));
    return items.filter(t => !isNoise(t));
  }
  /* block HTML without a list: one line per paragraph or line break */
  const text = /<\/?(p|br|div|h\d)[\s>/]/i.test(s) ? s.replace(/<\/(p|div|h\d)>|<br\s*\/?>/gi, '\n') : s;
  const lines = text.split(/\r?\n/);
  const bullets = lines.filter(l => /^\s*([-*+•]|\d+[.)])\s+/.test(stripTags(l)));
  const pick = bullets.length ? bullets : lines.filter(l => !/^\s*#{1,6}\s/.test(l));
  return pick.map(tidy).filter(t => !isNoise(t) && !isHeading(t));
}

/* notes: string | [{ version, note }] | null. Returns up to 12 short plain lines (may be empty). */
function whatsNew(notes) {
  let out = [];
  if (Array.isArray(notes)) for (const n of notes) out = out.concat(fromText(String((n && n.note) || '')));
  else if (typeof notes === 'string') out = fromText(notes);
  const seen = new Set();
  return out.filter(t => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX_ITEMS);
}

module.exports = { whatsNew };

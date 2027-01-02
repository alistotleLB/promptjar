/* PromptJar page. All data lives in `lib` and is saved through window.promptjar (see electron/preload.cjs). */
(function () {
'use strict';
const { blanksOf, fillBlanks, splitBlanks, bracketsOf, bracketsToBlanks } = window.PJBlanks;
const { parseRepoUrl, repoUrl, cloneCommand, sameRepo } = window.PJRepoLink;
const { normalizeSiteUrl, siteDomain, isSameSite } = window.PJSiteLink;
const api = window.promptjar;

const COLORS = ['peach', 'mint', 'butter', 'pink', 'sky', 'lilac', 'sand', 'sage'];
const COLOR_NAMES = { peach: 'Peach', mint: 'Mint', butter: 'Butter', pink: 'Pink', sky: 'Sky', lilac: 'Lilac', sand: 'Sand', sage: 'Sage' };
const ICONS = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10.5 5-3v9l-5-3"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.4 0 4 1.5 4.5 4"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  doc: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8.5h6M9 12h6M9 15.5h4"/>',
  bulb: '<path d="M9 17h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-.6c0-.8.4-1.5 1-2A6 6 0 0 0 12 3.5z"/>',
  code: '<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5"/>',
  heart: '<path d="M12 20s-7.5-4.5-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.5-7.5 10-7.5 10z"/>',
  music: '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  git: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-4.5 3.5-10 6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  grid4: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>',
  more: '<circle cx="6" cy="12" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="18" cy="12" r="1.1"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5S9.5 6.1 12 3.5z"/>',
};
const JAR_ICONS = ['video', 'pen', 'people', 'chat', 'doc', 'star', 'bulb', 'code', 'heart', 'music'];
const svg = (n, filled) => `<svg viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.star}</svg>`;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const withBlanks = t => splitBlanks(t).map((part, i) => i % 2 ? `<span class="blank">${esc(part)}</span>` : esc(part)).join('');

let lib = { app: 'promptjar', version: 1, jars: [], prompts: [], repoJars: [], repos: [], siteJars: [], sites: [] };
let section = 'prompts'; /* 'prompts', 'gits' or 'sites' */
let view = { type: 'all', id: null };
let sort = 'recent';
let current = null;   /* prompt open in the view dialog */
let editing = null;   /* prompt in the edit dialog (null = new) */
let editingJar = null;

const jar = id => lib.jars.find(j => j.id === id) || lib.jars[0];
const rjar = id => lib.repoJars.find(j => j.id === id) || lib.repoJars[0];
const promptById = id => lib.prompts.find(p => p.id === id);
const repoById = id => lib.repos.find(r => r.id === id);
const sjar = id => lib.siteJars.find(j => j.id === id) || lib.siteJars[0];
const siteById = id => lib.sites.find(s => s.id === id);
const isGits = () => section === 'gits';
const isSites = () => section === 'sites';
const SECTIONS = {
  prompts: { jars: 'jars', items: 'prompts', word: 'prompt', all: 'All prompts', icon: 'grid4', heading: 'Your jars' },
  gits: { jars: 'repoJars', items: 'repos', word: 'git', all: 'All gits', icon: 'git', heading: 'Your git jars' },
  sites: { jars: 'siteJars', items: 'sites', word: 'website', all: 'All websites', icon: 'globe', heading: 'Your website jars' },
};
const sec = () => SECTIONS[section];
const jarList = () => lib[sec().jars];   /* the jars of the section on screen */
const itemList = () => lib[sec().items];
const imgUrl = name => 'pjimg://img/' + encodeURIComponent(name);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const recency = p => Math.max(p.lastUsed || 0, p.created || 0);

/* ---------- saving ---------- */
let saveTimer = null, retryTimer = null, saving = Promise.resolve(), saveFailed = false, lastError = '', readOnly = false;
let conflict = false, unheld = false, resolving = false, retryNow = false, warnUntil = 0, noCopies = 0; /* the file was changed somewhere else; what is on screen couldn't be held safe meanwhile;
  "keep my version" is being saved; this save is a background retry; a warning is on screen until; saves in a row whose safety copy failed */
/* the line at the bottom of the sidebar says "Saved" only once the file is really written */
function setSaved(state, msg) {
  const el = $('#saved');
  el.classList.toggle('error', state === 'failed');
  el.querySelector('span').textContent = state === 'failed' ? 'Not saved: ' + msg : state === 'busy' ? 'Saving…' : 'Saved on this computer';
}
/* while another library is being put in place (a restore, the version from another computer), nothing of the one on screen
 * may be written: it would land on top of the new one */
let holdSaves = false, heldSave = false;
let say = ''; /* what to tell once the newest save is on disk */
function persist() {
  if (holdSaves) { heldSave = true; return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
  if (!saveFailed) setSaved('busy');
}
/* small things (the bookmark fill-in, "last used") wait so many saves become one; a real edit still saves at once, and
 * leaving or closing the window saves */
function persistLater(ms) {
  if (holdSaves) { heldSave = true; return; }
  if (!saveFailed) setSaved('busy');
  if (!saveTimer) saveTimer = setTimeout(saveNow, ms || 5000);
}
/* force: write over a version that came from somewhere else (the app keeps that one as a copy first) */
async function withoutSaves(work) {
  holdSaves = true; heldSave = false;
  let done = false;
  try { const r = await work(); done = !!(r && !r.failed); return r; }
  finally { holdSaves = false; if (heldSave && !done) persist(); } /* still the same library: its change is saved after all */
}
function saveNow(force) {
  if (holdSaves) { heldSave = true; return saving; }
  const isRetry = retryNow; retryNow = false;
  if (force === true) resolving = true;
  clearTimeout(saveTimer); saveTimer = null;
  clearTimeout(retryTimer); retryTimer = null;
  const fail = msg => {
    say = '';
    if (conflict) $('#toast').classList.remove('show'); /* no "done" message next to a question about unsaved changes */
    else if (!saveFailed) toast('Couldn’t save. ' + msg, true); /* tell once, not on every retry */
    saveFailed = true; lastError = msg; setSaved('failed', msg);
    if (!readOnly && (!conflict || unheld)) retryTimer = setTimeout(() => { if (saveFailed && !saveTimer) { retryNow = true; saveNow(); } }, 5000); /* keep trying in the background */
  };
  let snapshot, mine;
  try { snapshot = JSON.parse(JSON.stringify(lib)); }
  catch (e) { saving = saving.then(() => { if (force === true) resolving = false; fail('your library is too big to write'); }); return saving; }
  mine = saving = saving.then(() => api.save(snapshot, { force: force === true })).then(r => {
    if (force === true) resolving = false;
    if (r && r.ok) {
      if (saveFailed && !say) say = 'Saved';
      const newest = saving === mine; /* a newer save may still be waiting: "saved" is said after that one */
      saveFailed = conflict = unheld = false; lastError = ''; if (!saveTimer && newest) setSaved('saved');
      noCopies = r.copied === false ? noCopies + 1 : 0;
      const msg = newest ? say : ''; if (newest) say = '';
      if (r.kept) toast('Saved what’s on screen. The other version is in ' + r.kept);
      else if (msg && noCopies !== 3 && Date.now() > warnUntil) toast(msg);
      if (noCopies === 3) warnUntil = Date.now() + 4000;
      if (noCopies === 3) toast('Your changes are saved, but PromptJar can’t renew its safety copy. Check that the PromptJar folder isn’t locked or full.', true);
    } else if (r && r.conflict) { const first = !conflict; conflict = true; unheld = r.held === false; otherSaved = r.when || 0; fail(r.error); if (first || !isRetry) chooseVersion(); }
    else { fail((r && r.error) || 'unknown error'); if (force === true) chooseVersion(); } /* the chosen version couldn't be saved: the choice is still open */
  }, e => { if (force === true) resolving = false; fail(String(e)); });
  return saving;
}
/* a form was saved: write it now, and say so only once it is on disk (a failed save has its own message) */
function persistAndSay(msg) {
  if (!saveFailed) setSaved('busy');
  saveNow(); say = msg;
}
/* another PC (through OneDrive), or a person, changed the library file while it was open here. Both versions are kept,
 * whatever the answer: the one not chosen becomes a copy in the PromptJar folder. Never opens over another window. */
let choosing = false, chooseLater = false, otherSaved = 0;
async function chooseVersion() {
  if (choosing || resolving || !conflict) return;
  if (document.querySelector('.overlay.open')) { chooseLater = true; return; } /* closeOverlays asks again */
  choosing = true;
  const other = await ask('Your library was changed somewhere else', 'Another computer or program saved a different version' + (otherSaved ? ' on ' + new Date(otherSaved).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '') + '. Which one do you want to go on with? The other is kept as a copy in the PromptJar folder.', 'Use the other one', 'equal', 'Keep my version');
  choosing = false;
  if (other === null) return; /* closed without choosing: nothing is written, and the next change asks again */
  if (other === false) { saveNow(true); return; }
  let r = null;
  fillHold = true;
  try { r = await whileWaiting('Opening the other version…', 'Your version on screen is kept as a copy first.', async () => { clearTimeout(saveTimer); saveTimer = null; clearTimeout(retryTimer); await saving; return withoutSaves(async () => { const x = await api.takeOther(JSON.parse(JSON.stringify(lib))); if (!x.ok) return { ...x, failed: true }; saveFailed = conflict = unheld = false; lastError = ''; swapLibrary(x.library); setSaved('saved'); return x; }); }); }
  catch (e) { r = { ok: false, error: String(e) }; }
  finally { fillHold = false; }
  if (r && r.ok) {
    if (r.notice) { $('#noticeText').textContent = r.notice; $('#notice').hidden = false; }
    toast('Opened the other version. The one you had on screen is in ' + r.name);
  } else await ask('That didn’t work', 'PromptJar couldn’t open the other version (' + ((r && r.error) || 'unknown error') + '). What’s on screen is still there, but not saved.', 'OK', false, false), unheld && persist(); /* keep trying to hold it safe */
  runFillQueue();
}
/* put another library on screen (a restore, or the version from another computer) */
function swapLibrary(next) {
  fillTried.clear(); keptBlanks.clear();
  clearTimeout(saveTimer); saveTimer = null;
  closePanel(false);
  lib = next; view = { type: 'all', id: null }; current = editing = editingJar = null; currentRepo = editingRepo = currentSite = editingSite = null;
  $('#q').value = ''; /* an old search would hide what just came in */
  render();
}
/* leaving the window: don't wait for the delay */
window.addEventListener('blur', () => { if (saveTimer) saveNow(); });

let flushing = false;
api.onFlush(async mode => {
  /* Windows is shutting down: no time to ask. If another version came in from elsewhere, neither is written over: every
     refused save already keeps what is on screen safe (pj:save), and the next start says so. */
  if (mode !== 'close') { if (saveTimer || saveFailed) saveNow(); await saving; return; }
  if (flushing) return;
  flushing = true;
  /* wait for a running restore or backup, and for anything changed while the last save was still being written */
  const settle = async () => {
    let last;
    do {
      if (saveTimer) saveNow();
      last = saving;
      if (backingUp) toast('Finishing your backup, then PromptJar closes.');
      /* all at once: one that fails while another is still being waited for must be noticed too */
      const [, r, backed] = await Promise.all([last, restoring && restoring.catch(() => ({ failed: true })), backingUp ? backingUp.then(ok => ok, () => false) : true]);
      if ((r && r.failed) || !backed) return false;
    } while (saveTimer || restoring || backingUp || saving !== last);
    return true;
  };
  try {
    for (let retried = false; ; retried = true) {
      if (!await settle()) { api.closeCancel(); return; } /* a backup or restore failed: stay open, its message is on screen */
      /* checked again after every wait: a form can have been opened, or something changed, in the meantime */
      if (formIsDirty() || submitting || conflict || !saveFailed || readOnly || retried) break;
      saveNow(); /* one more try before giving up */
    }
    /* a form with typing in it: closing the window must not throw that away (same question as Escape or the X) */
    if (conflict) { api.closeCancel(); chooseVersion(); toast('Choose which version to keep first, then close PromptJar.', true); return; }
    if (submitting) { api.closeCancel(); toast('PromptJar is still looking up that link. Close it again in a moment.'); return; }
    if (formIsDirty()) { api.closeCancel(); tryClose(); toast('Save or discard what you typed, then close PromptJar.'); return; }
    if (saveFailed) {
      const why = readOnly ? 'your prompts file couldn’t be opened' : lastError;
      const close = await ask('Your latest changes aren’t saved', 'PromptJar couldn’t save them (' + why + '). If you close now, they’re lost. Keep PromptJar open to try again, or use Back up to save a copy somewhere else.', 'Close anyway', true, 'Keep PromptJar open');
      if (!close) { api.closeCancel(); return; }
    }
    api.closeOk();
  } finally { flushing = false; }
});

/* ---------- sidebar ---------- */
function renderSide() {
  const items = itemList();
  $$('[data-section]').forEach(b => b.setAttribute('aria-pressed', b.dataset.section === section));
  $('#jarsHeading').textContent = sec().heading;
  $('#siteTools').hidden = !isSites();
  if (isSites()) updateFillStatus(); /* a website may have been completed by hand, or deleted */
  const views = [
    { type: 'all', label: sec().all, icon: sec().icon, n: items.length },
    { type: 'fav', label: 'Favorites', icon: 'star', n: items.filter(p => p.fav).length },
    { type: 'recent', label: 'Recently used', icon: 'clock', n: '' },
  ];
  /* the view buttons show no count: the page title carries it */
  $('#views').innerHTML = views.map(v => `<button class="nav-btn${v.type === 'all' ? ' all-view' : ''}" data-view="${v.type}" aria-current="${view.type === v.type}">${v.type === 'all' && section === 'prompts' ? svg(v.icon, true) : svg(v.icon)}<span class="label">${v.label}</span></button>`).join('');
  const perJar = new Map(); items.forEach(p => perJar.set(p.jarId, (perJar.get(p.jarId) || 0) + 1));
  $('#jars').innerHTML = jarList().map(j => {
    const n = perJar.get(j.id) || 0;
    return `
    <div class="jar-row">
      <button class="nav-btn" data-jar="${esc(j.id)}" aria-current="${view.type === 'jar' && view.id === j.id}"><span class="swatch c-${j.color}">${svg(j.icon)}</span><span class="label">${esc(j.name)}</span><span class="count">${n || ''}<span class="sr-only">${n ? '' : 'empty'}</span></span></button>
      <button class="jar-edit" data-jar-edit="${esc(j.id)}" aria-label="Edit jar ${esc(j.name)}" title="Edit jar">${svg('edit')}</button>
    </div>`;
  }).join('');
  $('#addLabel').textContent = 'New ' + sec().word;
}

/* ---------- grid ---------- */
const inView = x => view.type === 'fav' ? x.fav : view.type === 'jar' ? x.jarId === view.id : view.type === 'recent' ? x.lastUsed > 0 : true;
function sorted(list, byUse) {
  if (byUse && sort !== 'az') return [...list].sort((a, b) => b.lastUsed - a.lastUsed);
  return [...list].sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) : (a, b) => recency(b) - recency(a));
}
function visible() {
  let list = itemList().filter(inView);
  if (view.type === 'recent') list = [...list].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 12);
  return sorted(list, view.type === 'recent');
}
/* search is universal: it looks through every prompt and every git, whatever is on screen */
/* the lowercase text of each item is kept until one of its parts changes, so typing in the search box stays quick */
const hay = new WeakMap();
function hit(x, parts, q) {
  let h = hay.get(x);
  if (!h || h.parts.length !== parts.length || h.parts.some((p, i) => p !== parts[i])) { h = { parts, text: parts.join(' ').toLowerCase() }; hay.set(x, h); }
  return h.text.includes(q);
}
const promptHit = (p, q) => hit(p, [p.title, p.description || '', p.text, jar(p.jarId).name], q);
const repoHit = (r, q) => hit(r, [r.title, r.description, r.note, r.owner, '/', r.repo, r.owner + '/' + r.repo, r.language, rjar(r.jarId).name], q);
const siteHit = (s, q) => hit(s, [s.title, s.description, s.note, s.url, sjar(s.jarId).name], q);
const blankCache = new WeakMap(); /* does a prompt have blanks (kept until its text changes) */
function hasBlanksIn(p) {
  let c = blankCache.get(p);
  if (!c || c.text !== p.text) { c = { text: p.text, has: blanksOf(p.text).length > 0 }; blankCache.set(p, c); }
  return c.has;
}
/* a long list is drawn in steps: the first cards now, more as you scroll towards the end */
const STEP = 150;
let shown = STEP, shownFor = '';
let drawRest = null; /* draws the list again with more cards, or null when everything is there */
function firstCards(key, list, card) {
  if (key !== shownFor) { shownFor = key; shown = STEP; }
  drawRest = list.length > shown ? () => { const more = list.slice(shown, shown + STEP); shown += STEP; $('#grid').insertAdjacentHTML('beforeend', more.map(card).join('')); if (shown >= list.length) drawRest = null; } : null;
  return list.slice(0, shown).map(card).join('');
}
function moreCards() { const m = $('.main'); while (drawRest && m.scrollTop + m.clientHeight * 2.5 > m.scrollHeight) { const before = m.scrollHeight; drawRest(); if (m.scrollHeight <= before) break; } }

const PREVIEW = 600; /* characters a card shows at most (it clamps to a few lines anyway) */
/* one card: the jar's icon tile and a star, the title, the jar's name in its colour, a short preview, then a row of
 * small actions with "More" (the same menu as a right-click) at the end. `sel` marks the one open in the side panel. */
const cbtn = (attr, id, icon, label) => `<button class="cbtn" ${attr}="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${svg(icon)}</button>`;
const moreBtn = (key, title) => `<button class="cbtn more" data-more="${esc(key)}" aria-label="More for ${esc(title)}" title="More">${svg('more', true)}</button>`;
const cardStar = (attr, x) => `<button class="star" ${attr}="${esc(x.id)}" aria-pressed="${x.fav}" aria-label="Favorite: ${esc(x.title)}" title="${x.fav ? 'Remove from favorites' : 'Add to favorites'}">${svg('star', x.fav)}</button>`;
const tile = jj => `<span class="tile c-${jj.color}" aria-hidden="true">${svg(jj.icon)}</span>`;
function promptCard(p) {
  const jj = jar(p.jarId), hasBlanks = hasBlanksIn(p), key = 'p:' + p.id;
  return `<article class="card c-${jj.color}${panelKey === key ? ' sel' : ''}" data-key="${esc(key)}">
      <div class="card-top">${tile(jj)}${cardStar('data-star', p)}</div>
      <h3><button class="card-open" data-open="${esc(p.id)}">${esc(p.title)}</button></h3>
      <p class="jar-name">${esc(jj.name)}</p>
      <p class="preview">${withBlanks(p.text.length > PREVIEW ? p.text.slice(0, PREVIEW) : p.text)}</p>
      <div class="card-foot">${hasBlanks ? cbtn('data-fill', p.id, 'copy', 'Fill in and copy') : cbtn('data-copy', p.id, 'copy', 'Copy prompt')}${moreBtn(key, p.title)}</div>
    </article>`;
}

function starCount(n) {
  if (n < 1000) return String(n);
  if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  if (n < 1e6) return Math.round(n / 1000) + 'k';
  return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
}
function ago(t) {
  const d = (Date.now() - t) / 864e5;
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 14) return Math.floor(d) + ' days ago';
  if (d < 60) return Math.floor(d / 7) + ' weeks ago';
  if (d < 365) return Math.floor(d / 30) + ' months ago';
  const y = Math.floor(d / 365);
  return y === 1 ? 'a year ago' : y + ' years ago';
}
/* stars · language · updated ..., as HTML; '' when GitHub told us nothing */
function repoMeta(r) {
  const parts = [];
  if (r.stars != null) parts.push(`<span class="meta-stars">${svg('star', true)}${starCount(r.stars)}<span class="sr-only"> stars</span></span>`);
  if (r.language) parts.push(esc(r.language));
  if (r.pushedAt) parts.push('updated ' + ago(r.pushedAt));
  return parts.join('<span aria-hidden="true"> · </span>');
}
function repoCard(r) {
  const jj = rjar(r.jarId), meta = repoMeta(r), key = 'r:' + r.id;
  return `<article class="card repo-card c-${jj.color}${panelKey === key ? ' sel' : ''}" data-key="${esc(key)}">
      <div class="card-top">${tile(jj)}${cardStar('data-rstar', r)}</div>
      <h3><button class="card-open" data-ropen="${esc(r.id)}">${esc(r.title)}</button></h3>
      <p class="jar-name">${esc(jj.name)} <span class="repo-path">· ${esc(r.owner + '/' + r.repo)}</span></p>
      <p class="preview">${r.description ? esc(r.description) : '<i>No description</i>'}</p>
      ${meta ? `<p class="meta">${meta}</p>` : ''}
      <div class="card-foot">${cbtn('data-rgo', r.id, 'out', 'Open on GitHub')}${cbtn('data-rlink', r.id, 'link', 'Copy link')}${cbtn('data-rclone', r.id, 'code', 'Copy download command')}${moreBtn(key, r.title)}</div>
    </article>`;
}

/* a website's picture panel: its preview picture, else the jar color with its icon or first letter */
function sitePic(s, jj) {
  const fallback = `<span class="site-fallback">${s.icon ? `<img class="site-img" src="${imgUrl(s.icon)}" alt="">` : esc((s.title || siteDomain(s.url) || '?').trim().charAt(0).toUpperCase())}</span>`;
  return `<div class="site-pic c-${jj.color}${s.image ? '' : ' no-pic'}">${s.image ? `<img class="site-img" src="${imgUrl(s.image)}" alt="">` : fallback}</div>`;
}
const siteIcon = s => s.icon ? `<img class="site-icon site-img" src="${imgUrl(s.icon)}" alt="">` : `<span class="site-icon none">${svg('globe')}</span>`;
function siteCard(s) {
  const jj = sjar(s.jarId), key = 's:' + s.id;
  return `<article class="card site-card c-${jj.color}${panelKey === key ? ' sel' : ''}" data-key="${esc(key)}">
      ${sitePic(s, jj)}
      <div class="card-top"><span class="tile site-tile" aria-hidden="true">${siteIcon(s)}</span>${cardStar('data-sstar', s)}</div>
      <h3><button class="card-open" data-sopen="${esc(s.id)}">${esc(s.title)}</button></h3>
      <p class="jar-name">${esc(jj.name)} <span class="repo-path">· ${esc(siteDomain(s.url))}</span></p>
      <p class="preview two">${s.description ? esc(s.description) : (waiting(s) ? '<i>Filling in details…</i>' : s.needsInfo ? '<i>Its details couldn’t be fetched</i>' : '<i>No description</i>')}</p>
      <div class="card-foot">${cbtn('data-sgo', s.id, 'out', 'Open')}${cbtn('data-slink', s.id, 'link', 'Copy link')}${moreBtn(key, s.title)}</div>
    </article>`;
}
/* a picture file that went missing: show the fallback instead of a broken image */
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('site-img')) return;
  if (img.classList.contains('site-icon')) { img.outerHTML = `<span class="site-icon none">${svg('globe')}</span>`; return; }
  const pic = img.closest('.site-pic,.site-big,.site-fallback,.site-icon-slot');
  if (pic && pic.classList.contains('site-pic') && !img.closest('.site-fallback')) { img.outerHTML = `<span class="site-fallback">${svg('globe')}</span>`; return; }
  img.remove();
}, true);

/* inside each group, items whose title matches come first (sort is stable, so the usual order stays within each part) */
const titleFirst = (list, lq) => [...list].sort((a, b) => (b.title || '').toLowerCase().includes(lq) - (a.title || '').toLowerCase().includes(lq));
function renderSearch(q) {
  const lq = q.toLowerCase();
  const found = {
    prompts: ['Prompts', titleFirst(sorted(lib.prompts.filter(p => promptHit(p, lq))), lq), promptCard],
    gits: ['Gits', titleFirst(sorted(lib.repos.filter(r => repoHit(r, lq))), lq), repoCard],
    sites: ['Websites', titleFirst(sorted(lib.sites.filter(s => siteHit(s, lq))), lq), siteCard],
  };
  const total = Object.values(found).reduce((n, g) => n + g[1].length, 0);
  $('#title').textContent = 'Search';
  $('#count').textContent = total; $('#sub').classList.remove('sr-only');
  $('#sub').innerHTML = `${total} match${total === 1 ? '' : 'es'} for “${esc(q)}” in everything you saved${total ? '<span class="sub-hint">Press Enter to pick the first result</span>' : ''}`;
  if (!total) {
    $('#grid').innerHTML = `<div class="empty"><h3>Nothing matches “${esc(q)}”</h3><p>Try a title, a jar name, or any word from the prompt.</p><button class="btn btn-ghost" id="clearQ">Clear search</button></div>`;
    return;
  }
  /* the section on screen first, then the others in their usual order */
  const order = [section, ...Object.keys(found).filter(k => k !== section)];
  const rows = order.flatMap(k => { const [label, list, card] = found[k]; return list.length ? [{ head: `<h2 class="group-title">${label} <span>${list.length}</span></h2>` }, ...list.map(x => ({ x, card }))] : []; });
  $('#grid').innerHTML = firstCards('search ' + section + ' ' + sort + ' ' + lq, rows, r => r.head || r.card(r.x));
}

function renderMain() {
  const q = $('#q').value.trim();
  drawRest = null;
  if (q) { renderSearch(q); return; }
  const titles = { all: sec().all, fav: isGits() ? 'Favorite gits' : isSites() ? 'Favorite websites' : 'Favorites', recent: 'Recently used' };
  const j = view.type === 'jar' ? jarList().find(x => x.id === view.id) || jarList()[0] : null;
  $('#title').textContent = j ? j.name : titles[view.type];
  const list = visible();
  $('#count').textContent = list.length; $('#sub').classList.add('sr-only');
  $('#sub').textContent = isGits() ? `${plural(list.length, 'git')}. Your library of GitHub repos.` : isSites() ? `${plural(list.length, 'website')}. Your library of links.` : plural(list.length, 'prompt');
  if (!list.length) {
    let html;
    if (isSites()) {
      if (view.type === 'fav') html = `<h3>No favorite websites yet</h3><p>Click the star on a site you come back to and it’ll show up here.</p>`;
      else if (view.type === 'recent') html = `<h3>Nothing opened yet</h3><p>Websites you open or copy show up here, newest first.</p>`;
      else html = `<h3>${j ? 'This jar is empty' : 'Add your first website'}</h3><p>Paste a link and PromptJar fills in the rest. Or bring in your browser’s bookmarks.</p><div class="empty-actions"><button class="btn btn-orange" id="emptyAdd">Add a website</button>${j ? '' : '<button class="btn btn-ghost" id="emptyImport">Import bookmarks</button>'}</div>`;
    } else if (isGits()) {
      if (view.type === 'fav') html = `<h3>No favorite gits yet</h3><p>Click the star on a git you come back to and it’ll show up here.</p>`;
      else if (view.type === 'recent') html = `<h3>Nothing opened yet</h3><p>Gits you open or copy show up here, newest first.</p>`;
      else html = `<h3>${j ? 'This jar is empty' : 'Add your first git'}</h3><p>Paste a GitHub link and PromptJar fills in the rest.</p><button class="btn btn-orange" id="emptyAdd">Add a git</button>`;
    } else if (view.type === 'fav') html = `<h3>No favorites yet</h3><p>Click the star on a prompt you use a lot and it’ll show up here.</p>`;
    else if (view.type === 'recent') html = `<h3>Nothing copied yet</h3><p>Prompts you copy show up here, newest first.</p>`;
    else html = `<h3>${j ? 'This jar is empty' : 'Add your first prompt'}</h3><p>Save a prompt you use often and it’ll be one click away.</p><button class="btn btn-orange" id="emptyAdd">Add a prompt</button>`;
    $('#grid').innerHTML = `<div class="empty">${html}</div>`;
    return;
  }
  $('#grid').innerHTML = firstCards([section, view.type, view.id, sort].join(' '), list, isGits() ? repoCard : isSites() ? siteCard : promptCard);
}
$('.main').addEventListener('scroll', moreCards, { passive: true });
window.addEventListener('resize', moreCards);

const FOCUS_KEYS = ['data-more', 'data-star', 'data-view', 'data-jar', 'data-jar-edit', 'data-copy', 'data-fill', 'data-open', 'data-sort', 'data-section', 'data-rstar', 'data-ropen', 'data-rgo', 'data-rlink', 'data-rclone', 'data-sstar', 'data-sopen', 'data-sgo', 'data-slink'];
function render() {
  const a = document.activeElement;
  const key = a && a.hasAttribute && FOCUS_KEYS.find(k => a.hasAttribute(k));
  const val = key && a.getAttribute(key);
  renderSide(); renderMain(); syncPanel();
  if (key) { const el = document.querySelector(`[${key}="${CSS.escape(val)}"]`); if (el) el.focus(); }
}

/* ---------- toast, copy ---------- */
let toastTimer;
function toast(msg, isError) {
  $('#toastText').textContent = msg;
  $('#toast').classList.toggle('error', !!isError);
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), isError ? 4000 : 1800);
}
async function copyText(text, msg, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (_) { /* no luck */ }
    ta.remove();
  }
  if (!ok) { toast('Couldn’t copy. Open the prompt, select the text and press Ctrl+C.', true); return false; }
  toast(msg || 'Copied to your clipboard');
  if (btn) {
    const was = copied.get(btn); /* clicked again while it still shows the tick: keep the real icon, start the time again */
    if (was) clearTimeout(was.timer);
    const old = was ? was.old : btn.innerHTML;
    if (btn.classList.contains('cbtn')) btn.innerHTML = svg('check'); else btn.textContent = 'Copied';
    btn.classList.add('done');
    copied.set(btn, { old, timer: setTimeout(() => { copied.delete(btn); if (btn.isConnected) { btn.innerHTML = old; btn.classList.remove('done'); } }, 1400) });
  }
  return true;
}
const copied = new WeakMap(); /* button -> { old: its own icon, timer } */
const USED_MS = 2000; /* "last used" is written a moment later, with whatever else changed */
function markUsed(p) { p.lastUsed = Date.now(); persistLater(USED_MS); }
/* after using something from its card: the Recently used list shows the new order once the "copied" tick is gone. Other
 * lists keep their place, so cards don't jump away under the mouse. */
let usedTimer = null;
function afterUse() {
  renderSide();
  clearTimeout(usedTimer);
  if (view.type === 'recent') usedTimer = setTimeout(() => { if (view.type === 'recent' && !document.querySelector('.overlay.open')) render(); }, 1500);
}

/* ---------- dialogs ---------- */
let lastFocus = null;
const READ_ONLY_FORMS = ['#editOverlay', '#jarOverlay', '#gitEditOverlay', '#siteEditOverlay', '#importOverlay'];
function openOverlay(id, focusSel) {
  if (readOnly && READ_ONLY_FORMS.includes(id)) { toast('PromptJar couldn’t open your prompts file, so it can’t save changes. Close PromptJar and open it again in a minute.', true); return; }
  const already = document.querySelector('.overlay.open');
  if (already && already.id === 'dlgOverlay' && id !== '#dlgOverlay' && dlg) { dlgPending = dlg; dlg = null; } /* shown again when this closes */
  if (already) already.classList.remove('open'); else lastFocus = document.activeElement;
  $('.app').inert = true;
  $(id).classList.add('open');
  const target = focusSel ? $(id).querySelector(focusSel) : $(id).querySelector('input:not([type=radio]),textarea,button:not([data-close])');
  if (target) target.focus();
  formSnap = EDIT_FORMS.includes(id) ? snapForm($(id)) : null;
  const dz = $(id).querySelector('.discard-zone'); if (dz) dz.hidden = true;
}
/* ---------- never throw away what was typed (Escape, a click outside, or the X ask first) ---------- */
const EDIT_FORMS = ['#editOverlay', '#jarOverlay', '#gitEditOverlay', '#siteEditOverlay'];
let formSnap = null, discardBack = null;
let afterDiscard = null; /* what to do once the user agrees to throw the typing away */
const snapForm = o => JSON.stringify([...o.querySelectorAll('input,textarea,select')].filter(x => !x.closest('.confirm-zone')).map(x => x.type === 'radio' ? x.checked : x.value));
EDIT_FORMS.forEach(id => {
  const z = document.createElement('div');
  z.className = 'confirm-zone discard-zone'; z.hidden = true; z.setAttribute('role', 'alert');
  z.innerHTML = '<p>Discard what you typed?</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-keep>Keep editing</button><button type="button" class="btn btn-danger" data-discard>Discard</button></div>';
  const acts = $(id).querySelector('.modal').lastElementChild; /* in the bottom button row, so it is always in view */
  acts.insertBefore(z, acts.firstChild);
});
/* an edit form is open and holds typing that isn't saved */
function formIsDirty() {
  const open = document.querySelector('.overlay.open');
  return !!(open && formSnap && EDIT_FORMS.includes('#' + open.id) && snapForm(open) !== formSnap);
}
/* close the open dialog, but ask first if an edit form holds unsaved typing */
function tryClose() {
  const open = document.querySelector('.overlay.open');
  if (!open || !formSnap || !EDIT_FORMS.includes('#' + open.id) || snapForm(open) === formSnap) { closeOverlays(); return; }
  const z = open.querySelector('.discard-zone');
  if (!z.hidden) return;
  const f = document.activeElement;
  discardBack = f && open.contains(f) && f.matches('input,textarea,select') ? f : preDownFocus;
  submitting = null; /* a Save that still waits for its lookup must not answer this question by itself */
  z.hidden = false;
  z.querySelector('[data-keep]').focus();
}
function keepEditing() {
  afterDiscard = null;
  const open = document.querySelector('.overlay.open'); if (!open) return;
  open.querySelector('.discard-zone').hidden = true;
  if (discardBack && discardBack.isConnected && open.contains(discardBack)) discardBack.focus();
  discardBack = null;
}
function closeOverlays() {
  if (restoring) return; /* the "please wait" window stays until the work is done */
  formSnap = null; discardBack = null; afterDiscard = null;
  endLookups();
  if (dlg && $('#dlgOverlay').classList.contains('open')) answerDlg(null); /* closed with Escape, the X or a click outside */
  $$('.overlay.open').forEach(o => o.classList.remove('open'));
  $('.app').inert = false;
  if (askResolve) { const r = askResolve; askResolve = null; r(null); } /* closed without an answer */
  if (lastFocus && lastFocus.isConnected && lastFocus.getClientRects().length) lastFocus.focus();
  else if (lastFocus && lastFocus.isConnected) ($('#addBtn') || $('#q')).focus();
  else if (lastFocus && lastFocus.attributes) {
    const key = FOCUS_KEYS.find(k => lastFocus.hasAttribute(k));
    const el = key && document.querySelector(`[${key}="${CSS.escape(lastFocus.getAttribute(key))}"]`);
    (el || $('#q')).focus();
  }
  lastFocus = null;
  if (chooseLater) { chooseLater = false; setTimeout(chooseVersion, 0); }
  if (dlgPending) { const p = dlgPending; dlgPending = null; setTimeout(() => { if (!dlg && !dlgPending) showDlg(p); }, 0); } /* a message that waited; a newer one wins */
}

let askResolve = null;
function ask(title, detail, yesLabel, danger, noLabel) {
  if (askResolve) { const r = askResolve; askResolve = null; r(null); } /* a newer question replaces an unanswered one */
  $('#askTitle').textContent = title;
  $('#askDetail').textContent = detail;
  $('#askYes').textContent = yesLabel || 'OK';
  $('#askNo').textContent = noLabel || 'Cancel';
  $('#askNo').hidden = noLabel === false; $('#askActions').hidden = false;
  $('#askYes').className = 'btn ' + (danger === 'equal' ? 'btn-ghost' : danger ? 'btn-danger' : 'btn-orange'); /* equal: neither answer is the recommended one */
  openOverlay('#askOverlay', noLabel === false ? '#askYes' : '#askNo');
  return new Promise(res => { askResolve = res; });
}
$('#askYes').addEventListener('click', () => { const r = askResolve; askResolve = null; closeOverlays(); if (r) r(true); });
$('#askNo').addEventListener('click', () => { const r = askResolve; askResolve = null; closeOverlays(); if (r) r(false); });

/* ---------- PromptJar's own messages from the app (About, updates), asked by the main process ----------
 * Everything that comes from outside (titles, notes, the file path) is set as text, never as HTML. */
const JAR_ART = '<rect class="f-lid" x="23" y="16" width="48" height="14" rx="6"/><path class="f-orange" d="M17 42a14 14 0 0 1 14-14h32a14 14 0 0 1 14 14v24a22 22 0 0 1-22 22H39a22 22 0 0 1-22-22z"/><circle class="f-face" cx="37" cy="54" r="4.4"/><circle class="f-face" cx="57" cy="54" r="4.4"/><path class="s-face" d="M38 66q9 8 18 0" fill="none" stroke-width="5" stroke-linecap="round"/>'; /* the smiling jar of the logo, at 96 px */
const SPARKS = '<path class="dlg-pop f-butter s-art-ink" d="M10 18l2.5 5.5L18 26l-5.5 2.5L10 34l-2.5-5.5L2 26l5.5-2.5z" stroke-width="2" stroke-linejoin="round"/><path class="dlg-pop f-mint s-art-ink" d="M86 6l1.8 4.2L92 12l-4.2 1.8L86 18l-1.8-4.2L80 12l4.2-1.8z" stroke-width="2" stroke-linejoin="round"/>';
const badge = (fill, inner) => `<g class="dlg-pop"><circle class="f-${fill} s-art-ink" cx="78" cy="76" r="16" stroke-width="3"/>${inner}</g>`;
const B_CHECK = '<path class="s-art-ink" d="m71 76 5 5 9-10" fill="none" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>';
const B_UP = '<path class="s-art-ink" d="M78 85V68m0 0-6 6m6-6 6 6" fill="none" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>';
const B_DOWN = '<path class="s-art-ink" d="M78 67v17m0 0-6-6m6 6 6-6" fill="none" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>';
const B_BANG = '<path class="s-art-ink" d="M78 67v10" stroke-width="3.6" stroke-linecap="round"/><circle class="f-art-ink" cx="78" cy="84" r="2.3"/>';
const B_INFO = '<path class="s-art-ink" d="M78 74v10" stroke-width="3.6" stroke-linecap="round"/><circle class="f-art-ink" cx="78" cy="68" r="2.3"/>';
const DLG_ART = {
  about: SPARKS,
  update: SPARKS + badge('peach', B_UP),
  downloading: badge('sky', B_DOWN),
  ready: badge('mint', B_CHECK),
  updated: SPARKS + badge('mint', B_CHECK),
  ok: badge('mint', B_CHECK),
  warn: badge('butter', B_BANG),
  info: badge('sky', B_INFO),
  checking: '<circle class="dlg-spin s-orange" cx="48" cy="52" r="44" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="40 236"/>',
};
const ICON_FOLDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; };
let dlg = null, dlgPending = null, aboutAuto = true;
const ICON_REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>';
const LICENCES = [['Electron', 'MIT licence'], ['electron-updater', 'MIT licence'], ['Bricolage Grotesque font', 'SIL Open Font Licence 1.1'], ['Figtree font', 'SIL Open Font Licence 1.1']];
/* the update line in About (st from the main process: { state, version, percent }) */
function updateLine(st, auto) {
  const s = (st && st.state) || 'idle', v = (st && st.version) || '';
  switch (s) {
    case 'source': return 'Updates work in the installed app.';
    case 'portable': return v ? 'PromptJar ' + v + ' is out. This portable copy doesn’t update itself: get it from GitHub.' : 'This portable copy doesn’t update itself. New versions are on GitHub.';
    case 'checking': return 'Checking for updates…';
    case 'uptodate': return 'You’re up to date.';
    case 'downloading': return 'Downloading ' + v + '… ' + Math.max(0, Math.min(100, Math.round(st.percent) || 0)) + '%';
    case 'ready': return 'PromptJar ' + v + ' is ready. Restart to update.';
    case 'error': return v ? 'PromptJar ' + v + ' is out, but it didn’t download. Check for updates to try again.' : 'Couldn’t check for updates. Try again later.';
    default: return ''; /* the switch under it says enough */
  }
}
/* news (electron/changelog.cjs): { version, since, changes: [{ version, items }], general }. With `since` it covers several
 * versions: a heading for each, newest first. The general line stands on its own at the end, or is the list if there is nothing else. */
const GENERAL_LINE = 'General performance and stability improvements.';
function whatsNewBox(news) {
  const box = mk('div', 'whats-new'), scroll = mk('div', 'whats-new-scroll');
  const title = mk('h3', '', 'What’s new ' + (news.since ? 'since ' + news.since : 'in ' + news.version)); title.id = 'whatsNewTitle';
  const list = items => { const ul = mk('ul'); items.forEach(i => ul.append(mk('li', '', i))); return ul; };
  news.changes.forEach(c => { if (news.since) scroll.append(mk('h4', '', 'Version ' + c.version)); scroll.append(list(c.items)); });
  if (news.general) scroll.append(news.changes.length ? mk('p', 'general', GENERAL_LINE) : list([GENERAL_LINE]));
  else if (!news.changes.length) scroll.append(mk('p', 'none', 'No details were written for this version.'));
  scroll.setAttribute('role', 'group'); scroll.setAttribute('aria-labelledby', title.id);
  box.append(title, scroll);
  return box;
}
function renderDlg(spec) {
  const kind = String(spec.kind || 'info');
  $('#dlgOverlay .modal').className = 'modal narrow dlg dlg-k-' + kind;
  $('#dlgArt').innerHTML = `<svg viewBox="0 0 96 96">${kind === 'checking' ? '<circle class="s-spin-track" cx="48" cy="52" r="44" fill="none" stroke-width="4"/>' : ''}${JAR_ART}${DLG_ART[kind] || ''}</svg>`; /* fixed drawings, no outside text */
  $('#dlgEyebrow').textContent = spec.eyebrow || '';
  $('#dlgTitle').textContent = spec.title || 'PromptJar';
  $('#dlgDetail').textContent = spec.detail || '';
  const body = $('#dlgBody'); body.textContent = '';
  if (kind === 'about') {
    const mark = mk('p', 'about-mark'); mark.append('prompt', mk('b', '', 'jar'));
    const facts = mk('div', 'about-facts');
    const libRow = mk('div'); libRow.innerHTML = ICON_FOLDER;
    const lt = mk('div'); lt.append(mk('b', '', 'Your library is saved on this computer'), mk('p', 'about-path', spec.path || ''));
    const show = mk('button', 'inline-link', 'Show the folder'); show.type = 'button'; show.dataset.dlgFolder = ''; lt.append(show); libRow.append(lt);
    const priv = mk('div'); priv.innerHTML = ICON_LOCK;
    const pt = mk('div'); pt.append(mk('b', '', 'Private by design'), mk('p', '', 'PromptJar never sends your prompts anywhere. It goes online only to look up the links you add and to check for updates.')); priv.append(pt);
    const upd = mk('div', 'about-upd'); upd.innerHTML = ICON_REFRESH;
    const ut = mk('div'); ut.append(mk('b', '', 'Updates'), mk('p', 'about-upd-text', updateLine(spec.update, spec.autoUpdate)));
    if (!spec.update || spec.update.state !== 'source') {
      const lab = mk('label', 'about-auto'), box = mk('input'); box.type = 'checkbox'; box.checked = spec.autoUpdate !== false; box.dataset.dlgAuto = '';
      lab.append(box, mk('span', '', 'Check automatically when PromptJar starts')); ut.append(lab);
    }
    upd.append(ut);
    aboutAuto = spec.autoUpdate !== false;
    facts.append(libRow, priv, upd);
    const center = mk('div', 'about-head'); center.append(mark, mk('span', 'about-ver', 'Version ' + (spec.version || '')), mk('p', 'about-tag', 'A playful library for your AI prompts, GitHub repos and websites, kept in colored jars.'));
    const by = mk('p', 'about-by', 'Created by Ali Chehade Farhat');
    const foot = mk('div', 'about-foot');
    const gh = mk('button', 'inline-link', 'GitHub page'); gh.type = 'button'; gh.dataset.dlgGithub = '';
    const tour = mk('button', 'inline-link', 'Take the tour'); tour.type = 'button'; tour.dataset.dlgTour = '';
    const lic = mk('button', 'inline-link', 'Licences'); lic.type = 'button'; lic.dataset.dlgLic = ''; lic.setAttribute('aria-expanded', 'false'); lic.setAttribute('aria-controls', 'aboutLic');
    foot.append(gh, tour, lic);
    const list = mk('ul', 'about-lic'); list.id = 'aboutLic'; list.hidden = true;
    LICENCES.forEach(([name, what]) => { const li = mk('li'); li.append(mk('b', '', name), mk('span', '', what)); list.append(li); });
    body.append(center, facts, by, foot, list);
  }
  if (kind === 'update') {
    const v = mk('div', 'dlg-versions'); v.setAttribute('aria-label', 'From version ' + (spec.current || '') + ' to ' + (spec.version || ''));
    v.append(mk('span', '', spec.current || ''));
    v.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>');
    v.append(mk('span', 'new', spec.version || ''));
    body.append(v, whatsNewBox(spec.news));
  }
  if (kind === 'updated') body.append(whatsNewBox(spec.news));
  if (kind === 'downloading') {
    const start = Math.max(0, Math.min(100, Number(spec.progress) || 0));
    const w = mk('div', 'dlg-progress'); const pr = mk('progress'); pr.max = 100; pr.value = start; pr.id = 'dlgBar'; pr.setAttribute('aria-label', 'Download progress');
    const pct = mk('span', '', start + '%'); pct.id = 'dlgPct'; w.append(pr, pct); body.append(w);
  }
  const acts = $('#dlgActions'); acts.textContent = '';
  const btns = Array.isArray(spec.buttons) && spec.buttons.length ? spec.buttons.slice(0, 3) : [{ id: 'ok', label: 'OK', style: 'ink' }];
  btns.forEach(b => { const x = mk('button', 'btn btn-' + ({ orange: 'orange', ink: 'ink', ghost: 'ghost' }[b.style] || 'ghost'), b.label || 'OK'); x.type = 'button'; x.dataset.dlgAnswer = String(b.id || ''); acts.append(x); });
}
let lastTyped = 0, dlgTimer = null;
function showDlg(spec) {
  const open = document.querySelector('.overlay.open');
  clearTimeout(dlgTimer);
  /* typing right now (a blank, the search box): a window that takes the keyboard could swallow an Enter. Wait for a pause. */
  const f = document.activeElement;
  if (!open && f && f.matches('input:not([type=checkbox]):not([type=radio]),textarea') && Date.now() - lastTyped < 3000) { dlgPending = spec; dlgTimer = setTimeout(() => { if (dlgPending === spec) { dlgPending = null; showDlg(spec); } }, 1000); return; }
  if (open && open.id !== 'dlgOverlay') { dlgPending = spec; return; } /* never cover another window (a form, a question, half-filled blanks): wait until it closes */
  dlg = spec; renderDlg(spec); api.dialogShown(spec.id);
  if (open && open.id === 'dlgOverlay') { $('#dlgActions').lastElementChild.focus(); return; }
  openOverlay('#dlgOverlay', '#dlgActions .btn:last-child');
}
function answerDlg(choice) {
  if (!dlg) return;
  const id = dlg.id; dlg = null;
  api.answerDialog(id, choice);
}
if (api.onDialog) {
  api.onDialog(spec => { if (!spec || typeof spec !== 'object') return; dlgPending = null; showDlg(spec); });
  if (api.onUpdateStatus) api.onUpdateStatus(st => { const el = $('#dlgOverlay.open .about-upd-text'); if (el && dlg && dlg.kind === 'about') el.textContent = updateLine(st, aboutAuto); });
  api.onDialogProgress(pct => {
    if (!dlg || dlg.kind !== 'downloading' || !$('#dlgBar')) return;
    const v = Math.max(0, Math.min(100, Math.round(pct) || 0)); $('#dlgBar').value = v; $('#dlgPct').textContent = v + '%';
  });
}

if (api.onProblem) api.onProblem(msg => toast(msg, true));
const NO_BROWSER = 'Windows couldn’t open your browser. Copy the link and open it yourself.';
function openFolder() { api.showDataFolder().then(ok => { if (!ok) toast('Windows couldn’t open the PromptJar folder.', true); }, () => toast('Windows couldn’t open the PromptJar folder.', true)); }

/* view + fill blanks */
function blankValues() { const v = Object.create(null); $$('[data-blank]').forEach(i => { if (i.value.trim()) v[i.dataset.blank] = i.value.trim(); }); return v; }
function updatePreview() {
  const v = blankValues();
  $('#vText').innerHTML = splitBlanks(current.text).map((part, i) => i % 2 ? (v[part] ? `<strong>${esc(v[part])}</strong>` : `<span class="blank">${esc(part)}</span>`) : esc(part)).join('');
}
const MAX_BLANKS = 100;
let viewSnap = '';
/* fills the prompt panel; the blank boxes are rebuilt only when the prompt's text changed, so typing in them survives a redraw */
function fillView(p) {
  const j = jar(p.jarId);
  $('#vTag').textContent = j.name; $('#vTag').className = 'jar-name c-' + j.color;
  $('#vTitle').textContent = p.title;
  $('#vDesc').textContent = p.description || '';
  $('#vDesc').hidden = !p.description;
  paintPanelStar('#vStar', p);
  const snap = p.id + '\n' + p.text;
  if (snap === viewSnap) { keptBlanks.delete(p.id); updatePreview(); return; } /* they are still in the boxes */
  if (viewSnap.startsWith(p.id + '\n')) keepBlanks(); /* its text was edited while it is open */
  viewSnap = snap;
  $('#vText').innerHTML = withBlanks(p.text);
  const all = blanksOf(p.text), b = all.slice(0, MAX_BLANKS); /* thousands of boxes would freeze the window */
  $('#vFills').innerHTML = b.length ? '<h3>Fill in the blanks <span class="optional">(optional)</span></h3>' + (all.length > b.length ? `<p class="hint">This prompt has ${all.length} blanks. The first ${b.length} can be filled in here, the rest are copied as they are.</p>` : '') + b.map((x, i) => `<div class="field"><label for="b${i}">${esc(x)}</label><input id="b${i}" data-blank="${esc(x)}" maxlength="2000" placeholder="Leave empty to keep it as {${esc(x)}}"></div>`).join('') : '';
  $('#vFills').hidden = !b.length;
  putBlanksBack(p);
}
/* What was typed in the blanks of a prompt whose panel PromptJar closed or changed by itself: it is there again when that
 * prompt is opened the next time (until PromptJar closes). Closed by hand, it is gone. */
const keptBlanks = new Map(); /* prompt id -> { blank name: text } */
function keepBlanks() {
  if (!current) return;
  const typed = Object.create(null); let any = false;
  $$('#vFills [data-blank]').forEach(i => { if (i.value.trim()) { typed[i.dataset.blank] = i.value; any = true; } });
  if (any) keptBlanks.set(current.id, typed);
}
function putBlanksBack(p) {
  const typed = keptBlanks.get(p.id); if (!typed) return;
  keptBlanks.delete(p.id);
  $$('#vFills [data-blank]').forEach(i => { if (typed[i.dataset.blank] && !i.value) i.value = typed[i.dataset.blank]; });
  updatePreview();
}
function openView(p, quiet) {
  if (current !== p) viewSnap = ''; /* opening the one that is already open keeps what was filled in */
  current = p;
  $('#vDelZone').hidden = true;
  fillView(p);
  openPanel('#viewOverlay', 'p:' + p.id, quiet ? '' : blanksOf(p.text).length ? '#b0' : '#vCopy');
}

/* ---------- the side panel: one prompt, git or website, next to the cards (not a dialog: the cards stay usable) ---------- */
const PANELS = ['#viewOverlay', '#gitViewOverlay', '#siteViewOverlay'];
let panelKey = null; /* 'p:<id>', 'r:<id>' or 's:<id>' of the item in the panel */
function paintPanelStar(sel, x) {
  const b = $(sel);
  b.setAttribute('aria-pressed', String(!!x.fav));
  b.title = x.fav ? 'Remove from favorites' : 'Add to favorites';
  b.innerHTML = svg('star', x.fav);
}
function markSelected() { $$('#grid .card').forEach(c => c.classList.toggle('sel', c.dataset.key === panelKey)); }
function openPanel(id, key, focusSel) {
  PANELS.forEach(p => $(p).classList.toggle('open', p === id));
  panelKey = key;
  $('.app').classList.add('has-panel');
  $(id).querySelector('.panel-body').scrollTop = 0;
  markSelected();
  const target = focusSel && $(id).querySelector(focusSel);
  if (target) target.focus();
}
/* close the panel; with focusCard, keyboard focus goes back to the card it came from (or the search box) */
function closePanel(focusCard) {
  if (!panelKey) return;
  const key = panelKey;
  PANELS.forEach(p => $(p).classList.remove('open'));
  panelKey = null; current = currentRepo = currentSite = null; viewSnap = '';
  $('.app').classList.remove('has-panel');
  markSelected();
  if (focusCard) { const el = document.querySelector(`#grid [data-key="${CSS.escape(key)}"] .card-open`); (el || $('#q')).focus(); }
}
const panelItem = () => !panelKey ? null : panelKey[0] === 'p' ? promptById(panelKey.slice(2)) : panelKey[0] === 'r' ? repoById(panelKey.slice(2)) : siteById(panelKey.slice(2));
/* open a jar: a panel with something from another jar would only be in the way */
function showJar(id) {
  view = { type: 'jar', id };
  const x = panelItem(); /* a search can have opened it from another section */
  if (x && !(x.jarId === id && itemList().includes(x))) { keepBlanks(); closePanel(false); }
}
/* something new was saved while the panel shows an older one: the new one takes its place. The keyboard stays where it is,
 * except in a narrow window, where the panel lies over the button it came from. */
function showSaved(x, open) {
  if (!panelKey) return;
  keepBlanks();
  open(x, getComputedStyle($('.panel.open').parentElement).position !== 'fixed');
}
/* after any change: show the item's latest details, or close the panel if the item is gone */
function syncPanel() {
  if (!panelKey) return;
  const x = panelItem();
  if (!x) { closePanel(false); return; }
  if (panelKey[0] === 'p') { current = x; fillView(x); }
  else if (panelKey[0] === 'r') { currentRepo = x; fillGitView(x); }
  else { currentSite = x; fillSiteView(x); }
}

/* ---------- the jar list of a form, with "+ Create a new jar…" as its last line ----------
 * The name is asked for right there, in place of the list, so the form stays open with everything typed in it. */
const JAR_LISTS = { e: 'jars', g: 'repoJars', s: 'siteJars' }; /* the form's letter -> its jars */
const freeColor = list => { const used = new Set(list.map(x => x.color)); return COLORS.find(c => !used.has(c)) || COLORS[list.length % COLORS.length]; };
const sameName = s => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/* the jar a new prompt, git or website was last saved to, each kind apart: the next one starts there. Remembered on this
 * computer, like the choice between cards and list. */
let lastJar = {};
try { const x = JSON.parse(localStorage.getItem('pj.lastJar')); if (x && typeof x === 'object') lastJar = x; } catch (e) { /* none yet, or unreadable: the first jar */ }
function savedTo(k, id) {
  lastJar = { ...lastJar, [k]: id };
  try { localStorage.setItem('pj.lastJar', JSON.stringify(lastJar)); } catch (e) { /* remembered until PromptJar closes */ }
}
/* where a new one starts: the jar that is open, else the last one saved to, else the first */
const startJar = (k, inSection) => inSection && view.type === 'jar' ? view.id : (lib[JAR_LISTS[k]].find(j => j.id === lastJar[k]) || lib[JAR_LISTS[k]][0]).id;
let madeJar = null; /* { sel, at }: the second press of a double click or a double Enter must not reach the form underneath */
function fillJars(k, chosen) {
  const sel = $(`#${k}Jar`);
  sel.innerHTML = lib[JAR_LISTS[k]].map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('') + '<option value="" data-new>+ Create a new jar…</option>';
  sel.value = chosen;
  if (!sel.value) sel.selectedIndex = 0;
  sel.dataset.was = sel.value;
  askJarName(k, false); $(`#${k}JarSaid`).textContent = '';
}
/* show the name box instead of the list, or the list again */
function askJarName(k, on) {
  const sel = $(`#${k}Jar`), input = $(`#${k}NewJar`);
  $(`#${k}NewJarBox`).hidden = !on; sel.hidden = on; sel.parentElement.querySelector(`label[for="${k}Jar"]`).hidden = on;
  jarNameMissing(k, false);
  input.value = '';
}
function jarNameMissing(k, on) {
  const input = $(`#${k}NewJar`);
  input.closest('.field').classList.toggle('invalid', on);
  if (on) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', k + 'NewJarErr'); input.focus(); }
  else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
}
/* make the jar whose name was typed and choose it. -> false if the name is still missing */
function makeJar(k) {
  if ($(`#${k}NewJarBox`).hidden) return true;
  const input = $(`#${k}NewJar`), name = input.value.trim(), list = lib[JAR_LISTS[k]];
  if (!name) { jarNameMissing(k, true); return false; }
  const had = list.find(j => j.name === name) || list.find(j => sameName(j.name) === sameName(name)), j = had || { id: uid(), name, color: freeColor(list), icon: 'star' };
  if (!had) { list.push(j); persist(); render(); }
  fillJars(k, j.id);
  $(`#${k}JarSaid`).textContent = had ? 'You already have a jar with this name, so it’s chosen.' : 'New jar created. You can change its color and icon in the sidebar.';
  return true;
}
for (const k of Object.keys(JAR_LISTS)) {
  const sel = $(`#${k}Jar`);
  sel.insertAdjacentHTML('afterend', `<div class="new-jar" id="${k}NewJarBox" hidden><label for="${k}NewJar">Name of the new jar</label><div class="new-jar-row"><input id="${k}NewJar" maxlength="40" placeholder="Podcast" dir="auto" autocomplete="off"><button type="button" class="btn btn-ink" id="${k}NewJarOk">Create jar</button><button type="button" class="btn btn-ghost" id="${k}NewJarNo">Back</button></div></div><span class="err" id="${k}NewJarErr" role="alert">Give your jar a name.</span><span class="hint" id="${k}JarSaid" role="status"></span>`);
  const done = () => { if (makeJar(k)) { madeJar = { sel, at: Date.now() }; sel.focus(); } };
  const back = () => { submitting = null; askJarName(k, false); sel.focus(); }; /* a Save that waits for a lookup was meant for that name */
  let byKey = false; /* an arrow key, End or Page Down in the closed list: it chooses as it goes, so the last line must be picked on purpose */
  sel.addEventListener('keydown', e => {
    if (!/^(Arrow|Page|End$|Home$)/.test(e.key)) return;
    byKey = true; setTimeout(() => { byKey = false; }, 0);
  });
  sel.addEventListener('change', () => {
    $(`#${k}JarSaid`).textContent = '';
    if (byKey && 'new' in sel.selectedOptions[0].dataset) {
      const last = sel.options.length - 2, wasLast = sel.dataset.was === sel.options[last].value;
      sel.selectedIndex = last; sel.dataset.was = sel.value;
      if (wasLast) try { sel.showPicker(); } catch (_) { /* it stays closed */ } /* already at the end: show the list with the last line in it */
      return;
    }
    if (!('new' in sel.selectedOptions[0].dataset)) { sel.dataset.was = sel.value; return; }
    sel.value = sel.dataset.was; /* always a real jar, whatever happens next */
    askJarName(k, true); $(`#${k}NewJar`).focus();
  });
  $(`#${k}NewJarOk`).addEventListener('click', done);
  $(`#${k}NewJarNo`).addEventListener('click', back);
  $(`#${k}NewJar`).addEventListener('input', () => jarNameMissing(k, false));
  $(`#${k}NewJar`).addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(); }
  });
  $(`#${k}NewJarBox`).addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.isComposing) e.stopPropagation(); /* it ends the half-typed word, not the name */
    else if (e.key === 'Escape' && sel.closest('.modal').querySelector('.discard-zone').hidden) { e.preventDefault(); e.stopPropagation(); back(); }
  });
}
let clickedIn = null; /* the window that was open when a click began */
for (const type of ['mousedown', 'click']) document.addEventListener(type, e => {
  const open = document.querySelector('.overlay.open');
  if (type === 'mousedown' && e.detail < 2) { madeJar = null; clickedIn = open; return; } /* a new click of its own */
  /* the second half of a double click whose first half opened or closed a window, or made the jar */
  if (e.detail > 1 && (open !== clickedIn || (madeJar && Date.now() - madeJar.at < 1000))) { e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const again = madeJar && e.target === madeJar.sel && Date.now() - madeJar.at < 600;
  /* Enter held down is one press, also when the first one opened or closed a window; only text goes on with new lines */
  if (again || (e.repeat && !e.target.matches('textarea'))) { e.preventDefault(); e.stopPropagation(); }
}, true);

/* the lines under the prompt: how many blanks were understood, in the yellow of the cards; the how-to when there are none.
 * Words in [square brackets] are only offered: they can be meant as they are, such as a note to an AI. */
const BLANK_HINT = $('#eTextHint').textContent, BLANKS_SHOWN = 12;
let blankSnap = null;
/* what a screen reader says with the text box: only the lines that are on screen */
function describeText() {
  $('#eText').setAttribute('aria-describedby', [['eTextLoose', !$('#eTextOffer').hidden], ['eTextHint', !$('#eTextHint').hidden], ['eTextErr', $('#fText').classList.contains('invalid')]].filter(x => x[1]).map(x => x[0]).join(' '));
}
function showBlanks() {
  const text = $('#eText').value, all = blanksOf(text), shown = all.slice(0, BLANKS_SHOWN), loose = bracketsOf(text), named = loose.slice(0, 3);
  const snap = [all.length, ...shown, loose.length, ...named].join('\n');
  if (snap === blankSnap) return;
  blankSnap = snap;
  const count = all.length ? `${all.length.toLocaleString('en')} blank${all.length === 1 ? '' : 's'} found` : '', more = all.length - shown.length;
  $('#eTextHint').innerHTML = count ? `<b>${count}:</b> ` + shown.map(b => `<span class="blank">${esc(b)}</span>`).join(' ') + (more ? ` and ${more.toLocaleString('en')} more` : '') : esc(BLANK_HINT);
  $('#eTextHint').hidden = !count && !!loose.length;
  const rest = loose.length - named.length, names = named.map(x => `<b>[${esc(x)}]</b>`); if (rest) names.push(rest.toLocaleString('en') + ' more');
  const last = names.pop();
  $('#eTextOffer').hidden = !loose.length;
  $('#eTextLoose').innerHTML = loose.length ? (names.length ? names.join(', ') + ' and ' : '') + last + (loose.length === 1 ? ' looks like a blank.' : ' look like blanks.') : '';
  $('#eTextTurn').textContent = loose.length === 1 ? 'Turn into a blank' : 'Turn into blanks';
  describeText();
  const aloud = [count, $('#eTextLoose').textContent].filter(Boolean).join('. ');
  if ($('#eTextCount').textContent !== aloud) $('#eTextCount').textContent = aloud; /* read aloud only when it changes */
  /* in a low window the line can lie under the buttons: bring it up while typing, as long as the text box fits above it */
  const box = $('#eText');
  if (document.activeElement === box && box.offsetHeight < $('#editForm').clientHeight - 180) $(loose.length ? '#eTextOffer' : '#eTextHint').scrollIntoView({ block: 'nearest' });
}
/* Typed in like a person would, so Ctrl+Z takes it back in one step; the cursor and the scrolling stay where they are.
 * Chromium needs seconds for that from about 1,000 lines on (4 minutes for 10,000), so a text with many lines is put in
 * place directly and its one step back is kept here. */
const TYPED_LINES = 300;
let turned = []; /* a long text before and after each time, oldest first */
function setText(box, text) {
  const at = [box.selectionStart, box.selectionEnd, box.scrollTop];
  box.value = text; box.dispatchEvent(new Event('input', { bubbles: true }));
  box.setSelectionRange(at[0], at[1]); box.scrollTop = at[2];
}
$('#eText').addEventListener('keydown', e => {
  if (turned.length < 2 || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || e.target.value !== turned[turned.length - 1]) return;
  e.preventDefault(); turned.pop(); setText(e.target, turned[turned.length - 1]);
});
$('#eTextTurn').addEventListener('click', () => {
  const box = $('#eText'), text = box.value, next = bracketsToBlanks(text), at = [box.selectionStart, box.selectionEnd, box.scrollTop];
  box.focus({ preventScroll: true });
  if (next === text) return;
  if (text.split('\n', TYPED_LINES + 1).length <= TYPED_LINES) { box.select(); document.execCommand('insertText', false, next); box.setSelectionRange(at[0], at[1]); box.scrollTop = at[2]; }
  if (box.value !== next) { if (turned[turned.length - 1] !== text) turned.push(text); turned.push(next); setText(box, next); }
});

/* add / edit prompt */
function openEdit(p) {
  editing = p || null; turned = [];
  $('#eTitle').textContent = p ? 'Edit prompt' : 'Add a prompt';
  $('#eSave').textContent = p ? 'Save changes' : 'Save prompt';
  $('#eName').value = p ? p.title : '';
  $('#eDesc').value = p ? (p.description || '') : '';
  $('#eText').value = p ? p.text : '';
  fillJars('e', p ? p.jarId : startJar('e', true));
  showBlanks();
  ['#fName', '#fText'].forEach(f => $(f).classList.remove('invalid'));
  ['#eName', '#eText'].forEach(f => $(f).removeAttribute('aria-invalid')); describeText();
  openOverlay('#editOverlay', '#eName');
}
$('#editForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#eName').value.trim(), text = $('#eText').value;
  const okName = !!title, okText = !!text.trim();
  $('#fName').classList.toggle('invalid', !okName); $('#eName').setAttribute('aria-invalid', !okName);
  $('#fText').classList.toggle('invalid', !okText); $('#eText').setAttribute('aria-invalid', !okText); describeText();
  if (!okName) { $('#eName').focus(); return; }
  if (!okText) { $('#eText').focus(); return; }
  if (!makeJar('e')) return;
  const description = $('#eDesc').value.trim();
  let added = null;
  if (editing) { Object.assign(editing, { title, description, text, jarId: $('#eJar').value }); persistAndSay('Changes saved'); }
  else { added = { id: uid(), jarId: $('#eJar').value, title, description, text, fav: false, lastUsed: 0, created: Date.now() }; lib.prompts.push(added); savedTo('e', added.jarId); persistAndSay('Prompt saved'); }
  closeOverlays(); if (added) showSaved(added, openView); render();
});

/* delete from the prompt panel, with an inline "are you sure" */
$('#vDelete').addEventListener('click', () => { $('#vDelZone').hidden = false; $('#vDelNo').focus(); });
$('#vDelNo').addEventListener('click', () => { $('#vDelZone').hidden = true; $('#vDelete').focus(); });
$('#vDelYes').addEventListener('click', () => {
  if (!current) return;
  lib.prompts = lib.prompts.filter(p => p !== current);
  closePanel(false); persist(); render(); $('#q').focus(); toast('Prompt deleted');
});

/* add / edit jar */
function openJar(j) {
  editingJar = j || null;
  $('#jTitle').textContent = j ? 'Edit jar' : 'New jar';
  $('#jSave').textContent = j ? 'Save changes' : 'Create jar';
  $('#jName').value = j ? j.name : '';
  const color = j ? j.color : freeColor(jarList());
  const icon = j ? j.icon : 'star';
  $('#jColors').innerHTML = COLORS.map(c => `<label class="pick c-${c}"><input type="radio" name="jColor" value="${c}" ${c === color ? 'checked' : ''} aria-label="${COLOR_NAMES[c]}"><span></span></label>`).join('');
  $('#jIcons').innerHTML = JAR_ICONS.map(i => `<label class="pick icon"><input type="radio" name="jIcon" value="${i}" ${i === icon ? 'checked' : ''} aria-label="${i}"><span>${svg(i)}</span></label>`).join('');
  $('#jDelete').hidden = !j || jarList().length < 2; $('#jDelZone').hidden = true;
  $('#fJarName').classList.remove('invalid'); $('#jName').removeAttribute('aria-invalid');
  openOverlay('#jarOverlay', '#jName');
}
$('#jarForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#jName').value.trim();
  $('#fJarName').classList.toggle('invalid', !name); $('#jName').setAttribute('aria-invalid', !name);
  if (!name) { $('#jName').focus(); return; }
  const color = ($('input[name=jColor]:checked') || {}).value || 'peach';
  const icon = ($('input[name=jIcon]:checked') || {}).value || 'star';
  if (editingJar) { Object.assign(editingJar, { name, color, icon }); persistAndSay('Jar saved'); }
  else { const j = { id: uid(), name, color, icon }; jarList().push(j); showJar(j.id); persistAndSay('Jar created'); }
  closeOverlays(); render();
});
$('#jDelete').addEventListener('click', () => {
  const j = editingJar; if (!j) return;
  const n = itemList().filter(p => p.jarId === j.id).length, word = sec().word;
  $('#jDelText').textContent = n ? `“${j.name}” has ${plural(n, word)}. They won’t be deleted.` : `Delete the empty jar “${j.name}”?`;
  $('#jMoveField').hidden = !n;
  $('#jMoveLabel').textContent = `Move its ${word}s to`;
  $('#jMoveTo').innerHTML = jarList().filter(x => x !== j).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  $('#jDelZone').hidden = false;
  (n ? $('#jMoveTo') : $('#jDelNo')).focus();
});
$('#jDelNo').addEventListener('click', () => { $('#jDelZone').hidden = true; $('#jDelete').focus(); });
$('#jDelYes').addEventListener('click', () => {
  const j = editingJar, list = jarList(); if (!j || list.length < 2) return;
  const to = $('#jMoveTo').value || list.find(x => x !== j).id;
  const moved = itemList().filter(p => p.jarId === j.id);
  moved.forEach(p => { p.jarId = to; });
  const toName = list.find(x => x.id === to).name;
  lib[sec().jars] = list.filter(x => x !== j);
  if (view.type === 'jar' && view.id === j.id) { if (moved.length) showJar(to); else view = { type: 'all', id: null }; }
  editingJar = null; persist(); closeOverlays(); render();
  toast(moved.length ? `Jar deleted. ${plural(moved.length, sec().word)} moved to ${toName}` : 'Jar deleted');
});

/* backup / restore */
const NOTHING_OPEN = 'Your prompts file couldn’t be opened, so there is nothing to back up yet.';
const NOT_NOW = 'Your prompts file couldn’t be opened, so a backup can’t replace it now. Close PromptJar and open it again in a minute.';
let backingUp = null; /* resolves true when the backup is written (or was cancelled), false when it failed */
function backup() {
  if (backingUp) return;
  backingUp = runBackup().finally(() => { backingUp = null; });
}
async function runBackup() {
  if (readOnly) { toast('Couldn’t back up. ' + NOTHING_OPEN, true); return true; } /* only a stand-in is on screen: a backup of it would hold nothing */
  if (saveTimer) saveNow();
  let r;
  try { r = await api.exportBackup(JSON.parse(JSON.stringify(lib))); }
  catch (e) { r = { ok: false, error: e instanceof RangeError ? 'Your library is too big for one file.' : String(e) }; }
  if (r.ok) toast('Backed up to ' + r.name + (r.noPictures ? ', without website pictures (too big for one file)' : r.missing ? `. ${plural(r.missing, 'website picture')} couldn’t be included` : ''), !!(r.noPictures || r.missing));
  else if (!r.canceled) toast('Couldn’t back up. ' + (r.error || ''), true);
  return !!(r.ok || r.canceled);
}
/* What is in a backup, before anything else: how much, then every jar with its texts a click away. Long lists are drawn
 * while scrolling. -> true for "Restore this backup", anything else when it was only a check */
const HELD_STEP = 200;
let drawHeld = null;
function showBackup(r, count) {
  const l = r.library, rows = [];
  for (const [title, jars, items] of [['Prompts', l.jars, l.prompts], ['Gits', l.repoJars, l.repos], ['Websites', l.siteJars, l.sites]]) {
    const byJar = new Map(jars.map(j => [j.id, []]));
    for (const x of items) byJar.get(x.jarId).push(x);
    rows.push({ title });
    for (const j of jars) rows.push({ j, own: byJar.get(j.id) });
  }
  const list = $('#checkList'), chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
  const row = (x, i) => {
    if (x.title) return `<h3>${x.title}</h3>`;
    const tag = x.own.length ? 'button' : 'div';
    return `<${tag} class="held-row"${x.own.length ? ` data-held="${i}" aria-expanded="false"` : ''}>${chev}<span class="swatch c-${x.j.color}">${svg(x.j.icon)}</span><span class="label">${esc(x.j.name)}</span><span class="count">${x.own.length ? x.own.length.toLocaleString('en') : r.damage ? 'nothing readable' : 'empty'}</span></${tag}>`;
  };
  let at = 0;
  const more = () => { list.insertAdjacentHTML('beforeend', rows.slice(at, at + HELD_STEP).map((x, i) => row(x, at + i)).join('')); at += HELD_STEP; };
  list.innerHTML = ''; more();
  drawHeld = () => { while (at < rows.length && list.scrollTop + list.clientHeight * 3 > list.scrollHeight) more(); };
  list.onclick = e => {
    const b = e.target.closest('[data-held]'); if (!b) return;
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    if (open && !(b.nextElementSibling && b.nextElementSibling.matches('ul'))) b.insertAdjacentHTML('afterend', '<ul>' + rows[b.dataset.held].own.map(x => `<li>${esc(x.title)}</li>`).join('') + '</ul>');
    else b.nextElementSibling.hidden = !open;
  };
  $('#checkTitle').textContent = r.damage ? 'Part of this backup is damaged' : 'This backup can be read';
  $('#checkDetail').innerHTML = (r.damage ? esc(r.damage[0].toUpperCase() + r.damage.slice(1)) + '. ' : '') + `“${esc(r.name)}” ${r.damage ? 'still ' : ''}holds <b>${count(l)}</b>. ${r.missingPictures ? plural(r.missingPictures, 'website picture') + (r.missingPictures === 1 ? ' isn’t' : ' aren’t') + ' in it. ' : ''}Nothing in your library has changed.`;
  openOverlay('#checkOverlay', '#checkDone');
  list.scrollTop = 0;
  return new Promise(res => { askResolve = res; });
}
$('#checkList').addEventListener('scroll', () => { if (drawHeld) drawHeld(); }, { passive: true });
window.addEventListener('resize', () => { if (drawHeld) drawHeld(); });
for (const [id, answer] of [['#checkRestore', true], ['#checkDone', false]]) $(id).addEventListener('click', () => { const r = askResolve; askResolve = null; closeOverlays(); if (r) r(answer); });
async function restore() {
  if (restoring) return;
  /* a big backup takes a moment to read after it was picked: a prompt typed meanwhile would be covered by the question below */
  const r = await whileWaiting('Opening your backup…', 'This can take a moment for a big file.', async () => { const x = await api.importBackup(); return x.ok || x.canceled ? x : { ...x, failed: true }; }); /* failed: a closing window stays open for the message */
  if (r.canceled) return;
  if (!r.ok) { await ask('That didn’t work', r.error || 'The backup couldn’t be read.', 'OK', false, false); return; }
  const count = l => `${plural(l.prompts.length, 'prompt')}, ${plural(l.repos.length, 'git')} and ${plural((l.sites || []).length, 'website')}`;
  const go = await showBackup(r, count);
  drawHeld = $('#checkList').onclick = null; $('#checkList').innerHTML = ''; /* a big backup is not kept in the page */
  if (!go) { api.restoreCancel(); return; }
  if (readOnly) { api.restoreCancel(); await ask('That didn’t work', NOT_NOW, 'OK', false, false); return; } /* only looking is possible then */
  const yes = await ask('Replace your library?', `Your ${count(lib)} will be replaced by the ${count(r.library)} in “${r.name}”. A copy of your current library is kept in the PromptJar folder first.${r.damage ? ` Careful: part of this backup is damaged (${r.damage}).` : ''}`, 'Replace library', true);
  if (!yes) { api.restoreCancel(); return; }
  fillHold = true; /* the fill-in must not write into the library being replaced */
  let done = null;
  /* nothing can be added or changed until it is done: it would be in neither the restored library nor the copy */
  try { done = await whileWaiting('Restoring your library…', 'This can take a moment if the backup has many website pictures.', () => restoreNow(r, count)); }
  catch (e) { done = stopped('The restore stopped (' + e + ').', 'That didn’t work'); }
  finally { fillHold = false; runFillQueue(); }
  if (done) await done();
}
/* the question window as "please wait": no buttons, and closeOverlays leaves it alone while `restoring` is set */
let restoring = null;
async function whileWaiting(title, detail, work) {
  $('#askTitle').textContent = title;
  $('#askDetail').textContent = detail;
  $('#askActions').hidden = true;
  openOverlay('#askOverlay');
  $('#askOverlay .modal').focus();
  restoring = work();
  try { return await restoring; } finally { restoring = null; closeOverlays(); }
}
/* what to tell the user after a restore that didn't happen; `failed` also keeps a closing window open for it */
const stopped = (why, title) => Object.assign(() => ask(title || 'Nothing was replaced', why, 'OK', false, false), { failed: true });
/* -> what to tell the user once the "please wait" window is gone */
async function restoreNow(r, count) {
  if (saveTimer) saveNow();
  await saving;
  /* the copy kept first is the file on disk: if the latest changes never reached it, restoring would lose them */
  if (saveFailed) { api.restoreCancel(); return stopped('Your latest changes aren’t saved yet (' + lastError + '), so a restore would lose them. Use Back up to keep them somewhere else, or try again once PromptJar says “Saved on this computer”.'); }
  return withoutSaves(() => putInPlace(r, count));
}
async function putInPlace(r, count) {
  const kept = await api.keepCopy();
  if (!kept.ok) { api.restoreCancel(); return stopped('PromptJar couldn’t keep a copy of your current prompts first (' + kept.error + '), so it stopped.'); }
  const pics = r.imagesToken ? await api.restoreImages(r.imagesToken) : { failed: 0 }; /* adds pictures or repairs broken ones, never deletes */
  /* on disk first, on screen only once that worked: a failed restore leaves everything as it was */
  let put = null;
  const onScreen = JSON.parse(JSON.stringify(lib)); /* if another version came in, this is what must be held safe, not the backup */
  saving = saving.then(() => api.save(r.library, { onScreen })).then(x => { put = x; }, e => { put = { ok: false, error: String(e) }; });
  await saving;
  if (put && put.conflict) { conflict = saveFailed = true; unheld = put.held === false; if (unheld) heldSave = true; otherSaved = put.when || 0; lastError = put.error; setSaved('failed', put.error); return Object.assign(() => { chooseVersion(); }, { failed: true }); }
  if (!put || !put.ok) return stopped('PromptJar couldn’t save the restored library (' + ((put && put.error) || 'unknown error') + '). Your library is still as it was.');
  swapLibrary(r.library); setSaved('saved');
  const bad = pics ? (pics.failed || 0) + (pics.bad || 0) : 0;
  const lost = bad ? `. ${plural(bad, 'website picture')} couldn’t be put back` : '';
  return () => toast(`Restored ${count(lib)}. Your old library is in ${kept.name}${lost}`, !!lost);
}

/* ---------- gits ---------- */
let currentRepo = null;  /* git open in the view dialog */
let editingRepo = null;  /* git in the edit dialog (null = new) */
let gFound = null;       /* what we know about the repo in the link box: { owner, repo, stars, language, pushedAt } */
let gAuto = { title: null, desc: null }; /* text the lookup put in; replaced by the next lookup, typing is never replaced */
let gToken = 0, gTimer = null, gPending = Promise.resolve();

/* ---------- shared by the git and website forms ---------- */
let formGen = 0;         /* goes up each time a form opens or closes: a Save that waited for a lookup may only save the form it was pressed in */
let submitting = null;   /* the Save that is waiting for its lookup; changing the link ends it, so Save can be pressed again */
const LINK_MAX = 2000;
const TOO_LONG = 'That link is too long to save (2,000 characters at most).';
function endLookups() {
  emptied.clear();
  formGen++; submitting = null;
  clearTimeout(gTimer); gTimer = null; gToken++; gPending = Promise.resolve();
  clearTimeout(sTimer); sTimer = null; sToken++; sPending = Promise.resolve();
  api.cancelLookup();
}
/* wait for the lookup that belongs to this form. -> true if the same form is still open with the same link */
async function readyToSave(urlSel, waitFor) {
  if (submitting) return false; /* pressed twice */
  const mine = submitting = {}, gen = formGen, link = $(urlSel).value;
  let still;
  try { await waitFor(); } finally { still = submitting === mine; if (still) submitting = null; }
  return still && gen === formGen && $(urlSel).value === link;
}
/* which of the title, description and note did the user type: not what was there when the form opened, nor what a lookup put in */
function typedIn(sels, base, auto) {
  const out = {}, jarName = $(sels.newJar).value; /* empty while the list is shown */
  if (jarName.trim()) out.newJar = jarName;
  for (const k of ['title', 'desc', 'note']) { const v = $(sels[k]).value; if (v.trim() && v !== base[k] && v !== auto[k]) out[k] = v; }
  return out;
}
const G_FIELDS = { title: '#gTitle', desc: '#gDesc', note: '#gNote', newJar: '#gNewJar' }, S_FIELDS = { title: '#sTitle', desc: '#sDesc', note: '#sNote', newJar: '#sNewJar' };
const readFields = sels => ({ title: $(sels.title).value, desc: $(sels.desc).value, note: $(sels.note).value });
let gBase = {}, sBase = {}; /* the fields as they were when the form opened */
/* put typed text into the other form (it counts as typing there too, so closing that form asks first) */
function carryOver(sels, typed) { if (typed.newJar) askJarName(sels.newJar[1], true); for (const k of Object.keys(typed)) $(sels[k]).value = typed[k]; }
/* leave a form for something else: ask first if there is typing in it (the pasted link alone doesn't count) */
function leaveForm(typed, then) {
  if (!Object.keys(typed).length) { closeOverlays(); then(); return; }
  tryClose();
  if (document.querySelector('.overlay.open')) afterDiscard = then; else then();
}
/* open a link in the browser, and say so if Windows couldn't */
function goOut(opening, open, used) {
  toast(opening);
  open.then(ok => { if (ok) { used(); afterUse(); syncPanel(); } else toast(NO_BROWSER, true); }, () => toast(NO_BROWSER, true));
}

function useRepo(r) { r.lastUsed = Date.now(); persistLater(USED_MS); }
function goRepo(r) { goOut('Opening ' + r.owner + '/' + r.repo + ' in your browser', api.openRepo(r.owner, r.repo), () => useRepo(r)); }
function copyRepoLink(r, btn) { return copyText(repoUrl(r.owner, r.repo), 'Link copied', btn).then(ok => { if (ok) { useRepo(r); afterUse(); } }); }
function copyRepoClone(r, btn) { return copyText(cloneCommand(r.owner, r.repo), 'Download command copied', btn).then(ok => { if (ok) { useRepo(r); afterUse(); } }); }

function openGitView(r, quiet) {
  currentRepo = r;
  $('#gvDelZone').hidden = true;
  fillGitView(r);
  openPanel('#gitViewOverlay', 'r:' + r.id, quiet ? '' : '#gvOpen');
}
function fillGitView(r) {
  const j = rjar(r.jarId);
  paintPanelStar('#gvStar', r);
  $('#gvTag').textContent = j.name; $('#gvTag').className = 'jar-name c-' + j.color;
  $('#gvTitle').textContent = r.title;
  $('#gvPath').textContent = r.owner + '/' + r.repo;
  $('#gvDesc').textContent = r.description; $('#gvDesc').hidden = !r.description;
  const meta = repoMeta(r);
  $('#gvMeta').innerHTML = meta; $('#gvMeta').hidden = !meta;
  $('#gvNote').textContent = r.note; $('#gvNoteBox').hidden = !r.note;
}

function setLookup(msg, kind) { const el = $('#gLookup'); el.textContent = msg || ''; el.className = 'hint lookup' + (kind ? ' ' + kind : ''); }
function renderGMeta() { const m = gFound ? repoMeta(gFound) : ''; $('#gMeta').innerHTML = m; $('#gMeta').hidden = !m; }
/* text the app fills in by itself doesn't count as typing: an untouched form stays untouched */
function autoFill(set) {
  const o = document.querySelector('.overlay.open'), clean = o && formSnap && snapForm(o) === formSnap;
  set();
  if (clean) formSnap = snapForm(o);
}
/* descriptions emptied by hand: a lookup that comes in later leaves them empty (until the link changes again) */
const emptied = new Set();
function fillAuto(sel, key, val) {
  const el = $(sel); if (emptied.has(el.id)) return;
  if (el.value.trim() && el.value !== gAuto[key]) return; /* the user typed here: leave it */
  autoFill(() => { el.value = val; gAuto[key] = val; });
  if (sel === '#gTitle' && val) { $('#fgTitle').classList.remove('invalid'); el.removeAttribute('aria-invalid'); }
}
/* what the lookup found, if it was for this link */
const foundFor = p => (gFound && sameRepo(gFound.asked, p) ? gFound : null);
/* the link changed: take out what the last lookup filled in, never what was typed */
function dropAuto(sels, auto) {
  for (const k of ['title', 'desc']) if (auto[k] && $(sels[k]).value === auto[k]) autoFill(() => { $(sels[k]).value = ''; });
  auto.title = auto.desc = null;
}
/* a saved git or website got another link. Its title and description belong to the old one: what the user didn't retype in
 * this form stays only if they want that. Saving waits for the answer.
 * neu: what the new link gave; found: did it give any details */
const FIELD_NAMES = { title: 'title', desc: 'description' };
const staleFields = (sels, base, neu) => ['title', 'desc'].filter(k => { const v = $(sels[k]).value; return v.trim() && v === base[k] && v.trim() !== (neu[k] || '').trim(); });
function moveQuestion(sels, base, neu, found) {
  const stale = staleFields(sels, base, neu);
  if (!stale.length) return null;
  const what = stale.map(k => FIELD_NAMES[k]).join(' and '), them = stale.length > 1 ? 'them' : 'it';
  return { neu, text: found && stale.every(k => neu[k]) ? (stale.length > 1 ? `New details found. Replace your ${what} with them?` : `This link has its own ${what}. Replace yours with it?`) : `Your ${what} came with the old link. Keep ${them}, or start fresh?`, yes: found && stale.every(k => neu[k]) ? 'Replace' : 'Start fresh' };
}
function useMove(sels, base, auto, move) {
  for (const k of staleFields(sels, base, move.neu)) autoFill(() => { $(sels[k]).value = auto[k] = move.neu[k] || ''; });
}
let gMove = null, sMove = null; /* the open question, or null */
function setGMove(m) { gMove = m; $('#gMoveZone').hidden = !m; if (m) { $('#gMoveText').textContent = m.text; $('#gMoveUse').textContent = m.yes; } }
function setSMove(m) { sMove = m; if (m) { $('#sAgainText').textContent = m.text; $('#sAgainUse').textContent = m.yes; $('#sAgainZone').hidden = false; } }
$('#gMoveKeep').addEventListener('click', () => { setGMove(null); $('#gTitle').focus(); });
$('#gMoveUse').addEventListener('click', () => { if (gMove) useMove(G_FIELDS, gBase, gAuto, gMove); setGMove(null); $('#gTitle').focus(); });
function showDup(text) {
  const p = parseRepoUrl(text);
  const now = p && foundFor(p); /* the name GitHub uses today, if the project was renamed */
  const dup = p && lib.repos.find(x => x !== editingRepo && (sameRepo(x, p) || (now && sameRepo(x, now))));
  $('#gDup').hidden = !dup;
  if (dup) { $('#gDupText').textContent = `Already in your library, in “${rjar(dup.jarId).name}”.`; $('#gDupOpen').dataset.id = dup.id; }
  return dup;
}

function openGitEdit(r, link, typed) {
  endLookups();
  editingRepo = r || null;
  $('#gTitleHead').textContent = r ? 'Edit git' : 'Add a git';
  $('#gSave').textContent = r ? 'Save changes' : 'Save git';
  $('#gUrl').value = r ? repoUrl(r.owner, r.repo) : (link || '');
  $('#gTitle').value = r ? r.title : '';
  $('#gDesc').value = r ? r.description : '';
  $('#gNote').value = r ? r.note : '';
  fillJars('g', r ? r.jarId : startJar('g', isGits()));
  gFound = r ? { asked: { owner: r.owner, repo: r.repo }, owner: r.owner, repo: r.repo, stars: r.stars, language: r.language, pushedAt: r.pushedAt } : null;
  /* a title that is still the repo's own name changes along with the link; anything else is asked about (gMove) */
  gAuto = { title: r && r.title === r.repo ? r.title : null, desc: null }; setGMove(null); gBase = readFields(G_FIELDS);
  setLookup(r ? '' : 'Paste a link and the title and description fill in by themselves.'); renderGMeta();
  $('#gDup').hidden = true; $('#gSiteOffer').hidden = true;
  ['#fgUrl', '#fgTitle'].forEach(f => $(f).classList.remove('invalid'));
  ['#gUrl', '#gTitle'].forEach(f => $(f).removeAttribute('aria-invalid'));
  openOverlay('#gitEditOverlay', link ? '#gTitle' : '#gUrl');
  if (typed) carryOver(G_FIELDS, typed);
  if (link) lookup();
}

function lookup() {
  clearTimeout(gTimer); gTimer = null;
  const text = $('#gUrl').value.trim(), token = ++gToken;
  const p = parseRepoUrl(text);
  if (!p || !foundFor(p)) dropAuto(G_FIELDS, gAuto);
  setGMove(null);
  const moved = !!editingRepo && !!p && !sameRepo(editingRepo, p);
  showDup(text);
  $('#gSiteOffer').hidden = !!p || !normalizeSiteUrl(text) || !/[./]/.test(text);
  gPending = Promise.resolve();
  if (!p) { gFound = null; renderGMeta(); setLookup(!text ? '' : text.length > LINK_MAX ? TOO_LONG : 'That doesn’t look like a GitHub repo link yet.', text ? 'warn' : ''); return gPending; }
  if (!foundFor(p)) { gFound = { asked: p, owner: p.owner, repo: p.repo, stars: null, language: '', pushedAt: 0 }; renderGMeta(); }
  setLookup('Looking it up on GitHub…', 'busy');
  gPending = api.repoInfo(text).catch(() => null).then(res => {
    if (token !== gToken || !$('#gitEditOverlay').classList.contains('open')) return; /* an older lookup, or the dialog closed */
    if (res && res.ok) {
      const i = res.info;
      gFound = { asked: p, owner: i.owner || p.owner, repo: i.repo || p.repo, stars: i.stars, language: i.language, pushedAt: i.pushedAt };
      fillAuto('#gTitle', 'title', i.title); fillAuto('#gDesc', 'desc', i.description);
      setLookup(sameRepo(gFound, p) ? 'Found it on GitHub' : 'Found it on GitHub. It’s called ' + gFound.owner + '/' + gFound.repo + ' now.', 'ok');
      if (moved) setGMove(moveQuestion(G_FIELDS, gBase, { title: i.title, desc: i.description }, true));
      showDup(text);
    } else {
      fillAuto('#gTitle', 'title', p.repo);
      if (moved) setGMove(moveQuestion(G_FIELDS, gBase, { title: p.repo }, false));
      setLookup((res && res.error) || 'Couldn’t look it up. You can type the title yourself.', 'warn');
    }
    renderGMeta();
  });
  return gPending;
}

$('#gitForm').addEventListener('submit', async e => {
  e.preventDefault();
  /* typed and pressed Enter at once: look it up first */
  if (!await readyToSave('#gUrl', () => { if (gTimer) lookup(); return gPending; })) return;
  const p = parseRepoUrl($('#gUrl').value);
  $('#fgUrl').classList.toggle('invalid', !p); $('#gUrl').setAttribute('aria-invalid', !p);
  if (!p) { $('#gUrl').focus(); return; }
  if (gMove && staleFields(G_FIELDS, gBase, gMove.neu).length) { $('#gMoveUse').focus(); return; } /* answer first */
  const title = $('#gTitle').value.trim();
  $('#fgTitle').classList.toggle('invalid', !title); $('#gTitle').setAttribute('aria-invalid', !title);
  if (!title) { $('#gTitle').focus(); return; }
  if (showDup($('#gUrl').value)) { $('#gDupOpen').focus(); return; }
  if (!makeJar('g')) return;
  const info = foundFor(p) || { owner: p.owner, repo: p.repo, stars: null, language: '', pushedAt: 0 };
  const fields = { owner: info.owner, repo: info.repo, title, description: $('#gDesc').value.trim(), note: $('#gNote').value.trim(), jarId: $('#gJar').value, stars: info.stars, language: info.language, pushedAt: info.pushedAt };
  let added = null;
  if (editingRepo) { Object.assign(editingRepo, fields); persistAndSay('Changes saved'); }
  else { added = { id: uid(), ...fields, fav: false, lastUsed: 0, created: Date.now() }; lib.repos.push(added); savedTo('g', added.jarId); persistAndSay('Git saved'); }
  closeOverlays(); if (added) showSaved(added, openGitView); render();
});
$('#gDupOpen').addEventListener('click', () => { const r = repoById($('#gDupOpen').dataset.id); if (r) leaveForm(typedIn(G_FIELDS, gBase, gAuto), () => { if (lib.repos.includes(r)) openGitView(r); }); });

$('#gvDelete').addEventListener('click', () => { $('#gvDelZone').hidden = false; $('#gvDelNo').focus(); });
$('#gvDelNo').addEventListener('click', () => { $('#gvDelZone').hidden = true; $('#gvDelete').focus(); });
$('#gvDelYes').addEventListener('click', () => {
  if (!currentRepo) return;
  lib.repos = lib.repos.filter(r => r !== currentRepo);
  closePanel(false); persist(); render(); $('#q').focus(); toast('Git deleted');
});

/* ---------- websites ---------- */
let currentSite = null;  /* website open in the view dialog */
let editingSite = null;  /* website in the edit dialog (null = new) */
let sFound = null;       /* pictures known for the link in the box: { url, icon, image } */
let sAuto = { title: null, desc: null };
let sOpen = { icon: '', image: '' }; /* the website's pictures when the form opened */
let sToken = 0, sTimer = null, sPending = Promise.resolve(), sAgainInfo = null;
const siteFormOpen = () => $('#siteEditOverlay').classList.contains('open');

function useSite(s) { s.lastUsed = Date.now(); persistLater(USED_MS); }
function goSite(s) { goOut('Opening ' + siteDomain(s.url) + ' in your browser', api.openSite(s.url), () => useSite(s)); }
function copySiteLink(s, btn) { return copyText(s.url, 'Link copied', btn).then(ok => { if (ok) { useSite(s); afterUse(); } }); }

function openSiteView(s, quiet) {
  currentSite = s;
  $('#svDelZone').hidden = true;
  fillSiteView(s);
  openPanel('#siteViewOverlay', 's:' + s.id, quiet ? '' : '#svOpen');
}
function fillSiteView(s) {
  const j = sjar(s.jarId);
  paintPanelStar('#svStar', s);
  $('#svTag').textContent = j.name; $('#svTag').className = 'jar-name c-' + j.color;
  $('#svTitle').textContent = s.title;
  $('#svUrl').textContent = s.url;
  const pic = s.image ? `<img class="site-img" src="${imgUrl(s.image)}" alt="">` : '';
  if ($('#svPic').dataset.pic !== pic) { $('#svPic').innerHTML = pic; $('#svPic').dataset.pic = pic; } /* no reload flicker on redraws */
  $('#svPic').hidden = !s.image;
  $('#svDesc').textContent = s.description; $('#svDesc').hidden = !s.description;
  $('#svNote').textContent = s.note; $('#svNoteBox').hidden = !s.note;
}

function setSLookup(msg, kind) { const el = $('#sLookup'); el.textContent = msg || ''; el.className = 'hint lookup' + (kind ? ' ' + kind : ''); }
function renderSPics() {
  const f = sFound || {};
  $('#sPic').innerHTML = f.image ? `<img class="site-img" src="${imgUrl(f.image)}" alt="">` : ''; $('#sPic').hidden = !f.image;
  $('#sIcon').innerHTML = f.icon ? `<img class="site-img" src="${imgUrl(f.icon)}" alt="">` : svg('globe');
}
function sFillAuto(sel, key, val) {
  const el = $(sel);
  if (emptied.has(el.id) || (el.value.trim() && el.value !== sAuto[key])) return; /* the user typed here: leave it */
  autoFill(() => { el.value = val; sAuto[key] = val; });
  if (sel === '#sTitle' && val) { $('#fsTitle').classList.remove('invalid'); el.removeAttribute('aria-invalid'); }
}
function showSiteDup(text) {
  const url = normalizeSiteUrl(text);
  const dup = url && lib.sites.find(x => x !== editingSite && isSameSite(x.url, url));
  $('#sDup').hidden = !dup;
  if (dup) { $('#sDupText').textContent = `Already in your library, in “${sjar(dup.jarId).name}”.`; $('#sDupOpen').dataset.id = dup.id; }
  return dup;
}

/* link: optional, fills the link box and looks it up right away (smart Add, "save it as a website instead") */
function openSiteEdit(s, link, typed) {
  endLookups();
  editingSite = s || null;
  $('#sTitleHead').textContent = s ? 'Edit website' : 'Add a website';
  $('#sSave').textContent = s ? 'Save changes' : 'Save website';
  $('#sUrl').value = s ? s.url : (link || '');
  $('#sTitle').value = s ? s.title : '';
  $('#sDesc').value = s ? s.description : '';
  $('#sNote').value = s ? s.note : '';
  fillJars('s', s ? s.jarId : startJar('s', isSites()));
  sFound = s ? { url: s.url, icon: s.icon, image: s.image } : null;
  sOpen = { icon: s ? s.icon : '', image: s ? s.image : '' };
  sAuto = { title: null, desc: null }; sAgainInfo = null; setSMove(null); sBase = readFields(S_FIELDS);
  setSLookup(s ? '' : 'Paste a link and the title, description and pictures fill in by themselves.'); renderSPics();
  $('#sAgain').hidden = !s;
  ['#sDup', '#sGitOffer', '#sAgainZone'].forEach(x => { $(x).hidden = true; });
  ['#fsUrl', '#fsTitle'].forEach(f => $(f).classList.remove('invalid'));
  ['#sUrl', '#sTitle'].forEach(f => $(f).removeAttribute('aria-invalid'));
  openOverlay('#siteEditOverlay', link ? '#sTitle' : '#sUrl');
  if (typed) carryOver(S_FIELDS, typed);
  if (link) siteLookup(false);
}

/* again = "Look up again" on a saved site: asks before replacing the title and description */
function siteLookup(again) {
  clearTimeout(sTimer); sTimer = null;
  const text = $('#sUrl').value.trim(), token = ++sToken;
  const url = normalizeSiteUrl(text);
  $('#sGitOffer').hidden = !parseRepoUrl(text);
  $('#sAgainZone').hidden = true; sAgainInfo = null; setSMove(null);
  if (!url || !sFound || !isSameSite(sFound.url, url)) dropAuto(S_FIELDS, sAuto);
  showSiteDup(text);
  if (!text) { setSLookup(''); sPending = Promise.resolve(); return sPending; }
  if (!url) { setSLookup(text.length > LINK_MAX ? TOO_LONG : 'That doesn’t look like a web link yet.', 'warn'); sPending = Promise.resolve(); return sPending; }
  if (sFound && !isSameSite(sFound.url, url)) { sFound = null; renderSPics(); }
  const home = !!editingSite && isSameSite(editingSite.url, url);
  if (home && !sFound) { sFound = { url, ...sOpen }; renderSPics(); } /* the old link is back, and so are its pictures */
  /* a saved website got another link: its old title and description stay only if the user wants that */
  const moved = !!editingSite && !home;
  if (moved) again = false;
  setSLookup('Looking it up…', 'busy');
  sPending = api.siteInfo(text).catch(() => null).then(res => {
    if (token !== sToken || !siteFormOpen()) return; /* an older lookup, or the dialog closed */
    if (res && res.ok) {
      const i = res.info, old = sFound || {};
      sFound = { url, icon: i.icon || old.icon || '', image: i.image || old.image || '', got: !i.empty };
      if (again && !i.empty) {
        const t = $('#sTitle').value.trim(), d = $('#sDesc').value.trim();
        if ((t && t !== i.title) || (d && i.description && d !== i.description)) { sAgainInfo = i; $('#sAgainText').textContent = 'New details found. Replace your title and description with them?'; $('#sAgainUse').textContent = 'Replace'; $('#sAgainZone').hidden = false; if (document.activeElement === $('#sAgain')) $('#sAgainUse').focus(); /* whoever went on with something else keeps the cursor */ }
        else { $('#sTitle').value = i.title || t; $('#sDesc').value = i.description || d; }
      } else if (!again) { sFillAuto('#sTitle', 'title', i.title); sFillAuto('#sDesc', 'desc', i.description); }
      if (moved) setSMove(moveQuestion(S_FIELDS, sBase, { title: i.title || siteDomain(url), desc: i.description }, !i.empty));
      setSLookup(i.empty ? 'This site didn’t share its details. Type a title if you like.' : 'Found it', i.empty ? '' : 'ok');
    } else {
      if (!again) sFillAuto('#sTitle', 'title', siteDomain(url));
      if (moved) setSMove(moveQuestion(S_FIELDS, sBase, { title: siteDomain(url) }, false));
      setSLookup((res && res.error) || 'Couldn’t look it up. You can type the title yourself.', 'warn');
    }
    renderSPics();
  });
  return sPending;
}

$('#siteForm').addEventListener('submit', async e => {
  e.preventDefault();
  /* typed and pressed Enter at once: look it up first */
  if (!await readyToSave('#sUrl', () => { if (sTimer) siteLookup(false); return sPending; })) return;
  const url = normalizeSiteUrl($('#sUrl').value);
  $('#fsUrl').classList.toggle('invalid', !url); $('#sUrl').setAttribute('aria-invalid', !url);
  if (!url) { $('#sUrl').focus(); return; }
  if (sMove && staleFields(S_FIELDS, sBase, sMove.neu).length) { $('#sAgainUse').focus(); return; } /* answer first */
  const title = $('#sTitle').value.trim();
  $('#fsTitle').classList.toggle('invalid', !title); $('#sTitle').setAttribute('aria-invalid', !title);
  if (!title) { $('#sTitle').focus(); return; }
  if (showSiteDup(url)) { $('#sDupOpen').focus(); return; }
  if (!makeJar('s')) return;
  const pics = sFound && isSameSite(sFound.url, url) ? sFound : { icon: '', image: '' };
  const fields = { url, title, description: $('#sDesc').value.trim(), note: $('#sNote').value.trim(), jarId: $('#sJar').value, icon: pics.icon || '', image: pics.image || '', needsInfo: false };
  if (editingSite && isSameSite(editingSite.url, url) && !pics.got) {
    /* the bookmark fill-in may have added details since this form opened: what wasn't touched here keeps the newest */
    const typed = $('#sTitle').value !== sBase.title || $('#sDesc').value !== sBase.desc;
    if ($('#sTitle').value === sBase.title) fields.title = editingSite.title; else delete editingSite.autoTitle;
    if ($('#sDesc').value === sBase.desc) fields.description = editingSite.description;
    for (const k of ['icon', 'image']) if (!pics[k] || pics[k] === sOpen[k]) fields[k] = editingSite[k];
    fields.needsInfo = !!editingSite.needsInfo && !(typed && (editingSite.infoTries || !waiting(editingSite))); /* one whose lookup failed is done once its details are typed by hand; a new note or jar changes nothing */
  }
  let added = null;
  if (editingSite) { Object.assign(editingSite, fields); if (!fields.needsInfo) { delete editingSite.autoTitle; delete editingSite.infoTries; } persistAndSay('Changes saved'); }
  else { added = { id: uid(), ...fields, fav: false, lastUsed: 0, created: Date.now() }; lib.sites.push(added); savedTo('s', added.jarId); persistAndSay('Website saved'); }
  closeOverlays(); if (added) showSaved(added, openSiteView); render();
});
$('#sDupOpen').addEventListener('click', () => { const s = siteById($('#sDupOpen').dataset.id); if (s) leaveForm(typedIn(S_FIELDS, sBase, sAuto), () => { if (lib.sites.includes(s)) openSiteView(s); }); });
$('#sAgain').addEventListener('click', () => siteLookup(true));
$('#sAgainKeep').addEventListener('click', () => { $('#sAgainZone').hidden = true; sAgainInfo = null; const m = sMove; setSMove(null); $(m ? '#sTitle' : '#sAgain').focus(); });
$('#sAgainUse').addEventListener('click', () => {
  if (sMove) { useMove(S_FIELDS, sBase, sAuto, sMove); setSMove(null); $('#sAgainZone').hidden = true; $('#sTitle').focus(); return; }
  const i = sAgainInfo; if (!i) return;
  $('#sTitle').value = i.title || $('#sTitle').value; if (i.description) $('#sDesc').value = i.description;
  $('#sAgainZone').hidden = true; sAgainInfo = null; $('#sTitle').focus();
});
/* a GitHub repo pasted as a website, or a website pasted as a git: move it to the right form, with what was typed */
$('#sToGit').addEventListener('click', () => { const link = $('#sUrl').value.trim(), typed = typedIn(S_FIELDS, sBase, sAuto); closeOverlays(); setSection('gits'); openGitEdit(null, link, typed); });
$('#gToSite').addEventListener('click', () => { const link = $('#gUrl').value.trim(), typed = typedIn(G_FIELDS, gBase, gAuto); closeOverlays(); setSection('sites'); openSiteEdit(null, link, typed); });

$('#svDelete').addEventListener('click', () => { $('#svDelZone').hidden = false; $('#svDelNo').focus(); });
$('#svDelNo').addEventListener('click', () => { $('#svDelZone').hidden = true; $('#svDelete').focus(); });
$('#svDelYes').addEventListener('click', () => {
  if (!currentSite) return;
  lib.sites = lib.sites.filter(s => s !== currentSite);
  closePanel(false); persist(); render(); $('#q').focus(); toast('Website deleted');
});

function setSection(s) {
  if (s === section) { if ($('#q').value) { $('#q').value = ''; render(); } return; } /* a search is on: the click ends it */
  keepBlanks(); closePanel(false); section = s; view = { type: 'all', id: null }; $('#q').value = ''; render();
}

/* ---------- import bookmarks ---------- */
let iFolders = [];  /* folders of the chosen profile: { path, name, depth, links } */
let iToken = 0;
const keyCache = new Map(); /* link -> its key: working it out for thousands of links on every tick is slow */
function siteKeyOf(url) { let k = keyCache.get(url); if (k === undefined) { if (keyCache.size > 50000) keyCache.clear(); k = window.PJSiteLink.siteKey(url); keyCache.set(url, k); } return k; }
async function openImport() {
  const token = ++iToken;
  iFolders = [];
  $('#iList').innerHTML = ''; $('#iSum').textContent = 'Looking for bookmarks…'; $('#iGo').disabled = true; $('#iNone').hidden = true;
  openOverlay('#importOverlay', '#iFrom');
  let profiles = [];
  try { profiles = await api.bookmarkProfiles(); } catch (e) { /* none */ }
  if (token !== iToken) return;
  $('#iFromField').hidden = !profiles.length; $('#iNone').hidden = !!profiles.length;
  $('#iFrom').innerHTML = profiles.map(p => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('');
  if (!profiles.length) { $('#iSum').textContent = ''; $('#importOverlay [data-close]').focus(); return; }
  await loadImportFolders();
}
async function loadImportFolders() {
  const token = ++iToken;
  $('#iList').innerHTML = ''; $('#iSum').textContent = 'Reading bookmarks…'; $('#iGo').disabled = true;
  let folders = [], readable = false;
  try { const r = await api.bookmarkFolders($('#iFrom').value); folders = r.folders; readable = r.ok; } catch (e) { /* unreadable */ }
  if (token !== iToken || !$('#importOverlay').classList.contains('open')) return;
  iFolders = folders;
  const jarOpts = lib.siteJars.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('');
  $('#iList').innerHTML = folders.length ? folders.map((f, i) => {
    const same = lib.siteJars.find(j => j.name.toLowerCase() === f.name.toLowerCase());
    return `<div class="import-row d${Math.min(f.depth, 6)}">
      <label class="import-tick"><input type="checkbox" data-ifold="${i}"><span class="import-name" title="${esc(f.path)}">${esc(f.name)}</span><span class="count">${plural(f.links.length, 'link')}</span></label>
      <select data-idest="${i}" aria-label="Jar for ${esc(f.path)}">${same ? '' : `<option value="new">New jar “${esc(f.name)}”</option>`}${jarOpts}</select>
    </div>`;
  }).join('') : `<p class="hint">${readable ? 'This profile has no bookmarks.' : 'PromptJar couldn’t read the bookmarks of this profile. Close that browser, then choose the profile again.'}</p>`;
  folders.forEach((f, i) => { const same = lib.siteJars.find(j => j.name.toLowerCase() === f.name.toLowerCase()); if (same) $(`[data-idest="${i}"]`).value = same.id; });
  updateImportSum();
}
/* what an import would add right now: [{ link, folder index }], skipping links already saved or repeated */
function importPlan() {
  const seen = new Set(lib.sites.map(s => siteKeyOf(s.url)));
  const plan = []; let skipped = 0;
  $$('[data-ifold]').forEach(cb => {
    if (!cb.checked) return;
    const i = Number(cb.dataset.ifold);
    for (const l of iFolders[i].links) { const k = siteKeyOf(l.url); if (seen.has(k)) skipped++; else { seen.add(k); plan.push({ link: l, i }); } }
  });
  return { plan, skipped };
}
function updateImportSum() {
  if (!iFolders.length) { $('#iSum').textContent = ''; $('#iGo').disabled = true; $('#iGo').textContent = 'Import'; return; }
  const { plan, skipped } = importPlan();
  const ticked = $$('[data-ifold]').filter(c => c.checked).length;
  const mins = Math.max(1, Math.ceil(plan.length * 2.5 / 60));
  $('#iSum').textContent = !ticked ? 'Tick at least one folder.' : `${plural(plan.length + skipped, 'link')}${skipped ? `, ${skipped} already saved will be skipped` : ''}.${plan.length ? ` About ${plural(mins, 'minute')} to fill in details in the background.` : ''}`;
  $('#iGo').disabled = !plan.length;
  $('#iGo').textContent = plan.length ? 'Import ' + plan.length : 'Import';
}
$('#iFrom').addEventListener('change', loadImportFolders);
$('#iList').addEventListener('change', e => {
  const cb = e.target.closest('[data-ifold]');
  if (cb) { /* ticking a folder ticks (or unticks) the folders inside it */
    const i = Number(cb.dataset.ifold), d = iFolders[i].depth;
    for (let k = i + 1; k < iFolders.length && iFolders[k].depth > d; k++) $(`[data-ifold="${k}"]`).checked = cb.checked;
  }
  updateImportSum();
});
$('#iGo').addEventListener('click', () => {
  const { plan, skipped } = importPlan();
  if (!plan.length) return;
  const jarFor = new Map(), made = [];
  const now = Date.now();
  plan.forEach(({ link, i }, n) => {
    if (!jarFor.has(i)) {
      const dest = $(`[data-idest="${i}"]`).value;
      let j = dest !== 'new' && lib.siteJars.find(x => x.id === dest);
      if (!j) j = lib.siteJars.find(x => x.name.toLowerCase() === iFolders[i].name.toLowerCase());
      if (!j) {
        j = { id: uid(), name: iFolders[i].name, color: freeColor(lib.siteJars), icon: 'star' };
        lib.siteJars.push(j); made.push(j);
      }
      jarFor.set(i, j.id);
    }
    /* created counts down so the first bookmark shows first under "Recent" */
    lib.sites.push({ id: uid(), url: link.url, title: link.title || siteDomain(link.url), description: '', note: '', jarId: jarFor.get(i), icon: '', image: '', fav: false, lastUsed: 0, created: now - n, needsInfo: true, ...(link.title ? {} : { autoTitle: true }) });
  });
  persist(); closeOverlays(); setSection('sites'); view = { type: 'all', id: null }; render();
  toast(`Imported ${plural(plan.length, 'website')}${made.length ? ` into ${plural(made.length, 'new jar')}` : ''}${skipped ? `. ${skipped} already saved` : ''}`);
  runFillQueue();
});

/* one website's details changed in the background: redraw its card only (the whole view if a search is on, or the
 * card holds the keyboard focus) */
function redrawSite(s) {
  if (currentSite === s) syncPanel(); /* open beside the cards: show what came in */
  const btn = document.querySelector(`[data-sopen="${CSS.escape(s.id)}"]`), card = btn && btn.closest('.card');
  if ($('#q').value.trim() || (card && card.contains(document.activeElement))) { render(); return; }
  if (card) card.outerHTML = siteCard(s);
}
/* background fill-in: one site at a time, about a second apart. Sites waiting carry needsInfo, so it resumes after a restart. */
let fillRunning = false, fillPaused = false, fillHold = false, fillDone = 0;
/* a lookup that failed (offline, site down) is tried again at the next start, three times in all (infoTries, saved with
 * the website), or with "Try again". Until one works, the website keeps needsInfo and counts as failed. */
const FILL_TRIES = 3;
const fillTried = new Map(); /* id -> the link that failed since PromptJar started */
const waiting = s => !!s.needsInfo && fillTried.get(s.id) !== s.url && !(s.infoTries >= FILL_TRIES);
function updateFillStatus() {
  let left = 0, failed = 0;
  for (const s of lib.sites) { if (waiting(s)) left++; else if (s.needsInfo) failed++; }
  if (!left) fillDone = 0;
  $('#fillStatus').hidden = !left && !failed;
  $('#fillPause').dataset.again = left ? '' : '1';
  if (!left && failed) { $('#fillText').textContent = `Couldn’t get the details of ${plural(failed, 'website')}.`; $('#fillPause').textContent = 'Try again'; return; }
  $('#fillText').textContent = fillPaused ? `Details paused, ${left} to go.` : `Filling in details… ${fillDone + 1} of ${fillDone + left}`;
  $('#fillPause').textContent = fillPaused ? 'Resume' : 'Pause';
}
async function runFillQueue() {
  if (fillRunning || fillPaused || fillHold || readOnly) { updateFillStatus(); return; }
  fillRunning = true;
  try {
    while (!fillPaused && !fillHold) {
      let s = null;
      for (const x of lib.sites) if (waiting(x) && (!s || x.created > s.created)) s = x; /* newest first */
      if (!s) break;
      updateFillStatus();
      const url = s.url;
      let res = null;
      try { res = await api.siteInfo(url, true); } catch (e) { /* counts as failed */ }
      if (fillHold) break; /* the library is being replaced: this one stays waiting */
      if (lib.sites.includes(s) && s.needsInfo && s.url === url) { /* not deleted, restored over or saved by hand meanwhile */
        if (res && res.ok) {
          const i = res.info;
          if ((!s.title || s.autoTitle) && i.title) s.title = i.title; /* never replaces the bookmark's own name */
          if (!s.description) s.description = i.description || '';
          if (!s.icon) s.icon = i.icon || '';
          if (!s.image) s.image = i.image || '';
        }
        if (!res || !res.ok) { s.infoTries = (s.infoTries || 0) + 1; fillTried.set(s.id, url); }
        else { s.needsInfo = false; delete s.infoTries; delete s.autoTitle; }
        fillDone++; persistLater(); redrawSite(s);
      }
      await new Promise(r => setTimeout(r, 1000));
    }
  } finally { fillRunning = false; updateFillStatus(); if (saveTimer) persist(); /* the fill-in stopped or finished: save now, not in 5 s */ }
}
$('#fillPause').addEventListener('click', () => {
  if ($('#fillPause').dataset.again) { for (const s of lib.sites) delete s.infoTries; fillTried.clear(); fillPaused = false; persistLater(); render(); runFillQueue(); return; }
  fillPaused = !fillPaused; updateFillStatus(); if (!fillPaused) runFillQueue(); });

/* ---------- adding: the big button opens the form of the section on screen, the arrow beside it (or Ctrl+N) the list ---------- */
let copiedLink = null, menuToken = 0;
const addKind = () => ({ prompts: 'prompt', gits: 'git', sites: 'site' }[section]);
const addMenuOpen = () => !$('#addMenu').hidden;
const menuItems = () => $$('#addMenu [role=menuitem]').filter(b => !b.hidden);
async function openAddMenu() {
  if (addMenuOpen()) return;
  const token = ++menuToken;
  copiedLink = null; $('#addCopied').hidden = true;
  $('#addMenu').hidden = false; $('#addMore').setAttribute('aria-expanded', 'true');
  const cur = addKind();
  $(`#addMenu [data-add="${cur}"]`).focus();
  /* a link on the clipboard is offered on top (it never replaces 1/2/3) */
  let link = null;
  try { link = await api.clipboardLink(); } catch (e) { /* clipboard busy: no offer */ }
  if (token !== menuToken || !addMenuOpen() || !link) return;
  copiedLink = link;
  const isRepo = !!parseRepoUrl(link);
  $('#addCopiedText').textContent = siteDomain(link) + (isRepo ? ' · Git' : ' · Website');
  $('#addCopied').hidden = false;
  if (document.activeElement === $(`#addMenu [data-add="${cur}"]`)) $('#addCopied').focus();
}
function closeAddMenu(focusBtn) {
  menuToken++;
  if (!addMenuOpen()) return;
  $('#addMenu').hidden = true; $('#addMore').setAttribute('aria-expanded', 'false');
  if (focusBtn) $('#addMore').focus();
}
function pickAdd(kind) {
  const link = copiedLink;
  closeAddMenu(true); /* a form opened from the list gives the focus back to the arrow */
  if (kind === 'prompt') { setSection('prompts'); openEdit(null); }
  else if (kind === 'git') { setSection('gits'); openGitEdit(null); }
  else if (kind === 'site') { setSection('sites'); openSiteEdit(null); }
  else if (kind === 'copied' && link) {
    if (parseRepoUrl(link)) { setSection('gits'); openGitEdit(null, link); }
    else { setSection('sites'); openSiteEdit(null, link); }
  }
}
/* the empty-jar button goes straight to the form of the section on screen */
function addHere() { if (isGits()) openGitEdit(null); else if (isSites()) openSiteEdit(null); else openEdit(null); }
$('#addMenu').addEventListener('keydown', e => {
  const items = menuItems(), i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
  else if (e.key === '1' || e.key === '2' || e.key === '3') { e.preventDefault(); pickAdd(['prompt', 'git', 'site'][Number(e.key) - 1]); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAddMenu(true); }
  else if (e.key === 'Tab') closeAddMenu(false);
});
$('#addMenu').addEventListener('focusout', e => { if (!e.relatedTarget || !$('.add-wrap').contains(e.relatedTarget)) setTimeout(() => { if (!$('.add-wrap').contains(document.activeElement)) closeAddMenu(false); }, 0); });

/* ---------- the Data menu (sidebar footer): back up, restore, show the folder ---------- */
const dataMenuOpen = () => !$('#dataMenu').hidden;
const dataItems = () => $$('#dataMenu [role=menuitem]');
function openDataMenu() { $('#dataMenu').hidden = false; $('#dataBtn').setAttribute('aria-expanded', 'true'); dataItems()[0].focus(); }
function closeDataMenu(focusBtn) {
  if (!dataMenuOpen()) return;
  $('#dataMenu').hidden = true; $('#dataBtn').setAttribute('aria-expanded', 'false');
  if (focusBtn) $('#dataBtn').focus();
}
$('#dataMenu').addEventListener('keydown', e => {
  const items = dataItems(), i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDataMenu(true); }
  else if (e.key === 'Tab') closeDataMenu(false);
});
$('#dataMenu').addEventListener('focusout', e => { if (!e.relatedTarget || !$('.data-wrap').contains(e.relatedTarget)) setTimeout(() => { if (!$('.data-wrap').contains(document.activeElement)) closeDataMenu(false); }, 0); });

/* cards or a list: remembered on this computer (a page setting, so localStorage; never fatal if it's unavailable) */
let layout = 'grid';
try { if (localStorage.getItem('pj.layout') === 'list') layout = 'list'; } catch (e) { /* no storage: cards */ }
function setLayout(l) {
  layout = l === 'list' ? 'list' : 'grid';
  try { localStorage.setItem('pj.layout', layout); } catch (e) { /* not remembered */ }
  $('#grid').classList.toggle('list', layout === 'list');
  $$('[data-layout]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layout === layout)));
}
setLayout(layout);
$('#sortSel').addEventListener('change', () => { sort = $('#sortSel').value === 'az' ? 'az' : 'recent'; renderMain(); markSelected(); });

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#addBtn')) { closeAddMenu(false); $('#addBtn').focus(); pickAdd(addKind()); return; }
  if (t.closest('#addMore')) { if (addMenuOpen()) closeAddMenu(true); else openAddMenu(); return; }
  const ad = t.closest('[data-add]'); if (ad) { pickAdd(ad.dataset.add); return; }
  if (t.closest('#addCopied')) { pickAdd('copied'); return; }
  if (addMenuOpen() && !t.closest('#addMenu')) closeAddMenu(false);
  const sc = t.closest('[data-section]'); if (sc) { setSection(sc.dataset.section); return; }
  const ss = t.closest('[data-sstar]'); if (ss) { const s = siteById(ss.dataset.sstar); if (s) { s.fav = !s.fav; persist(); render(); toast(s.fav ? 'Added to favorites' : 'Removed from favorites'); } return; }
  const sg = t.closest('[data-sgo]'); if (sg) { const s = siteById(sg.dataset.sgo); if (s) goSite(s); return; }
  const sl = t.closest('[data-slink]'); if (sl) { const s = siteById(sl.dataset.slink); if (s) copySiteLink(s, sl); return; }
  const so2 = t.closest('[data-sopen]'); if (so2) { const s = siteById(so2.dataset.sopen); if (s) openSiteView(s); return; }
  if (t.closest('#svOpen')) { if (currentSite) goSite(currentSite); return; }
  if (t.closest('#svLink')) { if (currentSite) copySiteLink(currentSite); return; }
  if (t.closest('#svEdit')) { if (currentSite) openSiteEdit(currentSite); return; }
  const rs = t.closest('[data-rstar]'); if (rs) { const r = repoById(rs.dataset.rstar); if (r) { r.fav = !r.fav; persist(); render(); toast(r.fav ? 'Added to favorites' : 'Removed from favorites'); } return; }
  const rg = t.closest('[data-rgo]'); if (rg) { const r = repoById(rg.dataset.rgo); if (r) goRepo(r); return; }
  const rl = t.closest('[data-rlink]'); if (rl) { const r = repoById(rl.dataset.rlink); if (r) copyRepoLink(r, rl); return; }
  const rc = t.closest('[data-rclone]'); if (rc) { const r = repoById(rc.dataset.rclone); if (r) copyRepoClone(r, rc); return; }
  const ro = t.closest('[data-ropen]'); if (ro) { const r = repoById(ro.dataset.ropen); if (r) openGitView(r); return; }
  if (t.closest('#gvOpen')) { if (currentRepo) goRepo(currentRepo); return; }
  if (t.closest('#gvLink')) { if (currentRepo) copyRepoLink(currentRepo); return; }
  if (t.closest('#gvClone')) { if (currentRepo) copyRepoClone(currentRepo); return; }
  if (t.closest('#gvEdit')) { if (currentRepo) openGitEdit(currentRepo); return; }
  /* picking a view or jar while searching ends the search, so the click visibly does something */
  const v = t.closest('[data-view]'); if (v) { $('#q').value = ''; view = { type: v.dataset.view, id: null }; render(); return; }
  const je = t.closest('[data-jar-edit]'); if (je) { openJar(jarList().find(j => j.id === je.dataset.jarEdit)); return; }
  const j = t.closest('[data-jar]'); if (j) { $('#q').value = ''; showJar(j.dataset.jar); render(); return; }
  if (t.closest('#newJar')) { openJar(null); return; }
  const s = t.closest('[data-star]'); if (s) { const p = promptById(s.dataset.star); if (p) { p.fav = !p.fav; persist(); render(); toast(p.fav ? 'Added to favorites' : 'Removed from favorites'); } return; }
  const c = t.closest('[data-copy]'); if (c) { const p = promptById(c.dataset.copy); if (p) copyText(p.text, null, c).then(ok => { if (ok) { markUsed(p); afterUse(); } }); return; }
  const o = t.closest('[data-open],[data-fill]'); if (o) { const p = promptById(o.dataset.open || o.dataset.fill); if (p) openView(p); return; }
  if (t.closest('[data-keep]')) { keepEditing(); return; }
  if (t.closest('[data-discard]')) { const then = afterDiscard; closeOverlays(); if (then) then(); return; }
  if (t.closest('.x[data-close]') || (t.classList.contains('overlay') && downOn === t)) { tryClose(); return; }
  if (t.closest('[data-close]')) { closeOverlays(); return; }
  if (t.closest('#emptyAdd')) { addHere(); return; }
  if (t.closest('#importBtn') || t.closest('#emptyImport')) { openImport(); return; }
  if (t.closest('#clearQ')) { $('#q').value = ''; renderMain(); $('#q').focus(); return; }
  const ly = t.closest('[data-layout]'); if (ly) { setLayout(ly.dataset.layout); return; }
  const mo = t.closest('[data-more]'); if (mo) { const card = mo.closest('.card'); if (card) openCardMenu(card); return; }
  if (t.closest('[data-panel-close]')) { closePanel(true); return; }
  if (t.closest('#vStar,#gvStar,#svStar')) { const x = panelItem(); if (x) { x.fav = !x.fav; persist(); render(); toast(x.fav ? 'Added to favorites' : 'Removed from favorites'); } return; }
  if (t.closest('#dataBtn')) { if (dataMenuOpen()) closeDataMenu(true); else openDataMenu(); return; }
  if (dataMenuOpen() && !t.closest('#dataMenu')) closeDataMenu(false);
  if (t.closest('#folderBtn')) { closeDataMenu(false); openFolder(); return; }
  if (t.closest('#aboutBtn')) { api.showAbout(); return; }
  if (t.closest('#vCopy')) {
    const vals = blankValues(), missing = blanksOf(current.text).filter(k => !vals[k]).length;
    const p = current;
    copyText(fillBlanks(p.text, vals), missing ? `Copied with ${missing} blank${missing > 1 ? 's' : ''} unchanged` : null).then(ok => { if (ok) { markUsed(p); render(); } });
    return;
  }
  if (t.closest('#vEdit')) { if (current) openEdit(current); return; }
  if (t.closest('#backupBtn')) { closeDataMenu(false); backup(); return; }
  if (t.closest('#restoreBtn')) { closeDataMenu(true); restore(); return; }
  if (t.closest('#noticeOk')) { $('#notice').hidden = true; return; }
  if (t.closest('[data-dlg-answer]')) { const c = t.closest('[data-dlg-answer]').dataset.dlgAnswer; answerDlg(c); closeOverlays(); return; }
  if (t.closest('[data-dlg-auto]')) { const b = t.closest('[data-dlg-auto]'); api.setAutoUpdate(b.checked).then(on => { b.checked = on; aboutAuto = on; const el = $('#dlgOverlay.open .about-upd-text'); if (el && dlg && dlg.kind === 'about' && (!dlg.update || dlg.update.state === 'idle')) el.textContent = updateLine(dlg.update, on); }, () => {}); return; }
  if (t.closest('[data-dlg-folder]')) { openFolder(); return; }
  if (t.closest('[data-dlg-github]')) { api.openAppPage().then(ok => { if (!ok) toast(NO_BROWSER, true); }, () => toast(NO_BROWSER, true)); return; }
  if (t.closest('[data-dlg-tour]')) { closeOverlays(); startTour(); return; }
  if (t.closest('[data-dlg-lic]')) { const b = t.closest('[data-dlg-lic]'), l = $('#aboutLic'); l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); if (!l.hidden) l.scrollIntoView({ block: 'nearest' }); return; }
});
let downOn = null;
let preDownFocus = null;
document.addEventListener('mousedown', e => { downOn = e.target; preDownFocus = document.activeElement; }, true);
document.addEventListener('input', e => {
  const t = e.target;
  lastTyped = Date.now();
  if (t.id === 'q') renderMain();
  if (t.dataset && t.dataset.blank !== undefined) updatePreview();
  if (t.id === 'eName') { $('#fName').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
  if (t.id === 'eText') { showBlanks(); $('#fText').classList.remove('invalid'); t.removeAttribute('aria-invalid'); describeText(); if (t.value.length >= t.maxLength) toast('That’s as long as a prompt can be (' + t.maxLength.toLocaleString('en') + ' characters). Anything after that was left out.', true); }
  if (t.id === 'jName') { $('#fJarName').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
  if (t.id === 'gDesc' || t.id === 'sDesc') { if (t.value) emptied.delete(t.id); else emptied.add(t.id); }
  /* a question about the details of the previous link is over */
  if (t.id === 'gUrl' || t.id === 'sUrl') { emptied.clear(); setGMove(null); setSMove(null); sAgainInfo = null; $('#sAgainZone').hidden = true; }
  if (t.id === 'gUrl') { $('#fgUrl').classList.remove('invalid'); t.removeAttribute('aria-invalid'); gToken++; submitting = null; clearTimeout(gTimer); gTimer = setTimeout(lookup, 400); } /* the token: an answer for the old link comes too late now */
  if (t.id === 'gTitle') { $('#fgTitle').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
  if (t.id === 'sUrl') { $('#fsUrl').classList.remove('invalid'); t.removeAttribute('aria-invalid'); sToken++; submitting = null; clearTimeout(sTimer); sTimer = setTimeout(() => siteLookup(false), 500); }
  if (t.id === 'sTitle') { $('#fsTitle').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
});
document.addEventListener('keydown', e => {
  const open = document.querySelector('.overlay.open');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !open) { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !open) { e.preventDefault(); openAddMenu(); }
  if (e.key === 'Escape' && open) {
    e.preventDefault();
    const zone = [...open.querySelectorAll('.confirm-zone')].find(z => !z.hidden);
    if (zone && zone.classList.contains('discard-zone')) keepEditing();
    else if (zone) { const no = zone.querySelector('.btn-ghost'); if (no) no.click(); else zone.hidden = true; }
    else tryClose();
  }
  /* Escape with no dialog open: an open "delete?" question in the panel says no, else the panel closes */
  if (e.key === 'Escape' && !open && panelKey && !e.defaultPrevented && e.target.id !== 'q' && !addMenuOpen() && !dataMenuOpen()) {
    e.preventDefault();
    const zone = [...$$('.panel.open .confirm-zone')].find(z => !z.hidden);
    if (zone) zone.querySelector('.btn-ghost').click(); else closePanel(true);
  }
  /* 3: Enter or Down in the search box goes to the first result's main button */
  if ((e.key === 'Enter' || e.key === 'ArrowDown') && !open && e.target.id === 'q' && e.target.value.trim()) {
    const b = $('#grid .card .cbtn'); if (b) { e.preventDefault(); b.focus(); }
  }
  if (e.key === 'Enter' && !open && e.target.closest && e.target.closest('#viewOverlay') && e.target.dataset && e.target.dataset.blank !== undefined) { e.preventDefault(); $('#vCopy').click(); }
  if (e.key === 'Tab' && open) {
    const f = [...open.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent !== null && !(x.type === 'radio' && !x.checked));
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
/* ---------- theme button (sidebar footer): Match Windows -> Light -> Dark; same choice as View > Theme ---------- */
const THEME_ORDER = ['system', 'light', 'dark'];
const THEME_NAMES = { system: 'Match Windows', light: 'Light', dark: 'Dark' };
const THEME_ICONS = {
  system: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  dark: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
};
let theme = 'system';
function paintTheme(t) {
  theme = THEME_ORDER.includes(t) ? t : 'system';
  const b = $('#themeBtn'), label = 'Theme: ' + THEME_NAMES[theme];
  b.title = label; b.setAttribute('aria-label', label);
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + THEME_ICONS[theme] + '</svg>';
}
paintTheme('system');
$('#themeBtn').addEventListener('click', async () => paintTheme(await api.setTheme(THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % 3])));
api.onThemeChanged(paintTheme);
api.getTheme().then(paintTheme, () => {});

api.onMenu(cmd => {
  const open = document.querySelector('.overlay.open');
  /* never throw away a half-typed prompt or jar, or interrupt a question */
  if (open && ['editOverlay', 'jarOverlay', 'askOverlay', 'checkOverlay', 'gitEditOverlay', 'siteEditOverlay', 'importOverlay'].includes(open.id) && cmd !== 'backup') return;
  if (open && cmd !== 'backup') closeOverlays();
  if (cmd === 'add-menu') openAddMenu();
  else if (cmd === 'import-bookmarks') { setSection('sites'); openImport(); }
  else if (cmd === 'backup') backup();
  else if (cmd === 'restore') restore();
  else if (cmd === 'tour') { if (!document.querySelector('.overlay.open')) startTour(); }
});

/* ---------- first-run tour: one real control at a time, one sentence each ---------- */
const TOUR = [
  { at: '.section-switch', text: 'Switch between your prompts, GitHub projects (gits) and websites here.' },
  { at: '.jars-block', text: 'Jars are your folders: click one to see what’s inside, or make a new one with the plus.' },
  { at: '.split', text: 'Start a new prompt here. The arrow beside it, or Ctrl+N, also adds a git, a website or a link you copied.' },
  { at: '.search', text: 'Search finds anything you saved, in every section. Press Ctrl+K to jump here.' },
  { at: '#grid .card .cbtn', text: 'Copy a prompt from its card, or click the card to see all of it. Words in {curly brackets} are blanks you fill in before it’s copied.' },
];
let tourSteps = [], tourAt = 0;
function startTour() {
  if (readOnly) return;
  /* the tour shows the prompts side as it is with nothing searched */
  if (section !== 'prompts') setSection('prompts');
  if ($('#q').value) { $('#q').value = ''; renderMain(); }
  tourSteps = TOUR.filter(s => document.querySelector(s.at)); /* a step whose control isn't there (no prompts yet) is left out */
  if (!tourSteps.length) return;
  tourAt = 0;
  openOverlay('#tourOverlay', '#tourNext');
  placeTour();
}
function placeTour() {
  const step = tourSteps[tourAt], el = document.querySelector(step.at);
  if (!el || !$('#tourOverlay').classList.contains('open')) return;
  el.scrollIntoView({ block: 'nearest' });
  $('#tourStep').textContent = 'Quick tour · ' + (tourAt + 1) + ' of ' + tourSteps.length;
  $('#tourText').textContent = step.text;
  $('#tourBack').hidden = tourAt === 0;
  const last = tourAt === tourSteps.length - 1;
  $('#tourNext').textContent = last ? 'Let’s go' : 'Next';
  $('#tourNext').className = 'btn ' + (last ? 'btn-orange' : 'btn-ink');
  $('#tourSkip').hidden = last;
  /* the ring hugs the control; the card goes beside it (right of the sidebar, else below, else above), always on screen */
  const r = el.getBoundingClientRect(), pad = 6, gap = 16, m = 16, vw = innerWidth, vh = innerHeight;
  const ring = $('#tourRing').style;
  ring.left = (r.left - pad) + 'px'; ring.top = (r.top - pad) + 'px'; ring.width = (r.width + pad * 2) + 'px'; ring.height = (r.height + pad * 2) + 'px';
  const card = $('#tourCard'), cw = card.offsetWidth, ch = card.offsetHeight;
  let x, y;
  if (r.right + pad + gap + cw <= vw - m) { x = r.right + pad + gap; y = r.top; }
  else if (r.bottom + pad + gap + ch <= vh - m) { x = r.left; y = r.bottom + pad + gap; }
  else { x = r.left; y = r.top - pad - gap - ch; }
  card.style.left = Math.max(m, Math.min(x, vw - cw - m)) + 'px';
  card.style.top = Math.max(m, Math.min(y, vh - ch - m)) + 'px';
}
function tourGo(d) {
  if (tourAt + d >= tourSteps.length) { closeOverlays(); return; }
  tourAt = Math.max(0, tourAt + d); placeTour(); $('#tourNext').focus();
}
$('#tourNext').addEventListener('click', () => tourGo(1));
$('#tourBack').addEventListener('click', () => tourGo(-1));
$('#tourSkip').addEventListener('click', () => closeOverlays());
window.addEventListener('resize', () => { if ($('#tourOverlay').classList.contains('open')) placeTour(); });

/* ---------- right-click menus on cards and jars ---------- */
function moveTo(item, jars, word) {
  return { label: 'Move to jar', submenu: jars.map(j => ({ id: 'move:' + j.id, label: j.name, enabled: j.id !== item.jarId })) };
}
document.addEventListener('contextmenu', e => {
  if (document.querySelector('.overlay.open') || !api.itemMenu) return;
  const t = e.target;
  if (t.closest('input,textarea,select') || (String(window.getSelection()).trim() && !t.closest('.card,.jar-row'))) return;
  const card = t.closest('#grid .card'), jr = t.closest('.jar-row');
  if (!card && !jr) return;
  e.preventDefault();
  openCardMenu(card, jr);
});
/* the menu of a card (its More button, or a right-click) or of a jar in the sidebar */
async function openCardMenu(card, jr) {
  if (!api.itemMenu) return;
  let items, act;
  if (card) {
    const ps = card.querySelector('[data-star]'), rs = card.querySelector('[data-rstar]'), ss = card.querySelector('[data-sstar]');
    const fav = x => ({ id: 'fav', label: x.fav ? 'Remove from favorites' : 'Add to favorites' });
    if (ps) {
      const p = promptById(ps.dataset.star); if (!p) return;
      const blanks = blanksOf(p.text).length > 0;
      items = [{ id: 'copy', label: blanks ? 'Fill in and copy…' : 'Copy prompt' }, { id: 'open', label: 'Open' }, { id: 'edit', label: 'Edit…' }, moveTo(p, lib.jars), fav(p), { type: 'separator' }, { id: 'del', label: 'Delete…' }];
      act = c => {
        if (c === 'copy') $(`[data-copy="${CSS.escape(p.id)}"],[data-fill="${CSS.escape(p.id)}"]`).click();
        else if (c === 'open') openView(p);
        else if (c === 'edit') openEdit(p);
        else if (c === 'fav') $(`[data-star="${CSS.escape(p.id)}"]`).click();
        else if (c === 'del') { openView(p); $('#vDelete').click(); }
        else if (c.startsWith('move:')) { p.jarId = c.slice(5); persist(); render(); toast('Moved to ' + jar(p.jarId).name); }
      };
    } else if (rs) {
      const r = repoById(rs.dataset.rstar); if (!r) return;
      items = [{ id: 'go', label: 'Open on GitHub' }, { id: 'link', label: 'Copy link' }, { id: 'clone', label: 'Copy download command' }, { type: 'separator' }, { id: 'open', label: 'Details' }, { id: 'edit', label: 'Edit…' }, moveTo(r, lib.repoJars), fav(r), { type: 'separator' }, { id: 'del', label: 'Delete…' }];
      act = c => {
        if (c === 'go') $(`[data-rgo="${CSS.escape(r.id)}"]`).click();
        else if (c === 'link') $(`[data-rlink="${CSS.escape(r.id)}"]`).click();
        else if (c === 'clone') $(`[data-rclone="${CSS.escape(r.id)}"]`).click();
        else if (c === 'open') openGitView(r);
        else if (c === 'edit') openGitEdit(r);
        else if (c === 'fav') $(`[data-rstar="${CSS.escape(r.id)}"]`).click();
        else if (c === 'del') { openGitView(r); $('#gvDelete').click(); }
        else if (c.startsWith('move:')) { r.jarId = c.slice(5); persist(); render(); toast('Moved to ' + rjar(r.jarId).name); }
      };
    } else if (ss) {
      const s = siteById(ss.dataset.sstar); if (!s) return;
      items = [{ id: 'go', label: 'Open' }, { id: 'link', label: 'Copy link' }, { type: 'separator' }, { id: 'open', label: 'Details' }, { id: 'edit', label: 'Edit…' }, moveTo(s, lib.siteJars), fav(s), { type: 'separator' }, { id: 'del', label: 'Delete…' }];
      act = c => {
        if (c === 'go') $(`[data-sgo="${CSS.escape(s.id)}"]`).click();
        else if (c === 'link') $(`[data-slink="${CSS.escape(s.id)}"]`).click();
        else if (c === 'open') openSiteView(s);
        else if (c === 'edit') openSiteEdit(s);
        else if (c === 'fav') $(`[data-sstar="${CSS.escape(s.id)}"]`).click();
        else if (c === 'del') { openSiteView(s); $('#svDelete').click(); }
        else if (c.startsWith('move:')) { s.jarId = c.slice(5); persist(); render(); toast('Moved to ' + sjar(s.jarId).name); }
      };
    } else return;
  } else if (jr) {
    const j = jarList().find(x => x.id === jr.querySelector('[data-jar]').dataset.jar); if (!j) return;
    items = [{ id: 'edit', label: 'Edit jar…' }, { id: 'del', label: 'Delete jar…', enabled: jarList().length > 1 }];
    act = c => { openJar(j); if (c === 'del') $('#jDelete').click(); };
  } else return;
  const choice = await api.itemMenu(items);
  if (choice) act(choice);
}

/* ---------- start ---------- */
/* the library couldn't be read: show an empty stand-in that can't be changed or saved */
function standIn() {
  readOnly = true; $('#noticeOk').hidden = true;
  lib = { app: 'promptjar', version: 1, jars: [{ id: 'none', name: 'Your prompts', color: 'peach', icon: 'star' }], prompts: [], repoJars: [{ id: 'none-g', name: 'Your gits', color: 'sky', icon: 'code' }], repos: [], siteJars: [{ id: 'none-s', name: 'Your websites', color: 'pink', icon: 'heart' }], sites: [] };
}
(async function start() {
  try {
    const r = await api.load();
    if (r && r.library) lib = r.library; else standIn();
    if (r && r.notice) { $('#noticeText').textContent = r.notice; $('#notice').hidden = false; }
  } catch (e) {
    standIn(); /* never an empty library that could be saved over the real one */
    $('#noticeText').textContent = 'PromptJar couldn’t load your prompts (' + e + '). Close PromptJar and open it again.'; $('#notice').hidden = false;
  }
  render();
  document.body.classList.remove('loading');
  runFillQueue(); /* finish a bookmark import that was still filling in when PromptJar closed */
  if (!readOnly && await api.tourDue()) startTour(); /* a fresh install: show the way around once */
  if (api.testRun) window.__pj = { get lib() { return lib; } }; /* read-only view for the desktop tests (test runs only) */
})();
})();

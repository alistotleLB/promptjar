/* PromptJar page. All data lives in `lib` and is saved through window.promptjar (see electron/preload.cjs). */
(function () {
'use strict';
const { blanksOf, fillBlanks, splitBlanks } = window.PJBlanks;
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
};
const JAR_ICONS = ['video', 'pen', 'people', 'chat', 'doc', 'star', 'bulb', 'code', 'heart', 'music'];
const svg = (n, filled) => `<svg viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.star}</svg>`;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const withBlanks = t => splitBlanks(t).map((part, i) => i % 2 ? `<span class="blank">${esc(part)}</span>` : esc(part)).join('');

let lib = { app: 'promptjar', version: 1, jars: [], prompts: [] };
let view = { type: 'all', id: null };
let sort = 'recent';
let current = null;   /* prompt open in the view dialog */
let editing = null;   /* prompt in the edit dialog (null = new) */
let editingJar = null;

const jar = id => lib.jars.find(j => j.id === id) || lib.jars[0];
const promptById = id => lib.prompts.find(p => p.id === id);
const recency = p => Math.max(p.lastUsed || 0, p.created || 0);

/* ---------- saving ---------- */
let saveTimer = null, retryTimer = null, saving = Promise.resolve(), saveFailed = false, lastError = '', readOnly = false;
function setSaved(ok, msg) {
  const el = $('#saved');
  el.classList.toggle('error', !ok);
  el.querySelector('span').textContent = ok ? 'Saved on this computer' : 'Not saved: ' + msg;
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  clearTimeout(retryTimer); retryTimer = null;
  const snapshot = JSON.parse(JSON.stringify(lib));
  const fail = msg => {
    if (!saveFailed) toast('Couldn’t save. ' + msg, true); /* tell once, not on every retry */
    saveFailed = true; lastError = msg; setSaved(false, msg);
    if (!readOnly) retryTimer = setTimeout(() => { if (saveFailed && !saveTimer) saveNow(); }, 5000); /* keep trying in the background */
  };
  saving = saving.then(() => api.save(snapshot)).then(r => {
    if (r && r.ok) { if (saveFailed) toast('Saved'); saveFailed = false; lastError = ''; setSaved(true); }
    else fail((r && r.error) || 'unknown error');
  }, e => fail(String(e)));
  return saving;
}
/* leaving the window: don't wait for the 250 ms delay */
window.addEventListener('blur', () => { if (saveTimer) saveNow(); });

let flushing = false;
api.onFlush(async mode => {
  if (saveTimer) saveNow();
  await saving;
  if (mode !== 'close' || flushing) return;
  flushing = true;
  try {
    if (saveFailed && !readOnly) { saveNow(); await saving; } /* one more try before giving up */
    if (saveFailed && !readOnly) {
      const close = await ask('Your latest changes aren’t saved', 'PromptJar couldn’t save them (' + lastError + '). If you close now, they’re lost. Keep PromptJar open to try again, or use Back up to save a copy somewhere else.', 'Close anyway', true, 'Keep PromptJar open');
      if (!close) { api.closeCancel(); return; }
    }
    api.closeOk();
  } finally { flushing = false; }
});

/* ---------- sidebar ---------- */
function renderSide() {
  const views = [
    { type: 'all', label: 'All prompts', icon: 'home', n: lib.prompts.length },
    { type: 'fav', label: 'Favorites', icon: 'star', n: lib.prompts.filter(p => p.fav).length },
    { type: 'recent', label: 'Recently used', icon: 'clock', n: '' },
  ];
  $('#views').innerHTML = views.map(v => `<button class="nav-btn" data-view="${v.type}" aria-current="${view.type === v.type}">${svg(v.icon)}<span class="label">${v.label}</span><span class="count">${v.n}</span></button>`).join('');
  $('#jars').innerHTML = lib.jars.map(j => `
    <div class="jar-row">
      <button class="nav-btn" data-jar="${esc(j.id)}" aria-current="${view.type === 'jar' && view.id === j.id}"><span class="swatch c-${j.color}">${svg(j.icon)}</span><span class="label">${esc(j.name)}</span><span class="count">${lib.prompts.filter(p => p.jarId === j.id).length}</span></button>
      <button class="jar-edit" data-jar-edit="${esc(j.id)}" aria-label="Edit jar ${esc(j.name)}" title="Edit jar">${svg('edit')}</button>
    </div>`).join('') +
    `<button class="nav-btn new-jar" id="newJar"><span class="swatch">${svg('plus')}</span><span class="label">New jar</span></button>`;
}

/* ---------- prompt grid ---------- */
function visible() {
  const q = $('#q').value.trim().toLowerCase();
  let list = lib.prompts.filter(p => view.type === 'fav' ? p.fav : view.type === 'jar' ? p.jarId === view.id : view.type === 'recent' ? p.lastUsed > 0 : true);
  if (view.type === 'recent') list = [...list].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 12);
  if (q) list = list.filter(p => (p.title + ' ' + (p.description || '') + ' ' + p.text + ' ' + jar(p.jarId).name).toLowerCase().includes(q));
  return [...list].sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) : view.type === 'recent' ? (a, b) => b.lastUsed - a.lastUsed : (a, b) => recency(b) - recency(a));
}

function renderMain() {
  const titles = { all: 'All prompts', fav: 'Favorites', recent: 'Recently used' };
  const j = view.type === 'jar' ? jar(view.id) : null;
  $('#title').textContent = j ? j.name : titles[view.type];
  const list = visible(), q = $('#q').value.trim();
  $('#sub').textContent = q ? `${list.length} match${list.length === 1 ? '' : 'es'} for “${q}”` : `${list.length} prompt${list.length === 1 ? '' : 's'}. Pick one, fill the blanks, copy.`;
  if (!list.length) {
    let html;
    if (q) html = `<h3>Nothing matches “${esc(q)}”</h3><p>Try a shorter word, or look in another jar.</p><button class="btn btn-ghost" id="clearQ">Clear search</button>`;
    else if (view.type === 'fav') html = `<h3>No favorites yet</h3><p>Click the star on a prompt you use a lot and it’ll show up here.</p>`;
    else if (view.type === 'recent') html = `<h3>Nothing copied yet</h3><p>Prompts you copy show up here, newest first.</p>`;
    else html = `<h3>${j ? 'This jar is empty' : 'Add your first prompt'}</h3><p>Save a prompt you use often and it’ll be one click away.</p><button class="btn btn-orange" id="emptyAdd">Add a prompt</button>`;
    $('#grid').innerHTML = `<div class="empty">${html}</div>`;
    return;
  }
  $('#grid').innerHTML = list.map(p => {
    const jj = jar(p.jarId), hasBlanks = blanksOf(p.text).length > 0;
    return `<article class="card">
      <div class="card-top"><span class="tag c-${jj.color}">${esc(jj.name)}</span>
        <button class="star" data-star="${esc(p.id)}" aria-pressed="${p.fav}" aria-label="Favorite: ${esc(p.title)}" title="${p.fav ? 'Remove from favorites' : 'Add to favorites'}">${svg('star', p.fav)}</button></div>
      <h3><button class="card-open" data-open="${esc(p.id)}">${esc(p.title)}</button></h3>
      <p class="preview">${withBlanks(p.text)}</p>
      ${hasBlanks ? `<button class="btn btn-fill" data-fill="${esc(p.id)}">Fill in and copy</button>` : `<button class="btn btn-ink" data-copy="${esc(p.id)}">Copy prompt</button>`}
    </article>`;
  }).join('');
}

const FOCUS_KEYS = ['data-star', 'data-view', 'data-jar', 'data-jar-edit', 'data-copy', 'data-fill', 'data-open', 'data-sort'];
function render() {
  const a = document.activeElement;
  const key = a && a.hasAttribute && FOCUS_KEYS.find(k => a.hasAttribute(k));
  const val = key && a.getAttribute(key);
  renderSide(); renderMain();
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
  if (btn) { const old = btn.innerHTML; btn.textContent = 'Copied'; btn.classList.add('done'); setTimeout(() => { if (btn.isConnected) { btn.innerHTML = old; btn.classList.remove('done'); } }, 1400); }
  return true;
}
function markUsed(p) { p.lastUsed = Date.now(); persist(); }

/* ---------- dialogs ---------- */
let lastFocus = null;
function openOverlay(id, focusSel) {
  const already = document.querySelector('.overlay.open');
  if (already) already.classList.remove('open'); else lastFocus = document.activeElement;
  $('.app').inert = true;
  $(id).classList.add('open');
  const target = focusSel ? $(id).querySelector(focusSel) : $(id).querySelector('input:not([type=radio]),textarea,button:not([data-close])');
  if (target) target.focus();
}
function closeOverlays() {
  $$('.overlay.open').forEach(o => o.classList.remove('open'));
  $('.app').inert = false;
  if (askResolve) { const r = askResolve; askResolve = null; r(false); }
  if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  else if (lastFocus && lastFocus.attributes) {
    const key = FOCUS_KEYS.find(k => lastFocus.hasAttribute(k));
    const el = key && document.querySelector(`[${key}="${CSS.escape(lastFocus.getAttribute(key))}"]`);
    (el || $('#q')).focus();
  }
  lastFocus = null;
}

let askResolve = null;
function ask(title, detail, yesLabel, danger, noLabel) {
  if (askResolve) { const r = askResolve; askResolve = null; r(false); } /* a newer question replaces an unanswered one */
  $('#askTitle').textContent = title;
  $('#askDetail').textContent = detail;
  $('#askYes').textContent = yesLabel || 'OK';
  $('#askNo').textContent = noLabel || 'Cancel';
  $('#askNo').hidden = noLabel === false;
  $('#askYes').className = 'btn ' + (danger ? 'btn-danger' : 'btn-orange');
  openOverlay('#askOverlay', noLabel === false ? '#askYes' : '#askNo');
  return new Promise(res => { askResolve = res; });
}
$('#askYes').addEventListener('click', () => { const r = askResolve; askResolve = null; closeOverlays(); if (r) r(true); });
$('#askNo').addEventListener('click', () => closeOverlays());

/* view + fill blanks */
function blankValues() { const v = Object.create(null); $$('[data-blank]').forEach(i => { if (i.value.trim()) v[i.dataset.blank] = i.value.trim(); }); return v; }
function updatePreview() {
  const v = blankValues();
  $('#vText').innerHTML = splitBlanks(current.text).map((part, i) => i % 2 ? (v[part] ? `<strong>${esc(v[part])}</strong>` : `<span class="blank">${esc(part)}</span>`) : esc(part)).join('');
}
function openView(p) {
  current = p;
  const j = jar(p.jarId);
  $('#vTag').textContent = j.name; $('#vTag').className = 'tag c-' + j.color;
  $('#vTitle').textContent = p.title;
  $('#vDesc').textContent = p.description || '';
  $('#vDesc').hidden = !p.description;
  $('#vDelZone').hidden = true;
  $('#vText').innerHTML = withBlanks(p.text);
  const b = blanksOf(p.text);
  $('#vFills').innerHTML = b.length ? '<h3>Fill in the blanks</h3>' + b.map((x, i) => `<div class="field"><label for="b${i}">${esc(x)}</label><input id="b${i}" data-blank="${esc(x)}" maxlength="2000" placeholder="Leave empty to keep {${esc(x)}}"></div>`).join('') : '';
  $('#vFills').hidden = !b.length;
  openOverlay('#viewOverlay', b.length ? '#b0' : '#vCopy');
}

/* add / edit prompt */
function openEdit(p) {
  editing = p || null;
  $('#eTitle').textContent = p ? 'Edit prompt' : 'Add a prompt';
  $('#eSave').textContent = p ? 'Save changes' : 'Save prompt';
  $('#eJar').innerHTML = lib.jars.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('');
  $('#eName').value = p ? p.title : '';
  $('#eDesc').value = p ? (p.description || '') : '';
  $('#eText').value = p ? p.text : '';
  $('#eJar').value = p ? p.jarId : (view.type === 'jar' ? view.id : lib.jars[0].id);
  ['#fName', '#fText'].forEach(f => $(f).classList.remove('invalid'));
  ['#eName', '#eText'].forEach(f => $(f).removeAttribute('aria-invalid'));
  openOverlay('#editOverlay', '#eName');
}
$('#editForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#eName').value.trim(), text = $('#eText').value;
  const okName = !!title, okText = !!text.trim();
  $('#fName').classList.toggle('invalid', !okName); $('#eName').setAttribute('aria-invalid', !okName);
  $('#fText').classList.toggle('invalid', !okText); $('#eText').setAttribute('aria-invalid', !okText);
  if (!okName) { $('#eName').focus(); return; }
  if (!okText) { $('#eText').focus(); return; }
  const description = $('#eDesc').value.trim();
  if (editing) { Object.assign(editing, { title, description, text, jarId: $('#eJar').value }); toast('Changes saved'); }
  else { lib.prompts.push({ id: uid(), jarId: $('#eJar').value, title, description, text, fav: false, lastUsed: 0, created: Date.now() }); toast('Prompt saved'); }
  persist(); closeOverlays(); render();
});

/* delete from the prompt view, with an inline "are you sure" */
$('#vDelete').addEventListener('click', () => { $('#vDelZone').hidden = false; $('#vDelNo').focus(); });
$('#vDelNo').addEventListener('click', () => { $('#vDelZone').hidden = true; $('#vDelete').focus(); });
$('#vDelYes').addEventListener('click', () => {
  if (!current) return;
  lib.prompts = lib.prompts.filter(p => p !== current);
  current = null; lastFocus = null; persist(); closeOverlays(); render(); $('#q').focus(); toast('Prompt deleted');
});

/* add / edit jar */
function openJar(j) {
  editingJar = j || null;
  $('#jTitle').textContent = j ? 'Edit jar' : 'New jar';
  $('#jSave').textContent = j ? 'Save changes' : 'Create jar';
  $('#jName').value = j ? j.name : '';
  const used = new Set(lib.jars.map(x => x.color));
  const color = j ? j.color : (COLORS.find(c => !used.has(c)) || COLORS[lib.jars.length % COLORS.length]);
  const icon = j ? j.icon : 'star';
  $('#jColors').innerHTML = COLORS.map(c => `<label class="pick c-${c}"><input type="radio" name="jColor" value="${c}" ${c === color ? 'checked' : ''} aria-label="${COLOR_NAMES[c]}"><span></span></label>`).join('');
  $('#jIcons').innerHTML = JAR_ICONS.map(i => `<label class="pick icon"><input type="radio" name="jIcon" value="${i}" ${i === icon ? 'checked' : ''} aria-label="${i}"><span>${svg(i)}</span></label>`).join('');
  $('#jDelete').hidden = !j || lib.jars.length < 2; $('#jDelZone').hidden = true;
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
  if (editingJar) { Object.assign(editingJar, { name, color, icon }); toast('Jar saved'); }
  else { const j = { id: uid(), name, color, icon }; lib.jars.push(j); view = { type: 'jar', id: j.id }; toast('Jar created'); }
  persist(); closeOverlays(); render();
});
$('#jDelete').addEventListener('click', () => {
  const j = editingJar; if (!j) return;
  const n = lib.prompts.filter(p => p.jarId === j.id).length;
  $('#jDelText').textContent = n ? `“${j.name}” has ${n} prompt${n === 1 ? '' : 's'}. They won’t be deleted.` : `Delete the empty jar “${j.name}”?`;
  $('#jMoveField').hidden = !n;
  $('#jMoveTo').innerHTML = lib.jars.filter(x => x !== j).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  $('#jDelZone').hidden = false;
  (n ? $('#jMoveTo') : $('#jDelNo')).focus();
});
$('#jDelNo').addEventListener('click', () => { $('#jDelZone').hidden = true; $('#jDelete').focus(); });
$('#jDelYes').addEventListener('click', () => {
  const j = editingJar; if (!j || lib.jars.length < 2) return;
  const to = $('#jMoveTo').value || lib.jars.find(x => x !== j).id;
  const moved = lib.prompts.filter(p => p.jarId === j.id);
  moved.forEach(p => { p.jarId = to; });
  lib.jars = lib.jars.filter(x => x !== j);
  if (view.type === 'jar' && view.id === j.id) view = moved.length ? { type: 'jar', id: to } : { type: 'all', id: null };
  editingJar = null; persist(); closeOverlays(); render();
  toast(moved.length ? `Jar deleted. ${moved.length} prompt${moved.length === 1 ? '' : 's'} moved to ${jar(to).name}` : 'Jar deleted');
});

/* backup / restore */
async function backup() {
  if (saveTimer) saveNow();
  const r = await api.exportBackup(JSON.parse(JSON.stringify(lib)));
  if (r.ok) toast('Backed up to ' + r.name);
  else if (!r.canceled) toast('Couldn’t back up. ' + (r.error || ''), true);
}
async function restore() {
  const r = await api.importBackup();
  if (r.canceled) return;
  if (!r.ok) { await ask('That didn’t work', r.error || 'The backup couldn’t be read.', 'OK', false, false); return; }
  const n = r.library.prompts.length, m = lib.prompts.length;
  const yes = await ask('Replace your prompts?', `Your ${m} prompt${m === 1 ? '' : 's'} will be replaced by the ${n} in “${r.name}”. A copy of your current prompts is kept in the PromptJar folder first.`, 'Replace prompts', true);
  if (!yes) return;
  if (saveTimer) saveNow();
  await saving;
  const kept = await api.keepCopy();
  if (!kept.ok) { await ask('Nothing was replaced', 'PromptJar couldn’t keep a copy of your current prompts first (' + kept.error + '), so it stopped.', 'OK', false, false); return; }
  lib = r.library; view = { type: 'all', id: null }; current = editing = editingJar = null;
  render(); await saveNow();
  toast(`Restored ${n} prompt${n === 1 ? '' : 's'}. Your old ones are in ${kept.name}`);
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  const v = t.closest('[data-view]'); if (v) { view = { type: v.dataset.view, id: null }; render(); return; }
  const je = t.closest('[data-jar-edit]'); if (je) { openJar(lib.jars.find(j => j.id === je.dataset.jarEdit)); return; }
  const j = t.closest('[data-jar]'); if (j) { view = { type: 'jar', id: j.dataset.jar }; render(); return; }
  if (t.closest('#newJar')) { openJar(null); return; }
  const s = t.closest('[data-star]'); if (s) { const p = promptById(s.dataset.star); if (p) { p.fav = !p.fav; persist(); render(); toast(p.fav ? 'Added to favorites' : 'Removed from favorites'); } return; }
  const c = t.closest('[data-copy]'); if (c) { const p = promptById(c.dataset.copy); if (p) copyText(p.text, null, c).then(ok => { if (ok) { markUsed(p); renderSide(); } }); return; }
  const o = t.closest('[data-open],[data-fill]'); if (o) { const p = promptById(o.dataset.open || o.dataset.fill); if (p) openView(p); return; }
  if (t.closest('[data-close]') || (t.classList.contains('overlay') && downOn === t)) { closeOverlays(); return; }
  if (t.closest('#addBtn') || t.closest('#emptyAdd')) { openEdit(null); return; }
  if (t.closest('#clearQ')) { $('#q').value = ''; renderMain(); $('#q').focus(); return; }
  const so = t.closest('[data-sort]'); if (so) { sort = so.dataset.sort; $$('[data-sort]').forEach(b => b.setAttribute('aria-pressed', b === so)); renderMain(); return; }
  if (t.closest('#vCopy')) {
    const missing = blanksOf(current.text).filter(k => !blankValues()[k]).length;
    const p = current;
    copyText(fillBlanks(p.text, blankValues()), missing ? `Copied. ${missing} blank${missing > 1 ? 's' : ''} still empty` : null).then(ok => { if (ok) { markUsed(p); render(); } });
    return;
  }
  if (t.closest('#vEdit')) { const p = current; closeOverlays(); openEdit(p); return; }
  if (t.closest('#backupBtn')) { backup(); return; }
  if (t.closest('#restoreBtn')) { restore(); return; }
  if (t.closest('#noticeOk')) { $('#notice').hidden = true; return; }
});
let downOn = null;
document.addEventListener('mousedown', e => { downOn = e.target; });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') renderMain();
  if (t.dataset && t.dataset.blank !== undefined) updatePreview();
  if (t.id === 'eName') { $('#fName').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
  if (t.id === 'eText') { $('#fText').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
  if (t.id === 'jName') { $('#fJarName').classList.remove('invalid'); t.removeAttribute('aria-invalid'); }
});
document.addEventListener('keydown', e => {
  const open = document.querySelector('.overlay.open');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !open) { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !open) { e.preventDefault(); openEdit(null); }
  if (e.key === 'Escape' && open) { e.preventDefault(); closeOverlays(); }
  if (e.key === 'Enter' && open && open.id === 'viewOverlay' && e.target.dataset && e.target.dataset.blank !== undefined) { e.preventDefault(); $('#vCopy').click(); }
  if (e.key === 'Tab' && open) {
    const f = [...open.querySelectorAll('button,input,select,textarea')].filter(x => !x.disabled && x.offsetParent !== null && !(x.type === 'radio' && !x.checked));
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
api.onMenu(cmd => {
  const open = document.querySelector('.overlay.open');
  /* never throw away a half-typed prompt or jar, or interrupt a question */
  if (open && ['editOverlay', 'jarOverlay', 'askOverlay'].includes(open.id) && cmd !== 'backup') return;
  if (open && cmd !== 'backup') closeOverlays();
  if (cmd === 'add') openEdit(null);
  else if (cmd === 'backup') backup();
  else if (cmd === 'restore') restore();
});

/* ---------- start ---------- */
(async function start() {
  try {
    const r = await api.load();
    if (r.library) lib = r.library;
    else { readOnly = true; lib = { app: 'promptjar', version: 1, jars: [{ id: 'none', name: 'Your prompts', color: 'peach', icon: 'star' }], prompts: [] }; $('#noticeOk').hidden = true; }
    if (r.notice) { $('#noticeText').textContent = r.notice; $('#notice').hidden = false; }
  } catch (e) {
    $('#noticeText').textContent = 'PromptJar couldn’t load your prompts (' + e + ').'; $('#notice').hidden = false;
  }
  render();
  document.body.classList.remove('loading');
  window.__pj = { get lib() { return lib; } }; /* read-only view for the desktop tests */
})();
})();

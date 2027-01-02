/* PromptJar desktop shell. The page (src/index.html) is sandboxed with no network; it reaches the disk only through
 * preload.cjs, and every request is checked here. Shell pattern taken from ShotRef. */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, protocol, clipboard, screen, nativeTheme } = require('electron');
const theme = require('./theme.cjs');
const { devEnv } = require('./devonly.cjs');
const APP_PAGE = 'https://github.com/alistotleLB/promptjar';
const quiet = require('./quiet.cjs'); /* test runs only: windows open behind the others and never take focus (see quiet.cjs) */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');
const updater = require('./updater.cjs');
const changelog = require('./changelog.cjs');
const github = require('./github.cjs');
const repolink = require('../src/repolink.js');
const sitelink = require('../src/sitelink.js');
const siteinfo = require('./siteinfo.cjs');
const siteimages = require('./siteimages.cjs');
const bookmarks = require('./bookmarks.cjs');

const PAGE = path.join(__dirname, '..', 'src', 'index.html');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const DATA_DIR = process.env.PROMPTJAR_DATA_DIR || path.join(app.getPath('documents'), 'PromptJar');
const DATA_FILE = path.join(DATA_DIR, 'library.json');
const IMAGES_DIR = path.join(DATA_DIR, 'site-images');
const MAX_BACKUP = 500 * 1024 * 1024; /* the biggest backup PromptJar writes, and reads back */

/* pjimg://img/<name> shows a saved website picture to the page (read-only, valid names only) */
protocol.registerSchemesAsPrivileged([{ scheme: 'pjimg', privileges: { standard: true, secure: true } }]);

/* every request must come from PromptJar's own page (its main frame), never from anything else that might get to run */
const fromPage = e => !!win && !win.isDestroyed() && e.sender === win.webContents && (!e.senderFrame || !e.senderFrame.parent);
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromPage(e)) throw new Error('Not allowed.'); return fn(e, ...a); });
const listen = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (fromPage(e)) fn(e, ...a); else if (ch.endsWith('-sync')) e.returnValue = null; });

let win = null;
let closeAllowed = false;
let closeTimer = null;
let shutdownAt = 0; /* when Windows last said it is shutting down: no time to install an update then (it can still be called off, so this wears off) */

/* ---------- small settings file (update preference) ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'promptjar-settings.json');
let settings = { autoUpdate: true, theme: 'system' };
let hadSettings = false; /* false on a fresh install: no What's new then */
function loadSettings() { try { const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); hadSettings = true; settings.autoUpdate = !(s && s.autoUpdate === false); settings.theme = theme.normalizeTheme(s && s.theme); if (s && s.bounds) settings.bounds = s.bounds; if (s && typeof s.lastVersion === 'string') settings.lastVersion = s.lastVersion; if (s && typeof s.updatedFrom === 'string') settings.updatedFrom = s.updatedFrom; if (s && s.tourSeen === true) settings.tourSeen = true; if (s && s.newsDue === true) settings.newsDue = true; if (s && typeof s.installing === 'string') settings.installing = s.installing; } catch (e) { hadSettings = fs.existsSync(settingsFile()); /* first run, or a damaged file */ if (hadSettings) settings.lastVersion = 'unknown'; } }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); const tmp = settingsFile() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(settings)); fs.renameSync(tmp, settingsFile()); return true; } catch (e) { console.error('PromptJar: settings', e); return false; } }
/* a setting the user just picked: say so if it can't be kept */
function saveChoice() { if (!saveSettings()) send('pj:problem', 'PromptJar couldn’t save that setting, so it’s forgotten when you close PromptJar.'); }

function plainError(e) {
  const c = e && e.code;
  if (c === 'ENOSPC') return 'The disk is full.';
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'PromptJar isn’t allowed to write to that folder.';
  if (c === 'ENOENT') return 'That folder or file is gone.';
  if (e instanceof RangeError) return 'Your library is too big for one file.';
  return (e && e.message) || 'Unknown error.';
}
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

/* ---------- PromptJar's own dialogs (About, updates, What's new): always drawn by the page in the app's style ----------
 * spec: { kind, eyebrow, title, detail, notes[], buttons[{ id, label, style }], ... }. Resolves to the chosen button id,
 * null if the dialog was closed, or undefined if a newer one took its place. Never a Windows message box (no alert sound, no plain look):
 * a dialog asked before the page is ready waits and is shown as soon as it is. */
let pageReady = false, dlgSeq = 0, dlgQueued = null;
const dlgWait = new Map(); /* id -> { res, ids: the button ids offered } */
function dropDialogs() {
  for (const [k, w] of dlgWait) { dlgWait.delete(k); w.res(undefined); }
  if (dlgQueued) { const q = dlgQueued; dlgQueued = null; q.res(undefined); }
}
function sendDialog(spec, res) {
  const id = ++dlgSeq;
  const { onShown, ...plain } = spec;
  dlgWait.set(id, { res, onShown, ids: (spec.buttons || []).map(b => b.id) });
  send('pj:dialog', { id, ...plain });
}
function pageDialog(spec) {
  dropDialogs(); /* a newer dialog replaces an unanswered one */
  return new Promise(res => { if (win && !win.isDestroyed() && pageReady) sendDialog(spec, res); else dlgQueued = { spec, res }; });
}
function flushQueuedDialog() { if (dlgQueued && pageReady) { const q = dlgQueued; dlgQueued = null; sendDialog(q.spec, q.res); } }
listen('pj:dialog-answer', (e, id, choice) => {
  if (!Number.isSafeInteger(id)) return;
  const w = dlgWait.get(id); if (!w) return;
  if (choice !== null && !w.ids.includes(choice)) return;
  dlgWait.delete(id); w.res(choice);
});
/* the page really put this dialog on screen (it can wait behind a form first) */
listen('pj:dialog-shown', (e, id) => { const w = dlgWait.get(id); if (w && w.onShown) { const f = w.onShown; w.onShown = null; f(); } });
function showAbout() {
  const st = updater.getStatus();
  const buttons = [{ id: 'news', label: 'What’s new', style: 'ghost' },
    st.state === 'ready' ? { id: 'restart', label: 'Restart to update', style: 'orange' } : { id: 'check', label: 'Check for updates', style: 'ghost' },
    { id: 'ok', label: 'Done', style: 'ink' }];
  pageDialog({ kind: 'about', title: 'PromptJar', version: app.getVersion(), path: DATA_FILE, update: st, autoUpdate: settings.autoUpdate, buttons })
    .then(r => { if (r === 'check') updater.checkNow(true); else if (r === 'restart') updater.restart(); else if (r === 'news') showWhatsNew(false, true).then(x => { if (x === 'back') showAbout(); }); });
}
/* What's new since the version the user came from, from CHANGELOG.md (shipped inside the app, works offline) */
function showWhatsNew(afterUpdate, fromAbout) {
  const v = app.getVersion(), news = changelog.readNews(settings.updatedFrom, v);
  return pageDialog({ onShown: () => { if (settings.newsDue) { delete settings.newsDue; saveSettings(); } }, kind: 'updated', eyebrow: afterUpdate ? 'Updated' : 'What’s new', title: afterUpdate ? 'Welcome to PromptJar ' + v : 'PromptJar ' + v,
    detail: afterUpdate && !news.since ? 'Here’s what’s new in this version.' : '', news,
    buttons: afterUpdate ? [{ id: 'ok', label: 'Let’s go', style: 'orange' }] : [...(fromAbout ? [{ id: 'back', label: 'Back', style: 'ghost' }] : []), { id: 'ok', label: 'Done', style: 'ink' }] });
}
/* the first start of a newer version shows its What's new once. Never on a fresh install (no settings file yet).
 * A settings file without lastVersion comes from 0.3.0 or older: that is an update too. */
let whatsNewDue = false;
function noteVersion() {
  const v = app.getVersion(), last = settings.lastVersion;
  const updated = hadSettings && (!last || changelog.compare(v, last) > 0);
  whatsNewDue = updated || settings.newsDue === true; /* also when it was due last time but never got on screen */
  tourDue = !hadSettings;
  if (last === v) return;
  /* kept until the next update, so About and Help open the same list again */
  if (updated) { settings.updatedFrom = last || '0.3.0'; settings.newsDue = true; } else { delete settings.updatedFrom; delete settings.newsDue; whatsNewDue = false; }
  settings.lastVersion = v; saveSettings();
}
/* the first-run tour: once on a fresh install (no settings file yet), never after an update. Help > Take the tour and
 * About replay it. PROMPTJAR_TEST_NO_TOUR=1 keeps it out of test runs that aren't about it (source runs only). */
let tourDue = false;
handle('pj:tour-due', e => {
  const due = tourDue && !settings.tourSeen && devEnv('PROMPTJAR_TEST_NO_TOUR') !== '1';
  tourDue = false;
  if (due) { settings.tourSeen = true; saveSettings(); } /* shown once, even if PromptJar is closed half way */
  return due;
});
function showWhatsNewOnce() {
  if (!whatsNewDue) return;
  whatsNewDue = false;
  setTimeout(() => showWhatsNew(true), 900);
}
/* ---------- theme: Match Windows / Light / Dark (View > Theme, or the sidebar button) ---------- */
const windowBg = () => theme.windowBackground(settings.theme, nativeTheme.shouldUseDarkColors);
const barOverlay = () => theme.titleBarOverlay(settings.theme, nativeTheme.shouldUseDarkColors);
/* the window and its drawn-in window buttons follow the theme */
function paintWindow() {
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(windowBg());
  try { win.setTitleBarOverlay(barOverlay()); } catch (e) { /* no overlay on this system */ }
}
function setTheme(t) {
  settings.theme = theme.normalizeTheme(t);
  nativeTheme.themeSource = settings.theme;
  saveChoice();
  buildMenu(); /* the View > Theme tick follows */
  paintWindow();
  send('pj:theme-changed', settings.theme);
}
/* Windows switched light/dark while on Match Windows: keep the window's own background in step */
nativeTheme.on('updated', paintWindow);
handle('pj:get-theme', () => settings.theme);
handle('pj:set-theme', (e, t) => { setTheme(t); return settings.theme; });

function setAutoUpdate(on) { settings.autoUpdate = on === true; saveChoice(); buildMenu(); return settings.autoUpdate; }
handle('pj:set-auto-update', (e, on) => setAutoUpdate(on));

const today = () => new Date().toISOString().slice(0, 10);

/* ---------- IPC (the page is not trusted: check every input) ---------- */
/* if the file couldn't be read, nothing may be written over it this session */
let loadFailed = false;
/* the pictures in use right now, for the start-up tidy: it asks again before each move, so a restore can't lose any */
let usedPictures = new Set();
const picturesOf = lib => { const n = new Set(); for (const s of lib.sites || []) { if (s.icon) n.add(s.icon); if (s.image) n.add(s.image); } return n; };
/* two versions wait for a choice: what is on screen is held here, on this computer only (not in the PromptJar folder,
 * which may be synced), until the choice is made. If PromptJar or Windows stops first, the next start finds it. Each start
 * has a name of its own: one that couldn't be put away yet is never written over or removed. */
const HELD = /^unsaved-version-\d+\.json$/;
const heldName = 'unsaved-version-' + Date.now() + '.json';
const heldFile = () => path.join(app.getPath('userData'), heldName);
const dropHeld = () => fs.promises.unlink(heldFile()).catch(e => { if (e.code !== 'ENOENT') console.error('PromptJar: held version', e); });
/* put held versions in the PromptJar folder as copies. -> what to tell the user, or '' */
async function claimHeld() {
  const dir = app.getPath('userData'), kept = [];
  let left = 0;
  for (const n of (await fs.promises.readdir(dir).catch(() => [])).filter(x => HELD.test(x))) {
    try {
      kept.push(await store.keepLibrary(DATA_FILE, JSON.parse(await fs.promises.readFile(path.join(dir, n), 'utf8')), 'this-version'));
      await fs.promises.unlink(path.join(dir, n));
    } catch (e) { console.error('PromptJar: held version', e); left++; } /* it stays for the next start */
  }
  if (!kept.length && !left) return '';
  return 'Your library was changed somewhere else, and PromptJar stopped before you chose which version to keep. It opened the other version. ' +
    (kept.length ? 'The one you had on screen is kept as ' + kept.join(' and ') + ' in the PromptJar folder.' : 'The one you had on screen is safe, but couldn’t be put in the PromptJar folder yet. PromptJar tries again the next time it starts.');
}
handle('pj:load', async () => {
  try {
    const r = await store.loadLibrary(DATA_FILE); loadFailed = false;
    usedPictures = picturesOf(r.library);
    const mine = await claimHeld();
    if (mine) r.notice = (r.notice ? r.notice + ' ' : '') + mine;
    if (!r.notice) tidyImages(); /* never set pictures aside for a library that was rescued or repaired */
    return { ...r, path: DATA_FILE };
  }
  catch (e) {
    console.error('PromptJar: load failed', e);
    loadFailed = true;
    return { library: null, readOnly: true, notice: 'PromptJar couldn’t open your prompts file (' + plainError(e) + '). It may be locked by OneDrive or antivirus. Your prompts are safe: close PromptJar and open it again in a minute.', path: DATA_FILE };
  }
});

/* opts.force: the user chose to keep what is on screen over a version that came from somewhere else (kept as a copy) */
handle('pj:save', async (e, library, opts) => {
  if (loadFailed) return { ok: false, error: 'your prompts file couldn’t be opened, so PromptJar won’t write over it.' };
  try {
    const r = await store.saveLibrary(DATA_FILE, library, { force: !!(opts && opts.force === true), holdTo: heldFile(), onScreen: opts && opts.onScreen });
    usedPictures = picturesOf(store.normalizeLibrary(library));
    await dropHeld(); /* the choice is made */
    return { ok: true, ...r };
  } catch (err) {
    if (err && err.code === 'CHANGED') {
      const st = await fs.promises.stat(DATA_FILE).catch(() => null); /* when the other version was saved: helps to choose */
      return { ok: false, conflict: true, held: err.held, when: st ? st.mtimeMs : 0, error: 'your library was changed somewhere else' };
    }
    console.error('PromptJar: save failed', err); return { ok: false, error: plainError(err) }; }
});

/* the library file was changed somewhere else and the user wants that version: keep the one on screen as a copy, then open it */
handle('pj:take-other', async (e, library) => {
  if (loadFailed) return { ok: false, error: 'your prompts file couldn’t be opened.' };
  try {
    await store.idle();
    const name = await store.keepLibrary(DATA_FILE, library, 'this-version');
    const r = await store.loadLibrary(DATA_FILE);
    usedPictures = picturesOf(r.library);
    await dropHeld();
    return { ok: true, name, library: r.library, notice: r.notice };
  } catch (err) { console.error('PromptJar: other version', err); return { ok: false, error: plainError(err) }; }
});

handle('pj:keep-copy', async () => {
  if (loadFailed) return { ok: false, error: 'your prompts file couldn’t be opened.' };
  try { await store.idle(); return { ok: true, name: await store.keepCopy(DATA_FILE, 'before-restore') }; }
  catch (err) { console.error('PromptJar: keep copy failed', err); return { ok: false, error: plainError(err) }; }
});

/* the same file under another name (a folder shortcut, a mapped drive, other capitals)? */
async function sameFile(a, b) {
  const real = async p => { try { return await fs.promises.realpath(p); } catch (e) { try { return path.join(await fs.promises.realpath(path.dirname(p)), path.basename(p)); } catch (e2) { return path.resolve(p); } } };
  if ((await real(a)).toLowerCase() === (await real(b)).toLowerCase()) return true;
  const [x, y] = await Promise.all([a, b].map(p => fs.promises.stat(p, { bigint: true }).catch(() => null)));
  return !!(x && y && x.ino && x.ino === y.ino && x.dev === y.dev);
}
let exporting = Promise.resolve(); /* quitting waits for a backup that is still being written */
handle('pj:export', (e, library) => { const run = exportBackup(library); exporting = run.then(() => {}, () => {}); return run; });
async function exportBackup(library) {
  /* the page has only an empty stand-in then: a backup of it would look fine and hold nothing */
  if (loadFailed) return { ok: false, error: 'Your prompts file couldn’t be opened, so there is nothing to back up yet.' };
  try {
    const clean = store.normalizeLibrary(library);
    if (!clean) return { ok: false, error: 'Nothing to back up.' };
    const r = await dialog.showSaveDialog(win, { title: 'Back up your prompts', defaultPath: path.join(app.getPath('documents'), 'PromptJar backup ' + today() + '.json'), filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    if (await sameFile(r.filePath, DATA_FILE)) return { ok: false, error: 'That is the file PromptJar works in. Pick another name or folder for the backup.' };
    /* a backup is complete: it carries the website pictures too (library.json itself never does) */
    let json = JSON.stringify(clean, null, 2), noPictures = false;
    const size = Buffer.byteLength(json), names = [...picturesOf(clean)];
    if (size > MAX_BACKUP) return { ok: false, error: 'Your library is too big for one backup file.' };
    /* a backup PromptJar couldn't restore is no backup: if the pictures would make it too big, leave them out (counted before they are read) */
    const { images, missing, tooBig } = await siteimages.exportImages(IMAGES_DIR, names, MAX_BACKUP - size - names.length * 60 - 100);
    if (tooBig) noPictures = true; else json = JSON.stringify({ ...clean, siteImages: images }, null, 2);
    await store.writeAtomic(r.filePath, json);
    return { ok: true, name: path.basename(r.filePath), missing: noPictures ? 0 : missing, noPictures };
  } catch (err) { console.error('PromptJar: export failed', err); return { ok: false, error: plainError(err) }; }
}

handle('pj:import', async () => {
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Check or restore a backup', defaultPath: app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const stat = await fs.promises.stat(r.filePaths[0]);
    if (stat.size > MAX_BACKUP) return { ok: false, error: 'That file is too big to be a PromptJar backup.' };
    let lib = null, raw = null;
    try { raw = JSON.parse(await fs.promises.readFile(r.filePaths[0], 'utf8')); lib = store.normalizeLibrary(raw); } catch (err) { /* not JSON */ }
    if (!lib) return { ok: false, error: 'That file isn’t a PromptJar backup. Your prompts weren’t changed.' };
    /* the pictures wait here until the page says the restore really happens */
    pendingImages = { token: Math.random().toString(36).slice(2), map: raw && raw.siteImages && typeof raw.siteImages === 'object' ? raw.siteImages : {}, used: picturesOf(lib) };
    const pictures = await siteimages.checkImages(pendingImages.map, pendingImages.used), missing = pictures.missing;
    /* a picture whose name is damaged was left out of the clean copy, so it can't be looked up either */
    const bad = pictures.bad + (Array.isArray(raw.sites) ? raw.sites : []).reduce((n, s) => n + (s && typeof s === 'object' ? [s.icon, s.image].filter(x => x && !store.IMAGE_NAME.test(x)).length : 0), 0);
    const damage = [store.damageText(store.lostCount(raw, lib), store.cutCount(raw)), bad ? bad + ' website picture' + (bad === 1 ? ' is' : 's are') + ' damaged' : ''].filter(Boolean).join(' and ');
    return { ok: true, library: lib, damage, missingPictures: missing, name: path.basename(r.filePaths[0]), imagesToken: pendingImages.token };
  } catch (err) { console.error('PromptJar: import failed', err); return { ok: false, error: plainError(err) }; }
});

let pendingImages = null;
handle('pj:restore-images', async (e, token) => {
  if (!pendingImages || pendingImages.token !== token) return { ok: false, count: 0, failed: 0 };
  const { map, used } = pendingImages; pendingImages = null;
  for (const n of used) usedPictures.add(n); /* the tidy must leave these alone from now on */
  try { const r = await siteimages.importImages(IMAGES_DIR, map, used); return { ok: !r.failed && !r.bad, ...r }; }
  catch (err) { console.error('PromptJar: restore pictures', err); return { ok: false, count: 0, failed: Object.keys(map).length }; }
});
/* the restore was cancelled: let go of the backup's pictures */
listen('pj:restore-cancel', () => { pendingImages = null; });

/* one lookup at a time for the form on screen: a newer one, or closing the form, stops the one before */
let formLookup = null;
function stopFormLookup() { if (formLookup) formLookup.abort(); formLookup = null; }
function newFormLookup() { stopFormLookup(); formLookup = new AbortController(); return formLookup.signal; }
listen('pj:cancel-lookup', stopFormLookup);
/* open something outside PromptJar. -> did Windows accept it */
const openOutside = url => shell.openExternal(url).then(() => true, e => { console.error('PromptJar: open', e && e.message); return false; });

/* Gits: look up a pasted link (public repos only) and open a repo in the browser. Only github.com is ever opened. */
handle('pj:repo-info', async (e, text) => {
  const r = repolink.parseRepoUrl(typeof text === 'string' ? text : '');
  if (!r) return { ok: false, error: 'Paste a GitHub repo link, like https://github.com/owner/repo.' };
  const res = await github.fetchRepo(r.owner, r.repo, { signal: newFormLookup() }).catch(() => ({ ok: false, error: 'Couldn’t reach GitHub.' }));
  return { ...res, owner: r.owner, repo: r.repo };
});
handle('pj:open-repo', (e, owner, repo) => (repolink.validName(owner, repo) ? openOutside(repolink.repoUrl(owner, repo)) : false));

/* Websites: look up a pasted link (title, description, icon, preview picture), read a copied link, open a site */
handle('pj:site-info', async (e, text, background) => {
  const url = sitelink.normalizeSiteUrl(typeof text === 'string' ? text : '');
  if (!url) return { ok: false, error: 'That doesn’t look like a web link yet.' };
  const signal = background === true ? undefined : newFormLookup();
  try {
    const r = await siteinfo.fetchSiteInfo(url, { signal });
    if (!r.ok) return { ok: false, error: r.error, url };
    const i = r.info;
    /* pictures get 8 s in all, so Save never waits long on a slow picture server (a late file is tidied away later) */
    const late = AbortSignal.timeout(8000), stop = { signal: signal ? AbortSignal.any([signal, late]) : late };
    const [icon, image] = await Promise.all([
      siteinfo.withDeadline(siteimages.saveFirstIcon(IMAGES_DIR, i.iconUrls, stop), 8000, ''),
      siteinfo.withDeadline(siteimages.saveImage(IMAGES_DIR, i.imageUrl, 'image', stop), 8000, ''),
    ]);
    /* the saved link stays the one that was typed in (a redirect may be a login page) */
    return { ok: true, url, info: { title: i.title, description: i.description, icon, image, empty: !!i.empty } };
  } catch (err) { console.error('PromptJar: site lookup', err); return { ok: false, error: 'Couldn’t look that site up. You can type the title yourself.', url }; }
});
handle('pj:clipboard-link', async () => {
  const t = String(await clipboard.readText() || '').trim(); /* Electron 45: readText may return a promise */
  if (!t || t.length > 2000 || /\s/.test(t) || !/^(https?:\/\/|www\.)/i.test(t)) return null;
  return sitelink.normalizeSiteUrl(t);
});
handle('pj:open-site', (e, url) => { const u = sitelink.normalizeSiteUrl(url); return u ? openOutside(u) : false; });

/* Import bookmarks: list Chrome/Edge profiles, then one profile's folders (read-only) */
handle('pj:bookmark-profiles', () => { try { return bookmarks.findProfiles().map(p => ({ id: p.id, label: p.label })); } catch (e) { return []; } });
handle('pj:bookmark-folders', (e, id) => {
  const p = bookmarks.findProfiles().find(x => x.id === id); /* only a profile we listed ourselves */
  if (!p) return { ok: false, folders: [] };
  try { return { ok: true, folders: bookmarks.readFolders(p.file) }; }
  catch (err) { console.error('PromptJar: bookmarks', err && err.message); return { ok: false, folders: [] }; }
});

/* start-up tidy of pictures, after the library is read */
let tidied = false;
function tidyImages() {
  if (tidied) return; tidied = true;
  siteimages.cleanup(IMAGES_DIR, () => usedPictures).catch(err => console.error('PromptJar: picture tidy', err));
}

handle('pj:show-folder', () => shell.openPath(DATA_DIR).then(err => !err, () => false));
listen('pj:about', () => showAbout()); /* the sidebar's About button */
handle('pj:open-app-page', () => openOutside(APP_PAGE)); /* About: PromptJar's GitHub page, a fixed address */
listen('pj:close-ok', () => { clearTimeout(closeTimer); closeAllowed = true; if (win && !win.isDestroyed()) win.close(); });
listen('pj:close-cancel', () => { clearTimeout(closeTimer); closeTimer = null; updater.closeCancelled(); });
/* the page heard the close request and is saving: don't force-close while it works */
listen('pj:flush-ack', () => { clearTimeout(closeTimer); closeTimer = null; });
listen('pj:version-sync', e => { e.returnValue = app.getVersion(); });
listen('pj:test-sync', e => { e.returnValue = quiet.test; }); /* the desktop tests' read-only window.__pj exists only in test runs */
/* right-click menu for a card or jar: the page sends plain labels and ids, main shows a native menu and answers with the id picked */
function menuItems(list, depth) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 5000).map(i => {
    if (!i || typeof i !== 'object') return null;
    if (i.type === 'separator') return { type: 'separator' };
    const label = String(i.label || '').slice(0, 100);
    if (Array.isArray(i.submenu) && depth < 1) return { label, submenu: menuItems(i.submenu, depth + 1) };
    return { label, id: String(i.id || '').slice(0, 100), enabled: i.enabled !== false };
  }).filter(Boolean);
}
handle('pj:item-menu', (e, items) => new Promise(res => {
  const wrap = l => l.map(i => i.type === 'separator' ? i : i.submenu ? { label: i.label, submenu: wrap(i.submenu) } : { label: i.label, enabled: i.enabled, click: () => res(i.id) });
  const m = Menu.buildFromTemplate(wrap(menuItems(items, 0)));
  m.popup({ window: BrowserWindow.fromWebContents(e.sender) || undefined, callback: () => setTimeout(() => res(null), 0) });
}));

/* ---------- menu ---------- */
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      /* Ctrl+N is handled by the page itself (it knows when a dialog is open); registerAccelerator:false only shows the label */
      { label: 'Add…', accelerator: 'CmdOrCtrl+N', registerAccelerator: false, click: () => send('pj:menu', 'add-menu') },
      { label: 'Import bookmarks…', click: () => send('pj:menu', 'import-bookmarks') },
      { type: 'separator' },
      { label: 'Back up your library…', click: () => send('pj:menu', 'backup') },
      { label: 'Check or restore a backup…', click: () => send('pj:menu', 'restore') },
      { label: 'Show the PromptJar folder', click: () => shell.openPath(DATA_DIR) },
      { type: 'separator' },
      { label: 'Exit', click: () => { if (win && !win.isDestroyed()) win.close(); else app.quit(); } },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [
      { label: 'Theme', submenu: theme.THEMES.map(t => ({ id: 'theme-' + t, label: theme.THEME_LABELS[t], type: 'radio', checked: settings.theme === t, click: () => setTheme(t) })) },
      { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { id: 'check-updates', label: 'Check for updates…', click: () => updater.checkNow(true) },
      { label: 'Check for updates automatically', type: 'checkbox', checked: settings.autoUpdate, click: i => setAutoUpdate(i.checked) },
      { id: 'whats-new', label: 'What’s new', click: () => showWhatsNew(false) },
      { id: 'tour', label: 'Take the tour', click: () => send('pj:menu', 'tour') },
      { type: 'separator' },
      { id: 'about', label: 'About PromptJar', click: () => showAbout() },
    ] },
  ]));
}

/* ---------- window ---------- */
function hardenSession(ses) {
  /* the page gets no network; the updater's own requests (main process, GitHub only) pass */
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|devtools|pjimg):/i.test(d.url) && !updater.allowsRequest(d) }));
  ses.protocol.handle('pjimg', async req => {
    let name = '';
    try { name = decodeURIComponent(new URL(req.url).pathname.replace(/^\/+/, '')); } catch (e) { return new Response('', { status: 404 }); }
    const p = siteimages.locate(IMAGES_DIR, name);
    if (!p) return new Response('', { status: 404 });
    try { return new Response(await fs.promises.readFile(p), { headers: { 'content-type': name.endsWith('.png') ? 'image/png' : 'image/jpeg', 'cache-control': 'max-age=31536000' } }); }
    catch (e) { return new Response('', { status: 404 }); }
  });
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((wc, perm) => perm === 'clipboard-sanitized-write');
}

/* the window opens where and how big it was last time, if that spot is still on a screen */
function savedBounds() {
  const b = settings.bounds;
  if (quiet.test || !b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return { width: 1280, height: 820 };
  /* use the screen the window was on (or the main one), keep the size within it, and put the window fully on it */
  const a = screen.getDisplayMatching({ x: b.x, y: b.y, width: Math.max(1, b.width), height: Math.max(1, b.height) }).workArea;
  const width = Math.min(Math.max(900, b.width), a.width), height = Math.min(Math.max(600, b.height), a.height);
  const x = Math.min(Math.max(b.x, a.x), a.x + a.width - width), y = Math.min(Math.max(b.y, a.y), a.y + a.height - height);
  return { x, y, width, height };
}
function rememberBounds() {
  if (quiet.test || !win || win.isDestroyed() || win.isMinimized()) return;
  settings.bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  saveSettings();
}
let crashes = [], afterCrash = null;
function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(), minWidth: 900, minHeight: 600, backgroundColor: windowBg(), icon: ICON, title: 'PromptJar', show: false, ...quiet.opts(),
    /* no title bar: the page runs to the top and Windows draws its three window buttons over the top-right corner.
       The app menu stays set (its shortcuts and the tests use it); its commands are on the page (Data, About, theme). */
    titleBarStyle: 'hidden', titleBarOverlay: barOverlay(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, ...quiet.web() },
  });
  const wc = win.webContents;
  win.once('ready-to-show', () => { if (!quiet.test && settings.bounds && settings.bounds.maximized) win.maximize(); quiet.show(win); });
  wc.on('did-start-loading', () => { pageReady = false; dropDialogs(); pendingImages = null; });
  wc.on('did-finish-load', () => { pageReady = true; flushQueuedDialog(); if (afterCrash) { const f = afterCrash; afterCrash = null; f(); } else showWhatsNewOnce(); });
  /* the page crashed: open it again (everything saved is on disk) and say so. Not when it was closing anyway, and not over
     and over: after three times in five minutes the window stays as it is and can simply be closed. */
  wc.on('render-process-gone', (e, d) => {
    pageReady = false; dropDialogs();
    if (closeAllowed || !win || win.isDestroyed()) return;
    if (closeTimer) { win.close(); return; }
    const now = Date.now();
    crashes = [...crashes.filter(t => now - t < 300000), now];
    console.error('PromptJar: the page stopped', d && d.reason);
    if (crashes.length > 3) return;
    afterCrash = () => pageDialog({ kind: 'warn', eyebrow: 'Sorry about that', title: 'PromptJar had to start its page again', detail: 'Something went wrong and the page stopped. Your saved library is open again. If you were typing something, check that it’s there.', buttons: [{ id: 'ok', label: 'OK', style: 'ink' }] });
    setTimeout(() => { if (win && !win.isDestroyed()) wc.reload(); }, 300);
  });
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('context-menu', (e, p) => {
    const tpl = [];
    if (p.isEditable) {
      for (const w of p.dictionarySuggestions || []) tpl.push({ label: w, click: () => wc.replaceMisspelling(w) });
      if (tpl.length) tpl.push({ type: 'separator' });
      tpl.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
    } else if (p.selectionText && p.selectionText.trim()) tpl.push({ role: 'copy' });
    if (tpl.length) Menu.buildFromTemplate(tpl).popup({ window: win });
  });
  /* let the page finish its last save before closing. A busy page (a very big library) can need a few seconds to answer;
     if it doesn't within 8 s it is stuck:
     close anyway rather than trap the window (main still waits for any save already running, see window-all-closed). */
  win.on('close', e => {
    rememberBounds();
    if (closeAllowed || wc.isCrashed() || wc.isLoading()) return;
    e.preventDefault();
    if (closeTimer) return; /* already asked */
    send('pj:flush', 'close');
    closeTimer = setTimeout(() => { closeAllowed = true; if (win && !win.isDestroyed()) win.close(); }, 8000);
  });
  /* Windows is shutting down or logging off: save right away (there may be no time to ask) */
  win.on('query-session-end', () => { shutdownAt = Date.now(); send('pj:flush', 'now'); });
  win.on('session-end', () => { shutdownAt = Date.now(); send('pj:flush', 'now'); });
  win.on('closed', () => { win = null; pageReady = false; dropDialogs(); });
  win.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); quiet.focus(win); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.promptjar.desktop');
    loadSettings(); noteVersion(); nativeTheme.themeSource = settings.theme; hardenSession(session.defaultSession);
    updater.init({ getWin: () => win, getSettings: () => settings, ask: pageDialog, progress: pct => send('pj:dialog-progress', pct), status: st => send('pj:update-status', st),
      /* remembered across the restart, so an update that didn't install can be explained */
      installing: v => { if (v) settings.installing = v; else delete settings.installing; saveSettings(); } });
    buildMenu();
    createWindow();
    const tried = settings.installing;
    const failed = !!tried && changelog.compare(tried, app.getVersion()) > 0;
    if (tried) { delete settings.installing; saveSettings(); }
    if (failed) updater.installFailed(tried); /* it offers to try again: no automatic check on top of that this time */
    else updater.scheduleAutoCheck();
  });
  /* wait for any save still running before quitting */
  app.on('window-all-closed', () => { exporting.then(() => store.idle()).then(() => { if (updater.installRequested() && Date.now() - shutdownAt > 60000) updater.install(); else app.quit(); }); });
}

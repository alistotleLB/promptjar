/* PromptJar desktop shell. The page (src/index.html) is sandboxed with no network; it reaches the disk only through
 * preload.cjs, and every request is checked here. Shell pattern taken from ShotRef. */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, protocol, clipboard, screen, nativeTheme } = require('electron');
const theme = require('./theme.cjs');
const quiet = require('./quiet.cjs'); /* test runs only: windows never come in front or take focus (see quiet.cjs) */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');
const updater = require('./updater.cjs');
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

/* pjimg://img/<name> shows a saved website picture to the page (read-only, valid names only) */
protocol.registerSchemesAsPrivileged([{ scheme: 'pjimg', privileges: { standard: true, secure: true } }]);

let win = null;
let closeAllowed = false;
let closeTimer = null;

/* ---------- small settings file (update preference) ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'promptjar-settings.json');
let settings = { autoUpdate: true, theme: 'system' };
function loadSettings() { try { const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); settings.autoUpdate = !(s && s.autoUpdate === false); settings.theme = theme.normalizeTheme(s && s.theme); if (s && s.bounds) settings.bounds = s.bounds; if (s && s.whatsNew && typeof s.whatsNew.version === 'string' && Array.isArray(s.whatsNew.notes)) settings.whatsNew = { version: s.whatsNew.version, notes: s.whatsNew.notes.map(String).slice(0, 12) }; } catch (e) { /* first run */ } }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); const tmp = settingsFile() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(settings)); fs.renameSync(tmp, settingsFile()); } catch (e) { console.error('PromptJar: settings', e); } }

function plainError(e) {
  const c = e && e.code;
  if (c === 'ENOSPC') return 'The disk is full.';
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'PromptJar isn’t allowed to write to that folder.';
  if (c === 'ENOENT') return 'That folder or file is gone.';
  return (e && e.message) || 'Unknown error.';
}
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

/* ---------- PromptJar's own dialogs (About, updates): drawn by the page in the app's style ----------
 * spec: { kind, eyebrow, title, detail, notes[], buttons[{ id, label, style }], ... }. Resolves to the chosen button id,
 * or null if the dialog was closed or replaced by a newer one. Before the page is ready, a plain Windows box is used. */
let pageReady = false, dlgSeq = 0;
const dlgWait = new Map(); /* id -> { res, ids: the button ids offered } */
function dropDialogs() { for (const [k, w] of dlgWait) { dlgWait.delete(k); w.res(null); } }
function pageDialog(spec) {
  dropDialogs(); /* a newer dialog replaces an unanswered one */
  if (!win || win.isDestroyed() || !pageReady) return nativeDialog(spec);
  const id = ++dlgSeq;
  const ids = (spec.buttons || []).map(b => b.id);
  return new Promise(res => { dlgWait.set(id, { res, ids }); send('pj:dialog', { id, ...spec }); });
}
async function nativeDialog(spec) {
  if (spec.kind === 'checking' || spec.kind === 'downloading') return null; /* progress-only: nothing to ask */
  const btns = (spec.buttons || [{ id: 'ok', label: 'OK' }]).slice().reverse(); /* Windows puts the main choice first */
  const notes = spec.notes && spec.notes.length ? '\n\nWhat’s new:\n' + spec.notes.map(n => '• ' + n).join('\n') : '';
  const o = { type: spec.kind === 'warn' ? 'warning' : 'info', title: 'PromptJar', message: spec.title || 'PromptJar', detail: (spec.kind === 'about' ? 'Version ' + spec.version + '\nYour library: ' + spec.path : (spec.detail || '')) + notes, buttons: btns.map(b => b.label), defaultId: 0, cancelId: btns.length - 1 };
  const r = win && !win.isDestroyed() ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
  return btns[r.response] ? btns[r.response].id : null;
}
ipcMain.on('pj:dialog-answer', (e, id, choice) => {
  if (!win || e.sender !== win.webContents) return;
  if (!Number.isSafeInteger(id)) return;
  const w = dlgWait.get(id); if (!w) return;
  if (choice !== null && !w.ids.includes(choice)) return;
  dlgWait.delete(id); w.res(choice);
});
function showAbout() {
  pageDialog({ kind: 'about', title: 'PromptJar', version: app.getVersion(), path: DATA_FILE, buttons: [{ id: 'check', label: 'Check for updates', style: 'ghost' }, { id: 'ok', label: 'Done', style: 'ink' }] })
    .then(r => { if (r === 'check') updater.checkNow(true); });
}
/* after an update installs, the first start shows what's new in it (once) */
function showWhatsNewOnce() {
  const w = settings.whatsNew;
  if (!w || w.version !== app.getVersion()) return;
  setTimeout(() => pageDialog({ kind: 'updated', eyebrow: 'Updated', title: 'Welcome to PromptJar ' + w.version, detail: w.notes.length ? 'Here’s what’s new in this version.' : 'You’re on the newest version.', version: w.version, notes: w.notes, buttons: [{ id: 'ok', label: 'Let’s go', style: 'orange' }] }).then(() => { if (settings.whatsNew === w) { delete settings.whatsNew; saveSettings(); } }), 900);
}
/* ---------- theme: Match Windows / Light / Dark (View > Theme, or the sidebar button) ---------- */
const windowBg = () => theme.windowBackground(settings.theme, nativeTheme.shouldUseDarkColors);
function setTheme(t) {
  settings.theme = theme.normalizeTheme(t);
  nativeTheme.themeSource = settings.theme;
  saveSettings();
  buildMenu(); /* the View > Theme tick follows */
  if (win && !win.isDestroyed()) win.setBackgroundColor(windowBg());
  send('pj:theme-changed', settings.theme);
}
/* Windows switched light/dark while on Match Windows: keep the window's own background in step */
nativeTheme.on('updated', () => { if (win && !win.isDestroyed()) win.setBackgroundColor(windowBg()); });
ipcMain.handle('pj:get-theme', () => settings.theme);
ipcMain.handle('pj:set-theme', (e, t) => { if (!win || e.sender !== win.webContents) return settings.theme; setTheme(t); return settings.theme; });

const today = () => new Date().toISOString().slice(0, 10);

/* ---------- IPC (the page is not trusted: check every input) ---------- */
/* if the file couldn't be read, nothing may be written over it this session */
let loadFailed = false;
ipcMain.handle('pj:load', async () => {
  try {
    const r = await store.loadLibrary(DATA_FILE); loadFailed = false;
    tidyImages(r.library);
    return { ...r, path: DATA_FILE };
  }
  catch (e) {
    console.error('PromptJar: load failed', e);
    loadFailed = true;
    return { library: null, readOnly: true, notice: 'PromptJar couldn’t open your prompts file (' + plainError(e) + '). It may be locked by OneDrive or antivirus. Your prompts are safe: close PromptJar and open it again in a minute.', path: DATA_FILE };
  }
});

ipcMain.handle('pj:save', async (e, library) => {
  if (loadFailed) return { ok: false, error: 'your prompts file couldn’t be opened, so PromptJar won’t write over it.' };
  try { await store.saveLibrary(DATA_FILE, library); return { ok: true }; }
  catch (err) { console.error('PromptJar: save failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.handle('pj:keep-copy', async () => {
  if (loadFailed) return { ok: false, error: 'your prompts file couldn’t be opened.' };
  try { await store.idle(); return { ok: true, name: await store.keepCopy(DATA_FILE, 'before-restore') }; }
  catch (err) { console.error('PromptJar: keep copy failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.handle('pj:export', async (e, library) => {
  try {
    const clean = store.normalizeLibrary(library);
    if (!clean) return { ok: false, error: 'Nothing to back up.' };
    const r = await dialog.showSaveDialog(win, { title: 'Back up your prompts', defaultPath: path.join(app.getPath('documents'), 'PromptJar backup ' + today() + '.json'), filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    /* a backup is complete: it carries the website pictures too (library.json itself never does) */
    const names = new Set();
    for (const s of clean.sites) { if (s.icon) names.add(s.icon); if (s.image) names.add(s.image); }
    const siteImages = await siteimages.exportImages(IMAGES_DIR, [...names]);
    await store.writeAtomic(r.filePath, JSON.stringify({ ...clean, siteImages }, null, 2));
    return { ok: true, name: path.basename(r.filePath) };
  } catch (err) { console.error('PromptJar: export failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.handle('pj:import', async () => {
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Restore from a backup', defaultPath: app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const stat = await fs.promises.stat(r.filePaths[0]);
    if (stat.size > 500 * 1024 * 1024) return { ok: false, error: 'That file is too big to be a PromptJar backup.' };
    let lib = null, raw = null;
    try { raw = JSON.parse(await fs.promises.readFile(r.filePaths[0], 'utf8')); lib = store.normalizeLibrary(raw); } catch (err) { /* not JSON */ }
    if (!lib) return { ok: false, error: 'That file isn’t a PromptJar backup. Your prompts weren’t changed.' };
    /* the pictures wait here until the page says the restore really happens */
    pendingImages = { token: Math.random().toString(36).slice(2), map: raw && raw.siteImages && typeof raw.siteImages === 'object' ? raw.siteImages : {} };
    return { ok: true, library: lib, name: path.basename(r.filePaths[0]), imagesToken: pendingImages.token };
  } catch (err) { console.error('PromptJar: import failed', err); return { ok: false, error: plainError(err) }; }
});

let pendingImages = null;
ipcMain.handle('pj:restore-images', async (e, token) => {
  if (!pendingImages || pendingImages.token !== token) return { ok: false, count: 0 };
  const map = pendingImages.map; pendingImages = null;
  try { return { ok: true, count: await siteimages.importImages(IMAGES_DIR, map) }; }
  catch (err) { console.error('PromptJar: restore pictures', err); return { ok: false, count: 0 }; }
});

/* Gits: look up a pasted link (public repos only) and open a repo in the browser. Only github.com is ever opened. */
ipcMain.handle('pj:repo-info', async (e, text) => {
  const r = repolink.parseRepoUrl(typeof text === 'string' ? text : '');
  if (!r) return { ok: false, error: 'Paste a GitHub repo link, like https://github.com/owner/repo.' };
  const res = await github.fetchRepo(r.owner, r.repo).catch(() => ({ ok: false, error: 'Couldn’t reach GitHub.' }));
  return { ...res, owner: r.owner, repo: r.repo };
});
ipcMain.on('pj:open-repo', (e, owner, repo) => { if (repolink.validName(owner, repo)) shell.openExternal(repolink.repoUrl(owner, repo)); });

/* Websites: look up a pasted link (title, description, icon, preview picture), read a copied link, open a site */
ipcMain.handle('pj:site-info', async (e, text) => {
  const url = sitelink.normalizeSiteUrl(typeof text === 'string' ? text : '');
  if (!url) return { ok: false, error: 'That doesn’t look like a web link yet.' };
  try {
    const r = await siteinfo.fetchSiteInfo(url);
    if (!r.ok) return { ok: false, error: r.error, url };
    const i = r.info;
    /* pictures get 8 s in all, so Save never waits long on a slow picture server (a late file is tidied away later) */
    const [icon, image] = await Promise.all([
      siteinfo.withDeadline(siteimages.saveFirstIcon(IMAGES_DIR, i.iconUrls), 8000, ''),
      siteinfo.withDeadline(siteimages.saveImage(IMAGES_DIR, i.imageUrl, 'image'), 8000, ''),
    ]);
    /* the saved link stays the one Ali gave (a redirect may be a login page) */
    return { ok: true, url, info: { title: i.title, description: i.description, icon, image, empty: !!i.empty } };
  } catch (err) { console.error('PromptJar: site lookup', err); return { ok: false, error: 'Couldn’t look that site up. You can type the title yourself.', url }; }
});
ipcMain.handle('pj:clipboard-link', async () => {
  const t = String(await clipboard.readText() || '').trim(); /* Electron 45: readText may return a promise */
  if (!t || t.length > 2000 || /\s/.test(t) || !/^(https?:\/\/|www\.)/i.test(t)) return null;
  return sitelink.normalizeSiteUrl(t);
});
ipcMain.on('pj:open-site', (e, url) => { const u = sitelink.normalizeSiteUrl(url); if (u) shell.openExternal(u); });

/* Import bookmarks: list Chrome/Edge profiles, then one profile's folders (read-only) */
ipcMain.handle('pj:bookmark-profiles', () => { try { return bookmarks.findProfiles().map(p => ({ id: p.id, label: p.label })); } catch (e) { return []; } });
ipcMain.handle('pj:bookmark-folders', (e, id) => {
  const p = bookmarks.findProfiles().find(x => x.id === id); /* only a profile we listed ourselves */
  return p ? bookmarks.readFolders(p.file) : [];
});

/* start-up tidy of pictures, after the library is read */
let tidied = false;
function tidyImages(lib) {
  if (tidied || !lib) return; tidied = true;
  const used = new Set();
  for (const s of lib.sites || []) { if (s.icon) used.add(s.icon); if (s.image) used.add(s.image); }
  siteimages.cleanup(IMAGES_DIR, used).catch(err => console.error('PromptJar: picture tidy', err));
}

ipcMain.on('pj:show-folder', () => { shell.openPath(DATA_DIR); });
ipcMain.on('pj:close-ok', () => { clearTimeout(closeTimer); closeAllowed = true; if (win && !win.isDestroyed()) win.close(); });
ipcMain.on('pj:close-cancel', () => { clearTimeout(closeTimer); closeTimer = null; });
/* the page heard the close request and is saving: don't force-close while it works */
ipcMain.on('pj:flush-ack', () => { clearTimeout(closeTimer); closeTimer = null; });
ipcMain.on('pj:version-sync', e => { e.returnValue = app.getVersion(); });
/* right-click menu for a card or jar: the page sends plain labels and ids, main shows a native menu and answers with the id picked */
function menuItems(list, depth) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 300).map(i => {
    if (!i || typeof i !== 'object') return null;
    if (i.type === 'separator') return { type: 'separator' };
    const label = String(i.label || '').slice(0, 100);
    if (Array.isArray(i.submenu) && depth < 1) return { label, submenu: menuItems(i.submenu, depth + 1) };
    return { label, id: String(i.id || '').slice(0, 100), enabled: i.enabled !== false };
  }).filter(Boolean);
}
ipcMain.handle('pj:item-menu', (e, items) => new Promise(res => {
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
      { label: 'Restore from a backup…', click: () => send('pj:menu', 'restore') },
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
      { label: 'Check for updates automatically', type: 'checkbox', checked: settings.autoUpdate, click: i => { settings.autoUpdate = i.checked; saveSettings(); } },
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
  if (quiet.on || !b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return { width: 1280, height: 820 };
  /* use the screen the window was on (or the main one), keep the size within it, and put the window fully on it */
  const a = screen.getDisplayMatching({ x: b.x, y: b.y, width: Math.max(1, b.width), height: Math.max(1, b.height) }).workArea;
  const width = Math.min(Math.max(900, b.width), a.width), height = Math.min(Math.max(600, b.height), a.height);
  const x = Math.min(Math.max(b.x, a.x), a.x + a.width - width), y = Math.min(Math.max(b.y, a.y), a.y + a.height - height);
  return { x, y, width, height };
}
function rememberBounds() {
  if (quiet.on || !win || win.isDestroyed() || win.isMinimized()) return;
  settings.bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  saveSettings();
}
function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(), minWidth: 900, minHeight: 600, backgroundColor: windowBg(), icon: ICON, title: 'PromptJar', show: false, ...quiet.opts(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  const wc = win.webContents;
  win.once('ready-to-show', () => { if (!quiet.on && settings.bounds && settings.bounds.maximized) win.maximize(); quiet.show(win); });
  wc.on('did-start-loading', () => { pageReady = false; dropDialogs(); });
  wc.on('did-finish-load', () => { pageReady = true; showWhatsNewOnce(); });
  wc.on('render-process-gone', () => { pageReady = false; dropDialogs(); });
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
  /* let the page finish its last save before closing. If the page doesn't answer within 2 s it is stuck:
     close anyway rather than trap the window (main still waits for any save already running, see window-all-closed). */
  win.on('close', e => {
    rememberBounds();
    if (closeAllowed || wc.isCrashed() || wc.isLoading()) return;
    e.preventDefault();
    if (closeTimer) return; /* already asked */
    send('pj:flush', 'close');
    closeTimer = setTimeout(() => { closeAllowed = true; if (win && !win.isDestroyed()) win.close(); }, 2000);
  });
  /* Windows is shutting down or logging off: save right away (there may be no time to ask) */
  win.on('query-session-end', () => send('pj:flush', 'now'));
  win.on('session-end', () => send('pj:flush', 'now'));
  win.on('closed', () => { win = null; pageReady = false; dropDialogs(); });
  win.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); quiet.focus(win); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.promptjar.desktop');
    loadSettings(); nativeTheme.themeSource = settings.theme; hardenSession(session.defaultSession);
    updater.init({ getWin: () => win, getSettings: () => settings, ask: pageDialog, progress: pct => send('pj:dialog-progress', pct), rememberNotes: r => { settings.whatsNew = { version: r.version, notes: r.notes }; saveSettings(); } });
    buildMenu();
    createWindow();
    updater.scheduleAutoCheck();
  });
  /* wait for any save still running before quitting */
  app.on('window-all-closed', () => { store.idle().then(() => { if (updater.installRequested()) updater.install(); else app.quit(); }); });
}

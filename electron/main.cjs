/* PromptJar desktop shell. The page (src/index.html) is sandboxed with no network; it reaches the disk only through
 * preload.cjs, and every request is checked here. Shell pattern taken from ShotRef. */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');
const updater = require('./updater.cjs');

const PAGE = path.join(__dirname, '..', 'src', 'index.html');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const DATA_DIR = process.env.PROMPTJAR_DATA_DIR || path.join(app.getPath('documents'), 'PromptJar');
const DATA_FILE = path.join(DATA_DIR, 'library.json');

let win = null;
let closeAllowed = false;

/* ---------- small settings file (update preference) ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'promptjar-settings.json');
let settings = { autoUpdate: true };
function loadSettings() { try { const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); settings.autoUpdate = !(s && s.autoUpdate === false); } catch (e) { /* first run */ } }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch (e) { console.error('PromptJar: settings', e); } }

function plainError(e) {
  const c = e && e.code;
  if (c === 'ENOSPC') return 'The disk is full.';
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'PromptJar isn’t allowed to write to that folder.';
  if (c === 'ENOENT') return 'That folder or file is gone.';
  return (e && e.message) || 'Unknown error.';
}
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- IPC (the page is not trusted: check every input) ---------- */
ipcMain.handle('pj:load', async () => {
  try { const r = await store.loadLibrary(DATA_FILE); return { ...r, path: DATA_FILE }; }
  catch (e) { console.error('PromptJar: load failed', e); return { library: store.defaultLibrary(), notice: 'PromptJar couldn’t open your prompts file (' + plainError(e) + '). Changes may not save.', path: DATA_FILE }; }
});

ipcMain.handle('pj:save', async (e, library) => {
  try { await store.saveLibrary(DATA_FILE, library); return { ok: true }; }
  catch (err) { console.error('PromptJar: save failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.handle('pj:export', async (e, library) => {
  try {
    const clean = store.normalizeLibrary(library);
    if (!clean) return { ok: false, error: 'Nothing to back up.' };
    const r = await dialog.showSaveDialog(win, { title: 'Back up your prompts', defaultPath: path.join(app.getPath('documents'), 'PromptJar backup ' + today() + '.json'), filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await store.writeAtomic(r.filePath, JSON.stringify(clean, null, 2));
    return { ok: true, name: path.basename(r.filePath) };
  } catch (err) { console.error('PromptJar: export failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.handle('pj:import', async () => {
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Restore from a backup', defaultPath: app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'PromptJar backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const stat = await fs.promises.stat(r.filePaths[0]);
    if (stat.size > 50 * 1024 * 1024) return { ok: false, error: 'That file is too big to be a PromptJar backup.' };
    let lib = null;
    try { lib = store.normalizeLibrary(JSON.parse(await fs.promises.readFile(r.filePaths[0], 'utf8'))); } catch (err) { /* not JSON */ }
    if (!lib) return { ok: false, error: 'That file isn’t a PromptJar backup. Your prompts weren’t changed.' };
    return { ok: true, library: lib, name: path.basename(r.filePaths[0]) };
  } catch (err) { console.error('PromptJar: import failed', err); return { ok: false, error: plainError(err) }; }
});

ipcMain.on('pj:show-folder', () => { shell.openPath(DATA_DIR); });
ipcMain.on('pj:close-ok', () => { closeAllowed = true; if (win && !win.isDestroyed()) win.close(); });
ipcMain.on('pj:version-sync', e => { e.returnValue = app.getVersion(); });

/* ---------- menu ---------- */
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Add a prompt', accelerator: 'CmdOrCtrl+N', click: () => send('pj:menu', 'add') },
      { type: 'separator' },
      { label: 'Back up your prompts…', click: () => send('pj:menu', 'backup') },
      { label: 'Restore from a backup…', click: () => send('pj:menu', 'restore') },
      { label: 'Show the prompts folder', click: () => shell.openPath(DATA_DIR) },
      { type: 'separator' },
      { label: 'Exit', click: () => { if (win && !win.isDestroyed()) win.close(); else app.quit(); } },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { label: 'Check for updates…', click: () => updater.checkNow(true) },
      { label: 'Check for updates automatically', type: 'checkbox', checked: settings.autoUpdate, click: i => { settings.autoUpdate = i.checked; saveSettings(); } },
      { type: 'separator' },
      { label: 'About PromptJar', click: () => dialog.showMessageBox(win, { type: 'info', title: 'About PromptJar', message: 'PromptJar ' + app.getVersion(), detail: 'Your prompts are saved on this computer in:\n' + DATA_FILE + '\n\nPromptJar doesn’t send your prompts anywhere.', buttons: ['OK'] }) },
    ] },
  ]));
}

/* ---------- window ---------- */
function hardenSession(ses) {
  /* the page gets no network; the updater's own requests (main process, GitHub only) pass */
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|devtools):/i.test(d.url) && !updater.allowsRequest(d) }));
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((wc, perm) => perm === 'clipboard-sanitized-write');
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, backgroundColor: '#FFF6EE', icon: ICON, title: 'PromptJar', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  const wc = win.webContents;
  win.once('ready-to-show', () => win.show());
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
  /* let the page finish its last save before closing; never trap the window if the page is stuck */
  win.on('close', e => {
    if (closeAllowed || wc.isCrashed() || wc.isLoading()) return;
    e.preventDefault();
    send('pj:flush');
    setTimeout(() => { closeAllowed = true; if (win && !win.isDestroyed()) win.close(); }, 2000).unref();
  });
  win.on('closed', () => { win = null; });
  win.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.promptjar.desktop');
    loadSettings(); hardenSession(session.defaultSession);
    updater.init({ getWin: () => win, getSettings: () => settings });
    buildMenu();
    createWindow();
    updater.scheduleAutoCheck();
  });
  app.on('window-all-closed', () => { if (updater.installRequested()) updater.install(); else app.quit(); });
}

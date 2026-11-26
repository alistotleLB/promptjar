/* PromptJar updates, adapted from ShotRef's updater. Checks the GitHub releases of alistotleLB/promptjar
 * (package.json "build.publish"). While that repo is private, installed copies can't see it: the automatic check then
 * fails silently, and "Check for updates…" says it couldn't reach the update page.
 * Flow: check -> "update available" -> download (taskbar progress) -> "restart now" or "install when I close".
 * The portable .exe can't replace itself, so it only offers the download page. */
const { app, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const RELEASES_PAGE = 'https://github.com/alistotleLB/promptjar/releases/latest';
const PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
const AUTO_DELAY_MS = 8000;

let ctx = null;
let busy = false;
let installOnClose = false;
let ready = null;

const available = () => app.isPackaged;
const box = o => { const w = ctx && ctx.getWin(); return w && !w.isDestroyed() ? dialog.showMessageBox(w, o) : dialog.showMessageBox(o); };
const setProgress = v => { const w = ctx && ctx.getWin(); if (w && !w.isDestroyed()) w.setProgressBar(v); };

/* the page session blocks all network; let through only the main process's own requests to GitHub */
function allowsRequest(d) {
  if (d.webContentsId) return false;
  return /^https:\/\/([\w-]+\.)*(github\.com|githubusercontent\.com)\//i.test(d.url);
}

function init(c) {
  ctx = c;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info() {}, warn: console.warn, error: console.error, debug() {} };
  autoUpdater.on('download-progress', p => setProgress(Math.max(0, Math.min(1, (p.percent || 0) / 100))));
}

function plainReason(e) {
  const m = String((e && e.message) || e || '');
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR/i.test(m)) return 'PromptJar couldn’t reach GitHub. Check your internet connection and try again.';
  if (/404|latest\.yml|Cannot find|authentication|private/i.test(m)) return 'There’s no published update to check yet.';
  return 'Something went wrong while checking (' + m.split('\n')[0].slice(0, 160) + ').';
}

async function checkNow(manual) {
  if (busy) { if (manual) await box({ type: 'info', message: 'PromptJar is already checking for updates.', buttons: ['OK'] }); return; }
  if (!available()) { if (manual) await box({ type: 'info', title: 'Check for updates', message: 'Updates work in the installed PromptJar.', detail: 'This copy is running from source.', buttons: ['OK'] }); return; }
  if (ready) { await offerRestart(ready); return; }
  busy = true;
  let info = null;
  try { const r = await autoUpdater.checkForUpdates(); info = r && r.isUpdateAvailable ? r.updateInfo : null; }
  catch (e) {
    busy = false;
    if (manual) await box({ type: 'warning', title: 'Check for updates', message: 'Couldn’t check for updates.', detail: plainReason(e), buttons: ['OK'] });
    return;
  }
  busy = false;
  if (!info) { if (manual) await box({ type: 'info', title: 'Check for updates', message: 'PromptJar is up to date.', detail: 'You have version ' + app.getVersion() + ', the latest.', buttons: ['OK'] }); return; }
  await offerUpdate(info);
}

async function offerUpdate(info) {
  const head = 'PromptJar ' + info.version + ' is available. You have ' + app.getVersion() + '.';
  if (PORTABLE) {
    const r = await box({ type: 'info', title: 'Update available', message: head, detail: 'The portable version can’t update itself. Open the download page to get the new one.', buttons: ['Open download page', 'Later'], defaultId: 0, cancelId: 1 });
    if (r.response === 0) shell.openExternal(RELEASES_PAGE);
    return;
  }
  const r = await box({ type: 'info', title: 'Update available', message: head, detail: 'Download it now? Your prompts aren’t touched.', buttons: ['Download update', 'Later'], defaultId: 0, cancelId: 1 });
  if (r.response !== 0) return;
  busy = true;
  try { await autoUpdater.downloadUpdate(); }
  catch (e) { busy = false; setProgress(-1); await box({ type: 'warning', title: 'Update', message: 'The update didn’t download.', detail: plainReason(e), buttons: ['OK'] }); return; }
  busy = false; setProgress(-1);
  ready = info.version;
  await offerRestart(info.version);
}

async function offerRestart(version) {
  const r = await box({ type: 'info', title: 'Update ready', message: 'PromptJar ' + version + ' is ready to install.', detail: 'Or choose Later: it installs the next time you close PromptJar.', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1 });
  autoUpdater.autoInstallOnAppQuit = true;
  if (r.response === 0) { installOnClose = true; const w = ctx.getWin(); if (w && !w.isDestroyed()) w.close(); else install(); }
}

const installRequested = () => installOnClose && !!ready;
function install() { autoUpdater.quitAndInstall(true, true); }

function scheduleAutoCheck() {
  if (!available() || !ctx.getSettings().autoUpdate) return;
  setTimeout(() => { if (ctx.getSettings().autoUpdate) checkNow(false).catch(() => {}); }, AUTO_DELAY_MS).unref();
}

module.exports = { init, checkNow, scheduleAutoCheck, allowsRequest, installRequested, install };

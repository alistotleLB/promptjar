/* PromptJar updates, adapted from ShotRef's updater. Checks the GitHub releases of alistotleLB/promptjar
 * (package.json "build.publish"). While that repo is private, installed copies can't see it: the automatic check then
 * fails silently, and "Check for updates…" says it couldn't reach the update page.
 * Flow: check -> "update available" + What's new -> download (progress in the dialog and the taskbar)
 * -> "restart now" or "install when I close". The portable .exe can't replace itself, so it only offers the download page.
 * Every message is shown by the page in PromptJar's own style (ctx.ask), not as a Windows message box.
 * Tests: PROMPTJAR_TEST_UPDATE (source runs only, never in the installed app) fakes GitHub's answer, see fakeUpdater(). */
const { app, shell } = require('electron');
const { whatsNew } = require('./releasenotes.cjs');

const RELEASES_PAGE = 'https://github.com/alistotleLB/promptjar/releases/latest';
const PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
const AUTO_DELAY_MS = 8000;

let ctx = null;
let busy = false;
let installOnClose = false;
let ready = null;      /* { version, notes } once downloaded */
let updater = null;

const fake = !app.isPackaged && process.env.PROMPTJAR_TEST_UPDATE ? (() => { try { return JSON.parse(process.env.PROMPTJAR_TEST_UPDATE); } catch (e) { return null; } })() : null;
const available = () => app.isPackaged || !!fake;
const ask = spec => ctx.ask(spec);
const setProgress = v => { const w = ctx && ctx.getWin(); if (w && !w.isDestroyed()) w.setProgressBar(v); };

/* the page session blocks all network; let through only the main process's own requests to GitHub */
function allowsRequest(d) {
  if (d.webContentsId) return false;
  return /^https:\/\/([\w-]+\.)*(github\.com|githubusercontent\.com)\//i.test(d.url);
}

/* test stand-in for electron-updater: { version, notes, fail, downloadFail } */
function fakeUpdater() {
  const listeners = {};
  return {
    on: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    async checkForUpdates() {
      await new Promise(r => setTimeout(r, 400));
      if (fake.fail) throw new Error(fake.fail);
      const up = !!fake.version && fake.version !== app.getVersion();
      return { isUpdateAvailable: up, updateInfo: up ? { version: fake.version, releaseNotes: fake.notes || null, releaseDate: fake.date } : null };
    },
    async downloadUpdate() {
      for (const p of [10, 35, 60, 85, 100]) { await new Promise(r => setTimeout(r, 150)); (listeners['download-progress'] || []).forEach(f => f({ percent: p })); }
      if (fake.downloadFail) throw new Error(fake.downloadFail);
    },
    quitAndInstall() { app.quit(); },
  };
}

function init(c) {
  ctx = c;
  if (fake) updater = fakeUpdater();
  else {
    updater = require('electron-updater').autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.logger = { info() {}, warn: console.warn, error: console.error, debug() {} };
  }
  updater.on('download-progress', p => {
    const v = Math.max(0, Math.min(1, (p.percent || 0) / 100));
    setProgress(v); if (ctx.progress) ctx.progress(Math.round(v * 100));
  });
}

function plainReason(e) {
  const m = String((e && e.message) || e || '');
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR/i.test(m)) return 'PromptJar couldn’t reach GitHub. Check your internet connection and try again.';
  if (/404|latest\.yml|Cannot find|authentication|private/i.test(m)) return 'There’s no published update to check yet.';
  return 'Something went wrong while checking (' + m.split('\n')[0].slice(0, 160) + ').';
}

const OK = [{ id: 'ok', label: 'OK', style: 'ink' }];

async function checkNow(manual) {
  if (busy) { if (manual) await ask({ kind: 'info', eyebrow: 'Updates', title: 'Already checking', detail: 'PromptJar is already looking for an update. Try again in a moment.', buttons: OK }); return; }
  if (!available()) { if (manual) await ask({ kind: 'info', eyebrow: 'Updates', title: 'Updates work in the installed app', detail: 'This copy of PromptJar is running from its source files, so it can’t update itself.', buttons: OK }); return; }
  if (ready) { await offerRestart(ready); return; }
  busy = true;
  if (manual) ask({ kind: 'checking', eyebrow: 'Updates', title: 'Looking for updates…', detail: 'Checking GitHub for a newer PromptJar.', buttons: [{ id: 'hide', label: 'Hide', style: 'ghost' }] });
  let info = null;
  try { const r = await updater.checkForUpdates(); info = r && r.isUpdateAvailable ? r.updateInfo : null; }
  catch (e) {
    busy = false;
    if (manual) await ask({ kind: 'warn', eyebrow: 'Updates', title: 'Couldn’t check for updates', detail: plainReason(e), buttons: OK });
    return;
  }
  busy = false;
  if (!info) { if (manual) await ask({ kind: 'ok', eyebrow: 'Updates', title: 'You’re up to date', detail: 'You have PromptJar ' + app.getVersion() + ', the newest version.', buttons: OK }); return; }
  await offerUpdate(info);
}

async function offerUpdate(info) {
  const notes = whatsNew(info.releaseNotes);
  const base = { kind: 'update', eyebrow: 'Update available', title: 'PromptJar ' + info.version + ' is here', version: info.version, current: app.getVersion(), notes };
  if (PORTABLE) {
    const r = await ask({ ...base, detail: 'You have ' + app.getVersion() + '. This portable copy can’t update itself: download the new one from the release page.', buttons: [{ id: 'later', label: 'Later', style: 'ghost' }, { id: 'page', label: 'Open download page', style: 'orange' }] });
    if (r === 'page') shell.openExternal(RELEASES_PAGE);
    return;
  }
  const r = await ask({ ...base, detail: 'You have ' + app.getVersion() + '. The update downloads in the background, and your prompts, gits and websites aren’t touched.', buttons: [{ id: 'later', label: 'Later', style: 'ghost' }, { id: 'download', label: 'Download update', style: 'orange' }] });
  if (r !== 'download') return;
  busy = true;
  if (!fake) updater.autoInstallOnAppQuit = true; /* Later = install when PromptJar closes */
  ask({ kind: 'downloading', eyebrow: 'Updating', title: 'Downloading ' + info.version + '…', detail: 'You can keep working. PromptJar tells you when it’s ready.', progress: 0, buttons: [{ id: 'hide', label: 'Keep working', style: 'ghost' }] });
  try { await updater.downloadUpdate(); }
  catch (e) { busy = false; setProgress(-1); await ask({ kind: 'warn', eyebrow: 'Updating', title: 'The update didn’t download', detail: plainReason(e), buttons: OK }); return; }
  busy = false; setProgress(-1);
  ready = { version: info.version, notes };
  if (ctx.rememberNotes) ctx.rememberNotes(ready);
  await offerRestart(ready);
}

async function offerRestart(r0) {
  const r = await ask({ kind: 'ready', eyebrow: 'Update ready', title: 'PromptJar ' + r0.version + ' is ready', detail: 'Restart now to switch, or choose Later: it installs the next time you close PromptJar.', buttons: [{ id: 'later', label: 'Later', style: 'ghost' }, { id: 'restart', label: 'Restart now', style: 'orange' }] });
  if (!fake) updater.autoInstallOnAppQuit = true;
  if (r === 'restart') { installOnClose = true; const w = ctx.getWin(); if (w && !w.isDestroyed()) w.close(); else install(); }
}

const installRequested = () => installOnClose && !!ready;
function install() { updater.quitAndInstall(true, true); }

function scheduleAutoCheck() {
  if (!available() || !ctx.getSettings().autoUpdate) return;
  setTimeout(() => { if (ctx.getSettings().autoUpdate) checkNow(false).catch(() => {}); }, fake && fake.autoDelay ? fake.autoDelay : AUTO_DELAY_MS).unref();
}

module.exports = { init, checkNow, scheduleAutoCheck, allowsRequest, installRequested, install };

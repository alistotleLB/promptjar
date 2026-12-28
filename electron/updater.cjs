/* PromptJar updates, adapted from ShotRef's updater. Checks the GitHub releases of alistotleLB/promptjar
 * (package.json "build.publish", a public repo). If no release can be found, "Check for updates…" says there's no
 * published update yet; the automatic check stays silent.
 * Flow: check (on start, and Help > Check for updates / About) -> the update downloads in the background (progress in
 * About, the taskbar, and a window when asked by hand) -> "Restart to update" / "See what's new" / Later (Later installs
 * it the next time PromptJar closes). The portable .exe can't replace itself, so it offers to download the new one.
 * getStatus() feeds the update line in About; every change is also pushed through ctx.status.
 * Every message is shown by the page in PromptJar's own style (ctx.ask), never as a Windows message box.
 * Tests: PROMPTJAR_TEST_UPDATE (source runs only, never in the installed app) fakes GitHub's answer, see fakeUpdater(). */
const fs = require('fs');
const { app, shell, net } = require('electron');
const { whatsNew } = require('./releasenotes.cjs');
const changelog = require('./changelog.cjs');

const RELEASES_PAGE = 'https://github.com/alistotleLB/promptjar/releases/latest';
const PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
const AUTO_DELAY_MS = 8000;

let ctx = null;
let busy = false;
let reopen = false;    /* Restart to update was chosen: open PromptJar again after installing */
let watched = false;   /* its download window was opened by hand, so a failure must be told */
let found = null;      /* { version, news, reading, read } while it downloads, see withNews() */
let ready = null;      /* the same once downloaded */
let updater = null;

const fake = !app.isPackaged && process.env.PROMPTJAR_TEST_UPDATE ? (() => { try { return JSON.parse(process.env.PROMPTJAR_TEST_UPDATE); } catch (e) { return null; } })() : null;
const available = () => app.isPackaged || !!fake;
const ask = spec => ctx.ask(spec);
const openPage = url => { Promise.resolve(shell.openExternal(url)).catch(e => console.error('PromptJar: open', e && e.message)); };
const setProgress = v => { const w = ctx && ctx.getWin(); if (w && !w.isDestroyed()) w.setProgressBar(v); };

/* what About shows: { state: 'source' | 'portable' | 'idle' | 'checking' | 'uptodate' | 'downloading' | 'ready' | 'error', version?, percent? } */
let status = null;
const baseStatus = () => ({ state: !available() ? 'source' : PORTABLE ? 'portable' : 'idle' });
function setStatus(s) { status = s; if (ctx && ctx.status) ctx.status(status); }
const getStatus = () => status || baseStatus();

/* the page session blocks all network; let through only the main process's own requests to GitHub */
function allowsRequest(d) {
  if (d.webContentsId) return false;
  return /^https:\/\/([\w-]+\.)*(github\.com|githubusercontent\.com)\//i.test(d.url);
}

/* What's new before updating: everything since this version, from the new version's own CHANGELOG.md on GitHub. Until that
 * is read (`reading` settles, 8 s at most), and when it can't be, news holds the newest version's release notes. */
function withNews(info) {
  const up = { version: info.version, news: changelog.newsFromLines(whatsNew(info.releaseNotes), info.version) };
  up.reading = changelog.fetchNews(fake ? fakeFetch : (url, o) => net.fetch(url, o), app.getVersion(), info.version).then(n => { if (n) up.news = n; up.read = true; });
  return up;
}
/* tests never go online: { changelog: the text of the new version's CHANGELOG.md (left out = can't be read), changelogDelay } */
async function fakeFetch() {
  await new Promise(r => setTimeout(r, fake.changelogDelay || 0));
  return { ok: typeof fake.changelog === 'string', text: async () => fake.changelog };
}

/* test stand-in for electron-updater: { version, notes, fail, downloadFail, autoDelay, installLog: a file that gets one line per install asked for,
 * stuck: the installer doesn't start, so nothing quits the app } */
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
    quitAndInstall(...args) { if (fake.installLog) require('fs').appendFileSync(fake.installLog, JSON.stringify(args) + '\n'); if (!fake.stuck) app.quit(); },
  };
}

function init(c) {
  ctx = c;
  if (fake) updater = fakeUpdater();
  else {
    updater = require('electron-updater').autoUpdater;
    updater.autoDownload = false; /* PromptJar starts the download itself, see download() */
    /* Always off: electron-updater arms its own install-on-quit only at the moment a download finishes, and only if this
       is on by then, so turning it on afterwards does nothing. PromptJar installs from window-all-closed instead (install()). */
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.logger = { info() {}, warn: console.warn, error: console.error, debug() {} };
  }
  if (!fake) {
    updater.on('error', () => { if (installing) reopenLater(); }); /* the installer couldn't be started after all */
    /* the installer disappeared at the very last moment: electron-updater would try to open it once more and quit without a
       word. PromptJar opens again instead, and explains. (No rights or a locked file is different: electron-updater tries
       again with "elevate", which must not find PromptJar open.) */
    const spawnLog = updater.spawnLog;
    if (spawnLog) updater.spawnLog = (...args) => spawnLog.apply(updater, args).catch(e => { if (!installing || !e || e.code !== 'ENOENT') throw e; console.error('PromptJar: the installer is gone'); reopenLater(); return false; });
  }
  updater.on('download-progress', p => {
    const v = Math.max(0, Math.min(1, (p.percent || 0) / 100));
    setProgress(v); if (ctx.progress) ctx.progress(Math.round(v * 100));
    if (found) setStatus({ state: 'downloading', version: found.version, percent: Math.round(v * 100) });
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
  if (busy) {
    if (!manual) return;
    if (found) showDownloading();
    else await ask({ kind: 'info', eyebrow: 'Updates', title: 'Already checking', detail: 'PromptJar is already looking for an update. Try again in a moment.', buttons: OK });
    return;
  }
  if (!available()) { if (manual) await ask({ kind: 'info', eyebrow: 'Updates', title: 'Updates work in the installed app', detail: 'This copy of PromptJar is running from its source files, so it can’t update itself.', buttons: OK }); return; }
  if (ready) { if (manual) await offerRestart(ready); return; } /* already offered: the automatic check never asks twice */
  busy = true;
  setStatus({ state: 'checking' });
  if (manual) ask({ kind: 'checking', eyebrow: 'Updates', title: 'Looking for updates…', detail: 'Checking GitHub for a newer PromptJar.', buttons: [{ id: 'hide', label: 'Hide', style: 'ghost' }] });
  let info = null;
  try { const r = await updater.checkForUpdates(); info = r && r.isUpdateAvailable ? r.updateInfo : null; }
  catch (e) {
    busy = false;
    setStatus({ state: 'error' });
    if (manual) await ask({ kind: 'warn', eyebrow: 'Updates', title: 'Couldn’t check for updates', detail: plainReason(e), buttons: OK });
    return;
  }
  if (!info) {
    busy = false;
    setStatus({ state: 'uptodate' });
    if (manual) await ask({ kind: 'ok', eyebrow: 'Updates', title: 'You’re up to date', detail: 'You have PromptJar ' + app.getVersion() + ', the newest version.', buttons: OK });
    return;
  }
  const up = withNews(info);
  if (PORTABLE) { await up.reading; busy = false; setStatus({ state: 'portable', version: up.version }); await offerPortable(up.version, up.news); return; }
  await download(up, manual);
}

/* the new portable .exe itself (same name as package.json "portable.artifactName", release tag vX.Y.Z) */
const portableFile = v => 'https://github.com/alistotleLB/promptjar/releases/download/v' + v + '/PromptJar-' + v + '-portable.exe';
/* the portable .exe can't replace itself: one click downloads the new one (the release page is there too) */
async function offerPortable(version, news) {
  const direct = /^\d+\.\d+\.\d+$/.test(String(version)); /* a plain version number, or only the release page is offered */
  const r = await ask({ kind: 'update', eyebrow: 'Update available', title: 'PromptJar ' + version + ' is here', version, current: app.getVersion(), news,
    detail: 'You have ' + app.getVersion() + '. This portable copy doesn’t update itself: download the new one and use it instead of this one.',
    buttons: [{ id: 'later', label: 'Later', style: 'ghost' }, ...(direct ? [{ id: 'page', label: 'Release page', style: 'ghost' }, { id: 'download', label: 'Download ' + version, style: 'orange' }] : [{ id: 'page', label: 'Open download page', style: 'orange' }])] });
  if (r === 'download') openPage(portableFile(version));
  else if (r === 'page') openPage(RELEASES_PAGE);
}

function showDownloading() {
  watched = true;
  ask({ kind: 'downloading', eyebrow: 'Updating', title: 'Downloading ' + found.version + '…', detail: 'You can keep working. PromptJar tells you when it’s ready.', progress: (status && status.percent) || 0, buttons: [{ id: 'hide', label: 'Keep working', style: 'ghost' }] });
}

/* an update was found: it downloads in the background, then PromptJar offers to restart */
async function download(info, manual) {
  busy = true; found = info; watched = false;
  setStatus({ state: 'downloading', version: info.version, percent: 0 });
  if (manual) showDownloading();
  try { await updater.downloadUpdate(); }
  catch (e) {
    busy = false; found = null; setProgress(-1);
    setStatus({ state: 'error', version: info.version }); /* with a version: found, but not downloaded */
    if (watched) await ask({ kind: 'warn', eyebrow: 'Update failed', title: 'The update didn’t download', detail: plainReason(e), buttons: OK });
    return;
  }
  busy = false; found = null; setProgress(-1);
  ready = info; /* from here on it installs when PromptJar closes, or now with Restart to update */
  setStatus({ state: 'ready', version: info.version });
  await offerRestart(ready);
}

/* "Restart to update", with "See what's new" next to it (everything since this version, or a link to GitHub if nothing could be read) */
async function offerRestart(r0) {
  for (;;) {
    let choice = await ask({ kind: 'ready', eyebrow: 'Update ready', title: 'PromptJar ' + r0.version + ' is ready', detail: 'Restart to switch now, or choose Later: it installs the next time you close PromptJar.',
      buttons: [{ id: 'later', label: 'Later', style: 'ghost' }, { id: 'news', label: 'See what’s new', style: 'ghost' }, { id: 'restart', label: 'Restart to update', style: 'orange' }] });
    if (choice === 'news') {
      if (!r0.read) { /* GitHub hasn't answered yet: say so. Closing this, or another window taking its place, ends it here. */
        const got = await Promise.race([r0.reading.then(() => 'read'), ask({ kind: 'checking', eyebrow: 'Update ready', title: 'Getting what’s new…', detail: 'Reading the list of changes from GitHub.', buttons: [{ id: 'back', label: 'Back', style: 'ghost' }] })]);
        if (got === 'back') continue;
        if (got !== 'read') return;
      }
      const none = changelog.isEmpty(r0.news);
      choice = await ask({ kind: 'update', eyebrow: 'Update ready', title: 'PromptJar ' + r0.version, version: r0.version, current: app.getVersion(), news: r0.news,
        buttons: [{ id: none ? 'github' : 'back', label: none ? 'See it on GitHub' : 'Back', style: 'ghost' }, { id: 'later', label: 'Later', style: 'ghost' }, { id: 'restart', label: 'Restart to update', style: 'orange' }] });
      if (choice === 'github') { openPage(RELEASES_PAGE); continue; }
      if (choice === 'back') continue;
    }
    if (choice === 'restart') restart();
    return;
  }
}
function restart() {
  if (!ready) return;
  reopen = true;
  const w = ctx.getWin(); if (w && !w.isDestroyed()) w.close(); else install();
}
/* the window stayed open after all (unsaved changes): a later ordinary close installs without opening PromptJar again */
function closeCancelled() { reopen = false; }

/* the installer didn't start: after Restart to update, PromptJar opens again once it has quit (and then says what happened) */
let installing = false, reopening = false;
function reopenLater() {
  if (!reopen || reopening) return;
  reopening = true;
  if (!fake) app.relaunch(); else if (fake.installLog) fs.appendFileSync(fake.installLog, '"relaunch"\n');
}
/* called from window-all-closed */
const installRequested = () => !!ready;
function install() {
  ctx.installing(ready.version); /* cleared at the next start; still the old version then means it didn't install, see installFailed() */
  /* quitAndInstall doesn't quit if the installer can't start: never stay running without a window. After Restart to update,
     PromptJar opens again by itself and explains. */
  installing = true;
  /* an antivirus program can have taken the installer away since the download. electron-updater would quit all the same. */
  const file = fake ? fake.installerPath : updater.installerPath;
  if (file && !fs.existsSync(file)) { reopenLater(); app.quit(); return; }
  setTimeout(() => { reopenLater(); app.quit(); }, 5000);
  updater.quitAndInstall(true, reopen); /* silent, open again afterwards */
}

/* the last try to install this version didn't work (the installer couldn't start, or was stopped) */
async function installFailed(version) {
  const r = await ask({ kind: 'warn', eyebrow: 'Update failed', title: 'PromptJar ' + version + ' didn’t install', detail: 'You still have ' + app.getVersion() + ', and your library is fine. Try again, or download it yourself from GitHub. If it keeps failing, your antivirus program may be stopping it.',
    buttons: [{ id: 'later', label: 'Not now', style: 'ghost' }, { id: 'page', label: 'Open GitHub', style: 'ghost' }, { id: 'again', label: 'Try again', style: 'orange' }] });
  if (r === 'page') openPage(RELEASES_PAGE);
  else if (r === 'again') checkNow(true).catch(() => {});
}

function scheduleAutoCheck() {
  if (!available() || !ctx.getSettings().autoUpdate) return;
  setTimeout(() => { if (ctx.getSettings().autoUpdate) checkNow(false).catch(() => {}); }, fake && fake.autoDelay ? fake.autoDelay : AUTO_DELAY_MS).unref();
}

module.exports = { init, checkNow, scheduleAutoCheck, allowsRequest, installRequested, install, restart, closeCancelled, installFailed, getStatus };

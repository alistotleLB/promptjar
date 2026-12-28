/* What the scripts that start the real app share (test/desktop.cjs, test/visual.cjs, scripts/readme-shots.cjs):
 * a temp folder that goes away afterwards, ending only their own Electron, and a stand-in clipboard. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

/* promptjar-<kind>-<process id of the run>-xxxxxx: only these folders are ever cleared away */
const OURS = /^promptjar-(?:desk|visual|shots)-(\d+)-[A-Za-z0-9]{6}$/;
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const killTree = pid => { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) { /* gone */ } };

/* End every electron.exe whose command line names this folder, with its children. A process number alone proves
 * nothing once its process is gone: Windows gives it to another program. */
function endElectronsOf(folder) {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter 'Name=''electron.exe''' | Where-Object { $_.CommandLine -like '*" + folder + "*' } | ForEach-Object { $_.ProcessId }"], { encoding: 'utf8', windowsHide: true });
    out.split(/\s+/).filter(Boolean).forEach(killTree);
  } catch (e) { console.log('could not look for left-over test windows: ' + String(e.message).split('\n')[0]); }
}
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/* a process that has just ended still holds its files for a moment (Windows then says EPERM or EBUSY): try for 10 s */
function remove(folder) {
  for (let i = 1; ; i++) {
    try { fs.rmSync(folder, { recursive: true, force: true }); return; }
    catch (e) {
      if (i === 100) { console.log('could not remove ' + folder + ' (' + e.code + '); the next run tries again'); return; }
      pause(100);
    }
  }
}
/* folders of earlier runs that were stopped before they could clean up */
function removeLeftovers() {
  for (const name of fs.readdirSync(os.tmpdir())) {
    const m = OURS.exec(name);
    if (!m || alive(Number(m[1]))) continue;
    endElectronsOf(name);
    remove(path.join(os.tmpdir(), name));
  }
}

/* this run's temp folder. It is removed however the run ends: passed, failed, crashed or stopped with Ctrl+C.
 * Every app must keep its --user-data-dir inside it: that is how its processes are recognised. */
function scratch(kind) {
  removeLeftovers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promptjar-' + kind + '-' + process.pid + '-'));
  process.on('exit', () => { endElectronsOf(path.basename(dir)); remove(dir); });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, () => process.exit(1));
  return dir;
}

/* call straight after electron.launch: once the app has closed, Playwright no longer hands out its process */
const processes = new WeakMap(), marks = new WeakMap();
const track = app => processes.set(app, app.process());
/* The app notes its own exit in a file, as the last thing it does. A busy PC can take half a minute to clear away a
 * process that is already done (measured 2026-12-28: the app was out after 15 ms, the process gone after 1 to 30 s), so
 * waiting for the process would test the PC, not PromptJar. */
let markNo = 0;
async function noteExit(app, dir) {
  const f = path.join(dir, 'exit' + (++markNo));
  marks.set(app, f);
  await app.evaluate((e, file) => { const { writeFileSync } = process.getBuiltinModule('fs'); process.on('exit', () => writeFileSync(file, '1')); }, f);
}
const running = app => { const p = processes.get(app); return p.exitCode === null && p.signalCode === null; };
/* end one app during a run. Only while Node has not seen it exit: until then Windows can't have reused its number. */
const end = app => { if (running(app)) killTree(processes.get(app).pid); };
/* true once the app has quit, false if it is still running after `ms` */
const exited = (app, ms) => new Promise(res => {
  if (!running(app)) { res(true); return; }
  const mark = marks.get(app), until = Date.now() + ms;
  const look = () => {
    if (!running(app) || (mark && fs.existsSync(mark))) res(true);
    else if (Date.now() > until) res(false);
    else setTimeout(look, 25);
  };
  look();
});

/* The person's clipboard is never read or changed: the app and the page share a made-up one instead
 * (global.__clip in the app; reading and writing with Electron's clipboard there goes to it). */
async function fakeClipboard(app, page) {
  const inApp = await app.evaluate(({ clipboard }) => {
    global.__clip = '';
    const read = () => global.__clip, write = s => { global.__clip = String(s); };
    clipboard.readText = read; clipboard.writeText = write;
    return clipboard.readText === read && clipboard.writeText === write;
  });
  await page.exposeFunction('__testCopy', s => app.evaluate((e, text) => { global.__clip = text; }, s));
  const inPage = await page.evaluate(() => {
    const write = s => window.__testCopy(String(s));
    Object.defineProperty(navigator.clipboard, 'writeText', { value: write, configurable: true });
    const exec = document.execCommand.bind(document);
    document.execCommand = (c, ...rest) => !/^(copy|cut|paste)$/i.test(c) && exec(c, ...rest);
    return navigator.clipboard.writeText === write;
  });
  if (!inApp || !inPage) throw new Error('the stand-in clipboard did not take, so nothing may run against the real one');
}

/* true once Windows has cleared the process away too and nothing holds the profile's lock file any more (needed before
 * the same profile is opened again: a busy PC can take a minute) */
const unlocked = profile => { try { fs.rmSync(path.join(profile, 'lockfile'), { force: true }); return true; } catch (e) { return false; } };
const processGone = async (app, profile, ms) => { for (const until = Date.now() + ms; running(app) || !unlocked(profile);) { if (Date.now() > until) return false; await new Promise(r => setTimeout(r, 50)); } return true; };

module.exports = { processGone, scratch, track, noteExit, end, exited, fakeClipboard };

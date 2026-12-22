/* How windows open in test runs only. A packaged build ignores both switches, and without them every call below does
 * exactly what the app does for real (show, focus). Same recipe as ShotRef.
 *
 * Behind (PROMPTJAR_TEST_BEHIND=1, set by the test scripts; Ali's rule, 2026-12-16): real, visible windows at their real
 * place and size, opened behind all of the owner's windows without taking focus, so he can keep working. A window is
 * shown see-through and inactive, sent to the bottom of the stack (~/.claude/bin/send-to-back.ps1, without that
 * script it stays see-through), then made opaque. Chromium's occlusion tracking and background throttling are off, so a covered
 * window keeps drawing (requestAnimationFrame) as if it were in view.
 *
 * Quiet (PROMPTJAR_TEST_QUIET=1, set by hand, optional; wins over Behind): fully transparent, click-through, never
 * focusable (which on Windows also keeps it off the taskbar), shown inactive and never focused. */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const on = !app.isPackaged && process.env.PROMPTJAR_TEST_QUIET === '1';
const behind = !app.isPackaged && !on && process.env.PROMPTJAR_TEST_BEHIND === '1';
if (on || behind) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (behind) app.commandLine.appendSwitch('disable-renderer-backgrounding');

const TO_BACK = path.join(os.homedir(), '.claude', 'bin', 'send-to-back.ps1');
const canSendBack = behind && process.platform === 'win32' && fs.existsSync(TO_BACK);

function hwnd(win) {
  const b = win.getNativeWindowHandle();
  return String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0));
}
/* send the window to the bottom of the stack without activating it, then make it opaque */
function toBack(win) {
  /* not sent back (no script, or it failed): it stays see-through and click-through instead of covering the owner's work */
  const done = (err, out) => { if (win.isDestroyed()) return; if (!err && /SetWindowPos=True/.test(out)) win.setOpacity(1); else win.setIgnoreMouseEvents(true); };
  if (!canSendBack) { done(null, ''); return; }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', TO_BACK, '-Hwnd', hwnd(win)],
    { windowsHide: true }, done);
}

const quiet = {
  on,
  behind,
  test: on || behind, /* any test run: the window's place is not remembered, and the page gets window.__pj */
  /* extra BrowserWindow options */
  opts: () => (on ? { focusable: false, opacity: 0 } : behind ? { opacity: 0 } : {}),
  /* extra webPreferences */
  web: () => (behind ? { backgroundThrottling: false } : {}),
  show(win) {
    if (!quiet.test) { win.show(); return; }
    if (on) win.setIgnoreMouseEvents(true);
    win.setOpacity(0);
    win.showInactive();
    if (behind) toBack(win);
  },
  focus(win) { if (!quiet.test) win.focus(); },
};
module.exports = quiet;

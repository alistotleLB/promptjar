/* the real electron-updater path, with stand-ins for Electron and electron-updater: what happens when the installer can't start.
 * (Everything the user sees of updates is tested in desktop.cjs, with PROMPTJAR_TEST_UPDATE.) */
const test = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
const stand = (id, exports) => { const p = require.resolve(id); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
let launchError = null;
const autoUpdater = {
  installerPath: __filename, /* there when PromptJar looks */
  on() {},
  async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: '9.9.0', releaseNotes: null } }; },
  async downloadUpdate() {},
  async spawnLog() { if (launchError) throw launchError; return true; },
  /* as BaseUpdater and NsisUpdater do it: the failure is swallowed, and it quits all the same */
  quitAndInstall() { this.spawnLog('installer.exe').catch(e => calls.push(e.code === 'ENOENT' ? 'opened once more' : 'elevate')); setImmediate(() => calls.push('quit')); },
};
stand('electron', { app: { isPackaged: true, getVersion: () => '0.0.1', relaunch: () => calls.push('relaunch'), quit: () => calls.push('quit') }, shell: {}, net: { fetch: async () => { throw new Error('offline'); } } });
stand('electron-updater', { autoUpdater });
const updater = require('../electron/updater.cjs');

test('Restart to update: an installer that disappears at the last moment reopens PromptJar; one without rights is left to "elevate"', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); /* the 5-second safety net never comes */
  updater.init({ getWin: () => null, getSettings: () => ({}), ask: async () => 'later', status() {}, installing() {} });
  await updater.checkNow(false);
  assert.ok(updater.installRequested());
  const restart = async code => { calls.length = 0; launchError = code && Object.assign(new Error(code), { code }); updater.restart(); await new Promise(r => setImmediate(() => setImmediate(r))); return calls.slice(); };
  assert.deepEqual(await restart(null), ['quit']);
  assert.deepEqual(await restart('EACCES'), ['elevate', 'quit']);
  assert.deepEqual(await restart('ENOENT'), ['relaunch', 'quit'], 'before it quits, and the installer is not also tried again');
});

/* Screenshots of the real app (its windows open behind all others), for checking how screens look.
 * Run: npm run visual [-- <folder>] [--only NN]. Saves NN-name.png to dist/visual/ (git-ignored). */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? args[onlyAt + 1] : null;
const outArg = args.find((a, i) => !a.startsWith('--') && i !== onlyAt + 1);
const OUT = path.resolve(outArg || path.join(ROOT, 'dist', 'visual'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promptjar-visual-'));
const FAKE_NOTES = '<ul><li>Faster search</li><li>Right-click menus on cards</li><li>A calmer look for long prompt names</li></ul>';
const menuClick = (a, id) => a.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);

let n = 0;
async function launch({ env, settings, size, dark, locked } = {}) {
  const profile = path.join(tmp, 'p' + (++n));
  if (locked) fs.mkdirSync(path.join(tmp, 'd' + n, 'library.json'), { recursive: true }); /* a folder there fails like a locked file */
  if (settings) { fs.mkdirSync(profile, { recursive: true }); fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify(settings)); }
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + profile], cwd: ROOT,
    env: { PROMPTJAR_TEST_BEHIND: '1', ...process.env, PROMPTJAR_TEST_NO_TOUR: '1', PROMPTJAR_DATA_DIR: path.join(tmp, 'd' + n), PROMPTJAR_BOOKMARKS_DIR: path.join(tmp, 'none'), ...(env || {}) } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'), null, { timeout: 30000 });
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
  if (size) await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), size);
  return { app, page, errors };
}
const about = async a => { await menuClick(a, 'about'); await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about'); };
/* a newer version's CHANGELOG with several skipped versions: the longest list a user is likely to see */
const FAKE_LOG = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').replace(/^## 0\.(\d)\./gm, '## 9.$1.');
const UPDATE_LONG = { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.5.1', changelog: FAKE_LOG, autoDelay: 300 }) };
const news = async a => { await ready(a); await a.page.click('[data-dlg-answer="news"]'); await a.page.waitForSelector('.dlg-k-update'); };
const updated = async a => a.page.waitForSelector('#dlgOverlay.open .dlg-k-updated', { timeout: 5000 });
const toEnd = async a => a.page.evaluate(() => { document.querySelector('.whats-new-scroll').scrollTop = 1e6; document.querySelector('#dlgOverlay .modal').scrollTop = 1e6; });
const refused = async a => { await a.page.click('#dataBtn'); await a.page.click('#backupBtn'); await a.page.waitForSelector('#toast.show.error'); };
const UPDATE = { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '0.5.0', notes: FAKE_NOTES, autoDelay: 300 }) };
const ready = async a => a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });

/* the question before a restore, and the "please wait" window of one that takes long */
const restoreQuestion = async a => {
  const f = path.join(tmp, 'backup.json');
  fs.writeFileSync(f, JSON.stringify(require('../electron/store.cjs').defaultLibrary()));
  await a.app.evaluate(({ dialog, ipcMain }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    ipcMain.removeHandler('pj:restore-images'); ipcMain.handle('pj:restore-images', () => new Promise(() => {}));
  }, f);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForFunction(() => /Replace/.test(document.querySelector('#askTitle').textContent));
};
const restoring = async a => {
  await restoreQuestion(a);
  await a.page.click('#askYes');
  await a.page.waitForFunction(() => /Restoring/.test(document.querySelector('#askTitle').textContent));
};

const SCREENS = [
  ['01', 'main', {}, async () => {}],
  ['02', 'about', {}, about],
  ['03', 'about-licences', {}, async a => { await about(a); await a.page.click('[data-dlg-lic]'); }],
  ['04', 'about-dark', { dark: true }, about],
  ['05', 'update-ready', { env: UPDATE }, ready],
  ['06', 'update-whats-new', { env: UPDATE }, news],
  ['07', 'after-update', { settings: { lastVersion: '0.3.0' } }, updated],
  ['09', 'main-dark', { dark: true }, async () => {}],
  ['10', 'panel-dark', { dark: true }, async a => { await a.page.click('[data-open="starter-1"]'); }],
  ['11', 'panel-light', {}, async a => { await a.page.click('[data-open="starter-2"]'); }],
  ['12', 'list-dark', { dark: true }, async a => { await a.page.click('[data-layout="list"]'); }],
  ['13', 'gits-dark-panel', { dark: true }, async a => { await a.page.click('[data-section="gits"]'); const o = a.page.locator('[data-ropen]').first(); if (await o.count()) await o.click(); }],
  ['14', 'small-panel-dark', { dark: true, size: [960, 640] }, async a => { await a.page.click('[data-open="starter-1"]'); }],
  ['15', 'data-menu-dark', { dark: true }, async a => { await a.page.click('#dataBtn'); }],
  ['16', 'restoring', {}, restoring],
  ['17', 'restoring-dark', { dark: true }, restoring],
  ['18', 'backup-refused', { locked: true }, refused],
  ['20', 'backup-refused-dark', { locked: true, dark: true }, refused],
  ['21', 'backup-refused-small', { locked: true, size: [900, 600] }, refused],
  ['22', 'toast-ok', {}, async a => { await a.page.click('[data-star]'); await a.page.waitForSelector('#toast.show'); }],
  ['23', 'after-update-dark', { dark: true, settings: { lastVersion: '0.3.0' } }, updated],
  ['24', 'after-update-end', { settings: { lastVersion: '0.3.0' } }, async a => { await updated(a); await toEnd(a); }],
  ['25', 'after-update-small', { size: [900, 600], settings: { lastVersion: '0.3.0' } }, updated],
  ['26', 'after-update-one-version', { settings: { lastVersion: '0.5.0' } }, updated],
  ['27', 'update-whats-new-long', { env: UPDATE_LONG }, news],
  ['28', 'update-whats-new-long-dark', { dark: true, env: UPDATE_LONG }, news],
  ['29', 'update-whats-new-long-small', { size: [900, 600], env: UPDATE_LONG }, news],
  ['30', 'update-whats-new-long-small-end', { dark: true, size: [900, 600], env: UPDATE_LONG }, async a => { await news(a); await toEnd(a); }],
  ['32', 'update-whats-new-long-medium', { size: [1100, 705], env: UPDATE_LONG }, news],
  ['33', 'portable-whats-new-medium', { size: [1100, 785], env: { ...UPDATE_LONG, PORTABLE_EXECUTABLE_DIR: tmp } }, async a => a.page.waitForSelector('.dlg-k-update', { timeout: 10000 })],
  ['34', 'whats-new-loading', { env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.5.1', autoDelay: 300, changelog: FAKE_LOG, changelogDelay: 7000 }) } }, async a => { await ready(a); await a.page.click('[data-dlg-answer="news"]'); await a.page.waitForSelector('.dlg-k-checking'); }],
  ['35', 'whats-new-one-version-full', { dark: true, env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.5.0', autoDelay: 300, notes: fs.readFileSync(path.join(ROOT, 'docs', 'RELEASE-NOTES-0.5.0.md'), 'utf8') }) } }, news],
  ['31', 'portable-whats-new', { env: { ...UPDATE_LONG, PORTABLE_EXECUTABLE_DIR: tmp } }, async a => a.page.waitForSelector('.dlg-k-update', { timeout: 10000 })],
  ['19', 'restore-question', {}, restoreQuestion],
  ['08', 'small-about-downloading', { size: [960, 620], env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '0.5.0', autoDelay: 600000 }) } },
    async a => { await about(a); await a.page.click('[data-dlg-answer="check"]'); await a.page.waitForSelector('.dlg-k-downloading'); await a.page.click('[data-dlg-answer="hide"]'); await about(a); }],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  console.log('source files changed last: ' + new Date(Math.max(...['src', 'electron'].flatMap(d => fs.readdirSync(path.join(ROOT, d)).map(f => fs.statSync(path.join(ROOT, d, f)).mtimeMs)))).toISOString());
  let bad = 0;
  for (const [id, name, opts, setup] of SCREENS) {
    if (only && only !== id) continue;
    const a = await launch(opts);
    try {
      await setup(a);
      await new Promise(r => setTimeout(r, 700)); /* let pop-in animations finish */
      await a.page.screenshot({ path: path.join(OUT, id + '-' + name + '.png') });
      console.log((a.errors.length ? 'ERRORS ' : 'ok     ') + id + '-' + name + (a.errors.length ? ': ' + a.errors.join(' | ') : ''));
      if (a.errors.length) bad++;
    } catch (e) { bad++; console.log('FAIL   ' + id + '-' + name + ': ' + String(e.message).split('\n')[0]); }
    try { require('child_process').execFileSync('taskkill', ['/PID', String(a.app.process().pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* gone */ }
  }
  console.log('saved to ' + OUT);
  process.exit(bad ? 1 : 0);
})();

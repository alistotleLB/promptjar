/* Screenshots of the real app (its windows open behind all others), for checking how screens look.
 * Run: npm run visual [-- <folder>] [--only NN]. Saves NN-name.png to <folder>, or else dist/visual/ (git-ignored).
 * --only takes a screen's number or name. The real clipboard is never touched (test/launch.cjs). */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const { scratch, track, end, fakeClipboard } = require('./launch.cjs');

const ROOT = path.join(__dirname, '..');
const wrong = why => { console.error(why + ' Nothing was run.'); process.exit(1); };
const args = process.argv.slice(2);
let only = null, outArg = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--only') { only = args[++i]; if (!only || only.startsWith('--')) wrong('--only needs a screen number, such as --only 13.'); }
  else if (args[i].startsWith('--') || outArg !== null) wrong('Not understood: ' + args[i] + '.');
  else outArg = args[i];
}
const OUT = path.resolve(outArg || path.join(ROOT, 'dist', 'visual'));
const tmp = scratch('visual');
const FAKE_NOTES = '<ul><li>Faster search</li><li>Right-click menus on cards</li><li>A calmer look for long prompt names</li></ul>';
const menuClick = (a, id) => a.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);

let n = 0;
async function launch({ env, settings, library, size, dark, locked } = {}) {
  const profile = path.join(tmp, 'p' + (++n));
  if (library) { fs.mkdirSync(path.join(tmp, 'd' + n), { recursive: true }); fs.writeFileSync(path.join(tmp, 'd' + n, 'library.json'), JSON.stringify(library)); }
  if (locked) fs.mkdirSync(path.join(tmp, 'd' + n, 'library.json'), { recursive: true }); /* a folder there fails like a locked file */
  if (settings) { fs.mkdirSync(profile, { recursive: true }); fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify(settings)); }
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + profile], cwd: ROOT,
    env: { PROMPTJAR_TEST_BEHIND: '1', ...process.env, PROMPTJAR_TEST_NO_TOUR: '1', PROMPTJAR_DATA_DIR: path.join(tmp, 'd' + n), PROMPTJAR_BOOKMARKS_DIR: path.join(tmp, 'none'), ...(env || {}) } });
  track(app);
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'), null, { timeout: 30000 });
  await fakeClipboard(app, page);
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
/* an update must be to a newer version than this one, and "one version ago" is the CHANGELOG's second entry */
const NEXT = require('../package.json').version.replace(/\d+$/, patch => Number(patch) + 1);
const PREVIOUS = [...fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').matchAll(/^## (\d+\.\d+\.\d+)/gm)][1][1];
const UPDATE = { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: NEXT, notes: FAKE_NOTES, autoDelay: 300 }) };
/* a library with one saved git, so the Gits screen has a panel to open */
const gitLibrary = () => ({ ...require('../electron/store.cjs').defaultLibrary(), repos: [{ id: 'r1', owner: 'openai', repo: 'whisper', title: 'whisper', description: 'Robust speech recognition', note: 'Subtitles for every interview, offline.', jarId: 'g-ai', stars: 12345, language: 'Python', pushedAt: Date.now() - 3 * 864e5, created: Date.now() }] });
const ready = async a => a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });

/* the question before a restore, and the "please wait" window of one that takes long */
const checkBackup = (change = l => l) => async a => {
  const f = path.join(tmp, 'PromptJar backup 2027-01-01.json');
  fs.writeFileSync(f, JSON.stringify(change(require('../electron/store.cjs').defaultLibrary())));
  await a.app.evaluate(({ dialog, ipcMain }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    ipcMain.removeHandler('pj:restore-images'); ipcMain.handle('pj:restore-images', () => new Promise(() => {}));
  }, f);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForSelector('#checkOverlay.open');
};
const restoreQuestion = async a => {
  await checkBackup()(a);
  await a.page.click('#checkRestore');
  await a.page.waitForFunction(() => /Replace/.test(document.querySelector('#askTitle').textContent));
};
/* a backup with a jar of its own, gits and websites, and that jar opened */
const fullBackup = l => ({ ...l, jars: [...l.jars, { id: 'n', name: 'Night Trains', color: 'lilac', icon: 'star' }, { id: 'ar', name: 'قطارات الليل', color: 'sand', icon: 'music' }],
  prompts: [...l.prompts, ...['Weekly teasers', 'Guest briefing', 'A rather long name for a prompt that does not fit on one line of this window, so it has to go on'].map((title, i) => ({ id: 'n' + i, jarId: 'n', title, text: 'x', created: i + 1 }))],
  repos: [{ id: 'r1', owner: 'example', repo: 'subtitle-kit', title: 'subtitle-kit', jarId: 'g-video' }], sites: [{ id: 's1', url: 'https://fonts.example/', title: 'Title card fonts', jarId: 's-tools' }] });
const checkOpened = async a => { await checkBackup(fullBackup)(a); await a.page.click('#checkList button:has-text("Night Trains")'); };
const BRIEF = 'Write a one-page briefing for [the guest], who joins us on the train to [city]. Keep it friendly.';
const brackets = text => async a => { await a.page.click('#addBtn'); await a.page.fill('#eName', 'Guest briefing'); await a.page.fill('#eText', text || BRIEF); };
const openThen = then => async a => { await a.page.click('[data-open="starter-1"]'); await then(a); await a.page.waitForFunction(() => !document.querySelector('.overlay.open')); };
const makeJarNow = openThen(async a => { await a.page.click('#newJar'); await a.page.fill('#jName', 'Night Trains'); await a.page.click('#jarForm button[type=submit]'); });
const saveNew = openThen(async a => { await a.page.keyboard.press('Control+n'); await a.page.keyboard.press('1'); /* in a small window the panel lies over the button */ await a.page.fill('#eName', 'Trailer voice-over'); await a.page.fill('#eText', 'Write a 30-second trailer voice-over for the episode about {the subject}. End on {the question}.'); await a.page.selectOption('#eJar', { label: 'Writing' }); await a.page.click('#eSave'); });
const restoring = async a => {
  await restoreQuestion(a);
  await a.page.click('#askYes');
  await a.page.waitForFunction(() => /Restoring/.test(document.querySelector('#askTitle').textContent));
};

/* the library changed on another computer while this one was open */
const twoVersions = async a => {
  const f = (await a.app.evaluate(() => process.env.PROMPTJAR_DATA_DIR)) + path.sep + 'library.json';
  for (let i = 0; i < 40 && !fs.existsSync(f); i++) await new Promise(r => setTimeout(r, 100));
  const l = JSON.parse(fs.readFileSync(f, 'utf8')); l.prompts.pop(); fs.writeFileSync(f, JSON.stringify(l));
  await a.page.click('[data-star]');
  await a.page.waitForFunction(() => /changed somewhere else/.test((document.querySelector('#askOverlay.open #askTitle') || {}).textContent || ''));
};
/* bookmarks of which two sites could not be looked up (this address refuses at once) */
const gone = i => ({ id: 's' + i, url: 'http://127.0.0.1:9/' + i, title: ['Title card fonts', 'Interview releases'][i], jarId: 's-tools', needsInfo: true, created: i });
const failedSites = () => ({ ...require('../electron/store.cjs').defaultLibrary(), sites: [gone(0), gone(1), { id: 'ok', url: 'https://colours.example/', title: 'Colour palettes', description: 'Palettes from famous films, with the codes.', jarId: 's-tools', created: 3 }] });
const notFilled = async a => { await a.page.click('[data-section="sites"]'); await a.page.waitForFunction(() => /Couldn’t get the details/.test(document.querySelector('#fillText').textContent), null, { timeout: 15000 }); };

/* a prompt half written, and its jar list asking for a new name */
const newJar = async a => { await a.page.click('#addBtn'); await a.page.fill('#eName', 'Weekly teasers'); await a.page.fill('#eText', 'Write three short teasers for the episode about {the subject}, for {the channel}.'); await a.page.selectOption('#eJar', { label: '+ Create a new jar…' }); await a.page.fill('#eNewJar', 'Night Trains'); };
const copiedInPanel = async a => { await a.page.click('[data-open="starter-1"]'); await a.page.fill('#b0', 'sleeper trains'); await a.page.fill('#b1', 'subscribe'); await a.page.click('#vCopy'); await a.page.waitForSelector('#toast.show'); };

const SCREENS = [
  ['42', 'about-auto-check', { env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ autoDelay: 600000 }) } }, about],
  ['43', 'about-auto-check-off-dark', { dark: true, settings: { lastVersion: require('../package.json').version, autoUpdate: false }, env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ autoDelay: 600000 }) } }, about],
  ['36', 'two-versions', {}, twoVersions],
  ['37', 'two-versions-dark-small', { dark: true, size: [900, 600] }, twoVersions],
  ['38', 'websites-not-filled', { library: failedSites(), env: { PROMPTJAR_ALLOW_LOCAL_SITES: '1' } }, notFilled],
  ['39', 'websites-not-filled-dark', { dark: true, library: failedSites(), env: { PROMPTJAR_ALLOW_LOCAL_SITES: '1' } }, notFilled],
  ['40', 'install-failed', { settings: { lastVersion: require('../package.json').version, installing: '9.9.0' } }, async a => a.page.waitForFunction(() => /didn’t install/.test((document.querySelector('#dlgOverlay.open #dlgTitle') || {}).textContent || ''))],
  ['41', 'link-too-long-dark', { dark: true }, async a => { await a.page.click('#addMore'); await a.page.click('[data-add="site"]'); await a.page.fill('#sUrl', 'https://a.example/?q=' + 'x'.repeat(2100)); await a.page.waitForSelector('#sLookup.warn'); }],
  ['44', 'git-new-link', { library: gitLibrary() }, async a => { await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:repo-info'); ipcMain.handle('pj:repo-info', async () => ({ ok: true, info: { owner: 'example', repo: 'subtitle-kit', title: 'subtitle-kit', description: 'Make and fix subtitles in one place.', stars: 1200, language: 'Python', pushedAt: 0 } })); }); await a.page.click('[data-section="gits"]'); await a.page.click('[data-ropen]'); await a.page.click('#gvEdit'); await a.page.fill('#gUrl', 'https://github.com/example/subtitle-kit'); await a.page.waitForSelector('#gMoveZone:not([hidden])'); }],
  ['45', 'git-new-link-dark', { dark: true, library: gitLibrary() }, async a => { await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:repo-info'); ipcMain.handle('pj:repo-info', async () => ({ ok: true, info: { owner: 'example', repo: 'subtitle-kit', title: 'subtitle-kit', description: 'Make and fix subtitles in one place.', stars: 1200, language: 'Python', pushedAt: 0 } })); }); await a.page.click('[data-section="gits"]'); await a.page.click('[data-ropen]'); await a.page.click('#gvEdit'); await a.page.fill('#gUrl', 'https://github.com/example/subtitle-kit'); await a.page.waitForSelector('#gMoveZone:not([hidden])'); }],
  ['46', 'form-new-jar', {}, newJar],
  ['47', 'form-new-jar-dark-small', { dark: true, size: [900, 600] }, newJar],
  ['48', 'form-jar-made', {}, async a => { await newJar(a); await a.page.click('#eNewJarOk'); }],
  ['49', 'form-many-blanks-dark', { dark: true }, async a => { await a.page.click('#addBtn'); await a.page.fill('#eName', 'Weekly teasers'); await a.page.fill('#eText', Array.from({ length: 15 }, (_, i) => '{' + ['the subject', 'the channel', 'قناة', 'a rather long name for one single blank'][i % 4] + (i > 3 ? ' ' + i : '') + '}').join(', ')); }],
  ['50', 'add-list', {}, async a => { await a.app.evaluate(() => { global.__clip = 'https://github.com/openai/whisper'; }); await a.page.click('#addMore'); await a.page.waitForSelector('#addCopied:not([hidden])'); }],
  ['51', 'add-list-dark-small', { dark: true, size: [900, 600] }, async a => { await a.page.keyboard.press('Control+n'); }],
  ['52', 'copied-beside-panel', {}, copiedInPanel],
  ['53', 'copied-beside-panel-dark-small', { dark: true, size: [900, 600] }, copiedInPanel],
  ['58', 'blanks-small', { size: [900, 600] }, async a => { await a.page.click('#addBtn'); await a.page.fill('#eName', 'Weekly teasers'); await a.page.click('#eText'); await a.page.keyboard.type('Three teasers about {the subject}, for {the channel}.'); }],
  ['59', 'check-backup', {}, checkOpened],
  ['60', 'check-backup-dark-small', { dark: true, size: [900, 600] }, checkOpened],
  ['61', 'check-backup-damaged', {}, checkBackup(l => ({ ...fullBackup(l), prompts: [null, 7, ...l.prompts] }))],
  ['62', 'check-backup-damaged-dark', { dark: true }, checkBackup(l => ({ ...fullBackup(l), prompts: [null, 7, ...l.prompts] }))],
  ['63', 'panel-after-new-jar', {}, makeJarNow],
  ['64', 'panel-after-new-prompt', {}, saveNew],
  ['65', 'panel-after-new-prompt-dark-small', { dark: true, size: [900, 600] }, saveNew],
  ['66', 'form-last-jar', {}, async a => { await saveNew(a); await a.page.click('#addBtn'); }],
  ['67', 'brackets', {}, brackets()],
  ['68', 'brackets-dark-small', { dark: true, size: [900, 600] }, async a => { await a.page.click('#addBtn'); await a.page.fill('#eName', 'Guest briefing'); await a.page.click('#eText'); await a.page.keyboard.type(BRIEF); }],
  ['69', 'brackets-and-blanks-dark', { dark: true }, brackets('Brief {the host} on [the guest], [المدينة], [a rather long name for one of them], [the train] and [the date].')],
  ['54', 'data-menu', {}, async a => { await a.page.click('#dataBtn'); }],
  ['55', 'form-new-jar-website-dark', { dark: true }, async a => { await a.page.click('[data-section="sites"]'); await a.page.click('#addBtn'); await a.page.selectOption('#sJar', { label: '+ Create a new jar…' }); await a.page.click('#sNewJarOk'); }],
  ['56', 'tour-add', {}, async a => { await menuClick(a, 'tour'); await a.page.click('#tourNext'); await a.page.click('#tourNext'); }],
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
  ['13', 'gits-dark-panel', { dark: true, library: gitLibrary() }, async a => { await a.page.click('[data-section="gits"]'); await a.page.click('[data-ropen]'); await a.page.waitForSelector('#gitViewOverlay.open'); }],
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
  ['26', 'after-update-one-version', { settings: { lastVersion: PREVIOUS } }, updated],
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
  ['08', 'small-about-downloading', { size: [960, 620], env: { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: NEXT, autoDelay: 600000 }) } },
    async a => {
      /* the made-up download ticks every 150 ms (electron/updater.cjs) and would be over before the picture: hold it after two ticks */
      await a.app.evaluate(() => { const real = global.setTimeout; let ticks = 0; global.setTimeout = (fn, ms, ...rest) => real(fn, ms === 150 && ++ticks > 2 ? 600000 : ms, ...rest); });
      await about(a); await a.page.click('[data-dlg-answer="check"]'); await a.page.waitForSelector('.dlg-k-downloading'); await a.page.click('[data-dlg-answer="hide"]'); await about(a);
      await a.page.waitForFunction(() => /^Downloading .* 35%$/.test(document.querySelector('.about-upd-text').textContent));
    }],
];

(async () => {
  const picked = SCREENS.filter(([id, name]) => !only || only === id || only === name);
  if (!picked.length) wrong('No screen has the number or name ' + only + '.');
  fs.mkdirSync(OUT, { recursive: true });
  console.log('source files changed last: ' + new Date(Math.max(...['src', 'electron'].flatMap(d => fs.readdirSync(path.join(ROOT, d)).map(f => fs.statSync(path.join(ROOT, d, f)).mtimeMs)))).toISOString());
  let bad = 0;
  for (const [id, name, opts, setup] of picked) {
    const a = await launch(opts);
    try {
      await setup(a);
      await new Promise(r => setTimeout(r, 700)); /* let pop-in animations finish */
      await a.page.screenshot({ path: path.join(OUT, id + '-' + name + '.png') });
      console.log((a.errors.length ? 'ERRORS ' : 'ok     ') + id + '-' + name + (a.errors.length ? ': ' + a.errors.join(' | ') : ''));
      if (a.errors.length) bad++;
    } catch (e) { bad++; console.log('FAIL   ' + id + '-' + name + ': ' + String(e.message).split('\n')[0]); }
    end(a.app);
  }
  console.log(picked.length + ' screens checked, ' + (picked.length - bad) + ' fine; saved to ' + OUT);
  process.exit(bad ? 1 : 0);
})();

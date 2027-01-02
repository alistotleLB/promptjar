/* Desktop checks: launch the real Electron app (electron .) with a temp data folder and click through it.
 * Its windows are real and visible but open behind all others without taking focus (electron/quiet.cjs); setting
 * PROMPTJAR_TEST_QUIET=1 yourself hides them instead. Run: npm run test:desktop. Pattern from ShotRef's test/desktop.cjs.
 * Some checks only: npm run test:desktop -- --only "gits" "back up" (every word must match a test name).
 * The real clipboard is never touched and no website lookup leaves this computer (test/launch.cjs, onlyLocalSites). */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const assert = require('assert/strict');
const { processGone, scratch, track, noteExit, end, exited, fakeClipboard } = require('./launch.cjs');

const ROOT = path.join(__dirname, '..');
const tmp = scratch('desk');
/* what the running test has started, the page errors seen in it, and the ones it expects */
let run = { apps: [], pageErrors: new Set(), expected: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* fake GitHub API: /repos/openai/whisper is found, /repos/slow/one answers after 1.5 s, everything else is 404 */
const REPOS = {
  'openai/whisper': { name: 'whisper', owner: { login: 'openai' }, description: 'Robust Speech Recognition', stargazers_count: 12345, language: 'Python', pushed_at: new Date(Date.now() - 3 * 864e5).toISOString() },
  'neworg/newname': { name: 'newname', owner: { login: 'neworg' }, description: 'Moved', stargazers_count: 77, language: 'Rust', pushed_at: new Date().toISOString() },
  'slow/one': { name: 'one', owner: { login: 'slow' }, description: 'Slow repo', stargazers_count: 5, language: 'Go', pushed_at: new Date().toISOString() },
};
const ghHits = [];
const gh = require('http').createServer((req, res) => {
  const m = /^\/repos\/([^/]+)\/([^/]+)$/.exec(req.url);
  const key = m && decodeURIComponent(m[1]) + '/' + decodeURIComponent(m[2]);
  ghHits.push(key);
  if (key === 'old/name') { res.writeHead(301, { location: '/repos/neworg/newname' }); res.end(); return; } /* a renamed project */
  const body = REPOS[key];
  setTimeout(() => { res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(body || { message: 'Not Found' })); }, key === 'slow/one' ? 1500 : 0);
});
const ghReady = new Promise(r => gh.listen(0, '127.0.0.1', r));

let n = 0;
const profiles = new Map(); /* profile folder -> the app that used it last */
async function launch(dataDir, env, profile) {
  if (profile && profiles.has(profile)) assert.ok(await processGone(profiles.get(profile), profile, 120000), 'the PC has not cleared away the last PromptJar with this profile');
  dataDir = dataDir || path.join(tmp, 'data' + (++n));
  profile = profile || path.join(tmp, 'profile' + (++n));
  await ghReady;
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + profile], cwd: ROOT, env: { PROMPTJAR_TEST_BEHIND: '1', ...process.env, PROMPTJAR_TEST_NO_TOUR: '1', PROMPTJAR_DATA_DIR: dataDir, PROMPTJAR_GITHUB_API: 'http://127.0.0.1:' + gh.address().port, PROMPTJAR_ALLOW_LOCAL_SITES: '1', PROMPTJAR_BOOKMARKS_DIR: path.join(tmp, 'no-browsers'), ...(env || {}) } });
  const mine = run; /* a late error counts against the test that started this app */
  track(app);
  mine.apps.push(app);
  if (profile) profiles.set(profile, app);
  const failed = e => mine.pageErrors.add(String(e));
  app.context().on('weberror', e => failed(e.error()));
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'), null, { timeout: 30000 });
  (await page.pageErrors()).forEach(failed); /* any thrown before we were listening */
  page.setDefaultTimeout(8000);
  await noteExit(app, tmp);
  await fakeClipboard(app, page);
  await onlyLocalSites(app);
  return { app, page, errors, dataDir, profile, file: path.join(dataDir, 'library.json') };
}
/* website lookups in tests stay on this computer: any other link is answered by the local stand-in site, and noted */
async function onlyLocalSites(app) {
  await siteReady;
  await app.evaluate(({ ipcMain }, standIn) => {
    const real = ipcMain._invokeHandlers.get('pj:site-info');
    global.__stoodIn = [];
    ipcMain.removeHandler('pj:site-info');
    ipcMain.handle('pj:site-info', (e, text, ...rest) => {
      const local = /^(https?:\/\/)?127\.0\.0\.1[:/]/i.test(String(text).trim());
      if (!local) global.__stoodIn.push(String(text));
      return real(e, local ? text : standIn, ...rest);
    });
  }, S('/page'));
}
/* for a test that makes the page throw on purpose */
const expectPageError = pattern => run.expected.push(pattern);
/* end an app at once, after letting page errors that are still on their way arrive */
async function kill(app) {
  const page = app.windows()[0];
  if (page) await Promise.race([page.evaluate(() => 0), sleep(1000)]).catch(() => {});
  end(app);
}
/* close the window the normal way (lets the page finish saving) and wait for the app to exit */
async function closeNormally(app) {
  const gone = exited(app, 12000);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  assert.ok(await gone, 'PromptJar is still running after its window was closed');
}
const readLib = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const waitSaved = async (file, test, tries = 40) => { for (let i = 0; i < tries; i++) { try { if (test(readLib(file))) return; } catch (e) { /* mid-write */ } await sleep(100); } throw new Error('save did not land'); };

/* the arrow beside the big add button: open its list, pick prompt / git / site */
const pick = async (page, kind) => { await page.click('#addMore'); await page.click('[data-add="' + kind + '"]'); };

const tests = [];
const t = (name, fn) => tests.push({ name, fn });

t('first start: starter prompts, file created, no errors', async () => {
  const a = await launch();
  assert.equal(await a.page.locator('.card').count(), 11);
  assert.ok(fs.existsSync(a.file));
  assert.equal(await a.page.locator('#jars .jar-row').count(), 5);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('add a prompt, restart, it is still there', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Podcast intro');
  await a.page.fill('#eText', 'Write a 30-second intro for an episode about {topic}.');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.some(p => p.title === 'Podcast intro'));
  await kill(a.app);
  const b = await launch(a.dataDir);
  assert.equal(await b.page.locator('.card h3', { hasText: 'Podcast intro' }).count(), 1);
  await kill(b.app);
});

t('empty form shows both errors and saves nothing', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.click('#eSave');
  assert.ok(await a.page.locator('#fName.invalid').isVisible());
  assert.ok(await a.page.locator('#fText.invalid .err').isVisible());
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  await kill(a.app);
});

t('two quick edits then a normal close: the last edit is saved', async () => {
  const a = await launch();
  for (const title of ['First edit', 'Second edit']) {
    await a.page.click('[data-open="starter-1"]');
    await a.page.click('#vEdit');
    await a.page.fill('#eName', title);
    await a.page.click('#eSave');
  }
  await closeNormally(a.app);
  assert.equal(readLib(a.file).prompts.find(p => p.id === 'starter-1').title, 'Second edit');
});

t('fill in the blanks and copy puts the filled text on the clipboard', async () => {
  const a = await launch();
  await fillAndCopy(a);
  await kill(a.app);
});
async function fillAndCopy(a) {
  /* the copy itself goes to the stand-in clipboard; this is the app's own rule for the real one: write yes, read no */
  assert.deepEqual(await a.page.evaluate(() => Promise.all(['clipboard-write', 'clipboard-read'].map(name => navigator.permissions.query({ name }).then(p => p.state)))), ['granted', 'denied']);
  await a.page.click('[data-fill="starter-1"]');
  await a.page.fill('[data-blank="topic"]', 'home coffee');
  await a.page.click('#vCopy');
  await a.page.waitForSelector('#toast.show');
  const clip = await a.app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(clip, /YouTube video about home coffee\./);
  assert.match(clip, /\{action\}/);
  assert.match(await a.page.textContent('#toastText'), /Copied with 1 blank unchanged/);
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-1').lastUsed > 0);
  await a.page.keyboard.press('Escape');
  await a.page.click('[data-view="recent"]');
  assert.equal(await a.page.locator('.card').count(), 1);
}

t('copy from a card: the whole prompt goes to the clipboard, and only that prompt counts as used', async () => {
  const a = await launch();
  const text = 'First line, no blanks.\n\n' + 'A long prompt body. '.repeat(60) + '\nThe very last line.'; /* longer than the card's preview */
  for (const [name, body] of [['Plain one', text], ['Plain two', 'Another prompt.']]) {
    await pick(a.page, 'prompt');
    await a.page.fill('#eName', name); await a.page.fill('#eText', body);
    await a.page.click('#eSave');
  }
  const id = await a.page.evaluate(() => window.__pj.lib.prompts.find(p => p.title === 'Plain one').id);
  await withClipboard(a, 'something else', async () => {
    await a.page.click('[data-copy="' + id + '"]');
    await a.page.waitForFunction(() => /Copied to your clipboard/.test(document.querySelector('#toastText').textContent));
    assert.equal((await a.app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n'), text);
  });
  await waitSaved(a.file, l => l.prompts.find(p => p.id === id).lastUsed > 0);
  assert.deepEqual(readLib(a.file).prompts.filter(p => p.lastUsed).map(p => p.title), ['Plain one']);
  await a.page.click('[data-view="recent"]');
  assert.deepEqual(await a.page.$$eval('#grid .card h3', h => h.map(x => x.textContent)), ['Plain one']);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('editing a prompt’s text keeps every character, up to the 200,000 limit, after a restart too', async () => {
  const a = await launch();
  const top = '  Two spaces first\n\n\tA tab, “quotes”, عربي, 日本語, 🎬 and {topic}\n';
  const text = top + 'x'.repeat(200000 - top.length - 2) + '\n ';
  assert.equal(text.length, 200000);
  await a.page.click('[data-open="starter-1"]');
  await a.page.click('#vEdit');
  await a.page.fill('#eText', text);
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-1').text.length === 200000);
  assert.ok(readLib(a.file).prompts.find(p => p.id === 'starter-1').text === text, 'saved exactly as typed');
  assert.equal(readLib(a.file).prompts.length, 11, 'changed, not added');
  await closeNormally(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-open="starter-1"]');
  await b.page.click('#vEdit');
  assert.ok(await b.page.inputValue('#eText') === text, 'the same after a restart');
  await kill(b.app);
});

t('search looks inside the prompt text and at jar names, from every section, title matches first', async () => {
  const dataDir = path.join(tmp, 'search-inside');
  fs.mkdirSync(dataDir, { recursive: true });
  const lib = require('../electron/store.cjs').defaultLibrary(), now = Date.now();
  lib.jars.push({ id: 'zebra-jar', name: 'Zebra ideas', color: 'mint', icon: 'pen' });
  lib.prompts = [
    { id: 'in-title', jarId: 'writing', title: 'Zebra facts', text: 'plain', created: now - 3e6 },
    { id: 'in-jar', jarId: 'zebra-jar', title: 'Something', text: 'plain', created: now - 2e6 },
    { id: 'in-text', jarId: 'writing', title: 'Newest', text: 'a'.repeat(900) + ' a zebra far below the preview', created: now - 1e6 },
    { id: 'none', jarId: 'writing', title: 'Not this', text: 'plain', created: now },
  ];
  fs.writeFileSync(path.join(dataDir, 'library.json'), JSON.stringify(lib));
  const a = await launch(dataDir);
  for (const s of ['prompts', 'sites']) {
    await a.page.click('[data-section="' + s + '"]');
    await a.page.fill('#q', 'ZEBRA');
    assert.deepEqual(await a.page.$$eval('#grid .card', c => c.map(x => x.dataset.key)), ['p:in-title', 'p:in-text', 'p:in-jar'], s);
  }
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('search filters and shows the empty state', async () => {
  const a = await launch();
  await a.page.fill('#q', 'caption');
  assert.equal(await a.page.locator('.card').count(), 1);
  await a.page.fill('#q', 'zzzz');
  assert.ok(await a.page.locator('#clearQ').isVisible());
  await a.page.click('#clearQ');
  assert.equal(await a.page.locator('.card').count(), 11);
  await kill(a.app);
});

t('new jar, then delete a jar with prompts: prompts move, nothing lost', async () => {
  const a = await launch();
  await a.page.click('#newJar');
  await a.page.fill('#jName', 'Podcast');
  await a.page.click('#jSave');
  assert.equal(await a.page.textContent('#title'), 'Podcast');
  await a.page.hover('[data-jar="video"]');
  await a.page.click('[data-jar-edit="video"]');
  await a.page.click('#jDelete');
  assert.match(await a.page.textContent('#jDelText'), /3 prompts/);
  await a.page.selectOption('#jMoveTo', { label: 'Writing' });
  await a.page.click('#jDelYes');
  await waitSaved(a.file, l => !l.jars.some(j => j.id === 'video'));
  const lib = readLib(a.file);
  assert.equal(lib.prompts.length, 11);
  assert.equal(lib.prompts.filter(p => p.jarId === 'writing').length, 5);
  assert.ok(lib.jars.some(j => j.name === 'Podcast'));
  await kill(a.app);
});

t('delete a prompt from its view: asks first, "keep it" keeps it', async () => {
  const a = await launch();
  await a.page.click('[data-open="starter-2"]');
  await a.page.click('#vDelete');
  assert.ok(await a.page.locator('#vDelZone').isVisible());
  await a.page.click('#vDelNo');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  await a.page.click('#vDelete');
  await a.page.click('#vDelYes');
  assert.ok(!(await a.page.locator('#viewOverlay.open').count()));
  await waitSaved(a.file, l => l.prompts.length === 10 && !l.prompts.some(p => p.id === 'starter-2'));
  assert.equal(await a.page.locator('#editOverlay #eDelete').count(), 0);
  await kill(a.app);
});

t('description: optional, saved, shown under the title, searchable', async () => {
  const a = await launch();
  await a.page.click('[data-open="starter-2"]');
  assert.ok(await a.page.locator('#vDesc').isHidden());
  await a.page.click('#vEdit');
  await a.page.fill('#eDesc', 'For client posts on Fridays');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-2').description === 'For client posts on Fridays');
  await kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-open="starter-2"]');
  assert.equal(await b.page.textContent('#vDesc'), 'For client posts on Fridays');
  await b.page.keyboard.press('Escape');
  await b.page.fill('#q', 'fridays');
  assert.equal(await b.page.locator('.card').count(), 1);
  await kill(b.app);
});

t('back up writes a valid file; restoring a non-PromptJar file is refused', async () => {
  const a = await launch();
  const bak = path.join(a.dataDir, 'my-backup.json');
  const bad = path.join(a.dataDir, 'not-a-backup.json');
  fs.writeFileSync(bad, JSON.stringify({ hello: 'world' }));
  await a.app.evaluate(({ dialog }, [s, o]) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: s });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] });
  }, [bak, bad]);
  await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
  for (let i = 0; i < 30 && !fs.existsSync(bak); i++) await sleep(100);
  assert.equal(readLib(bak).prompts.length, 11);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForSelector('#askOverlay.open');
  assert.match(await a.page.textContent('#askDetail'), /isn’t a PromptJar backup/);
  await a.page.click('#askYes');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  await kill(a.app);
});

t('restore from a good backup replaces the prompts after asking', async () => {
  const a = await launch();
  const good = path.join(a.dataDir, 'good.json');
  const lib = readLib(a.file); lib.prompts = lib.prompts.slice(0, 2);
  fs.writeFileSync(good, JSON.stringify(lib));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, good);
  await askRestore(a);
  await a.page.click('#askYes');
  await waitSaved(a.file, l => l.prompts.length === 2);
  const kept = fs.readdirSync(a.dataDir).find(f => f.startsWith('library.before-restore-'));
  assert.ok(kept, 'a before-restore copy exists');
  assert.equal(readLib(path.join(a.dataDir, kept)).prompts.length, 11);
  /* later saves must not touch that copy */
  await a.page.click('[data-star]');
  await sleep(600);
  assert.equal(readLib(path.join(a.dataDir, kept)).prompts.length, 11);
  await kill(a.app);
});

/* a valid backup of two prompts, ready to be picked in the Restore window */
async function twoPromptBackup(a, extra) {
  const f = path.join(a.dataDir, 'two.json'), lib = readLib(a.file);
  fs.writeFileSync(f, JSON.stringify({ ...lib, prompts: lib.prompts.slice(0, 2), ...extra }));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, f);
}
/* Data > Check or restore, then on to the question whether to replace the library */
const askRestore = async a => { await a.page.click('#dataBtn'); await a.page.click('#restoreBtn'); await a.page.click('#checkOverlay.open #checkRestore'); await a.page.waitForSelector('#askOverlay.open'); };
const PIC = 'abcdef1234567890.png';
const withPicture = () => ({ sites: [{ ...aSite('fonts', 's-tools'), image: PIC }], siteImages: { [PIC]: makePng(8, 8, [1, 2, 3]).toString('base64') } });

t('restore: Cancel changes nothing', async () => {
  const a = await launch();
  await twoPromptBackup(a, withPicture());
  const before = fs.readFileSync(a.file, 'utf8');
  await askRestore(a);
  await a.page.click('#askNo');
  await sleep(600);
  assert.equal(await a.page.locator('.card').count(), 11);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
  assert.ok(!fs.existsSync(path.join(a.dataDir, 'site-images', PIC)), 'no picture was put back');
  assert.deepEqual(fs.readdirSync(a.dataDir).filter(f => f.startsWith('library.before-restore-')), []);
  await kill(a.app);
});

t('restore: without a safety copy of the current library, nothing is replaced', async () => {
  const a = await launch();
  await twoPromptBackup(a, withPicture());
  await askRestore(a);
  fs.renameSync(a.file, a.file + '.moved'); /* everything is saved, but there is no file to copy: the safety copy fails */
  await a.page.click('#askYes');
  await a.page.waitForFunction(() => /Nothing was replaced/.test(document.querySelector('#askTitle').textContent));
  assert.match(await a.page.textContent('#askDetail'), /couldn’t keep a copy/);
  await a.page.click('#askYes');
  assert.equal(await a.page.locator('.card').count(), 11);
  assert.ok(!fs.existsSync(path.join(a.dataDir, 'site-images', PIC)), 'no picture was put back');
  await a.page.click('[data-star="starter-2"]');
  await waitSaved(a.file, l => l.prompts.length === 11 && l.prompts.find(p => p.id === 'starter-2').fav); /* and saving goes on as before */
  await kill(a.app);
});

t('restore: while it runs nothing can be added or changed, and closing waits for it', async () => {
  const slow = async a => {
    await twoPromptBackup(a);
    await slowDown(a, 'pj:restore-images', 2500); /* many pictures: putting them back takes a while */
    await askRestore(a);
    await a.page.click('#askYes');
  };
  const a = await launch();
  await slow(a);
  await a.page.waitForFunction(() => /Restoring/.test(document.querySelector('#askOverlay.open #askTitle').textContent));
  assert.equal(await a.page.locator('#askOverlay button:visible').count(), 0, 'nothing to press while it works');
  await a.page.keyboard.press('Escape');
  await a.page.mouse.click(5, 5); /* the dimmed area */
  await a.page.keyboard.press('Control+n');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('pj:menu', 'add-menu'));
  await sleep(300);
  assert.ok(await a.page.locator('#askOverlay.open').count(), 'it stays until the restore is done');
  assert.ok(await a.page.locator('#addMenu').isHidden());
  assert.equal(await a.page.evaluate(() => document.querySelector('.app').inert), true);
  await a.page.waitForFunction(() => window.__pj.lib.prompts.length === 2 && !document.querySelector('.overlay.open'));
  await pick(a.page, 'prompt'); /* and then everything works again */
  await a.page.fill('#eName', 'After the restore'); await a.page.fill('#eText', 'x'); await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.length === 3);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
  const b = await launch();
  await slow(b);
  await sleep(300);
  await closeNormally(b.app);
  assert.equal(readLib(b.file).prompts.length, 2, 'the restore finished before the window closed');
  const kept = fs.readdirSync(b.dataDir).find(f => f.startsWith('library.before-restore-'));
  assert.equal(readLib(path.join(b.dataDir, kept)).prompts.length, 11);
});

t('restore: while a big backup is being read, no form can open under the window that follows', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await slowDown(a, 'pj:import', 1500);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForFunction(() => /Opening your backup/.test(document.querySelector('#askTitle').textContent));
  await a.page.keyboard.press('Escape');
  await a.page.keyboard.press('Control+n');
  assert.ok(await a.page.locator('#addMenu').isHidden());
  await a.page.waitForSelector('#checkOverlay.open');
  await a.page.click('#checkDone');
  await a.page.waitForFunction(() => !document.querySelector('.overlay.open'));
  assert.equal(await a.page.evaluate(() => document.querySelector('.app').inert), false);
  assert.equal(await a.page.locator('.card').count(), 11);
  /* closing the file window without picking anything leaves no "please wait" behind */
  await a.app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); });
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await sleep(1800);
  assert.equal(await a.page.locator('.overlay.open').count(), 0);
  await pick(a.page, 'prompt');
  assert.ok(await a.page.locator('#editOverlay.open').count());
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('back up never writes over the library file itself', async () => {
  const a = await launch();
  const before = fs.readFileSync(a.file, 'utf8');
  await a.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, a.file.toUpperCase());
  await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
  await a.page.waitForSelector('#toast.show.error');
  assert.match(await a.page.textContent('#toastText'), /Pick another name/);
  /* an error has its own sign, not the tick */
  assert.deepEqual(await a.page.$$eval('#toast svg', l => l.filter(x => getComputedStyle(x).display !== 'none').map(x => x.getAttribute('class'))), ['t-err']);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
  await kill(a.app);
});

t('back up is refused when the library could not be opened, so a good backup is never replaced by an empty one', async () => {
  const dataDir = path.join(tmp, 'locked-backup');
  fs.mkdirSync(path.join(dataDir, 'library.json'), { recursive: true }); /* reading a folder fails like a locked file */
  const good = path.join(dataDir, 'good-backup.json');
  fs.writeFileSync(good, 'my good backup');
  const a = await launch(dataDir);
  await a.app.evaluate(({ dialog }, f) => { global.__asked = 0; dialog.showSaveDialog = async () => { global.__asked++; return { canceled: false, filePath: f }; }; }, good);
  await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
  await a.page.waitForSelector('#toast.show.error');
  assert.match(await a.page.textContent('#toastText'), /Couldn’t back up.*couldn’t be opened/);
  assert.equal(await a.app.evaluate(() => global.__asked), 0, 'it doesn’t ask where to save first');
  assert.equal(fs.readFileSync(good, 'utf8'), 'my good backup');
  await kill(a.app);
});

t('a prompts file that can not be read is left alone and nothing is written over it', async () => {
  const dataDir = path.join(tmp, 'locked');
  fs.mkdirSync(path.join(dataDir, 'library.json'), { recursive: true }); /* reading a folder fails like a locked file */
  const a = await launch(dataDir);
  assert.ok(await a.page.locator('#notice').isVisible());
  assert.match(await a.page.textContent('#noticeText'), /prompts are safe/);
  /* no form opens that would only pretend to save: it says why instead */
  await pick(a.page, 'prompt');
  assert.equal(await a.page.locator('#editOverlay.open').count(), 0);
  await a.page.waitForSelector('#toast.show');
  assert.match(await a.page.textContent('#toastText'), /can’t save changes/);
  await sleep(600);
  assert.ok(fs.statSync(path.join(dataDir, 'library.json')).isDirectory());
  await kill(a.app);
});

t('closing the window with a half-typed prompt keeps the window and asks first', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Half typed');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await a.page.waitForSelector('#editOverlay .discard-zone:not([hidden])');
  await sleep(2500); /* longer than main's 2 s fallback: the window must still be open */
  assert.equal(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  assert.equal(await a.page.inputValue('#eName'), 'Half typed');
  /* nothing typed: closing works as before */
  await a.page.click('#editOverlay [data-discard]');
  await closeNormally(a.app);
});

/* make one request from the page to the app slow, still doing the real work */
const slowDown = (a, channel, ms) => a.app.evaluate(({ ipcMain }, [channel, ms]) => {
  const real = ipcMain._invokeHandlers.get(channel);
  ipcMain.removeHandler(channel);
  ipcMain.handle(channel, async (...x) => { await new Promise(r => setTimeout(r, ms)); return real(...x); });
}, [channel, ms]);

t('a change made while the window is closing is saved too', async () => {
  const a = await launch();
  await slowDown(a, 'pj:save', 1500);
  await a.page.click('[data-star="starter-2"]');
  await sleep(400); /* that save is now running */
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await a.page.click('[data-star="starter-4"]');
  assert.ok(await exited(a.app, 12000), 'PromptJar is still running after its window was closed');
  const favs = readLib(a.file).prompts.filter(p => p.fav).map(p => p.id);
  assert.ok(favs.includes('starter-2') && favs.includes('starter-4'), favs.join(', '));
});

t('a prompt longer than 20,000 characters is saved whole', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Very long');
  await a.page.fill('#eText', 'word '.repeat(10000));
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.some(p => p.title === 'Very long' && p.text.length === 50000));
  await kill(a.app);
});

t('a missing prompts file with a .bak next to it opens the .bak and says so', async () => {
  const dataDir = path.join(tmp, 'missing');
  fs.mkdirSync(dataDir, { recursive: true });
  const store = require('../electron/store.cjs');
  const lib = store.defaultLibrary(); lib.prompts[0].title = 'Rescued prompt';
  fs.writeFileSync(path.join(dataDir, 'library.json.bak'), JSON.stringify(lib));
  const a = await launch(dataDir);
  assert.ok(await a.page.locator('#notice').isVisible());
  assert.match(await a.page.textContent('#noticeText'), /missing/);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts[0].title), 'Rescued prompt');
  await kill(a.app);
});

t('restore is refused while the latest changes are not saved', async () => {
  const a = await launch();
  const good = path.join(a.dataDir, 'good.json');
  fs.writeFileSync(good, JSON.stringify(readLib(a.file)));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, good);
  fs.rmSync(a.file); fs.mkdirSync(a.file); /* from now on every save fails */
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForFunction(() => /Not saved/.test(document.querySelector('#saved').textContent), null, { timeout: 8000 });
  await askRestore(a);
  await a.page.click('#askYes');
  await a.page.waitForFunction(() => /Nothing was replaced/.test(document.querySelector('#askTitle').textContent), null, { timeout: 8000 });
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.find(p => p.id === 'starter-2').fav), true, 'the unsaved change is still there');
  await kill(a.app);
});

t('closing while saves fail asks first, and "keep open" keeps the window', async () => {
  const a = await launch();
  fs.rmSync(a.file); fs.mkdirSync(a.file); /* from now on every save fails */
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForFunction(() => /Not saved/.test(document.querySelector('#saved').textContent), null, { timeout: 8000 });
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await a.page.waitForSelector('#askOverlay.open', { timeout: 8000 });
  assert.match(await a.page.textContent('#askTitle'), /aren’t saved/);
  await a.page.click('#askNo');
  await sleep(2500); /* longer than main's 2 s fallback: the window must still be open */
  assert.equal(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  await kill(a.app);
});

t('menu "Add…" does not wipe a half-typed prompt', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Half typed');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('pj:menu', 'add-menu'));
  await sleep(200);
  assert.equal(await a.page.inputValue('#eName'), 'Half typed');
  await kill(a.app);
});

t('a damaged prompts file is kept aside and the user is told', async () => {
  const dataDir = path.join(tmp, 'broken');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'library.json'), '{ broken');
  const a = await launch(dataDir);
  assert.ok(await a.page.locator('#notice').isVisible());
  assert.ok(fs.readdirSync(dataDir).some(f => f.startsWith('library.corrupt-')));
  await kill(a.app);
});

/* ---------- gits ---------- */
async function addGit(page, link, extra) {
  await page.click('[data-section="gits"]');
  await pick(page, 'git');
  await page.fill('#gUrl', link);
  if (extra) await extra();
}

t('gits: paste a link, details fill in, save, still there after restart', async () => {
  const a = await launch();
  await a.page.click('[data-section="gits"]');
  assert.equal(await a.page.textContent('#title'), 'All gits');
  assert.equal(await a.page.locator('#jars .jar-row').count(), 3);
  await addGit(a.page, 'https://github.com/openai/whisper/tree/main');
  await a.page.waitForFunction(() => document.querySelector('#gTitle').value === 'whisper');
  assert.equal(await a.page.inputValue('#gDesc'), 'Robust Speech Recognition');
  assert.match(await a.page.textContent('#gMeta'), /12k.*Python.*updated 3 days ago/s);
  assert.match(await a.page.textContent('#gLookup'), /Found it/);
  await a.page.fill('#gNote', 'For video subtitles');
  await a.page.selectOption('#gJar', { label: 'Video' });
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1);
  const r = readLib(a.file).repos[0];
  assert.deepEqual([r.owner, r.repo, r.title, r.note, r.jarId, r.stars, r.language], ['openai', 'whisper', 'whisper', 'For video subtitles', 'g-video', 12345, 'Python']);
  assert.equal(readLib(a.file).prompts.length, 11, 'prompts untouched');
  await kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-section="gits"]');
  assert.equal(await b.page.locator('.repo-card').count(), 1);
  assert.match(await b.page.textContent('.repo-card'), /openai\/whisper.*Robust Speech Recognition.*12k/s);
  await b.page.click('[data-ropen]');
  assert.equal(await b.page.textContent('#gvNote'), 'For video subtitles');
  assert.deepEqual(b.errors, []);
  await kill(b.app);
});

t('gits: unknown repo says so, title falls back to the repo name, can still save; bad link refused', async () => {
  const a = await launch();
  await addGit(a.page, 'github.com/someone/secret-thing');
  await a.page.waitForFunction(() => /private/.test(document.querySelector('#gLookup').textContent));
  assert.equal(await a.page.inputValue('#gTitle'), 'secret-thing');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1 && l.repos[0].stars === null);
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'not a link');
  await a.page.fill('#gTitle', 'X');
  await a.page.click('#gSave');
  assert.ok(await a.page.locator('#fgUrl.invalid .err').isVisible());
  await kill(a.app);
});

t('gits: typing in the title first is never overwritten by the lookup; the same repo twice is refused', async () => {
  const a = await launch();
  await addGit(a.page, '', async () => { await a.page.fill('#gTitle', 'My own name'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); });
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  assert.equal(await a.page.inputValue('#gTitle'), 'My own name');
  assert.equal(await a.page.inputValue('#gDesc'), 'Robust Speech Recognition');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1);
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'git@github.com:OpenAI/whisper.git');
  await a.page.waitForSelector('#gDup:not([hidden])');
  assert.match(await a.page.textContent('#gDupText'), /Already in your library, in “AI tools”/);
  await a.page.click('#gSave');
  await sleep(300);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.repos.length), 1);
  await a.page.click('#gDupOpen');
  assert.equal(await a.page.textContent('#gvTitle'), 'My own name');
  await kill(a.app);
});

t('gits: saving while the lookup is still running waits for it', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/slow/one');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1 && l.repos[0].stars === 5 && l.repos[0].title === 'one');
  await kill(a.app);
});

t('gits: open, copy link and copy clone work and count as recently used', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/openai/whisper');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave');
  await a.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
  await a.page.click('[data-rlink]');
  await a.page.waitForFunction(() => /Link copied/.test(document.querySelector('#toastText').textContent));
  assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), 'https://github.com/openai/whisper');
  await a.page.click('[data-rclone]');
  await a.page.waitForFunction(() => /Download command/.test(document.querySelector('#toastText').textContent));
  assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), 'git clone https://github.com/openai/whisper.git');
  await a.page.click('[data-rgo]');
  await sleep(200);
  assert.deepEqual(await a.app.evaluate(() => global.__opened), ['https://github.com/openai/whisper']);
  await waitSaved(a.file, l => l.repos[0].lastUsed > 0);
  await a.page.click('[data-view="recent"]');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  await a.page.click('[data-rstar]');
  await a.page.click('[data-view="fav"]');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  await kill(a.app);
});

t('search is universal: finds gits from the prompts side and prompts from the gits side', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/openai/whisper', () => a.page.fill('#gNote', 'subtitles helper'));
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave');
  await a.page.click('[data-section="prompts"]');
  await a.page.click('[data-jar="writing"]');
  await a.page.fill('#q', 'subtitles');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  assert.match(await a.page.textContent('#sub'), /1 match for “subtitles” in everything you saved/);
  await a.page.fill('#q', 'caption');
  assert.equal(await a.page.locator('.card').count(), 1);
  await a.page.fill('#q', '');
  await a.page.click('[data-section="gits"]');
  await a.page.fill('#q', 'caption');
  assert.equal(await a.page.locator('.card:not(.repo-card)').count(), 1);
  await a.page.fill('#q', 'python');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  await a.page.click('[data-view="all"]');
  assert.equal(await a.page.inputValue('#q'), '');
  await kill(a.app);
});

t('gits: deleting a git jar moves its gits; deleting a git asks first', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/openai/whisper');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave');
  await a.page.hover('[data-jar="g-ai"]');
  await a.page.click('[data-jar-edit="g-ai"]');
  await a.page.click('#jDelete');
  assert.match(await a.page.textContent('#jDelText'), /1 git\./);
  assert.equal(await a.page.textContent('#jMoveLabel'), 'Move its gits to');
  await a.page.selectOption('#jMoveTo', { label: 'Video' });
  await a.page.click('#jDelYes');
  await waitSaved(a.file, l => l.repoJars.length === 2 && l.repos[0].jarId === 'g-video' && l.jars.length === 5);
  await a.page.click('[data-ropen]');
  await a.page.click('#gvDelete');
  await a.page.click('#gvDelNo');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.repos.length), 1);
  await a.page.click('#gvDelete');
  await a.page.click('#gvDelYes');
  await waitSaved(a.file, l => l.repos.length === 0);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

/* ---------- websites ---------- */
/* a real PNG of any size, so the app's picture shrinking is exercised for real */
function makePng(w, h, [r, g, b]) {
  const zlib = require('zlib');
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xFFFFFFFF; for (const x of buf) c = crcTable[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const SITE_FILES = {
  '/page': ['text/html; charset=utf-8', '<html><head><title>Plain</title><meta property="og:title" content="Cozy Fonts"><meta property="og:description" content="Free fonts for video titles"><meta property="og:image" content="/pic.png"><link rel="icon" sizes="128x128" href="/icon.png"></head><body></body></html>'],
  '/learn': ['text/html', '<html><head><title>Learn &amp; grow</title><meta name="description" content="Lessons"></head></html>'],
  '/bare': ['text/html', '<html><body>nothing</body></html>'],
  '/pic.png': ['image/png', makePng(600, 300, [242, 104, 60])],
  '/icon.png': ['image/png', makePng(128, 128, [31, 34, 48])],
};
const site = require('http').createServer((req, res) => {
  const p = req.url.split('?')[0], f = SITE_FILES[p === '/slow-page' ? '/page' : p];
  if (p === '/busy') { res.writeHead(503); res.end(); return; }
  setTimeout(() => { res.writeHead(f ? 200 : 404, { 'content-type': f ? f[0] : 'text/plain' }); res.end(f ? f[1] : 'nope'); }, p === '/slow-page' ? 4000 : 0);
});
const siteReady = new Promise(r => site.listen(0, '127.0.0.1', r));
const S = p => 'http://127.0.0.1:' + site.address().port + p;

/* a fake %LOCALAPPDATA% with one Chrome profile */
async function fakeBookmarks() {
  await siteReady;
  const dir = path.join(tmp, 'appdata' + (++n));
  const prof = path.join(dir, 'Google', 'Chrome', 'User Data', 'Default');
  fs.mkdirSync(prof, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Google', 'Chrome', 'User Data', 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Sam' } } } }));
  const u = (name, url) => ({ type: 'url', name, url });
  fs.writeFileSync(path.join(prof, 'Bookmarks'), JSON.stringify({ roots: {
    bookmark_bar: { type: 'folder', name: 'Bookmarks bar', children: [u('My fonts', S('/page')), { type: 'folder', name: 'Study', children: [u('', S('/learn')), u('Script', 'javascript:void 0')] }] },
    other: { type: 'folder', name: 'Other bookmarks', children: [u('Bare', S('/bare'))] },
  } }));
  return dir;
}
async function withClipboard(a, text, fn) { /* the stand-in clipboard (test/launch.cjs) */
  await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), text);
  await fn();
}
const imgLoaded = (page, sel) => page.waitForFunction(s => { const i = document.querySelector(s); return i && i.complete && i.naturalWidth > 0; }, sel);

t('add menu: behind the arrow, keys 1/2/3, Esc closes, Ctrl+N opens it', async () => {
  const a = await launch();
  await withClipboard(a, 'just some words', async () => {
    assert.equal((await a.page.textContent('#addBtn')).trim(), 'New prompt');
    await a.page.click('#addMore');
    assert.ok(await a.page.locator('#addMenu').isVisible());
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.add), 'prompt');
    await a.page.keyboard.press('Escape');
    assert.ok(!(await a.page.locator('#addMenu').isVisible()));
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addMore');
    await a.page.keyboard.press('Control+n');
    await a.page.waitForSelector('#addMenu:not([hidden])');
    await a.page.keyboard.press('3');
    await a.page.waitForSelector('#siteEditOverlay.open');
    assert.equal(await a.page.getAttribute('[data-section="sites"]', 'aria-pressed'), 'true');
    await a.page.keyboard.press('Escape');
    await a.page.click('#addMore');
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.add), 'site', 'focus starts on the section on screen');
    await a.page.keyboard.press('2');
    await a.page.waitForSelector('#gitEditOverlay.open');
  });
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('smart add: a copied link is offered on top; 1 still adds a prompt; a GitHub link goes to Git', async () => {
  const a = await launch();
  await siteReady;
  await withClipboard(a, S('/page?utm_source=mail'), async () => {
    await a.page.click('#addMore');
    await a.page.waitForSelector('#addCopied:not([hidden])');
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addCopied');
    assert.match(await a.page.textContent('#addCopiedText'), /127\.0\.0\.1 · Website/);
    await a.page.keyboard.press('1');
    await a.page.waitForSelector('#editOverlay.open');
    await a.page.keyboard.press('Escape');
    await a.page.click('#addMore');
    await a.page.waitForFunction(() => document.activeElement.id === 'addCopied');
    await a.page.keyboard.press('Enter');
    await a.page.waitForSelector('#siteEditOverlay.open');
    assert.equal(await a.page.inputValue('#sUrl'), S('/page'), 'tracking bits removed');
    await a.page.waitForFunction(() => document.querySelector('#sTitle').value === 'Cozy Fonts');
  });
  await a.page.keyboard.press('Escape');
  await withClipboard(a, 'https://github.com/openai/whisper', async () => {
    await a.page.click('#addMore');
    await a.page.waitForSelector('#addCopied:not([hidden])');
    assert.match(await a.page.textContent('#addCopiedText'), /github\.com · Git/);
    await a.page.click('#addCopied');
    await a.page.waitForSelector('#gitEditOverlay.open');
    assert.equal(await a.page.inputValue('#gUrl'), 'https://github.com/openai/whisper');
    await a.page.waitForFunction(() => document.querySelector('#gTitle').value === 'whisper');
  });
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('websites: paste a link, title/description/pictures fill in, save, still there after restart', async () => {
  const a = await launch();
  await siteReady;
  await a.page.click('[data-section="sites"]');
  assert.equal(await a.page.textContent('#title'), 'All websites');
  assert.equal(await a.page.locator('#jars .jar-row').count(), 3);
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/page'));
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  assert.equal(await a.page.inputValue('#sTitle'), 'Cozy Fonts');
  assert.equal(await a.page.inputValue('#sDesc'), 'Free fonts for video titles');
  await imgLoaded(a.page, '#sPic img');
  await imgLoaded(a.page, '#sIcon img');
  await a.page.fill('#sNote', 'For thumbnails');
  await a.page.selectOption('#sJar', { label: 'Inspiration' });
  await a.page.click('#sSave');
  await waitSaved(a.file, l => l.sites.length === 1);
  const s = readLib(a.file).sites[0];
  assert.deepEqual([s.url, s.title, s.note, s.jarId], [S('/page'), 'Cozy Fonts', 'For thumbnails', 's-inspo']);
  assert.match(s.icon, /^[a-z0-9]+\.png$/); assert.match(s.image, /^[a-z0-9]+\.jpg$/);
  const imgDir = path.join(a.dataDir, 'site-images');
  assert.ok(fs.existsSync(path.join(imgDir, s.icon)) && fs.existsSync(path.join(imgDir, s.image)));
  assert.ok(fs.statSync(path.join(imgDir, s.image)).size < 60000, 'preview is shrunk');
  assert.equal(readLib(a.file).prompts.length, 11, 'prompts untouched');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-section="sites"]');
  assert.equal(await b.page.locator('.site-card').count(), 1);
  await imgLoaded(b.page, '.site-card .site-pic img');
  await imgLoaded(b.page, '.site-card img.site-icon');
  await b.page.click('[data-sopen]');
  assert.equal(await b.page.textContent('#svNote'), 'For thumbnails');
  await imgLoaded(b.page, '#svPic img');
  assert.deepEqual(b.errors, []);
  await kill(b.app);
});

t('websites: a page without details gets the site name; the same site twice is refused; a GitHub link is offered to Git', async () => {
  const a = await launch();
  await siteReady;
  await a.page.click('[data-section="sites"]');
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/bare'));
  await a.page.waitForFunction(() => /didn’t share its details/.test(document.querySelector('#sLookup').textContent));
  assert.equal(await a.page.inputValue('#sTitle'), '127.0.0.1');
  await a.page.click('#sSave');
  await waitSaved(a.file, l => l.sites.length === 1);
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/bare/').replace('http://', 'https://'));
  await a.page.waitForSelector('#sDup:not([hidden])');
  await a.page.click('#sSave');
  await sleep(300);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.sites.length), 1);
  await a.page.fill('#sUrl', 'https://github.com/openai/whisper');
  await a.page.waitForSelector('#sGitOffer:not([hidden])');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  assert.deepEqual(await a.app.evaluate(() => global.__stoodIn), ['https://github.com/openai/whisper'], 'the local stand-in answered, not github.com');
  await a.page.click('#sToGit');
  await a.page.waitForSelector('#gitEditOverlay.open');
  assert.equal(await a.page.inputValue('#gUrl'), 'https://github.com/openai/whisper');
  await a.page.fill('#gUrl', S('/page'));
  await a.page.waitForSelector('#gSiteOffer:not([hidden])');
  await kill(a.app);
});

t('websites: open and copy link count as recently used; search finds them from Prompts; favorites work', async () => {
  const a = await launch();
  await siteReady;
  await a.page.click('[data-section="sites"]');
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/page'));
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  await a.page.click('#sSave');
  await a.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
  await a.page.click('[data-sgo]');
  assert.deepEqual(await a.app.evaluate(() => global.__opened), [S('/page')]);
  await a.page.click('[data-slink]');
  await a.page.waitForFunction(() => /Link copied/.test(document.querySelector('#toastText').textContent));
  assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), S('/page'));
  await a.page.click('[data-view="recent"]');
  assert.equal(await a.page.locator('.site-card').count(), 1);
  await a.page.click('[data-sstar]');
  await a.page.click('[data-view="fav"]');
  assert.equal(await a.page.locator('.site-card').count(), 1);
  await a.page.click('[data-section="prompts"]');
  await a.page.fill('#q', 'cozy');
  assert.equal(await a.page.locator('.group-title', { hasText: 'Websites' }).count(), 1);
  assert.equal(await a.page.locator('.site-card').count(), 1);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('import bookmarks: folders become jars, links come in, details fill in by themselves', async () => {
  const bm = await fakeBookmarks();
  const a = await launch(null, { PROMPTJAR_BOOKMARKS_DIR: bm });
  await a.page.click('[data-section="sites"]');
  await a.page.click('#importBtn');
  await a.page.waitForSelector('[data-ifold]');
  assert.equal(await a.page.textContent('#iFrom option'), 'Chrome - Sam (Default)');
  assert.deepEqual(await a.page.$$eval('.import-name', els => els.map(e => e.textContent)), ['Bookmarks bar', 'Study', 'Other bookmarks']);
  await a.page.check('[data-ifold="0"]');
  assert.ok(await a.page.isChecked('[data-ifold="1"]'), 'ticking a folder ticks the folders inside');
  assert.match(await a.page.textContent('#iSum'), /^2 links\./);
  await a.page.selectOption('[data-idest="1"]', { label: 'Learning' });
  await a.page.click('#iGo');
  await waitSaved(a.file, l => l.sites.length === 2);
  let l = readLib(a.file);
  assert.ok(l.siteJars.some(j => j.name === 'Bookmarks bar'), 'new jar made');
  assert.equal(l.siteJars.length, 4);
  for (let i = 0; i < 80; i++) { l = readLib(a.file); if (l.sites.every(s => !s.needsInfo)) break; await sleep(150); }
  const byUrl = Object.fromEntries(l.sites.map(s => [s.url, s]));
  assert.equal(byUrl[S('/page')].title, 'My fonts', 'the bookmark name is kept');
  assert.equal(byUrl[S('/page')].description, 'Free fonts for video titles');
  assert.match(byUrl[S('/page')].image, /\.jpg$/);
  assert.equal(byUrl[S('/learn')].title, 'Learn & grow', 'an empty bookmark name is filled in');
  assert.equal(byUrl[S('/learn')].jarId, 's-learn');
  /* importing again skips what is already saved */
  await a.page.click('#importBtn');
  await a.page.waitForSelector('[data-ifold]');
  await a.page.check('[data-ifold="0"]');
  assert.match(await a.page.textContent('#iSum'), /2 already saved will be skipped/);
  assert.ok(await a.page.isDisabled('#iGo'));
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('import bookmarks: a restart finishes the fill-in that was still waiting', async () => {
  const a = await launch();
  await siteReady;
  await kill(a.app);
  const lib = readLib(a.file);
  lib.sites = [{ id: 'w1', url: S('/learn'), title: '127.0.0.1', autoTitle: true, jarId: 's-tools', needsInfo: true, created: 1 }];
  fs.writeFileSync(a.file, JSON.stringify(lib));
  const b = await launch(a.dataDir);
  await waitSaved(b.file, l => l.sites[0].needsInfo === false);
  assert.equal(readLib(b.file).sites[0].title, 'Learn & grow');
  await kill(b.app);
});

t('backup carries website pictures; restore puts them back', async () => {
  const a = await launch();
  await siteReady;
  await a.page.click('[data-section="sites"]');
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/page'));
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  await a.page.click('#sSave');
  await waitSaved(a.file, l => l.sites.length === 1);
  const s = readLib(a.file).sites[0];
  const bak = path.join(a.dataDir, 'with-pics.json');
  await a.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, bak);
  await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
  for (let i = 0; i < 30 && !fs.existsSync(bak); i++) await sleep(100);
  const b = readLib(bak);
  assert.ok(b.siteImages[s.icon] && b.siteImages[s.image], 'pictures are in the backup');
  assert.ok(!('siteImages' in readLib(a.file)), 'library.json holds no pictures');
  fs.rmSync(path.join(a.dataDir, 'site-images'), { recursive: true });
  await askRestore(a);
  assert.match(await a.page.textContent('#askDetail'), /1 website/);
  await a.page.click('#askYes');
  for (let i = 0; i < 30 && !fs.existsSync(path.join(a.dataDir, 'site-images', s.image)); i++) await sleep(100);
  assert.ok(fs.existsSync(path.join(a.dataDir, 'site-images', s.image)));
  await imgLoaded(a.page, '.site-card .site-pic img');
  /* the pictures stay out of library.json after the restore too: it is rewritten on every change */
  await a.page.waitForFunction(() => /Restored/.test(document.querySelector('#toastText').textContent));
  await a.page.click('[data-sstar]');
  await waitSaved(a.file, l => l.sites[0].fav === true);
  assert.ok(!('siteImages' in readLib(a.file)), 'library.json still holds no pictures');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('an older library file (0.2.0, no websites) opens with the starter website jars', async () => {
  const a = await launch();
  await kill(a.app);
  const lib = readLib(a.file); delete lib.siteJars; delete lib.sites;
  fs.writeFileSync(a.file, JSON.stringify(lib));
  const b = await launch(a.dataDir);
  await b.page.click('[data-section="sites"]');
  assert.equal(await b.page.locator('#jars .jar-row').count(), 3);
  assert.equal(await b.page.locator('.card').count(), 0);
  assert.ok(await b.page.locator('#emptyImport').isVisible());
  await b.page.click('[data-section="prompts"]');
  assert.equal(await b.page.locator('.card').count(), 11);
  assert.deepEqual(b.errors, []);
  await kill(b.app);
});

t('typed text is never thrown away without asking: Escape, the X and a click outside ask first', async () => {
  const a = await launch();
  await a.page.keyboard.press('Control+N'); await a.page.keyboard.press('1');
  await a.page.waitForSelector('#editOverlay.open');
  await a.page.keyboard.press('Escape'); /* nothing typed: closes straight away */
  await a.page.waitForSelector('#editOverlay.open', { state: 'hidden' });
  await a.page.keyboard.press('Control+N'); await a.page.keyboard.press('1');
  await a.page.fill('#eName', 'Half written');
  await a.page.keyboard.press('Escape');
  await a.page.waitForSelector('#editOverlay .discard-zone:not([hidden])');
  assert.equal(await a.page.evaluate(() => document.activeElement.hasAttribute('data-keep')), true, '"Keep editing" is the default');
  await a.page.keyboard.press('Escape'); /* a second Escape means keep editing */
  await a.page.waitForSelector('#editOverlay .discard-zone', { state: 'hidden' });
  assert.equal(await a.page.inputValue('#eName'), 'Half written');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eName', 'the cursor goes back where it was');
  await a.page.click('#editOverlay .x');
  await a.page.waitForSelector('#editOverlay .discard-zone:not([hidden])');
  await a.page.click('#editOverlay [data-keep]');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eName', 'after the X too');
  await a.page.mouse.click(5, 5); /* the dimmed area outside the dialog */
  await a.page.waitForSelector('#editOverlay .discard-zone:not([hidden])');
  await a.page.click('#editOverlay [data-discard]');
  await a.page.waitForSelector('#editOverlay.open', { state: 'hidden' });
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.some(p => p.title === 'Half written')), false);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('search: title matches come first; Enter goes to the first result main button', async () => {
  const a = await launch();
  const word = await a.page.evaluate(() => window.__pj.lib.prompts[window.__pj.lib.prompts.length - 1].title.split(' ')[0]);
  await a.page.keyboard.press('Control+K');
  await a.page.keyboard.type(word);
  const first = await a.page.locator('#grid .card h3').first().textContent();
  assert.ok(first.toLowerCase().includes(word.toLowerCase()), 'first result has the word in its title: ' + first);
  assert.match(await a.page.textContent('#sub'), /Press Enter to pick the first result/);
  await a.page.keyboard.press('Enter');
  assert.equal(await a.page.evaluate(() => document.activeElement === document.querySelector('#grid .card .cbtn')), true);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('right-click on a card offers its actions; Move to jar moves it', async () => {
  const a = await launch();
  const target = await a.page.evaluate(() => window.__pj.lib.jars[1].id);
  await a.app.evaluate(({ ipcMain }, id) => {
    ipcMain.removeHandler('pj:item-menu');
    ipcMain.handle('pj:item-menu', (e, items) => { global.__menu = items; return 'move:' + id; }); /* stands in for the native menu */
  }, target);
  await a.page.click('[data-view="all"]');
  const pid = await a.page.getAttribute('#grid .card [data-star]', 'data-star');
  await a.page.click('#grid .card h3', { button: 'right' });
  await waitSaved(a.file, l => l.prompts.find(p => p.id === pid).jarId === target);
  const labels = await a.app.evaluate(() => global.__menu.map(i => i.label || '-'));
  assert.ok(labels.includes('Edit…') && labels.includes('Move to jar') && labels.includes('Delete…'), labels.join(', '));
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

/* PromptJar's own messages (About, updates) are drawn by the page, never as Windows message boxes */
const menuClick = (a, id) => a.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
const dlgText = page => page.textContent('#dlgOverlay.open .modal');
const FAKE_NOTES = '<h2>What&#39;s new</h2><ul><li>Faster <strong>search</strong></li><li>Right-click menus on cards</li></ul><p><strong>Full Changelog</strong>: v0.3.0...v9.9.0</p>';

const GENERAL = 'General performance and stability improvements.';
/* the What's new list as the page shows it: { title, versions, items, general } */
const newsShown = page => page.$eval('#dlgOverlay.open .whats-new', b => ({ title: b.querySelector('h3').textContent, versions: [...b.querySelectorAll('h4')].map(x => x.textContent),
  items: [...b.querySelectorAll('li')].map(x => x.textContent), general: [...b.querySelectorAll('.general')].map(x => x.textContent) }));
/* a made-up CHANGELOG of a newer version: 9.8.1 was a fix-only one, 9.8.0 and 9.7.0 were skipped, 0.0.2 is older than any copy */
const FAKE_LOG = '# Changelog\n\n## 9.9.0 - 2030-03-01\n\n- Newest: a\n- ' + GENERAL + '\n\n## 9.8.1 - 2030-02-02\n\n- ' + GENERAL + '\n\n## 9.8.0 - 2030-02-01\n\n- Middle: b\n- Middle two: c\n\n## 9.7.0 - 2030-01-01\n\n'
  + Array.from({ length: 7 }, (_, i) => '- Item ' + (i + 1) + ': a longer line that says what this one does for you\n').join('') + '\n## 0.0.2 - 2020-01-01\n\n- Old\n';
const FAKE_LOG_SHOWN = v => ({ title: 'What’s new since ' + v, versions: ['Version 9.9.0', 'Version 9.8.0', 'Version 9.7.0'],
  items: ['Newest: a', 'Middle: b', 'Middle two: c', ...Array.from({ length: 5 }, (_, i) => 'Item ' + (i + 1) + ': a longer line that says what this one does for you')], general: [GENERAL] });

t('About is a PromptJar window: version, library, update line, licences, and it closes with Escape', async () => {
  const a = await launch();
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open');
  const txt = await dlgText(a.page);
  const ver = await a.app.evaluate(({ app }) => app.getVersion());
  assert.match(txt, new RegExp('Version ' + ver.replace(/\./g, '\\.')));
  assert.equal(await a.page.textContent('.about-path'), a.file);
  assert.match(txt, /Private by design/);
  assert.match(txt, /Created by Ali Chehade Farhat/);
  /* the GitHub page link opens PromptJar's own page in the browser */
  await a.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
  await a.page.click('[data-dlg-github]');
  await sleep(200);
  assert.deepEqual(await a.app.evaluate(() => global.__opened), ['https://github.com/alistotleLB/promptjar']);
  assert.equal(await a.page.textContent('.about-upd-text'), 'Updates work in the installed app.');
  assert.deepEqual(await a.page.$$eval('#dlgActions .btn', b => b.map(x => x.textContent)), ['What’s new', 'Check for updates', 'Done']);
  assert.ok(await a.page.$eval('#aboutLic', e => e.hidden));
  await a.page.click('[data-dlg-lic]');
  assert.match(await a.page.textContent('#aboutLic'), /Electron.*MIT.*Figtree/s);
  assert.equal(await a.page.evaluate(() => document.activeElement.textContent), 'Licences');
  await a.page.keyboard.press('Escape');
  await a.page.waitForSelector('#dlgOverlay:not(.open)', { state: 'attached' });
  /* What's new from About shows this version's CHANGELOG items, and Back returns to About */
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  await a.page.click('[data-dlg-answer="news"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-updated');
  const items = await a.page.$$eval('.whats-new li', l => l.map(x => x.textContent));
  assert.ok(items.length >= 1 && items.length <= 5, items.join(' | '));
  await a.page.click('[data-dlg-answer="back"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  await a.page.keyboard.press('Escape');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('update found: it downloads by itself, then Restart to update with See what is new; About shows each step', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', notes: FAKE_NOTES, autoDelay: 600000 }) });
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  assert.equal(await a.page.textContent('.about-upd-text'), '', 'nothing checked yet: the switch says enough');
  assert.equal(await a.page.isChecked('[data-dlg-auto]'), true);
  await a.page.click('[data-dlg-answer="check"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-checking');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-downloading');
  await a.page.click('[data-dlg-answer="hide"]');
  /* About shows the download going on */
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  assert.match(await a.page.textContent('.about-upd-text'), /^Downloading 9\.9\.0… \d+%$/);
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  assert.match(await dlgText(a.page), /9\.9\.0 is ready/);
  assert.deepEqual(await a.page.$$eval('#dlgActions .btn', b => b.map(x => x.textContent)), ['Later', 'See what’s new', 'Restart to update']);
  assert.equal(await a.page.evaluate(() => document.activeElement.textContent), 'Restart to update');
  await a.page.click('[data-dlg-answer="news"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-update');
  assert.deepEqual(await a.page.$$eval('.whats-new li', l => l.map(x => x.textContent)), ['Faster search', 'Right-click menus on cards']);
  await a.page.click('[data-dlg-answer="back"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready');
  await a.page.click('[data-dlg-answer="later"]');
  await a.page.waitForSelector('#dlgOverlay:not(.open)', { state: 'attached' });
  /* About now offers Restart to update; asking again goes straight to "ready" */
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  assert.equal(await a.page.textContent('.about-upd-text'), 'PromptJar 9.9.0 is ready. Restart to update.');
  assert.ok(await a.page.$('[data-dlg-answer="restart"]'));
  await a.page.keyboard.press('Escape');
  await menuClick(a, 'check-updates');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready');
  await a.page.keyboard.press('Escape');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('before updating, What is new lists every version since the installed one, also when GitHub answers late, and it scrolls', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', notes: FAKE_NOTES, autoDelay: 300, changelog: FAKE_LOG, changelogDelay: 3000 }) });
  const ver = await a.app.evaluate(({ app }) => app.getVersion());
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await a.page.click('[data-dlg-answer="news"]'); /* the CHANGELOG isn't here yet: a window says so, then the list takes its place */
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-checking');
  assert.match(await dlgText(a.page), /Getting what’s new/);
  await a.page.click('[data-dlg-answer="back"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready');
  await a.page.click('[data-dlg-answer="news"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-update');
  assert.deepEqual(await newsShown(a.page), FAKE_LOG_SHOWN(ver));
  /* the list scrolls by itself; the title and the buttons stay in view */
  const box = await a.page.$eval('.whats-new-scroll', e => { e.scrollTop = 1e6; const m = e.closest('.modal'), g = e.querySelector('.general').getBoundingClientRect(), r = e.getBoundingClientRect(); return { scrolled: e.scrollTop, dialog: m.scrollHeight - m.clientHeight, end: g.bottom <= r.bottom + 1 }; });
  assert.ok(box.scrolled > 0 && box.dialog <= 1 && box.end, JSON.stringify(box));
  /* a low window: the whole dialog scrolls instead, and its buttons stay in view */
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 620));
  await a.page.waitForFunction(() => innerHeight <= 700);
  const low = await a.page.$eval('#dlgOverlay .modal', m => { m.scrollTop = 0; const b = m.querySelector('.modal-actions .btn').getBoundingClientRect(); const inView = b.top >= 0 && b.bottom <= innerHeight; m.scrollTop = 1e6; return { inView, scrolled: m.scrollTop, wide: m.scrollWidth <= m.clientWidth }; });
  assert.ok(low.inView && low.scrolled > 0 && low.wide, JSON.stringify(low));
  assert.deepEqual(a.errors, []);
  await kill(a.app);
  /* closed while GitHub is still being asked: the late answer opens nothing */
  const b = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, changelog: FAKE_LOG, changelogDelay: 3000 }) });
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await b.page.click('[data-dlg-answer="news"]');
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-checking');
  await b.page.keyboard.press('Escape');
  await sleep(3500);
  assert.equal(await b.page.$('#dlgOverlay.open'), null);
  await kill(b.app);
  /* one version with 5 items and the general line: 5 items, the general line apart */
  const five = [1, 2, 3, 4, 5].map(i => 'Item ' + i);
  const c = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, notes: five.concat(GENERAL).map(i => '- ' + i).join('\n') }) });
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await c.page.click('[data-dlg-answer="news"]');
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-update');
  assert.deepEqual(await newsShown(c.page), { title: 'What’s new in 9.9.0', versions: [], items: five, general: [GENERAL] });
  await kill(c.app);
});

t('a downloaded update installs when PromptJar closes after Later; Restart to update installs and opens it again', async () => {
  const start = async extra => {
    const log = path.join(tmp, 'installs' + (++n));
    const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, installLog: log, ...extra }) });
    await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
    return { ...a, installs: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []) };
  };
  const exit = a => exited(a.app, 8000);
  /* [silent, open again afterwards] */
  const a = await start();
  await a.page.click('[data-dlg-answer="later"]');
  await closeNormally(a.app);
  assert.deepEqual(a.installs(), [[true, false]], 'Later: installed on close, not opened again');
  const b = await start();
  const gone = exit(b);
  await b.page.click('[data-dlg-answer="restart"]');
  assert.equal(await gone, true, 'the app closed');
  assert.deepEqual(b.installs(), [[true, true]], 'Restart: installed and opened again');
  /* Restart to update, but the window stays open (unsaved changes): a later ordinary close installs without opening it again */
  const c = await start();
  await c.page.click('[data-dlg-answer="later"]');
  await sleep(500); /* the first save is done */
  fs.rmSync(c.file); fs.mkdirSync(c.file); /* from now on every save fails */
  await c.page.click('[data-star="starter-2"]');
  await c.page.waitForFunction(() => /Not saved/.test(document.querySelector('#saved').textContent));
  await menuClick(c, 'check-updates');
  await c.page.click('#dlgOverlay.open [data-dlg-answer="restart"]');
  await c.page.waitForSelector('#askOverlay.open');
  await c.page.click('#askNo');
  assert.deepEqual(c.installs(), []);
  fs.rmdirSync(c.file); /* saving works again */
  await c.page.waitForFunction(() => /Saved on this computer/.test(document.querySelector('#saved').textContent), null, { timeout: 12000 });
  await closeNormally(c.app);
  assert.deepEqual(c.installs(), [[true, false]], 'the cancelled restart is forgotten');
  /* an installer that can't start: PromptJar still quits (closeNormally fails if it keeps running) */
  const d = await start({ stuck: true });
  await d.page.click('[data-dlg-answer="later"]');
  await closeNormally(d.app);
  assert.equal(d.installs().length, 1);
  /* Windows is shutting down: nothing is installed */
  const e = await start();
  await e.page.click('[data-dlg-answer="later"]');
  await e.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].emit('query-session-end'); });
  await closeNormally(e.app);
  assert.deepEqual(e.installs(), []);
});

t('portable copy: the automatic check says a new version is out, with its notes, and one click downloads the new portable file', async () => {
  const a = await launch(null, { PORTABLE_EXECUTABLE_DIR: tmp, PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, notes: FAKE_NOTES }) });
  await a.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-update', { timeout: 10000 });
  const txt = await dlgText(a.page);
  assert.match(txt, /PromptJar 9\.9\.0 is here/);
  assert.match(txt, /portable copy doesn’t update itself/);
  assert.match(await a.page.textContent('.whats-new'), /Faster search/);
  assert.deepEqual(await a.page.$$eval('#dlgActions .btn', b => b.map(x => x.textContent)), ['Later', 'Release page', 'Download 9.9.0']);
  await a.page.click('[data-dlg-answer="download"]');
  await sleep(200);
  assert.deepEqual(await a.app.evaluate(() => global.__opened), ['https://github.com/alistotleLB/promptjar/releases/download/v9.9.0/PromptJar-9.9.0-portable.exe']);
  /* nothing is downloaded, and About says where to get it */
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  assert.match(await a.page.textContent('.about-upd-text'), /9\.9\.0 is out\. This portable copy doesn’t update itself/);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('portable copy: What is new lists every version since this one', async () => {
  const a = await launch(null, { PORTABLE_EXECUTABLE_DIR: tmp, PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, notes: FAKE_NOTES, changelog: FAKE_LOG, changelogDelay: 1500 }) });
  const ver = await a.app.evaluate(({ app }) => app.getVersion());
  await sleep(1200); /* found, but the CHANGELOG isn't here yet: checking again must not start a second round */
  await menuClick(a, 'check-updates');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-update', { timeout: 10000 });
  assert.deepEqual(await newsShown(a.page), FAKE_LOG_SHOWN(ver));
  await a.page.click('[data-dlg-answer="later"]');
  await sleep(2500);
  assert.equal(await a.page.$('#dlgOverlay.open'), null, 'offered once');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('the automatic check downloads quietly and then offers Restart to update', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300 }) });
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await a.page.click('[data-dlg-answer="news"]');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-update');
  assert.match(await a.page.textContent('.whats-new'), /No details were written/);
  assert.ok(await a.page.$('[data-dlg-answer="github"]'));
  await a.page.keyboard.press('Escape');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('up to date and could-not-check messages are PromptJar windows too', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '0.0.0-same', autoDelay: 600000 }) });
  const ver = await a.app.evaluate(({ app }) => app.getVersion());
  await kill(a.app);
  const b = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: ver, autoDelay: 600000 }) });
  await menuClick(b, 'check-updates');
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-ok');
  assert.match(await dlgText(b.page), /up to date/);
  await b.page.click('[data-dlg-answer="ok"]');
  await kill(b.app);
  const c = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ fail: 'getaddrinfo ENOTFOUND github.com', autoDelay: 600000 }) });
  await menuClick(c, 'check-updates');
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-warn');
  assert.match(await dlgText(c.page), /couldn’t reach GitHub/);
  await kill(c.app);
});

t('after an update, the first start shows every version since the old one, once; About and Help open the same list again; never on a fresh install', async () => {
  const fresh = path.join(tmp, 'profile-fresh');
  const f = await launch(null, null, fresh);
  const ver = await f.app.evaluate(({ app }) => app.getVersion());
  await sleep(1500);
  assert.equal(await f.page.$('#dlgOverlay.open'), null);
  await kill(f.app);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fresh, 'promptjar-settings.json'), 'utf8')).lastVersion, ver);
  /* what the shipped CHANGELOG says, newest first */
  const log = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').split(/^## /m).slice(1).map(s => ({ version: s.split(' ')[0], items: s.split(/\r?\n/).filter(l => l.startsWith('- ')).map(l => l.slice(2)) }));
  const since = v => { const newer = log.slice(0, log.findIndex(c => c.version === v)).map(c => ({ ...c, items: c.items.filter(i => i !== GENERAL) })).filter(c => c.items.length);
    return { title: 'What’s new since ' + v, versions: newer.map(c => 'Version ' + c.version), items: newer.flatMap(c => c.items), general: [GENERAL] }; };
  assert.ok(since('0.4.0').versions.length >= 2);
  const own = { title: 'What’s new in ' + ver, versions: [], items: log[0].items.filter(i => i !== GENERAL || log[0].items.length === 1), general: log[0].items.length > 1 && log[0].items.includes(GENERAL) ? [GENERAL] : [] };
  for (const [before, want] of [
    [{ autoUpdate: true, lastVersion: '0.4.0' }, since('0.4.0')], /* several versions skipped */
    [{ autoUpdate: true }, since('0.3.0')], /* 0.3.0 had no lastVersion */
    [{ autoUpdate: true, lastVersion: log[1].version, updatedFrom: '0.2.0' }, own], /* one version; an older update is forgotten */
    ['{ damaged', own], /* nobody knows which version it was */
  ]) {
    const profile = fs.mkdtempSync(path.join(tmp, 'profile-after-'));
    fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), typeof before === 'string' ? before : JSON.stringify(before));
    const a = await launch(null, null, profile);
    await a.page.waitForSelector('#dlgOverlay.open .dlg-k-updated', { timeout: 5000 });
    assert.match(await dlgText(a.page), new RegExp('Welcome to PromptJar ' + ver.replace(/\./g, '\\.')));
    assert.deepEqual(await newsShown(a.page), want);
    await a.page.click('[data-dlg-answer="ok"]');
    await kill(a.app);
    const b = await launch(null, null, profile);
    await sleep(1500);
    assert.equal(await b.page.$('#dlgOverlay.open'), null);
    await menuClick(b, 'whats-new');
    await b.page.waitForSelector('#dlgOverlay.open .dlg-k-updated');
    assert.deepEqual(await newsShown(b.page), want, 'the same list again from Help');
    await b.page.keyboard.press('Escape');
    await menuClick(b, 'about');
    await b.page.click('#dlgOverlay.open [data-dlg-answer="news"]');
    await b.page.waitForSelector('#dlgOverlay.open .dlg-k-updated');
    assert.deepEqual(await newsShown(b.page), want, 'and from About');
    assert.deepEqual(b.errors, []);
    await kill(b.app);
  }
});

/* theme: Playwright pretends the system is light unless told otherwise, so these tests switch that off */
const bodyBg = page => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT_BG = 'rgb(255, 246, 238)', DARK_BG = 'rgb(22, 23, 29)';
const themeChecked = a => a.app.evaluate(({ Menu }) => ['system', 'light', 'dark'].find(t => Menu.getApplicationMenu().getMenuItemById('theme-' + t).checked));
const waitBg = async (page, want) => { for (let i = 0; i < 40 && (await bodyBg(page)) !== want; i++) await sleep(50); assert.equal(await bodyBg(page), want); };

t('theme button cycles Match Windows, Light, Dark and is remembered', async () => {
  const profile = path.join(tmp, 'theme-profile'), data = path.join(tmp, 'theme-data');
  let a = await launch(data, null, profile);
  await a.page.emulateMedia({ colorScheme: null });
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Match Windows');
  await a.page.click('#themeBtn');
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Light');
  await waitBg(a.page, LIGHT_BG);
  await a.page.click('#themeBtn');
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Dark');
  await waitBg(a.page, DARK_BG);
  assert.equal(await themeChecked(a), 'dark');
  await closeNormally(a.app);
  a = await launch(data, null, profile);
  await a.page.emulateMedia({ colorScheme: null });
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Dark');
  await waitBg(a.page, DARK_BG);
  assert.equal(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor()), '#16171D');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('theme menu click changes the page live, and Match Windows follows the system', async () => {
  const a = await launch();
  await a.page.emulateMedia({ colorScheme: null });
  const osDark = await a.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
  await waitBg(a.page, osDark ? DARK_BG : LIGHT_BG);
  await menuClick(a, 'theme-dark');
  await waitBg(a.page, DARK_BG);
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Dark');
  await menuClick(a, 'theme-light');
  await waitBg(a.page, LIGHT_BG);
  await menuClick(a, 'theme-system');
  /* the system going dark or light (stands in for Windows' own switch) */
  await a.page.emulateMedia({ colorScheme: 'dark' });
  await waitBg(a.page, DARK_BG);
  await a.page.emulateMedia({ colorScheme: 'light' });
  await waitBg(a.page, LIGHT_BG);
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Match Windows');
  await kill(a.app);
});

t('dark focus is one thin cream ring (search and every control)', async () => {
  const a = await launch();
  await a.page.emulateMedia({ colorScheme: null });
  await menuClick(a, 'theme-dark');
  await waitBg(a.page, DARK_BG);
  await a.page.keyboard.press('Control+k');
  const ring = sel => a.page.evaluate(s => { const c = getComputedStyle(document.querySelector(s)); return [c.outlineWidth, c.outlineOffset]; }, sel);
  assert.deepEqual(await ring('.search'), ['2px', '2px']);
  await a.page.focus('#themeBtn'); await a.page.keyboard.press('Shift+Tab'); await a.page.keyboard.press('Tab');
  assert.deepEqual(await ring('#themeBtn'), ['2px', '2px']);
  await kill(a.app);
});

t('the selected jar edit pencil shows fully when it has keyboard focus', async () => {
  const a = await launch();
  await a.page.click('.jar-row .nav-btn');
  await a.page.focus('.jar-row:has(.nav-btn[aria-current="true"]) .nav-btn');
  await a.page.keyboard.press('Tab');
  const o = await a.page.evaluate(() => { const e = document.activeElement; return [e.classList.contains('jar-edit'), getComputedStyle(e).opacity]; });
  assert.deepEqual(o, [true, '1']);
  await kill(a.app);
});

t('a junk theme in the settings file opens as Match Windows', async () => {
  const profile = path.join(tmp, 'theme-junk');
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify({ theme: 'blue' }));
  const a = await launch(null, null, profile);
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Match Windows');
  assert.equal(await themeChecked(a), 'system');
  await kill(a.app);
});

t('a message never covers a half-typed form: it waits until the form closes', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Half typed');
  await menuClick(a, 'about');
  await sleep(300);
  assert.equal(await a.page.$('#dlgOverlay.open'), null);
  assert.equal(await a.page.inputValue('#eName'), 'Half typed');
  await a.page.click('#editOverlay [data-close]:not(.x)');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  await kill(a.app);
});

t('test runs stay out of the way: the window is visible but never focused; the optional quiet switch makes it see-through and unfocusable', async () => {
  const look = a => a.app.evaluate(({ BrowserWindow }) => { const x = BrowserWindow.getAllWindows()[0]; return { visible: x.isVisible(), opacity: x.getOpacity(), focusable: x.isFocusable(), focused: x.isFocused() }; });
  const settle = async (a, opacity) => { let w; for (let i = 0; i < 100; i++) { w = await look(a); if (w.visible && w.opacity === opacity) break; await sleep(100); } return w; }; /* shown on ready-to-show, opaque once it is behind the others */
  const a = await launch(null, { PROMPTJAR_TEST_QUIET: '' });
  assert.deepEqual(await settle(a, 1), { visible: true, opacity: 1, focusable: true, focused: false });
  await kill(a.app);
  const b = await launch(null, { PROMPTJAR_TEST_QUIET: '1' });
  assert.deepEqual(await settle(b, 0), { visible: true, opacity: 0, focusable: false, focused: false });
  await kill(b.app);
});

/* ---------- first-run tour ---------- */
const tourText = page => page.textContent('#tourCard');
t('tour: a fresh install shows it once; Next walks five real controls; Let’s go ends it; never again on the next start', async () => {
  const profile = path.join(tmp, 'tour-fresh');
  const a = await launch(null, { PROMPTJAR_TEST_NO_TOUR: '' }, profile);
  await a.page.waitForSelector('#tourOverlay.open');
  assert.match(await tourText(a.page), /1 of 5.*prompts, GitHub projects \(gits\) and websites/s);
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'tourNext');
  assert.ok(await a.page.locator('#tourBack').isHidden());
  /* the ring sits on the control the step names */
  const hugs = sel => a.page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(), g = document.querySelector('#tourRing').getBoundingClientRect(); return g.left <= r.left && g.top <= r.top && g.right >= r.right && g.bottom >= r.bottom; }, sel);
  assert.ok(await hugs('.section-switch'));
  for (const [n, sel] of [[2, '.jars-block'], [3, '.split'], [4, '.search'], [5, '#grid .card .cbtn']]) {
    await a.page.click('#tourNext');
    assert.match(await tourText(a.page), new RegExp(n + ' of 5'));
    for (let i = 0; i < 30 && !(await hugs(sel)); i++) await sleep(100); /* the ring slides there */
    assert.ok(await hugs(sel), sel);
  }
  await a.page.click('#tourBack');
  assert.match(await tourText(a.page), /4 of 5/);
  await a.page.click('#tourNext');
  assert.equal(await a.page.textContent('#tourNext'), 'Let’s go');
  assert.ok(await a.page.locator('#tourSkip').isHidden());
  await a.page.click('#tourNext');
  await a.page.waitForSelector('#tourOverlay:not(.open)', { state: 'attached' });
  assert.deepEqual(a.errors, []);
  await closeNormally(a.app);
  const b = await launch(a.dataDir, { PROMPTJAR_TEST_NO_TOUR: '' }, profile);
  await sleep(800);
  assert.equal(await b.page.locator('#tourOverlay.open').count(), 0, 'shown once only');
  await kill(b.app);
});

t('side panel: opens beside the cards and marks the card; Edit keeps it open and up to date; Escape closes it', async () => {
  const prof = path.join(tmp, 'panel-profile');
  const a = await launch(null, {}, prof);
  await a.page.click('[data-open="starter-2"]');
  assert.ok(await a.page.locator('#viewOverlay.open').isVisible());
  assert.ok(await a.page.locator('.app.has-panel').count());
  assert.equal(await a.page.getAttribute('#grid .card.sel', 'data-key'), 'p:starter-2');
  assert.equal(await a.page.locator('.overlay.open').count(), 0, 'not a dialog');
  /* the cards stay usable: another card replaces the panel's prompt */
  await a.page.click('[data-open="starter-1"]');
  assert.equal(await a.page.getAttribute('#grid .card.sel', 'data-key'), 'p:starter-1');
  await a.page.fill('[data-blank="topic"]', 'tea');
  /* the panel's star is the prompt's own */
  const fav = await a.page.evaluate(() => window.__pj.lib.prompts.find(p => p.id === 'starter-1').fav);
  await a.page.click('#vStar');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.find(p => p.id === 'starter-1').fav), !fav);
  assert.equal(await a.page.inputValue('[data-blank="topic"]'), 'tea', 'a redraw keeps what was typed in a blank');
  await a.page.click('#vEdit');
  await a.page.fill('#eName', 'Outline for a video');
  await a.page.click('#eSave');
  assert.equal(await a.page.textContent('#vTitle'), 'Outline for a video');
  assert.ok(await a.page.locator('#viewOverlay.open').isVisible(), 'still open after editing');
  await a.page.focus('#vCopy');
  await a.page.keyboard.press('Escape');
  assert.equal(await a.page.locator('.app.has-panel').count(), 0);
  assert.equal(await a.page.locator('#grid .card.sel').count(), 0);
  assert.equal(await a.page.evaluate(() => document.activeElement.dataset.open), 'starter-1', 'focus goes back to the card');
  /* the Data menu works from the keyboard */
  await a.page.click('#dataBtn');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'backupBtn', 'Data menu: focus on its first item');
  await a.page.keyboard.press('ArrowDown');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'restoreBtn');
  await a.page.keyboard.press('Escape');
  assert.ok(await a.page.locator('#dataMenu').isHidden());
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'dataBtn');
  /* list layout is remembered */
  await a.page.click('[data-section="prompts"]');
  await a.page.click('[data-layout="list"]');
  assert.ok(await a.page.locator('#grid.list').count());
  await closeNormally(a.app);
  const b = await launch(a.dataDir, {}, prof);
  assert.ok(await b.page.locator('#grid.list').count(), 'list layout after a restart');
  assert.equal(await b.page.getAttribute('[data-layout="list"]', 'aria-pressed'), 'true');
  await kill(b.app);
});

t('no title bar: no menu row, and the top strip drags the window', async () => {
  const a = await launch();
  const overlay = await a.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w.isMenuBarVisible(); });
  assert.equal(overlay, false, 'no menu bar row');
  assert.equal(await a.page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).webkitAppRegion || getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region')), 'drag');
  await kill(a.app);
});

t('tour: Escape or Skip closes it at once; Help > Take the tour and About replay it; never after an update', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_NO_TOUR: '' });
  await a.page.waitForSelector('#tourOverlay.open');
  await a.page.keyboard.press('Escape');
  await a.page.waitForSelector('#tourOverlay:not(.open)', { state: 'attached' });
  await a.page.click('[data-section="gits"]');
  await menuClick(a, 'tour');
  await a.page.waitForSelector('#tourOverlay.open');
  assert.equal(await a.page.getAttribute('[data-section="prompts"]', 'aria-pressed'), 'true', 'the tour shows the prompts side');
  await a.page.click('#tourSkip');
  await a.page.waitForSelector('#tourOverlay:not(.open)', { state: 'attached' });
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open');
  await a.page.click('[data-dlg-tour]');
  await a.page.waitForSelector('#tourOverlay.open');
  assert.equal(await a.page.locator('#dlgOverlay.open').count(), 0);
  await kill(a.app);
  /* an existing user (settings file from 0.4.0) updating: no tour */
  const profile = path.join(tmp, 'tour-update'); fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify({ lastVersion: '0.4.0' }));
  const b = await launch(null, { PROMPTJAR_TEST_NO_TOUR: '' }, profile);
  await sleep(1500);
  assert.equal(await b.page.locator('#tourOverlay.open').count(), 0, 'no tour after an update');
  await kill(b.app);
});

/* ---------- 0.5.3: the technical audit of 2026-12-27 ---------- */
const libNow = a => a.page.evaluate(() => JSON.parse(JSON.stringify(window.__pj.lib)));
const askTitle = (a, re) => a.page.waitForFunction(s => { const o = document.querySelector('#askOverlay.open #askTitle'); return o && new RegExp(s).test(o.textContent); }, re.source);
const toastSays = (a, re) => a.page.waitForFunction(s => new RegExp(s).test(document.querySelector('#toastText').textContent), re.source);

t('closing while a failed save is tried again: a change made meanwhile is saved too', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get('pj:save'); let k = 0;
    ipcMain.removeHandler('pj:save');
    ipcMain.handle('pj:save', async (...x) => { k++; if (k === 1) return { ok: false, error: 'locked' }; await new Promise(r => setTimeout(r, 1000)); return real(...x); });
  });
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForSelector('#saved.error');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await sleep(300); /* the second try is running */
  await a.page.click('[data-star="starter-4"]');
  assert.ok(await exited(a.app, 12000), 'it closes');
  assert.deepEqual(readLib(a.file).prompts.filter(p => ['starter-2', 'starter-4'].includes(p.id)).map(p => p.fav), [true, true]);
});

t('closing while a failed save is tried again: a form opened meanwhile keeps the window', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => {
    let k = 0; ipcMain.removeHandler('pj:save');
    ipcMain.handle('pj:save', async () => { k++; if (k === 1) return { ok: false, error: 'locked' }; await new Promise(r => setTimeout(r, 1200)); return { ok: true }; });
  });
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForSelector('#saved.error');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await sleep(150);
  await pick(a.page, 'prompt'); await a.page.fill('#eName', 'Half typed');
  await a.page.waitForSelector('#editOverlay.open .discard-zone:not([hidden])');
  assert.equal(await a.page.inputValue('#eName'), 'Half typed');
  await kill(a.app);
});

t('a cancelled Save never saves the next form (gits and websites)', async () => {
  const a = await launch();
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/slow/one'); await a.page.press('#gUrl', 'Enter');
  await sleep(200);
  await a.page.click('#gitEditOverlay .modal-actions [data-close]');
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/other/half'); await a.page.fill('#gTitle', 'Half typed');
  await sleep(2200);
  assert.equal((await libNow(a)).repos.length, 0);
  assert.equal(await a.page.inputValue('#gTitle'), 'Half typed');
  assert.ok(await a.page.locator('#gitEditOverlay.open').count());
  await a.page.click('#gSave'); /* and the form itself still saves */
  await a.page.waitForFunction(() => window.__pj.lib.repos.length === 1);
  await siteReady;
  await slowDown(a, 'pj:site-info', 1500);
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/page')); await a.page.press('#sUrl', 'Enter');
  await sleep(200);
  await a.page.click('#siteEditOverlay .modal-actions [data-close]');
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/learn')); await a.page.fill('#sTitle', 'Half typed site');
  await sleep(1800);
  assert.equal((await libNow(a)).sites.length, 0);
  assert.equal(await a.page.inputValue('#sTitle'), 'Half typed site');
  await kill(a.app);
});

t('library changed somewhere else: both versions are kept, whichever is chosen, and closing asks first', async () => {
  const other = f => { const l = readLib(f); l.prompts = [{ ...l.prompts[0], title: 'From the other PC' }]; fs.writeFileSync(f, JSON.stringify(l)); };
  const copy = (a, label) => readLib(path.join(a.dataDir, fs.readdirSync(a.dataDir).find(n => n.startsWith('library.' + label + '-'))));
  /* keep what is on screen */
  const a = await launch();
  await sleep(300); other(a.file);
  await a.page.click('[data-star="starter-2"]');
  await askTitle(a, /changed somewhere else/);
  assert.equal(readLib(a.file).prompts[0].title, 'From the other PC', 'nothing written before the answer');
  /* closed without an answer: still nothing written, and the X of the window asks again */
  await a.page.keyboard.press('Escape');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await askTitle(a, /changed somewhere else/);
  await a.page.click('#askNo');
  await waitSaved(a.file, l => l.prompts.length === 11);
  assert.equal(copy(a, 'other-version').prompts[0].title, 'From the other PC');
  await closeNormally(a.app);
  /* open the other version */
  const b = await launch();
  await sleep(300); other(b.file);
  await b.page.click('[data-star="starter-2"]');
  await askTitle(b, /changed somewhere else/);
  await b.page.click('#askYes');
  await b.page.waitForFunction(() => window.__pj.lib.prompts.length === 1);
  assert.equal(await b.page.locator('.card h3', { hasText: 'From the other PC' }).count(), 1);
  assert.equal(copy(b, 'this-version').prompts.find(p => p.id === 'starter-2').fav, true);
  const was = readLib(b.file).prompts[0].fav;
  await b.page.click('[data-star]'); /* saving works again */
  await waitSaved(b.file, l => l.prompts.length === 1 && l.prompts[0].fav === !was);
  await closeNormally(b.app);
});

t('library changed somewhere else while a form is open: the question waits, the typing stays', async () => {
  const a = await launch();
  await sleep(300);
  await slowDown(a, 'pj:save', 2500); /* the answer comes when the form is already open */
  const l = readLib(a.file); l.prompts.pop(); fs.writeFileSync(a.file, JSON.stringify(l));
  await a.page.click('[data-star="starter-2"]');
  await pick(a.page, 'prompt'); await a.page.fill('#eName', 'Still here');
  await a.page.waitForSelector('#saved.error');
  await sleep(300);
  assert.equal(await a.page.inputValue('#eName'), 'Still here');
  assert.ok(await a.page.locator('#editOverlay.open').count());
  await a.page.click('#editOverlay .modal-actions [data-close]');
  await askTitle(a, /changed somewhere else/);
  await kill(a.app);
});

t('restore: if the restored library can not be saved, the old one stays on screen', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:save'); ipcMain.handle('pj:save', async () => ({ ok: false, error: 'The disk is full.' })); });
  await askRestore(a);
  await a.page.click('#askYes');
  await askTitle(a, /Nothing was replaced/);
  assert.equal((await libNow(a)).prompts.length, 11);
  await kill(a.app);
});

t('closing waits for a backup that is still being written', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => { global.done = false; ipcMain.removeHandler('pj:export'); ipcMain.handle('pj:export', async () => { await new Promise(r => setTimeout(r, 1500)); global.done = true; return { ok: true, name: 'x.json' }; }); });
  await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
  await sleep(200);
  const t0 = Date.now();
  await closeNormally(a.app);
  assert.ok(Date.now() - t0 > 1000, 'it waited');
});

t('a page crash opens the page again with the saved library and says so', async () => {
  const a = await launch();
  await a.page.click('[data-star="starter-2"]');
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-2').fav);
  await a.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
  let title = '';
  for (let i = 0; i < 60 && !/start its page again\|11/.test(title); i++) { await sleep(150); title = await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('(document.querySelector("#dlgOverlay.open #dlgTitle") || {}).textContent + "|" + document.querySelectorAll("#grid .card").length')).catch(() => ''); }
  assert.match(title, /start its page again\|11/);
  await kill(a.app);
});

t('changing the link takes out the old title and description, never what was typed', async () => {
  await siteReady;
  const a = await launch();
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/page'));
  await a.page.waitForFunction(() => document.querySelector('#sDesc').value === 'Free fonts for video titles');
  await a.page.fill('#sTitle', 'My own title');
  await a.page.fill('#sUrl', S('/missing'));
  await a.page.waitForSelector('#sLookup.warn');
  assert.deepEqual([await a.page.inputValue('#sTitle'), await a.page.inputValue('#sDesc')], ['My own title', '']);
  await a.page.fill('#sUrl', 'https://a.example/?q=' + 'x'.repeat(2100));
  await a.page.waitForFunction(() => /too long/.test(document.querySelector('#sLookup').textContent));
  assert.equal((await a.page.inputValue('#sUrl')).length, 2121, 'nothing is cut off');
  await kill(a.app);
});

t('a renamed GitHub project is saved under its new name with its stars, and spotted as a duplicate', async () => {
  const a = await launch();
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/old/name');
  await a.page.waitForFunction(() => /called neworg\/newname now/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave');
  await a.page.waitForFunction(() => window.__pj.lib.repos.length === 1);
  const r = (await libNow(a)).repos[0];
  assert.deepEqual([r.owner, r.repo, r.stars], ['neworg', 'newname', 77]);
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/old/name');
  await a.page.waitForSelector('#gDup:not([hidden])');
  await kill(a.app);
});

t('switching form keeps what was typed; "Show saved one" asks before throwing it away', async () => {
  await siteReady;
  const a = await launch();
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', S('/learn')); await a.page.fill('#gNote', 'Why I saved it');
  await a.page.click('#gToSite');
  assert.equal(await a.page.inputValue('#sNote'), 'Why I saved it');
  await a.page.waitForSelector('#sLookup.ok');
  await a.page.click('#sSave');
  await a.page.waitForFunction(() => window.__pj.lib.sites.length === 1);
  await pick(a.page, 'site');
  await a.page.fill('#sNote', 'Another note'); await a.page.fill('#sUrl', S('/learn'));
  await a.page.click('#sDupOpen');
  await a.page.click('#siteEditOverlay .discard-zone:not([hidden]) [data-keep]');
  assert.equal(await a.page.inputValue('#sNote'), 'Another note');
  await a.page.click('#sDupOpen');
  await a.page.click('#siteEditOverlay .discard-zone:not([hidden]) [data-discard]');
  await a.page.waitForSelector('#siteViewOverlay.open');
  await pick(a.page, 'site'); /* only a link: nothing to ask */
  await a.page.fill('#sUrl', S('/learn'));
  await a.page.click('#sDupOpen');
  await a.page.waitForSelector('#siteEditOverlay:not(.open)', { state: 'attached' });
  await kill(a.app);
});

t('editing a bookmark while its details are fetched keeps both the edit and the details', async () => {
  await siteReady;
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 's1', url: S('/slow-page'), title: 'Mine', jarId: 's-tools', needsInfo: true }];
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('[data-section="sites"]');
  await a.page.click('[data-sopen="s1"]'); await a.page.click('#svEdit');
  assert.equal((await libNow(a)).sites[0].needsInfo, true, 'the form is open before the details arrive');
  await a.page.waitForFunction(() => window.__pj.lib.sites[0].description, null, { timeout: 15000 });
  await a.page.fill('#sNote', 'my note'); await a.page.click('#sSave');
  await a.page.waitForFunction(() => window.__pj.lib.sites[0].note === 'my note');
  const s = (await libNow(a)).sites[0];
  assert.deepEqual([s.title, s.description, !!s.image, s.needsInfo], ['Mine', 'Free fonts for video titles', true, false]);
  await kill(a.app);
});

t('bookmark details that can not be fetched: PromptJar says how many and tries again when asked', async () => {
  await siteReady;
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 's1', url: S('/comes-back'), title: '127.0.0.1', jarId: 's-tools', needsInfo: true }];
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('[data-section="sites"]');
  await a.page.waitForFunction(() => /Couldn’t get the details of 1 website/.test(document.querySelector('#fillText').textContent), null, { timeout: 15000 });
  assert.equal((await libNow(a)).sites[0].needsInfo, true, 'still waiting for the next start');
  SITE_FILES['/comes-back'] = ['text/html', '<title>Back</title><meta name="description" content="Here again">'];
  await a.page.click('#fillPause');
  await a.page.waitForFunction(() => window.__pj.lib.sites[0].description === 'Here again');
  assert.equal((await libNow(a)).sites[0].title, '127.0.0.1', 'a bookmark named like its address keeps that name');
  await a.page.waitForSelector('#fillStatus', { state: 'hidden' });
  await kill(a.app);
});

t('an unreadable bookmarks file is not shown as "no bookmarks"', async () => {
  const dir = await fakeBookmarks();
  fs.writeFileSync(path.join(dir, 'Google', 'Chrome', 'User Data', 'Default', 'Bookmarks'), '{ broken');
  const a = await launch(null, { PROMPTJAR_BOOKMARKS_DIR: dir });
  await a.page.click('[data-section="sites"]'); await a.page.click('#importBtn');
  await a.page.waitForFunction(() => /couldn’t read the bookmarks/.test(document.querySelector('#iList').textContent));
  await kill(a.app);
});

t('copying twice quickly brings the copy icon back; opening the same prompt again keeps the blanks', async () => {
  const a = await launch();
  await a.page.evaluate(() => { navigator.clipboard.writeText = async () => {}; });
  await pick(a.page, 'prompt'); await a.page.fill('#eName', 'No blanks'); await a.page.fill('#eText', 'Just text'); await a.page.click('#eSave');
  const b = a.page.locator('[data-copy]').first(), was = await b.innerHTML();
  await b.click(); await sleep(400); await b.click();
  await a.page.waitForFunction(() => !document.querySelector('.cbtn.done'), null, { timeout: 5000 });
  assert.equal(await b.innerHTML(), was);
  await a.page.click('[data-open="starter-1"]'); await a.page.fill('#b0', 'typed');
  await a.page.click('[data-open="starter-1"]');
  assert.equal(await a.page.inputValue('#b0'), 'typed');
  await a.page.click('[data-open="starter-3"]'); await a.page.click('[data-open="starter-1"]');
  assert.equal(await a.page.inputValue('#b0'), '');
  await kill(a.app);
});

t('a link Windows can not open says so and does not count as used', async () => {
  const a = await launch();
  await a.app.evaluate(({ shell }) => { shell.openExternal = async () => { throw new Error('no browser'); }; });
  await pick(a.page, 'git'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); await a.page.waitForSelector('#gLookup.ok'); await a.page.click('#gSave');
  await a.page.click('[data-rgo]');
  await toastSays(a, /couldn’t open your browser/);
  assert.equal((await libNow(a)).repos[0].lastUsed, 0);
  await kill(a.app);
});

t('update: a failed download is told when its window was opened by hand; Later is not asked again by the automatic check', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 100, downloadFail: 'broken' }) });
  await a.page.waitForFunction(() => true); await sleep(650);
  await menuClick(a, 'check-updates');
  await a.page.waitForFunction(() => /didn’t download/.test((document.querySelector('#dlgOverlay.open #dlgTitle') || {}).textContent || ''), null, { timeout: 8000 });
  await kill(a.app);
  const b = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 4500 }) });
  await menuClick(b, 'check-updates');
  await b.page.click('.dlg-k-ready [data-dlg-answer="later"]');
  await sleep(4500);
  assert.equal(await b.page.locator('#dlgOverlay.open').count(), 0);
  await kill(b.app);
});

t('update: an installer that did not work is explained at the next start', async () => {
  const profile = path.join(tmp, 'install-failed'), log = path.join(tmp, 'relaunch' + (++n));
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 100, stuck: true, installLog: log }) }, profile);
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await a.page.click('[data-dlg-answer="restart"]');
  assert.ok(await exited(a.app, 15000));
  assert.match(fs.readFileSync(log, 'utf8'), /"relaunch"/, 'PromptJar opens again by itself');
  const b = await launch(a.dataDir, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 100 }) }, profile);
  await b.page.waitForFunction(() => /9\.9\.0 didn’t install/.test((document.querySelector('#dlgOverlay.open #dlgTitle') || {}).textContent || ''));
  await b.page.click('[data-dlg-answer="later"]');
  await sleep(1500);
  assert.equal(await b.page.locator('#dlgOverlay.open').count(), 0, 'not offered again this time');
  await kill(b.app);
});

t('About has the switch for automatic update checks, and it is remembered', async () => {
  const profile = path.join(tmp, 'auto-switch'), env = { PROMPTJAR_TEST_UPDATE: JSON.stringify({ autoDelay: 600000 }) };
  const a = await launch(null, env, profile);
  await a.page.click('#aboutBtn');
  await a.page.click('.about-auto');
  await a.page.waitForFunction(() => !document.querySelector('[data-dlg-auto]').checked);
  assert.equal(await a.page.isChecked('[data-dlg-auto]'), false);
  await sleep(200); await kill(a.app);
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'promptjar-settings.json'), 'utf8')).autoUpdate, false);
});

t('What’s new that never got on screen comes back at the next start', async () => {
  const profile = path.join(tmp, 'news-twice'); fs.mkdirSync(profile, { recursive: true });
  const f = path.join(profile, 'promptjar-settings.json');
  fs.writeFileSync(f, JSON.stringify({ lastVersion: '0.4.0' }));
  let noted = false; /* it is on record as due before it is on screen */
  const watch = setInterval(() => { try { if (JSON.parse(fs.readFileSync(f, 'utf8')).newsDue === true) noted = true; } catch (e) { /* mid-write */ } }, 5);
  const a = await launch(null, {}, profile);
  clearInterval(watch); assert.ok(noted);
  await kill(a.app);
  fs.writeFileSync(f, JSON.stringify({ lastVersion: require('../package.json').version, updatedFrom: '0.4.0', newsDue: true })); /* closed before it showed */
  const b = await launch(null, {}, profile);
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-updated');
  await sleep(200); await kill(b.app);
  const c = await launch(null, {}, profile);
  await sleep(1500);
  assert.equal(await c.page.locator('#dlgOverlay.open').count(), 0, 'only once');
  await kill(c.app);
});

t('a message from the app waits while you are typing in a blank', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 600000 }) });
  await a.page.click('[data-open="starter-1"]');
  await a.page.locator('#b0').pressSequentially('home coffee', { delay: 20 });
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('pj:dialog', { id: 99, kind: 'info', title: 'Hello', buttons: [{ id: 'ok', label: 'OK' }] }));
  await sleep(500);
  assert.equal(await a.page.locator('#dlgOverlay.open').count(), 0);
  await a.page.waitForSelector('#dlgOverlay.open', { timeout: 6000 });
  assert.equal(await a.page.inputValue('#b0'), 'home coffee');
  await kill(a.app);
});

t('thousands of items: search stays quick, and scrolling brings the rest', async () => {
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = Array.from({ length: 3000 }, (_, i) => ({ id: 's' + i, url: 'https://ex' + i + '.example/', title: 'Site ' + i, description: 'words here ' + i, jarId: 's-tools', created: i }));
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('[data-section="sites"]');
  assert.equal(await a.page.textContent('#count'), '3000');
  const ms = await a.page.evaluate(() => { const q = document.querySelector('#q'), o = []; for (const v of ['s', 'si', 'sit', 'site']) { const t = performance.now(); q.value = v; q.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; o.push(performance.now() - t); } return o; });
  console.log('     search with 3,000 websites: ' + ms.map(x => Math.round(x)).join(', ') + ' ms per letter');
  assert.ok(Math.max(...ms.slice(1)) < 120, ms.join());
  await a.page.click('[data-section="sites"]'); /* ends the search */
  assert.equal(await a.page.inputValue('#q'), '');
  for (let i = 0; i < 80 && await a.page.locator('#grid .card').count() < 3000; i++) await a.page.evaluate(async () => { const m = document.querySelector('.main'); m.scrollTop = m.scrollHeight; await new Promise(r => setTimeout(r, 30)); });
  assert.equal(await a.page.locator('#grid .card').count(), 3000);
  await kill(a.app);
});

t('a start whose load fails shows a stand-in that can not be changed or saved over the real library', async () => {
  const a = await launch();
  await waitSaved(a.file, l => l.prompts.length === 11);
  const before = fs.readFileSync(a.file, 'utf8');
  for (const how of ['throws', 'nothing']) {
    await a.app.evaluate(({ ipcMain }, how) => { ipcMain.removeHandler('pj:load'); ipcMain.handle('pj:load', async () => { if (how === 'throws') throw new Error('no'); }); }, how);
    await a.page.reload();
    await a.page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'));
    assert.equal(await a.page.locator('.card').count(), 0);
    if (how === 'throws') assert.match(await a.page.textContent('#noticeText'), /couldn’t load your prompts/);
    await pick(a.page, 'prompt');
    await toastSays(a, /can’t save changes/);
    assert.equal(await a.page.locator('.overlay.open').count(), 0);
    /* a backup of the stand-in would hold nothing, and could replace a good one */
    await a.app.evaluate(({ ipcMain }) => { global.__exports = 0; ipcMain.removeHandler('pj:export'); ipcMain.handle('pj:export', async () => { global.__exports++; return { ok: true, name: 'x' }; }); });
    await a.page.click('#dataBtn'); await a.page.click('#backupBtn');
    await toastSays(a, /nothing to back up/);
    assert.equal(await a.app.evaluate(() => global.__exports), 0);
    await chooseBackup(a, require('../electron/store.cjs').defaultLibrary(), '../other-' + n + '.json'); /* looking is possible, replacing isn't */
    await a.page.click('#checkOverlay.open #checkRestore');
    await a.page.waitForFunction(() => /can’t replace it now/.test(document.querySelector('#askOverlay.open #askDetail').textContent));
    await a.page.click('#askYes');
    await sleep(700);
    assert.equal(fs.readFileSync(a.file, 'utf8'), before, how);
  }
  await closeNormally(a.app);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
});

t('a backup saved through a folder shortcut can not replace the library itself', async () => {
  const a = await launch();
  await waitSaved(a.file, l => l.prompts.length === 11);
  const link = path.join(tmp, 'shortcut' + (++n)); fs.symlinkSync(a.dataDir, link, 'junction');
  const before = fs.readFileSync(a.file, 'utf8');
  const r = await a.app.evaluate(async ({ dialog, ipcMain, BrowserWindow }, [f, lib]) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    return ipcMain._invokeHandlers.get('pj:export')({ sender: wc, senderFrame: wc.mainFrame }, JSON.parse(lib));
  }, [path.join(link, 'LIBRARY.json'), before]);
  assert.equal(r.ok, false); assert.match(r.error, /the file PromptJar works in/);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
  fs.unlinkSync(link);
  await kill(a.app);
});

t('Windows shutting down while two versions wait for a choice: neither is written over, and the next start says so', async () => {
  const a = await launch();
  await sleep(400);
  const l = readLib(a.file); l.prompts = [{ ...l.prompts[0], title: 'From the other PC' }]; fs.writeFileSync(a.file, JSON.stringify(l));
  await a.page.click('[data-star="starter-2"]');
  await askTitle(a, /changed somewhere else/);
  await a.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.emit('query-session-end', {}); w.emit('session-end', {}); });
  /* what is on screen was already safe when the question came up: a real shutdown may give no time at all */
  const held = p => fs.readdirSync(p).filter(x => x.startsWith('unsaved-version-'));
  assert.equal(held(a.profile).length, 1);
  assert.equal(readLib(path.join(a.profile, held(a.profile)[0])).prompts.find(p => p.id === 'starter-2').fav, true);
  await kill(a.app);
  assert.equal(readLib(a.file).prompts[0].title, 'From the other PC');
  /* the next start also has a repair to tell about: both are said */
  const l2 = readLib(a.file); l2.sites = [5]; fs.writeFileSync(a.file, JSON.stringify(l2));
  const b = await launch(a.dataDir, {}, a.profile);
  assert.match(await b.page.textContent('#noticeText'), /damaged.*before you chose which version to keep.*library\.this-version-/);
  const copies = fs.readdirSync(a.dataDir).filter(x => x.startsWith('library.this-version-'));
  assert.equal(copies.length, 1);
  assert.equal(readLib(path.join(a.dataDir, copies[0])).prompts.find(p => p.id === 'starter-2').fav, true);
  assert.deepEqual(held(a.profile), []);
  assert.equal(await b.page.locator('.card').count(), 1);
  await kill(b.app);
});

t('closing during a restore that fails keeps the window open with the reason', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:save'); ipcMain.handle('pj:save', async () => { await new Promise(r => setTimeout(r, 1500)); return { ok: false, error: 'The disk is full.' }; }); });
  await askRestore(a);
  await a.page.click('#askYes');
  await sleep(200);
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await askTitle(a, /Nothing was replaced/);
  await sleep(500);
  assert.equal(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  await kill(a.app);
});

t('Save pressed, link changed, Save pressed again: the second one is saved', async () => {
  const a = await launch();
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/slow/one'); await a.page.press('#gUrl', 'Enter');
  await sleep(100);
  await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); await a.page.press('#gUrl', 'Enter');
  await a.page.waitForFunction(() => window.__pj.lib.repos.length === 1);
  await sleep(1700);
  assert.deepEqual((await libNow(a)).repos.map(r => r.repo), ['whisper']);
  await kill(a.app);
});

t('a saved git or website that gets another link: old filled-in details go or are asked about', async () => {
  await siteReady;
  const a = await launch();
  await pick(a.page, 'git'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); await a.page.waitForSelector('#gLookup.ok'); await a.page.click('#gSave');
  await a.page.click('[data-ropen]'); await a.page.click('#gvEdit');
  await a.page.fill('#gUrl', 'https://github.com/old/name');
  await a.page.waitForSelector('#gMoveZone:not([hidden])'); /* the title was the project's own name: changed along; the description is asked about */
  assert.equal(await a.page.inputValue('#gTitle'), 'newname');
  await a.page.click('#gMoveUse');
  assert.equal(await a.page.inputValue('#gDesc'), 'Moved');
  await a.page.click('#gitEditOverlay .modal-actions [data-close]');
  await pick(a.page, 'site'); await a.page.fill('#sUrl', S('/page')); await a.page.waitForSelector('#sLookup.ok'); await a.page.click('#sSave');
  await a.page.click('[data-sopen]'); await a.page.click('#svEdit');
  await a.page.fill('#sUrl', S('/learn'));
  await a.page.waitForSelector('#sAgainZone:not([hidden])');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'sUrl', 'typing is not interrupted');
  await a.page.press('#sUrl', 'Enter');
  await a.page.waitForFunction(() => document.activeElement.id === 'sAgainUse');
  assert.match((await libNow(a)).sites[0].url, /\/page$/, 'not saved before the answer');
  await a.page.click('#sAgainUse');
  assert.equal(await a.page.inputValue('#sTitle'), 'Learn & grow');
  await kill(a.app);
});

t('a git with its own description that gets another link: asks, and Enter right after pasting does not skip the question', async () => {
  const a = await launch();
  await pick(a.page, 'git'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); await a.page.waitForSelector('#gLookup.ok');
  await a.page.fill('#gDesc', 'Typed by hand'); await a.page.click('#gSave');
  await a.page.click('[data-ropen]'); await a.page.click('#gvEdit');
  await a.page.fill('#gUrl', 'https://github.com/old/name'); await a.page.press('#gUrl', 'Enter');
  await a.page.waitForFunction(() => document.activeElement.id === 'gMoveUse');
  assert.equal((await libNow(a)).repos[0].repo, 'whisper');
  assert.equal(await a.page.inputValue('#gDesc'), 'Typed by hand');
  await a.page.click('#gMoveKeep'); await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos[0].repo !== 'whisper');
  const r = readLib(a.file).repos[0];
  assert.deepEqual([r.title, r.description], ['newname', 'Typed by hand']);
  /* a link that gives nothing: the old description goes only on request */
  await a.page.click('[data-ropen]'); await a.page.click('#gvEdit');
  await a.page.fill('#gUrl', 'https://github.com/nobody/nothing');
  await a.page.waitForSelector('#gMoveZone:not([hidden])');
  await a.page.click('#gMoveUse');
  assert.deepEqual([await a.page.inputValue('#gTitle'), await a.page.inputValue('#gDesc')], ['nothing', '']);
  await kill(a.app);
});

t('closing while a backup that can not be read is opened keeps the window open with the reason', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:import'); ipcMain.handle('pj:import', async () => { await new Promise(r => setTimeout(r, 1500)); return { ok: false, error: 'That file is not a PromptJar backup.' }; }); });
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await sleep(200);
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await askTitle(a, /didn’t work/);
  await sleep(500);
  assert.equal(await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  await kill(a.app);
});

t('a version held safe that can not be put in the PromptJar folder yet is told, and survives the next saves', async () => {
  const a = await launch();
  await kill(a.app);
  const held = path.join(a.profile, 'unsaved-version-123.json');
  fs.writeFileSync(held, '{ not readable');
  const b = await launch(a.dataDir, {}, a.profile);
  assert.match(await b.page.textContent('#noticeText'), /is safe, but couldn’t be put in the PromptJar folder yet/);
  const was = readLib(b.file).prompts.find(p => p.id === 'starter-2').fav;
  await b.page.click('[data-star="starter-2"]');
  await waitSaved(b.file, l => l.prompts.find(p => p.id === 'starter-2').fav === !was);
  await sleep(300);
  assert.ok(fs.existsSync(held));
  await kill(b.app);
});

t('another version that arrives during a restore: the library on screen is held safe, not the backup', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await slowDown(a, 'pj:keep-copy', 1200);
  await askRestore(a);
  await a.page.click('#askYes');
  await sleep(300);
  const l = readLib(a.file); l.prompts = [{ ...l.prompts[0], title: 'From the other PC' }]; fs.writeFileSync(a.file, JSON.stringify(l));
  await askTitle(a, /changed somewhere else/);
  const n = fs.readdirSync(a.profile).find(x => x.startsWith('unsaved-version-'));
  assert.ok(readLib(path.join(a.profile, n)).prompts.length > 2);
  assert.equal(readLib(a.file).prompts[0].title, 'From the other PC');
  await kill(a.app);
});

t('a website with a new link: Look up again still asks; going back to the old link keeps its pictures and its retries', async () => {
  await siteReady;
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 's1', url: S('/busy'), title: 'Busy site', description: 'Mine', jarId: 's-tools', icon: 'abcdef123456.png', needsInfo: true, infoTries: 3 }];
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('[data-section="sites"]'); await a.page.click('[data-sopen="s1"]'); await a.page.click('#svEdit');
  await a.page.fill('#sUrl', S('/gone')); await a.page.waitForSelector('#sAgainZone:not([hidden])');
  await a.page.click('#sAgain');
  await a.page.waitForSelector('#sAgainZone:not([hidden])');
  await a.page.click('#sSave');
  await a.page.waitForFunction(() => document.activeElement.id === 'sAgainUse');
  assert.match((await libNow(a)).sites[0].url, /busy$/);
  await a.page.fill('#sUrl', S('/busy'));
  assert.equal(await a.page.isHidden('#sAgainZone'), true, 'the question about the other link is over at once');
  await a.page.fill('#sNote', 'Later'); await a.page.click('#sSave');
  await a.page.waitForFunction(() => window.__pj.lib.sites[0].note === 'Later');
  const s = (await libNow(a)).sites[0];
  assert.deepEqual([s.title, s.description, s.icon, s.needsInfo, s.infoTries], ['Busy site', 'Mine', 'abcdef123456.png', true, 3]);
  await kill(a.app);
});

t('a description emptied by hand during the lookup stays empty', async () => {
  await siteReady;
  const a = await launch();
  await pick(a.page, 'site'); await a.page.fill('#sUrl', S('/slow-page'));
  await a.page.fill('#sDesc', 'x'); await a.page.fill('#sDesc', '');
  await a.page.waitForSelector('#sLookup.ok');
  assert.equal(await a.page.inputValue('#sDesc'), '');
  assert.ok(await a.page.inputValue('#sTitle'));
  await kill(a.app);
});

t('the safety-copy warning stays while more saves come in', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('pj:save'); ipcMain.handle('pj:save', async () => ({ ok: true, copied: false })); });
  for (const name of ['One', 'Two', 'Three', 'Four']) { await a.page.click('#newJar'); await a.page.fill('#jName', name); await a.page.press('#jName', 'Enter'); await sleep(150); }
  assert.match(await a.page.textContent('#toastText'), /can’t renew its safety copy/);
  await kill(a.app);
});

t('a change that comes in during a restore never lands on top of the restored library', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await slowDown(a, 'pj:keep-copy', 1200);
  await askRestore(a);
  await a.page.click('#askYes');
  await sleep(300);
  await a.page.evaluate(() => { document.querySelector('[data-star="starter-2"]').click(); window.dispatchEvent(new Event('blur')); });
  await waitSaved(a.file, l => l.prompts.length === 2);
  await sleep(800);
  assert.equal(readLib(a.file).prompts.length, 2);
  await kill(a.app);
});

t('"saved" is said once the newest save is on disk', async () => {
  const a = await launch();
  await a.app.evaluate(({ ipcMain }) => { global.__s = 0; ipcMain.removeHandler('pj:save'); ipcMain.handle('pj:save', async () => { const n = ++global.__s; await new Promise(r => setTimeout(r, 900)); return n === 2 ? { ok: false, error: 'the disk is full' } : { ok: true, copied: false }; }); });
  await a.page.evaluate(() => { window.__toasts = []; new MutationObserver(() => window.__toasts.push(document.querySelector('#toastText').textContent)).observe(document.querySelector('#toastText'), { childList: true, characterData: true, subtree: true }); });
  await a.page.click('#newJar'); await a.page.fill('#jName', 'One'); await a.page.press('#jName', 'Enter');
  assert.deepEqual(await a.page.evaluate(() => window.__toasts), []);
  await a.page.click('#newJar'); await a.page.fill('#jName', 'Two'); await a.page.press('#jName', 'Enter');
  await a.page.waitForFunction(() => window.__toasts.length > 0);
  assert.match((await a.page.evaluate(() => window.__toasts))[0], /Couldn’t save/);
  await kill(a.app);
});

t('a site that is busy is tried again; after three starts it still counts, and typing the details yourself ends it', async () => {
  await siteReady;
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 's1', url: S('/busy'), title: 'Busy site', jarId: 's-tools', needsInfo: true, infoTries: 2 }];
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await waitSaved(a.file, x => x.sites[0].infoTries === 3 && x.sites[0].needsInfo);
  await kill(a.app);
  const b = await launch(dir);
  await b.page.click('[data-section="sites"]');
  await b.page.waitForFunction(() => /Couldn’t get the details of 1 website/.test(document.querySelector('#fillText').textContent));
  await b.page.click('[data-sopen="s1"]'); await b.page.click('#svEdit');
  await b.page.fill('#sNote', 'Only a note'); await b.page.click('#sSave');
  await b.page.waitForFunction(() => window.__pj.lib.sites[0].note === 'Only a note');
  assert.deepEqual((({ needsInfo, infoTries }) => [needsInfo, infoTries])((await libNow(b)).sites[0]), [true, 3], 'a note does not end the retries');
  await b.page.click('[data-sopen="s1"]'); await b.page.click('#svEdit');
  await b.page.fill('#sDesc', 'Typed by hand'); await b.page.click('#sSave');
  await b.page.waitForFunction(() => window.__pj.lib.sites[0].needsInfo === false && document.querySelector('#fillStatus').hidden);
  await kill(b.app);
});

t('update: an installer that is gone (antivirus) reopens PromptJar at once', async () => {
  const log = path.join(tmp, 'gone' + (++n));
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 100, installerPath: path.join(tmp, 'not-there.exe'), installLog: log }) });
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await a.page.click('[data-dlg-answer="restart"]');
  assert.ok(await exited(a.app, 4000));
  assert.equal(fs.readFileSync(log, 'utf8').trim(), '"relaunch"', 'the installer was not tried');
});

t('a page that is busy for 4 seconds while closing still saves its last change', async () => {
  const a = await launch();
  await a.page.click('[data-star="starter-2"]');
  await a.page.evaluate(() => { setTimeout(() => { const t = Date.now(); while (Date.now() - t < 4000); }, 0); });
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  assert.ok(await exited(a.app, 20000));
  assert.equal(readLib(a.file).prompts.find(p => p.id === 'starter-2').fav, true);
});

t('Windows shutting down: the last change is saved at once', async () => {
  const a = await launch();
  await sleep(500);
  /* the ordinary save (0.25 s after a change) never comes: only the shutdown can have written it */
  const ms = await a.page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...x) => (ms === 250 ? 0x7fffffff : real(f, ms, ...x)); document.querySelector('[data-star="starter-2"]').click(); return Date.now(); });
  await a.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].emit('query-session-end', {}); });
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-2').fav);
  console.log('     saved ' + (Date.now() - ms) + ' ms after the click');
  await kill(a.app);
});

t('a library that can not be prepared for saving is told, not lost in silence', async () => {
  const a = await launch();
  await a.page.evaluate(() => { const real = window.structuredClone, js = JSON.stringify; window.__bad = true; window.structuredClone = (...x) => { if (window.__bad) throw new RangeError('too big'); return real(...x); }; JSON.stringify = (v, ...r) => { if (window.__bad && v && v.prompts) throw new RangeError('Invalid string length'); return js(v, ...r); }; });
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForSelector('#saved.error');
  await a.page.evaluate(() => { window.__bad = false; });
  await a.page.click('[data-star="starter-4"]');
  await waitSaved(a.file, l => l.prompts.filter(p => ['starter-2', 'starter-4'].includes(p.id)).every(p => p.fav));
  await kill(a.app);
});

t('a prompt with 5,000 blanks opens quickly and is copied whole', async () => {
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  l.prompts[0].text = Array.from({ length: 5000 }, (_, i) => '{blank ' + i + '}').join(' ');
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  const ms = await a.page.evaluate(() => { const t = performance.now(); document.querySelector('[data-open="starter-1"]').click(); document.body.offsetHeight; return performance.now() - t; });
  await a.page.fill('#b0', 'first');
  const typed = await a.page.evaluate(() => { const b = document.querySelector('#b1'), t = performance.now(); b.value = 'x'; b.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return performance.now() - t; });
  console.log('     opened in ' + Math.round(ms) + ' ms, ' + Math.round(typed) + ' ms per letter');
  assert.ok(ms < 1500 && typed < 300, ms + ' ' + typed);
  await a.page.click('#vCopy');
  await a.page.waitForFunction(() => /opied/.test(document.querySelector('#toastText').textContent));
  assert.equal(await a.app.evaluate(() => global.__clip), l.prompts[0].text.replace('{blank 0}', 'first').replace('{blank 1}', 'x'));
  await kill(a.app);
});

/* ---------- usability changes of 0.6.0 ---------- */
const isOpen = (page, id) => page.evaluate(i => document.querySelector(i).classList.contains('open'), id);
const box = (page, sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }, sel);
const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
const setSize = async (a, w, h) => { await a.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), [w, h]); await a.page.waitForFunction(s => innerWidth === s[0] && innerHeight === s[1], [w, h]); };
const newJarIn = async (page, k) => { await page.selectOption('#' + k + 'Jar', { label: '+ Create a new jar…' }); await page.waitForSelector('#' + k + 'NewJar', { state: 'visible' }); };
const chosenJar = (page, k) => page.evaluate(k => document.querySelector('#' + k + 'Jar').selectedOptions[0].textContent, k);

t('new jar while saving a prompt: nothing typed is lost, the new jar is chosen, and the prompt lands in it', async () => {
  const a = await launch();
  await a.page.click('#addBtn');
  await a.page.fill('#eName', 'Weekly teasers'); await a.page.fill('#eDesc', 'For Mondays'); await a.page.fill('#eText', 'Teasers about {the subject}.');
  assert.equal(await a.page.evaluate(() => [...document.querySelector('#eJar').options].at(-1).textContent), '+ Create a new jar…');
  const before = await chosenJar(a.page, 'e');
  await newJarIn(a.page, 'e');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eNewJar', 'the cursor is in the name');
  await a.page.keyboard.press('Enter');
  assert.ok(await a.page.locator('#eNewJarErr').isVisible(), 'an empty name is asked for');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.jars.length), 5);
  await a.page.keyboard.press('Escape');
  assert.ok(await isOpen(a.page, '#editOverlay'), 'Escape leaves only the jar name');
  assert.equal(await chosenJar(a.page, 'e'), before);
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eJar');
  await newJarIn(a.page, 'e');
  await a.page.keyboard.type('قطارات الليل 🚂');
  await a.page.keyboard.press('Enter');
  assert.equal(await chosenJar(a.page, 'e'), 'قطارات الليل 🚂');
  assert.ok(await isOpen(a.page, '#editOverlay'));
  assert.deepEqual([await a.page.inputValue('#eName'), await a.page.inputValue('#eDesc'), await a.page.inputValue('#eText')], ['Weekly teasers', 'For Mondays', 'Teasers about {the subject}.']);
  assert.equal(await a.page.locator('#jars .jar-row', { hasText: 'قطارات الليل 🚂' }).count(), 1, 'it is in the sidebar too');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => { const j = l.jars.find(x => x.name === 'قطارات الليل 🚂'); return j && l.prompts.some(p => p.title === 'Weekly teasers' && p.jarId === j.id); });
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('new jar: a name that exists already chooses that jar; pressed twice makes one jar and saves nothing', async () => {
  const a = await launch();
  await a.page.click('#addBtn');
  await a.page.fill('#eName', 'One'); await a.page.fill('#eText', 'x');
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', '  wRiting ');
  await a.page.click('#eNewJarOk');
  assert.equal(await chosenJar(a.page, 'e'), 'Writing');
  assert.match(await a.page.textContent('#eJarSaid'), /already have/);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.jars.length), 5);
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'Night Trains');
  await a.page.keyboard.press('Enter'); await a.page.keyboard.press('Enter');
  assert.ok(await isOpen(a.page, '#editOverlay'), 'the second Enter does not save the form');
  await sleep(700);
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'Day Trains');
  await a.page.dblclick('#eNewJarOk');
  assert.ok(await isOpen(a.page, '#editOverlay'));
  assert.deepEqual(await a.page.evaluate(() => window.__pj.lib.jars.slice(5).map(j => j.name)), ['Night Trains', 'Day Trains']);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  assert.equal(new Set(await a.page.evaluate(() => window.__pj.lib.jars.map(j => j.color))).size, 7, 'each new jar gets a color of its own');
  await kill(a.app);
});

t('new jar: Save with a name still typed uses it; with an empty name it asks; closing asks before losing it', async () => {
  const a = await launch();
  await a.page.click('#addBtn');
  await a.page.fill('#eName', 'One'); await a.page.fill('#eText', 'x');
  await newJarIn(a.page, 'e');
  await a.page.click('#eSave');
  assert.ok(await a.page.locator('#eNewJarErr').isVisible());
  assert.ok(await isOpen(a.page, '#editOverlay'));
  await a.page.fill('#eNewJar', 'Night Trains');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => { const j = l.jars.find(x => x.name === 'Night Trains'); return j && l.prompts.some(p => p.title === 'One' && p.jarId === j.id); });
  await a.page.click('#addBtn');
  assert.ok(await a.page.locator('#eNewJar').isHidden(), 'a new form starts with the list');
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'Half typed');
  await a.page.click('#editOverlay .x');
  assert.ok(await a.page.locator('#editOverlay .discard-zone').isVisible());
  await kill(a.app);
});

t('new jar from the git and the website form, also while the link is being looked up', async () => {
  const a = await launch();
  await siteReady;
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/slow/one');
  await a.page.waitForSelector('#gLookup.busy');
  await newJarIn(a.page, 'g');
  await a.page.fill('#gNewJar', 'Tools I like'); await a.page.keyboard.press('Enter');
  await a.page.waitForFunction(() => document.querySelector('#gDesc').value === 'Slow repo');
  assert.equal(await chosenJar(a.page, 'g'), 'Tools I like');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.some(r => r.repo === 'one' && r.jarId === l.repoJars.find(j => j.name === 'Tools I like').id));
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', S('/slow-page'));
  await a.page.waitForSelector('#sLookup.busy');
  await newJarIn(a.page, 's');
  await a.page.fill('#sNewJar', 'Fonts');
  await a.page.click('#sSave'); /* waits for the lookup, then makes the jar and saves */
  assert.ok(await a.page.locator('#sLookup.busy').count(), 'still looking it up');
  await waitSaved(a.file, l => l.sites.some(s => /slow-page/.test(s.url) && s.title && s.jarId === l.siteJars.find(j => j.name === 'Fonts').id), 200);
  assert.equal(readLib(a.file).jars.length, 5, 'prompt jars are untouched');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('new jar: in a list of 10,000 jars, by keyboard, without the closed list running into the last line', async () => {
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  const l = require('../electron/store.cjs').defaultLibrary();
  for (let i = l.jars.length; i < 10000; i++) l.jars.push({ id: 'j' + i, name: 'Jar ' + i, color: 'mint', icon: 'star' });
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('#addBtn');
  await a.page.selectOption('#eJar', 'j9999');
  await a.page.focus('#eJar');
  await a.page.evaluate(() => { const s = document.querySelector('#eJar'), real = s.showPicker.bind(s); window.__opened = 0; s.showPicker = () => { window.__opened++; real(); }; });
  await a.page.keyboard.press('ArrowDown');
  assert.ok(await a.page.locator('#eNewJar').isHidden(), 'an arrow key past the last jar does not start a new one');
  assert.equal(await chosenJar(a.page, 'e'), 'Jar 9999');
  assert.equal(await a.page.evaluate(() => window.__opened), 1, 'the list opens there instead');
  await sleep(300); await a.page.keyboard.press('ArrowDown'); await a.page.keyboard.press('Enter');
  await a.page.waitForSelector('#eNewJar', { state: 'visible' }); /* picked in the open list, with real keys */
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eNewJar');
  await a.page.keyboard.press('Escape');
  assert.ok(await a.page.locator('#editOverlay .discard-zone').isHidden());
  const t0 = Date.now();
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'jar 7000'); await a.page.keyboard.press('Enter');
  assert.equal(await chosenJar(a.page, 'e'), 'Jar 7000');
  await sleep(700);
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'The newest'); await a.page.keyboard.press('Enter');
  assert.equal(await chosenJar(a.page, 'e'), 'The newest');
  console.log('     two rounds in ' + (Date.now() - t0) + ' ms');
  await kill(a.app);
});

t('new jar: a Save that waits for a lookup does not save behind the question "Discard what you typed?"', async () => {
  const a = await launch();
  for (const [kind, k, form, link] of [['git', 'g', '#gitEditOverlay', 'https://github.com/slow/one'], ['site', 's', '#siteEditOverlay', S('/slow-page')]]) {
    await pick(a.page, kind);
    await a.page.fill('#' + k + 'Url', link);
    await newJarIn(a.page, k);
    await a.page.fill('#' + k + 'NewJar', 'Unwanted');
    await a.page.click('#' + k + 'Save');
    await a.page.click(form + ' .x');
    assert.ok(await a.page.locator(form + ' .discard-zone').isVisible());
    await sleep(5000);
    assert.ok(await a.page.locator(form + ' .discard-zone').isVisible(), kind + ': the question is still there');
    await a.page.click(form + ' [data-discard]');
  }
  assert.deepEqual(await a.page.evaluate(() => { const l = window.__pj.lib; return [l.repos.length, l.sites.length, [...l.repoJars, ...l.siteJars].some(j => j.name === 'Unwanted')]; }), [0, 0, false]);
  await kill(a.app);
});

t('new jar: a half-typed name survives the switch between git and website, and "Show saved one" asks first', async () => {
  const a = await launch();
  await siteReady;
  await pick(a.page, 'site');
  await a.page.fill('#sUrl', 'https://github.com/openai/whisper');
  await newJarIn(a.page, 's');
  await a.page.fill('#sNewJar', 'Speech');
  await a.page.click('#sToGit');
  await a.page.waitForSelector('#gitEditOverlay.open');
  assert.equal(await a.page.inputValue('#gNewJar'), 'Speech');
  await a.page.waitForFunction(() => document.querySelector('#gTitle').value === 'whisper');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1 && l.repoJars.some(j => j.name === 'Speech' && j.id === l.repos[0].jarId));
  await pick(a.page, 'git');
  await newJarIn(a.page, 'g');
  await a.page.fill('#gNewJar', 'Half');
  await a.page.fill('#gUrl', 'https://github.com/openai/whisper');
  await a.page.click('#gDupOpen');
  assert.ok(await a.page.locator('#gitEditOverlay .discard-zone').isVisible(), 'it asks before dropping the name');
  await kill(a.app);
});

t('new jar: Escape anywhere in the name box goes back to the list; a late lookup leaves the cursor there; exact names win', async () => {
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  await siteReady;
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 'w1', url: S('/slow-page'), title: 'My own title', description: 'Mine', jarId: l.siteJars[0].id, created: 1 }];
  l.jars.push({ id: 'two', name: 'Podcast  Notes', color: 'mint', icon: 'star' }, { id: 'one', name: 'Podcast Notes', color: 'mint', icon: 'star' });
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('#addBtn');
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'Something');
  for (const at of ['eNewJarOk', 'eNewJarNo']) {
    await a.page.focus('#' + at);
    await a.page.keyboard.press('Escape');
    assert.ok(await a.page.locator('#editOverlay .discard-zone').isHidden(), at);
    assert.ok(await a.page.locator('#eJar').isVisible(), at);
    await newJarIn(a.page, 'e');
  }
  await a.page.fill('#eNewJar', 'Podcast Notes'); await a.page.keyboard.press('Enter');
  assert.equal(await a.page.inputValue('#eJar'), 'one');
  /* a double click elsewhere, right after, still selects a word */
  await a.page.fill('#eText', 'word');
  const at = await box(a.page, '#eText');
  await a.page.mouse.dblclick(at.l + 25, at.t + 24);
  assert.equal(await a.page.evaluate(() => { const x = document.querySelector('#eText'); return x.value.slice(x.selectionStart, x.selectionEnd); }), 'word');
  await a.page.click('#editOverlay .modal-actions [data-close]');
  await a.page.click('[data-section="sites"]');
  await a.page.click('[data-sopen="w1"]'); await a.page.click('#svEdit');
  await a.page.click('#sAgain');
  await newJarIn(a.page, 's');
  await a.page.waitForSelector('#sAgainZone:not([hidden])', { timeout: 15000 });
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'sNewJar');
  await kill(a.app);
});

t('add button: a form opened from the list gives the focus back to the arrow; a held Enter is one press', async () => {
  const a = await launch();
  await a.page.focus('#addMore'); await a.page.keyboard.press('Enter'); await a.page.keyboard.press('2');
  await a.page.waitForSelector('#gitEditOverlay.open');
  await a.page.keyboard.press('Escape');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addMore');
  await a.page.click('[data-section="prompts"]');
  await a.page.focus('#addBtn');
  const held = async times => { for (let i = 0; i < times; i++) { await a.page.keyboard.down('Enter'); await sleep(30); } await sleep(700); for (let i = 0; i < 3; i++) await a.page.keyboard.down('Enter'); await a.page.keyboard.up('Enter'); };
  await held(5);
  assert.ok(await isOpen(a.page, '#editOverlay'));
  assert.equal(await a.page.locator('#fName.invalid').count(), 0, 'the form was not sent too');
  await a.page.fill('#eText', 'x'); await a.page.fill('#eName', 'Held');
  await newJarIn(a.page, 'e');
  await a.page.fill('#eNewJar', 'Held jar');
  await held(5);
  assert.ok(await isOpen(a.page, '#editOverlay'), 'the jar is made, the form stays');
  await a.page.focus('#eName');
  await held(5);
  assert.ok(!(await isOpen(a.page, '#editOverlay')), 'saved once, and no new form opened');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.filter(p => p.title === 'Held').length), 1);
  await kill(a.app);
});

t('new jar: Back while a Save waits for its lookup saves nothing; End and Page Down stop at the last jar', async () => {
  const a = await launch();
  await pick(a.page, 'git');
  await a.page.fill('#gUrl', 'https://github.com/slow/one');
  await newJarIn(a.page, 'g');
  await a.page.fill('#gNewJar', 'Changed my mind');
  await a.page.click('#gSave'); await a.page.click('#gNewJarNo');
  await sleep(2500);
  assert.ok(await isOpen(a.page, '#gitEditOverlay'), 'the form waits for a new Save');
  assert.equal(await a.page.evaluate(() => window.__pj.lib.repos.length), 0);
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1);
  await a.page.click('[data-section="prompts"]');
  await a.page.click('#addBtn');
  for (const key of ['End', 'PageDown']) {
    await a.page.selectOption('#eJar', { index: 0 }); await a.page.focus('#eJar');
    for (let i = 0; i < (key === 'End' ? 1 : 3); i++) await a.page.keyboard.press(key);
    const now = await chosenJar(a.page, 'e');
    assert.ok(key === 'End' ? now === 'Research' : now !== 'Video and scripts' && !/Create/.test(now), key + ': ' + now);
    assert.ok(await a.page.locator('#eNewJar').isHidden(), key);
    await a.page.keyboard.press('Escape'); await sleep(200);
    if (!(await isOpen(a.page, '#editOverlay'))) await a.page.click('#addBtn');
    else if (await a.page.locator('#editOverlay .discard-zone').isVisible()) await a.page.click('#editOverlay [data-keep]');
  }
  await kill(a.app);
});

t('look up again: a late answer does not take the cursor from the question "Discard what you typed?"', async () => {
  const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true });
  await siteReady;
  const l = require('../electron/store.cjs').defaultLibrary();
  l.sites = [{ id: 'w1', url: S('/slow-page'), title: 'My own title', description: 'Mine', jarId: l.siteJars[0].id, created: 1 }];
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l));
  const a = await launch(dir);
  await a.page.click('[data-section="sites"]'); await a.page.click('[data-sopen="w1"]'); await a.page.click('#svEdit');
  await a.page.click('#sAgain');
  await a.page.fill('#sNote', 'typed meanwhile');
  await a.page.click('#siteEditOverlay .x');
  await a.page.waitForSelector('#sAgainZone:not([hidden])', { timeout: 15000 });
  assert.ok(await a.page.evaluate(() => document.activeElement.matches('[data-keep]')));
  /* nobody moved on: then the answer does get the focus */
  await a.page.click('#siteEditOverlay [data-keep]'); await a.page.click('#sAgain');
  await a.page.waitForFunction(() => document.activeElement.id === 'sAgainUse', null, { timeout: 15000 });
  await kill(a.app);
});

t('add button: a double click where the form puts its X leaves the form open; the focus comes back to the button', async () => {
  const a = await launch();
  let met = 0;
  for (const w of [1060, 1120, 1180]) {
    await setSize(a, w, 600);
    await a.page.click('#addBtn');
    const x = await box(a.page, '#editOverlay .x');
    await a.page.keyboard.press('Escape');
    const b = await box(a.page, '#addBtn'), l = Math.max(x.l, b.l), r = Math.min(x.r, b.r), top = Math.max(x.t, b.t), bottom = Math.min(x.b, b.b);
    if (r - l < 4 || bottom - top < 4) continue;
    met++;
    await a.page.mouse.dblclick((l + r) / 2, (top + bottom) / 2);
    await sleep(200);
    assert.ok(await isOpen(a.page, '#editOverlay'), w + ' wide');
    await a.page.keyboard.press('Escape');
  }
  assert.ok(met, 'no size where the two meet: this check proves nothing');
  await a.page.click('#addMore'); await a.page.click('#addBtn');
  assert.ok(await isOpen(a.page, '#editOverlay'));
  await a.page.keyboard.press('Escape');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addBtn');
  await kill(a.app);
});

t('small or zoomed window: the message stays readable and off the buttons, clicks go through it, and the blanks found are in view', async () => {
  const a = await launch();
  await setSize(a, 900, 600);
  await a.page.click('#addBtn'); await a.page.click('#eText');
  await a.page.keyboard.type('About {the subject}');
  const seen = async () => { const h = await box(a.page, '#eTextHint'), foot = await box(a.page, '#editForm > .modal-actions'); return h.b <= foot.t && h.t > 0; };
  assert.ok(await seen(), 'the line with the blanks is above the buttons');
  await a.page.click('#editOverlay .modal-actions [data-close]');
  await a.page.click('[data-open="starter-1"]');
  await a.page.click('#vCopy'); await a.page.waitForSelector('#toast.show'); await sleep(400);
  assert.ok(await a.page.evaluate(() => { const r = document.querySelector('#toast').getBoundingClientRect(); return !document.querySelector('#toast').contains(document.elementFromPoint(r.left + 40, r.top + 20)); }), 'clicks go through');
  for (const zoom of [1.25, 1.5]) {
    await a.app.evaluate(({ BrowserWindow }, z) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(z), zoom);
    await sleep(400);
    await a.page.click('#vCopy'); await a.page.waitForSelector('#toast.show'); await sleep(400);
    const m = await box(a.page, '#toast'), view = await a.page.evaluate(() => [innerWidth, innerHeight]);
    assert.ok(m.r - m.l > 150 && m.l >= 0 && m.t >= 0 && m.r <= view[0] && m.b <= view[1], zoom + ': ' + JSON.stringify([m, view]));
    assert.ok(apart(m, await box(a.page, '#viewOverlay .panel-foot')), zoom + ': over the buttons');
  }
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
  await sleep(300);
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('pj:menu', 'tour'));
  await a.page.waitForSelector('#tourOverlay.open');
  await a.page.click('#tourNext'); await a.page.click('#tourNext');
  assert.ok(await a.page.evaluate(() => { const r = document.querySelector('#addMore').getBoundingClientRect(); return !document.elementsFromPoint(r.left + 5, r.top + 5).some(x => x.closest('.side-panel')); }), 'the tour points at a button that can be seen');
  await a.page.click('#tourSkip');
  assert.ok(await a.page.locator('#viewOverlay.open').isVisible(), 'the panel is back afterwards');
  await kill(a.app);
});

t('add button: opens the form of the section at once, also clicked twice; a search is cleared', async () => {
  const a = await launch();
  for (const [section, form, label] of [['prompts', '#editOverlay', 'New prompt'], ['gits', '#gitEditOverlay', 'New git'], ['sites', '#siteEditOverlay', 'New website']]) {
    await a.page.click('[data-section="' + section + '"]');
    assert.equal((await a.page.textContent('#addBtn')).trim(), label);
    await a.page.click('#addBtn');
    assert.ok(await isOpen(a.page, form), label);
    assert.ok(await a.page.locator('#addMenu').isHidden());
    await a.page.keyboard.press('Escape');
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addBtn', 'focus comes back');
    await a.page.dblclick('#addBtn');
    await sleep(200);
    assert.ok(await isOpen(a.page, form), label + ', clicked twice');
    await a.page.keyboard.press('Escape');
  }
  await a.page.click('[data-section="prompts"]');
  await a.page.fill('#q', 'video');
  await a.page.click('#addBtn');
  await a.page.fill('#eName', 'Zebra'); await a.page.fill('#eText', 'x'); await a.page.click('#eSave');
  assert.equal(await a.page.inputValue('#q'), '');
  assert.equal(await a.page.locator('#grid .card h3', { hasText: 'Zebra' }).count(), 1, 'the new prompt is in view');
  /* keyboard: Tab goes from the button to its arrow */
  await a.page.focus('#addBtn'); await a.page.keyboard.press('Tab');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addMore');
  await a.page.keyboard.press('Enter');
  assert.ok(await a.page.locator('#addMenu').isVisible());
  assert.equal(await a.page.getAttribute('#addMore', 'aria-expanded'), 'true');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('blanks while typing: counted and shown in yellow, each once; the hint comes back when there are none', async () => {
  const a = await launch();
  const hint = () => a.page.textContent('#eTextHint'), chips = () => a.page.$$eval('#eTextHint .blank', b => b.map(x => x.textContent));
  await a.page.click('#addBtn');
  assert.match(await hint(), /Put words in \{curly brackets\}/);
  await a.page.click('#eText');
  await a.page.keyboard.type('About {the subject');
  assert.match(await hint(), /Put words in/, 'not a blank yet');
  await a.page.keyboard.type('}');
  assert.match(await hint(), /^1 blank found:/);
  await a.page.fill('#eText', '{the subject} {القناة} {the subject} {🚂} {{code}} {"a":1} { no }');
  assert.match(await hint(), /^3 blanks found:/);
  assert.deepEqual(await chips(), ['the subject', 'القناة', '🚂']);
  const yellow = await a.page.evaluate(() => [document.querySelector('#eTextHint .blank'), document.querySelector('#grid .card .blank')].map(x => getComputedStyle(x).backgroundColor));
  assert.equal(yellow[0], yellow[1]);
  await a.page.fill('#eText', '{<img src=x onerror=alert(1)>}');
  assert.deepEqual(await chips(), ['<img src=x onerror=alert(1)>'], 'shown as text');
  await a.page.fill('#eText', Array.from({ length: 10000 }, (_, i) => '{b' + i + '}').join(' '));
  assert.match(await hint(), /^10,000 blanks found:/);
  assert.match(await hint(), /and 9,988 more$/);
  assert.equal((await chips()).length, 12);
  const ms = await a.page.evaluate(() => { const b = document.querySelector('#eText'); b.value = '{first} ' + b.value; const t = performance.now(); b.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return performance.now() - t; });
  assert.equal((await chips())[0], 'first', 'the line was really written again');
  console.log('     ' + Math.round(ms) + ' ms per letter with 10,000 blanks');
  assert.ok(ms < 100, String(ms));
  await a.page.fill('#eText', '');
  assert.match(await hint(), /Put words in/);
  await a.page.keyboard.press('Escape'); await a.page.click('#editOverlay [data-discard]').catch(() => {});
  await a.page.click('[data-open="starter-1"]'); await a.page.click('#vEdit');
  assert.match(await hint(), /^2 blanks found:/, 'an existing prompt shows its blanks at once');
  await kill(a.app);
});

t('copied message: beside the open panel, never over its buttons or the window edge, in every width', async () => {
  const a = await launch();
  for (const [w, h] of [[1280, 800], [1920, 1080], [1181, 700], [1180, 700], [1000, 640], [900, 600]]) {
    await setSize(a, w, h);
    await a.page.click('[data-open="starter-1"]');
    for (const [copy, says] of [['#vCopy', 'Copied with 2 blanks unchanged'], ['#vStar', 'favorites']]) {
      await a.page.evaluate(() => { document.querySelector('#toast').classList.remove('show'); document.querySelector('#toastText').textContent = ''; });
      await a.page.click(copy);
      await a.page.waitForFunction(x => { const r = document.querySelector('#toast.show'); return r && r.textContent.includes(x) && r.getBoundingClientRect().bottom <= innerHeight - 20; }, says);
      await sleep(300);
      const toastBox = await box(a.page, '#toast'), at = w + ' wide';
      assert.ok(apart(toastBox, await box(a.page, '#viewOverlay')), at + ': over the panel');
      assert.ok(apart(toastBox, await box(a.page, '.side-foot')), at + ': over the buttons of the sidebar');
      assert.ok(toastBox.l >= 0 && toastBox.t >= 0 && toastBox.r <= (await box(a.page, '#viewOverlay')).l && toastBox.b <= h, at);
    }
    await a.page.click('#viewOverlay [data-panel-close]');
  }
  /* a long message in the smallest window, and back in the corner without a panel */
  await a.page.click('[data-open="starter-1"]');
  await a.page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('busy')), configurable: true }); document.execCommand = () => false; });
  await a.page.click('#vCopy');
  await a.page.waitForSelector('#toast.show.error'); await sleep(400);
  assert.ok(apart(await box(a.page, '#toast'), await box(a.page, '#viewOverlay')));
  assert.ok((await box(a.page, '#toast')).t > 0);
  await a.page.evaluate(() => { document.querySelector('#toastText').textContent = 'Backed up to ' + 'x'.repeat(400) + '.json'; });
  assert.ok((await box(a.page, '#toast')).t > 20, 'a very long file name stays on screen');
  await a.page.click('#viewOverlay [data-panel-close]');
  await a.page.click('[data-star="starter-2"]'); await sleep(400);
  assert.ok((await box(a.page, '#toast')).r >= 900 - 30);
  await kill(a.app);
});

t('check or restore: the same words in the Data menu, the File menu and the window that opens', async () => {
  const a = await launch();
  await a.app.evaluate(({ dialog }) => { dialog.showOpenDialog = async (w, o) => { global.__title = (o || w).title; return { canceled: true, filePaths: [] }; }; });
  await a.page.click('#dataBtn');
  assert.equal((await a.page.textContent('#restoreBtn')).trim(), 'Check or restoreSee what is in a backup before replacing anything');
  await a.page.click('#restoreBtn');
  for (let i = 0; i < 50 && !(await a.app.evaluate(() => global.__title)); i++) await sleep(50);
  assert.equal(await a.app.evaluate(() => global.__title), 'Check or restore a backup');
  const labels = await a.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.map(i => i.label));
  assert.ok(labels.includes('Check or restore a backup…'), labels.join());
  assert.ok(!labels.some(l => /^Restore/.test(l)));
  await kill(a.app);
});

/* ---------- usability changes of 0.7.0 ---------- */
const libWith = change => { const dir = path.join(tmp, 'data' + (++n)); fs.mkdirSync(dir, { recursive: true }); const l = require('../electron/store.cjs').defaultLibrary(); change(l); fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(l)); return dir; };
const aGit = (id, jarId, title) => ({ id, owner: 'example', repo: id, title: title || id, description: '', note: '', jarId, stars: 1, language: '', pushedAt: 0, fav: false, lastUsed: 0, created: 1 });
const aSite = (id, jarId, title) => ({ id, url: 'https://' + id + '.example/', title: title || id, description: '', note: '', jarId, icon: '', image: '', fav: false, lastUsed: 0, created: 1 });
/* choose this library (or text) in the file window of "Check or restore" */
const chooseBackup = async (a, content, name = 'backup.json') => {
  const f = path.join(a.dataDir, name);
  fs.writeFileSync(f, typeof content === 'string' ? content : JSON.stringify(content));
  await a.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
};
const noWindow = a => a.page.waitForFunction(() => !document.querySelector('.overlay.open'));

t('check a backup: says it can be read and lists the jars with their texts; Done, Escape and a click outside change nothing', async () => {
  const a = await launch();
  const before = fs.readFileSync(a.file, 'utf8');
  const l = require('../electron/store.cjs').defaultLibrary();
  l.jars.push({ id: 'n', name: 'قطارات الليل 🚂', color: 'lilac', icon: 'star' }, { id: 'e', name: 'Nothing here', color: 'sand', icon: 'star' });
  l.prompts.push({ id: 'n1', jarId: 'n', title: 'ملخص الحلقة', text: 'x', fav: false, lastUsed: 0, created: 1 }, { id: 'n2', jarId: 'n', title: '<img src=x onerror=alert(1)>', text: 'x', fav: false, lastUsed: 0, created: 2 });
  l.repos = [aGit('kit', 'g-video', 'Subtitle kit')]; l.sites = [aSite('fonts', 's-tools', 'Title fonts'), aSite('posters', 's-inspo', 'Posters')];
  const row = name => a.page.locator('#checkList .held-row', { hasText: name });
  for (const leave of ['#checkDone', 'Escape', 'outside', 'Enter']) {
    await chooseBackup(a, l, 'نسخة احتياطية 🚂.json');
    await a.page.waitForSelector('#checkOverlay.open');
    assert.equal(await a.page.textContent('#checkTitle'), 'This backup can be read');
    assert.equal(await a.page.textContent('#checkDetail'), '“نسخة احتياطية 🚂.json” holds 13 prompts, 1 git and 2 websites. Nothing in your library has changed.');
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'checkDone');
    if (leave === '#checkDone') {
      assert.deepEqual(await a.page.$$eval('#checkList h3', h => h.map(x => x.textContent)), ['Prompts', 'Gits', 'Websites']);
      assert.equal(await a.page.locator('#checkList .held-row').count(), 7 + 3 + 3);
      assert.match(await row('Nothing here').textContent(), /empty/);
      assert.equal(await a.page.locator('#checkList button', { hasText: 'Nothing here' }).count(), 0, 'nothing to open there');
      assert.equal(await a.page.locator('#checkList li').count(), 0, 'closed at first');
      await row('قطارات الليل').click();
      assert.deepEqual(await a.page.$$eval('#checkList li', x => x.map(i => i.textContent)), ['ملخص الحلقة', '<img src=x onerror=alert(1)>']);
      assert.equal(await row('قطارات الليل').getAttribute('aria-expanded'), 'true');
      await row('قطارات الليل').click();
      assert.equal(await a.page.locator('#checkList li:visible').count(), 0);
      await a.page.locator('#checkList button', { hasText: 'Inspiration' }).click();
      assert.deepEqual(await a.page.$$eval('#checkList li', x => x.filter(i => i.offsetParent).map(i => i.textContent)), ['Posters']);
    }
    if (leave === 'outside') await a.page.mouse.click(5, 5); else if (leave.startsWith('#')) await a.page.click(leave); else await a.page.keyboard.press(leave);
    await noWindow(a);
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'dataBtn', leave + ': the keyboard is back where it started');
  }
  await sleep(600);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(a.dataDir).filter(f => f.startsWith('library.before-restore-')), []);
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('check a backup: "Restore this backup" still asks before replacing anything, also double-clicked', async () => {
  const a = await launch();
  const l = readLib(a.file); l.prompts = l.prompts.slice(0, 2);
  await chooseBackup(a, l);
  await a.page.waitForSelector('#checkOverlay.open');
  await a.page.dblclick('#checkRestore');
  await sleep(300);
  assert.match(await a.page.textContent('#askOverlay.open #askTitle'), /^Replace your library\?$/);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'askNo');
  await a.page.click('#askNo'); await noWindow(a);
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  await chooseBackup(a, l);
  await a.page.waitForSelector('#checkOverlay.open');
  await a.page.focus('#checkRestore'); await a.page.keyboard.press('Enter');
  await a.page.waitForSelector('#askOverlay.open'); await a.page.click('#askYes');
  await waitSaved(a.file, x => x.prompts.length === 2);
  await kill(a.app);
});

t('check a backup: a damaged, an empty and an unreadable one say so', async () => {
  const a = await launch();
  const l = readLib(a.file); l.prompts = [l.prompts[0], null, 7];
  await chooseBackup(a, l, 'damaged.json');
  await a.page.waitForSelector('#checkOverlay.open');
  assert.equal(await a.page.textContent('#checkTitle'), 'Part of this backup is damaged');
  assert.match(await a.page.textContent('#checkDetail'), /2 items couldn’t be read\. “damaged\.json” still holds 1 prompt, 0 gits and 0 websites\. Nothing in your library has changed\./);
  assert.match(await a.page.textContent('#checkList'), /Writingnothing readable/, 'not "empty": its texts may be the ones that are damaged');
  await a.page.click('#checkRestore');
  assert.match(await a.page.textContent('#askOverlay.open #askDetail'), /Careful: part of this backup is damaged \(2 items couldn’t be read\)/);
  await a.page.click('#askNo'); await noWindow(a);
  const good = readLib(a.file);
  await chooseBackup(a, { ...good, jars: [null] }, 'no-jars.json');
  await a.page.waitForSelector('#checkOverlay.open');
  assert.match(await a.page.textContent('#checkDetail'), /^1 item couldn’t be read\./, 'the only jar was unreadable');
  await a.page.click('#checkDone'); await noWindow(a);
  const site = (id, image) => ({ ...aSite(id, 's-tools'), image }), png = makePng(8, 8, [1, 2, 3]), pic = i => PIC.replace('0', i);
  await chooseBackup(a, { ...good, sites: [site('a', pic(1)), site('b', pic(2)), { ...site('c', pic(3)), icon: 'abcdef12.pn' }], siteImages: { [pic(1)]: png.toString('base64'), [pic(2)]: png.subarray(0, 40).toString('base64') } }, 'pictures.json');
  await a.page.waitForSelector('#checkOverlay.open');
  assert.equal(await a.page.textContent('#checkTitle'), 'Part of this backup is damaged');
  assert.equal(await a.page.textContent('#checkDetail'), '2 website pictures are damaged. “pictures.json” still holds 11 prompts, 0 gits and 3 websites. 1 website picture isn’t in it. Nothing in your library has changed.');
  assert.ok(!fs.existsSync(path.join(a.dataDir, 'site-images', pic(1))), 'looking writes no picture');
  await a.page.click('#checkDone'); await noWindow(a);
  await chooseBackup(a, { ...good, sites: [site('a', pic(1))], siteImages: { [pic(1)]: png.toString('base64') } }, 'fine.json');
  await a.page.waitForSelector('#checkOverlay.open');
  assert.equal(await a.page.textContent('#checkTitle'), 'This backup can be read');
  assert.doesNotMatch(await a.page.textContent('#checkDetail'), /picture/);
  await a.page.click('#checkDone'); await noWindow(a);
  await chooseBackup(a, { ...l, prompts: [], repos: [], sites: [] }, 'empty.json');
  await a.page.waitForSelector('#checkOverlay.open');
  assert.match(await a.page.textContent('#checkDetail'), /holds 0 prompts, 0 gits and 0 websites/);
  await a.page.click('#checkDone'); await noWindow(a);
  for (const bad of ['', '{"app":"promptjar","prompts":[{"id"', '[]']) {
    await chooseBackup(a, bad, 'bad.json');
    await a.page.waitForFunction(() => /isn’t a PromptJar backup/.test((document.querySelector('#askOverlay.open #askDetail') || {}).textContent || ''));
    await a.page.click('#askYes'); await noWindow(a);
  }
  await kill(a.app);
});

t('check a backup: 10,000 jars and a jar with 10,000 texts open quickly, and by keyboard nothing is out of reach', async () => {
  const a = await launch();
  const l = require('../electron/store.cjs').defaultLibrary();
  l.jars = [];
  for (let i = 0; i < 10000; i++) l.jars.push({ id: i === 9999 ? 'video' : 'j' + i, name: 'Jar ' + i, color: 'mint', icon: 'star' });
  l.prompts = [];
  for (let i = 0; i < 10000; i++) l.prompts.push({ id: 'p' + i, jarId: 'video', title: 'Text ' + i, text: 'x', fav: false, lastUsed: 0, created: i });
  await setSize(a, 900, 600);
  /* the longest time in which the page could draw nothing, from choosing the backup until its list is there */
  await a.page.evaluate(() => { let last = performance.now(); window.__longest = 0; (function tick() { const now = performance.now(); window.__longest = Math.max(window.__longest, now - last); last = now; if (!window.__seen) requestAnimationFrame(tick); if (document.querySelector('#checkOverlay.open')) window.__seen = true; })(); });
  await chooseBackup(a, l);
  await a.page.waitForSelector('#checkOverlay.open', { timeout: 15000 });
  await a.page.waitForFunction(() => window.__seen);
  const drawn = await a.page.evaluate(() => window.__longest);
  assert.ok(drawn > 0);
  /* by keyboard only, although no jar on the first page can be opened: Tab reaches the list, End goes down it */
  for (let i = 0; i < 5 && await a.page.evaluate(() => document.activeElement.id) !== 'checkList'; i++) await a.page.keyboard.press('Tab');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'checkList');
  const top = () => a.page.evaluate(() => document.querySelector('#checkList').scrollTop);
  await a.page.keyboard.press('End');
  await a.page.waitForFunction(() => document.querySelector('#checkList').scrollTop > 1000);
  const first = await top();
  await a.page.keyboard.press('End');
  await a.page.waitForFunction(x => document.querySelector('#checkList').scrollTop > x, first);
  const ms = await a.page.evaluate(async () => { const c = document.querySelector('#checkList'), t = performance.now(); for (let i = 0; i < 400 && !/Websites/.test(c.textContent); i++) { c.scrollTop = 1e9; await new Promise(r => requestAnimationFrame(r)); } return performance.now() - t; });
  assert.ok(/Jar 9999/.test(await a.page.textContent('#checkList')) && /Websites/.test(await a.page.textContent('#checkList')), 'scrolling brings the rest');
  const opened = await a.page.evaluate(() => { const t = performance.now(); document.querySelector('#checkList button').click(); document.body.offsetHeight; return performance.now() - t; });
  assert.equal(await a.page.locator('#checkList li').count(), 10000);
  console.log('     held up for ' + Math.round(drawn) + ' ms, 10,000 texts in ' + Math.round(opened) + ' ms, scrolled to the end in ' + Math.round(ms) + ' ms');
  assert.ok(drawn < 1000 && opened < 700, drawn + ' ' + opened);
  await a.page.keyboard.press('Shift+Tab'); await a.page.keyboard.press('Tab');
  assert.ok(await a.page.evaluate(() => document.querySelector('#checkOverlay').contains(document.activeElement)));
  const done = await box(a.page, '#checkDone');
  assert.ok(done.b <= await a.page.evaluate(() => innerHeight) && done.t > 0, 'the buttons stay in view');
  await a.page.click('#checkDone'); await noWindow(a);
  await kill(a.app);
});

const openPanelIs = page => page.evaluate(() => { const p = document.querySelector('.panel.open'); return p ? p.querySelector('h2').textContent : null; });

t('side panel: closes when a jar is made or opened that does not hold the open text, in every section', async () => {
  const a = await launch(libWith(l => { l.repos = [aGit('kit', 'g-video')]; l.sites = [aSite('fonts', 's-tools')]; }));
  for (const [s, open, own, other] of [['prompts', '[data-open="starter-1"]', 'video', 'writing'], ['gits', '[data-ropen="kit"]', 'g-video', 'g-ai'], ['sites', '[data-sopen="fonts"]', 's-tools', 's-inspo']]) {
    await a.page.click('[data-section="' + s + '"]');
    await a.page.click(open);
    const title = await openPanelIs(a.page);
    assert.ok(title);
    await a.page.click('[data-jar="' + own + '"]');
    assert.equal(await openPanelIs(a.page), title, s + ': its own jar keeps it open');
    for (const v of ['all', 'fav', 'recent']) { await a.page.click('[data-view="' + v + '"]'); assert.equal(await openPanelIs(a.page), title, s + ': ' + v); }
    await a.page.fill('#q', 'zzz'); assert.equal(await openPanelIs(a.page), title, s + ': a search keeps it open');
    await a.page.click('[data-jar="' + other + '"]');
    assert.equal(await openPanelIs(a.page), null, s + ': another jar closes it');
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.jar), other, 'the keyboard stays on the jar');
    await a.page.click('[data-view="all"]'); await a.page.click(open);
    await a.page.click('#newJar'); await a.page.fill('#jName', 'قطارات 🚂'); await a.page.click('#jarForm button[type=submit]');
    await noWindow(a);
    assert.equal(await openPanelIs(a.page), null, s + ': a new jar closes it');
    assert.equal(await a.page.locator('.app.has-panel').count(), 0);
  }
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('side panel: a jar deleted while its text is open takes the panel along; renaming a jar leaves it', async () => {
  const a = await launch();
  await a.page.click('[data-jar="video"]'); await a.page.click('[data-open="starter-1"]');
  await a.page.click('[data-jar-edit="video"]'); await a.page.fill('#jName', 'Scripts'); await a.page.click('#jarForm button[type=submit]');
  assert.equal(await openPanelIs(a.page), 'YouTube script outline');
  await a.page.click('[data-jar-edit="video"]'); await a.page.click('#jDelete'); await a.page.selectOption('#jMoveTo', { label: 'Writing' }); await a.page.click('#jDelYes');
  await noWindow(a);
  assert.equal(await a.page.textContent('#title'), 'Writing');
  assert.equal(await openPanelIs(a.page), 'YouTube script outline', 'it moved there too');
  await kill(a.app);
});

t('side panel: a new text that is saved while one is open takes its place; with none open, none opens; an edit stays', async () => {
  const a = await launch(libWith(l => { l.repos = [aGit('kit', 'g-video')]; l.sites = [aSite('fonts', 's-tools')]; }));
  const addPrompt = async title => { await a.page.click('#addBtn'); await a.page.fill('#eName', title); await a.page.fill('#eText', 'About {القناة} and {topic}'); await a.page.click('#eSave'); await noWindow(a); };
  await addPrompt('Without a panel');
  assert.equal(await openPanelIs(a.page), null);
  await a.page.click('[data-open="starter-1"]');
  await addPrompt('مقطع ترويجي 🚂');
  assert.equal(await openPanelIs(a.page), 'مقطع ترويجي 🚂');
  assert.equal(await a.page.textContent('.card.sel h3'), 'مقطع ترويجي 🚂');
  assert.deepEqual(await a.page.$$eval('#vFills [data-blank]', b => b.map(x => x.value)), ['', '']);
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addBtn', 'the keyboard goes back to the button');
  await a.page.click('#vCopy');
  await a.page.waitForFunction(() => /opied/.test(document.querySelector('#toastText').textContent));
  assert.equal(await a.app.evaluate(() => global.__clip), 'About {القناة} and {topic}');
  /* in a narrow window the panel lies over the button: the keyboard goes into the panel */
  await setSize(a, 900, 600);
  await a.page.keyboard.press('Control+n'); await a.page.keyboard.press('1');
  await a.page.fill('#eName', 'In a narrow window'); await a.page.fill('#eText', 'x {topic}'); await a.page.click('#eSave'); await noWindow(a);
  assert.equal(await openPanelIs(a.page), 'In a narrow window');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'b0');
  await setSize(a, 1280, 800);
  await a.page.click('#vEdit'); await a.page.fill('#eName', 'Renamed'); await a.page.click('#eSave'); await noWindow(a);
  assert.equal(await openPanelIs(a.page), 'Renamed');
  await a.page.click('[data-section="gits"]'); await a.page.click('[data-ropen="kit"]');
  await a.page.click('#addBtn'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave'); await noWindow(a);
  assert.equal(await openPanelIs(a.page), 'whisper');
  await a.page.click('[data-section="sites"]'); await a.page.click('[data-sopen="fonts"]');
  await a.page.click('#addBtn'); await a.page.fill('#sUrl', S('/page'));
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  await a.page.click('#sSave'); await noWindow(a);
  assert.equal(await openPanelIs(a.page), 'Cozy Fonts');
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('side panel: what was typed in the blanks is there again after PromptJar closed or changed the panel by itself', async () => {
  const a = await launch();
  const values = () => a.page.$$eval('#vFills [data-blank]', b => b.map(x => x.value));
  const type = async () => { await a.page.click('[data-view="all"]'); await a.page.click('[data-open="starter-1"]'); await a.page.fill('#b0', 'قطارات الليل 🚂'); };
  await type(); await a.page.click('[data-jar="writing"]');
  await a.page.click('[data-open="starter-5"]'); assert.deepEqual(await values(), [''], 'another text starts empty');
  await a.page.click('[data-view="all"]'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['قطارات الليل 🚂', '']);
  assert.match(await a.page.textContent('#vText'), /قطارات الليل 🚂/);
  await a.page.click('#addBtn'); await a.page.fill('#eName', 'New one'); await a.page.fill('#eText', 'x {topic}'); await a.page.click('#eSave'); await noWindow(a);
  assert.deepEqual(await values(), [''], 'the same blank name in another text starts empty');
  await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['قطارات الليل 🚂', '']);
  /* another section, and a git added from here */
  await a.page.click('[data-section="gits"]'); await a.page.click('[data-section="prompts"]'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['قطارات الليل 🚂', '']);
  await a.page.fill('#b0', 'قطارات الليل 🚂'); await pick(a.page, 'git'); await a.page.keyboard.press('Escape'); await noWindow(a); await a.page.click('[data-section="prompts"]'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['قطارات الليل 🚂', '']);
  /* its text edited while it is open: the blanks that are still there keep their words */
  await a.page.click('#vEdit'); await a.page.fill('#eText', '{new one} about {topic}'); await a.page.click('#eSave'); await noWindow(a);
  assert.deepEqual(await values(), ['', 'قطارات الليل 🚂']);
  assert.match(await a.page.textContent('#vText'), /about قطارات الليل 🚂/);
  /* opened from the gits side through the search, then a git saved: the boxes were never emptied, and closing by hand still empties them */
  await a.page.click('[data-section="gits"]'); await a.page.fill('#q', 'YouTube script'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['', 'قطارات الليل 🚂']);
  await a.page.keyboard.press('Control+n'); await a.page.keyboard.press('2'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent)); await a.page.click('#gSave'); await noWindow(a);
  assert.equal(await openPanelIs(a.page), 'whisper');
  await a.page.fill('#q', 'YouTube script'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['', 'قطارات الليل 🚂']);
  /* closed by hand: as before, it starts empty */
  await a.page.click('#viewOverlay [data-panel-close]'); await a.page.click('[data-open="starter-1"]');
  assert.deepEqual(await values(), ['', '']);
  await kill(a.app);
});

t('new item: starts in the jar last saved to, for each section apart, also after a restart; inside a jar that jar wins', async () => {
  const dir = libWith(l => { l.jars.push({ id: 'n', name: 'قطارات 🚂', color: 'lilac', icon: 'star' }); });
  const a = await launch(dir);
  const startsIn = async (x, k) => { await x.page.click('#addBtn'); const jar = await chosenJar(x.page, k); await x.page.click({ e: '#editOverlay', g: '#gitEditOverlay', s: '#siteEditOverlay' }[k] + ' .btn-ghost[data-close]'); await noWindow(x); return jar; };
  const save = async (title, jar) => { await a.page.click('#addBtn'); await a.page.fill('#eName', title); await a.page.fill('#eText', 'x'); if (jar) await a.page.selectOption('#eJar', { label: jar }); await a.page.click('#eSave'); await noWindow(a); };
  assert.equal(await startsIn(a, 'e'), 'Video and scripts', 'nothing saved yet: the first jar');
  await save('One', 'قطارات 🚂');
  assert.equal(await startsIn(a, 'e'), 'قطارات 🚂');
  await a.page.click('[data-jar="research"]'); assert.equal(await startsIn(a, 'e'), 'Research', 'inside a jar, that jar');
  await a.page.click('[data-view="all"]'); assert.equal(await startsIn(a, 'e'), 'قطارات 🚂', 'only looking changes nothing');
  await a.page.click('[data-open="starter-3"]'); await a.page.click('#vEdit'); await a.page.click('#eSave'); await noWindow(a);
  assert.equal(await startsIn(a, 'e'), 'قطارات 🚂', 'editing an old text changes nothing');
  await a.page.click('[data-section="gits"]'); assert.equal(await startsIn(a, 'g'), 'AI tools', 'gits have their own');
  await a.page.click('#addBtn'); await a.page.fill('#gUrl', 'https://github.com/openai/whisper'); await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.selectOption('#gJar', { label: 'Video' }); await a.page.click('#gSave'); await noWindow(a);
  assert.equal(await startsIn(a, 'g'), 'Video');
  await a.page.click('[data-section="sites"]');
  await a.page.click('#addBtn'); await a.page.fill('#sUrl', S('/page')); await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#sLookup').textContent));
  await newJarIn(a.page, 's'); await a.page.fill('#sNewJar', 'Trains'); await a.page.click('#sSave'); await noWindow(a);
  assert.equal(await startsIn(a, 's'), 'Trains', 'also one made in the form');
  await waitSaved(a.file, l => l.sites.length === 1);
  await closeNormally(a.app);
  const b = await launch(dir, null, a.profile);
  assert.equal(await startsIn(b, 'e'), 'قطارات 🚂', 'after a restart');
  await b.page.click('[data-section="gits"]'); assert.equal(await startsIn(b, 'g'), 'Video');
  await b.page.click('[data-section="prompts"]');
  await b.page.hover('[data-jar="n"]'); await b.page.click('[data-jar-edit="n"]'); await b.page.click('#jDelete'); await b.page.selectOption('#jMoveTo', { label: 'Training' }); await b.page.click('#jDelYes'); await noWindow(b);
  await b.page.click('[data-view="all"]');
  assert.equal(await startsIn(b, 'e'), 'Video and scripts', 'its jar is gone: the first one');
  await kill(b.app);
});

t('new item: a damaged note of the last jar does no harm', async () => {
  const a = await launch();
  for (const junk of ['{', 'null', '[]', '"x"', '{"e":{"a":1}}', '{"e":"gone"}']) {
    await a.page.evaluate(j => localStorage.setItem('pj.lastJar', j), junk);
    await a.page.reload();
    await a.page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'));
    await a.page.click('#addBtn');
    assert.equal(await chosenJar(a.page, 'e'), 'Video and scripts', junk);
  }
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('square brackets: an offer to turn them into blanks, never by itself; the cursor stays and Ctrl+Z takes it back', async () => {
  const a = await launch();
  const offer = () => a.page.evaluate(() => { const o = document.querySelector('#eTextOffer'); return o.hidden ? null : o.querySelector('span').textContent; });
  const text = () => a.page.inputValue('#eText');
  await a.page.click('#addBtn'); await a.page.fill('#eName', 'Brief');
  assert.equal(await offer(), null);
  await a.page.click('#eText');
  await a.page.keyboard.type('Brief [the guest');
  assert.equal(await offer(), null, 'not yet');
  await a.page.keyboard.type(']');
  assert.equal(await offer(), '[the guest] looks like a blank.');
  assert.equal(await a.page.textContent('#eTextTurn'), 'Turn into a blank');
  await a.page.keyboard.type(' in [المدينة]');
  assert.equal(await offer(), '[the guest] and [المدينة] look like blanks.');
  assert.equal(await a.page.textContent('#eTextTurn'), 'Turn into blanks');
  assert.ok(await a.page.locator('#eTextHint').isHidden(), 'it takes the place of the how-to');
  assert.match(await a.page.textContent('#eTextCount'), /look like blanks/, 'also said aloud');
  const described = () => a.page.evaluate(() => document.querySelector('#eText').getAttribute('aria-describedby').split(' ').map(i => document.getElementById(i).textContent).join(' '));
  assert.equal(await described(), '[the guest] and [المدينة] look like blanks.', 'and told with the text box');
  await a.page.evaluate(() => document.querySelector('#eText').setSelectionRange(5, 5));
  await a.page.click('#eTextTurn');
  assert.equal(await text(), 'Brief {the guest} in {المدينة}');
  assert.equal(await offer(), null);
  assert.match(await a.page.textContent('#eTextHint'), /^2 blanks found:/);
  assert.deepEqual(await a.page.evaluate(() => { const b = document.querySelector('#eText'); return [document.activeElement.id, b.selectionStart, b.selectionEnd]; }), ['eText', 5, 5]);
  await a.page.keyboard.press('Control+z');
  assert.equal(await text(), 'Brief [the guest] in [المدينة]');
  assert.match(await offer(), /look like blanks/);
  /* next to real blanks both lines show */
  await a.page.fill('#eText', '{topic} [a b] [c d] [e f] [g h] [<b>i</b>]');
  assert.match(await a.page.textContent('#eTextHint'), /^1 blank found:/);
  assert.ok(await a.page.locator('#eTextHint').isVisible());
  assert.equal(await offer(), '[a b], [c d], [e f] and 2 more look like blanks.');
  assert.match(await described(), /^\[a b\].* 1 blank found:/);
  await a.page.fill('#eText', ''); await a.page.click('#eSave');
  assert.match(await described(), /Write the prompt text\.$/, 'the error is told only while it shows');
  await a.page.fill('#eText', '{topic} [a b] [c d] [e f] [g h] [<b>i</b>]');
  assert.doesNotMatch(await described(), /Write the prompt text/);
  /* saving without pressing keeps the brackets */
  await a.page.click('#eSave'); await noWindow(a);
  await waitSaved(a.file, l => l.prompts.some(p => p.text === '{topic} [a b] [c d] [e f] [g h] [<b>i</b>]'));
  /* an old prompt gets the offer when it is opened for editing, and a new form starts without it */
  await a.page.click('#grid .card-open:text-is("Brief")'); await a.page.click('#vEdit');
  assert.match(await offer(), /and 2 more/);
  await a.page.focus('#eText'); await a.page.keyboard.press('Tab');
  assert.equal(await a.page.evaluate(() => document.activeElement.id), 'eTextTurn');
  await a.page.keyboard.press('Enter');
  assert.equal(await text(), '{topic} {a b} {c d} {e f} {g h} {<b>i</b>}');
  await a.page.click('#eSave'); await noWindow(a);
  await a.page.click('#addBtn'); assert.equal(await offer(), null);
  for (const s of ['See [the site](https://a.example)', '- [ ] one\n- [x] two', 'Source [1]', '`[code]`']) { await a.page.fill('#eText', s); assert.equal(await offer(), null, s); assert.match(await a.page.textContent('#eTextHint'), /Put words in/); }
  assert.deepEqual(a.errors, []);
  await kill(a.app);
});

t('square brackets: the longest text with thousands of them stays quick, and the button is in view in a small window', async () => {
  const a = await launch();
  await setSize(a, 900, 600);
  await a.page.click('#addBtn'); await a.page.click('#eText');
  await a.page.keyboard.type('Brief [the guest]');
  const b = await box(a.page, '#eTextTurn'), foot = await box(a.page, '#editForm .modal-actions');
  assert.ok(b.b <= foot.t, 'the button is above the bottom row: ' + b.b + ' ' + foot.t);
  assert.ok(b.b - b.t >= 32, 'big enough: ' + (b.b - b.t));
  /* put in directly: Playwright's own fill takes minutes for this many lines */
  const put = lines => a.page.evaluate(n => { const b = document.querySelector('#eText'); b.value = ('[the guest] on line\n').repeat(n - 1) + '[last one]'; b.dispatchEvent(new Event('input', { bubbles: true })); b.setSelectionRange(7, 7); }, lines);
  const turn = () => a.page.evaluate(() => { const t = performance.now(); document.querySelector('#eTextTurn').click(); document.body.offsetHeight; return performance.now() - t; });
  for (const lines of [300, 301]) { /* the two ways it is done */
    await put(lines);
    const took = await turn();
    console.log('     ' + lines + ' lines: ' + Math.round(took) + ' ms');
    assert.ok(took < 3000, lines + ' lines: ' + took);
    assert.ok(!(await a.page.inputValue('#eText')).includes('['));
    assert.equal(await a.page.evaluate(() => document.querySelector('#eText').selectionStart), 7);
    await a.page.keyboard.press('Control+z');
    assert.equal(await a.page.inputValue('#eText'), ('[the guest] on line\n').repeat(lines - 1) + '[last one]', lines + ' lines: Ctrl+Z takes it back');
  }
  /* twice in a long text, with typing in between: each can be taken back */
  await put(301); await turn(); await a.page.keyboard.press('Control+Home'); await a.page.keyboard.type('[a second one] ');
  const typed = await a.page.inputValue('#eText');
  await turn(); await a.page.keyboard.press('Control+z');
  assert.equal(await a.page.inputValue('#eText'), typed);
  await a.page.keyboard.press('Control+z');
  assert.ok((await a.page.inputValue('#eText')).startsWith('{the guest}'), 'the typing');
  await a.page.keyboard.press('Control+z');
  assert.equal(await a.page.inputValue('#eText'), ('[the guest] on line\n').repeat(300) + '[last one]', 'and the first time');
  await put(10000);
  const ms = await turn();
  console.log('     turned 10,000 in ' + Math.round(ms) + ' ms');
  const v = await a.page.inputValue('#eText');
  assert.ok(!v.includes('[') && v.endsWith('{last one}') && v.length === 9999 * 20 + 10, 'all of them, nothing lost');
  assert.ok(ms < 1000, String(ms));
  await kill(a.app);
});

/* `npm run test:desktop -- --only gits backup` (--only may be left out) runs only the tests whose name contains one of
 * the words, case-insensitive. A word that matches no test, or --only without a word, is an error: nothing runs. */
const args = process.argv.slice(2);
const words = args.filter(w => w !== '--only' && w).map(w => w.toLowerCase());
const unmatched = words.filter(w => !tests.some(x => x.name.toLowerCase().includes(w)));
if (args.length && !words.length) { console.log('--only needs a word from a test name. Nothing was run.'); process.exit(1); }
if (unmatched.length) { console.log('No test name contains: ' + unmatched.join(', ') + '. Nothing was run.'); process.exit(1); }
const picked = words.length ? tests.filter(x => words.some(w => x.name.toLowerCase().includes(w))) : tests;

/* no test may wait for ever */
const TEST_LIMIT = 300000;
const inTime = work => {
  let timer;
  const late = new Promise((r, no) => { timer = setTimeout(() => no(new Error('still not finished after ' + TEST_LIMIT / 1000 + ' s')), TEST_LIMIT); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};
const pageFailures = () => [...run.pageErrors].filter(e => !run.expected.some(p => p.test(e)));

(async () => {
  let failed = 0, ran = 0;
  for (const x of picked) {
    const t0 = Date.now();
    let error = null;
    run = { apps: [], pageErrors: new Set(), expected: [] };
    try { await inTime(x.fn()); }
    catch (e) { error = String(process.env.PJ_STACK && e && e.stack || e && e.message || e); }
    for (const app of run.apps) await kill(app); /* also those a failed test left open */
    const thrown = pageFailures();
    if (thrown.length) error = 'page error: ' + thrown.join(' | ') + (error ? '\n' + error : '');
    ran++;
    if (error) { failed++; console.log('FAIL ' + x.name + '\n     ' + error.split('\n').slice(0, 14).join('\n     ')); }
    else console.log('ok   ' + x.name + ' (' + (Date.now() - t0) + ' ms)');
  }
  console.log(`\n${ran - failed}/${ran} passed, ${ran} checks ran` + (ran < tests.length ? ` (filtered: ${ran} of ${tests.length})` : ''));
  gh.close(); site.close();
  process.exit(failed || !ran ? 1 : 0);
})();

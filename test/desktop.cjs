/* Desktop checks: launch the real Electron app (electron .) with a temp data folder and click through it.
 * Its windows are real and visible but open behind all others without taking focus (electron/quiet.cjs); setting
 * PROMPTJAR_TEST_QUIET=1 yourself hides them instead. Run: npm run test:desktop. Pattern from ShotRef's test/desktop.cjs. */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promptjar-desk-'));
const apps = [];
const killTree = pid => { try { require('child_process').execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* gone */ } };
process.on('exit', () => apps.forEach(a => { try { killTree(a.process().pid); } catch (e) { /* gone */ } }));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* fake GitHub API: /repos/openai/whisper is found, /repos/slow/one answers after 1.5 s, everything else is 404 */
const REPOS = {
  'openai/whisper': { name: 'whisper', owner: { login: 'openai' }, description: 'Robust Speech Recognition', stargazers_count: 12345, language: 'Python', pushed_at: new Date(Date.now() - 3 * 864e5).toISOString() },
  'slow/one': { name: 'one', owner: { login: 'slow' }, description: 'Slow repo', stargazers_count: 5, language: 'Go', pushed_at: new Date().toISOString() },
};
const ghHits = [];
const gh = require('http').createServer((req, res) => {
  const m = /^\/repos\/([^/]+)\/([^/]+)$/.exec(req.url);
  const key = m && decodeURIComponent(m[1]) + '/' + decodeURIComponent(m[2]);
  ghHits.push(key);
  const body = REPOS[key];
  setTimeout(() => { res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(body || { message: 'Not Found' })); }, key === 'slow/one' ? 1500 : 0);
});
const ghReady = new Promise(r => gh.listen(0, '127.0.0.1', r));

let n = 0;
async function launch(dataDir, env, profile) {
  dataDir = dataDir || path.join(tmp, 'data' + (++n));
  await ghReady;
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + (profile || path.join(tmp, 'profile' + (++n)))], cwd: ROOT, env: { PROMPTJAR_TEST_BEHIND: '1', ...process.env, PROMPTJAR_TEST_NO_TOUR: '1', PROMPTJAR_DATA_DIR: dataDir, PROMPTJAR_GITHUB_API: 'http://127.0.0.1:' + gh.address().port, PROMPTJAR_ALLOW_LOCAL_SITES: '1', PROMPTJAR_BOOKMARKS_DIR: path.join(tmp, 'no-browsers'), ...(env || {}) } });
  apps.push(app);
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'), null, { timeout: 30000 });
  page.setDefaultTimeout(8000);
  return { app, page, errors, dataDir, file: path.join(dataDir, 'library.json') };
}
const kill = a => killTree(a.process().pid);
/* close the window the normal way (lets the page finish saving) and wait for the app to exit */
async function closeNormally(app) {
  const exited = new Promise(r => app.process().once('exit', r));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  assert.ok(await Promise.race([exited.then(() => true), sleep(12000).then(() => false)]), 'PromptJar is still running after its window was closed');
}
const readLib = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const waitSaved = async (file, test) => { for (let i = 0; i < 40; i++) { try { if (test(readLib(file))) return; } catch (e) { /* mid-write */ } await sleep(100); } throw new Error('save did not land'); };

/* the one Add button: open its menu, pick prompt / git / site */
const pick = async (page, kind) => { await page.click('#addBtn'); await page.click('[data-add="' + kind + '"]'); };

const tests = [];
const t = (name, fn) => tests.push({ name, fn });

t('first start: starter prompts, file created, no errors', async () => {
  const a = await launch();
  assert.equal(await a.page.locator('.card').count(), 11);
  assert.ok(fs.existsSync(a.file));
  assert.equal(await a.page.locator('#jars .jar-row').count(), 5);
  assert.deepEqual(a.errors, []);
  kill(a.app);
});

t('add a prompt, restart, it is still there', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Podcast intro');
  await a.page.fill('#eText', 'Write a 30-second intro for an episode about {topic}.');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.some(p => p.title === 'Podcast intro'));
  kill(a.app);
  const b = await launch(a.dataDir);
  assert.equal(await b.page.locator('.card h3', { hasText: 'Podcast intro' }).count(), 1);
  kill(b.app);
});

t('empty form shows both errors and saves nothing', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.click('#eSave');
  assert.ok(await a.page.locator('#fName.invalid').isVisible());
  assert.ok(await a.page.locator('#fText.invalid .err').isVisible());
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.length), 11);
  kill(a.app);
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
  const before = await a.app.evaluate(({ clipboard }) => clipboard.readText()); /* put the user's clipboard back afterwards */
  try { await fillAndCopy(a); } finally { await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), before); }
  kill(a.app);
});
async function fillAndCopy(a) {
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
  kill(a.app);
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
  kill(b.app);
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
  kill(a.app);
});

t('search filters and shows the empty state', async () => {
  const a = await launch();
  await a.page.fill('#q', 'caption');
  assert.equal(await a.page.locator('.card').count(), 1);
  await a.page.fill('#q', 'zzzz');
  assert.ok(await a.page.locator('#clearQ').isVisible());
  await a.page.click('#clearQ');
  assert.equal(await a.page.locator('.card').count(), 11);
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
});

t('description: optional, saved, shown under the title, searchable', async () => {
  const a = await launch();
  await a.page.click('[data-open="starter-2"]');
  assert.ok(await a.page.locator('#vDesc').isHidden());
  await a.page.click('#vEdit');
  await a.page.fill('#eDesc', 'For client posts on Fridays');
  await a.page.click('#eSave');
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-2').description === 'For client posts on Fridays');
  kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-open="starter-2"]');
  assert.equal(await b.page.textContent('#vDesc'), 'For client posts on Fridays');
  await b.page.keyboard.press('Escape');
  await b.page.fill('#q', 'fridays');
  assert.equal(await b.page.locator('.card').count(), 1);
  kill(b.app);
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
  kill(a.app);
});

t('restore from a good backup replaces the prompts after asking', async () => {
  const a = await launch();
  const good = path.join(a.dataDir, 'good.json');
  const lib = readLib(a.file); lib.prompts = lib.prompts.slice(0, 2);
  fs.writeFileSync(good, JSON.stringify(lib));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, good);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.click('#askYes');
  await waitSaved(a.file, l => l.prompts.length === 2);
  const kept = fs.readdirSync(a.dataDir).find(f => f.startsWith('library.before-restore-'));
  assert.ok(kept, 'a before-restore copy exists');
  assert.equal(readLib(path.join(a.dataDir, kept)).prompts.length, 11);
  /* later saves must not touch that copy */
  await a.page.click('[data-star]');
  await sleep(600);
  assert.equal(readLib(path.join(a.dataDir, kept)).prompts.length, 11);
  kill(a.app);
});

/* a valid backup of two prompts, ready to be picked in the Restore window */
async function twoPromptBackup(a, extra) {
  const f = path.join(a.dataDir, 'two.json'), lib = readLib(a.file);
  fs.writeFileSync(f, JSON.stringify({ ...lib, prompts: lib.prompts.slice(0, 2), ...extra }));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, f);
}
const askRestore = async a => { await a.page.click('#dataBtn'); await a.page.click('#restoreBtn'); await a.page.waitForSelector('#askOverlay.open'); };
const PIC = 'abcdef1234567890.png';

t('restore: Cancel changes nothing', async () => {
  const a = await launch();
  await twoPromptBackup(a, { siteImages: { [PIC]: makePng(8, 8, [1, 2, 3]).toString('base64') } });
  const before = fs.readFileSync(a.file, 'utf8');
  await askRestore(a);
  await a.page.click('#askNo');
  await sleep(600);
  assert.equal(await a.page.locator('.card').count(), 11);
  assert.equal(fs.readFileSync(a.file, 'utf8'), before);
  assert.ok(!fs.existsSync(path.join(a.dataDir, 'site-images', PIC)), 'no picture was put back');
  assert.deepEqual(fs.readdirSync(a.dataDir).filter(f => f.startsWith('library.before-restore-')), []);
  kill(a.app);
});

t('restore: without a safety copy of the current library, nothing is replaced', async () => {
  const a = await launch();
  await twoPromptBackup(a, { siteImages: { [PIC]: makePng(8, 8, [1, 2, 3]).toString('base64') } });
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
  kill(a.app);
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
  kill(a.app);
  const b = await launch();
  await slow(b);
  await sleep(300);
  await closeNormally(b.app);
  assert.equal(readLib(b.file).prompts.length, 2, 'the restore finished before the window closed');
  const kept = fs.readdirSync(b.dataDir).find(f => f.startsWith('library.before-restore-'));
  assert.equal(readLib(path.join(b.dataDir, kept)).prompts.length, 11);
});

t('restore: while a big backup is being read, no form can open under the question that follows', async () => {
  const a = await launch();
  await twoPromptBackup(a);
  await slowDown(a, 'pj:import', 1500);
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForFunction(() => /Opening your backup/.test(document.querySelector('#askTitle').textContent));
  await a.page.keyboard.press('Escape');
  await a.page.keyboard.press('Control+n');
  assert.ok(await a.page.locator('#addMenu').isHidden());
  await a.page.waitForFunction(() => /Replace your library/.test(document.querySelector('#askTitle').textContent));
  await a.page.click('#askNo');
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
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
  const gone = new Promise(r => a.app.process().once('exit', () => r(true)));
  await closeNormally(a.app);
  assert.equal(await Promise.race([gone, sleep(50).then(() => false)]), true, 'the app closed');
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
  await new Promise(r => { if (a.app.process().exitCode !== null) r(); else a.app.process().once('exit', r); });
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
  kill(a.app);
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
  kill(a.app);
});

t('restore is refused while the latest changes are not saved', async () => {
  const a = await launch();
  const good = path.join(a.dataDir, 'good.json');
  fs.writeFileSync(good, JSON.stringify(readLib(a.file)));
  await a.app.evaluate(({ dialog }, o) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o] }); }, good);
  fs.rmSync(a.file); fs.mkdirSync(a.file); /* from now on every save fails */
  await a.page.click('[data-star="starter-2"]');
  await a.page.waitForFunction(() => /Not saved/.test(document.querySelector('#saved').textContent), null, { timeout: 8000 });
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.click('#askYes');
  await a.page.waitForFunction(() => /Nothing was replaced/.test(document.querySelector('#askTitle').textContent), null, { timeout: 8000 });
  assert.equal(await a.page.evaluate(() => window.__pj.lib.prompts.find(p => p.id === 'starter-2').fav), true, 'the unsaved change is still there');
  kill(a.app);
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
  kill(a.app);
});

t('menu "Add…" does not wipe a half-typed prompt', async () => {
  const a = await launch();
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'Half typed');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('pj:menu', 'add-menu'));
  await sleep(200);
  assert.equal(await a.page.inputValue('#eName'), 'Half typed');
  kill(a.app);
});

t('a damaged prompts file is kept aside and the user is told', async () => {
  const dataDir = path.join(tmp, 'broken');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'library.json'), '{ broken');
  const a = await launch(dataDir);
  assert.ok(await a.page.locator('#notice').isVisible());
  assert.ok(fs.readdirSync(dataDir).some(f => f.startsWith('library.corrupt-')));
  kill(a.app);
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
  kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-section="gits"]');
  assert.equal(await b.page.locator('.repo-card').count(), 1);
  assert.match(await b.page.textContent('.repo-card'), /openai\/whisper.*Robust Speech Recognition.*12k/s);
  await b.page.click('[data-ropen]');
  assert.equal(await b.page.textContent('#gvNote'), 'For video subtitles');
  assert.deepEqual(b.errors, []);
  kill(b.app);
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
  kill(a.app);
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
  kill(a.app);
});

t('gits: saving while the lookup is still running waits for it', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/slow/one');
  await a.page.click('#gSave');
  await waitSaved(a.file, l => l.repos.length === 1 && l.repos[0].stars === 5 && l.repos[0].title === 'one');
  kill(a.app);
});

t('gits: open, copy link and copy clone work and count as recently used', async () => {
  const a = await launch();
  await addGit(a.page, 'https://github.com/openai/whisper');
  await a.page.waitForFunction(() => /Found it/.test(document.querySelector('#gLookup').textContent));
  await a.page.click('#gSave');
  await a.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
  const before = await a.app.evaluate(({ clipboard }) => clipboard.readText());
  try {
    await a.page.click('[data-rlink]');
    await a.page.waitForFunction(() => /Link copied/.test(document.querySelector('#toastText').textContent));
    assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), 'https://github.com/openai/whisper');
    await a.page.click('[data-rclone]');
    await a.page.waitForFunction(() => /Download command/.test(document.querySelector('#toastText').textContent));
    assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), 'git clone https://github.com/openai/whisper.git');
  } finally { await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), before); }
  await a.page.click('[data-rgo]');
  await sleep(200);
  assert.deepEqual(await a.app.evaluate(() => global.__opened), ['https://github.com/openai/whisper']);
  await waitSaved(a.file, l => l.repos[0].lastUsed > 0);
  await a.page.click('[data-view="recent"]');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  await a.page.click('[data-rstar]');
  await a.page.click('[data-view="fav"]');
  assert.equal(await a.page.locator('.repo-card').count(), 1);
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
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
  const f = SITE_FILES[req.url.split('?')[0]];
  res.writeHead(f ? 200 : 404, { 'content-type': f ? f[0] : 'text/plain' }); res.end(f ? f[1] : 'nope');
});
const siteReady = new Promise(r => site.listen(0, '127.0.0.1', r));
const S = p => 'http://127.0.0.1:' + site.address().port + p;

/* a fake %LOCALAPPDATA% with one Chrome profile */
async function fakeBookmarks() {
  await siteReady;
  const dir = path.join(tmp, 'appdata' + (++n));
  const prof = path.join(dir, 'Google', 'Chrome', 'User Data', 'Default');
  fs.mkdirSync(prof, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Google', 'Chrome', 'User Data', 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Ali' } } } }));
  const u = (name, url) => ({ type: 'url', name, url });
  fs.writeFileSync(path.join(prof, 'Bookmarks'), JSON.stringify({ roots: {
    bookmark_bar: { type: 'folder', name: 'Bookmarks bar', children: [u('My fonts', S('/page')), { type: 'folder', name: 'Study', children: [u('', S('/learn')), u('Script', 'javascript:void 0')] }] },
    other: { type: 'folder', name: 'Other bookmarks', children: [u('Bare', S('/bare'))] },
  } }));
  return dir;
}
async function withClipboard(a, text, fn) {
  const before = await a.app.evaluate(({ clipboard }) => clipboard.readText());
  try { await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), text); await fn(); }
  finally { await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), before); }
}
const imgLoaded = (page, sel) => page.waitForFunction(s => { const i = document.querySelector(s); return i && i.complete && i.naturalWidth > 0; }, sel);

t('add menu: one button, keys 1/2/3, Esc closes, Ctrl+N opens it', async () => {
  const a = await launch();
  await withClipboard(a, 'just some words', async () => {
    assert.equal((await a.page.textContent('#addBtn')).trim(), 'New prompt');
    await a.page.click('#addBtn');
    assert.ok(await a.page.locator('#addMenu').isVisible());
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.add), 'prompt');
    await a.page.keyboard.press('Escape');
    assert.ok(!(await a.page.locator('#addMenu').isVisible()));
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addBtn');
    await a.page.keyboard.press('Control+n');
    await a.page.waitForSelector('#addMenu:not([hidden])');
    await a.page.keyboard.press('3');
    await a.page.waitForSelector('#siteEditOverlay.open');
    assert.equal(await a.page.getAttribute('[data-section="sites"]', 'aria-pressed'), 'true');
    await a.page.keyboard.press('Escape');
    await a.page.click('#addBtn');
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.add), 'site', 'focus starts on the section on screen');
    await a.page.keyboard.press('2');
    await a.page.waitForSelector('#gitEditOverlay.open');
  });
  assert.deepEqual(a.errors, []);
  kill(a.app);
});

t('smart add: a copied link is offered on top; 1 still adds a prompt; a GitHub link goes to Git', async () => {
  const a = await launch();
  await siteReady;
  await withClipboard(a, S('/page?utm_source=mail'), async () => {
    await a.page.click('#addBtn');
    await a.page.waitForSelector('#addCopied:not([hidden])');
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'addCopied');
    assert.match(await a.page.textContent('#addCopiedText'), /127\.0\.0\.1 · Website/);
    await a.page.keyboard.press('1');
    await a.page.waitForSelector('#editOverlay.open');
    await a.page.keyboard.press('Escape');
    await a.page.click('#addBtn');
    await a.page.waitForFunction(() => document.activeElement.id === 'addCopied');
    await a.page.keyboard.press('Enter');
    await a.page.waitForSelector('#siteEditOverlay.open');
    assert.equal(await a.page.inputValue('#sUrl'), S('/page'), 'tracking bits removed');
    await a.page.waitForFunction(() => document.querySelector('#sTitle').value === 'Cozy Fonts');
  });
  await a.page.keyboard.press('Escape');
  await withClipboard(a, 'https://github.com/openai/whisper', async () => {
    await a.page.click('#addBtn');
    await a.page.waitForSelector('#addCopied:not([hidden])');
    assert.match(await a.page.textContent('#addCopiedText'), /github\.com · Git/);
    await a.page.click('#addCopied');
    await a.page.waitForSelector('#gitEditOverlay.open');
    assert.equal(await a.page.inputValue('#gUrl'), 'https://github.com/openai/whisper');
    await a.page.waitForFunction(() => document.querySelector('#gTitle').value === 'whisper');
  });
  assert.deepEqual(a.errors, []);
  kill(a.app);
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
  kill(a.app);
  const b = await launch(a.dataDir);
  await b.page.click('[data-section="sites"]');
  assert.equal(await b.page.locator('.site-card').count(), 1);
  await imgLoaded(b.page, '.site-card .site-pic img');
  await imgLoaded(b.page, '.site-card img.site-icon');
  await b.page.click('[data-sopen]');
  assert.equal(await b.page.textContent('#svNote'), 'For thumbnails');
  await imgLoaded(b.page, '#svPic img');
  assert.deepEqual(b.errors, []);
  kill(b.app);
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
  await a.page.click('#sToGit');
  await a.page.waitForSelector('#gitEditOverlay.open');
  assert.equal(await a.page.inputValue('#gUrl'), 'https://github.com/openai/whisper');
  await a.page.fill('#gUrl', S('/page'));
  await a.page.waitForSelector('#gSiteOffer:not([hidden])');
  kill(a.app);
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
  const before = await a.app.evaluate(({ clipboard }) => clipboard.readText());
  try {
    await a.page.click('[data-slink]');
    await a.page.waitForFunction(() => /Link copied/.test(document.querySelector('#toastText').textContent));
    assert.equal(await a.app.evaluate(({ clipboard }) => clipboard.readText()), S('/page'));
  } finally { await a.app.evaluate(({ clipboard }, s) => clipboard.writeText(s), before); }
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
  kill(a.app);
});

t('import bookmarks: folders become jars, links come in, details fill in by themselves', async () => {
  const bm = await fakeBookmarks();
  const a = await launch(null, { PROMPTJAR_BOOKMARKS_DIR: bm });
  await a.page.click('[data-section="sites"]');
  await a.page.click('#importBtn');
  await a.page.waitForSelector('[data-ifold]');
  assert.equal(await a.page.textContent('#iFrom option'), 'Chrome - Ali (Default)');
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
  kill(a.app);
});

t('import bookmarks: a restart finishes the fill-in that was still waiting', async () => {
  const a = await launch();
  await siteReady;
  kill(a.app);
  const lib = readLib(a.file);
  lib.sites = [{ id: 'w1', url: S('/learn'), title: '127.0.0.1', jarId: 's-tools', needsInfo: true, created: 1 }];
  fs.writeFileSync(a.file, JSON.stringify(lib));
  const b = await launch(a.dataDir);
  await waitSaved(b.file, l => l.sites[0].needsInfo === false);
  assert.equal(readLib(b.file).sites[0].title, 'Learn & grow');
  kill(b.app);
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
  await a.page.click('#dataBtn'); await a.page.click('#restoreBtn');
  await a.page.waitForSelector('#askOverlay.open');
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
  kill(a.app);
});

t('an older library file (0.2.0, no websites) opens with the starter website jars', async () => {
  const a = await launch();
  kill(a.app);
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
  kill(b.app);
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
});

t('update found: it downloads by itself, then Restart to update with See what is new; About shows each step', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', notes: FAKE_NOTES, autoDelay: 600000 }) });
  await menuClick(a, 'about');
  await a.page.waitForSelector('#dlgOverlay.open .dlg-k-about');
  assert.equal(await a.page.textContent('.about-upd-text'), 'PromptJar checks for updates each time it starts.');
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
  kill(a.app);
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
  kill(a.app);
  /* closed while GitHub is still being asked: the late answer opens nothing */
  const b = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, changelog: FAKE_LOG, changelogDelay: 3000 }) });
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await b.page.click('[data-dlg-answer="news"]');
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-checking');
  await b.page.keyboard.press('Escape');
  await sleep(3500);
  assert.equal(await b.page.$('#dlgOverlay.open'), null);
  kill(b.app);
  /* one version with 5 items and the general line: 5 items, the general line apart */
  const five = [1, 2, 3, 4, 5].map(i => 'Item ' + i);
  const c = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, notes: five.concat(GENERAL).map(i => '- ' + i).join('\n') }) });
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
  await c.page.click('[data-dlg-answer="news"]');
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-update');
  assert.deepEqual(await newsShown(c.page), { title: 'What’s new in 9.9.0', versions: [], items: five, general: [GENERAL] });
  kill(c.app);
});

t('a downloaded update installs when PromptJar closes after Later; Restart to update installs and opens it again', async () => {
  const start = async extra => {
    const log = path.join(tmp, 'installs' + (++n));
    const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '9.9.0', autoDelay: 300, installLog: log, ...extra }) });
    await a.page.waitForSelector('#dlgOverlay.open .dlg-k-ready', { timeout: 10000 });
    return { ...a, installs: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []) };
  };
  const exit = a => Promise.race([new Promise(r => a.app.process().once('exit', () => r(true))), sleep(8000).then(() => false)]);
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
});

t('up to date and could-not-check messages are PromptJar windows too', async () => {
  const a = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: '0.0.0-same', autoDelay: 600000 }) });
  const ver = await a.app.evaluate(({ app }) => app.getVersion());
  kill(a.app);
  const b = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ version: ver, autoDelay: 600000 }) });
  await menuClick(b, 'check-updates');
  await b.page.waitForSelector('#dlgOverlay.open .dlg-k-ok');
  assert.match(await dlgText(b.page), /up to date/);
  await b.page.click('[data-dlg-answer="ok"]');
  kill(b.app);
  const c = await launch(null, { PROMPTJAR_TEST_UPDATE: JSON.stringify({ fail: 'getaddrinfo ENOTFOUND github.com', autoDelay: 600000 }) });
  await menuClick(c, 'check-updates');
  await c.page.waitForSelector('#dlgOverlay.open .dlg-k-warn');
  assert.match(await dlgText(c.page), /couldn’t reach GitHub/);
  kill(c.app);
});

t('after an update, the first start shows every version since the old one, once; About and Help open the same list again; never on a fresh install', async () => {
  const fresh = path.join(tmp, 'profile-fresh');
  const f = await launch(null, null, fresh);
  const ver = await f.app.evaluate(({ app }) => app.getVersion());
  await sleep(1500);
  assert.equal(await f.page.$('#dlgOverlay.open'), null);
  kill(f.app);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fresh, 'promptjar-settings.json'), 'utf8')).lastVersion, ver);
  /* what the shipped CHANGELOG says, newest first */
  const log = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').split(/^## /m).slice(1).map(s => ({ version: s.split(' ')[0], items: s.split(/\r?\n/).filter(l => l.startsWith('- ')).map(l => l.slice(2)) }));
  const since = v => { const newer = log.slice(0, log.findIndex(c => c.version === v)).map(c => ({ ...c, items: c.items.filter(i => i !== GENERAL) })).filter(c => c.items.length);
    return { title: 'What’s new since ' + v, versions: newer.map(c => 'Version ' + c.version), items: newer.flatMap(c => c.items), general: [GENERAL] }; };
  assert.ok(since('0.4.0').versions.length >= 2);
  const own = { title: 'What’s new in ' + ver, versions: [], items: log[0].items, general: [] };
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
    kill(a.app);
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
    kill(b.app);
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
  kill(a.app);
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
  kill(a.app);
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
  kill(a.app);
});

t('the selected jar edit pencil shows fully when it has keyboard focus', async () => {
  const a = await launch();
  await a.page.click('.jar-row .nav-btn');
  await a.page.focus('.jar-row:has(.nav-btn[aria-current="true"]) .nav-btn');
  await a.page.keyboard.press('Tab');
  const o = await a.page.evaluate(() => { const e = document.activeElement; return [e.classList.contains('jar-edit'), getComputedStyle(e).opacity]; });
  assert.deepEqual(o, [true, '1']);
  kill(a.app);
});

t('a junk theme in the settings file opens as Match Windows', async () => {
  const profile = path.join(tmp, 'theme-junk');
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify({ theme: 'blue' }));
  const a = await launch(null, null, profile);
  assert.equal(await a.page.getAttribute('#themeBtn', 'title'), 'Theme: Match Windows');
  assert.equal(await themeChecked(a), 'system');
  kill(a.app);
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
  kill(a.app);
});

t('test runs stay out of the way: the window is visible but never focused; the optional quiet switch makes it see-through and unfocusable', async () => {
  const look = a => a.app.evaluate(({ BrowserWindow }) => { const x = BrowserWindow.getAllWindows()[0]; return { visible: x.isVisible(), opacity: x.getOpacity(), focusable: x.isFocusable(), focused: x.isFocused() }; });
  const settle = async (a, opacity) => { let w; for (let i = 0; i < 100; i++) { w = await look(a); if (w.visible && w.opacity === opacity) break; await sleep(100); } return w; }; /* shown on ready-to-show, opaque once it is behind the others */
  const a = await launch(null, { PROMPTJAR_TEST_QUIET: '' });
  assert.deepEqual(await settle(a, 1), { visible: true, opacity: 1, focusable: true, focused: false });
  kill(a.app);
  const b = await launch(null, { PROMPTJAR_TEST_QUIET: '1' });
  assert.deepEqual(await settle(b, 0), { visible: true, opacity: 0, focusable: false, focused: false });
  kill(b.app);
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
  for (const [n, sel] of [[2, '.jars-block'], [3, '#addBtn'], [4, '.search'], [5, '#grid .card .cbtn']]) {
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
  kill(b.app);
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
  kill(b.app);
});

t('no title bar: no menu row, and the top strip drags the window', async () => {
  const a = await launch();
  const overlay = await a.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w.isMenuBarVisible(); });
  assert.equal(overlay, false, 'no menu bar row');
  assert.equal(await a.page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).webkitAppRegion || getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region')), 'drag');
  kill(a.app);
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
  kill(a.app);
  /* an existing user (settings file from 0.4.0) updating: no tour */
  const profile = path.join(tmp, 'tour-update'); fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'promptjar-settings.json'), JSON.stringify({ lastVersion: '0.4.0' }));
  const b = await launch(null, { PROMPTJAR_TEST_NO_TOUR: '' }, profile);
  await sleep(1500);
  assert.equal(await b.page.locator('#tourOverlay.open').count(), 0, 'no tour after an update');
  kill(b.app);
});

/* optional filter: `npm run test:desktop -- gits backup` runs only tests whose name contains any of the words (case-insensitive) */
const words = process.argv.slice(2).map(w => w.toLowerCase());
const picked = words.length ? tests.filter(x => words.some(w => x.name.toLowerCase().includes(w))) : tests;
if (!picked.length) { console.log('No test name contains: ' + words.join(', ')); process.exit(1); }

(async () => {
  let failed = 0;
  for (const x of picked) {
    const t0 = Date.now();
    try { await x.fn(); console.log('ok   ' + x.name + ' (' + (Date.now() - t0) + ' ms)'); }
    catch (e) { failed++; console.log('FAIL ' + x.name + '\n     ' + String(process.env.PJ_STACK && e && e.stack || e && e.message || e).split('\n').slice(0, 14).join('\n     ')); }
  }
  console.log(`\n${picked.length - failed}/${picked.length} passed` + (picked.length < tests.length ? ` (filtered: ${picked.length} of ${tests.length})` : ''));
  gh.close(); site.close();
  process.exit(failed ? 1 : 0);
})();

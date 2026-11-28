/* Desktop checks: launch the real Electron app (electron .) with a temp data folder and click through it.
 * Run: npm run test:desktop. Pattern from ShotRef's test/desktop.cjs. */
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
async function launch(dataDir) {
  dataDir = dataDir || path.join(tmp, 'data' + (++n));
  await ghReady;
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + path.join(tmp, 'profile' + (++n))], cwd: ROOT, env: { ...process.env, PROMPTJAR_DATA_DIR: dataDir, PROMPTJAR_GITHUB_API: 'http://127.0.0.1:' + gh.address().port } });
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
  await Promise.race([exited, sleep(6000)]);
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
  assert.match(await a.page.textContent('#toastText'), /1 blank still empty/);
  await waitSaved(a.file, l => l.prompts.find(p => p.id === 'starter-1').lastUsed > 0);
  await a.page.keyboard.press('Escape');
  await a.page.click('[data-view="recent"]');
  assert.equal(await a.page.locator('.card').count(), 1);
}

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
  await a.page.click('#backupBtn');
  for (let i = 0; i < 30 && !fs.existsSync(bak); i++) await sleep(100);
  assert.equal(readLib(bak).prompts.length, 11);
  await a.page.click('#restoreBtn');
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
  await a.page.click('#restoreBtn');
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

t('a prompts file that can not be read is left alone and nothing is written over it', async () => {
  const dataDir = path.join(tmp, 'locked');
  fs.mkdirSync(path.join(dataDir, 'library.json'), { recursive: true }); /* reading a folder fails like a locked file */
  const a = await launch(dataDir);
  assert.ok(await a.page.locator('#notice').isVisible());
  assert.match(await a.page.textContent('#noticeText'), /prompts are safe/);
  await pick(a.page, 'prompt');
  await a.page.fill('#eName', 'X'); await a.page.fill('#eText', 'Y');
  await a.page.click('#eSave');
  await sleep(600);
  assert.ok(fs.statSync(path.join(dataDir, 'library.json')).isDirectory());
  assert.match(await a.page.textContent('#saved'), /Not saved/);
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
    await a.page.waitForFunction(() => /Clone command/.test(document.querySelector('#toastText').textContent));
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

(async () => {
  let failed = 0;
  for (const x of tests) {
    const t0 = Date.now();
    try { await x.fn(); console.log('ok   ' + x.name + ' (' + (Date.now() - t0) + ' ms)'); }
    catch (e) { failed++; console.log('FAIL ' + x.name + '\n     ' + String(e && e.message || e).split('\n').slice(0, 4).join('\n     ')); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  gh.close();
  process.exit(failed ? 1 : 0);
})();

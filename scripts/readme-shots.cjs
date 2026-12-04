/* Showcase screenshots for README.md -> docs/img/NN-name.png. Quiet (no window comes to the front).
 * Fills a sample library the way a person would: the app's own lookups fetch real public GitHub repos and websites
 * (needs internet, about 20 GitHub lookups). Run: npm run readme-shots [-- --only NN] */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');
const store = require('../electron/store.cjs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'img');
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promptjar-shots-'));
const DATA = path.join(tmp, 'data');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const REPOS = [
  ['g-ai', 'https://github.com/openai/whisper', true, 'Subtitles for every interview, offline.'],
  ['g-ai', 'https://github.com/comfyanonymous/ComfyUI', true, ''],
  ['g-ai', 'https://github.com/ggml-org/llama.cpp', false, ''],
  ['g-ai', 'https://github.com/AUTOMATIC1111/stable-diffusion-webui', false, ''],
  ['g-video', 'https://github.com/yt-dlp/yt-dlp', true, 'Grab reference clips for mood boards.'],
  ['g-video', 'https://github.com/obsproject/obs-studio', false, ''],
  ['g-video', 'https://github.com/HandBrake/HandBrake', false, ''],
  ['g-apps', 'https://github.com/microsoft/vscode', false, ''],
  ['g-apps', 'https://github.com/electron/electron', false, ''],
];
/* more than needed: sites that block lookups or have no picture/description are skipped, 3 kept per jar */
const SITES = [
  ['s-tools', 'https://www.figma.com', true], ['s-tools', 'https://coolors.co', false], ['s-tools', 'https://www.photopea.com', false],
  ['s-tools', 'https://elevenlabs.io', false], ['s-tools', 'https://runwayml.com', false], ['s-tools', 'https://www.raycast.com', false],
  ['s-inspo', 'https://www.awwwards.com', true], ['s-inspo', 'https://www.framer.com', false], ['s-inspo', 'https://linear.app', false],
  ['s-inspo', 'https://www.siteinspire.com', false], ['s-inspo', 'https://godly.website', false], ['s-inspo', 'https://mobbin.com', false],
  ['s-learn', 'https://developer.mozilla.org', false], ['s-learn', 'https://web.dev', false], ['s-learn', 'https://www.freecodecamp.org', false],
  ['s-learn', 'https://www.ted.com', false], ['s-learn', 'https://www.coursera.org', false],
];

async function launch(size = [1280, 800]) {
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + path.join(tmp, 'profile')], cwd: ROOT,
    env: { ...process.env, PROMPTJAR_TEST_QUIET: '1', PROMPTJAR_TEST_NO_TOUR: '1', PROMPTJAR_DATA_DIR: DATA, PROMPTJAR_BOOKMARKS_DIR: path.join(tmp, 'none') } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForFunction(() => window.__pj && !document.body.classList.contains('loading'), null, { timeout: 30000 });
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), size);
  await page.emulateMedia({ colorScheme: 'light' });
  return { app, page, errors };
}
const kill = a => { try { require('child_process').execFileSync('taskkill', ['/PID', String(a.app.process().pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* gone */ } };

/* 1. the sample library, looked up by the app itself */
async function buildLibrary() {
  const a = await launch();
  const lib = store.defaultLibrary();
  const now = Date.now();
  lib.prompts.forEach((p, i) => { p.created = now - (i + 1) * 36e5; if (i % 4 === 0) p.lastUsed = now - i * 6e5; });
  lib.prompts.find(p => p.title === 'YouTube script outline').description = 'My go-to opener for every episode.';
  let k = 0;
  for (const [jarId, url, fav, note] of REPOS) {
    const r = await a.page.evaluate(u => window.promptjar.repoInfo(u), url);
    if (!r.ok) { console.log('repo lookup failed: ' + url + ' ' + r.error); continue; }
    lib.repos.push({ id: 'r' + (++k), ...r.info, jarId, fav, note, lastUsed: fav ? now - k * 6e5 : 0, created: now - k * 36e5 });
  }
  for (const [jarId, url, fav] of SITES) {
    const r = await a.page.evaluate(u => window.promptjar.siteInfo(u), url);
    if (!r.ok || !r.info.image || !r.info.description) { console.log('skipped (no picture or description): ' + url); continue; }
    if (lib.sites.filter(x => x.jarId === jarId).length >= 3) continue;
    const first = !lib.sites.some(x => x.jarId === jarId); /* the first site kept in each jar is a favourite */
    lib.sites.push({ id: 's' + (++k), url: r.url, title: r.info.title, description: r.info.description, icon: r.info.icon, image: r.info.image, jarId, fav: first, note: '', lastUsed: first ? now - k * 6e5 : 0, created: now - k * 36e5 });
  }
  kill(a);
  fs.writeFileSync(path.join(DATA, 'library.json'), JSON.stringify(lib, null, 2));
  console.log('library: ' + lib.prompts.length + ' prompts, ' + lib.repos.length + ' gits, ' + lib.sites.length + ' websites');
}

const section = (p, s) => p.click('[data-section="' + s + '"]');
const SHOTS = [
  ['01', 'prompt-library', async () => {}],
  ['02', 'fill-in-the-blanks', async p => {
    await p.click('[data-open="starter-1"]'); await p.waitForSelector('#viewOverlay.open');
    const blanks = await p.$$('[data-blank]');
    if (blanks[0]) await blanks[0].fill('home espresso on a budget');
    if (blanks[1]) await blanks[1].fill('subscribe for part two');
    await p.click('#viewOverlay h2, #vTitle');
  }],
  ['03', 'gits', async p => { await section(p, 'gits'); }],
  ['04', 'websites', async p => { await section(p, 'sites'); await p.waitForFunction(() => [...document.images].every(i => i.complete)); }],
  ['05', 'one-search', async p => { await p.fill('#q', 'video'); }],
  ['06', 'add-anything', async p => { await p.click('#addBtn'); await p.waitForSelector('#addMenu:not([hidden])'); }],
  ['07', 'dark-mode', async p => { await p.emulateMedia({ colorScheme: 'dark' }); await section(p, 'sites'); await p.waitForFunction(() => [...document.images].every(i => i.complete)); }],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(DATA, { recursive: true });
  await buildLibrary();
  let bad = 0;
  for (const [id, name, setup] of SHOTS) {
    if (only && only !== id) continue;
    const a = await launch();
    try {
      await setup(a.page);
      await sleep(800);
      await a.page.screenshot({ path: path.join(OUT, id + '-' + name + '.png') });
      console.log((a.errors.length ? 'ERRORS ' : 'ok     ') + id + '-' + name + (a.errors.length ? ': ' + a.errors.join(' | ') : ''));
      if (a.errors.length) bad++;
    } catch (e) { bad++; console.log('FAIL   ' + id + '-' + name + ': ' + String(e.message).split('\n')[0]); }
    kill(a);
  }
  console.log('saved to ' + OUT);
  process.exit(bad ? 1 : 0);
})();

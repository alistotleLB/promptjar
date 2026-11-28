/* PromptJar's library file: one JSON file holding every jar and prompt.
 * Rules: never lose prompts. Writes go to a temp file and are renamed over the old one, the previous file is kept as
 * .bak, and a file that can't be read is moved aside (never overwritten) before falling back to .bak or the starter set. */
const fs = require('fs');
const path = require('path');
const { validName } = require('../src/repolink.js');
const { normalizeSiteUrl, siteDomain } = require('../src/sitelink.js');
const IMAGE_NAME = /^[a-z0-9]{6,40}\.(png|jpg)$/;

const COLORS = ['peach', 'mint', 'butter', 'pink', 'sky', 'lilac', 'sand', 'sage'];
const ICONS = ['video', 'pen', 'people', 'chat', 'doc', 'star', 'bulb', 'code', 'heart', 'music'];
const LIMITS = { jarName: 40, title: 120, description: 300, text: 20000, note: 2000, language: 40 }; /* same as the maxlength of the page's fields; there is no cap on how many */
const SNAPSHOT_DAYS = 14;

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);

function defaultLibrary() {
  const now = Date.now();
  const jars = [
    { id: 'video', name: 'Video and scripts', color: 'peach', icon: 'video' },
    { id: 'writing', name: 'Writing', color: 'mint', icon: 'pen' },
    { id: 'training', name: 'Training', color: 'butter', icon: 'people' },
    { id: 'social', name: 'Social media', color: 'pink', icon: 'chat' },
    { id: 'research', name: 'Research', color: 'sky', icon: 'doc' },
  ];
  const starters = [
    ['video', true, 'YouTube script outline', 'Write a 5-part outline for a YouTube video about {topic}. Open with a 10-second hook, keep each part under a minute, and end with a clear call to action to {action}.'],
    ['social', false, 'Instagram caption, 3 tones', 'Write three Instagram captions for a post about {subject}: one warm, one professional, one playful. Add five relevant hashtags to each.'],
    ['training', true, 'Workshop icebreakers', 'Suggest six quick icebreaker activities for a life skills session with {group}. No materials needed, each under 10 minutes.'],
    ['video', false, 'B-roll shot list', 'Make a shot list of B-roll for a video about {topic}, filmed in {location}. Group shots by scene and mark the must-haves.'],
    ['writing', false, 'Make it friendlier', 'Rewrite this text so it sounds warm and friendly without losing any facts. Keep it about the same length.\n\n{text}'],
    ['research', true, 'Interview questions', 'I am interviewing {person} about {topic}. Write 12 open questions, from easy warm-ups to deeper ones, and a follow-up for each.'],
    ['writing', false, 'Newsletter intro', 'Write a short, personal opening paragraph for this month’s newsletter. The main news is {news}.'],
    ['social', false, 'Reel hook ideas', 'Give me 10 scroll-stopping first lines for a 30-second reel about {subject}.'],
    ['training', false, 'Session plan, 90 minutes', 'Plan a 90-minute training session on {skill} for {group}. Include timings, one hands-on activity, and a two-minute wrap-up.'],
    ['research', false, 'Summarize an article', 'Summarize this article in five bullet points, then list anything that sounds doubtful and should be checked.\n\n{article}'],
    ['video', false, 'Video title ideas', 'Give me 10 title options for a video about {subject}. Keep them under 60 characters and avoid clickbait.'],
  ];
  const prompts = starters.map(([jarId, fav, title, text], i) => ({ id: 'starter-' + (i + 1), jarId, title, text, fav, lastUsed: 0, created: now - i * 1000 }));
  return { app: 'promptjar', version: 1, jars, prompts, repoJars: defaultRepoJars(), repos: [], siteJars: defaultSiteJars(), sites: [] };
}

/* the Gits section's own jars; they start empty */
function defaultRepoJars() {
  return [
    { id: 'g-ai', name: 'AI tools', color: 'lilac', icon: 'bulb' },
    { id: 'g-video', name: 'Video', color: 'peach', icon: 'video' },
    { id: 'g-apps', name: 'Apps and code', color: 'sky', icon: 'code' },
  ];
}

/* the Websites section's own jars; they start empty */
function defaultSiteJars() {
  return [
    { id: 's-tools', name: 'Tools', color: 'sky', icon: 'code' },
    { id: 's-inspo', name: 'Inspiration', color: 'pink', icon: 'heart' },
    { id: 's-learn', name: 'Learning', color: 'butter', icon: 'bulb' },
  ];
}

/* a saved website is kept as long as its link is a valid http(s) link; a missing title falls back to the domain.
 * icon and image are file names inside site-images (never paths) */
function cleanSites(list, jars) {
  const jarIds = new Set(jars.map(j => j.id));
  const ids = new Set();
  const sites = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const url = normalizeSiteUrl(s.url);
    if (!url) continue;
    let id = str(s.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    sites.push({
      id, url,
      title: str(s.title, LIMITS.title).trim() || siteDomain(url).slice(0, LIMITS.title),
      description: str(s.description, LIMITS.description).trim(),
      note: str(s.note, LIMITS.note).trim(),
      jarId: jarIds.has(s.jarId) ? s.jarId : jars[0].id,
      icon: IMAGE_NAME.test(s.icon) ? s.icon : '',
      image: IMAGE_NAME.test(s.image) ? s.image : '',
      fav: s.fav === true,
      lastUsed: Number.isFinite(s.lastUsed) ? s.lastUsed : 0,
      created: Number.isFinite(s.created) ? s.created : 0,
      needsInfo: s.needsInfo === true,
    });
  }
  return sites;
}

function cleanJars(list, fallbackName) {
  const ids = new Set();
  const jars = [];
  for (const j of list) {
    if (!j || typeof j !== 'object') continue;
    const name = str(j.name, LIMITS.jarName).trim();
    if (!name) continue;
    let id = str(j.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    jars.push({ id, name, color: COLORS.includes(j.color) ? j.color : COLORS[jars.length % COLORS.length], icon: ICONS.includes(j.icon) ? j.icon : 'star' });
  }
  if (!jars.length) jars.push({ id: uid(), name: fallbackName, color: 'peach', icon: 'star' });
  return jars;
}

/* a saved git is kept as long as its owner/repo is valid; a missing title falls back to the repo name */
function cleanRepos(list, jars) {
  const jarIds = new Set(jars.map(j => j.id));
  const ids = new Set();
  const repos = [];
  for (const r of list) {
    if (!r || typeof r !== 'object' || !validName(r.owner, r.repo)) continue;
    let id = str(r.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    repos.push({
      id, owner: r.owner, repo: r.repo,
      title: str(r.title, LIMITS.title).trim() || r.repo.slice(0, LIMITS.title),
      description: str(r.description, LIMITS.description).trim(),
      note: str(r.note, LIMITS.note).trim(),
      jarId: jarIds.has(r.jarId) ? r.jarId : jars[0].id,
      stars: Number.isFinite(r.stars) && r.stars >= 0 ? Math.floor(r.stars) : null,
      language: str(r.language, LIMITS.language).trim(),
      pushedAt: Number.isFinite(r.pushedAt) ? r.pushedAt : 0,
      fav: r.fav === true,
      lastUsed: Number.isFinite(r.lastUsed) ? r.lastUsed : 0,
      created: Number.isFinite(r.created) ? r.created : 0,
    });
  }
  return repos;
}

/* returns a clean copy, or null if this is not a PromptJar library at all */
function normalizeLibrary(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.app !== 'promptjar' || !Array.isArray(raw.jars) || !Array.isArray(raw.prompts)) return null;
  const jars = cleanJars(raw.jars, 'My prompts');
  const jarIds = new Set(jars.map(j => j.id));
  const pids = new Set();
  const prompts = [];
  for (const p of raw.prompts) {
    if (!p || typeof p !== 'object') continue;
    const title = str(p.title, LIMITS.title).trim();
    const text = str(p.text, LIMITS.text);
    if (!title || !text.trim()) continue;
    let id = str(p.id, 60) || uid();
    if (pids.has(id)) id = uid();
    pids.add(id);
    prompts.push({
      id, title, text,
      description: str(p.description, LIMITS.description).trim(), /* optional, '' when empty */
      jarId: jarIds.has(p.jarId) ? p.jarId : jars[0].id,
      fav: p.fav === true,
      lastUsed: Number.isFinite(p.lastUsed) ? p.lastUsed : 0,
      created: Number.isFinite(p.created) ? p.created : 0,
    });
  }
  /* files from before the Gits section have no repoJars: give them the starter git jars */
  const repoJars = Array.isArray(raw.repoJars) ? cleanJars(raw.repoJars, 'My gits') : defaultRepoJars();
  const repos = cleanRepos(Array.isArray(raw.repos) ? raw.repos : [], repoJars);
  /* files from before the Websites section have no siteJars: give them the starter website jars */
  const siteJars = Array.isArray(raw.siteJars) ? cleanJars(raw.siteJars, 'My websites') : defaultSiteJars();
  const sites = cleanSites(Array.isArray(raw.sites) ? raw.sites : [], siteJars);
  return { app: 'promptjar', version: 1, jars, prompts, repoJars, repos, siteJars, sites };
}

const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
/* sync tools (OneDrive) and antivirus can hold a file for a moment: retry a few times */
async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (i >= 5 || !BUSY.includes(e && e.code)) throw e; await new Promise(r => setTimeout(r, 100 * (i + 1))); }
  }
}

/* write a temp file, flush it to disk, then rename it over the target, so a crash never leaves a half-written file */
async function writeAtomic(file, data) {
  const tmp = file + '.tmp-' + process.pid + '-' + uid();
  try {
    const fh = await fs.promises.open(tmp, 'w');
    try { await fh.writeFile(data, 'utf8'); await fh.sync(); } finally { await fh.close(); }
    await retry(() => fs.promises.rename(tmp, file));
  } catch (e) { await fs.promises.unlink(tmp).catch(() => {}); throw e; }
}

const stampNow = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const dayNow = () => new Date().toISOString().slice(0, 10);

/* the first save of each day keeps yesterday's file in snapshots/, and only the newest SNAPSHOT_DAYS are kept */
async function snapshotDaily(file) {
  const dir = path.join(path.dirname(file), 'snapshots');
  const target = path.join(dir, 'library-' + dayNow() + '.json');
  if (fs.existsSync(target) || !fs.existsSync(file)) return;
  await fs.promises.mkdir(dir, { recursive: true });
  await retry(() => fs.promises.copyFile(file, target));
  const old = (await fs.promises.readdir(dir)).filter(n => /^library-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().slice(0, -SNAPSHOT_DAYS);
  for (const n of old) await fs.promises.unlink(path.join(dir, n)).catch(() => {});
}

/* saves run one at a time, in the order they were asked for */
let chain = Promise.resolve();
function saveLibrary(file, library) {
  const run = chain.then(async () => {
    const clean = normalizeLibrary(library);
    if (!clean) throw new Error('That is not a PromptJar library.');
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    /* safety copies are best effort: a locked .bak or snapshot must never stop the real save */
    await snapshotDaily(file).catch(e => console.error('PromptJar: snapshot skipped', e && e.code));
    await retry(() => fs.promises.copyFile(file, file + '.bak')).catch(e => { if (e.code !== 'ENOENT') console.error('PromptJar: .bak skipped', e.code); });
    await writeAtomic(file, JSON.stringify(clean, null, 2));
  });
  chain = run.catch(() => {});
  return run;
}
/* resolves once every save asked for so far has finished */
const idle = () => chain;

/* before a restore replaces everything: keep a dated copy of the current file; returns its name */
async function keepCopy(file, label) {
  const name = 'library.' + label + '-' + stampNow() + '.json';
  await retry(() => fs.promises.copyFile(file, path.join(path.dirname(file), name)));
  return name;
}

/* null = the file was read but isn't a usable library. Read errors (locked, offline OneDrive file) are thrown. */
async function readLib(file) {
  const text = await retry(() => fs.promises.readFile(file, 'utf8'));
  try { return normalizeLibrary(JSON.parse(text)); } catch (e) { return null; }
}

async function loadLibrary(file) {
  let lib;
  try { lib = await readLib(file); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e; /* the file is there but can't be read right now: never treat it as damaged */
    const d = defaultLibrary(); await saveLibrary(file, d); return { library: d, notice: null };
  }
  if (lib) return { library: lib, notice: null };
  /* the file was read but is damaged: copy it aside for rescue first (stop if that fails), then fall back */
  await retry(() => fs.promises.copyFile(file, path.join(path.dirname(file), 'library.corrupt-' + stampNow() + '.json')));
  let bak = null;
  try { bak = await readLib(file + '.bak'); } catch (e) { /* no usable backup */ }
  if (bak) {
    await writeAtomic(file, JSON.stringify(bak, null, 2));
    return { library: bak, notice: 'Your prompts file couldn’t be read, so PromptJar opened the last backup. The damaged file was kept next to it.' };
  }
  const d = defaultLibrary();
  await writeAtomic(file, JSON.stringify(d, null, 2));
  return { library: d, notice: 'Your prompts file couldn’t be read and there was no backup, so PromptJar started fresh. The damaged file was kept in the PromptJar folder.' };
}

module.exports = { COLORS, ICONS, LIMITS, IMAGE_NAME, defaultLibrary, normalizeLibrary, loadLibrary, saveLibrary, writeAtomic, idle, keepCopy };

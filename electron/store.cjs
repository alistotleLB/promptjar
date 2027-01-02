/* PromptJar's library file: one JSON file holding every jar and prompt.
 * Rules: never lose prompts. Writes go to a temp file and are renamed over the old one, the previous file is kept as
 * .bak, and a file that can't be read is moved aside (never overwritten) before falling back to .bak or the starter set. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validName } = require('../src/repolink.js');
const { normalizeSiteUrl, siteDomain } = require('../src/sitelink.js');
const IMAGE_NAME = /^[a-z0-9]{6,40}\.(png|jpg)$/;
const imageName = v => (typeof v === 'string' && IMAGE_NAME.test(v) ? v : ''); /* a list or object must not slip through */

const COLORS = ['peach', 'mint', 'butter', 'pink', 'sky', 'lilac', 'sand', 'sage'];
const ICONS = ['video', 'pen', 'people', 'chat', 'doc', 'star', 'bulb', 'code', 'heart', 'music'];
const LIMITS = { jarName: 40, title: 120, description: 300, text: 200000, note: 2000, language: 40 }; /* same as the maxlength of the page's fields; there is no cap on how many */
const SNAPSHOT_DAYS = 14;

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
/* the library file's format number. A newer PromptJar may add fields (never remove or change them): an older copy
 * keeps every field it doesn't know, and the newer number, so opening the file in an older copy never loses data. */
const FORMAT = 1;
/* fields this copy doesn't know about, kept as they are (anything a newer PromptJar added) */
function extras(o, known) {
  const out = {};
  for (const k of Object.keys(o)) if (!known.has(k)) out[k] = o[k];
  return out;
}
const SITE_KEYS = new Set(['id', 'url', 'title', 'description', 'note', 'jarId', 'icon', 'image', 'fav', 'lastUsed', 'created', 'needsInfo', 'infoTries', 'autoTitle']);
const JAR_KEYS = new Set(['id', 'name', 'color', 'icon']);
const REPO_KEYS = new Set(['id', 'owner', 'repo', 'title', 'description', 'note', 'jarId', 'stars', 'language', 'pushedAt', 'fav', 'lastUsed', 'created']);
const PROMPT_KEYS = new Set(['id', 'title', 'text', 'description', 'jarId', 'fav', 'lastUsed', 'created']);
/* siteImages is a backup's own part (its website pictures, put back into site-images by a restore): known, so it is never
 * carried into the library file, which is rewritten on every change */
const LIB_KEYS = new Set(['app', 'version', 'jars', 'prompts', 'repoJars', 'repos', 'siteJars', 'sites', 'siteImages']);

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
    const url = typeof s.url === 'string' ? normalizeSiteUrl(s.url) : null;
    if (!url) continue;
    let id = str(s.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    sites.push({
      ...extras(s, SITE_KEYS),
      id, url,
      title: str(s.title, LIMITS.title).trim() || siteDomain(url).slice(0, LIMITS.title),
      description: str(s.description, LIMITS.description).trim(),
      note: str(s.note, LIMITS.note).trim(),
      jarId: jarIds.has(s.jarId) ? s.jarId : jars[0].id,
      icon: imageName(s.icon),
      image: imageName(s.image),
      fav: s.fav === true,
      lastUsed: Number.isFinite(s.lastUsed) ? s.lastUsed : 0,
      created: Number.isFinite(s.created) ? s.created : 0,
      needsInfo: s.needsInfo === true,
      /* only while a bookmark waits for its details: how often the lookup failed, and whether its title is only the address */
      ...(s.needsInfo === true && Number.isSafeInteger(s.infoTries) && s.infoTries > 0 ? { infoTries: s.infoTries } : {}),
      ...(s.needsInfo === true && s.autoTitle === true ? { autoTitle: true } : {}),
    });
  }
  return sites;
}

const isJar = j => !!j && typeof j === 'object' && !!str(j.name, LIMITS.jarName).trim();
function cleanJars(list, fallbackName) {
  const ids = new Set();
  const jars = [];
  for (const j of list) {
    if (!isJar(j)) continue;
    const name = str(j.name, LIMITS.jarName).trim();
    let id = str(j.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    jars.push({ ...extras(j, JAR_KEYS), id, name, color: COLORS.includes(j.color) ? j.color : COLORS[jars.length % COLORS.length], icon: ICONS.includes(j.icon) ? j.icon : 'star' });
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
    if (!r || typeof r !== 'object' || typeof r.owner !== 'string' || typeof r.repo !== 'string' || !validName(r.owner, r.repo)) continue;
    let id = str(r.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    repos.push({
      ...extras(r, REPO_KEYS),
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
    const text = str(p.text, LIMITS.text);
    if (!text.trim()) continue;
    /* a prompt that lost its name keeps its text: it is named after its first line */
    const title = str(p.title, LIMITS.title).trim() || text.trim().split('\n')[0].trim().slice(0, 60) || 'Untitled prompt';
    let id = str(p.id, 60) || uid();
    if (pids.has(id)) id = uid();
    pids.add(id);
    prompts.push({
      ...extras(p, PROMPT_KEYS),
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
  const version = Number.isSafeInteger(raw.version) && raw.version > FORMAT ? raw.version : FORMAT; /* never lower a newer number */
  return { ...extras(raw, LIB_KEYS), app: 'promptjar', version, jars, prompts, repoJars, repos, siteJars, sites };
}

/* how many items a clean-up threw away: a section that is there but isn't a list counts as one.
 * Above zero means the file had damage the clean-up couldn't keep. */
function lostCount(raw, clean) {
  let n = 0;
  for (const k of ['jars', 'prompts', 'repoJars', 'repos', 'siteJars', 'sites']) {
    if (raw[k] === undefined) continue;
    if (!Array.isArray(raw[k])) n++;
    else if (/jars$/i.test(k)) n += raw[k].filter(j => !isJar(j)).length; /* not by comparing lengths: a list without one good jar is given a new one */
    else n += Math.max(0, raw[k].length - clean[k].length);
  }
  return n;
}

/* how many texts were longer than PromptJar keeps, so the clean-up shortened them (only a file made or changed elsewhere can have them) */
function cutCount(raw) {
  const long = (o, limits) => !!o && typeof o === 'object' && Object.entries(limits).some(([k, n]) => typeof o[k] === 'string' && o[k].length > n);
  const { jarName, title, description, text, note } = LIMITS;
  const kinds = [['jars', { name: jarName }], ['repoJars', { name: jarName }], ['siteJars', { name: jarName }],
    ['prompts', { title, description, text }], ['repos', { title, description, note }], ['sites', { title, description, note }]];
  return kinds.reduce((n, [k, limits]) => n + (Array.isArray(raw[k]) ? raw[k].filter(o => long(o, limits)).length : 0), 0);
}
/* what a clean-up couldn't keep whole, in words ('' = nothing) */
function damageText(lost, cut) {
  return [lost ? lost + ' item' + (lost === 1 ? '' : 's') + ' couldn’t be read' : '', cut ? cut + ' very long text' + (cut === 1 ? ' was' : 's were') + ' shortened' : ''].filter(Boolean).join(' and ');
}

const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
/* sync tools (OneDrive) and antivirus can hold a file for a moment: retry a few times */
async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (i >= 5 || !BUSY.includes(e && e.code)) throw e; await new Promise(r => setTimeout(r, 100 * (i + 1))); }
  }
}

/* write a temp file, flush it to disk, then rename it over the target, so a crash never leaves a half-written file.
 * check: runs right before each try to put it in place; if it throws, nothing is replaced */
async function writeAtomic(file, data, check) {
  const tmp = file + '.tmp-' + process.pid + '-' + uid();
  try {
    const fh = await fs.promises.open(tmp, 'w');
    try { await fh.writeFile(data, 'utf8'); await fh.sync(); } finally { await fh.close(); }
    await retry(async () => { if (check) await check(); await fs.promises.rename(tmp, file); });
  } catch (e) { await fs.promises.unlink(tmp).catch(() => {}); throw e; }
}

/* copy a file the same safe way: a crash mid-copy never leaves a half-copied file under the real name */
async function copyAtomic(from, to) {
  const tmp = to + '.tmp-' + process.pid + '-' + uid();
  try {
    await retry(() => fs.promises.copyFile(from, tmp));
    const fh = await fs.promises.open(tmp, 'r+');
    try { await fh.sync(); } finally { await fh.close(); }
    await retry(() => fs.promises.rename(tmp, to));
  } catch (e) { await fs.promises.unlink(tmp).catch(() => {}); throw e; }
}

/* dates and times on this computer's clock (so a new "day" starts at midnight here) */
const pad = n => String(n).padStart(2, '0');
const dayNow = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const stampNow = () => { const d = new Date(); return dayNow() + 'T' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds()); };
const KEEP_COPIES = 10;

/* the first save of each day keeps yesterday's file in snapshots/, and only the newest SNAPSHOT_DAYS are kept */
async function snapshotDaily(file) {
  const dir = path.join(path.dirname(file), 'snapshots');
  const target = path.join(dir, 'library-' + dayNow() + '.json');
  if (fs.existsSync(target) || !fs.existsSync(file)) return;
  await fs.promises.mkdir(dir, { recursive: true });
  await copyAtomic(file, target);
  const old = (await fs.promises.readdir(dir)).filter(n => /^library-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().slice(0, -SNAPSHOT_DAYS);
  for (const n of old) await fs.promises.unlink(path.join(dir, n)).catch(() => {});
}

/* what the library file looked like when PromptJar last read or wrote it. If it is different at the next save, something
 * else changed it (OneDrive brought another PC's version, or a person edited it): it must not be written over silently. */
const known = new Map(); /* file -> the hash of its contents, or ABSENT */
const ABSENT = 'absent';
const hashOf = text => crypto.createHash('sha1').update(text).digest('hex');
/* the hash of the file that is there now, or null = no file. A sync tool can put another file in place while this one is
 * being read (for a moment there may even be none): then it is read again. */
const markOf = async file => { const s = await fs.promises.stat(file, { bigint: true }); return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(); };
async function hashNow(file) {
  for (let i = 1; ; i++) {
    let before = '';
    try {
      before = await markOf(file);
      const hash = hashOf(await retry(() => fs.promises.readFile(file, 'utf8')));
      if (await markOf(file) === before) return hash;
    } catch (e) { if (e.code !== 'ENOENT') throw e; if (!before) return null; }
    if (i >= 5) throw Object.assign(new Error('The library file keeps changing.'), { code: 'EBUSY' });
    await new Promise(r => setTimeout(r, 50 * i));
  }
}
/* always by its contents: a sync tool can bring another version with the same size and date.
 * A file that is gone hasn't "changed": writing it again loses nothing. */
async function changedElsewhere(file) {
  const k = known.get(file); if (!k) return false;
  const now = await hashNow(file);
  return now !== null && now !== k;
}
const CHANGED = () => Object.assign(new Error('Your library was changed somewhere else.'), { code: 'CHANGED' });
const mustBeUnchanged = file => async () => { if (await changedElsewhere(file)) throw CHANGED(); };

/* saves run one at a time, in the order they were asked for.
 * -> { copied: were the safety copies made, kept: the name of the other version's copy (force only) }
 * Throws code 'CHANGED' if the file changed outside PromptJar; with { force } that version is kept as a copy first.
 * { holdTo, onScreen }: when it throws CHANGED, what is on screen is first kept safe in the file holdTo (error.held: did that
 * work), as part of the same turn: quitting (idle) and starting the page again wait for it. */
let chain = Promise.resolve();
function saveLibrary(file, library, opts) {
  const run = chain.then(async () => {
    const clean = normalizeLibrary(library);
    if (!clean) throw new Error('That is not a PromptJar library.');
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const json = JSON.stringify(clean, null, 2);
    let kept = '';
    const keepOther = async () => {
      if (!await changedElsewhere(file)) return;
      if (!(opts && opts.force)) throw CHANGED();
      const name = await keepCopy(file, 'other-version');
      known.set(file, hashOf(await fs.promises.readFile(path.join(path.dirname(file), name), 'utf8'))); /* the version that is safe now */
      kept = name;
    };
    await keepOther();
    /* safety copies are best effort: a locked .bak or snapshot must never stop the real save */
    let copied = true;
    await snapshotDaily(file).catch(e => { copied = false; console.error('PromptJar: snapshot skipped', e && e.code); });
    await copyAtomic(file, file + '.bak').catch(e => { if (e.code !== 'ENOENT') { copied = false; console.error('PromptJar: .bak skipped', e.code); } });
    /* looked at again at the last moment: another version can arrive while the copies above are being made */
    for (let i = 1; ; i++) {
      try { await writeAtomic(file, json, mustBeUnchanged(file)); break; }
      catch (e) { if (e.code !== 'CHANGED' || !(opts && opts.force) || i >= 5) throw e; await keepOther(); }
    }
    known.set(file, hashOf(json));
    return { copied, kept };
  }).catch(async e => {
    if (e.code === 'CHANGED' && opts && opts.holdTo) e.held = await hold(opts.holdTo, opts.onScreen || library).then(() => true, e2 => { console.error('PromptJar: held version', e2); return false; });
    throw e;
  });
  chain = run.catch(() => {});
  return run;
}
/* resolves once every save asked for so far has finished */
const idle = () => chain;

/* a free name for a kept copy, taken at once by making the (still empty) file: two copies made at the same moment, even
 * from two computers, never get the same one */
async function takeName(dir, label) {
  const base = 'library.' + label + '-' + stampNow();
  for (let i = 1; ; i++) {
    const name = base + (i > 1 ? '-' + i : '') + '.json';
    try { await (await fs.promises.open(path.join(dir, name), 'wx')).close(); return name; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}
async function keepAs(file, label, write) {
  const dir = path.dirname(file), name = await takeName(dir, label);
  try { await write(path.join(dir, name)); }
  catch (e) { await fs.promises.unlink(path.join(dir, name)).catch(() => {}); throw e; }
  await pruneCopies(dir, label, name);
  return name;
}
/* before a restore replaces everything: keep a dated copy of the current file; returns its name */
async function keepCopy(file, label) {
  return keepAs(file, label, to => copyAtomic(file, to));
}
/* keep a library that is only on screen as a file next to the real one; returns its name */
async function keepLibrary(file, library, label) {
  const clean = normalizeLibrary(library);
  if (!clean) throw new Error('That is not a PromptJar library.');
  return keepAs(file, label, to => writeAtomic(to, JSON.stringify(clean, null, 2)));
}
async function hold(to, library) {
  const clean = normalizeLibrary(library);
  if (!clean) throw new Error('That is not a PromptJar library.');
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  await writeAtomic(to, JSON.stringify(clean, null, 2));
}
/* only the newest KEEP_COPIES of each kind of kept copy stay. `just` is the one made a moment ago: never removed, even if
 * the computer's clock was set back and its name sorts first */
async function pruneCopies(dir, label, just) {
  const re = new RegExp('^library\\.' + label + '-\\d{4}-\\d\\d-\\d\\dT[\\d-]+\\.json$');
  const names = (await fs.promises.readdir(dir).catch(() => [])).filter(n => re.test(n) && n !== just).sort();
  for (const n of names.slice(0, just ? -(KEEP_COPIES - 1) : -KEEP_COPIES)) await fs.promises.unlink(path.join(dir, n)).catch(() => {});
}
/* temp files left by a crash in the middle of a save or copy (only one PromptJar runs at a time, so none is in use) */
async function removeLeftovers(file) {
  const dir = path.dirname(file);
  for (const d of [dir, path.join(dir, 'snapshots')]) {
    const names = await fs.promises.readdir(d).catch(() => []);
    for (const n of names) if (n.startsWith('library') && /\.tmp-\d+-[a-z0-9]+$/.test(n)) await fs.promises.unlink(path.join(d, n)).catch(() => {});
  }
}

/* null = the file was read but isn't a usable library. Read errors (locked, offline OneDrive file) are thrown. */
async function readLib(file) {
  return (await readRaw(file)).library;
}
/* -> { library (or null), lost: items the clean-up had to drop, cut: texts it shortened, text: the file as it was } */
async function readRaw(file) {
  const text = await retry(() => fs.promises.readFile(file, 'utf8'));
  let raw;
  try { raw = JSON.parse(text); } catch (e) { return { library: null, lost: 0, cut: 0, text }; }
  const library = normalizeLibrary(raw);
  return { library, lost: library ? lostCount(raw, library) : 0, cut: library ? cutCount(raw) : 0, text };
}

/* the newest usable safety copy, by its date (a copy keeps the date of the file it was made from): usually .bak, but a
 * daily copy when the .bak couldn't be renewed for a while. -> { library, from } or null.
 * A copy that is there but can't be read right now (locked) throws: PromptJar must not start fresh over it. */
async function findRecovery(file) {
  const dir = path.dirname(file);
  const none = e => { if (e.code === 'ENOENT') return null; throw e; };
  const snaps = (await fs.promises.readdir(path.join(dir, 'snapshots')).catch(none) || [])
    .filter(n => /^library-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().reverse()
    .map(n => ({ p: path.join(dir, 'snapshots', n), from: 'the copy from ' + n.slice(8, 18) }));
  const all = [{ p: file + '.bak', from: 'the last backup' }, ...snaps];
  for (const c of all) { const st = await retry(() => fs.promises.stat(c.p)).catch(none); c.time = st ? st.mtimeMs : 0; }
  for (const c of all.sort((x, y) => y.time - x.time)) {
    let lib;
    try { lib = await readLib(c.p); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (lib) return { library: lib, from: c.from };
  }
  return null;
}

/* -> { library, notice }. A notice means the library on screen is not simply the file as it was
 * (opened from a safety copy, repaired, or started fresh): the start-up picture tidy must not run then. */
async function writeNew(file, library) { const json = JSON.stringify(library, null, 2); await writeAtomic(file, json, mustBeUnchanged(file)); known.set(file, hashOf(json)); }
async function loadLibrary(file) {
  await chain; /* the page started again: let a save that is still running finish first */
  const before = known.get(file);
  for (let i = 1; ; i++) {
    try { return await openLibrary(file); }
    catch (e) {
      /* OneDrive put a file in place while PromptJar was opening a copy or starting fresh: read that one */
      if (e.code === 'CHANGED' && i < 5) continue;
      if (before) known.set(file, before); else known.delete(file); /* nothing was opened: what counted as "ours" stays */
      throw e;
    }
  }
}
async function openLibrary(file) {
  await removeLeftovers(file);
  let read;
  try { read = await readRaw(file); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e; /* the file is there but can't be read right now: never treat it as damaged */
    known.set(file, ABSENT);
    /* no library file. If safety copies exist, it went missing (moved, deleted, OneDrive): open the newest one */
    const rec = await findRecovery(file);
    if (rec) {
      await writeNew(file, rec.library);
      return { library: rec.library, notice: 'Your prompts file was missing, so PromptJar opened ' + rec.from + '. Check that everything is there.' };
    }
    const d = defaultLibrary(); await saveLibrary(file, d); return { library: d, notice: null }; /* first start */
  }
  known.set(file, hashOf(read.text)); /* of what was read, not of what is there by now */
  if (read.library) {
    if (!read.lost && !read.cut) return { library: read.library, notice: null };
    /* readable, but some parts were damaged: keep the file as it was before the next save changes it */
    const name = await keepCopy(file, 'repaired');
    return { library: read.library, notice: (read.lost ? 'Part of your prompts file was damaged (' : 'Some texts in your prompts file are longer than PromptJar can keep (') + damageText(read.lost, read.cut) + '). PromptJar opened the rest and kept the original as ' + name + ' in the PromptJar folder.' };
  }
  /* the file was read but is damaged: copy it aside for rescue first (stop if that fails), then fall back */
  await keepCopy(file, 'corrupt');
  const rec = await findRecovery(file); /* a safety copy that is locked right now throws: no fresh start over it */
  if (rec) {
    await writeNew(file, rec.library);
    return { library: rec.library, notice: 'Your prompts file couldn’t be read, so PromptJar opened ' + rec.from + '. The damaged file was kept next to it.' };
  }
  const d = defaultLibrary();
  await writeNew(file, d);
  return { library: d, notice: 'Your prompts file couldn’t be read and there was no backup, so PromptJar started fresh. The damaged file was kept in the PromptJar folder.' };
}

module.exports = { COLORS, ICONS, LIMITS, IMAGE_NAME, FORMAT, defaultLibrary, normalizeLibrary, lostCount, cutCount, damageText, loadLibrary, saveLibrary, writeAtomic, idle, keepCopy, keepLibrary };

/* PromptJar's library file: one JSON file holding every jar and prompt.
 * Rules: never lose prompts. Writes go to a temp file and are renamed over the old one, the previous file is kept as
 * .bak, and a file that can't be read is moved aside (never overwritten) before falling back to .bak or the starter set. */
const fs = require('fs');
const path = require('path');

const COLORS = ['peach', 'mint', 'butter', 'pink', 'sky', 'lilac', 'sand', 'sage'];
const ICONS = ['video', 'pen', 'people', 'chat', 'doc', 'star', 'bulb', 'code', 'heart', 'music'];
const LIMITS = { jarName: 40, title: 120, text: 20000, jars: 60, prompts: 5000 };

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
  return { app: 'promptjar', version: 1, jars, prompts };
}

/* returns a clean copy, or null if this is not a PromptJar library at all */
function normalizeLibrary(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.app !== 'promptjar' || !Array.isArray(raw.jars) || !Array.isArray(raw.prompts)) return null;
  const ids = new Set();
  const jars = [];
  for (const j of raw.jars.slice(0, LIMITS.jars)) {
    if (!j || typeof j !== 'object') continue;
    const name = str(j.name, LIMITS.jarName).trim();
    if (!name) continue;
    let id = str(j.id, 60) || uid();
    if (ids.has(id)) id = uid();
    ids.add(id);
    jars.push({ id, name, color: COLORS.includes(j.color) ? j.color : COLORS[jars.length % COLORS.length], icon: ICONS.includes(j.icon) ? j.icon : 'star' });
  }
  if (!jars.length) jars.push({ id: uid(), name: 'My prompts', color: 'peach', icon: 'star' });
  const jarIds = new Set(jars.map(j => j.id));
  const pids = new Set();
  const prompts = [];
  for (const p of raw.prompts.slice(0, LIMITS.prompts)) {
    if (!p || typeof p !== 'object') continue;
    const title = str(p.title, LIMITS.title).trim();
    const text = str(p.text, LIMITS.text);
    if (!title || !text.trim()) continue;
    let id = str(p.id, 60) || uid();
    if (pids.has(id)) id = uid();
    pids.add(id);
    prompts.push({
      id, title, text,
      jarId: jarIds.has(p.jarId) ? p.jarId : jars[0].id,
      fav: p.fav === true,
      lastUsed: Number.isFinite(p.lastUsed) ? p.lastUsed : 0,
      created: Number.isFinite(p.created) ? p.created : 0,
    });
  }
  return { app: 'promptjar', version: 1, jars, prompts };
}

async function writeAtomic(file, data) {
  const tmp = file + '.tmp-' + process.pid + '-' + uid();
  try {
    await fs.promises.writeFile(tmp, data, 'utf8');
    for (let i = 0; ; i++) { /* sync tools and antivirus can hold the file for a moment */
      try { await fs.promises.rename(tmp, file); break; }
      catch (e) { if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e; await new Promise(r => setTimeout(r, 100)); }
    }
  } catch (e) { await fs.promises.unlink(tmp).catch(() => {}); throw e; }
}

/* saves run one at a time, in the order they were asked for */
let chain = Promise.resolve();
function saveLibrary(file, library) {
  const run = chain.then(async () => {
    const clean = normalizeLibrary(library);
    if (!clean) throw new Error('That is not a PromptJar library.');
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.copyFile(file, file + '.bak').catch(e => { if (e.code !== 'ENOENT') throw e; });
    await writeAtomic(file, JSON.stringify(clean, null, 2));
  });
  chain = run.catch(() => {});
  return run;
}

async function readLib(file) {
  return normalizeLibrary(JSON.parse(await fs.promises.readFile(file, 'utf8')));
}

async function loadLibrary(file) {
  let lib = null;
  try { lib = await readLib(file); }
  catch (e) {
    if (e.code === 'ENOENT') { const d = defaultLibrary(); await saveLibrary(file, d); return { library: d, notice: null }; }
  }
  if (lib) return { library: lib, notice: null };
  /* the file exists but can't be used: keep it for rescue, then fall back */
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fs.promises.rename(file, path.join(path.dirname(file), 'library.corrupt-' + stamp + '.json')).catch(() => {});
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

module.exports = { COLORS, ICONS, LIMITS, defaultLibrary, normalizeLibrary, loadLibrary, saveLibrary, writeAtomic };

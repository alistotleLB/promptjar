const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../electron/store.cjs');

const made = [];
const tmpFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-store-')); made.push(d); return path.join(d, 'library.json'); };
process.on('exit', () => made.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* still open */ } }));

test('missing file: starter library is returned and written', async () => {
  const f = tmpFile();
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.app, 'promptjar');
  assert.equal(library.jars.length, 5);
  assert.ok(library.prompts.length >= 10);
  assert.equal(notice, null);
  assert.ok(fs.existsSync(f));
});

test('save then load round-trips', async () => {
  const f = tmpFile();
  const lib = store.defaultLibrary();
  lib.prompts[0].title = 'Changed title';
  await store.saveLibrary(f, lib);
  const { library } = await store.loadLibrary(f);
  assert.equal(library.prompts[0].title, 'Changed title');
});

test('save keeps the previous file as .bak', async () => {
  const f = tmpFile();
  const a = store.defaultLibrary(); a.prompts[0].title = 'First';
  const b = store.defaultLibrary(); b.prompts[0].title = 'Second';
  await store.saveLibrary(f, a);
  await store.saveLibrary(f, b);
  assert.equal(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')).prompts[0].title, 'First');
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).prompts[0].title, 'Second');
});

test('saves in quick succession all land, last one wins, no temp files left', async () => {
  const f = tmpFile();
  const libs = [1, 2, 3, 4, 5].map(n => { const l = store.defaultLibrary(); l.prompts[0].title = 'v' + n; return l; });
  await Promise.all(libs.map(l => store.saveLibrary(f, l)));
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).prompts[0].title, 'v5');
  assert.deepEqual(fs.readdirSync(path.dirname(f)).filter(n => n.includes('.tmp')), []);
});

test('corrupt file: set aside, .bak loaded, notice given', async () => {
  const f = tmpFile();
  const good = store.defaultLibrary(); good.prompts[0].title = 'From backup';
  fs.writeFileSync(f + '.bak', JSON.stringify(good));
  fs.writeFileSync(f, '{ this is not json');
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.prompts[0].title, 'From backup');
  assert.match(notice, /backup/i);
  const aside = fs.readdirSync(path.dirname(f)).filter(n => n.startsWith('library.corrupt-'));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(path.dirname(f), aside[0]), 'utf8'), '{ this is not json');
});

test('corrupt file and no backup: starter library, notice given, bad file kept', async () => {
  const f = tmpFile();
  fs.writeFileSync(f, '[]');
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.jars.length, 5);
  assert.ok(notice);
  assert.equal(fs.readdirSync(path.dirname(f)).filter(n => n.startsWith('library.corrupt-')).length, 1);
});

test('normalize rejects things that are not a PromptJar library', () => {
  assert.equal(store.normalizeLibrary({}), null);
  assert.equal(store.normalizeLibrary([]), null);
  assert.equal(store.normalizeLibrary(null), null);
  assert.equal(store.normalizeLibrary({ app: 'other', jars: [], prompts: [] }), null);
});

test('normalize drops broken prompts and rehomes orphans; a prompt without a name keeps its text', () => {
  const lib = store.defaultLibrary();
  lib.prompts.push({ id: 'x1', jarId: lib.jars[0].id, title: '', text: 'no title here\nsecond line' });
  lib.prompts.push({ id: 'x3', jarId: lib.jars[0].id, title: 'Empty', text: '   ' });
  lib.prompts.push({ id: 'x2', jarId: 'gone', title: 'Orphan', text: 'hello' });
  lib.prompts.push('nonsense');
  const n = store.normalizeLibrary(lib);
  assert.equal(n.prompts.find(p => p.id === 'x1').title, 'no title here');
  assert.equal(n.prompts.find(p => p.id === 'x3'), undefined);
  assert.equal(n.prompts.find(p => p.id === 'x2').jarId, n.jars[0].id);
  assert.ok(n.prompts.every(p => typeof p === 'object'));
});

test('normalize keeps a library with no jars usable', () => {
  const n = store.normalizeLibrary({ app: 'promptjar', version: 1, jars: [], prompts: [{ id: 'a', jarId: 'z', title: 'T', text: 'x' }] });
  assert.equal(n.jars.length, 1);
  assert.equal(n.prompts[0].jarId, n.jars[0].id);
});

test('normalize fixes unknown colors and icons', () => {
  const lib = store.defaultLibrary();
  lib.jars[0].color = 'neon'; lib.jars[0].icon = '<script>';
  const n = store.normalizeLibrary(lib);
  assert.ok(store.COLORS.includes(n.jars[0].color));
  assert.ok(store.ICONS.includes(n.jars[0].icon));
});

test('a file that exists but cannot be read is never treated as damaged', async () => {
  const f = tmpFile();
  fs.mkdirSync(f); /* reading a folder fails with an error other than "missing" */
  await assert.rejects(store.loadLibrary(f));
  assert.ok(fs.statSync(f).isDirectory());
  assert.equal(fs.readdirSync(path.dirname(f)).filter(n => n.startsWith('library.corrupt-')).length, 0);
});

test('the first save of the day keeps a dated snapshot', async () => {
  const f = tmpFile();
  const a = store.defaultLibrary(); a.prompts[0].title = 'Yesterday';
  await store.saveLibrary(f, a);
  await store.saveLibrary(f, store.defaultLibrary());
  const snaps = fs.readdirSync(path.join(path.dirname(f), 'snapshots'));
  assert.equal(snaps.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(f), 'snapshots', snaps[0]), 'utf8')).prompts[0].title, 'Yesterday');
});

test('keepCopy makes a dated copy that later saves never touch', async () => {
  const f = tmpFile();
  const a = store.defaultLibrary(); a.prompts[0].title = 'Before restore';
  await store.saveLibrary(f, a);
  const name = await store.keepCopy(f, 'before-restore');
  await store.saveLibrary(f, store.defaultLibrary());
  await store.saveLibrary(f, store.defaultLibrary());
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(f), name), 'utf8')).prompts[0].title, 'Before restore');
});

test('no cap on how many jars or prompts are kept', () => {
  const lib = store.defaultLibrary();
  for (let i = 0; i < 80; i++) lib.jars.push({ id: 'j' + i, name: 'Jar ' + i, color: 'mint', icon: 'pen' });
  for (let i = 0; i < 6000; i++) lib.prompts.push({ id: 'p' + i, jarId: 'j79', title: 'P' + i, text: 'x' });
  const n = store.normalizeLibrary(lib);
  assert.equal(n.jars.length, 85);
  assert.equal(n.prompts.length, 6011);
  assert.equal(n.prompts[n.prompts.length - 1].jarId, 'j79');
});

test('description is optional, kept when given, trimmed and capped', () => {
  const lib = store.defaultLibrary();
  lib.prompts[0].description = '  For my weekly vlog  ';
  lib.prompts[1].description = 'x'.repeat(500);
  const n = store.normalizeLibrary(lib);
  assert.equal(n.prompts[0].description, 'For my weekly vlog');
  assert.equal(n.prompts[1].description.length, 300);
  assert.equal(n.prompts[2].description, '');
});

test('gits: an old file without gits gets the starter git jars, prompts untouched', () => {
  const old = store.defaultLibrary(); delete old.repoJars; delete old.repos;
  const lib = store.normalizeLibrary(old);
  assert.deepEqual(lib.repoJars.map(j => j.name), ['AI tools', 'Video', 'Apps and code']);
  assert.deepEqual(lib.repos, []);
  assert.equal(lib.prompts.length, old.prompts.length);
});

test('gits: saved and loaded back, bad entries dropped, missing title uses the repo name', async () => {
  const f = tmpFile();
  const lib = store.defaultLibrary();
  lib.repos = [
    { id: 'r1', owner: 'openai', repo: 'whisper', title: 'Whisper', description: 'Speech', note: 'For subtitles', jarId: 'g-ai', stars: 9, language: 'Python', pushedAt: 5, fav: true, lastUsed: 1, created: 2 },
    { id: 'r2', owner: 'a', repo: 'b', title: '', jarId: 'gone' },
    { id: 'r3', owner: 'bad/owner', repo: 'x', title: 'X' },
    'junk',
  ];
  await store.saveLibrary(f, lib);
  const { library } = await store.loadLibrary(f);
  assert.equal(library.repos.length, 2);
  assert.deepEqual(library.repos[0], lib.repos[0]);
  assert.equal(library.repos[1].title, 'b');
  assert.equal(library.repos[1].jarId, 'g-ai');
  assert.equal(library.repos[1].stars, null);
});

test('gits: an empty git jar list gets one jar so gits always have a home', () => {
  const lib = store.defaultLibrary(); lib.repoJars = [];
  assert.equal(store.normalizeLibrary(lib).repoJars.length, 1);
});

test('websites: an old file without websites gets the starter website jars, the rest untouched', () => {
  const old = store.defaultLibrary(); delete old.siteJars; delete old.sites;
  old.repos = [{ id: 'r1', owner: 'openai', repo: 'whisper', title: 'whisper', jarId: 'g-ai' }];
  const lib = store.normalizeLibrary(old);
  assert.deepEqual(lib.siteJars.map(j => j.name), ['Tools', 'Inspiration', 'Learning']);
  assert.deepEqual(lib.sites, []);
  assert.equal(lib.prompts.length, old.prompts.length);
  assert.equal(lib.repos.length, 1);
});

test('websites: bad entries dropped, bad picture names blanked, missing title uses the domain', () => {
  const lib = store.defaultLibrary();
  lib.sites = [
    { id: 's1', url: 'https://www.example.com/a', title: '', jarId: 'nope', icon: '../x.png', image: 'abc123def.jpg', needsInfo: true },
    { id: 's2', url: 'javascript:alert(1)', title: 'Bad' },
    { id: 's3', url: 'ftp://x.com', title: 'Bad' },
    null,
  ];
  const out = store.normalizeLibrary(lib);
  assert.equal(out.sites.length, 1);
  const s = out.sites[0];
  assert.equal(s.title, 'example.com');
  assert.equal(s.jarId, out.siteJars[0].id);
  assert.equal(s.icon, '');
  assert.equal(s.image, 'abc123def.jpg');
  assert.equal(s.needsInfo, true);
  assert.equal(s.fav, false);
});

/* ---------- audit 2026-12-04: recovery and older copies ---------- */
const dirOf = f => path.dirname(f);
const mine = title => { const l = store.defaultLibrary(); l.prompts[0].title = title; return l; };

test('missing file but a .bak: the .bak is opened, the user is told, and the .bak survives the next save', async () => {
  const f = tmpFile();
  fs.writeFileSync(f + '.bak', JSON.stringify(mine('My precious prompt')));
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.prompts[0].title, 'My precious prompt');
  assert.match(notice, /missing.*last backup/);
  await store.saveLibrary(f, library);
  assert.equal(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')).prompts[0].title, 'My precious prompt');
});

test('missing file, no .bak: the newest daily copy is opened', async () => {
  const f = tmpFile();
  fs.mkdirSync(path.join(dirOf(f), 'snapshots'));
  fs.writeFileSync(path.join(dirOf(f), 'snapshots', 'library-2026-11-01.json'), JSON.stringify(mine('Older')));
  fs.writeFileSync(path.join(dirOf(f), 'snapshots', 'library-2026-12-01.json'), JSON.stringify(mine('Newest')));
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.prompts[0].title, 'Newest');
  assert.match(notice, /2026-12-01/);
});

test('damaged file and a .bak that can not be read right now: stops instead of starting fresh', async () => {
  const f = tmpFile();
  fs.writeFileSync(f, '{ broken');
  fs.mkdirSync(f + '.bak'); /* reading a folder fails like a locked file */
  await assert.rejects(store.loadLibrary(f));
  assert.equal(fs.readFileSync(f, 'utf8'), '{ broken');
});

test('a newer PromptJar’s fields and format number survive an older copy saving the file', async () => {
  const f = tmpFile();
  const lib = store.defaultLibrary();
  lib.version = 3; lib.settingsSync = { on: true };
  lib.prompts[0].tags = ['client', 'video'];
  lib.jars[0].order = 4;
  lib.sites.push({ id: 's1', url: 'https://ex.com/', title: 'Ex', jarId: lib.siteJars[0].id, rating: 5 });
  lib.repos.push({ id: 'r1', owner: 'openai', repo: 'whisper', title: 'whisper', jarId: lib.repoJars[0].id, pinned: true });
  await store.saveLibrary(f, lib);
  const back = (await store.loadLibrary(f)).library;
  assert.equal(back.version, 3);
  assert.deepEqual(back.settingsSync, { on: true });
  assert.deepEqual(back.prompts[0].tags, ['client', 'video']);
  assert.equal(back.jars[0].order, 4);
  assert.equal(back.sites[0].rating, 5);
  assert.equal(back.repos[0].pinned, true);
  assert.equal(store.normalizeLibrary({ ...lib, version: 'junk' }).version, store.FORMAT);
});

test('a partly damaged file opens, tells the user, and keeps the original aside', async () => {
  const f = tmpFile();
  const lib = store.defaultLibrary(); lib.repos = 'oops';
  fs.writeFileSync(f, JSON.stringify(lib));
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.prompts.length, 11);
  assert.match(notice, /damaged \(1 item/);
  const kept = fs.readdirSync(dirOf(f)).filter(n => n.startsWith('library.repaired-'));
  assert.equal(kept.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dirOf(f), kept[0]), 'utf8')).repos, 'oops');
});

test('leftover temp files from a crash are removed; kept copies stop at 10', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, store.defaultLibrary());
  fs.writeFileSync(f + '.tmp-123-abc12', 'half');
  fs.writeFileSync(f + '.bak.tmp-123-abc12', 'half');
  for (let i = 10; i < 25; i++) fs.writeFileSync(path.join(dirOf(f), 'library.before-restore-2026-11-' + i + 'T10-00-00.json'), '{}');
  await store.loadLibrary(f);
  const names = fs.readdirSync(dirOf(f));
  assert.ok(!names.some(n => n.includes('.tmp-')), names.join(', '));
  await store.keepCopy(f, 'before-restore');
  const kept = fs.readdirSync(dirOf(f)).filter(n => n.startsWith('library.before-restore-')).sort();
  assert.equal(kept.length, 10);
  assert.ok(!kept.includes('library.before-restore-2026-11-10T10-00-00.json'), 'the oldest went first');
});

test('prompts up to 200,000 characters are kept whole', () => {
  const lib = store.defaultLibrary();
  lib.prompts[0].text = 'x'.repeat(199999) + 'y';
  assert.equal(store.normalizeLibrary(lib).prompts[0].text, lib.prompts[0].text);
});

/* ---------- test review 2026-12-22 ---------- */
test('a backup’s website pictures never end up in the library file, and a file that already has them is cleaned', async () => {
  const f = tmpFile();
  const withPics = { ...mine('Restored'), siteImages: { 'abcdef123456.png': 'A'.repeat(50000) } };
  await store.saveLibrary(f, withPics); /* what a restore does with the backup */
  assert.ok(!('siteImages' in JSON.parse(fs.readFileSync(f, 'utf8'))));
  fs.writeFileSync(f, JSON.stringify(withPics)); /* a file saved by 0.4.1 or 0.5.0 after a restore */
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(notice, null, 'nothing was lost, so nothing to tell');
  await store.saveLibrary(f, library);
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(!('siteImages' in saved));
  assert.equal(saved.prompts[0].title, 'Restored');
});

test('a save that fails while writing, flushing or renaming leaves the old file whole, and the next save works', async () => {
  const real = { open: fs.promises.open, rename: fs.promises.rename };
  const fail = () => { throw Object.assign(new Error('disk trouble'), { code: 'EIO' }); };
  for (const step of ['write', 'flush', 'rename']) {
    const f = tmpFile(), isMain = p => String(p).startsWith(f + '.tmp-'); /* the library's own temp file, not the .bak's or the snapshot's */
    await store.saveLibrary(f, mine('Good'));
    const before = fs.readFileSync(f, 'utf8');
    let hit = 0;
    try {
      fs.promises.open = async (p, ...a) => {
        const h = await real.open(p, ...a);
        if (isMain(p) && step === 'write') h.writeFile = async () => { hit++; await h.write('{ half'); fail(); };
        if (isMain(p) && step === 'flush') h.sync = async () => { hit++; fail(); };
        return h;
      };
      fs.promises.rename = async (a, b) => { if (isMain(a) && step === 'rename') { hit++; fail(); } return real.rename(a, b); };
      await assert.rejects(store.saveLibrary(f, mine('Never lands')), /disk trouble/, step);
    } finally { Object.assign(fs.promises, real); }
    assert.equal(hit, 1, step + ' was reached');
    assert.equal(fs.readFileSync(f, 'utf8'), before, step + ': the old file is untouched');
    assert.deepEqual(fs.readdirSync(dirOf(f)).filter(n => n.includes('.tmp-')), [], step + ': no temp file left');
    await store.saveLibrary(f, mine('Next'));
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).prompts[0].title, 'Next', step + ': the next save lands');
  }
});

/* ---------- 0.5.3: the library changed somewhere else, safety copies, damaged values ---------- */
const withPrompt = title => { const l = store.defaultLibrary(); l.prompts = [{ ...l.prompts[0], title }]; return l; };
const titleIn = f => JSON.parse(fs.readFileSync(f, 'utf8')).prompts[0].title;

test('a library changed by another PC is not written over; with force it is kept as a copy first', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine'));
  await store.loadLibrary(f);
  fs.writeFileSync(f, JSON.stringify(withPrompt('From the other PC')));
  await assert.rejects(store.saveLibrary(f, withPrompt('Mine, edited')), { code: 'CHANGED' });
  assert.equal(titleIn(f), 'From the other PC');
  const r = await store.saveLibrary(f, withPrompt('Mine, edited'), { force: true });
  assert.equal(titleIn(f), 'Mine, edited');
  assert.equal(titleIn(path.join(path.dirname(f), r.kept)), 'From the other PC');
  assert.equal((await store.saveLibrary(f, withPrompt('Next'))).kept, '', 'the next save is an ordinary one');
});

test('a library file that was only touched (same contents) saves normally', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('One'));
  await store.loadLibrary(f);
  const later = new Date(Date.now() + 5000); fs.utimesSync(f, later, later);
  await store.saveLibrary(f, withPrompt('Two'));
  assert.equal(titleIn(f), 'Two');
});

test('two kept copies in the same second do not replace each other', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('A')); const a = await store.keepCopy(f, 'before-restore');
  await store.saveLibrary(f, withPrompt('B')); const b = await store.keepCopy(f, 'before-restore');
  assert.notEqual(a, b);
  assert.equal(titleIn(path.join(path.dirname(f), a)), 'A');
  assert.equal(titleIn(path.join(path.dirname(f), b)), 'B');
});

test('a copy just made is never pruned, even when its date sorts first (clock set back)', async () => {
  const f = tmpFile(), dir = path.dirname(f);
  await store.saveLibrary(f, withPrompt('Now'));
  for (let i = 10; i < 22; i++) fs.writeFileSync(path.join(dir, `library.before-restore-2099-01-${i}T00-00-00.json`), '{}');
  const name = await store.keepCopy(f, 'before-restore');
  assert.ok(fs.existsSync(path.join(dir, name)));
  assert.equal(fs.readdirSync(dir).filter(n => n.startsWith('library.before-restore-')).length, 10);
});

test('damaged library: a daily copy that is newer than the .bak is opened first', async () => {
  const f = tmpFile(), dir = path.dirname(f), snap = path.join(dir, 'snapshots', 'library-2026-12-20.json');
  fs.mkdirSync(path.dirname(snap));
  fs.writeFileSync(f, '{ broken');
  fs.writeFileSync(f + '.bak', JSON.stringify(withPrompt('Old bak')));
  fs.writeFileSync(snap, JSON.stringify(withPrompt('Newer daily copy')));
  fs.utimesSync(f + '.bak', new Date('2026-12-01'), new Date('2026-12-01'));
  fs.utimesSync(snap, new Date('2026-12-20'), new Date('2026-12-20'));
  assert.equal((await store.loadLibrary(f)).library.prompts[0].title, 'Newer daily copy');
});

test('a safety copy keeps the date of the file it was made from', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('A'));
  const old = new Date('2026-11-05T10:00:00Z'); fs.utimesSync(f, old, old);
  await store.saveLibrary(f, withPrompt('B'));
  assert.equal(Math.round(fs.statSync(f + '.bak').mtimeMs / 1000), old.getTime() / 1000);
});

test('a save says when its safety copy could not be made', async () => {
  const f = tmpFile();
  assert.equal((await store.saveLibrary(f, withPrompt('A'))).copied, true);
  fs.mkdirSync(f + '.bak');
  assert.equal((await store.saveLibrary(f, withPrompt('B'))).copied, false);
  assert.equal(titleIn(f), 'B', 'the save itself still works');
});

test('texts too long to keep are reported and the original file is kept', async () => {
  const f = tmpFile(), l = withPrompt('Long'); l.prompts[0].text = 'a'.repeat(store.LIMITS.text + 5);
  fs.writeFileSync(f, JSON.stringify(l));
  const r = await store.loadLibrary(f);
  assert.match(r.notice, /1 very long text was shortened/);
  const kept = fs.readdirSync(path.dirname(f)).find(n => n.startsWith('library.repaired-'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(f), kept), 'utf8')).prompts[0].text.length, store.LIMITS.text + 5);
});

test('lists and objects where text belongs never break loading and never pass as picture names', () => {
  const l = store.defaultLibrary();
  l.sites = [{ url: { toString: 1 } }, { url: 'https://a.example', icon: ['abcdef12.png'], image: ['abcdef12.jpg'] }];
  l.repos = [{ owner: ['a'], repo: ['b'] }];
  const clean = store.normalizeLibrary(l);
  assert.equal(clean.sites.length, 1);
  assert.deepEqual([clean.sites[0].icon, clean.sites[0].image, clean.repos.length], ['', '', 0]);
});

test('a waiting bookmark keeps its failed tries; a finished one carries neither mark', () => {
  const l = store.defaultLibrary();
  l.sites = [{ url: 'https://a.example', needsInfo: true, infoTries: 2, autoTitle: true }, { url: 'https://b.example', infoTries: 2, autoTitle: true }];
  const [a, b] = store.normalizeLibrary(l).sites;
  assert.deepEqual([a.infoTries, a.autoTitle, 'infoTries' in b, 'autoTitle' in b], [2, true, false, false]);
});

/* another PC's version arriving at the worst moment: right before PromptJar puts its own file in place */
const arrives = (t, f, lib, when = to => to === f) => {
  const real = fs.promises.open; let done = false;
  t.mock.method(fs.promises, 'open', async (p, ...x) => { if (!done && String(p).startsWith(f + '.tmp-') && when(f)) { done = true; fs.writeFileSync(f, JSON.stringify(lib)); } return real(p, ...x); });
};

test('a version that arrives in the middle of a save is not written over; with force it is kept first', async t => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine'));
  arrives(t, f, withPrompt('Late'));
  await assert.rejects(store.saveLibrary(f, withPrompt('Mine 2')), { code: 'CHANGED' });
  assert.equal(titleIn(f), 'Late');
  t.mock.restoreAll();
  arrives(t, f, withPrompt('Later still'));
  const r = await store.saveLibrary(f, withPrompt('Mine 3'), { force: true });
  assert.equal(titleIn(f), 'Mine 3');
  assert.equal(titleIn(path.join(path.dirname(f), r.kept)), 'Later still');
  assert.ok(fs.readdirSync(path.dirname(f)).some(n => n.startsWith('library.other-version-') && titleIn(path.join(path.dirname(f), n)) === 'Late'), 'the first one too');
});

test('another version with the same size and date is noticed', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine')); await store.loadLibrary(f);
  const st = fs.statSync(f), text = fs.readFileSync(f, 'utf8').replace('"Mine"', '"Ours"');
  fs.writeFileSync(f, text); fs.utimesSync(f, st.atime, st.mtime);
  assert.equal(fs.statSync(f).size, st.size);
  await assert.rejects(store.saveLibrary(f, withPrompt('Next')), { code: 'CHANGED' });
});

test('a library that arrives while a missing or damaged one is being replaced is opened, not written over', async t => {
  for (const start of ['missing', 'missing with a backup', 'damaged']) {
    const f = tmpFile();
    if (start === 'damaged') fs.writeFileSync(f, '{ broken');
    if (start !== 'missing') fs.writeFileSync(f + '.bak', JSON.stringify(withPrompt('Old')));
    arrives(t, f, withPrompt('From OneDrive'));
    const r = await store.loadLibrary(f);
    t.mock.restoreAll();
    assert.equal(r.library.prompts[0].title, 'From OneDrive', start);
    assert.equal(titleIn(f), 'From OneDrive', start);
  }
});

test('opening the other version fails (locked): the next save still asks', async t => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine'));
  fs.writeFileSync(f, JSON.stringify(withPrompt('Other')));
  const real = fs.promises.readFile;
  t.mock.method(fs.promises, 'readFile', async (p, ...x) => { if (p === f) throw Object.assign(new Error('locked'), { code: 'EIO' }); return real(p, ...x); });
  await assert.rejects(store.loadLibrary(f), { code: 'EIO' });
  t.mock.restoreAll();
  await assert.rejects(store.saveLibrary(f, withPrompt('Mine 2')), { code: 'CHANGED' });
  assert.equal(titleIn(f), 'Other');
});

test('copies made at the same moment get names of their own', async () => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('A'));
  const names = await Promise.all([store.keepCopy(f, 'before-restore'), store.keepLibrary(f, withPrompt('B'), 'before-restore'), store.keepCopy(f, 'before-restore')]);
  assert.equal(new Set(names).size, 3);
  assert.deepEqual(names.map(n => titleIn(path.join(path.dirname(f), n))), ['A', 'B', 'A']);
});

test('the newest copy wins to the millisecond', async () => {
  const f = tmpFile(), dir = path.join(path.dirname(f), 'snapshots'); fs.mkdirSync(dir);
  const put = (p, title, ms) => { fs.writeFileSync(p, JSON.stringify(withPrompt(title))); fs.utimesSync(p, new Date(ms), new Date(ms)); };
  const t0 = Date.parse('2026-12-20T10:00:00.000Z');
  put(f + '.bak', 'bak', t0 + 100); put(path.join(dir, 'library-2026-12-19.json'), 'newest', t0 + 800); put(path.join(dir, 'library-2026-12-20.json'), 'middle', t0 + 400);
  assert.equal((await store.loadLibrary(f)).library.prompts[0].title, 'newest');
});

test('another version put in place while the last check is still reading the old one is noticed', async t => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine'));
  const real = fs.promises.readFile; let n = 0;
  t.mock.method(fs.promises, 'readFile', async (p, ...x) => {
    const text = await real(p, ...x);
    if (p === f && ++n === 2) { fs.writeFileSync(f + '.sync', JSON.stringify(withPrompt('Late'))); fs.renameSync(f + '.sync', f); }
    return text;
  });
  await assert.rejects(store.saveLibrary(f, withPrompt('Mine 2')), { code: 'CHANGED' });
  assert.equal(titleIn(f), 'Late');
});

test('a safety copy whose date can not be read stops the recovery, instead of an older one being opened', async t => {
  const f = tmpFile(), dir = path.join(path.dirname(f), 'snapshots'); fs.mkdirSync(dir);
  fs.writeFileSync(f + '.bak', JSON.stringify(withPrompt('Newest')));
  fs.writeFileSync(path.join(dir, 'library-2026-12-01.json'), JSON.stringify(withPrompt('Old')));
  const real = fs.promises.stat;
  t.mock.method(fs.promises, 'stat', async (p, ...x) => { if (p === f + '.bak') throw Object.assign(new Error('no'), { code: 'EIO' }); return real(p, ...x); });
  await assert.rejects(store.loadLibrary(f), { code: 'EIO' });
  assert.ok(!fs.existsSync(f));
});

test('a refused save keeps what is on screen safe before the next turn; quitting waits for it; a failure is told', async () => {
  const f = tmpFile(), to = path.join(path.dirname(f), 'app', 'unsaved.json');
  await store.saveLibrary(f, withPrompt('Mine'));
  fs.writeFileSync(f, JSON.stringify(withPrompt('Other')));
  const refused = store.saveLibrary(f, withPrompt('Mine 2'), { holdTo: to }).then(() => null, e => e);
  await store.idle();
  assert.equal(titleIn(to), 'Mine 2');
  assert.equal((await refused).held, true);
  /* a restore that is refused: what is on screen counts, not the backup */
  await store.saveLibrary(f, withPrompt('Backup'), { holdTo: to, onScreen: withPrompt('Screen') }).then(() => assert.fail(), e => assert.equal(e.code, 'CHANGED'));
  assert.equal(titleIn(to), 'Screen');
  fs.writeFileSync(path.join(path.dirname(f), 'blocked'), '');
  await store.saveLibrary(f, withPrompt('Mine 3'), { holdTo: path.join(path.dirname(f), 'blocked', 'x.json') }).then(() => assert.fail(), e => assert.equal(e.held, false));
  assert.equal(titleIn(f), 'Other');
});

test('a file that is gone for a moment while it is swapped still counts as changed', async t => {
  const f = tmpFile();
  await store.saveLibrary(f, withPrompt('Mine'));
  const real = fs.promises.readFile; let n = 0;
  t.mock.method(fs.promises, 'readFile', async (p, ...x) => {
    if (p === f && ++n === 2) { fs.writeFileSync(f, JSON.stringify(withPrompt('Late'))); throw Object.assign(new Error('gone'), { code: 'ENOENT' }); }
    return real(p, ...x);
  });
  await assert.rejects(store.saveLibrary(f, withPrompt('Mine 2')), { code: 'CHANGED' });
  assert.equal(titleIn(f), 'Late');
});

test('lost items: a jar list without one good jar counts, although it is given a new jar; a list that was empty does not', () => {
  const lost = change => { const raw = { ...store.defaultLibrary(), ...change }; return store.lostCount(raw, store.normalizeLibrary(raw)); };
  assert.equal(lost({}), 0);
  assert.equal(lost({ jars: [null] }), 1);
  assert.equal(lost({ jars: [{ id: 'x' }, 7], repoJars: [{ name: '  ' }] }), 3);
  assert.equal(lost({ siteJars: [] }), 0);
  assert.equal(lost({ jars: [null, { id: 'video', name: 'Video' }] }), 1);
});

test('a library whose only jar is damaged opens with its texts, and the file as it was is kept', async () => {
  const f = tmpFile();
  fs.writeFileSync(f, JSON.stringify({ ...store.defaultLibrary(), jars: [null] }));
  const { library, notice } = await store.loadLibrary(f);
  assert.equal(library.prompts.length, 11);
  assert.match(notice, /damaged \(1 item couldn’t be read\)/);
  const kept = fs.readdirSync(path.dirname(f)).find(x => x.startsWith('library.repaired-'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(path.dirname(f), kept), 'utf8')).jars, [null]);
});

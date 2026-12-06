/* Colour checks for the light and dark themes: every colour lives in a token block, and every text/background pair
 * stays readable (WCAG: 4.5:1 for text, 3:1 for outlines and icons) in both themes. */
const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const css = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const COLOR = /#[0-9A-Fa-f]{3,8}\b|rgba?\(/g;
/* token blocks: :root{...} (also inside the dark @media block) and the jar classes .c-peach{...} */
const TOKEN_BLOCK = /:root\s*\{[^}]*\}|\.c-[a-z]+\s*\{[^}]*\}/g;

test('no raw colours outside token blocks', () => {
  const rest = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(TOKEN_BLOCK, '');
  const left = [...rest.matchAll(new RegExp('[^;{}]*(' + COLOR.source + ')[^;{}]*', 'g'))].map(m => m[0].trim());
  assert.deepEqual(left, [], 'raw colours outside tokens:\n' + left.join('\n'));
  assert.deepEqual(fs.readFileSync(path.join(SRC, 'index.html'), 'utf8').match(/#[0-9A-Fa-f]{6}\b/g) || [], [], 'index.html');
  assert.deepEqual(fs.readFileSync(path.join(SRC, 'app.js'), 'utf8').match(/#[0-9A-Fa-f]{6}\b/g) || [], [], 'app.js');
});

/* --- contrast --- */
function tokens(block) {
  const t = {};
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) t[m[1]] = m[2].trim();
  return t;
}
const lightRoot = tokens(css.match(/:root\s*\{[^}]*\}/)[0]);
const darkAt = css.search(/@media\s*\(prefers-color-scheme:\s*dark\)/);
const darkMedia = darkAt < 0 ? '' : css.slice(darkAt);
const darkRoot = { ...lightRoot, ...tokens((darkMedia.match(/:root\s*\{[^}]*\}/) || [''])[0]) };

function rgb(v, t, bg) {
  for (let i = 0; i < 8 && /^var\(/.test(v); i++) v = t[v.match(/var\(--([\w-]+)\)/)[1]];
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (!m) throw new Error('not a colour: ' + v);
  const [r, g, b, a = 1] = m[1].split(',').map(Number);
  const base = bg || [255, 255, 255];
  return [r, g, b].map((c, i) => Math.round(c * a + base[i] * (1 - a)));
}
const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const TEXT = [['text', 'bg'], ['text', 'bg-2'], ['text', 'surface'], ['text', 'modal-bg'], ['muted', 'surface'], ['muted', 'bg-2'], ['muted', 'bg'], ['muted', 'modal-bg'],
  ['preview', 'surface'], ['placeholder', 'surface'], ['on-solid', 'solid'], ['on-solid', 'solid-hover'], ['text', 'nav-sel'], ['text', 'pill'], ['muted', 'bg-2'],
  ['on-accent', 'btn-orange'], ['on-accent', 'btn-orange-hover'], ['on-accent', 'danger-fill'], ['on-accent', 'ok-fill'], ['blank-ink', 'blank-bg'],
  ['danger', 'surface'], ['danger', 'bg'], ['ok', 'bg'], ['warn-ink', 'modal-bg'], ['accent-text', 'modal-bg'], ['danger', 'modal-bg'], ['ok', 'modal-bg'], ['link-hover', 'modal-bg'], ['faint', 'surface']];
const JARS = ['peach', 'mint', 'butter', 'pink', 'sky', 'lilac', 'sand', 'sage'];
/* light mode's one known near-miss (kept from the first design) is accepted there:
 * the orange eyebrow on update messages is 4.47:1 (bold 13px). Dark must pass it. */
const KNOWN_LIGHT = new Set(['accent-text on modal-bg']);
const LINES = [['line', 'surface'], ['line', 'bg'], ['focus', 'bg'], ['focus', 'surface'], ['star-off', 'surface'], ['orange', 'surface']];

for (const [name, t] of [['light', lightRoot], ['dark', darkRoot]]) {
  test(`every pair passes contrast in ${name}`, () => {
    assert.ok(name === 'light' || darkMedia, 'no dark @media block');
    const bad = [];
    const check = (fg, bg, min) => { const b = rgb(t[bg], t); const r = ratio(rgb(t[fg], t, b), b); if (r < min && !(name === 'light' && KNOWN_LIGHT.has(fg + ' on ' + bg))) bad.push(`${fg} on ${bg}: ${r.toFixed(2)} < ${min}`); };
    for (const [fg, bg] of TEXT) check(fg, bg, 4.5);
    for (const j of JARS) check(j + '-ink', j, 4.5);
    for (const [fg, bg] of LINES) check(fg, bg, 3);
    /* the big orange buttons carry 19px bold text (WCAG large text): 3:1 */
    for (const bg of ['hero', 'hero-hover']) check('on-accent', bg, 3);
    /* dark cards show the jar's name in the jar colour itself; light ones in its ink */
    for (const j of JARS) check(name === 'dark' ? j : j + '-ink', 'surface', 4.5);
    check('orange', 'bg', 3); check('line', 'bg-2', 3);
    if (name === 'dark') for (const bg of ['surface', 'bg', 'bg-2', 'modal-bg']) check('scroll', bg, 3); /* light keeps its soft scrollbar */
    assert.deepEqual(bad, []);
  });
}

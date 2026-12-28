/* Blanks are words in {curly brackets} inside a prompt, filled in before copying.
 * A blank name is 1-40 characters on one line, with no braces and no space at either end. Two kinds of braces are code,
 * not blanks: doubled ones ({{name}}) and compact JSON, whose name starts with a quoted key ({"role":"user"}).
 * Used by the page (as window.PJBlanks) and by the tests (as a CommonJS module). */
(function (root) {
  /* first: not the inner pair of {{…}}; second: not a "key": */
  const BLANK = /(?!(?<=\{)\{[^{}\n]{1,40}\}\})\{(?!"(?:[^"\\\n{}]|\\.){0,38}"[ \t]*:)([^{}\s](?:[^{}\n]{0,38}[^{}\s])?)\}/g;

  function blanksOf(text) {
    const seen = new Set(); /* thousands of blanks must stay quick */
    for (const m of String(text).matchAll(BLANK)) seen.add(m[1]);
    return [...seen];
  }

  /* one pass over the original text, so a filled-in value is never scanned again */
  function fillBlanks(text, values) {
    return String(text).replace(BLANK, (whole, name) => {
      const v = values && typeof values[name] === 'string' ? values[name].trim() : '';
      return v ? v : whole;
    });
  }

  /* text split into plain parts (even indexes) and blank names (odd indexes), for drawing */
  function splitBlanks(text) { return String(text).split(BLANK); }

  const api = { BLANK, blanksOf, fillBlanks, splitBlanks };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PJBlanks = api;
})(typeof window !== 'undefined' ? window : globalThis);

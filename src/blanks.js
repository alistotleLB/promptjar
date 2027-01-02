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

  /* Words in [square brackets] that look as if a blank was meant. Left alone: code (`…`, ``…``, ```…```, ~~~…~~~), everything
   * between { and its }, links, their definitions and footnotes, tick boxes, numbers, list[index], ["a", "b"], [true, false],
   * [a-z], [/TAG], [!NOTE], [[wiki]]. */
  const PARTS = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|``[\s\S]*?``|`[^`\n]*`|["{}]/g;
  const QUOTED = /(?:[^"\\\n]|\\.)*"/y;
  const BRACKET = /(?<![\p{L}\p{N}_\]).[{\\!])\[([^\[\]{}\n`]{1,40})\](?![\[\](}]|:[ \t]*(?:<|[a-z]+:\/\/|www\.))/gu;
  const RANGES = /^(?:[\p{L}\p{N}]-[\p{L}\p{N}]|[_.\-])+$/u, VALUES = /^(?:true|false|null|undefined|none)(?:\s*,|$)/i;
  const couldBeBlank = name => /\p{L}/u.test(name) && /^[\p{L}\p{N}\p{So}<(]/u.test(name) && !/^[A-Za-z]$/.test(name) && !RANGES.test(name) && !VALUES.test(name) && blanksOf('{' + name + '}')[0] === name;

  /* the parts of a text whose brackets stay as they are: [start, end], in order, none inside another */
  function keptParts(text) {
    const parts = [], open = [];
    let unquoted = 0; /* up to here a " is only a character */
    PARTS.lastIndex = 0;
    for (let m; (m = PARTS.exec(text));) {
      if (m[0] === '{') open.push(m.index);
      else if (m[0] === '"') { /* between { and } it starts a text, in which { and } mean nothing (JSON) */
        if (!open.length || m.index < unquoted) continue;
        QUOTED.lastIndex = m.index + 1;
        if (QUOTED.test(text)) PARTS.lastIndex = QUOTED.lastIndex;
        else { const stop = text.indexOf('\n', m.index); unquoted = stop < 0 ? text.length : stop; } /* never closed on this line: don't look again for each one */
      } else if (m[0] !== '}') parts.push([m.index, m.index + m[0].length]);
      else if (open.length) {
        const from = open.pop();
        while (parts.length && parts[parts.length - 1][0] > from) parts.pop();
        parts.push([from, m.index + 1]);
      }
    }
    return parts;
  }
  /* "[name]: target", with or without a "title", on a line of its own; the target can also be on the next line */
  function isDefinition(text, at, end) {
    if (text[end] !== ':') return false;
    while (at && (text[at - 1] === ' ' || text[at - 1] === '\t')) at--;
    if (at && text[at - 1] !== '\n') return false;
    const stop = text.indexOf('\n', end), here = text.slice(end + 1, stop < 0 ? text.length : stop).trim();
    if (!here && stop >= 0) { const next = text.indexOf('\n', stop + 1); const target = text.slice(stop + 1, next < 0 ? text.length : next).trim(); return /[./#]/.test(target) && !/\s/.test(target); }
    const gap = here.search(/\s/);
    return !!here && (gap < 0 || /["'(]/.test(here.slice(gap).trimStart()[0]));
  }
  /* the same text with those brackets made curly; as long as before, so a place in it stays the same place.
   * found: is told each name */
  function bracketsToBlanks(text, found) {
    text = String(text);
    const parts = keptParts(text), linked = new Set();
    for (const m of text.matchAll(BRACKET)) if (isDefinition(text, m.index, m.index + m[0].length)) linked.add(m[1].toLowerCase()); /* [name] elsewhere is then a link too */
    let i = 0;
    return text.replace(BRACKET, (whole, name, at) => {
      while (i < parts.length && parts[i][1] <= at) i++;
      if ((i < parts.length && parts[i][0] <= at) || linked.has(name.toLowerCase()) || !couldBeBlank(name)) return whole;
      if (found) found(name);
      return '{' + name + '}';
    });
  }
  function bracketsOf(text) {
    const seen = new Set();
    bracketsToBlanks(text, name => seen.add(name));
    return [...seen];
  }

  const api = { BLANK, blanksOf, fillBlanks, splitBlanks, bracketsOf, bracketsToBlanks };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PJBlanks = api;
})(typeof window !== 'undefined' ? window : globalThis);

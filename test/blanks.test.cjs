const { test } = require('node:test');
const assert = require('node:assert/strict');
const { blanksOf, fillBlanks } = require('../src/blanks.js');

test('finds each blank once, in order', () => {
  assert.deepEqual(blanksOf('About {topic} for {group}, again {topic}'), ['topic', 'group']);
});

test('ignores braces that span lines or nest (code, JSON)', () => {
  assert.deepEqual(blanksOf('Return JSON like {\n  "a": 1\n} please'), []);
  assert.deepEqual(blanksOf('function f() {{ x }}'), []);
});

test('fills blanks in one pass, so a value is never re-filled', () => {
  assert.equal(fillBlanks('A {topic} B {action}', { topic: '{action}', action: 'subscribe' }), 'A {action} B subscribe');
});

test('empty or missing values keep the blank', () => {
  assert.equal(fillBlanks('Hi {name} and {other}', { name: '' }), 'Hi {name} and {other}');
});

test('fills every occurrence', () => {
  assert.equal(fillBlanks('{x} and {x}', { x: 'cats' }), 'cats and cats');
});

const { splitBlanks } = require('../src/blanks.js');

test('doubled braces and compact JSON are not blanks, and filling leaves them as they are', () => {
  for (const s of ['Hello {{name}}', '{{{name}}}', 'Send {"role":"user"}', 'Send {"key":1}', 'Send {"key" : 1}', '{"a":{"b":1}}', '{"say \\"hi\\"":true}']) {
    assert.deepEqual(blanksOf(s), [], s);
    assert.equal(fillBlanks(s, { name: 'X', key: 'X', '"key":1': 'X', '"role":"user"': 'X', '"b":1': 'X' }), s, s);
    assert.deepEqual(splitBlanks(s), [s], s);
  }
});

test('real blanks still count, also inside JSON and next to other braces', () => {
  assert.deepEqual(blanksOf('{topic} and {brand name}'), ['topic', 'brand name']);
  assert.deepEqual(blanksOf('{"text":"{topic}","n":{count}} {a}{b}'), ['topic', 'count', 'a', 'b']);
  assert.deepEqual(blanksOf('{{half} and {other}}'), ['half', 'other']);
  assert.deepEqual(blanksOf('{"quoted name"} {a:b}'), ['"quoted name"', 'a:b']);
  assert.equal(fillBlanks('{{name}} is {name}', { name: 'Sam' }), '{{name}} is Sam');
});

test('thousands of blanks stay quick', () => {
  const text = Array.from({ length: 20000 }, (_, i) => '{b' + i + '}').join(' ') + ' {"'.repeat(20000);
  const t = performance.now();
  assert.equal(blanksOf(text).length, 20000);
  fillBlanks(text, { b1: 'x' });
  splitBlanks(text);
  assert.ok(performance.now() - t < 200);
});

const { bracketsOf, bracketsToBlanks } = require('../src/blanks.js');

test('words in [square brackets] are found, each once, in order', () => {
  assert.deepEqual(bracketsOf('Brief [the guest] in [city], then [the guest] again. [المدينة] [🚂 train] "[name]" ([role])'), ['the guest', 'city', 'المدينة', '🚂 train', 'name', 'role']);
  assert.deepEqual(bracketsOf(''), []);
});

test('links, tick boxes, numbers, code and nested brackets are left alone', () => {
  for (const s of ['[the site](https://a.example)', '![a picture](x.png)', '[the site][ref]', '[the site][]', '[ref]: https://a.example', '[ref]: <https://a.example>', '- [ ] one', '- [x] two', '- [X] three', '[1] [2, 3] [00:10]', '[^note]',
    '[[wiki page]]', 'list[index] = a[i]', 'f()[name]', '`[name]`', '```\n[name]\n```', '```js\n[name]', '~~~\n[name]\n~~~', '["a", "b"]', "['a']", '[a-z] [A-Za-z0-9]', '[/INST]', '[!NOTE]', '[ spaced ]', '\\[escaped]', '[two\nlines]', '[' + 'x'.repeat(41) + ']',
    '[ref]: /guide', '  [ref]: guide.html "The guide"', 'items?.[index]', '``[name] ` here``', '``\n[name]\n``', '{"example":"} [city]"}', '[guide]:\n  guide.html', 'See [Guide] first.\n\n[guide]: guide.html',  '[true, false]', '[null]', '[A] or [b]', '{\n  "who": [the guest]\n}', '{ ' + 'long '.repeat(60) + '[the guest] }', '{ "a": { "b": 1 }, "c": [the guest] }',
    '{[name]}', '{the [nice] guest}', '{{ items[name] }}', '[a {b} c]']) {
    assert.deepEqual(bracketsOf(s), [], s);
    assert.equal(bracketsToBlanks(s), s, s);
  }
});

test('quotes and a label above a line of text hide nothing', () => {
  assert.deepEqual(bracketsOf('Say "{topic} and [the guest]", then "[city]".'), ['the guest', 'city']);
  assert.deepEqual(bracketsOf('[Host]:\nWelcome to [city]'), ['Host', 'city']);
});

test('a name of one letter outside a-z, a label and a stray brace do not hide the others', () => {
  assert.deepEqual(bracketsOf('[客] [و]'), ['客', 'و']);
  assert.deepEqual(bracketsOf('[Host]: Welcome to the show, [the guest].'), ['Host', 'the guest']);
  assert.deepEqual(bracketsOf('} { [the guest] `` [city] ` [role]'), ['the guest', 'city', 'role']);
  assert.equal(bracketsToBlanks('{\n [city]\n}\n[city] `[city]` [city]'), '{\n [city]\n}\n{city} `[city]` {city}');
});

test('turning them into blanks changes only those brackets, and every one becomes a real blank', () => {
  const s = 'Brief [the guest] in [city] ([the site](https://a.example)), `[code]`, {topic}, [e-mail], [المدينة]. [the guest]!';
  const out = bracketsToBlanks(s);
  assert.equal(out, 'Brief {the guest} in {city} ([the site](https://a.example)), `[code]`, {topic}, {e-mail}, {المدينة}. {the guest}!');
  assert.deepEqual(blanksOf(out), ['the guest', 'city', 'topic', 'e-mail', 'المدينة']);
  assert.deepEqual(bracketsOf(out), []);
  assert.equal(out.length, s.length); /* the cursor can stay where it is */
});

test('the longest text stays quick, whatever it is made of', () => {
  for (const part of ['[b] ', '[', '`', '``` ', '{', '[name]', '[the guest] ', '[a-', '~~~', '{[a b]', '[a b]}', '``x', '{}', '[a b]: x ', '\n[a b]: x y', '"', '"{', '{"', '{"\\"', '\\"', '[a b]:\n', '``']) {
    const text = part.repeat(Math.floor(200000 / part.length)), t = performance.now();
    bracketsOf(text); bracketsToBlanks(text);
    assert.ok(performance.now() - t < 500, part + ' ' + (performance.now() - t));
  }
  const t = performance.now();
  bracketsOf('[name]: ' + '"'.repeat(199000) + '\u2028x'); bracketsOf('[name]:\n' + '.'.repeat(199000) + ' x');
  assert.ok(performance.now() - t < 500, 'definitions ' + (performance.now() - t));
});

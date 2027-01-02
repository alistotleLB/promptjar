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

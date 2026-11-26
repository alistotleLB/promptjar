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

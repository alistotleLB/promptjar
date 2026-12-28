const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSiteUrl, siteKey, siteDomain, isSameSite } = require('../src/sitelink.js');

test('a bare domain gets https:// and a slash', () => {
  assert.equal(normalizeSiteUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeSiteUrl('  www.example.com/page  '), 'https://www.example.com/page');
});

test('tracking bits are removed, the rest (including the #part) is kept as typed', () => {
  assert.equal(normalizeSiteUrl('https://www.Ex.com/a/?utm_source=x&b=1#top'), 'https://www.ex.com/a/?b=1#top');
  assert.equal(normalizeSiteUrl('https://app.ex.com/#/project/42'), 'https://app.ex.com/#/project/42');
  assert.equal(normalizeSiteUrl('https://ex.com/a#:~:text=hello'), 'https://ex.com/a');
  assert.equal(normalizeSiteUrl('https://ex.com/?fbclid=1&gclid=2&mc_eid=3'), 'https://ex.com/');
  assert.equal(normalizeSiteUrl('http://ex.com/x?q=cats'), 'http://ex.com/x?q=cats');
});

test('only http and https links, with a real host', () => {
  for (const bad of ['javascript:alert(1)', 'ftp://x.com', 'hello', '', 'file:///C:/x', 'https://', 'chrome://settings', 'https://exa mple.com', null])
    assert.equal(normalizeSiteUrl(bad), null, String(bad));
  assert.equal(normalizeSiteUrl('http://localhost:3000/'), 'http://localhost:3000/');
  assert.equal(normalizeSiteUrl('https://x.com/' + 'a'.repeat(2100)), null);
});

test('duplicate key ignores www, case, trailing slash, http vs https, query order', () => {
  assert.equal(siteKey('http://www.ex.com/a/'), siteKey('https://EX.com/a'));
  assert.equal(siteKey('https://ex.com/?b=2&a=1'), siteKey('https://ex.com/?a=1&b=2'));
  assert.notEqual(siteKey('https://ex.com/a'), siteKey('https://ex.com/b'));
  assert.ok(isSameSite('ex.com', 'https://www.ex.com/'));
  assert.ok(!isSameSite('ex.com', 'nope'));
});

test('domain is the host without www', () => {
  assert.equal(siteDomain('https://www.Example.com/x'), 'example.com');
  assert.equal(siteDomain('not a link'), '');
});

test('duplicate key: web-app pages (#/…) differ, jumps on a page (#top) do not; encoded queries stay apart', () => {
  assert.notEqual(siteKey('https://app.ex.com/#/project/1'), siteKey('https://app.ex.com/#/project/2'));
  assert.equal(siteKey('https://ex.com/a#top'), siteKey('https://ex.com/a'));
  assert.notEqual(siteKey('https://ex.com/?x=a%26y%3Db'), siteKey('https://ex.com/?x=a&y=b'));
});

test('normalising twice gives the same link; a link ending in question marks keeps them', () => {
  for (const s of ['https://ex.com/a???', 'https://ex.com/a??', 'https://ex.com/#/find??', 'https://ex.com/??utm_source=x', 'https://ex.com/?&utm_a=1&', 'https://ex.com/a?x=1?', 'https://ex.com/a?#top', 'https://ex.com/?utm_x=1&??']) {
    const once = normalizeSiteUrl(s);
    assert.equal(normalizeSiteUrl(once), once, s);
  }
  assert.equal(normalizeSiteUrl('https://ex.com/a???'), 'https://ex.com/a???');
  assert.equal(normalizeSiteUrl('https://ex.com/#/find??'), 'https://ex.com/#/find??');
  assert.equal(normalizeSiteUrl('https://ex.com/a?'), 'https://ex.com/a');
});

test('removing tracking bits does not re-encode the rest of the query', () => {
  assert.equal(normalizeSiteUrl('https://ex.com/?q=a%20b+c&flag&path=/x:y&utm_source=n'), 'https://ex.com/?q=a%20b+c&flag&path=/x:y');
  assert.equal(normalizeSiteUrl('https://ex.com/?utm%5Fsource=n&sig=A%2Fb%3D&empty='), 'https://ex.com/?sig=A%2Fb%3D&empty=');
});

test('duplicate key: repeated parameters in another order are another link, differently named ones are not', () => {
  assert.notEqual(siteKey('https://ex.com/?s=1&s=2'), siteKey('https://ex.com/?s=2&s=1'));
  assert.equal(siteKey('https://ex.com/?t=9&s=1&s=2'), siteKey('https://ex.com/?s=1&s=2&t=9'));
});

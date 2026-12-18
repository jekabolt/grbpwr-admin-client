// node --test functions/packages/og/task/index.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { inject, refOf, publicHost } = createRequire(import.meta.url)('./index.js');

const page = '<html><head>\n<meta name="description" content="lekalo workspace" />\n<title>lekalo</title>\n</head><body></body></html>';

test('inject puts the tags before </head> and drops the page description', () => {
  const out = inject(page, '<meta property="og:title" content="X">\n<meta name="description" content="d">\n');
  assert.match(out, /<meta property="og:title" content="X">\n<meta name="description" content="d">\n<\/head>/);
  assert.doesNotMatch(out, /lekalo workspace/);
});

test('inject without tags leaves the page as is', () => {
  assert.equal(inject(page, ''), page);
  assert.equal(inject(page, 'oops'), page);
});

test('refOf takes the first segment and only a ticker or a number', () => {
  assert.equal(refOf('/LEK-67'), 'LEK-67');
  assert.equal(refOf('/lek-67/'), 'lek-67');
  assert.equal(refOf('/123'), '123');
  assert.equal(refOf('/'), '');
  assert.equal(refOf('/..%2f'), '');
  assert.equal(refOf('/a b'), '');
});

test('publicHost prefers the forwarded team host', () => {
  assert.equal(publicHost({ host: 'x.ondigitalocean.app', 'x-forwarded-host': 'grbpwr.beta.lekalo.studio' }), 'grbpwr.beta.lekalo.studio');
  assert.equal(publicHost({ host: 'Grbpwr.Lekalo.Studio:443' }), 'grbpwr.lekalo.studio');
  assert.equal(publicHost({ host: 'lekalo-web-beta.ondigitalocean.app' }), '');
});

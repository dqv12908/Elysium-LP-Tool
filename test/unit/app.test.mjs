// Small pure helpers from app.js, extracted from the source the page runs (app.js itself needs a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app.js'), 'utf8');
const line = (decl) => {
  const i = APP.indexOf(decl);
  assert.ok(i >= 0, `${decl} not found in app.js`);
  return APP.slice(i, APP.indexOf('\n', i));
};

test('esc() escapes every HTML-significant character, including single quotes', () => {
  const esc = new Function(`${line('const esc =')}\nreturn esc;`)();
  assert.equal(esc(`<a href='x' title="y">&</a>`), '&lt;a href=&#39;x&#39; title=&quot;y&quot;&gt;&amp;&lt;/a&gt;');
  assert.equal(esc(42), '42');
});

test('app.js uses the shared tx deadline constant, not a literal', () => {
  assert.doesNotMatch(APP, /deadlineFromNow\(\d/);
});

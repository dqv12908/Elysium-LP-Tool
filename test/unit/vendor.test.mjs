// The page loads viem from vendor/viem.mjs (see index.html). These checks keep the bundle complete and unmodified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function viemImports(src) {
  const names = [];
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'viem'/g)) {
    names.push(...m[1].split(',').map((s) => s.trim()).filter(Boolean));
  }
  return names;
}

test('index.html maps viem to the local bundle, not a CDN', () => {
  const html = read('index.html');
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(map, { imports: { viem: './vendor/viem.mjs' } });
  assert.doesNotMatch(html, /esm\.sh|unpkg|jsdelivr|skypack/);
});

test('vendor/viem.mjs matches its recorded sha256', () => {
  const recorded = read('vendor/viem.mjs.sha256').split(/\s+/)[0];
  const actual = createHash('sha256').update(readFileSync(join(ROOT, 'vendor', 'viem.mjs'))).digest('hex');
  assert.equal(actual, recorded);
});

test('vendor bundle exports everything app.js and lib.mjs import from viem', async () => {
  const needed = new Set([...viemImports(read('app.js')), ...viemImports(read('lib.mjs'))]);
  assert.ok(needed.size > 5, 'import parsing found the viem imports');
  const mod = await import(pathToFileURL(join(ROOT, 'vendor', 'viem.mjs')).href);
  for (const n of needed) assert.equal(typeof mod[n], 'function', `vendor/viem.mjs is missing ${n}; add it to scripts/viem-entry.mjs`);
});

test('vendor bundle matches the pinned viem version', () => {
  const { version } = JSON.parse(read('node_modules/viem/package.json'));
  assert.equal(JSON.parse(read('package.json')).dependencies.viem, version);
  assert.match(read('vendor/viem.mjs').split('\n')[0], new RegExp(`viem ${version.replace(/\./g, '\\.')},`));
});

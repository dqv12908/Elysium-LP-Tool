// serve.mjs: static allowlist, security headers and the read-only RPC proxy filter (requests that never reach upstream).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 20000 + Math.floor(Math.random() * 20000);
process.env.PORT = String(PORT);
const { server } = await import('../../serve.mjs');

before(() => new Promise((r) => server.listen(PORT, '127.0.0.1', r)));
after(() => new Promise((r) => server.close(r)));

function req(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port: PORT, path, method, headers: { host: `localhost:${PORT}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on('error', reject);
    r.end(body);
  });
}

test('serves the page with a strict CSP that allows exactly the inline import map', async () => {
  const res = await req('/');
  assert.equal(res.status, 200);
  const csp = res.headers['content-security-policy'];
  const importmap = readFileSync(join(ROOT, 'index.html'), 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(importmap).digest('base64');
  assert.ok(csp.includes(`script-src 'self' 'sha256-${hash}'`), csp);
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(!csp.includes('unsafe-inline') && !csp.includes('unsafe-eval'));
  // the only origin besides 'self' is the public Elysium RPC (read fallback): no fonts, CDNs or analytics
  assert.deepEqual([...new Set(csp.match(/https?:\/\/[^\s;]+/g))], ['https://rpc.elysium.kinetiq.xyz']);
  assert.ok(!csp.includes('font-src'), csp);
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('serves the vendored viem bundle as JavaScript', async () => {
  const res = await req('/vendor/viem.mjs', { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /^text\/javascript/);
});

test('only allowlisted files are served', async () => {
  for (const p of ['/serve.mjs', '/package.json', '/../package.json', '/vendor/viem.mjs.sha256', '/node_modules/viem/package.json']) {
    assert.equal((await req(p)).status, 404, p);
  }
});

test('rejects requests for a foreign Host (DNS rebinding)', async () => {
  assert.equal((await req('/', { headers: { host: `evil.example:${PORT}` } })).status, 421);
  assert.equal((await req('/', { headers: { host: '127.0.0.1:1' } })).status, 421);
});

test('RPC proxy refuses foreign origins and write methods before contacting upstream', async () => {
  const call = (method, headers = {}) => req('/rpc', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
  });
  assert.equal((await call('eth_chainId', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('eth_sendRawTransaction')).status, 403);
  assert.equal((await call('eth_sendTransaction')).status, 403);
  assert.equal((await call('anvil_setBalance')).status, 403);
  const batch = await req('/rpc', { method: 'POST', body: JSON.stringify([{ method: 'eth_chainId' }, { method: 'eth_sign' }]) });
  assert.equal(batch.status, 403);
  assert.equal((await req('/rpc', { method: 'POST', body: '{not json' })).status, 400);
});

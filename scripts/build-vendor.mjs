// Builds vendor/viem.mjs from node_modules/viem (pinned in package-lock.json) so the page loads no third-party code at
// runtime. The build is deterministic: run it again and `git diff` should be empty (CI checks this).
//   npm ci && npm run build:vendor
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'vendor', 'viem.mjs');
const { version } = JSON.parse(await readFile(join(ROOT, 'node_modules', 'viem', 'package.json'), 'utf8'));

await build({
  entryPoints: [join(ROOT, 'scripts', 'viem-entry.mjs')],
  outfile: OUT,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  banner: { js: `// viem ${version}, bundled by scripts/build-vendor.mjs. Do not edit by hand.` },
  logLevel: 'warning',
});

const sha = createHash('sha256').update(await readFile(OUT)).digest('hex');
await writeFile(join(ROOT, 'vendor', 'viem.mjs.sha256'), `${sha}  viem.mjs\n`);
console.log(`vendor/viem.mjs  viem ${version}  sha256 ${sha}`);

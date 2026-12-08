import { readdir, readFile, lstat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { Script } from 'node:vm';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function collectFiles(root, prefix = '') {
  const entries = (await readdir(root)).sort();
  const result = [];
  for (const name of entries) {
    const abs = `${root}/${name}`;
    const rel = prefix ? `${prefix}/${name}` : name;
    const info = await lstat(abs);
    if (info.isSymbolicLink()) {
      throw new Error(`Client symlink forbidden: ${rel}`);
    }
    if (info.isDirectory()) {
      result.push(...await collectFiles(abs, rel));
    } else if (info.isFile()) {
      result.push(rel);
    } else {
      throw new Error(`Unsupported client entry: ${rel}`);
    }
  }
  return result;
}

const distClient = 'dist/client';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const commit = process.env.GITHUB_SHA || 'local';
const buildInfo = { version, commit, builtAt: new Date().toISOString() };
await writeFile(`${distClient}/build-info.json`, JSON.stringify(buildInfo, null, 2) + '\n');

const allPaths = (await collectFiles(distClient))
  .filter((p) => p !== 'sw.js' && p !== 'precache-manifest.json')
  .sort();

const requiredPaths = [
  'index.html',
  'manifest.webmanifest',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'build-info.json',
];
for (const req of requiredPaths) {
  if (!allPaths.includes(req)) {
    throw new Error(`Missing required built artifact: ${req}`);
  }
}

const resources = [];
for (const path of allPaths) {
  const bytes = await readFile(`${distClient}/${path}`);
  const ext = posix.extname(path);
  const category =
    ext === '.js' || ext === '.mjs' ? 'javascript'
    : ext === '.html' ? 'html'
    : ext === '.css' ? 'css'
    : ext === '.json' || ext === '.webmanifest' ? 'json'
    : ext === '.png' ? 'png'
    : ext === '.svg' ? 'svg'
    : 'other';
  resources.push({ path, sha256: hash(bytes), category });
}

const descriptor = { schema: 1, version, commit, resources };
const manifest = { ...descriptor, releaseId: hash(JSON.stringify(descriptor)) };

const swTemplate = await readFile(`${distClient}/sw.js`, 'utf8');
const quotedToken = "'__HALCYON_RELEASE__'";
if (swTemplate.split(quotedToken).length !== 2) {
  throw new Error(`sw.js must contain exactly one ${quotedToken} token`);
}
const worker = swTemplate.replace(quotedToken, JSON.stringify(manifest));
if (worker.includes('__HALCYON_RELEASE__')) {
  throw new Error('Unresolved __HALCYON_RELEASE__ token in sw.js');
}
new Script(worker);

await writeFile(`${distClient}/sw.js`, worker);
await writeFile(`${distClient}/precache-manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Postbuild verified ${resources.length} assets, releaseId=${manifest.releaseId.slice(0, 12)}`);

// Source-only product hashes — second-pass attestation.
// The canonical provenance.json hashed `git ls-files -c -o --exclude-standard`
// for redline, which also swept in docs/evaluation/** evidence output as it was
// written — so that digest is not reproducible after evidence collection. This
// pass hashes ONLY product-source inputs (excluding docs/, build output,
// scratch, node_modules) plus, separately, the built extension artifacts that
// were actually loaded by the trials.
// Output: provenance-source-hashes.json + hash-manifests/*.txt
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '../../../..');
const RAVAL_REF = '/Users/balasivagnanam/Codes/github-downloaded-projects/raval';
const RAVAL_SCRATCH = join(ROOT, '.orca-scratch/evaluation/runtime/raval');
const MANIFESTS = join(here, 'hash-manifests');
mkdirSync(MANIFESTS, { recursive: true });

const shaFile = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
function hashSet(files, manifestName) {
  const sorted = [...files].sort();
  const perFile = sorted.map((f) => `${shaFile(f)}  ${f}`);
  writeFileSync(join(MANIFESTS, manifestName), perFile.join('\n') + '\n');
  return { fileCount: sorted.length, sha256: createHash('sha256').update(perFile.join('\n')).digest('hex'), filesManifest: `hash-manifests/${manifestName}` };
}

function* walk(dir, { excludeDirs = new Set(), maxFiles = 200000 } = {}) {
  let n = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (!excludeDirs.has(e.name)) stack.push(p); }
      else if (e.isFile() || e.isSymbolicLink()) { yield p; if (++n > maxFiles) return; }
    }
  }
}

const out = {
  generatedAt: new Date().toISOString(),
  method: {
    digest: 'per-file sha256 → sha256 of the sorted "<digest>  <path>" lines',
    redline: 'git ls-files -c -o --exclude-standard, minus docs/ .output/ .orca-scratch/',
    ravalReference: 'git ls-files -c (tracked) — same set as the canonical trackedTreeContentSha256',
    note: 'Canonical redline provenance hashed the UNFILTERED ls-files set, so docs/evaluation/** evidence files written during collection were included; that digest cannot be reproduced after evidence writes. This pass isolates product source.',
  },
  products: {},
};

// ── redline: product source only ──
const redlineAll = execFileSync('git', ['ls-files', '-z', '-c', '-o', '--exclude-standard'], { cwd: ROOT, encoding: 'buffer' })
  .toString().split('\0').filter(Boolean);
const redlineSource = redlineAll
  .filter((f) => !f.startsWith('docs/') && !f.startsWith('.output/') && !f.startsWith('.orca-scratch/'))
  .map((f) => join(ROOT, f));
out.products.redline = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  dirtyEntries: execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean).length,
  source: hashSet(redlineSource, 'redline-source.txt'),
};

// ── raval reference checkout (canonical pipeline, byte-identical method) ──
// Canonical: git ls-files -z -c | sort -z | xargs -0 shasum -a 256 | shasum -a 256
const ravalTracked = execFileSync('git', ['ls-files', '-z', '-c'], { cwd: RAVAL_REF, encoding: 'buffer' })
  .toString().split('\0').filter(Boolean).map((f) => join(RAVAL_REF, f));
const canonicalPipeline = execFileSync('bash', ['-c',
  'git ls-files -z -c | sort -z | xargs -0 shasum -a 256 | shasum -a 256'],
  { cwd: RAVAL_REF, encoding: 'utf8' }).trim().split(/\s+/)[0];
out.products.ravalReference = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: RAVAL_REF, encoding: 'utf8' }).trim(),
  source: hashSet(ravalTracked, 'raval-reference-source.txt'),
  canonicalPipelineSha256: canonicalPipeline,
  canonicalRecordedSha256: '276738104a9128f8ef2d3f241f0e2f65ec0d1bccbef8e2decea5cc960eabb153',
};
out.products.ravalReference.matchesCanonical = canonicalPipeline === out.products.ravalReference.canonicalRecordedSha256;

// ── raval scratch copy actually built from ──
const ravalScratchSrc = [...walk(RAVAL_SCRATCH, { excludeDirs: new Set(['node_modules', 'dist', '.turbo', '.git']) })]
  .filter((f) => !f.includes('/node_modules/') && !f.endsWith('.tsbuildinfo'));
out.products.ravalScratchCopy = { source: hashSet(ravalScratchSrc, 'raval-scratch-source.txt') };

// ── built artifacts actually loaded by the trials ──
const artifact = (dir, name) => {
  if (!existsSync(dir)) return { missing: true };
  const files = [...walk(dir)];
  const newest = files.map((f) => statSync(f).mtime.toISOString()).sort().pop();
  return { ...hashSet(files, name), newestMtime: newest };
};
out.products.redline.builtExtension = artifact(join(ROOT, '.output/chrome-mv3'), 'redline-artifact.txt');
out.products.ravalBuilt = artifact(join(RAVAL_SCRATCH, 'apps/extension/dist'), 'raval-artifact.txt');

writeFileSync(join(here, 'provenance-source-hashes.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));

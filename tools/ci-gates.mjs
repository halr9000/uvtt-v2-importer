#!/usr/bin/env node
// Run every spec gate in order, the same commands .github/workflows/ci.yml runs.
//
//   node tools/ci-gates.mjs                   # what the `spec` job runs (gates 1-5)
//   node tools/ci-gates.mjs --release v1.2.3  # what the `release` job runs before publishing
//
// Any gate that exits non-zero stops the run and, with --release, prints the
// refusal to publish. Never continues past a failure and never retries a gate.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
let releaseTag = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--release') releaseTag = argv[++i];
  else {
    console.error(`unknown argument ${argv[i]}\nusage: node tools/ci-gates.mjs [--release <tag>]`);
    process.exit(2);
  }
}
if (argv.includes('--release') && !releaseTag) {
  console.error('--release needs a tag, for example: node tools/ci-gates.mjs --release v1.0.2-beta.1');
  process.exit(2);
}

// The workflow expands tests/*.test.mjs in the shell; expand the same way here.
const testFiles = readdirSync(path.join(root, 'tests'))
  .filter((name) => name.endsWith('.test.mjs'))
  .sort()
  .map((name) => `tests/${name}`);

const packageArgs = ['tools/package.mjs', '--out', 'dist/uvtt-v2-importer.zip'];
if (releaseTag) packageArgs.push('--release', '--tag', releaseTag);

const gates = [
  { name: 'Gate 1 - Node test suite', cmd: ['node', '--test', ...testFiles] },
  {
    name: 'Gate 2 - Published schema validation (geometry + entities, both snapshots)',
    cmd: ['node', 'tools/validate-schemas.mjs'],
  },
  { name: 'Gate 3 - Upstream conformance gates', cmd: ['node', 'tests/conformance.mjs'] },
  {
    name: 'Gate 4 - Release packaging matches the tree and module.json URLs agree',
    cmd: ['node', ...packageArgs],
  },
  { name: 'Gate 5 - Prose: user-facing docs carry no AI-slop patterns', cmd: ['node', 'tools/prose-gate.mjs'] },
];

let failed = null;
for (const gate of gates) {
  console.log(`\n=== ${gate.name} ===`);
  console.log(`$ ${gate.cmd.join(' ')}`);
  const result = spawnSync(gate.cmd[0], gate.cmd.slice(1), { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    failed = { gate, status: result.status, signal: result.signal, error: result.error };
    break;
  }
}

console.log();
if (failed) {
  console.error(`GATE FAILED: ${failed.gate.name} (${failed.error?.message ?? `exit ${failed.status ?? failed.signal}`})`);
  if (releaseTag) {
    console.error(`REFUSING TO PUBLISH ${releaseTag}: every spec gate must pass before a release is created.`);
  }
  process.exit(1);
}
if (releaseTag) {
  console.log(`All ${gates.length} gates passed on ${releaseTag}: the package is verified and may be published.`);
} else {
  console.log(`All ${gates.length} gates passed.`);
}

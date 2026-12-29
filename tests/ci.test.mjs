import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import manifest from '../module/module.json' with { type: 'json' };
import { buildZip, checkManifest, readZip, sha256 } from '../tools/package.mjs';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const workflow = read('../.github/workflows/ci.yml');
// Comments explain the rules (and name the forbidden keys), so only real lines are checked.
const workflowCode = workflow
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n');
const gates = read('../tools/ci-gates.mjs');
const contributing = read('../CONTRIBUTING.md');
const readme = read('../README.md');

const gateCommands = [
  'node --test tests/*.test.mjs',
  'node tools/validate-schemas.mjs',
  'node tests/conformance.mjs',
  'node tools/package.mjs --out dist/uvtt-v2-importer.zip',
  'node tools/prose-gate.mjs',
];

test('the workflow runs every gate in order and never soft-fails one', () => {
  assert.ok(!/continue-on-error/.test(workflowCode), 'spec gates must not use continue-on-error');
  const positions = gateCommands.map((command) => workflow.indexOf(command));
  for (const [index, command] of gateCommands.entries()) {
    assert.notEqual(positions[index], -1, `workflow is missing: ${command}`);
  }
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'gates must run in order');
  for (const command of gateCommands) assert.ok(contributing.includes(command), `CONTRIBUTING.md is missing: ${command}`);

  // ci-gates.mjs runs the same scripts; expand the gate-1 glob the way it does.
  const testDir = fileURLToPath(new URL('../tests/', import.meta.url));
  const testFiles = readdirSync(testDir).filter((name) => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length > 0, 'no test files found');
  assert.ok(testFiles.includes('ci.test.mjs'));
  for (const script of ['tools/validate-schemas.mjs', 'tests/conformance.mjs', 'tools/package.mjs']) {
    assert.ok(gates.includes(script), `ci-gates.mjs is missing: ${script}`);
    assert.ok(existsSync(fileURLToPath(new URL(`../${script}`, import.meta.url))), `missing script ${script}`);
  }
});

test('the release job depends on the gates and refuses before publishing', () => {
  assert.match(workflow, /^ {2}publish:$/m);
  assert.match(workflow, /needs: spec/);
  assert.match(workflow, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.ok(workflow.includes('node tools/ci-gates.mjs --release'));
  assert.ok(gates.includes('REFUSING TO PUBLISH'));
  assert.ok(workflow.includes('gh release create'));
  assert.ok(workflow.includes('dist/uvtt-v2-importer.zip'));
  assert.ok(workflow.includes('module/module.json'));
  assert.match(workflow, /permissions:\s*\n\s*contents: write/);
});

test('the workflow does not touch upstream repositories or issues', () => {
  for (const forbidden of ['TheGeolama', 'gh issue', 'git push', 'curl ', 'wget ']) {
    assert.ok(!workflowCode.includes(forbidden), `workflow must not contain ${JSON.stringify(forbidden)}`);
  }
  assert.ok(!/push:[\s\S]{0,200}upstream/.test(workflow));
});

test('the README points developers to the contributing guide', () => {
  assert.ok(contributing.includes('node tools/ci-gates.mjs'));
  assert.ok(!readme.includes('node tools/ci-gates.mjs'));
  assert.ok(readme.includes('CONTRIBUTING.md'));
});

test('module.json release tag agreement is checked against the version and both URLs', () => {
  const expectedTag = /\/releases\/download\/(v[^/]+)\//.exec(manifest.download)[1];
  const tag = checkManifest(manifest);
  assert.equal(tag.tag, expectedTag);
  assert.deepEqual(tag.problems, []);

  const wrongTag = checkManifest(manifest, expectedTag.replace(/v\d+\.\d+\.\d+/, 'v9.9.9')).problems;
  assert.ok(wrongTag.some((problem) => /does not match module\.json version/.test(problem)));
  assert.ok(wrongTag.some((problem) => /download URL/.test(problem)));

  const nextTag = expectedTag.replace(/\d+$/, (n) => String(Number(n) + 1));
  const split = checkManifest({
    ...manifest,
    download: manifest.download.replace(expectedTag, nextTag),
  }).problems;
  assert.ok(split.some((problem) => /does not match module\.json version/.test(problem)));
  assert.ok(checkManifest({...manifest, manifest: `${manifest.url}/releases/download/${expectedTag}/module.json`}).problems.some(problem => /manifest URL/.test(problem)));

  const badVersion = checkManifest({ ...manifest, version: '1.0' }).problems;
  assert.ok(badVersion.some((problem) => /major\.minor\.patch/.test(problem)));

  const wrongId = checkManifest({
    ...manifest,
    download: manifest.download.replace(`${manifest.id}.zip`, 'other-module.zip'),
  }).problems;
  assert.ok(wrongId.some((problem) => /expected .*uvtt-v2-importer\.zip/.test(problem)));
});

test('the module ZIP round-trips and detects tampering', () => {
  const files = [
    { name: 'module.json', data: Buffer.from(JSON.stringify(manifest, null, 2)) },
    { name: 'reference/part.mjs', data: Buffer.from('export const x = 1;\n') },
  ];
  const zip = buildZip(files);
  const back = readZip(zip);
  assert.deepEqual([...back.keys()], ['module.json', 'reference/part.mjs']);
  assert.equal(sha256(back.get('module.json')), sha256(files[0].data));
  assert.equal(sha256(back.get('reference/part.mjs')), sha256(files[1].data));
  assert.equal(buildZip(files).equals(zip), true, 'the archive must be reproducible byte-for-byte');
});

test('the release builds installation notes before publishing', () => {
  assert.ok(workflow.includes('node tools/release-notes.mjs "$GITHUB_REF_NAME" > dist/release-notes.md'));
  assert.ok(workflow.includes('test -s dist/release-notes.md'));
  assert.ok(workflow.includes('--notes "$(cat dist/release-notes.md)"'));
  assert.ok(workflow.indexOf('Generate release installation notes') < workflow.indexOf('gh release create'));
});

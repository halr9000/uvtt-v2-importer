#!/usr/bin/env node
// Gate 2: schema validation against the two published UVTT v2 schemas.
//
//   node tools/validate-schemas.mjs
//
// Validates the geometry and entities layers (plus manifest where the published
// schema is usable) of the conformance archives against both published snapshots:
//   v2.0.0  schemas/v2.0.0  (upstream tag v2.0.0,  d03fb1cf)
//   rc2     schemas/master  (upstream master,     1ac5b6b9, 2.0.0-rc2)
//
// A layer must be accepted by its own snapshot's schema. The other snapshot is
// reported for information: the two snapshots differ by design (v2.0.0 portals
// use `line`, rc2 portals use `path`). The rc2 manifest schema is a copy of the
// entities schema, so that layer is recorded as skipped upstream, not enforced.
//
// Also fails when the bundled module/schema-data.mjs drifts from schemas/, or
// when the snapshot commit pins disagree between schemas/snapshots.json and the
// vendored copies' READMEs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readArchive } from '../module/archive.mjs';
import { checkLayer, SNAPSHOTS } from '../module/schema-check.mjs';
import { SCHEMA_SNAPSHOTS } from '../module/schema-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const problems = [];
const rows = [];
const add = (snapshot, layer, document, status, detail) => rows.push({ snapshot, layer, document, status, detail });

const showError = ({ path: where, message }) => (where ? `${where}: ${message}` : message);
const describe = (result) =>
  result.status === 'invalid'
    ? `invalid (${result.errors.slice(0, 2).map(showError).join('; ')}${result.errors.length > 2 ? ` +${result.errors.length - 2} more` : ''})`
    : result.reason
      ? `${result.status} (${result.reason})`
      : result.status;

// ------------------------------------------------------------ snapshot pins

const pinned = JSON.parse(read('schemas/snapshots.json'));
const pins = [];
for (const snapshot of pinned.snapshots) {
  if (!/^[0-9a-f]{40}$/.test(snapshot.commit ?? '')) {
    problems.push(`${snapshot.id}: commit pin ${JSON.stringify(snapshot.commit)} is not a 40-character commit`);
    continue;
  }
  if (snapshot.directory !== `schemas/${snapshot.id}`) {
    problems.push(`${snapshot.id}: directory ${snapshot.directory} is not schemas/${snapshot.id}`);
  }
  const bundled = SCHEMA_SNAPSHOTS.find((entry) => entry.id === snapshot.id);
  if (!bundled) problems.push(`${snapshot.id}: missing from module/schema-data.mjs`);
  else if (bundled.commit !== snapshot.commit || bundled.ref !== snapshot.ref || bundled.version !== snapshot.version) {
    problems.push(`${snapshot.id}: module/schema-data.mjs disagrees with schemas/snapshots.json pins`);
  }
  for (const file of ['tests/upstream/README.md', 'tests/fixtures/README.md']) {
    if (!read(file).includes(snapshot.commit)) problems.push(`${snapshot.id}: commit pin missing from ${file}`);
  }
  pins.push(snapshot);
}

// ------------------------------------------------ bundled schema drift check

for (const snapshot of pinned.snapshots) {
  const bundled = SCHEMA_SNAPSHOTS.find((entry) => entry.id === snapshot.id);
  if (!bundled) continue;
  for (const layer of pinned.layers) {
    let onDisk;
    try {
      onDisk = JSON.parse(read(`${snapshot.directory}/${layer}.schema.json`));
    } catch (error) {
      problems.push(`${snapshot.id} ${layer}: cannot read published schema: ${error.message}`);
      continue;
    }
    if (JSON.stringify(onDisk) !== JSON.stringify(bundled.schemas?.[layer])) {
      problems.push(
        `${snapshot.id} ${layer}: schemas/${snapshot.id}/${layer}.schema.json differs from module/schema-data.mjs (run node tools/build-schema-data.mjs)`,
      );
    }
  }
}

// ---------------------------------------------------------- archive layers

const fixtures = [
  { snapshot: 'v2.0.0', label: 'v2.0.0', dir: 'v2.0.0' },
  { snapshot: 'master', label: '2.0.0-rc2', dir: 'rc2' },
];

for (const { snapshot, label, dir } of fixtures) {
  for (const name of ['campaign.uvtt2z', 'peer.uvtt2z']) {
    const file = path.join(root, 'tests/fixtures/conformance', dir, name);
    const pack = await readArchive(new File([readFileSync(file)], name));

    const manifest = checkLayer('manifest', pack.manifest);
    const ownManifest = manifest.results.find((result) => result.snapshot === snapshot);
    if (ownManifest.status === 'valid') {
      add(label, 'manifest', `${name} manifest.json`, 'valid', 'accepted by the published manifest schema');
    } else if (ownManifest.status === 'unusable') {
      add(label, 'manifest', `${name} manifest.json`, 'skipped', `published schema unusable upstream (${ownManifest.reason})`);
    } else {
      add(label, 'manifest', `${name} manifest.json`, 'FAIL', describe(ownManifest));
      problems.push(`${label} ${name}: manifest.json ${describe(ownManifest)}`);
    }

    for (const map of pack.maps) {
      for (const [layer, document] of [
        ['geometry', map.geo],
        ['entities', map.entities],
      ]) {
        const check = checkLayer(layer, document);
        const own = check.results.find((result) => result.snapshot === snapshot);
        const cross = check.results.find((result) => result.snapshot !== snapshot);
        const documentName = `${name} ${map.entry.path}${layer}.json`;
        const crossNote = cross
          ? `${cross.label}: ${cross.status === 'valid' ? 'accepted' : describe(cross)}`
          : 'no other snapshot';
        if (own.status === 'valid') {
          add(label, layer, documentName, 'valid', `other snapshot ${crossNote}`);
        } else {
          add(label, layer, documentName, 'FAIL', `${describe(own)}; other snapshot ${crossNote}`);
          problems.push(`${label} ${documentName}: ${describe(own)}`);
        }
      }
    }
  }
}

// ------------------------------------------------------------------- report

const width = (key, fallback) => Math.max(...rows.map((row) => row[key].length), fallback);
const w = { snapshot: width('snapshot', 8), layer: width('layer', 8), document: width('document', 20), status: width('status', 7) };

console.log('UVTT v2 published schema gate');
for (const pin of pins) console.log(`  ${pin.label.padEnd(9)} ${pin.commit}  (${pin.ref}) ${pin.directory}/`);
console.log('  pinned in schemas/snapshots.json, vendored in tests/upstream/ and tests/fixtures/');
console.log();
console.log(
  `${'SNAPSHOT'.padEnd(w.snapshot)}  ${'LAYER'.padEnd(w.layer)}  ${'DOCUMENT'.padEnd(w.document)}  ${'STATUS'.padEnd(w.status)}  DETAIL`,
);
console.log(`${'-'.repeat(w.snapshot)}  ${'-'.repeat(w.layer)}  ${'-'.repeat(w.document)}  ${'-'.repeat(w.status)}  ${'-'.repeat(30)}`);
for (const row of rows) {
  console.log(
    `${row.snapshot.padEnd(w.snapshot)}  ${row.layer.padEnd(w.layer)}  ${row.document.padEnd(w.document)}  ${row.status.padEnd(w.status)}  ${row.detail}`,
  );
}
console.log();
if (problems.length) {
  for (const problem of problems) console.error(`FAIL  ${problem}`);
  console.error(`\nSchema gate FAILED: ${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
  process.exitCode = 1;
} else {
  const checked = rows.filter((row) => row.status === 'valid').length;
  const skipped = rows.filter((row) => row.status === 'skipped').length;
  console.log(`Schema gate passed: ${checked} layer documents valid, ${skipped} upstream-unusable skipped, 0 failed.`);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../module/module.json' with { type: 'json' };
import { releaseNotes } from '../tools/release-notes.mjs';

const tag = `v${manifest.version}`;

test('release notes give the package manager first and pin the exact manifest', () => {
  const notes = releaseNotes(manifest, tag);
  const pinned = `${manifest.url}/releases/download/${tag}/module.json`;
  assert.ok(notes.indexOf('Search for **UVTT v2 Importer**') < notes.indexOf(pinned));
  assert.ok(notes.includes(`Manifest for ${tag}: <${pinned}>`));
  assert.ok(notes.includes('Manage Modules'));
  assert.ok(notes.includes(manifest.compatibility.verified));
  assert.ok(!notes.includes('releases/latest/download/module.json'));
});

test('prerelease instructions use the pinned manifest and do not advertise directory availability', () => {
  const prerelease = `${tag}-beta.1`;
  const staged = { ...manifest, download: manifest.download.replace(tag, prerelease) };
  const notes = releaseNotes(staged, prerelease);
  assert.ok(notes.includes('GitHub only'));
  assert.ok(notes.includes(`${manifest.url}/releases/download/${prerelease}/module.json`));
  assert.ok(!notes.includes('Search for **UVTT v2 Importer**'));
});

test('release notes reject incorrect or missing tags', () => {
  assert.throws(() => releaseNotes(manifest, 'v9.9.9'), /does not match/);
  assert.throws(() => releaseNotes(manifest), /tag is required/);
});

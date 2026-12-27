import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import manifest from '../module/module.json' with { type: 'json' };

const readme = readFileSync(fileURLToPath(new URL('../README.md', import.meta.url)), 'utf8');

test('README links to the official UVTT v2 specification and downloadable demos', () => {
  assert.ok(readme.includes('https://universalvtt.org/'));
  assert.ok(readme.includes('https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html'));
  const base = `${manifest.url}/releases/download/v${manifest.version}`;
  for (const file of ['willowcross.uvtt2z', 'ravine.uvtt2z', 'bellwood.uvtt2z']) {
    assert.ok(readme.includes(`${base}/${file}`), `Missing demo download link: ${file}`);
  }
});

test('alpha is labelled and installs without a latest stable release', () => {
  assert.match(manifest.title, /alpha/i);
  assert.match(manifest.description, /RC2/i);
  assert.equal(manifest.manifest, `${manifest.url}/releases/download/v${manifest.version}/module.json`);
  assert.equal(manifest.download, `${manifest.url}/releases/download/v${manifest.version}/uvtt-native.zip`);
});

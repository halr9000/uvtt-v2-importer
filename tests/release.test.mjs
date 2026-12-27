import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../module/module.json' with { type: 'json' };

test('alpha is labelled and installs without a latest stable release', () => {
  assert.match(manifest.title, /alpha/i);
  assert.match(manifest.description, /RC2/i);
  assert.equal(manifest.manifest, `${manifest.url}/releases/download/v${manifest.version}/module.json`);
  assert.equal(manifest.download, `${manifest.url}/releases/download/v${manifest.version}/uvtt-native.zip`);
});

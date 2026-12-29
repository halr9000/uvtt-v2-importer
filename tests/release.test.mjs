import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import manifest from '../module/module.json' with { type: 'json' };

const tag = /\/releases\/download\/(v[^/]+)\//.exec(manifest.download)[1];
const release = `${manifest.url}/releases/download/${tag}`;
const demoRelease = `${manifest.url}/releases/download/v1.0.2-beta.2`;
const readme = readFileSync(fileURLToPath(new URL('../README.md', import.meta.url)), 'utf8');

test('README links to the official UVTT v2 specification and downloadable demos', () => {
  assert.ok(readme.includes('https://universalvtt.org/'));
  assert.ok(readme.includes('https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html'));
  for (const file of ['willowcross.uvtt2z', 'ravine.uvtt2z', 'bellwood.uvtt2z']) {
    assert.ok(readme.includes(`${demoRelease}/${file}`), `Missing demo download link: ${file}`);
  }
});

test('beta uses a numeric Foundry version, a current manifest and pinned download', () => {
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.match(readme, /\bbeta\b/i);
  assert.ok(readme.includes(`${manifest.url}/releases/latest`));
  assert.ok(!readme.includes(manifest.manifest), 'README delegates version-specific install instructions to release notes');
  assert.ok(readme.includes('https://foundryvtt.com/packages/uvtt-v2-importer'));
  assert.match(manifest.description, /RC2/i);
  assert.equal(manifest.manifest, `${manifest.url}/releases/latest/download/module.json`);
  assert.equal(manifest.download, `${release}/${manifest.id}.zip`);
});

test('the module, repository and README use the same name', () => {
  assert.equal(manifest.id, 'uvtt-v2-importer');
  assert.equal(manifest.title, 'UVTT v2 Importer');
  assert.equal(manifest.url, `https://github.com/halr9000/${manifest.id}`);
  assert.equal(readme.split(/\r?\n/)[0], `# ${manifest.title}`);
  for (const file of [...manifest.esmodules, ...manifest.styles]) {
    assert.ok(readFileSync(new URL(`../module/${file}`, import.meta.url)).length);
  }
});

test('door sync reads prior imports without changing their flags', async () => {
  const { MOD, importFlags } = await import('../module/identity.mjs');
  assert.equal(MOD, manifest.id);
  const legacy = Object.freeze({ gate: { ids: ['door'] } });
  const current = { gate: null };
  const flags = Object.freeze({ 'uvtt-native': legacy });
  assert.equal(importFlags({ flags }), legacy);
  assert.equal(importFlags({ flags: { ...flags, [MOD]: current } }), current);
  assert.equal(importFlags({ flags: {} }), undefined);
});

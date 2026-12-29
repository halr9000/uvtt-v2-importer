import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkManifest } from './package.mjs';

export function releaseNotes(manifest, tag) {
  if (!tag) throw new Error('A release tag is required');
  const { problems } = checkManifest(manifest, tag);
  if (problems.length) throw new Error(problems.join('; '));

  const manifestURL = `${manifest.url}/releases/download/${tag}/module.json`;
  const stable = tag === `v${manifest.version}`;
  const lines = [
    `Requires Foundry VTT ${manifest.compatibility.minimum} (verified on ${manifest.compatibility.verified}).`,
    '',
    '## Install',
    '',
  ];
  if (stable) {
    lines.push(
      '1. In Foundry Setup, open **Add-on Modules > Install Module**.',
      `2. Search for **${manifest.title}** in the package manager and click **Install** (or **Update** if already installed).`,
      '3. In your world, enable the module under **Game Settings > Manage Modules**.',
      '',
      'To install this exact version, paste the link below into **Manifest URL** in the Install Module dialog and click **Install**.',
    );
  } else {
    lines.push(
      'This prerelease is available on GitHub only. To install it:',
      '',
      '1. In Foundry Setup, open **Add-on Modules > Install Module**.',
      '2. Paste the manifest URL below into **Manifest URL** and click **Install**.',
      '3. In your world, enable the module under **Game Settings > Manage Modules**.',
    );
  }

  lines.push(
    '',
    `Manifest for ${tag}: <${manifestURL}>`,
    '',
    'Import a map from the **Scenes** sidebar using **Import UVTT v2**.',
    '',
  );
  return lines.join('\n');
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const manifest = JSON.parse(readFileSync(new URL('../module/module.json', import.meta.url), 'utf8'));
  try {
    process.stdout.write(releaseNotes(manifest, process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

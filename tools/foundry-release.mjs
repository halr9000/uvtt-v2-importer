import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkManifest, readZip } from './package.mjs';

const endpoint = 'https://foundryvtt.com/_api/packages/release_version/';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function releasePayload(manifest, tag, dryRun = false) {
  const { problems } = checkManifest(manifest, tag);
  if (problems.length) throw new Error(problems.join('; '));
  if (tag !== `v${manifest.version}`) throw new Error('Only numeric public release tags publish to Foundry');
  const { minimum, verified, maximum } = manifest.compatibility ?? {};
  if (!minimum || !verified) throw new Error('Foundry compatibility is incomplete');
  return {
    id: manifest.id,
    ...(dryRun ? { 'dry-run': true } : {}),
    release: {
      version: manifest.version,
      manifest: `${manifest.url}/releases/download/${tag}/module.json`,
      notes: `${manifest.url}/releases/tag/${tag}`,
      compatibility: { minimum, verified, ...(maximum ? { maximum } : {}) },
    },
  };
}

async function getAsset(url, fetcher = fetch, pause = sleep) {
  for (let i = 0; i < 5; i++) {
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    if (response.status !== 404 || i === 4) throw new Error(`Release asset unavailable: HTTP ${response.status} ${url}`);
    await pause(5000);
  }
}

export async function verifyAssets(manifest, tag, bytes, fetcher = fetch, pause = sleep) {
  const payload = releasePayload(manifest, tag);
  const publicManifest = await getAsset(payload.release.manifest, fetcher, pause);
  if (!publicManifest.equals(bytes)) throw new Error('Public release manifest differs from the tagged manifest');
  const archive = await getAsset(manifest.download, fetcher, pause);
  if (!readZip(archive).get('module.json')?.equals(bytes)) throw new Error('Public ZIP does not contain the tagged manifest');
}

export async function publishFoundry(manifest, tag, token, fetcher = fetch, pause = sleep) {
  if (!token || !token.startsWith('fvttp_')) throw new Error('Missing Foundry release token');
  for (const dryRun of [true, false]) {
    const payload = releasePayload(manifest, tag, dryRun);
    for (let attempt = 0; ; attempt++) {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 429 && attempt < 2) {
        const retry = Number(response.headers.get('Retry-After'));
        await pause((Number.isFinite(retry) && retry > 0 ? Math.min(retry, 120) : 60) * 1000);
        continue;
      }
      const text = (await response.text()).replaceAll(token, '[redacted]');
      let body;
      try { body = JSON.parse(text); } catch { body = {}; }
      if (!response.ok || body.status !== 'success') {
        throw new Error(`Foundry ${dryRun ? 'dry run' : 'publish'} failed (HTTP ${response.status}): ${text.slice(0, 1200)}`);
      }
      console.log(dryRun ? 'Foundry dry run passed.' : `Foundry published ${manifest.id} ${manifest.version}.`);
      break;
    }
  }
}

async function main() {
  const tag = process.argv[2];
  const bytes = readFileSync(new URL('../module/module.json', import.meta.url));
  const manifest = JSON.parse(bytes);
  if (!tag || tag !== `v${manifest.version}`) throw new Error('Expected the numeric tag for the committed manifest');
  await verifyAssets(manifest, tag, bytes);
  await publishFoundry(manifest, tag, process.env.FOUNDRY_RELEASE_TOKEN);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch(error => {
    console.error(error.message.replaceAll(process.env.FOUNDRY_RELEASE_TOKEN || 'not-a-real-token', '[redacted]'));
    process.exitCode = 1;
  });
}

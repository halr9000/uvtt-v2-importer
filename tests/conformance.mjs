#!/usr/bin/env node
// UVTT v2 conformance gate runner for this importer build.
//
//   node tests/conformance.mjs
//
// Two upstream snapshots are exercised, because their map archives differ:
//   v2.0.0    tag v2.0.0 (d03fb1cf) — portals use `line` {p1, p2}
//   2.0.0-rc2 master (1ac5b6b9)     — portals use `path`, geometry has `zones`
//
// The upstream suites are vendored verbatim under tests/upstream/<snapshot>/.
// Fixtures live under tests/fixtures/conformance/<snapshot>/ (see build.py).
//
// Status meanings:
//   PASS   gate satisfied by this build / upstream tool
//   FAIL   unexpected failure; exits non-zero
//   KNOWN  reproducible upstream or recorded limitation listed in README Known issues
//   N/A    out of scope for a Foundry map importer
//   SKIP   prerequisite toolchain missing
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { readArchive } = await import('../module/archive.mjs');
const { translate } = await import('../module/translate.mjs');

const VERSIONS = [
  { key: 'v2.0.0', snapshot: 'v2.0.0', label: 'v2.0.0', other: 'rc2' },
  { key: 'rc2', snapshot: 'master', label: '2.0.0-rc2', other: 'v2.0.0' },
];

// rc2 declares muffling_factor on its acoustic zone, which Foundry cannot honour.
const EXPECT = {
  'v2.0.0': { scenes: 2, levels: [2, 1], walls: [18, 2], doors: [2, 1], secretDoors: [1, 0], lights: [2, 0], regions: [6, 1], sounds: [1, 0], warnings: 3 },
  rc2: { scenes: 2, levels: [2, 1], walls: [18, 2], doors: [2, 1], secretDoors: [1, 0], lights: [2, 0], regions: [7, 1], sounds: [1, 0], warnings: 4 },
};

const rows = [];
const add = (gate, version, status, detail) => rows.push({ gate, version, status, detail });

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', timeout: 180000, ...options });
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  return { ok: !result.error && result.status === 0, status: result.status, text, error: result.error };
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

// Minimal ZIP reader/writer for in-memory negative fixtures (stored + deflate).
function readZip(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let end = buffer.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('fixture is not a ZIP');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(p + 10, true);
    const packed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = buffer.subarray(p + 46, p + 46 + nameLength).toString('utf8');
    const localName = view.getUint16(offset + 26, true);
    const localExtra = view.getUint16(offset + 28, true);
    const start = offset + 30 + localName + localExtra;
    const data = buffer.subarray(start, start + packed);
    const raw = method === 8 ? inflateRawSync(data) : Buffer.from(data);
    if (raw.length !== size) throw new Error(`fixture size mismatch: ${name}`);
    files.set(name, raw);
    p += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function writeZip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = Buffer.from(name);
    const compress = name.endsWith('.json') || name === 'manifest.hash';
    const packed = compress ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(compress ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(compress ? 8 : 0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packed);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

function rehash(files) {
  const names = [...files.keys()].filter((name) => name !== 'manifest.hash').sort();
  files.set(
    'manifest.hash',
    Buffer.from(names.map((name) => `${name}:${sha256(files.get(name))}`).join('\n') + '\n'),
  );
  return files;
}

function fixturePath(version, name) {
  return path.join(root, 'tests/fixtures/conformance', version.key, name);
}

function mutateCampaign(version, member, change) {
  const files = readZip(readFileSync(fixturePath(version, 'campaign.uvtt2z')));
  const document = JSON.parse(files.get(member).toString('utf8'));
  change(document);
  files.set(member, Buffer.from(JSON.stringify(document, null, 2)));
  rehash(files);
  return new File([writeZip(files)], 'campaign.uvtt2z');
}

function webpSize(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const tag = String.fromCharCode(...bytes.subarray(12, 16));
  if (tag === 'VP8X')
    return [
      1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
      1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
    ];
  if (tag === 'VP8 ') return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
  if (tag === 'VP8L') {
    const [b0, b1, b2, b3] = [bytes[21], bytes[22], bytes[23], bytes[24]];
    return [1 + ((b0 | (b1 << 8)) & 0x3fff), 1 + (((b1 >> 6) | (b2 << 2) | (b3 << 10)) & 0x3fff)];
  }
  throw new Error(`Unsupported WebP chunk ${JSON.stringify(tag)} in fixture`);
}

async function readFixtureFile(version, name = 'campaign.uvtt2z', override) {
  const buffer = override ? Buffer.from(await override.arrayBuffer()) : readFileSync(fixturePath(version, name));
  const pack = await readArchive(new File([buffer], name));
  for (const map of pack.maps) {
    const [width, height] = webpSize(Buffer.from(await pack.assets.get(map.image).arrayBuffer()));
    map.width = width;
    map.height = height;
  }
  return pack;
}

function translatePacks(packs) {
  let n = 0;
  return translate(packs, {
    id: () => `conformance${String(++n).padStart(5, '0')}`,
    asset: (archive, key) => (archive.assets.has(key) ? key : null),
    stack: true,
  });
}

const throws = (fn, pattern) => {
  try {
    fn();
  } catch (error) {
    return pattern.test(error.message) ? error.message : `unexpected error: ${error.message}`;
  }
  return null;
};
const rejects = async (promise, pattern) => {
  try {
    await promise;
  } catch (error) {
    return pattern.test(error.message) ? error.message : `unexpected error: ${error.message}`;
  }
  return null;
};

// ---------------------------------------------------------------- upstream gates

function upstreamSuite(version) {
  const suite = path.join(root, 'tests/upstream', version.key, 'master-test-suite.py');
  const results = ['campaign.uvtt2z', 'peer.uvtt2z'].map((name) =>
    run('python3', [suite, fixturePath(version, name), '--quiet']),
  );
  const failed = results.find((result) => !result.ok);
  add(
    'upstream-master-test-suite',
    version.label,
    failed ? 'FAIL' : 'PASS',
    failed ? failed.text.split('\n').pop() : 'campaign + peer archives pass integrity, geometry and entities checks',
  );
}

function upstreamSuiteCross(version) {
  const other = VERSIONS.find((entry) => entry.key === version.other);
  const suite = path.join(root, 'tests/upstream', other.key, 'master-test-suite.py');
  const result = run('python3', [suite, fixturePath(version, 'campaign.uvtt2z'), '--quiet']);
  const last = result.text.split('\n').pop() || result.error?.message || `exit ${result.status}`;
  if (result.ok) {
    add('upstream-suite-cross-version', version.label, 'PASS', `${other.label} suite also accepts the archive`);
  } else if (/deprecated 'line' object instead of 'path'/.test(result.text)) {
    add('upstream-suite-cross-version', version.label, 'KNOWN', `${other.label} suite rejects this fixture: ${last}`);
  } else {
    add('upstream-suite-cross-version', version.label, 'FAIL', `${other.label} suite failed: ${last}`);
  }
}

function upstreamGo(version, scratch) {
  const probe = run('go', ['version']);
  if (!probe.ok) {
    add('upstream-go-validator', version.label, 'SKIP', `go toolchain not installed (${probe.error?.code ?? probe.status})`);
    return;
  }
  const source = path.join(root, 'tests/upstream', version.key, 'validate_conformance.go');
  const binary = path.join(scratch, `validator-${version.key}${process.platform === "win32" ? ".exe" : ""}`);
  const build = run('go', ['build', '-o', binary, source]);
  if (!build.ok) {
    add('upstream-go-validator', version.label, 'FAIL', `go build failed: ${build.text.split('\n').slice(0, 3).join(' ')}`);
    return;
  }
  const result = run(binary, ['-file', fixturePath(version, 'campaign.uvtt2z')]);
  const reasons = {
    'v2.0.0': /missing core package specification file: 'geometry\.json'/,
    rc2: /untracked file found in container/,
  };
  const last = result.text.split('\n').pop() || result.error?.message || `exit ${result.status}`;
  if (result.ok) {
    add('upstream-go-validator', version.label, 'PASS', 'archive conforms');
  } else if (reasons[version.key].test(result.text)) {
    add(
      'upstream-go-validator',
      version.label,
      'KNOWN',
      version.key === 'v2.0.0'
        ? "tag v2.0.0 validator validates only the root single-map layout: missing core package specification file: 'geometry.json'"
        : 'master validator receipt parser expects "sha256  path" lines, so every member is untracked (spec 6.2 receipts are path:sha256)',
    );
  } else {
    add('upstream-go-validator', version.label, 'FAIL', `unexpected rejection: ${last}`);
  }
}

function upstreamAssetTemplates(version) {
  const directory = path.join(root, 'tests/upstream', version.key);
  const details = [];
  const unexpected = [];
  for (const script of ['validate_assets.py', 'validate_assets_v2.py']) {
    const result = run('python3', [path.join(directory, script), fixturePath(version, 'campaign.uvtt2z')]);
    const jsonReceipt = /not valid JSON|Failed to parse 'manifest\.hash'/.test(result.text);
    if (!result.ok && !jsonReceipt) unexpected.push(`${script}: ${result.text.split('\n')[0]}`);
    details.push(
      `${script} ${result.ok ? 'passed' : jsonReceipt ? "rejected the text receipt: Failed to parse 'manifest.hash'" : `failed: ${result.text.split('\n')[0]}`}`,
    );
  }
  if (unexpected.length) {
    add('upstream-asset-signature-templates', version.label, 'FAIL', unexpected.join('; '));
  } else if (details.every((detail) => detail.endsWith('passed'))) {
    add('upstream-asset-signature-templates', version.label, 'PASS', details.join('; '));
  } else {
    add(
      'upstream-asset-signature-templates',
      version.label,
      'KNOWN',
      `${details.join('; ')} (both templates expect JSON manifest.hash; spec 6.2 receipts are text path:sha256 lines)`,
    );
  }
}

// ------------------------------------------------------------------- build gates

async function schemaGate(version) {
  const campaign = await readFixtureFile(version);
  const packs = [campaign, await readFixtureFile(version, 'peer.uvtt2z')];
  const notes = [];
  let ok = true;
  const manifest = campaign.schema.manifest;
  const ownManifest = manifest.results.find((result) => result.snapshot === version.snapshot);
  const otherManifest = manifest.results.find((result) => result.snapshot !== version.snapshot);
  if (ownManifest.status === 'valid')
    notes.push(
      `manifest valid for ${version.label} (${otherManifest.snapshot}: ${otherManifest.status}${otherManifest.reason ? ` ${otherManifest.reason}` : ''})`,
    );
  else if (ownManifest.status === 'unusable')
    notes.push(`manifest: ${version.label} schema unusable (${ownManifest.reason})`);
  else {
    ok = false;
    notes.push(`manifest ${ownManifest.status}: ${JSON.stringify(ownManifest.errors.slice(0, 1))}`);
  }
  const crossGeometry = [];
  for (const pack of packs) {
    for (const map of pack.schema.maps) {
      for (const layer of ['geometry', 'entities']) {
        const check = map[layer];
        const own = check.results.find((result) => result.snapshot === version.snapshot);
        const cross = check.results.find((result) => result.snapshot !== version.snapshot);
        if (own.status !== 'valid') {
          ok = false;
          notes.push(
            `${map.id} ${layer} ${own.status}: ${own.reason ?? JSON.stringify(own.errors?.slice(0, 1))}`,
          );
        } else if (layer === 'geometry' && cross.status !== 'valid' && !crossGeometry.includes(cross.snapshot)) {
          crossGeometry.push(cross.snapshot);
          notes.push(
            `geometry valid for ${version.label}; ${cross.snapshot} rejects it (${cross.errors?.[0]?.message ?? cross.reason})`,
          );
        }
      }
    }
  }
  add('schema-lint', version.label, ok ? 'PASS' : 'FAIL', notes.join('; '));
}

async function importGate(version) {
  const packs = [await readFixtureFile(version), await readFixtureFile(version, 'peer.uvtt2z')];
  const result = translatePacks(packs);
  const actual = {
    scenes: result.scenes.length,
    levels: result.scenes.map((s) => s.levels.length),
    walls: result.scenes.map((s) => s.walls.length),
    doors: result.scenes.map((s) => s.walls.filter((w) => w.door).length),
    secretDoors: result.scenes.map((s) => s.walls.filter((w) => w.door === 2).length),
    lights: result.scenes.map((s) => s.lights.length),
    regions: result.scenes.map((s) => s.regions.length),
    sounds: result.scenes.map((s) => s.sounds.length),
  };
  const expected = EXPECT[version.key];
  const routes = result.scenes
    .flatMap((scene) => scene.regions.flatMap((region) => region.behaviors))
    .filter((behavior) => behavior.type === 'teleportToken');
  const routesOk =
    routes.length === 2 &&
    routes.every((route) => !route.disabled && /^Scene\.[a-z0-9]+\.Region\.[a-z0-9]+$/.test(route.system.destinations[0]));
  const warningsOk =
    packs.every((pack) => pack.warnings.length === 1 && /accepted by .* only/.test(pack.warnings[0])) &&
    result.warnings.length === expected.warnings;
  const diffs = [];
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'warnings') continue;
    if (JSON.stringify(value) !== JSON.stringify(actual[key])) diffs.push(`${key} ${JSON.stringify(actual[key])} != ${JSON.stringify(value)}`);
  }
  if (!routesOk) diffs.push(`teleport routes ${JSON.stringify(routes.map((r) => r.system.destinations))}`);
  if (!warningsOk) diffs.push(`warnings pack=${JSON.stringify(packs.map((p) => p.warnings.length))} translate=${result.warnings.length}`);
  add(
    'archive-import',
    version.label,
    diffs.length ? 'FAIL' : 'PASS',
    diffs.length
      ? diffs.join('; ')
      : `2 scenes, levels [2,1], walls [18,2], doors [2,1] (1 secret), lights [2,0], regions ${JSON.stringify(actual.regions)}, sounds [1,0], 2 routes resolved, ${expected.warnings} advisory warnings`,
  );
}

async function portalGate(version) {
  const packs = [await readFixtureFile(version), await readFixtureFile(version, 'peer.uvtt2z')];
  const result = translatePacks(packs);
  const doors = result.scenes.map((s) => s.walls.filter((w) => w.door).length);
  const secret = result.scenes.map((s) => s.walls.filter((w) => w.door === 2).length);
  const form = version.key === 'v2.0.0' ? 'line {p1,p2}' : 'path array';
  const ok = JSON.stringify(doors) === '[2,1]' && JSON.stringify(secret) === '[1,0]';
  add(
    'portal-geometry',
    version.label,
    ok ? 'PASS' : 'FAIL',
    ok
      ? `${form} portals imported: doors ${JSON.stringify(doors)}, secret doors ${JSON.stringify(secret)}`
      : `${form} portals gave doors ${JSON.stringify(doors)}, secret ${JSON.stringify(secret)}`,
  );
}

async function landingZoneGate(version) {
  const zero = mutateCampaign(version, 'maps/ground/entities.json', (doc) => {
    for (const zone of doc.landing_zones) zone.is_default = false;
  });
  const zeroPack = await readFixtureFile(version, 'campaign.uvtt2z', zero);
  translatePacks([zeroPack, await readFixtureFile(version, 'peer.uvtt2z')]);

  const two = mutateCampaign(version, 'maps/ground/entities.json', (doc) => {
    for (const zone of doc.landing_zones) zone.is_default = true;
  });
  const twoMessage = await rejects(readArchive(two), /Multiple default/);
  add(
    'landing-zone-default',
    version.label,
    twoMessage && !/unexpected/.test(twoMessage) ? 'PASS' : 'FAIL',
    twoMessage && !/unexpected/.test(twoMessage)
      ? `1 default imports; 0 defaults accepted; 2 defaults rejected: ${twoMessage}`
      : `two defaults: ${twoMessage ?? 'accepted'}`,
  );
}

async function relativeUriGate(version) {
  const danglingFile = mutateCampaign(version, 'maps/ground/entities.json', (doc) => {
    doc.events[1].destination.uri = 'relative://absent.uvtt2z#lz_peer_arrival';
  });
  const danglingPack = await readFixtureFile(version, 'campaign.uvtt2z', danglingFile);
  const dangling = throws(() => translatePacks([danglingPack]), /Route target not found/);

  const absoluteFile = mutateCampaign(version, 'maps/ground/entities.json', (doc) => {
    doc.events[1].destination.uri = 'file:///C:/maps/peer.uvtt2z#lz_peer_arrival';
  });
  const absolute = await rejects(readArchive(absoluteFile), /Unsafe archive path|external URLs/);

  const notes = [];
  if (!dangling || /unexpected/.test(dangling)) notes.push(`dangling relative URI: ${dangling ?? 'accepted'}`);
  if (!absolute || /unexpected/.test(absolute)) notes.push(`absolute URI: ${absolute ?? 'accepted'}`);
  add(
    'relative-uri-integrity',
    version.label,
    notes.length ? 'FAIL' : 'PASS',
    notes.length
      ? notes.join('; ')
      : `internal:// and relative:// routes resolve; dangling relative URI rejected (${dangling}); absolute file URI rejected (${absolute})`,
  );
}

async function assetSignatureGate(version) {
  const notes = [];
  const files = readZip(readFileSync(fixturePath(version, 'campaign.uvtt2z')));

  const tampered = new Map(files);
  tampered.set('assets/sfx_water.ogg', Buffer.concat([files.get('assets/sfx_water.ogg'), Buffer.from([0])]));
  const tamperMessage = await rejects(readArchive(new File([writeZip(tampered)], 'campaign.uvtt2z')), /checksum mismatch/);
  if (!tamperMessage || /unexpected/.test(tamperMessage)) notes.push(`tampered asset: ${tamperMessage ?? 'accepted'}`);

  const unlisted = new Map(files);
  unlisted.set('extra/notes.txt', Buffer.from('not listed in manifest.hash'));
  const unlistedMessage = await rejects(readArchive(new File([writeZip(unlisted)], 'campaign.uvtt2z')), /Unlisted file/);
  if (!unlistedMessage || /unexpected/.test(unlistedMessage)) notes.push(`unlisted file: ${unlistedMessage ?? 'accepted'}`);

  const missing = new Map(files);
  missing.set(
    'manifest.hash',
    Buffer.concat([files.get('manifest.hash'), Buffer.from(`assets/absent.ogg:${'0'.repeat(64)}\n`)]),
  );
  const missingMessage = await rejects(
    readArchive(new File([writeZip(missing)], 'campaign.uvtt2z')),
    /lists nonexistent files/,
  );
  if (!missingMessage || /unexpected/.test(missingMessage)) notes.push(`receipt entry for absent file: ${missingMessage ?? 'accepted'}`);

  add(
    'asset-signature',
    version.label,
    notes.length ? 'FAIL' : 'PASS',
    notes.length
      ? notes.join('; ')
      : `all members verified; tampered asset rejected (${tamperMessage}); unlisted file rejected (${unlistedMessage}); absent-file receipt entry rejected (${missingMessage})`,
  );
}

async function rootLayoutGate(version) {
  const files = readZip(readFileSync(fixturePath(version, 'campaign.uvtt2z')));
  const manifest = JSON.parse(files.get('manifest.json').toString('utf8'));
  delete manifest.map_catalog;
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  rehash(files);
  const message = await rejects(readArchive(new File([writeZip(files)], 'campaign.uvtt2z')), /Invalid map_catalog/);
  if (!message) add('root-single-map-layout', version.label, 'PASS', 'root single-map archive accepted');
  else if (/unexpected/.test(message)) add('root-single-map-layout', version.label, 'FAIL', message);
  else
    add(
      'root-single-map-layout',
      version.label,
      'KNOWN',
      `archive without map_catalog rejected: ${message} (upstream tagged Go validator expects this layout; published demos and generators use map_catalog)`,
    );
}

function outOfScope() {
  for (const version of VERSIONS) {
    add(
      'webgpu-purge',
      version.label,
      'N/A',
      'guide gate targets a VTT client WebGPU texture scrub; this module renders nothing and owns no GPU context',
    );
    add(
      'drm-handshake',
      version.label,
      'N/A',
      version.key === 'v2.0.0'
        ? 'tag v2.0.0 ZKS clearinghouse handshake: out of scope; module imports unencrypted archives and skips encrypted members'
        : 'rc2 .uvtt2k AES-GCM envelope: out of scope; module imports unencrypted archives and skips encrypted members',
    );
    add(
      'asset-pack',
      version.label,
      'N/A',
      '.uvtt2a standalone asset packs are a separate archive type; the module imports .uvtt2z/.gvtt map archives only',
    );
  }
}

// ------------------------------------------------------------------------ main

const scratch = mkdtempSync(path.join(os.tmpdir(), 'uvtt-conformance-'));
try {
  for (const version of VERSIONS) {
    upstreamSuite(version);
    upstreamSuiteCross(version);
    upstreamGo(version, scratch);
    upstreamAssetTemplates(version);
    await schemaGate(version);
    await importGate(version);
    await portalGate(version);
    await landingZoneGate(version);
    await relativeUriGate(version);
    await assetSignatureGate(version);
    await rootLayoutGate(version);
  }
  outOfScope();
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const counts = {};
for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
console.log('UVTT v2 conformance gates');
console.log('  fixtures: tests/fixtures/conformance/{v2.0.0,rc2}/{campaign,peer}.uvtt2z');
console.log('  upstream: tests/upstream/{v2.0.0,rc2}/master-test-suite.py + validate_conformance.go');
console.log();
const width = Math.max(...rows.map((row) => row.gate.length), 4);
const vwidth = Math.max(...rows.map((row) => row.version.length), 7);
console.log(`${'GATE'.padEnd(width)}  ${'UPSTREAM'.padEnd(vwidth)}  ${'STATUS'.padEnd(5)}  DETAIL`);
console.log(`${'-'.repeat(width)}  ${'-'.repeat(vwidth)}  ${'-'.repeat(5)}  ${'-'.repeat(40)}`);
for (const row of rows) {
  console.log(`${row.gate.padEnd(width)}  ${row.version.padEnd(vwidth)}  ${row.status.padEnd(5)}  ${row.detail}`);
}
console.log();
console.log(
  `Summary: ${counts.PASS ?? 0} pass, ${counts.KNOWN ?? 0} known, ${counts.SKIP ?? 0} skip, ${counts['N/A'] ?? 0} n/a, ${counts.FAIL ?? 0} fail`,
);
process.exitCode = counts.FAIL ? 1 : 0;

#!/usr/bin/env node
// Gate 4: build the Foundry module ZIP and prove it is the tagged tree.
//
//   node tools/package.mjs                      # branch check: ZIP == HEAD tree
//   node tools/package.mjs --release --tag vX   # release check: tag == HEAD, ZIP == tag tree
//
// Checks, in order:
//   1. module/module.json version is major.minor.patch.
//   2. manifest and download URLs point at the same release tag as the version.
//   3. The working tree matches the verified commit for module/ (no drift, no untracked files).
//   4. The ZIP is built from that commit's module/ blobs, written deterministically,
//      read back and compared byte-for-byte with the tree.
//   5. Release mode only: the tag exists, resolves to HEAD, and matches the URL tag.
//
// The ZIP is flat at the root (module.json beside main.mjs), matching how Foundry
// installs the release asset named in module.json.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'https://github.com/halr9000/uvtt-v2-importer';
const RELEASES = `${REPO}/releases/download`;
const VERSION = /^\d+\.\d+\.\d+$/;
const TAG = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.]*)?$/;

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

/** Problems with the release tag named by module.json (empty when it agrees). */
export function checkManifest(manifest, tag) {
  const problems = [];
  if (!VERSION.test(manifest.version ?? '')) {
    problems.push(`module.json version ${JSON.stringify(manifest.version)} is not major.minor.patch`);
  }
  if (manifest.url !== REPO) problems.push(`module.json url ${JSON.stringify(manifest.url)} is not ${REPO}`);
  if (!tag) {
    const prefix = `${RELEASES}/`;
    const fromManifest = typeof manifest.manifest === 'string' && manifest.manifest.startsWith(prefix)
      ? manifest.manifest.slice(prefix.length).split('/')[0]
      : null;
    const fromDownload = typeof manifest.download === 'string' && manifest.download.startsWith(prefix)
      ? manifest.download.slice(prefix.length).split('/')[0]
      : null;
    if (!fromManifest || !fromDownload) {
      problems.push('module.json manifest/download URLs do not point at a release tag');
      return { tag: null, problems };
    }
    if (fromManifest !== fromDownload) {
      problems.push(`manifest URL names ${fromManifest} but download URL names ${fromDownload}`);
    }
    tag = fromManifest;
  }
  if (!TAG.test(tag)) problems.push(`release tag ${tag} is not v<major>.<minor>.<patch>[-channel]`);
  if (tag !== `v${manifest.version}` && !tag.startsWith(`v${manifest.version}-`)) {
    problems.push(`release tag ${tag} does not match module.json version ${manifest.version}`);
  }
  const wantManifest = `${RELEASES}/${tag}/module.json`;
  const wantDownload = `${RELEASES}/${tag}/${manifest.id}.zip`;
  if (manifest.manifest !== wantManifest) {
    problems.push(`module.json manifest URL is ${manifest.manifest}; expected ${wantManifest}`);
  }
  if (manifest.download !== wantDownload) {
    problems.push(`module.json download URL is ${manifest.download}; expected ${wantDownload}`);
  }
  return { tag, problems };
}

export function buildZip(entries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const sum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packed);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** Read a ZIP written by buildZip, checking CRC and size of every member. */
export function readZip(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let end = buffer.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP file');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('invalid central directory');
    const method = view.getUint16(p + 10, true);
    const sum = view.getUint32(p + 16, true);
    const packed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const offset = view.getUint32(p + 42, true);
    const name = buffer.subarray(p + 46, p + 46 + nameLength).toString('utf8');
    const localName = view.getUint16(offset + 26, true);
    const localExtra = view.getUint16(offset + 28, true);
    const start = offset + 30 + localName + localExtra;
    const data = buffer.subarray(start, start + packed);
    const raw = method === 8 ? inflateRawSync(data) : Buffer.from(data);
    if (raw.length !== size) throw new Error(`size mismatch in ZIP member ${name}`);
    if (crc32(raw) !== sum) throw new Error(`CRC mismatch in ZIP member ${name}`);
    files.set(name, raw);
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return files;
}

function git(args) {
  const result = spawnSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr?.toString('utf8').trim() ?? result.error?.message}`);
  }
  return result.stdout;
}

/** Every file under module/ in a commit, read from that commit's own blobs. */
export function treeFiles(ref) {
  const listing = git(['ls-tree', '-r', '-z', ref, '--', 'module']).toString('utf8');
  const entries = [];
  for (const record of listing.split('\0')) {
    if (!record) continue;
    const [meta, file] = record.split('\t');
    const [mode, type, object] = meta.split(' ');
    if (type !== 'blob') continue;
    if (mode !== '100644' && mode !== '100755') throw new Error(`${ref}:${file} has unsupported mode ${mode}`);
    entries.push({ name: file.slice('module/'.length), object });
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.map((entry) => ({ name: entry.name, data: git(['cat-file', 'blob', entry.object]) }));
}

function parseArgs(argv) {
  const options = { release: false, tag: null, out: 'dist/uvtt-v2-importer.zip' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--release') options.release = true;
    else if (arg === '--tag') options.tag = argv[++i];
    else if (arg === '--out') options.out = argv[++i];
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.release && !options.tag) throw new Error('--release needs --tag <tag>');
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const problems = [];
  const notes = [];
  const manifestPath = path.join(root, 'module/module.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  console.log('UVTT v2 release package gate');

  const { tag, problems: manifestProblems } = checkManifest(manifest, options.tag);
  problems.push(...manifestProblems);
  if (tag) notes.push(`tag ${tag}, module.json version ${manifest.version}, manifest and download URLs agree`);

  if (options.release) {
    let head = null;
    try {
      const tagCommit = git(['rev-parse', `refs/tags/${tag}^{commit}`]).toString('utf8').trim();
      head = git(['rev-parse', 'HEAD']).toString('utf8').trim();
      if (tagCommit !== head) {
        problems.push(`tag ${tag} points at ${tagCommit}, but HEAD is ${head}; check out the tag before releasing`);
      } else {
        notes.push(`tag ${tag} resolves to HEAD ${head.slice(0, 12)}`);
      }
    } catch (error) {
      problems.push(`release tag ${tag} not found in this clone: ${error.message.split('\n')[0]}`);
    }
  }

  const ref = options.release ? `refs/tags/${tag}` : 'HEAD';
  const commit = (() => {
    try {
      return git(['rev-parse', `${ref}^{commit}`]).toString('utf8').trim();
    } catch (error) {
      problems.push(error.message.split('\n')[0]);
      return null;
    }
  })();

  let files = [];
  if (commit) {
    const drift = git(['diff', '--name-only', ref, '--', 'module']).toString('utf8').trim();
    if (drift) problems.push(`working tree module/ differs from ${ref}:\n  ${drift.split('\n').join('\n  ')}`);
    const untracked = git(['ls-files', '--others', '--exclude-standard', '--', 'module']).toString('utf8').trim();
    if (untracked) problems.push(`untracked files under module/ would not be packaged:\n  ${untracked.split('\n').join('\n  ')}`);
    files = treeFiles(ref);

    const names = files.map((file) => file.name);
    for (const required of ['module.json', ...(manifest.esmodules ?? []), ...(manifest.styles ?? [])]) {
      if (!names.includes(required)) problems.push(`${ref}:module/${required} is missing from the packaged tree`);
    }
    const packagedManifest = files.find((file) => file.name === 'module.json');
    if (packagedManifest && !packagedManifest.data.equals(readFileSync(manifestPath))) {
      problems.push(`${ref}:module/module.json differs from the working tree module/module.json`);
    }
  }

  let zip = null;
  let outPath = null;
  if (!problems.length) {
    zip = buildZip(files);
    outPath = path.resolve(root, options.out);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, zip);

    const roundTrip = readZip(readFileSync(outPath));
    const expected = new Map(files.map((file) => [file.name, sha256(file.data)]));
    for (const [name, data] of roundTrip) {
      if (!expected.has(name)) problems.push(`ZIP member ${name} is not in ${ref}:module/`);
      else if (sha256(data) !== expected.get(name)) problems.push(`ZIP member ${name} differs from ${ref}:module/${name}`);
      expected.delete(name);
    }
    for (const missing of expected.keys()) problems.push(`ZIP is missing ${ref}:module/${missing}`);
    notes.push(`ZIP built from ${ref} (${commit?.slice(0, 12)}): ${roundTrip.size} files byte-identical to the tree`);
    notes.push(`wrote ${path.relative(root, outPath)} (${zip.length} bytes, sha256 ${sha256(zip)})`);
  }

  for (const note of notes) console.log(`  ok    ${note}`);
  for (const problem of problems) console.error(`  FAIL  ${problem}`);
  console.log();
  if (problems.length) {
    console.error(`Release package gate FAILED: ${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
    if (options.release) console.error(`REFUSING TO PUBLISH ${tag ?? ''}: the package does not match module.json or the tag.`);
    process.exitCode = 1;
  } else {
    console.log('Release package gate passed.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

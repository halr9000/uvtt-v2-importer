// Local, read-only ZIP32 import. No Foundry globals, network access or archive code execution.
import { checkLayer, schemaWarnings, SNAPSHOTS } from './schema-check.mjs';

const MiB = 1024 * 1024;
const limits = {
  file: 192 * MiB,
  entries: 2048,
  member: 96 * MiB,
  total: 256 * MiB,
  json: 8 * MiB,
  documents: 24 * MiB,
  maps: 128,
};
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function check(ok, reason) {
  if (!ok) throw new Error(`UVTT: ${reason}`);
}

function localPath(path) {
  check(
    typeof path === 'string' &&
      path.length > 0 &&
      path.length <= 512 &&
      !/[\\:%?#<>"|*\x00-\x1f\x7f-\x9f\ufeff]/u.test(path) &&
      path.split('/').every((part) => part && part.trim() === part && !part.endsWith('.')),
    'Unsafe archive path; external URLs are not allowed.',
  );
  return path;
}

// Validate every header and byte range before starting any decompression.
function indexZip(bytes) {
  const view = new DataView(bytes.buffer);
  const u16 = (p) => view.getUint16(p, true),
    u32 = (p) => view.getUint32(p, true);
  let end = bytes.length - 22;
  const minimum = Math.max(0, end - 65535);
  while (end >= minimum && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  check(end >= minimum, 'Invalid or truncated ZIP');
  const count = u16(end + 10),
    start = u32(end + 16);
  check(
    !u32(end + 4) && u16(end + 8) === count && start + u32(end + 12) === end,
    'Invalid ZIP directory, multi-volume or ZIP64 archive',
  );
  check(count > 0 && count <= limits.entries, 'ZIP entry count out of bounds');
  const entries = [],
    names = new Map();
  let p = start,
    total = 0,
    documents = 0;
  for (let i = 0; i < count; i++) {
    check(p + 46 <= end && u32(p) === 0x02014b50, 'Invalid central directory');
    const flags = u16(p + 8),
      method = u16(p + 10),
      crc = u32(p + 16);
    const packed = u32(p + 20),
      size = u32(p + 24),
      n = u16(p + 28),
      offset = u32(p + 42);
    const next = p + 46 + n + u16(p + 30) + u16(p + 32);
    check(next <= end && !u16(p + 34) && n <= 1024, 'Invalid ZIP directory entry');
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + n));
    const directory = name.endsWith('/');
    const key = localPath(directory ? name.slice(0, -1) : name)
      .normalize('NFC')
      .toLowerCase();
    check(!names.has(key), 'Duplicate ZIP path');
    names.set(key, directory);
    const mode = u32(p + 38) >>> 28;
    check((!mode || mode === (directory ? 4 : 8)) && (!directory || !size), 'Unsupported ZIP file type');
    const encrypted = !!(flags & 1);
    check(
      !(flags & ~0x80f) && (method === 0 || method === 8 || (encrypted && method === 99)),
      'Unsupported ZIP flags or compression method',
    );
    total += size;
    check(size <= limits.member && total <= limits.total, 'ZIP output size limit exceeded');
    if (key.endsWith('.json') || key === 'manifest.hash') {
      documents += size;
      check(size <= limits.json && documents <= limits.documents, 'JSON size limit exceeded');
    }
    check(
      offset + 30 <= start &&
        u32(offset) === 0x04034b50 &&
        u16(offset + 6) === flags &&
        u16(offset + 8) === method &&
        u16(offset + 26) === n,
      'Invalid local ZIP header',
    );
    const data = offset + 30 + n + u16(offset + 28);
    let stop = data + packed;
    check(
      stop <= start && utf8.decode(bytes.subarray(offset + 30, offset + 30 + n)) === name,
      'Invalid ZIP data range or local filename mismatch',
    );
    const matches = (pos) => u32(pos) === crc && u32(pos + 4) === packed && u32(pos + 8) === size;
    if (flags & 8) {
      if (stop + 16 <= start && u32(stop) === 0x08074b50 && matches(stop + 4)) stop += 4;
      check(stop + 12 <= start && matches(stop), 'Invalid ZIP data descriptor');
      stop += 12;
    } else check(matches(offset + 14), 'Local ZIP CRC or size mismatch');
    entries.push({ name, offset, data, packed, size, crc, method, stop, directory, encrypted });
    p = next;
  }
  check(p === end, 'ZIP directory length mismatch');
  for (const key of names.keys()) {
    for (let slash = key.indexOf('/'); slash !== -1; slash = key.indexOf('/', slash + 1)) {
      check(names.get(key.slice(0, slash)) !== false, 'ZIP file and directory conflict');
    }
  }
  entries.sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < entries.length; i++) {
    check(entries[i - 1].stop <= entries[i].offset, 'Overlapping ZIP entries');
  }
  return entries;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v;
});

async function inflate(input, size) {
  // Bound both the input per transform and the actual output, not just the advertised size.
  let cursor = 0,
    written = 0;
  const source = new ReadableStream({
    pull(controller) {
      if (cursor === input.length) return controller.close();
      const chunk = input.subarray(cursor, cursor + 4096);
      cursor += chunk.length;
      controller.enqueue(chunk);
    },
  });
  const out = new Uint8Array(size);
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      check(value.length <= size - written, 'DEFLATE exceeds declared size');
      out.set(value, written);
      written += value.length;
    }
    check(written === size, 'DEFLATE size mismatch');
    return out;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}

async function unpack(bytes, entry) {
  const { data, packed, size, method } = entry;
  const input = bytes.subarray(data, data + packed);
  const raw = method === 8 ? await inflate(input, size) : input;
  check(raw.length === size, 'Stored ZIP size mismatch');
  let crc = 0xffffffff;
  for (let i = 0; i < raw.length; i++) crc = crcTable[(crc ^ raw[i]) & 255] ^ (crc >>> 8);
  check(~crc >>> 0 === entry.crc, 'ZIP CRC mismatch');
  return raw;
}

// Fast format checks only; decoding dimensions/playback is the caller's responsibility.
function mediaType(path, raw) {
  const ext = /\.([a-z]+)$/i.exec(path)?.[1].toLowerCase();
  const head = String.fromCharCode(...raw.subarray(0, 12));
  switch (ext) {
    case 'png':
      if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
      break;
    case 'jpg':
    case 'jpeg':
      if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
      break;
    case 'webp':
      if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
      break;
    case 'wav':
      if (head.startsWith('RIFF') && head.slice(8) === 'WAVE') return 'audio/wav';
      break;
    case 'webm':
      if (head.startsWith('\x1aE\xdf\xa3')) return 'audio/webm';
      break;
    case 'ogg':
      if (head.startsWith('OggS')) return 'audio/ogg';
      break;
  }
  throw new Error('UVTT: Unsupported file type or a file signature that does not match its extension.');
}

const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const label = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 512;

// A small byte count alone doesn't bound JSON.parse heap use (e.g. millions of
// empty arrays). Count structural tokens outside strings before allocating trees.
function checkComplexity(documents) {
  let remaining = 1_000_000;
  for (const raw of documents.values()) {
    let depth = 0,
      quoted = false;
    for (let i = 0; i < raw.length; i++) {
      const b = raw[i];
      if (quoted && b === 92) {
        i++;
        continue;
      } // escaped byte
      if (b === 34) quoted = !quoted;
      if (quoted) continue;
      if (b === 91 || b === 123) {
        // [ or {
        check(++depth <= 64, 'JSON nesting too deep');
        remaining--;
      } else if (b === 93 || b === 125) depth--;
      else if (b === 44 || b === 58) remaining--; // comma or colon
      check(remaining >= 0, 'JSON complexity limit exceeded');
    }
  }
}

function validateTree(value, references) {
  if (typeof value === 'number') check(Number.isFinite(value), 'Nonfinite JSON number');
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) validateTree(item, references);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    check(!['__proto__', 'constructor', 'prototype'].includes(key), 'Unsafe JSON key');
    // Inter-map destinations remain data for the caller; never resolve a URL here.
    if (/^(uri|uri_(open|closed|broken)|audio_uri)$/i.test(key)) {
      if (!(key === 'uri' && typeof child === 'string' && /^(internal|relative):\/\//.test(child))) {
        localPath(child);
        references?.add(child);
      }
    }
    validateTree(child, references);
  }
}

function parseDocument(documents, name, references) {
  check(documents.has(name), `Missing ${name}`);
  let data;
  try {
    data = JSON.parse(utf8.decode(documents.get(name)).replace(/^\ufeff/, ''));
  } catch {
    throw new Error(`UVTT: Invalid UTF-8 JSON in ${name}`);
  }
  check(object(data), `Expected JSON object in ${name}`);
  validateTree(data, references);
  for (const field of ['uvtt_version', 'format_version']) {
    if (field in data)
      check(
        typeof data[field] === 'string' && /^2(?:\.\d+){0,2}(?:[-+][\w.+-]+)?$/.test(data[field]),
        `Unsupported UVTT version in ${name}`,
      );
  }
  return data;
}

function validateCatalog(manifest) {
  check(manifest.uvtt_version || manifest.format_version, 'Missing UVTT version');
  const entries = manifest.map_catalog;
  check(
    Array.isArray(entries) && entries.length && entries.length <= limits.maps,
    'Invalid map_catalog or too many maps',
  );
  const ids = new Set(),
    paths = new Set(),
    slugs = new Set();
  for (const entry of entries) {
    check(
      object(entry) &&
        label(entry.id) &&
        label(entry.path) &&
        entry.path.startsWith('maps/') &&
        entry.path.endsWith('/') &&
        entry.path.length > 5 &&
        (entry.slug === undefined || label(entry.slug)) &&
        (entry.name === undefined || label(entry.name)) &&
        (entry.z_index === undefined || Number.isFinite(entry.z_index)),
      'Invalid map_catalog entry',
    );
    localPath(entry.path.slice(0, -1));
    check(
      !ids.has(entry.id) && !paths.has(entry.path) && !slugs.has(entry.slug),
      'Duplicate map id, path or slug',
    );
    ids.add(entry.id);
    paths.add(entry.path);
    if (entry.slug !== undefined) slugs.add(entry.slug);
  }
}

function validateLists(data, fields) {
  for (const field of fields) {
    if (field in data)
      check(Array.isArray(data[field]) && data[field].every(object), `Invalid ${field} array`);
  }
}

// The rc2 catalog doesn't require image.uri. The reference packer uses
// maps/<level>/map.webp and basemap.webp; section 2 also uses assets/basemap.webp.
function mapImage(entry, assets, locked, single, warnings, references) {
  const explicit = entry.image === undefined ? null : localPath(entry.image?.uri);
  const encrypted =
    explicit &&
    (locked.has(explicit) ||
      /\.enc$/i.test(explicit) ||
      (!assets.has(explicit) && locked.has(explicit + '.enc')));
  if (explicit && !encrypted) {
    check(assets.get(explicit)?.type.startsWith('image/'), 'Missing or invalid map image');
    return explicit;
  }
  const stems = new Set([entry.id, entry.slug, entry.path.split('/').at(-2)]);
  const primary = [],
    named = [],
    localBases = [],
    bases = [],
    others = [];
  for (const [path, blob] of assets) {
    if (!blob.type.startsWith('image/') || references.has(path)) continue;
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const stem = path.slice(dir.length, path.lastIndexOf('.'));
    const local = dir === entry.path;
    if (!local && dir !== 'assets/' && dir !== '') continue;
    if (stem === 'basemap') {
      if (local) localBases.push(path);
      else if (single) bases.push(path);
    } else if (stem === 'map' && local) primary.push(path);
    else if (stems.has(stem)) named.push(path);
    else if (single && !/^(preview|thumb(nail)?)$/i.test(stem)) others.push(path);
  }
  const protectedMap =
    encrypted || [...locked].some((path) => /\.(png|jpe?g|webp)(\.enc)?$/i.test(path));
  const choices = encrypted
    ? [localBases, bases]
    : [primary, named, localBases, bases, protectedMap ? [] : others];
  const candidates = choices.find((group) => group.length);
  check(candidates, protectedMap ? 'Encrypted map has no accessible basemap' : 'Missing map image');
  check(candidates.length === 1, 'Ambiguous map image; specify image.uri');
  if (candidates === localBases || candidates === bases)
    warnings.push(`Using public basemap: ${candidates[0]}`);
  return candidates[0];
}

// The upstream generator writes path:sha256, while its TS reader uses sha256sum lines.
// This is a consistency check, not publisher authentication.
async function readReceipt(bytes, member) {
  check(!member.encrypted && member.size <= 2 * MiB, 'Encrypted or oversized manifest.hash');
  check(globalThis.crypto?.subtle, 'Verifying manifest.hash requires a secure browser context');
  const lines = utf8
    .decode(await unpack(bytes, member))
    .trimEnd()
    .split(/\r?\n/);
  check(lines.length <= limits.entries, 'Too many manifest.hash records');
  const hashes = new Map();
  for (const line of lines) {
    const match = /^([a-f0-9]{64})  (.+)$/i.exec(line);
    const [path, hash] = match ? [match[2], match[1]] : line.split(':', 2);
    check(
      (match || line === `${path}:${hash}`) && path && /^[a-f0-9]{64}$/i.test(hash) && !hashes.has(path),
      'Invalid or duplicate manifest.hash record',
    );
    hashes.set(path, hash.toLowerCase());
  }
  return hashes;
}

async function verifyHash(hashes, path, raw) {
  check(hashes.has(path), 'Unlisted file in manifest.hash');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', raw));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  check(hashes.get(path) === hex, 'manifest.hash checksum mismatch');
  hashes.delete(path);
}

/** Read a local UVTT v2 File. Return unmodified data and inert media Blobs, never URLs. */
export async function readArchive(file) {
  check(
    file instanceof Blob && typeof file.name === 'string' && /\.(uvtt2z|gvtt)$/i.test(file.name),
    'Expected a .uvtt2z or .gvtt file',
  );
  check(file.size <= limits.file, 'Archive size limit exceeded');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = indexZip(bytes);
  const assets = new Map(),
    documents = new Map(),
    locked = new Set(),
    warnings = [];
  const receipt = entries.find((member) => member.name === 'manifest.hash');
  const hashes = receipt ? await readReceipt(bytes, receipt) : null;
  if (!hashes) warnings.push('No manifest.hash file; ZIP CRCs were checked, but file hashes were not.');
  for (const member of entries) {
    if (member === receipt) continue;
    if (member.encrypted) {
      hashes?.delete(member.name); // No access to ZIP-encrypted bytes; never expose these.
      locked.add(member.name);
      continue;
    }
    const raw = await unpack(bytes, member);
    if (member.directory) continue;
    if (hashes) await verifyHash(hashes, member.name, raw);
    if (/\.enc$/i.test(member.name)) locked.add(member.name);
    else if (member.name.endsWith('.json')) documents.set(member.name, raw);
    else assets.set(member.name, new Blob([raw], { type: mediaType(member.name, raw) }));
  }
  check(!hashes?.size, 'manifest.hash lists nonexistent files');
  if (locked.size) warnings.push(`Skipped ${locked.size} encrypted archive entries.`);
  checkComplexity(documents);
  const manifest = parseDocument(documents, 'manifest.json');
  validateCatalog(manifest);
  const manifestSchema = checkLayer('manifest', manifest);
  schemaWarnings('manifest.json', manifestSchema, warnings);
  const schemaMaps = [];
  const maps = manifest.map_catalog.map((entry) => {
    const references = new Set(); // Do not infer backgrounds from roof or door artwork.
    const geo = parseDocument(documents, entry.path + 'geometry.json', references);
    const entities = parseDocument(documents, entry.path + 'entities.json', references);
    check(
      object(geo.resolution) && object(geo.geometry),
      'Invalid geometry.json resolution or geometry',
    );
    validateLists(geo.geometry, ['walls', 'portals', 'overhead', 'zones']);
    validateLists(entities, ['lights', 'events', 'landing_zones', 'emitters']);
    if ('audio' in entities) {
      check(object(entities.audio), 'Invalid entities audio');
      validateLists(entities.audio, ['zones']);
    }
    const geometrySchema = checkLayer('geometry', geo);
    const entitiesSchema = checkLayer('entities', entities);
    schemaWarnings(entry.path + 'geometry.json', geometrySchema, warnings);
    schemaWarnings(entry.path + 'entities.json', entitiesSchema, warnings);
    schemaMaps.push({ id: entry.id, path: entry.path, geometry: geometrySchema, entities: entitiesSchema });
    const image = mapImage(
      entry,
      assets,
      locked,
      manifest.map_catalog.length === 1,
      warnings,
      references,
    );
    return { entry, geo, entities, image };
  });
  return {
    name: file.name,
    manifest,
    maps,
    assets,
    warnings,
    schema: { snapshots: SNAPSHOTS, manifest: manifestSchema, maps: schemaMaps },
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// An independent ZIP32 fixture writer. Allow individual header fields to lie.
function zip(entries, filename = 'tavern.uvtt2z', comment = '') {
  const parts = [],
    index = [];
  let offset = 0;
  for (const [path, input, options = {}] of entries) {
    const name = Buffer.from(path);
    const raw = Buffer.from(input);
    const { method = 8, flags = 0x800, size = raw.length, crc = crc32(raw), attr = 0 } = options;
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30),
      central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4);
    local.copy(central, 6, 4);
    central.writeUInt32LE(attr, 38);
    central.writeUInt32LE(offset, 42);
    index.push(central, name);
    const descriptor =
      flags & 8 ? Buffer.concat([Buffer.from([80, 75, 7, 8]), local.subarray(14, 26)]) : Buffer.alloc(0);
    if (flags & 8) local.fill(0, 14, 26);
    const localName = Buffer.from(options.localName ?? path);
    parts.push(local, localName, data, descriptor);
    offset += local.length + localName.length + data.length + descriptor.length;
  }
  const directory = Buffer.concat(index),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(Buffer.byteLength(comment), 20);
  return new File([...parts, directory, end, comment], filename);
}

const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const entry = {
  id: 'tavern-1',
  slug: 'tavern',
  name: 'Tavern',
  path: 'maps/tavern/',
  z_index: 0,
  image: { uri: 'assets/tavern.webp' },
};
const manifest = { format_version: '2.0.0', uvtt_version: '2.0.0-rc2', map_catalog: [entry] };
const geo = {
  format_version: '2.0.0',
  resolution: { grid_size: { x: 70, y: 70 } },
  geometry: { walls: [], portals: [] },
};
const entities = {
  format_version: '2.0.0',
  lights: [],
  events: [{ destination: { uri: 'internal://cellar#stairs' } }],
};
function records(catalog = manifest, g = geo, e = entities) {
  return [
    ['manifest.json', JSON.stringify(catalog)],
    ['maps/tavern/geometry.json', JSON.stringify(g), { flags: 8 }],
    ['maps/tavern/entities.json', JSON.stringify(e)],
  ];
}
const image = [entry.image.uri, webp, { method: 0 }];
const read = async (file) => (await import('../module/archive.mjs')).readArchive(file);

test('reads STORE and DEFLATE with data descriptors and keeps original documents, paths, and bytes', async () => {
  const file = zip([['maps/', '', { method: 0 }], ...records(), image], 'My map.GVTT', 'zip comment');
  const result = await read(file);
  assert.equal(result.name, file.name);
  assert.deepEqual(result.manifest, manifest);
  assert.deepEqual(result.maps, [{ entry, geo, entities, image: entry.image.uri }]);
  assert.equal(result.maps[0].entry, result.manifest.map_catalog[0]);
  assert.ok(result.assets instanceof Map);
  const blob = result.assets.get(entry.image.uri);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'image/webp');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), webp);
  assert.ok(Array.isArray(result.warnings));
});

function catalog(...entries) {
  return { ...manifest, map_catalog: entries };
}
const auto = { ...entry, image: undefined };

test('section 8 sample without an image field resolves basemap, not a roof, and skips protected content', async () => {
  const root = {
    ...catalog(auto),
    encryption_handshake: { clearinghouse_url: 'https://invalid.example/' },
  };
  for (const base of ['basemap.webp', 'assets/basemap.webp', 'maps/tavern/basemap.webp']) {
    const result = await read(
      zip([
        ...records(root),
        ['assets/roof.webp', webp],
        [base, webp],
        ['assets/hd.webp.enc', 'opaque'],
      ]),
    );
    assert.equal(result.maps[0].image, base);
    assert.ok(!result.assets.has('assets/hd.webp.enc'));
    assert.match(result.warnings.join(' '), /encrypted/i);
  }
});

test('per-map map.webp beats its preview; catalog order and each full document are retained', async () => {
  const cellar = {
    ...auto,
    id: 'cellar',
    name: 'Cellar',
    slug: 'cellar',
    path: 'maps/cellar/',
    z_index: -1,
  };
  const result = await read(
    zip([
      ...records(catalog(cellar, auto)),
      ['preview.webp', webp],
      ['maps/tavern/map.webp', webp],
      ['maps/tavern/basemap.webp', webp],
      ['assets/cellar.webp', webp],
      ['maps/cellar/geometry.json', JSON.stringify(geo)],
      ['maps/cellar/entities.json', '{}'],
    ]),
  );
  assert.deepEqual(
    result.maps.map((m) => m.image),
    ['assets/cellar.webp', 'maps/tavern/map.webp'],
  );
  assert.deepEqual(result.maps[0].entities, {});
});

test('requires a unique image; never silently replaces a missing explicit image', async () => {
  const plain = records(catalog(auto));
  assert.equal(
    (await read(zip([...plain, ['assets/only.webp', webp]]))).maps[0].image,
    'assets/only.webp',
  );
  await assert.rejects(
    read(zip([...plain, ['assets/a.webp', webp], ['assets/b.webp', webp]])),
    /ambiguous/i,
  );
  await assert.rejects(read(zip([...records(), ['assets/other.webp', webp]])), /missing/i);
  await assert.rejects(read(zip([...plain, ['preview.webp', webp]])), /missing/i);
});

test('encrypted image references and ZIP encryption require an accessible fallback', async () => {
  for (const protectedImage of [
    ['assets/hd.webp.enc', 'opaque'],
    ['assets/hd.webp', 'opaque', { flags: 1, method: 0 }],
  ]) {
    const locked = [
      ...records(catalog({ ...entry, image: { uri: protectedImage[0] } })),
      protectedImage,
    ];
    await assert.rejects(read(zip([...locked, ['assets/roof.webp', webp]])), /encrypted/i);
    const result = await read(zip([...locked, ['assets/basemap.webp', webp]]));
    assert.equal(result.maps[0].image, 'assets/basemap.webp');
    assert.equal(result.assets.size, 1);
    assert.match(result.warnings.join(' '), /encrypted/i);
  }
});

const good = [...records(), image];
test('limits archive size and entry counts before extraction; rejects truncation and wrong extensions', async () => {
  await assert.rejects(read(zip(good, 'map.zip')), /uvtt2z/i);
  await assert.rejects(read(new File([zip(good).slice(0, -1)], 'bad.gvtt')), /ZIP/);
  await assert.rejects(
    read(zip(Array.from({ length: 2049 }, (_, i) => [`${i}.json`, '', { method: 0 }]))),
    /entry count/i,
  );
  const huge = new File([], 'huge.gvtt');
  Object.defineProperty(huge, 'size', { value: 1024 ** 3 });
  await assert.rejects(read(huge), /size limit/i);
});

test('checks data lengths, CRC and real inflated bytes, including unused members', async () => {
  for (const [options, error] of [
    [{ crc: 42 }, /CRC/],
    [{ size: 1 }, /size/],
    [{ size: 9 * 1024 ** 2 }, /limit/],
    [{ method: 0, size: 1 }, /size/],
    [{ method: 12 }, /compression/],
    [{ localName: 'evil.json' }, /filename/],
    [{ attr: 0xa1ff0000 }, /file type/],
  ]) {
    await assert.rejects(read(zip([...good, ['more.json', ' '.repeat(100000), options]])), error);
  }
  await assert.rejects(
    read(zip([...good, ...['a', 'b', 'c'].map((p) => [p + '.webp', webp, { size: 90 * 1024 ** 2 }])])),
    /output size limit/,
  );
});

test('checks every ZIP path, including ignored files and case aliases', async () => {
  for (const name of [
    '../x.json',
    'X:/foo.json',
    '/x.json',
    'a\\b.json',
    'a//b.json',
    'a/./b.json',
    'foo\0.json',
    'a/%2e%2e/b.json',
    'https://evil.invalid/x.json',
    'foo./b.json',
    'manifest.json',
    'ASSETS/TAVERN.WEBP',
    'assets/tavern.webp/x.json',
  ]) {
    await assert.rejects(read(zip([...good, [name, '{}']])), /unsafe|duplicate|conflict/i, name);
  }
});

test('only returns recognized media matching its extension, with concrete MIME types', async () => {
  const media = [
    ['a.png', [137, 80, 78, 71, 13, 10, 26, 10], 'image/png'],
    ['b.JPEG', [255, 216, 255, 224], 'image/jpeg'],
    ['c.ogg', 'OggS\0', 'audio/ogg'],
    ['d.wav', 'RIFF....WAVE', 'audio/wav'],
    ['e.webm', [26, 69, 223, 163], 'audio/webm'],
  ];
  const { assets } = await read(zip([...good, ...media.map(([name, raw]) => ['assets/' + name, raw])]));
  for (const [name, , type] of media) assert.equal(assets.get('assets/' + name).type, type);
  for (const name of [
    'a.html',
    'a.js',
    'a.svg',
    'fake.webp',
    'fake.ogg',
    'fake.jpg',
    'fake.wav',
    'fake.png',
    'fake.webm',
  ]) {
    await assert.rejects(
      read(zip([...good, ['assets/' + name, '<svg onload="alert()"/>']])),
      /type|media|signature/i,
    );
  }
  await assert.rejects(
    read(zip([...records(catalog({ ...entry, image: { uri: 'a.wav' } })), ['a.wav', 'RIFF....WAVE']])),
    /image/i,
  );
});

test('version, catalog shape, paths and local asset references are validated, not fetched', async () => {
  for (const invalid of [
    { ...manifest, format_version: '20.0' },
    { ...manifest, uvtt_version: '1.0' },
    { map_catalog: [entry] },
    { ...manifest, map_catalog: {} },
    catalog(),
    catalog(null),
    catalog(entry, entry),
    catalog({ ...entry, id: 23 }),
    catalog({ ...entry, name: [] }),
    catalog({ ...entry, z_index: '0' }),
    catalog({ ...entry, path: '../maps/tavern/' }),
    catalog({ ...entry, image: 'assets/tavern.webp' }),
    catalog({ ...entry, image: { uri: 'https://evil.invalid/file.webp' } }),
  ]) {
    await assert.rejects(read(zip([...records(invalid), image])), /UVTT:/);
  }
  for (const invalid of [
    { format_version: '3.0.0' },
    [],
    null,
    { lights: 'bad' },
    { audio: { music: { uri: 'javascript:alert()' } } },
    { audio: { zones: [{ audio_uri: '../a.ogg' }] } },
    JSON.parse('{"__proto__":{"infected":true}}'),
  ]) {
    await assert.rejects(read(zip([...records(manifest, geo, invalid), image])), /UVTT:/);
  }
  for (const invalid of [
    {},
    { ...geo, resolution: null },
    { ...geo, geometry: { walls: 'bad' } },
    { ...geo, format_version: '1.0' },
  ]) {
    await assert.rejects(read(zip([...records(manifest, invalid), image])), /UVTT:/);
  }
  await assert.rejects(read(zip([...good.slice(0, 2), image])), /entities.json/);
  await assert.rejects(read(zip([['manifest.json', '{'], image])), /manifest.json/);
});

test('verifies optional manifest.hash receipts before parsing JSON in both upstream encodings', async () => {
  const hashes = good.map(([path, data]) => [path, createHash('sha256').update(data).digest('hex')]);
  for (const lines of [hashes.map(([p, h]) => `${p}:${h}`), hashes.map(([p, h]) => `${h}  ${p}`)]) {
    const withReceipt = (list) => read(zip([...good, ['manifest.hash', list.join('\n') + '\n']]));
    assert.deepEqual(
      (await withReceipt(lines)).warnings.filter((warning) => !warning.startsWith('UVTT schema ')),
      [],
    );
    await assert.rejects(withReceipt(lines.slice(1)), /manifest.hash/);
    await assert.rejects(withReceipt([...lines, lines[0]]), /manifest.hash/);
    await assert.rejects(withReceipt([...lines, 'bad']), /manifest.hash/);
    await assert.rejects(
      read(zip([['manifest.json', '{'], ...good.slice(1), ['manifest.hash', lines.join('\n')]])),
      /checksum/i,
    );
  }
});

test('never guesses a known roof or overlay is the background', async () => {
  const roof = { image: { uri: 'assets/roof.webp' } };
  const mapped = { ...geo, geometry: { ...geo.geometry, overhead: [roof] } };
  const pack = [...records(catalog(auto), mapped), [roof.image.uri, webp]];
  await assert.rejects(read(zip(pack)), /missing/i);
  const result = await read(zip([...pack, ['assets/plain.webp', webp]]));
  assert.equal(result.maps[0].image, 'assets/plain.webp');
});

test('uses a clear fallback when only the suffixed encrypted form of the image exists', async () => {
  const pack = [...records(), [entry.image.uri + '.enc', 'opaque'], ['basemap.webp', webp]];
  assert.equal((await read(zip(pack))).maps[0].image, 'basemap.webp');
});

test('bounds JSON nesting, rejects extensionless assets and verifies descriptor CRCs', async () => {
  const deep = '{"foo":' + '['.repeat(100) + '0' + ']'.repeat(100) + '}';
  await assert.rejects(read(zip([...good.slice(0, 2), [good[2][0], deep], image])), /nesting/i);
  await assert.rejects(read(zip([...good, ['webp', webp]])), /type/);
  const data = Buffer.from(await zip(good).arrayBuffer());
  const at = data.indexOf(Buffer.from([80, 75, 7, 8]));
  assert.notEqual(at, -1);
  data[at + 4] ^= 1;
  await assert.rejects(read(new File([data], 'bad.gvtt')), /descriptor/);
});

test('limits structural complexity of JSON without treating quoted punctuation as nesting', async () => {
  const metadata = '['.repeat(81) + '\"' + '\\'.repeat(4) + '}'.repeat(90);
  assert.equal(
    (await read(zip([...records({ ...manifest, metadata }), image]))).manifest.metadata,
    metadata,
  );
  const excessive = '{"notes":[' + '0,'.repeat(1000000) + '0]}';
  await assert.rejects(read(zip([...good.slice(0, 2), [good[2][0], excessive], image])), /complexity/);
});

const upstream = (rev, name) =>
  readFileSync(new URL(`./fixtures/upstream/${rev}/sample-${name}.json`, import.meta.url));
const demo = (name) => readFileSync(new URL(`./fixtures/demo/${name}.json`, import.meta.url));
const layerResult = (check, snapshot) => check.results.find((result) => result.snapshot === snapshot);

test('records both published schema snapshots and accepts documents valid under either', async () => {
  const sampleManifest = JSON.parse(upstream('v2.0.0', 'manifest'));
  const path = sampleManifest.map_catalog[0].path;
  const pack = (geometry) =>
    zip([
      ['manifest.json', JSON.stringify(sampleManifest)],
      [`${path}geometry.json`, geometry],
      [`${path}entities.json`, upstream('v2.0.0', 'entities')],
      ['assets/basemap.webp', webp],
    ]);
  for (const geometry of [upstream('v2.0.0', 'geometry'), upstream('master', 'geometry')]) {
    const result = await read(pack(geometry));
    assert.deepEqual(
      result.schema.snapshots.map((snapshot) => [snapshot.id, snapshot.version, snapshot.ref]),
      [
        ['v2.0.0', '2.0.0', 'v2.0.0'],
        ['master', '2.0.0-rc2', 'master'],
      ],
    );
    assert.deepEqual(result.schema.manifest.passed, ['v2.0.0']);
    assert.equal(layerResult(result.schema.manifest, 'master').status, 'unusable');
    assert.deepEqual(result.schema.maps[0].geometry.passed, ['v2.0.0']);
    assert.deepEqual(
      layerResult(result.schema.maps[0].geometry, 'master').errors.map((e) => `${e.path}: ${e.message}`),
      [
        "geometry.portals.0: 'path' is a required property",
        "geometry.portals.0: Additional properties are not allowed ('line' was unexpected)",
      ],
    );
    assert.deepEqual(result.schema.maps[0].entities.passed, ['v2.0.0', 'master']);
    const text = result.warnings.join('\n');
    assert.match(
      text,
      /UVTT schema maps\/upper_labyrinth\/geometry\.json: accepted by v2\.0\.0 only; 2\.0\.0-rc2: geometry\.portals\.0: 'path' is a required property/,
    );
    assert.doesNotMatch(text, /UVTT schema manifest\.json/);
    assert.doesNotMatch(text, /UVTT schema maps\/upper_labyrinth\/entities\.json/);
    assert.equal(result.maps[0].image, 'assets/basemap.webp');
  }
});

test('warns about upstream document defects instead of blocking the import', async () => {
  const sampleManifest = JSON.parse(upstream('v2.0.0', 'manifest'));
  delete sampleManifest.author;
  delete sampleManifest.license;
  const path = sampleManifest.map_catalog[0].path;
  const result = await read(
    zip([
      ['manifest.json', JSON.stringify(sampleManifest)],
      [`${path}geometry.json`, demo('willowcross-cellar-geometry')],
      [`${path}entities.json`, demo('ravine-entities')],
      ['assets/basemap.webp', webp],
    ]),
  );
  const text = result.warnings.join('\n');
  assert.match(
    text,
    /UVTT schema manifest\.json: no published version accepts it \(v2\.0\.0: 'author' is a required property; 'license' is a required property\)/,
  );
  assert.match(
    text,
    /UVTT schema maps\/upper_labyrinth\/geometry\.json: accepted by 2\.0\.0-rc2 only; v2\.0\.0: geometry\.portals\.0: 'line' is a required property/,
  );
  assert.match(text, /UVTT schema maps\/upper_labyrinth\/entities\.json: no published version accepts it/);
  assert.deepEqual(result.schema.maps[0].entities.passed, []);
  assert.equal(result.schema.maps[0].entities.results[0].errors[0].path, 'landing_zones.0');
  assert.equal(result.maps.length, 1);
  assert.equal(result.maps[0].image, 'assets/basemap.webp');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import {
  auditMapLayer,
  calculateSHA256,
  flattenBezier,
  hashLedger,
  simplifyCollinearPath,
  verifyHash,
} from '../module/reference/uvtt2-reference.mjs';
import { convertGeometry } from '../module/geometry.mjs';
import { readArchive } from '../module/archive.mjs';

// Store-only ZIP writer: these fixtures only need to exercise the map-layer audit.
function zipStore(files, filename = 'audit.uvtt2z') {
  const parts = [],
    index = [];
  let offset = 0;
  for (const [path, input] of files) {
    const name = Buffer.from(path),
      raw = Buffer.from(input);
    const local = Buffer.alloc(30),
      central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(raw.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    local.copy(central, 6, 4);
    central.writeUInt32LE(offset, 42);
    index.push(central, name);
    parts.push(local, name, raw);
    offset += 30 + name.length + raw.length;
  }
  const directory = Buffer.concat(index),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new File([...parts, directory, end], filename);
}

const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const entry = { id: 'hall', slug: 'hall', name: 'Hall', path: 'maps/hall/', z_index: 0, image: { uri: 'assets/hall.webp' } };
const manifest = { format_version: '2.0.0', uvtt_version: '2.0.0-rc2', map_catalog: [entry] };
const geo = { format_version: '2.0.0', resolution: { grid_size: { x: 70, y: 70 } }, geometry: { walls: [], portals: [] } };
const entities = { format_version: '2.0.0', lights: [], landing_zones: [], emitters: [], audio: { zones: [] } };
const pack = (g = geo, e = entities) =>
  zipStore([
    ['manifest.json', JSON.stringify(manifest)],
    ['maps/hall/geometry.json', JSON.stringify(g)],
    ['maps/hall/entities.json', JSON.stringify(e)],
    [entry.image.uri, webp],
  ]);
const auditError = async (g, e, pattern) =>
  assert.rejects(readArchive(pack(g, e)), (error) => pattern.test(error.message) && /^UVTT: /.test(error.message));

test('vendored flattening is the reference cubic at ten fixed subdivisions', () => {
  const points = flattenBezier({ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 0 });
  assert.equal(points.length, 11);
  assert.deepEqual(points[0], { x: 0, y: 0 });
  assert.deepEqual(points[10], { x: 4, y: 0 });
  assert.deepEqual(points[5], { x: 2, y: 3 });
  assert.equal(flattenBezier({ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 0 }, 2).length, 3);
});

test('vendored collinear simplification keeps corners and drops points on a straight run', () => {
  const straight = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ];
  assert.deepEqual(simplifyCollinearPath(straight), [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
  ]);
  const corner = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ];
  assert.deepEqual(simplifyCollinearPath(corner), corner);
});

test('vendored receipt hashing matches SHA-256 and both ledger encodings', async () => {
  const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.equal(await calculateSHA256(new TextEncoder().encode('abc')), digest);
  const spaced = hashLedger(`${digest}  manifest.json\n`);
  assert.deepEqual([...spaced], [['manifest.json', digest]]);
  assert.deepEqual([...hashLedger(`manifest.json:${digest}\n`)], [['manifest.json', digest]]);
  assert.throws(() => hashLedger('bad'), /Invalid or duplicate/);
  assert.throws(() => hashLedger(`${digest}  a\n${digest}  a`), /Invalid or duplicate/);

  const ab = new TextEncoder().encode('abc');
  const exact = await calculateSHA256(ab);
  const registry = hashLedger(`manifest.json:${exact}\n`);
  await verifyHash(registry, 'manifest.json', ab);
  await assert.rejects(verifyHash(registry, 'other.json', ab), /Unlisted/);
  await assert.rejects(verifyHash(registry, 'manifest.json', new TextEncoder().encode('abd')), /checksum/);
});

test('vendored map-layer audit enforces the four reference rules and allows zero defaults', () => {
  const wall = (height) => ({ format_version: '2.0.0', geometry: { walls: [{ id: 'w', height }], portals: [] } });
  assert.throws(() => auditMapLayer(wall({ bottom: 5, top: 1 }), entities), /Verticality Conflict/);
  assert.doesNotThrow(() => auditMapLayer(wall({ bottom: 1, top: 5 }), entities));
  assert.doesNotThrow(() => auditMapLayer(wall(undefined), entities));
  assert.throws(
    () => auditMapLayer(geo, { landing_zones: [{ id: 'a', is_default: true }, { id: 'b', is_default: true }] }),
    /Topology Collision/,
  );
  assert.doesNotThrow(() => auditMapLayer(geo, { landing_zones: [{ id: 'a', is_default: false }] }));
  assert.throws(
    () => auditMapLayer(geo, { emitters: [{ id: 'snow', is_global: false, bounds: { shape: 'polygon', points: [] } }] }),
    /Physics Engine Fault/,
  );
  assert.doesNotThrow(() => auditMapLayer(geo, { emitters: [{ id: 'snow', is_global: true }] }));
  assert.throws(() => auditMapLayer(geo, { audio: { zones: [{ id: 'drip', fade_radius: 0 }] } }), /Acoustic Decay Range/);
  assert.doesNotThrow(() => auditMapLayer(geo, { audio: { zones: [{ id: 'drip', fade_radius: 1.5 }] } }));
});

test('readArchive rejects maps that fail the reference audit and names the rule', async () => {
  await readArchive(pack());
  await auditError(
    { ...geo, geometry: { walls: [{ id: 'step', height: { bottom: 9, top: 2 } }], portals: [] } },
    entities,
    /UVTT: Verticality Conflict on wall 'step'/,
  );
  await auditError(
    geo,
    { ...entities, landing_zones: [{ id: 'a', is_default: true }, { id: 'b', is_default: true }] },
    /UVTT: Topology Collision: Multiple default starting landing zones detected \(2\)/,
  );
  await auditError(
    geo,
    { ...entities, emitters: [{ id: 'local', is_global: false, bounds: { shape: 'polygon', points: [] } }] },
    /UVTT: Physics Engine Fault: Localized weather emitter 'local'/,
  );
  await auditError(
    geo,
    { ...entities, audio: { zones: [{ id: 'drip', fade_radius: 0 }] } },
    /UVTT: Acoustic Decay Range Violation on sound zone 'drip'/,
  );
});

test('geometry uses the reference ten-step subdivision for curves', () => {
  let i = 0;
  const ctx = {
    id: () => String(++i).padStart(16, 'a'),
    level: 'l',
    base: 0,
    top: 10,
    point: ({ x, y }) => [Math.round(x * 100 + 10), Math.round(y * 100 + 50)],
    asset: () => null,
    warn: () => {},
  };
  const arch = { type: 'bezier', cp1: { x: 0, y: 4 }, cp2: { x: 4, y: 4 }, to: { x: 4, y: 0 } };
  const { walls } = convertGeometry(
    { portals: [{ id: 'curve', type: 'door', path: [{ type: 'move', x: 0, y: 0 }, arch] }] },
    ctx,
  );
  assert.equal(walls.length, 10);
  for (let w = 1; w < walls.length; w++) assert.deepEqual(walls[w].c.slice(0, 2), walls[w - 1].c.slice(2));
});

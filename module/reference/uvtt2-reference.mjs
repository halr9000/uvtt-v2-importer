// UVTT v2 reference parser — vendored, type-stripped ESM adaptation (no build step).
//
// Upstream: TheGeolama/uvtt-v2-specification reference-parsers/typescript/uvtt2-parser.ts
//   master (2.0.0-rc2) 1ac5b6b9fa56475208b3308cf8e58913ececd236
//   tag v2.0.0         d03fb1cfeb81a6e28f8799280036c67102fd671c (GeometryMath.flattenBezier,
//                      CryptographicPipeline.calculateSHA256)
// License: Apache-2.0 (see LICENSE-APACHE in this directory). The upstream file also
//   points at the CC0 1.0 public-domain schemas; no schema text is vendored here.
//
// What is adapted and why (see README.md for the full divergence table):
//   - TypeScript interfaces and type aliases are dropped; runtime code is kept.
//   - `crypto` is `globalThis.crypto` so the same file runs in Foundry's browser ESM
//     and in Node's test runner.
//   - `verifyHashes` is split into `hashLedger` + `verifyHash` and called per member
//     while the archive is unpacked, because the importer streams members under its
//     memory limits instead of holding a whole file map. `hashLedger` also accepts the
//     upstream generator's `path:digest` receipt lines and rejects malformed records,
//     which the reference reader silently skips.
//   - `auditMapLayer` skips items whose optional `height` is absent (advisory schema
//     validation reports those) and treats absent collections as empty, matching Go.

/** Reject a record the reference parsers would never emit, instead of skipping it. */
const LEDGER_LINE = /^([a-f0-9]{64}) {2}(.+)$/i;
const COLON_LINE = /^([^:]+):([a-f0-9]{64})$/i;

/** Hex encoding of a digest buffer (upstream `bufferToHex`). */
export function bufferToHex(buffer) {
  const view = new Uint8Array(buffer);
  return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 hex digest of raw bytes (upstream `calculateSHA256`). */
export async function calculateSHA256(data) {
  return bufferToHex(await globalThis.crypto.subtle.digest('SHA-256', data));
}

/**
 * Reads `manifest.hash` into a path -> digest registry.
 * Upstream reads `checksum  path` lines only; this keeps that form and the
 * `path:digest` form written by the upstream Python archive generator.
 */
export function hashLedger(text) {
  const registry = new Map();
  for (const line of String(text).trimEnd().split(/\r?\n/)) {
    if (!line) continue;
    const spaced = LEDGER_LINE.exec(line);
    const colon = spaced ? null : COLON_LINE.exec(line);
    if (!spaced && !colon) throw new Error('Invalid or duplicate manifest.hash record');
    const [path, digest] = spaced ? [spaced[2], spaced[1]] : [colon[1], colon[2]];
    if (!path || registry.has(path)) throw new Error('Invalid or duplicate manifest.hash record');
    registry.set(path, digest.toLowerCase());
  }
  return registry;
}

/**
 * Verifies one unpacked member against the registry, then forgets it so the caller
 * can reject receipts that list files the archive does not contain.
 * Upstream `verifyHashes` walks a whole file map with the same lookup and digest rules.
 */
export async function verifyHash(registry, path, raw) {
  if (!registry.has(path)) throw new Error('Unlisted file in manifest.hash');
  if (registry.get(path) !== (await calculateSHA256(raw)))
    throw new Error('manifest.hash checksum mismatch');
}

/**
 * Reference cubic Bézier flattening: fixed subdivision count, not adaptive.
 * Upstream `GeometryMath.flattenBezier` (tag v2.0.0); `Uvtt2Parser.flattenSvgPath`
 * (master) uses the same cubic equation with `steps = 10`. Returns `subdivisions + 1`
 * points, including both endpoints.
 */
export function flattenBezier(p0, cp1, cp2, p3, subdivisions = 10) {
  const points = [];
  for (let i = 0; i <= subdivisions; i++) {
    const t = i / subdivisions;
    const mt = 1 - t;
    const mt3 = mt * mt * mt;
    const mt2t = 3 * mt * mt * t;
    const mtt2 = 3 * mt * t * t;
    const t3 = t * t * t;
    points.push({
      x: mt3 * p0.x + mt2t * cp1.x + mtt2 * cp2.x + t3 * p3.x,
      y: mt3 * p0.y + mt2t * cp1.y + mtt2 * cp2.y + t3 * p3.y,
    });
  }
  return points;
}

/**
 * Reference collinear simplification: drops intermediate points whose triangle area
 * with its neighbours is within `epsilon`. Upstream `Uvtt2Parser.simplifyCollinearPath`
 * (master; the tagged GeometryMath helper computes the same area but is not used here).
 */
export function simplifyCollinearPath(points, epsilon = 1e-5) {
  if (points.length <= 2) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p1 = result[result.length - 1];
    const p2 = points[i];
    const p3 = points[i + 1];
    const area = p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y);
    if (Math.abs(area) > epsilon) result.push(p2);
  }
  result.push(points[points.length - 1]);
  return result;
}

/**
 * Reference map-layer structural audit (`Uvtt2Parser.auditMapLayer`, master; the Go
 * `IngestEngine.AuditMapLayer` enforces the same four rules):
 *   1. wall height bounds are ordered
 *   2. at most one default landing zone (zero is permitted)
 *   3. localized weather emitters declare polygon bounds
 *   4. acoustic zones declare a positive fade_radius
 */
export function auditMapLayer(geometry, entities) {
  for (const wall of geometry?.geometry?.walls || []) {
    if (!wall?.height) continue;
    if (wall.height.bottom > wall.height.top) {
      throw new Error(
        `Verticality Conflict on wall '${wall.id}': Bottom Z (${wall.height.bottom}) exceeds Top boundary (${wall.height.top}).`,
      );
    }
  }
  if (!entities) return;
  const defaultSpawns = (entities.landing_zones || []).filter((lz) => lz?.is_default);
  if (defaultSpawns.length > 1) {
    throw new Error(
      `Topology Collision: Multiple default starting landing zones detected (${defaultSpawns.length}).`,
    );
  }
  for (const emitter of entities.emitters || []) {
    if (!emitter?.is_global) {
      if (!emitter?.bounds || !emitter.bounds.points || emitter.bounds.points.length === 0) {
        throw new Error(
          `Physics Engine Fault: Localized weather emitter '${emitter?.id}' must define explicit coordinate bounds.`,
        );
      }
    }
  }
  if (entities.audio && entities.audio.zones) {
    for (const zone of entities.audio.zones) {
      if (!(zone?.fade_radius > 0)) {
        throw new Error(
          `Acoustic Decay Range Violation on sound zone '${zone?.id}': fade_radius must be positive and non-zero.`,
        );
      }
    }
  }
}

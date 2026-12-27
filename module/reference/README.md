# Vendored UVTT v2 reference parser

`uvtt2-reference.mjs` is a browser-ESM adaptation of the upstream TypeScript reference parser. It is
vendored with no build step: TypeScript interfaces and type aliases are dropped, runtime code is kept.

| | |
| --- | --- |
| Upstream | `TheGeolama/uvtt-v2-specification` |
| Source files | `reference-parsers/typescript/uvtt2-parser.ts` (master, `1ac5b6b9fa56475208b3308cf8e58913ececd236`, 2.0.0-rc2) and the same path at tag `v2.0.0` (`d03fb1cfeb81a6e28f8799280036c67102fd671c`) |
| License | Apache-2.0 (`LICENSE-APACHE` in this directory) |
| Go cross-check | `reference-parsers/go/uvtt2_parser.go` master - same map-layer audit rules |

## Adopted from the reference

- **Cubic Bézier flattening** - `flattenBezier` (upstream `GeometryMath.flattenBezier`; the master
  `Uvtt2Parser.flattenSvgPath` uses the same cubic equation with `steps = 10`, the fixed subdivision
  the spec states in section 7.2.1).
- **Collinear simplification** - `simplifyCollinearPath` (upstream `Uvtt2Parser.simplifyCollinearPath`).
- **Archive receipt hashing** - `calculateSHA256` / `bufferToHex` / `hashLedger` / `verifyHash`
  (upstream `CryptographicPipeline.calculateSHA256` and `Uvtt2Parser.verifyHashes`).
- **Map-layer audit** - `auditMapLayer` (upstream `Uvtt2Parser.auditMapLayer` and Go
  `IngestEngine.AuditMapLayer`): wall height ordering, at most one default landing zone, localized
  weather emitters declare polygon bounds, acoustic zones declare a positive `fade_radius`.

## Still in-house

The reference parsers do not define these behaviours, so the importer keeps them:

- ZIP32 indexing, decompression, CRC and size limits (Go uses `archive/zip`; the TypeScript parser
  receives an already-unpacked file map). Foundry has no Node built-ins.
- JSON safety checks (complexity, nesting, nonfinite numbers, unsafe keys, local-only paths),
  media signature sniffing, map image discovery, catalog/list/version checks.
- Foundry translation in `translate.mjs`.
- Ledger streaming: members are verified as they are unpacked instead of buffering a whole file map.

## Divergences from the upstream defaults

These are deliberate and covered by `tests/reference.test.mjs` and `tests/archive.test.mjs`:

- **Receipt coverage** - upstream `verifyHashes` skips `manifest.json` and ignores ledger records
  for files the archive does not contain. The importer verifies `manifest.json` as well (the tag
  v2.0.0 Go parser does too) and rejects receipts that list nonexistent files. `hashLedger` also
  accepts the upstream Python generator's `path:digest` lines, rejects malformed or duplicate
  records, and ignores empty lines.
- **Folded cubic paths** - the reference collinear simplification removes every interior point of a
  curve that doubles back along a line, collapsing the fold. `module/geometry.mjs` only applies it
  when the flattened walk equals the straight chord, so reversals stay subdivided.
- **Container strictness not adopted** - the Go `IngestPackage`/`AuditMapLayer` rules that require
  `manifest.hash`, a per-layer `basemap.webp` and an exact `"2.0.0"` version would reject all three
  published demo archives and RC2 documents, and the TypeScript parser's root-level single-map mode
  contradicts the importer's catalog requirement. The importer keeps its advisory schema warnings and
  image discovery.
- **Localized emitter bounds** - the reference audit requires `bounds.points` (polygon). The
  entities schemas also allow `shape: circle`, which the audit rejects; the spec prose (section 5.5)
  describes weather zones as polygons.
- **Not vendored** - AES-GCM decryption and key derivation (the importer has no key source and skips
  encrypted entries with a warning), acoustic falloff math and segment normals (no renderer here).

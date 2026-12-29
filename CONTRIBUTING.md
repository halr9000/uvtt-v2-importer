# Contributing

## Specification target

The importer targets the published [UVTT v2 RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html) and supports catalogue-based archives from the earlier v2.0.0 tag. Foundry v14 is the runtime target.

The two schema snapshots describe different formats. For example, RC2 uses portal `path` vectors, while v2.0.0 uses `line.p1` and `line.p2`. The importer accepts both. RC2 is the conformance target; the older snapshot supplies compatibility tests.

| Snapshot | Role | Commit | Schemas | Vendored suites |
| --- | --- | --- | --- | --- |
| `2.0.0-rc2` (published master) | Conformance target | `1ac5b6b9fa56475208b3308cf8e58913ececd236` | `schemas/master/` | `tests/upstream/rc2/` |
| `v2.0.0` (tag) | Compatibility | `d03fb1cfeb81a6e28f8799280036c67102fd671c` | `schemas/v2.0.0/` | `tests/upstream/v2.0.0/` |

`schemas/snapshots.json` pins the upstream commits. The schema copies, reference fixtures and upstream test suites are vendored so the checks can run offline. CI neither fetches upstream code nor writes to upstream repositories.

## Test and build

Prerequisites: Node 24, Python 3 (available as `python3`), and Go for the upstream validator. A local run without Go reports a skipped Go check; CI includes Go.

Run all five gates with:

```bash
node tools/ci-gates.mjs
```

Each gate must pass before publication. The same checks run on pushes, pull requests and release tags. The release job repeats them on the tagged tree.

| Gate | Local command | Coverage |
| --- | --- | --- |
| Importer tests | `node --test tests/*.test.mjs` | Archive parsing, path safety, document translation, schema diagnostics, release metadata and CI behavior |
| Published schemas | `node tools/validate-schemas.mjs` | Validates the sample archive layers against both pinned schema versions; verifies the bundled schema copies |
| Conformance | `node tests/conformance.mjs` | Upstream Python suites and Go validators, plus functional importer checks |
| Release package | `node tools/package.mjs --out dist/uvtt-v2-importer.zip` | Version and URLs, reproducible ZIP, byte-for-byte match against the committed module tree |
| Prose | `node tools/prose-gate.mjs` | User-facing copy in README, docs and CONTRIBUTING |

Sample archives live in `tests/fixtures/conformance/`. Each snapshot has a campaign and peer archive. The functional checks cover multi-level scenes, both portal geometry forms, landing zones, cross-archive and internal travel, missing targets, unsafe URI paths, corrupted receipts and missing catalogues.

For a tagged release, `node tools/ci-gates.mjs --release <tag>` also verifies that the tag identifies HEAD and the ZIP matches that tree. A failure exits nonzero and prevents publishing.

### Test result classifications

The conformance runner prints one row per check and version:

| Status | Meaning |
| --- | --- |
| PASS | Check passed |
| KNOWN | Reproduces a documented upstream incompatibility or importer limitation |
| N/A | Outside the scope of an unencrypted map importer |
| SKIP | Optional local prerequisite unavailable |
| FAIL | Unexpected result; blocks release |

### Recorded compatibility cases

These expectations are part of the test contract; a different failure is not automatically accepted.

- **Portal geometry:** The RC2 Python suite rejects the earlier `line` object. The importer reads `line` and `path`.
- **Archive layout:** The old Go validator expects `geometry.json` and `entities.json` at the archive root. Fixtures and current exports use a map catalogue. The importer requires a catalogue.
- **Integrity receipts:** The reference uses text `path:sha256` lines. The RC2 Go validator expects `sha256  path` lines and the asset-template validators expect JSON. The importer verifies every member against a supplied receipt and accepts both text encodings.
- **Manifest schema:** The published RC2 manifest schema declares the entities schema. Manifests are checked against the v2.0.0 manifest schema; geometry and entities are checked against both snapshots.
- **Platform and DRM:** Renderer memory-purge tests, encrypted-container decryption, clearinghouse authentication and standalone asset packs are out of scope. Encrypted members are skipped with warnings.

Review the [feature reference](docs/features.md) before documenting additional support. Runtime limitations should be described there; avoid repeating implementation details in the README.

### Import limits

The archive reader bounds ZIP entries at 2,048, maps at 128, each member at 96 MiB and JSON at 8 MiB per member / 24 MiB total. A floor may contain up to 25,000 wall segments. Floor spacing accepts 1–1,000. Matching levels cannot occupy the same elevation. Media and batch limits are listed in the README.

## Cutting a release

1. Bump `version` in `module/module.json` and set `download` to the versioned ZIP URL. Keep `manifest` at `releases/latest/download/module.json` for updates.
2. Commit the changes and run `node tools/ci-gates.mjs`. Keep demo links pinned to the release containing those archives.
3. Tag and push: `git tag -a v<version> -m "..."` followed by `git push origin <tag>`. Use a channel suffix for a GitHub-only prerelease.
4. CI checks the tag, packages the module and generates release-specific installation instructions with `node tools/release-notes.mjs <tag>`. GitHub adds the change summary to those instructions.
5. After GitHub publishes a numeric release, CI verifies the public assets, performs a dry run against the Foundry Package Release API, and publishes the version. Keep the token in the repository Actions secret `FOUNDRY_RELEASE_TOKEN`. Retry a failed Foundry job without moving the tag.

Demo archives are generated locally by `tools/demo.py` from gitignored `data/` sources. Attach updated maps with `gh release upload <tag> <file.uvtt2z>` and update their README links.

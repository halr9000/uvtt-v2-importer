# Upstream conformance scripts

Copied verbatim from [TheGeolama/uvtt-v2-specification](https://github.com/TheGeolama/uvtt-v2-specification)
(Apache-2.0 / MIT; the repository's Apache-2.0 text is vendored at
`module/reference/LICENSE-APACHE`). Only the files used by `tests/conformance.mjs`
are copied; nothing is edited.

| Path | Upstream snapshot |
| --- | --- |
| `v2.0.0/` | tag `v2.0.0`, commit `d03fb1cfeb81a6e28f8799280036c67102fd671c` |
| `rc2/` | `master`, commit `1ac5b6b9fa56475208b3308cf8e58913ececd236` (2.0.0-rc2) |
| `testing-conformance-guide.md` | `master` (identical in both snapshots) |

Per snapshot:

- `master-test-suite.py` — archive structural gates: `manifest.hash` integrity,
  `format_version`/`uvtt_version`, map files, wall path and height checks,
  landing-zone single-default rule, acoustic zone ranges. `rc2` additionally
  requires portal `path` arrays (rejects v2.0.0 `line`), semantic `zones` and
  `muffling_factor` when `muffled_by_geometry` is true.
- `validate_conformance.go` — Go validator, built and run by the gate runner when
  `go` is installed.
- `validate_assets.py`, `validate_assets_v2.py` — asset-signature reference
  templates (identical in both snapshots).

`webgpu-purge-test.ts` and `verify-signed-archive.js` are not run: the first
asserts a VTT client's WebGPU scrub, the second requires `adm-zip` and the DRM
publisher pipeline. Both gates are listed as out of scope in the gate table.

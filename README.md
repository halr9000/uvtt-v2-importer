# UVTT v2 Importer

Import [UVTT v2](https://universalvtt.org/) archives into **Foundry VTT v14** as editable scenes with walls, doors, lights, ambient sounds and teleport regions.

This beta targets the [RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html). Use a test world first.

## Install

1. Open **Setup → Add-on Modules → Install Module**.
2. Paste this **Manifest URL** and click **Install**:

   ```text
   https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.1/module.json
   ```

3. In your world, enable **UVTT v2 Importer** under **Game Settings → Manage Modules**.

## Import maps

1. As GM, open **Scenes → Import UVTT v2**.
2. Select `.uvtt2z` or `.gvtt` files. For travel between archives, keep their original filenames and select them together.
3. Review the scene counts, floor options and warnings.
4. Click **Import**. Each import creates new scenes rather than replacing existing ones.

Imported scenes remain playable without the module. Keep it enabled to sync travel routes with doors.

## Demo maps

[Willowcross Tavern and Cellar](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.1/willowcross.uvtt2z) · [Basalt Ravine](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.1/ravine.uvtt2z) · [Bellwood Listening Woods](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.1/bellwood.uvtt2z)

Import Willowcross and Basalt Ravine together to connect the cellar and the ravine. Bellwood works on its own.

## Screenshots

| Foundry VTT | Feature |
| --- | --- |
| [<img src="screenshots/bellwood-import-crop.png" width="540" alt="Bellwood import dialog showing 48 walls and 3 sounds">](screenshots/bellwood-import-crop.png) | **Import preview**<br>Check scene contents before importing. **Stack matching floors** groups compatible maps into levels of one scene. |
| [<img src="screenshots/willowcross-tavern-walls.jpg" width="540" alt="Wall segments around the Willowcross tavern and stable">](screenshots/willowcross-tavern-walls.jpg) | **Walls, doors and windows**<br>Use **Wall Controls** to edit the walls, doors and windows of the Willowcross tavern and stable independently of the artwork. |
| [<img src="screenshots/willowcross-tavern-lights.jpg" width="540" alt="Light sources and their ranges in the tavern and stable">](screenshots/willowcross-tavern-lights.jpg) | **Lighting**<br>The outlines show how far each light reaches. Use **Lighting Controls** to adjust the tavern hearth and stable lamps individually. |
| [<img src="screenshots/willowcross-cellar-routes.jpg" width="540" alt="Stairs and a mountain marker in Willowcross Cellar">](screenshots/willowcross-cellar-routes.jpg) | **Travel between maps**<br>The stairs lead back to the tavern level. The mountain marker at the end of the east passage leads to Basalt Ravine, a separate scene. |
| [<img src="screenshots/basalt-ravine-walls.jpg" width="540" alt="Wall vertices tracing rock formations on both sides of the lava river">](screenshots/basalt-ravine-walls.jpg) | **Irregular walls**<br>In Basalt Ravine, linked wall segments follow the edges of the rocks. Drag a white endpoint to reshape the boundary. |
| [<img src="screenshots/bellwood-ambient-sounds.jpg" width="540" alt="Three overlapping sound radii around trees in Bellwood">](screenshots/bellwood-ambient-sounds.jpg) | **Ambient sound**<br>Each circle marks the range of a different bird recording. The sound grows louder as a token approaches its tree. |

## Conformance

Two upstream specification snapshots are exercised, because their archives differ: tag `v2.0.0` (portals use `line`) and `2.0.0-rc2` (portals use `path`, geometry has semantic zones). Both portal forms import as doors.

```bash
node tools/ci-gates.mjs
```

That runs every gate in the order CI runs them: Node tests, published schema validation (geometry + entities, both snapshots), the upstream conformance gates, and release packaging. Individual commands, the pinned upstream commits and the release procedure are in [CONTRIBUTING.md](CONTRIBUTING.md). A release is only published by the tag workflow, and only when all four gates pass on the tagged tree.

`tests/conformance.mjs` prints one row per gate with the upstream version it ran against and exits non-zero on an unexpected failure. Fixtures are in `tests/fixtures/conformance/`, vendored upstream suites in `tests/upstream/`. It runs the Python suites with `python3` and the Go validator when `go` is installed (the Go rows report `SKIP` otherwise).

## Known issues

Beta 1 gets the demo maps onto the table, but some spec detail is lost in translation. [Full analysis](https://grim.taileffc7.ts.net/app/hermes-ssvae65y2a26/uvtt-v2-gaps.md) · [Tracking issue](https://github.com/halr9000/uvtt-v2-importer/issues/5)

- **Root single-map archives are rejected.** An archive without `map_catalog` (root `geometry.json` and `entities.json`, the layout the tagged Go validator expects) fails with `Invalid map_catalog`. The compound `map_catalog` layout used by the published demos and upstream generators is required.
- **Travel can fire when it shouldn't.** A portal set inactive or hidden, or restricted by a key item or to flying tokens, still imports as an enabled teleport.
- **GM-only and hidden content can become visible.** Not every visibility flag is carried over.
- **Door state and secrecy can change.** A `type: secret` portal becomes a plain door, and a broken door imports closed and blocking.
- **Behavior is thin.** Traps, switches, global music, weather emitters and the `hazardous`, `obscured` and `narrative_boundary` region types are partial or missing, and hex and isometric grids are approximate.

### Conformance gate exceptions

Recorded by `node tests/conformance.mjs` as `KNOWN`; each is an upstream contradiction, not a module defect:

- **rc2 suite rejects v2.0.0 portals.** `2.0.0-rc2` `master-test-suite.py` fails a valid `v2.0.0` archive with `Portal ... contains deprecated 'line' object instead of 'path'`. The v2.0.0 schema requires `line`; the importer accepts both.
- **Tagged Go validator checks one layout.** `v2.0.0` `validate_conformance.go` requires root `geometry.json`/`entities.json`, so it fails every compound `map_catalog` archive, including the ones its own generator writes.
- **rc2 Go validator receipt format.** `2.0.0-rc2` `validate_conformance.go` parses `sha256␠␠path` lines, so every member is untracked against spec 6.2 receipts (`path:sha256`, parsed by both Python suites and this module).
- **Asset templates expect JSON.** `validate_assets.py` and `validate_assets_v2.py` load `manifest.hash` as JSON, which contradicts the spec 6.2 text ledger.
- **rc2 manifest schema is unusable.** `2.0.0-rc2` `schemas/manifest.schema.json` declares the entities `$id` and properties, so manifest linting runs against `v2.0.0` only.
- **Out of scope.** The guide's WebGPU purge assertion targets a VTT client renderer, and the DRM gates (tag v2.0.0 ZKS clearinghouse handshake, rc2 `.uvtt2k` AES-GCM envelope, `.uvtt2a` asset packs) do not apply to an unencrypted map-archive importer.

## Limits

- Up to 16 archives per import, 192 MiB per file and 256 MiB total.
- Polygonal sound zones become circles. Isometric maps import without a grid or perspective correction.
- A failed import may leave files in `worlds/<world-id>/uvtt-v2-importer-<batch>/`.
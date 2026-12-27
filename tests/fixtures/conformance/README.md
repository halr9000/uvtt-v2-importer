# Conformance fixtures

Built by `build.py` (`python3 tests/fixtures/conformance/build.py`, needs Pillow)
and committed so the gate runner does not need an image library.

Each snapshot directory is a two-archive Federated set:

| File | Contents |
| --- | --- |
| `campaign.uvtt2z` | compound archive, `map_catalog` with `cellar` (z -1) and `ground` (z 0); walls (straight, cubic Bezier, one-way, illusory), two doors (one `sub_type: secret`), two lights, two landing zones (one default), a `circle` audio zone, a localized snow emitter, an `internal://cellar#lz_cellar` route and a `relative://peer.uvtt2z#lz_peer_arrival` route |
| `peer.uvtt2z` | single-map archive providing `lz_peer_arrival`, the `relative://` target |

Layer documents follow the published samples in `tests/fixtures/upstream/`:
1 geometry unit is one grid cell, `grid_size` 64 px, map image 640 x 640.
`manifest.hash` uses the v2.0.0 spec 6.2 `path:sha256` line format.

Snapshot differences, driven by the upstream schemas and suites:

| | `v2.0.0` | `rc2` |
| --- | --- | --- |
| portal geometry | `line: {p1, p2}` | `path: [move, line]` |
| `geometry.zones` | absent | present (`zone_water`, traits) |
| audio zone | no muffling fields | `muffled_by_geometry: true`, `muffling_factor: 0.5` |

## Deliberate differences from the upstream samples

The samples cannot be used verbatim as importable fixtures; each change below
is recorded so the fixture is not mistaken for upstream text.

- Coordinates are placed inside the 10 x 10 grid map. The samples put geometry
  at 5..60 grid units and emitter bounds at 0..100 with a 70 px grid, and their
  event destinations point at maps (`tavern_cellar`, `same_floor`) and archives
  (`ghuls_labyrinth_lvl2.uvtt2z`) that the sample manifest does not ship.
- The `rc2` portal uses `path`: the rc2 sample still carries the v2.0.0 `line`
  object, which the rc2 schema and rc2 test suite reject.
- The `rc2` audio zone adds `muffling_factor` because the rc2 suite rejects
  `muffled_by_geometry` without it.
- `assets/sfx_water.ogg` is a two-page Ogg stub, not playable audio: the
  importer checks container signatures only.

The published demo archives (`willowcross`, `ravine`, `bellwood`) are functional
demos that omit `author`/`license`; they are never used as conformance fixtures.

# UVTT v2 schema snapshots

Verbatim copies of the upstream JSON Schemas from
[TheGeolama/uvtt-v2-specification](https://github.com/TheGeolama/uvtt-v2-specification),
one directory per published snapshot. `snapshots.json` pins each snapshot's tag, branch and commit.

`module/schema-data.mjs` bundles these files for the browser module. Regenerate it with
`node tools/build-schema-data.mjs`; `tests/schema.test.mjs` fails when the bundle drifts from the copies.

`master/manifest.schema.json` is an upstream copy of the entities schema (its `$id` and properties are
entities), so the module records that layer as unusable instead of enforcing it.

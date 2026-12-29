# Contributing

A build may only reach users through a tag push, because the README install
instructions point at the release asset. `.github/workflows/ci.yml` runs five
gates in order on every push and pull request, and runs them again on the tag
before it creates a GitHub release. Any gate failure fails the workflow; no
spec gate uses `continue-on-error`.

## Gates and their local equivalents

Run them all, in order, exactly as CI does:

```bash
node tools/ci-gates.mjs
```

Or run a gate on its own:

| # | Gate | Local command |
| --- | --- | --- |
| 1 | Node test suite (unit tests, release metadata, schema, conformance runner internals) | `node --test tests/*.test.mjs` |
| 2 | Published schema validation: geometry + entities layers of the conformance archives against both published snapshots | `node tools/validate-schemas.mjs` |
| 3 | Upstream conformance gates (vendored upstream suites + importer gates) | `node tests/conformance.mjs` |
| 4 | Release package: ZIP built from the committed `module/` tree, contents byte-identical to it, and `module.json` version / manifest URL / download URL agree | `node tools/package.mjs --out dist/uvtt-v2-importer.zip` |
| 5 | Prose: `README.md`, `docs/` and `CONTRIBUTING.md` carry no AI-slop patterns (banned words, stock phrasing, em dash piling, decorative formatting) | `node tools/prose-gate.mjs` |

Prerequisites: Node 24 (`node --test` with a directory argument does not work on
Node 24; the glob `tests/*.test.mjs` does), `python3` for the vendored upstream
Python suites, and optionally `go` for the upstream Go validator rows (those rows
report `SKIP` when `go` is missing, which is not a failure).

## Upstream snapshot pins

Gate results are reproducible offline because the upstream snapshots are
vendored and pinned in `schemas/snapshots.json`:

| Snapshot | Upstream | Commit | Schemas | Vendored suites |
| --- | --- | --- | --- | --- |
| `v2.0.0` | tag `v2.0.0` | `d03fb1cfeb81a6e28f8799280036c67102fd671c` | `schemas/v2.0.0/` | `tests/upstream/v2.0.0/` |
| `2.0.0-rc2` | `master` | `1ac5b6b9fa56475208b3308cf8e58913ececd236` | `schemas/master/` | `tests/upstream/rc2/` |

Gate 5 enforces the no-ai-slop rules on user-facing copy: run `node tools/prose-gate.mjs`
after editing docs. Code spans, fenced blocks, link targets and table rows are
skipped, so reference tables may keep their dashes. No
workflow step fetches upstream code at run time and no workflow step writes to
an upstream repository or opens an upstream issue. Known upstream contradictions
are recorded in the README "Conformance gate exceptions" section and are printed
as `KNOWN` rows by gate 3.

## Cutting a release

1. Bump `version` in `module/module.json` and point `download` at the new
   versioned tag. Keep `manifest` at `releases/latest/download/module.json`
   so Foundry can discover updates.
2. Run `node tools/ci-gates.mjs` and commit. Demo links stay pinned to the
   release that contains those maps.
3. Tag and push: `git tag -a v<version> -m "..." && git push origin <tag>`.
   The workflow runs all five gates on the tag, then repeats them before
   creating a GitHub release. A tag with a channel suffix is a GitHub
   prerelease and is not sent to Foundry.
4. After the GitHub release is public, the Foundry job verifies its manifest,
   sends a dry run to the official Package Release API, then publishes that
   version. The repository Actions secret `FOUNDRY_RELEASE_TOKEN` supplies
   the package release token; never commit it. Retry a failed Foundry job
   without changing the tag.
5. Demo archives are generated locally by `tools/demo.py` from gitignored
   `data/` sources. Attach updated demos with
   `gh release upload <tag> <file.uvtt2z>` and update the README links.

To rehearse the refusal locally, check out the tag and run
`node tools/ci-gates.mjs --release <tag>`; a failing gate prints
`REFUSING TO PUBLISH <tag>` and exits non-zero.

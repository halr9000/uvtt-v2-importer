# UVTT v2 Importer

Load [UVTT v2](https://universalvtt.org/) maps into **Foundry VTT v14** as real, editable scenes. Pick a map archive and you get the walls, doors, windows, lights, ambient sounds, stacked floors, roofs, weather, terrain and travel links the mapmaker built — all as ordinary Foundry documents you can drag and tweak, not a flat picture with a grid over it.

This is a beta, built against the [2.0.0 RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html). Try it in a scratch world first.

What Foundry can do with each UVTT v2 feature, what this module imports, and what is left over (with modules that cover the gaps): [Feature coverage](docs/features.md).

## Install

1. Open **Setup → Add-on Modules → Install Module**.
2. Paste this **Manifest URL** and click **Install**:

   ```text
   https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/module.json
   ```

3. In your world, enable **UVTT v2 Importer** under **Game Settings → Manage Modules**.

## Import maps

1. As GM, open the **Scenes** sidebar and click **Import UVTT v2**.
2. Choose one or more `.uvtt2z` or `.gvtt` files. If maps travel between archives, pick every connected archive in the same batch and leave the filenames alone — routes find each other by filename, so a renamed archive breaks its links.
3. Look over the preview. Every scene it will create gets a card with a thumbnail and counts of its levels, walls, lights, sounds and regions — Willowcross shows as **1 scene with 2 levels**; underneath are the travel link total and any warnings — a missing checksum file, an approximated feature, weather that has no Foundry preset. Nothing is imported until you click **Import**.
4. Set the options: **Stack matching floors** (on by default — matching floors go into one scene as Levels; uncheck it for one scene per floor), **Floor spacing** (how far apart stacked floors sit, 10 distance units by default), **Token vision**, **Global light**, and **Confirm travel** (every route asks before it moves a token). Then click **Import**.

An import always creates new scenes; nothing in your world is overwritten. Re-importing a filename that is already in the world just warns you and adds another copy.

The imported scenes are plain Foundry scenes and keep working with the module switched off. Leave the module enabled to keep door-locked travel routes in step with their doors — the active GM's browser does that syncing. Without it, each route stays as it was at import time.

## Demo maps

[Willowcross Tavern and Cellar](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/willowcross.uvtt2z) · [Basalt Ravine](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/ravine.uvtt2z) · [Bellwood Listening Woods](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/bellwood.uvtt2z)

Willowcross is the tavern and its cellar as two floors of one scene, with stairs between them; Basalt Ravine is a lava gorge whose rock walls follow the artwork, and the cellar's east passage leads out to it. Import both in the same batch so the route between them resolves; Bellwood stands alone. With **Stack matching floors** ticked (the default) the tavern and cellar become one Scene with two Levels — Tavern at 0–10 ft, Cellar at −10–0 ft — and Basalt Ravine imports as its own Scene; untick the box to split the floors into separate scenes.

## Features

| What you get | Foundry VTT |
| --- | --- |
| **See everything before you commit.** Drop in two archives and the dialog previews what it will build before anything is imported: here one scene with two levels for Willowcross, one scene for Basalt Ravine, every wall, light, sound and region counted, plus every warning. | [<img src="screenshots/willowcross-import.png" width="540" alt="UVTT v2 import dialog with willowcross and ravine selected, previewing one scene with 2 levels and one scene with 1 level">](screenshots/willowcross-import.png) |
| **Two floors, one scene.** **Stack matching floors** is on by default, so the Willowcross tavern and its cellar import as a single Scene with two Levels — Tavern at 0–10 ft and Cellar at −10–0 ft, both listed in Foundry's Levels control. Uncheck the box and each floor lands in its own Scene. | [<img src="screenshots/willowcross-levels.jpg" width="540" alt="Willowcross Tavern scene with the Levels list showing Willowcross Tavern and Willowcross Cellar">](screenshots/willowcross-levels.jpg)<br>[<img src="screenshots/willowcross-levels-config.png" width="540" alt="Scene Configuration Levels tab listing Willowcross Cellar at -10 to 0 and Willowcross Tavern at 0 to 10">](screenshots/willowcross-levels-config.png) |
| **Walls you can drag.** The Willowcross tavern and stable arrive with real Foundry walls, doors and windows already traced. Open **Wall Controls** and move any segment, unlock a door, or redraw the lot without touching the artwork. | [<img src="screenshots/willowcross-tavern-walls.jpg" width="540" alt="Wall segments around the Willowcross tavern and stable">](screenshots/willowcross-tavern-walls.jpg) |
| **Lights that sit where the mapmaker put them.** The outlines show how far each light reaches. Open **Lighting Controls** to drag the tavern hearth or a stable lamp and its glow moves with it. | [<img src="screenshots/willowcross-tavern-lights.jpg" width="540" alt="Light sources and their ranges in the tavern and stable">](screenshots/willowcross-tavern-lights.jpg) |
| **Stairs that actually go somewhere.** The stairs in Willowcross Cellar lead right back up to the tavern, and the mountain marker at the end of the east passage sends the party to Basalt Ravine — a separate scene, connected by a real Foundry teleport. | [<img src="screenshots/willowcross-cellar-routes.jpg" width="540" alt="Stairs and a mountain marker in Willowcross Cellar">](screenshots/willowcross-cellar-routes.jpg) |
| **Walls that hug the rocks.** In Basalt Ravine the linked wall segments follow every outcrop. Grab a white endpoint to reshape the boundary; the rocks don't complain. | [<img src="screenshots/basalt-ravine-walls.jpg" width="540" alt="Wall vertices tracing rock formations on both sides of the lava river">](screenshots/basalt-ravine-walls.jpg) |
| **Sounds that follow you.** Each circle is the range of a different bird recording in Bellwood. Walk a token up to a tree and that bird gets louder; wander off and it fades. | [<img src="screenshots/bellwood-ambient-sounds.jpg" width="540" alt="Three overlapping sound radii around trees in Bellwood">](screenshots/bellwood-ambient-sounds.jpg) |

## Conformance

UVTT v2 is a draft that moved. What [universalvtt.org](https://universalvtt.org/) publishes today is **2.0.0-rc2**, and an earlier snapshot was tagged **v2.0.0**. The two disagree about the shape of the format — among other things rc2 writes a door as a `path` and adds zones, while the tag writes a door as a `line` — so one archive cannot satisfy both.

**We build against rc2**, because that is what the site serves and what current exports are written against. Archives made to the old tag still import: both door shapes are read, and the tag's sample archives are kept as a compatibility check.

| Version | Upstream | Role |
| --- | --- | --- |
| `2.0.0-rc2` (published master) | Spec, schemas, Python test suite, Go validator | **Target** |
| `v2.0.0` (release tag) | Tagged schemas, Python test suite, Go validator | Compatibility — older archives still import |

Four checks run on every commit, and again on a release tag before anything is published:

| Check | What it covers |
| --- | --- |
| This module's tests | Importer units, release metadata, schema checks and the conformance runner (`node --test tests/*.test.mjs`) |
| Published schemas | Every `geometry.json` and `entities.json` in the sample archives, judged against the official schemas for both versions; the bundled schema copies and pinned upstream commits must match |
| The spec's own suites | The UVTT project's own Python test suite and Go validator against our sample archives, plus importer checks: both door shapes, landing zones, cross-archive routes, tampered checksums, missing catalogues |
| Release package | The ZIP is built from the committed module tree, byte for byte, and the version in `module.json` agrees with the install and download URLs |

Anyone can run the same checks in the same order:

```bash
node tools/ci-gates.mjs
```

It stops at the first failure, and CI refuses to publish a release if any gate fails. `node tests/conformance.mjs` on its own prints one row per check with the upstream version it ran against and a status (`PASS`, `KNOWN`, `SKIP`, `N/A`); it runs the Python suites with `python3` and the Go validator when `go` is installed (the Go rows report `SKIP` otherwise). Sample archives live in `tests/fixtures/conformance/`, vendored upstream suites in `tests/upstream/`. Individual commands and the pinned upstream commits are in [CONTRIBUTING.md](CONTRIBUTING.md).

### Conformance gate exceptions

Some upstream checks cannot pass, and it is not this module's fault: the spec's own files contradict each other. `node tests/conformance.mjs` prints these as `KNOWN`, and rows against the old `v2.0.0` tag are compatibility checks only — the target is rc2.

- **The rc2 suite rejects old-tag doors.** The `2.0.0-rc2` Python suite fails a valid `v2.0.0` archive with `Portal ... contains deprecated 'line' object instead of 'path'`. The tag's schema requires `line`; we read both.
- **The old Go validator only knows single-map archives.** The `v2.0.0` Go validator insists on root `geometry.json` and `entities.json`, so it fails every catalogue archive — including ones its own generator writes and the published demos. Our importer does not accept that root-only layout either (see [Known issues](#known-issues)); the published rc2 layout is catalogue-only.
- **Two upstream validators disagree about the checksum file.** The spec text describes `manifest.hash` as `path:sha256` lines; the rc2 Go validator parses `sha256  path` lines and so calls every member untracked, while the asset-template scripts try to parse the file as JSON. Both Python suites and this module read the `path:sha256` text ledger.
- **The rc2 manifest schema is a copy of another schema.** The published rc2 `manifest.schema.json` declares the entities schema's `$id` and properties, so it cannot judge a manifest at all; manifests are linted against `v2.0.0` only.
- **Renderer and encryption gates do not apply.** The WebGPU texture-purge check targets a browser VTT renderer — this module renders nothing. The DRM checks (the tag's clearinghouse handshake, rc2's encrypted `.uvtt2k` containers and `.uvtt2a` asset packs) are outside what an unencrypted map importer does; encrypted archive members are skipped with a warning.
- **Root-only archives are refused.** An archive with no `map_catalog` stops with `Invalid map_catalog`; that is the first Known issue below.

## Known issues

Foundry can only store what Foundry has. These are the spots where a UVTT v2 feature loses some detail in translation; the per-feature breakdown, with workarounds and add-on modules, is in [Feature coverage](docs/features.md). Gaps are tracked in [issue #5](https://github.com/halr9000/uvtt-v2-importer/issues/5).

- **Single-map archives at the root are rejected.** The published rc2 layout puts every map in a catalogue (`map_catalog`) inside `manifest.json`; an archive with `geometry.json` and `entities.json` loose at the root — the layout the old tagged validator expects — stops with `Invalid map_catalog`. It has to be a catalogue archive to import here.
- **Travel conditions are all-or-nothing.** Foundry's teleport cannot check a key item or a movement mode. A route that is inactive, hidden, needs an item, or allows only non-walking modes imports switched off, with the reason stored in its flags. If the archive allows walking alongside other modes, the route fires for every mode. `requires_interaction` turns on Foundry's confirmation prompt (and the **Confirm travel** option turns it on for every route); an interaction key's own wording is not read. Door-locked routes are the exception: while the module is enabled, the active GM enables or disables the route as the door opens, closes or locks, and shows the lock message while the door is in a state the route does not accept.
- **A GM-only light, sound or tile is hidden from everyone.** Foundry has one hidden flag and no GM-only role, so `gm_only` and `hidden` both hide the thing from every user (a warning names each `gm_only` one). A GM-only wall is still a barrier; a hidden wall or portal stops blocking anything, and a hidden region goes inactive. An illusory wall imports as a solid wall, and the list of players who should see through it (`disbelieved_by`) is stored in the wall's flags but never enforced.
- **Broken doors import open.** Foundry knows open, closed and locked. A door in the `broken` state becomes an open door with a warning and `state: broken` in its flags. Per-state door artwork (`uri_open`, `uri_closed`, `uri_broken`) is ignored; `sliding` does set the slide animation.
- **Event actions are partial.** A trap pauses the game once when a token enters — its damage and penalties are up to your game system. `trigger_event` and `set_property` on `is_active`/`active`/`enabled` become a Foundry behavior toggle on token entry, provided the target is a trap or route in the same scene; anything else, such as playing a sound or changing a door's state (`play_sound`, `set_property` on other fields), is written to the region's flags with a warning rather than run. `sync_id` groups are recorded, not enforced.
- **Hazard zones, obscured areas and narrative boundaries are approximations.** `hazardous` pauses the game once so the table can apply the system's own penalty; `obscured` restricts sight across the region's edge only — a token inside the zone is not concealed; `narrative_boundary` is a named, flagged region marker you can colour and label yourself. Difficult terrain does come through properly, as Foundry's walking cost (×2, or ×3 for greater difficult terrain).
- **One weather preset per scene.** Foundry weather is scene-wide, so the importer applies one preset and skips emitters asking for a different one, with a warning. Emitter height decides which floors receive it, and a local emitter cuts a hole out of the map. Emitter intensity, speed, angle, colour, wind influence and collision settings are dropped; `embers` and `magic` have no Foundry preset, and `global_wind` is ignored.
- **A roof's picture is a rectangle.** Foundry tiles are rectangular, so the overhead image fills the roof polygon's bounding box, while the weather shelter follows the actual polygon.
- **Sound is approximate.** A polygon sound zone becomes a circle that just covers the zone (centred on the average of its corners, out to the farthest one); `fade_radius` is added to the radius and turns on Foundry's cosine falloff; `muffling_factor` is dropped, because Foundry muffles through walls at a fixed rate. Music and ambience become one playlist per scene with one track per layer, playing simultaneously, and a `crossfade_duration` turns into a plain fade.
- **Grids are approximate.** Isometric maps import gridless with no perspective correction, a hex `orientation` that contradicts its `offset` warns and the offset wins, and unequal `grid_size` axes use the horizontal spacing. The grid cell is rounded to a whole pixel and clamped to 20–1,000 pixels, and the background is rescaled to match.

## Limits

- Up to 16 archives per import, 256 MiB of archive files in total, and 192 MiB per archive.
- Media across a batch (maps, audio, roof art) must total 320 MiB or less; a scene background must be 64 megapixels or smaller and at most 32,768 pixels on a side.
- An archive may hold up to 128 maps, 2,048 ZIP entries, 96 MiB per member, 8 MiB per JSON file and 24 MiB of JSON in total; a floor may hold up to 25,000 wall segments.
- **Floor spacing** accepts 1–1,000 (default 10). **Stack matching floors** merges only maps with the same grid and pixel size, and never puts two floors at the same elevation.
- If an import fails, the scenes and playlists it created are removed, but some uploaded files may remain in `worlds/<world-id>/uvtt-v2-importer-<batch>/`.

## Support

Found a map that imports wrong, or a feature you wish worked? [Open an issue](https://github.com/halr9000/uvtt-v2-importer/issues) and attach the archive if you can share it.

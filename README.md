# UVTT v2 Importer

Bring your [UVTT v2](https://universalvtt.org/) maps into **Foundry VTT v14** with walls, doors, lighting, sounds, terrain and travel links ready to play. Connect rooms, floors and entire maps without rebuilding them by hand. Everything imports as editable Foundry scenes.

This is a beta. Try a few maps in a scratch world before importing them into your campaign.

## Install

1. In Foundry Setup, open **Add-on Modules**, then **Install Module**.
2. Search for **UVTT v2 Importer** and click **Install**. ([Module listing](https://foundryvtt.com/packages/uvtt-v2-importer))
3. Open your world as a GM. Under **Game Settings > Manage Modules**, enable the module and save.

To install from a specific manifest, follow the instructions in the [latest release](https://github.com/halr9000/uvtt-v2-importer/releases/latest).

## Import maps

1. Open the **Scenes** sidebar as a GM and click **Import UVTT v2**.
2. Select your `.uvtt2z` or `.gvtt` files. For linked maps, select all connected archives at once and keep their original filenames.
3. Review the preview, including scenes, floors, travel links and any warnings.
4. Choose whether to stack matching floors, set floor spacing, enable token vision and global light, and require travel confirmation. Click **Import**.

Imports create new scenes, so your existing scenes stay intact. Re-importing a map creates another copy.

Your scenes keep working after you disable the importer. Leave it enabled if you use travel links locked by doors; an online GM keeps those links in sync.

## Demo maps

- [Willowcross Tavern and Cellar](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/willowcross.uvtt2z) and [Basalt Ravine](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/ravine.uvtt2z): Import these together. Visit the cellar beneath the tavern, then take the passage to the lava gorge.
- [Bellwood Listening Woods](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.2-beta.2/bellwood.uvtt2z): Explore a woodland clearing with changing bird sounds as you move.

## Features

| Feature | In Foundry |
| --- | --- |
| **Import preview**: See the scenes, levels, lights, walls and travel links before adding anything to your world. | [<img src="screenshots/import-preview-detail.png" width="420" alt="Import preview summarizing Willowcross, Basalt Ravine and four travel links">](screenshots/willowcross-import.png) |
| **Multi-level maps**: Stack matching maps into a single scene with separate floors, or import them as independent scenes. Set the distance between floors. | [<img src="screenshots/stacked-levels-detail.png" width="420" alt="Willowcross cellar and tavern listed as two levels with separate elevations">](screenshots/willowcross-levels-config.png) |
| **Walls, doors and windows**: Explore with real line of sight, open and lock doors, and edit any wall or doorway in Foundry without changing the artwork. | [<img src="screenshots/doors-windows-detail.jpg" width="270" alt="Editable stable walls, cyan windows and blue door segments">](screenshots/willowcross-tavern-walls.jpg) |
| **Dynamic lighting**: Bring in light sources with their position, color, range and directional beams. Adjust them to set the mood. | [<img src="screenshots/lighting-detail.jpg" width="420" alt="Tavern lights with overlapping ranges shown in Lighting Controls">](screenshots/willowcross-tavern-lights.jpg) |
| **Travel links**: Walk up stairs, through a portal or into another scene. Send the party to the mapmaker’s intended landing zone and preserve relative placement when specified. | [<img src="screenshots/teleport-behavior-detail.png" width="420" alt="Native Teleport Token behavior linking a boarding region to its destination ramp">](screenshots/teleport-behavior-detail.png) |
| **Natural obstacles**: Import editable movement barriers that follow irregular rocks, cliffs and other terrain. | [<img src="screenshots/terrain-walls-detail.jpg" width="420" alt="Lava gorge with editable walls following the jagged rock formations">](screenshots/basalt-ravine-walls.jpg) |
| **Ambient audio**: Hear birds, machinery or other local sounds grow louder as tokens approach. | [<img src="screenshots/ambient-sound-detail.jpg" width="420" alt="Overlapping circular sound ranges in Bellwood Listening Woods">](screenshots/bellwood-ambient-sounds.jpg) |

The importer also brings in difficult terrain, hazard regions, roofs, weather and scene playlists. See the [full feature reference](docs/features.md) for supported details and optional modules.

## Known issues

- Use UVTT v2 catalogue archives. Older single-map archives without a map catalogue and UVTT v1 exports are not supported.
- Some features need GM attention: item-restricted travel, traps, per-player visibility, specialized weather and door artwork. The import preview reports features that need adjustment.
- Encrypted assets are skipped. If a public basemap is available, the importer can use that instead.

## Compatibility

Requires Foundry VTT v14; tested on 14.371. The importer targets the [UVTT v2 RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html) and also reads catalogue archives from the earlier v2.0.0 snapshot.

Every release passes the importer tests and published spec checks before it is packaged. Developers can find the test setup in [CONTRIBUTING.md](CONTRIBUTING.md).

## Import limits

- Up to 16 archives per import, 192 MiB per archive and 256 MiB per batch.
- Up to 320 MiB of media per batch. Scene images may be at most 64 megapixels and 32,768 pixels on either side.
- Matching floors must use the same grid and image size. Floor spacing defaults to 10 units.
- If an import fails, the importer removes the new scenes and playlists. Uploaded media may remain in the world's data folder.

## Support

Found a map that imports wrong, or a feature you wish worked? [Open an issue](https://github.com/halr9000/uvtt-v2-importer/issues). Include the Foundry version, the import warning and a sample archive if you can share it.

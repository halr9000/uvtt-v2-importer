# UVTT v2 Importer

Import [UVTT v2](https://universalvtt.org/) archives into **Foundry VTT v14** as editable scenes with walls, doors, lights, ambient sounds and teleport regions.

This alpha targets the [RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html). Use a test world first.

## Install

1. Open **Setup → Add-on Modules → Install Module**.
2. Paste this **Manifest URL** and click **Install**:

   ```text
   https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.1-alpha.2/module.json
   ```

3. In your world, enable **UVTT v2 Importer** under **Game Settings → Manage Modules**.

## Import maps

1. As GM, open **Scenes → Import UVTT v2**.
2. Select `.uvtt2z` or `.gvtt` files. For travel between archives, keep their original filenames and select them together.
3. Check the scene counts and warnings. Leave **Stack matching floors** checked to group compatible floors as levels in one scene.
4. Click **Import**. Each import creates new scenes rather than replacing existing ones.

![Bellwood import preview with scene counts and floor options](screenshots/bellwood-import-crop.png)

Imported scenes remain playable without the module. Keep it enabled to sync travel routes with doors.

## Demo maps

- [Willowcross Tavern and Cellar](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.1-alpha.2/willowcross.uvtt2z) and [Basalt Ravine](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.1-alpha.2/ravine.uvtt2z): Take the stairs to the cellar, then travel to the ravine and back.
- [Bellwood Listening Woods](https://github.com/halr9000/uvtt-v2-importer/releases/download/v1.0.1-alpha.2/bellwood.uvtt2z): Three bird recordings loop near the north, west and east trees. Volume rises as a token approaches.

## Limits

- Up to 16 archives per import, 192 MiB per file and 256 MiB total.
- Polygonal sound zones become circles. Isometric maps import without a grid or perspective correction.
- A failed import may leave files in `worlds/<world-id>/uvtt-v2-importer-<batch>/`.

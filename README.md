# Wayfarer • UVTT v2 Importer (Alpha)

Early alpha; needs testing. Wayfarer targets UVTT v2.0.0-rc2, a draft that may change. Test it in a disposable Foundry v14 world.

Wayfarer imports local `.uvtt2z` and `.gvtt` archives as native Foundry scenes, levels, walls, lights, regions, ambient sounds and travel links. Foundry renders the imported scenes as usual.

[Official UVTT v2 site](https://universalvtt.org/) · [RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html)

Wayfarer handles the repetitive map setup. Wall rules for sight, light, movement and sound stay separate; teleport zones become Foundry regions, and audio responds to token distance. Import connected maps together to link doors across scenes. Review the preview, then get back to encounter prep instead of tracing geometry and wiring routes by hand.

## Install

In Foundry v14, open **Setup → Add-on Modules → Install Module** and paste the [Wayfarer manifest URL](https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/module.json).

Or download the [module ZIP](https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/uvtt-native.zip) and extract its module folder into `Data/modules/uvtt-native/`. Refresh Setup, then enable **Wayfarer • UVTT v2 Importer (Alpha)** in the target world.

## Demo maps

- [Willowcross Tavern and Cellar](https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/willowcross.uvtt2z) includes stairs between floors and a route to the ravine.
- [Basalt Ravine](https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/ravine.uvtt2z) links back to Willowcross Cellar. Download both archives, keep their filenames, and select them together in the importer so the cross-map routes resolve.
- [Bellwood Listening Woods](https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/bellwood.uvtt2z) includes three looping OGG bird recordings with sound zones near the north, west and east trees.

## Import maps

1. Open the world's **Scenes** directory and choose **Import UVTT v2**.
2. Select connected archives together to resolve cross-map routes.
3. Review the previews, floor grouping, warnings and travel links. Choose the import options, then import.
4. Activate the created scene. Imported files are stored under that world's `wayfarer-*` folder.

The importer leaves source archives untouched. Each import creates another copy. If an import fails, scene documents are rolled back, but uploaded files may remain in the world's `wayfarer-*` folder. Imported maps remain in Foundry if Wayfarer is disabled. Keep Wayfarer enabled to sync doors with their travel routes.

## What translates

| UVTT data | Foundry result |
|---|---|
| Square, hex and gridless maps | Scenes and native grids |
| Compatible stacked floors | Scene levels |
| Straight, curved and asymmetric walls | Walls, doors and windows with independent light, sight, movement and sound restrictions |
| Lights and animation settings | Ambient lights |
| Difficult terrain, hazards and overhead areas | Regions, tiles and supported weather behavior |
| Landing zones and teleport events | Regions with native token-teleport behavior |
| Local audio zones | Positional looping sounds with distance-based volume |

The importer lists unsupported or approximated properties in its preview. Polygonal audio zones become radial sound sources, so their original boundaries do not carry over. Isometric maps import without a perspective transform. Foundry cannot reproduce every UVTT animation or per-player illusion.

## Screenshots

![Bellwood map artwork](screenshots/bellwood-map.jpg)

![Bellwood Listening Woods in Foundry](screenshots/bellwood-foundry.png)

![Bellwood archive preview in the importer](screenshots/bellwood-import-crop.png)

## Audio test

In the Foundry v14 test world, a token moved from Bellwood's clearing toward the north, west and east tree zones. The test browser loaded and played each loop; volume rose near the zones and faded back in the clearing. All three audio files returned HTTP 200. This confirms browser playback state, not how the recordings sound on speakers or headphones.

## Compatibility and tests

- **Foundry:** v14 only; tested on 14.371. No v13 support or SW5e dependency.
- **Specification:** UVTT v2.0.0-rc2. The draft may change; Wayfarer is not a conformance certificate.
- **Node tests:** `node --test tests/*.test.mjs`
- **Python fixture tests:** `python3 -B -m unittest discover -s tests -p '*_test.py'` (requires Pillow; private local fixtures are optional and skipped when absent).
- The importer runs locally for the GM. It does not fetch remote assets or execute scripts from archives.

Please report what works or fails, including your Foundry version and UVTT exporter. Back up your world or use a disposable one while testing this alpha.

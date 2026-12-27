# Wayfarer • UVTT v2 Importer (Alpha)

**Early alpha—needs testing.** Targets UVTT v2.0.0-rc2, a draft that may change. Try it in a disposable Foundry v14 world first; compatibility is not certified.

Wayfarer imports local UVTT v2 `.uvtt2z` and `.gvtt` campaign archives as editable native Foundry scenes, levels, walls, lighting, regions, ambient sounds and linked teleport routes. There is no alternate map renderer.

## Install

In Foundry v14, open **Setup → Add-on Modules → Install Module** and paste the manifest URL:

`https://github.com/halr9000/uvtt-native/releases/download/v1.0.1-alpha.1/module.json`

Or download `uvtt-native.zip` from that alpha release and extract its module folder into your Foundry data directory's `Data/modules/uvtt-native/`. Then refresh Setup. In the target world, use **Manage Modules → Wayfarer • UVTT v2 Importer (Alpha) → Enable**.

## Import maps

1. Open the world's **Scenes** directory and choose **Import UVTT v2**.
2. Select connected archives together so their cross-map routes can resolve.
3. Review the image previews, level grouping, warnings and travel links. Choose the options appropriate to the maps, then import.
4. Activate the created scene. Files are kept under that world's `wayfarer-*` directory. Source archives are not edited. Re-import creates a new copy; a failed import rolls back scene documents but may leave unused uploaded files.

## What translates

| UVTT data | Foundry result |
|---|---|
| Square/hex/gridless maps | Scenes and native scene grids |
| Stacked compatible floors | Native scene levels |
| Segmented, curved and asymmetric walls | Walls, doors and windows with independent senses and directional restrictions |
| Lighting | Native ambient lights and animation settings |
| Difficult terrain, hazards, overheads | Native regions, tiles and environmental presets |
| Linked landings and teleports | Native regions with teleport-token behaviors |
| Local audio zones | Native positional looping ambient sounds, with radial attenuation approximations |

Unsupported or approximated UVTT properties are disclosed in the importer preview; arbitrary archive scripts are never executed. Sound occlusion, isometric projection, animation effects and per-player illusions have limits. Importing disables none of the GM-managed map, wall, lighting, sound or region documents if Wayfarer is later disabled.

## Included screenshots

![Bellwood map artwork](screenshots/bellwood-map.jpg)

![Bellwood Listening Woods rendered in Foundry](screenshots/bellwood-foundry.png)

![Bellwood archive preview in the Foundry importer](screenshots/bellwood-import-crop.png)

## Audio test

Bellwood Listening Woods is a small `.uvtt2z` example linked from the alpha release. It includes three distinct procedural OGG bird loops and three audio zones. In Foundry v14, a token walked from the silent clearing toward the north, west and east tree zones: the corresponding sounds loaded and played with distance-dependent volume, then faded/stopped back in the clearing. All three bundled audio files returned HTTP 200. That verifies Foundry's audio playback state and attenuation in the test browser; human listening and speaker/headphone balance still need real-user testing.

## Compatibility and testing

- **Foundry:** v14 only (tested on 14.371). No v13 migration or dependency on SW5e.
- **Specification:** UVTT v2.0.0-rc2. This RC can change; this importer is not a conformance certificate.
- **Node tests:** `node --test tests/*.test.mjs`
- **Python fixture tests:** `python3 -B -m unittest discover -s tests -p '*_test.py'` (requires Pillow and optional local fixtures in `data/`; skipped if those private fixtures aren't present).
- The importer is a local-only GM workflow. It performs no remote asset fetches and no arbitrary macro/script execution.

Please report what works and fails against your Foundry version and UVTT exporter in GitHub Issues. Treat this alpha as experimental; back up or use a disposable world before importing.

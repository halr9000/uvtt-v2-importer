# UVTT v2 feature reference

Find out how your map will behave in Foundry VTT v14. All imported scenes can be edited in Foundry. Optional modules can fill some gaps; none are required to use the importer.

✅ Supported · 🟡 Partial · ❌ Not implemented or not applicable (N/A)

Based on the [UVTT v2 RC2 specification](https://universalvtt.org/UNIVERSAL_VTT_V2_SPEC.html) and tested with Foundry 14.371. Field names and section numbers help mapmakers identify the corresponding export settings. Linked add-ons have v14-compatible releases; configure them separately.

## Maps and floors

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Map archives (`.uvtt2z`, `.gvtt`, §2) | ✅ | Up to 16 archives per import | |
| Map catalogue (`map_catalog`, §2.2.1) | ✅ | Multiple maps in one archive; stack as floors or separate scenes | |
| Floor elevation (`z_index`, §8.1) | ✅ | Configurable floor spacing, default 10 units | |
| Campaign metadata (`manifest.json`, §8.1) | ✅ | Campaign name retained in scene flags | |
| Map folders and slugs (§2.3) | ✅ | Safe relative asset paths | |
| Map origin and coordinates (§4.1) | ✅ | Aligned to the artwork | |
| Square grid (§3.1) | ✅ | Native square grid | |
| Grid size, scale and units (§8.2) | 🟡 | Horizontal spacing used for unequal cell dimensions | |
| Hex grid (`orientation`, `offset`, §3.1) | 🟡 | Native hex grid; offset takes precedence if settings conflict | |
| Isometric grid (§3.1) | 🟡 | Gridless scene; artwork unchanged | [Isometric Perspective](https://foundryvtt.com/packages/isometric-perspective) (free) for isometric canvas and tokens |
| Archive compression (§2.1) | 🟡 | STORE and DEFLATE accepted; file-type pairing optional | |
| Archive preview (`preview.webp`, §2.1) | ❌ | Foundry generates its own scene thumbnail | |
| Root-only single-map layout | ❌ | Requires a map catalogue | |
| UVTT v1 and export (§1.1, §7) | ❌ | Not implemented | |

## Walls, doors and roofs

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Standard, terrain and invisible walls (§8.2) | ✅ | Editable walls with matching presets | |
| Wall and portal paths (`move`, `line`, `bezier`, §4.2) | ✅ | Straight segments follow curves and irregular boundaries | |
| Portal geometry (`path` and legacy `line`, §8.2) | ✅ | Both UVTT v2 formats accepted | |
| Blocking senses (`blocks`, §8.2) | ✅ | Movement, sight, light and sound set independently | |
| Doors, windows and secret doors (§8.2) | ✅ | Native portals; sliding doors animate | |
| Vertex snapping (§4.5) | ✅ | Joins endpoints within 0.05 grid units | |
| Directional blocking (§4.3) | 🟡 | Splits walls when each side blocks different senses | |
| Door states (§8.2) | 🟡 | Open, closed and locked; broken doors import open | |
| Door artwork (`visuals`, §8.2) | 🟡 | Sliding animation retained; state-specific images omitted | Choose a door texture in Wall Controls |
| Wall and portal height (§4.2) | 🟡 | Elevations retained as metadata | [Nik's Wall Height](https://foundryvtt.com/packages/niks-wall-height) (free); set height on the imported walls |
| Ethereal walls (`states.ethereal`, §4.4) | 🟡 | Sight and movement pass unless explicit blocking is set | Adjust Sight and Movement in Wall Controls |
| Wall and portal visibility (§8.2) | 🟡 | Hidden walls stop blocking; GM-only walls remain barriers | [Perceived Reality](https://foundryvtt.com/packages/perceived-reality) (free) for player-specific doors |
| Illusory walls (`states.disbelieved_by`, §4.4) | 🟡 | Solid walls; disbelief metadata retained | GM adjusts the wall as needed |
| Roofs (`overhead`, §8.2) | 🟡 | Rectangular overhead tile; shelter follows actual polygon | Split irregular roof art into smaller tiles |
| Wall and portal drawing order | ❌ | N/A | |

## Terrain and regions

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Terrain zones (`zones`, §4.6) | ✅ | Editable polygon regions; custom traits retained | |
| Difficult and greater difficult terrain (§4.6) | ✅ | Walking costs 2× or 3× | |
| Zone visibility (§4.6) | ✅ | GM-only, always visible or hidden/inactive | |
| Hazards (`hazardous`, §4.6) | 🟡 | Pauses the game once on entry | Add a system effect or damage in [Scene Regions](https://foundryvtt.com/article/scene-regions) |
| Obscured areas (§4.6) | 🟡 | Restricts sight across the region boundary | Add darkness or a vision-limiting environment |
| Narrative boundaries (§4.6) | 🟡 | Editable region marker | Name and color the region |

## Lighting

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Light position and elevation (§5.1) | ✅ | Placed at the source on the correct floor | |
| Bright and dim radius (§8.3) | ✅ | Range in scene distance units | |
| Light color (§8.3) | ✅ | Hex color applied | |
| Point and directional lights (§5.1) | ✅ | Cone angle and rotation retained | |
| Light falloff (`decay`, §5.1) | 🟡 | Linear and inverse-square mapped to attenuation settings | |
| Flicker and pulse animation (§8.3) | 🟡 | Flicker becomes torch; speed and intensity rescaled | Edit animation in Lighting Controls |
| Light visibility (§8.3) | 🟡 | GM-only and hidden lights hidden from everyone | [Perceived Reality](https://foundryvtt.com/packages/perceived-reality) (free) for perception-group lights |

## Audio

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Circular sound zones (§5.4) | ✅ | Local ambient sound, range and maximum volume | |
| Wall-constrained sound (`muffled_by_geometry`, §5.4) | ✅ | Sound responds to blocking walls | |
| Global music and ambience (`audio.music`, `audio.ambience`, §5.4) | ✅ | Scene playlist with simultaneous tracks on music and environment channels | |
| Sound fade radius (§5.4) | 🟡 | Combined range with gradual volume falloff | |
| Polygon sound zones (§8.3) | 🟡 | Converted to a covering circle | |
| Sound muffling strength (§5.4) | 🟡 | Uses Foundry's configured muffling | Set the muffled effect in Ambient Sound configuration |
| Audio visibility (§8.3) | 🟡 | GM-only and hidden sounds silenced for everyone | [SONAR VTT](https://foundryvtt.com/packages/sonar-vtt) (paid) for per-player sound |
| Crossfade duration (§8.1, §8.3) | 🟡 | Mapped to playlist and track fade | |

## Weather

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Rain, snow and fog emitters (§5.5) | 🟡 | One matching weather preset per scene; embers and magic omitted | [FXMaster](https://foundryvtt.com/packages/fxmaster) (free) for additional particle effects |
| Local weather bounds (§5.5) | 🟡 | Weather suppressed outside the emitter area | [FXMaster+](https://foundryvtt.com/packages/fxmaster-plus) (paid, requires FXMaster) for region effects |
| Emitter height (§5.5) | 🟡 | Weather limited to intersecting floors | |
| Emitter intensity, speed, angle, color and collision (§5.5) | ❌ | Not implemented | |
| Global wind (`manifest.environment.global_wind`, §8.1) | ❌ | Not implemented | |

## Travel and events

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Landing zones (§5.2) | ✅ | Arrival regions; default sets initial scene view | |
| Initial camera zoom (§5.2) | ✅ | Scale limited to 0.25–3 | |
| Travel inside an archive (`internal://`, §2.2.1) | ✅ | Links maps and floors to named landing zones | |
| Travel between archives (`relative://`, §2.2.2) | ✅ | Select original connected archives in the same import | |
| Relative arrival placement (§5.3) | ✅ | Preserves party formation | |
| Event visibility (§8.3) | ✅ | GM-only, always visible or hidden/inactive regions | |
| Travel fade transition (§8.3) | 🟡 | Converted to an 800 ms fade | Choose a transition in Region Behaviors |
| Travel confirmation (`requires_interaction`, `interaction_key`, §8.3) | 🟡 | Foundry confirmation prompt; custom key wording omitted | |
| Conditional travel (`is_active`, `key_item_required`, `allowed_modes`, §8.3) | 🟡 | Inactive, item-gated or non-walking routes disabled. Walking-enabled routes allow all movement modes. | [Region Behaviour Adjustments](https://foundryvtt.com/packages/regionba) (free) for conditional triggers |
| Door-locked travel (`portal_dependency`, §5.3) | 🟡 | Checks door state and shows lock message with an active GM and importer enabled | |
| Trap events (§5.3) | 🟡 | Pauses the game once on entry; trap effects left to the GM | Add a system effect in Scene Regions |
| Trigger events and actions (§8.3) | 🟡 | Toggles compatible traps and routes on entry; other actions retained as metadata | [Region Behaviour Adjustments](https://foundryvtt.com/packages/regionba) or [Monk's Active Tile Triggers](https://foundryvtt.com/packages/monks-active-tiles/) (free) for custom actions |
| Synchronized groups (`sync_id`, §5) | 🟡 | Group metadata retained for walls, portals, lights, sounds and events | [Smart Doors](https://foundryvtt.com/packages/smart-doors) (free) for connected door groups |
| Arrival facing (`heading_degrees`, §5.2) | ❌ | Not implemented | |
| Proximity preloading (`prediction_trigger_radius`, §5.3) | ❌ | Not implemented | |

## Archive integrity and protected assets

| UVTT v2 feature | Importer | Notes | Workarounds |
| --- | :---: | --- | --- |
| Public basemap (`basemap.webp`, §6.1.1) | ✅ | Fallback when protected high-resolution art is inaccessible | |
| Integrity checks (`manifest.hash`, §6.2) | 🟡 | Checks every member when a receipt exists; warns if absent | |
| Schema validation (§8) | 🟡 | Advisory checks against both published snapshots | |
| Encrypted archives and members (`.uvtt2k`, §6.1) | ❌ | Encrypted content skipped; public assets may import | |
| Protected-layer decryption (§6.1.2) | ❌ | Not implemented | |
| Clearinghouse and key exchange (§6.3) | ❌ | Not implemented | |
| Asset packs (`.uvtt2a`, §6) | ❌ | Not implemented | |
| Renderer hardware profile (`hardware_profile`, §3.2) | ❌ | N/A | |
| WebGPU purge assertion (§1.3) | ❌ | N/A | |

#!/usr/bin/env python3
"""Build the UVTT v2 conformance fixtures used by tests/conformance.mjs.

Two snapshots of the upstream specification are targeted, because their map
archives are not interchangeable:

  v2.0.0   tag v2.0.0 of TheGeolama/uvtt-v2-specification (d03fb1cf...)
           portals carry a `line` {p1, p2} object, geometry has no `zones`.
  rc2      master, 2.0.0-rc2 (1ac5b6b9...)
           portals carry a `path` array, geometry has `zones`, acoustic zones
           may declare `muffled_by_geometry` + `muffling_factor`.

Each snapshot directory holds a two-archive Federated set:

  campaign.uvtt2z  compound archive with two stacked floors (ground, cellar),
                   one internal:// route and one relative:// route to peer.uvtt2z
  peer.uvtt2z      the relative:// target archive providing lz_peer_arrival

Every archive follows the layer layout of the published samples in
tests/fixtures/upstream/, with coherent coordinates: 1 geometry unit is one
grid cell, grid_size 64 px, map image 640x640 (10x10 cells).

Run:  python3 tests/fixtures/conformance/build.py
"""

import hashlib
import io
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent
AUTHOR = "UVTT v2 conformance fixture"
LICENSE = "CC0-1.0"
GRID = 64
CELLS = 10
UNIT_NAME = "ft"
UNITS_PER_GRID = 5.0
RESOLUTION = {
    "map_origin": {"x": 0.0, "y": 0.0},
    "grid_size": {"x": float(GRID), "y": float(GRID)},
    "units_per_grid": UNITS_PER_GRID,
    "unit_name": UNIT_NAME,
    "topology": {"type": "square"},
}
HARDWARE = {
    "minimum_pipeline": "webgl2",
    "recommended_pipeline": "webgpu",
    "requires_compute_shaders": False,
}


def xy(x, y):
    return {"x": float(x), "y": float(y)}


def p(x, y):
    return {"type": "line", "x": float(x), "y": float(y)}


def move(x, y):
    return {"type": "move", "x": float(x), "y": float(y)}


def wall(identifier, height, path, **extra):
    return {"id": identifier, "type": "standard", "height": height, "path": path, **extra}


def portal_texture(identifier, sub_type, blocks, a, b, version):
    """A door in the portal geometry form of the target snapshot."""
    entry = {
        "id": identifier,
        "type": "door",
        "sub_type": sub_type,
        "state": "closed",
        "height": {"bottom": 0.0, "top": 8.0},
        "blocks": blocks,
    }
    if version == "v2.0.0":
        entry["line"] = {"p1": xy(*a), "p2": xy(*b)}
    else:
        entry["path"] = [move(*a), p(*b)]
    return entry


def ground_geometry(version):
    blocks = ["light", "sight", "movement"]
    geometry = {
        "walls": [
            wall("ground_wall_north", {"bottom": 0.0, "top": 10.0}, [move(1, 1), p(9, 1), p(9, 2)]),
            wall(
                "ground_wall_curve",
                {"bottom": 0.0, "top": 10.0},
                [move(1, 3), {"type": "bezier", "cp1": xy(2, 3.8), "cp2": xy(3, 4.2), "to": xy(4, 3)}],
            ),
            wall(
                "ground_wall_ledge",
                {"bottom": 0.0, "top": 4.5},
                [move(9, 5), p(9, 9)],
                directional_blocks={"left_to_right": ["movement"], "right_to_left": []},
            ),
            {"id": "ground_wall_illusory", "type": "illusory", "height": {"bottom": 0.0, "top": 10.0},
             "path": [move(2, 6), p(2, 8)]},
        ],
        "portals": [
            portal_texture("ground_door", "standard", blocks, (5, 1), (6, 1), version),
            portal_texture("ground_secret_door", "secret", blocks, (1, 5), (1, 6), version),
        ],
        "overhead": [],
    }
    if version != "v2.0.0":
        geometry["zones"] = [
            {
                "id": "zone_water",
                "path": [xy(3, 6), xy(6, 6), xy(6, 8), xy(3, 8)],
                "properties": {"visibility": "gm_only"},
                "traits": ["difficult_terrain", "water"],
            }
        ]
    return geometry


def cellar_geometry(version):
    geometry = {
        "walls": [wall("cellar_wall_north", {"bottom": 0.0, "top": 8.0}, [move(1, 1), p(9, 1), p(9, 9)])],
        "portals": [],
        "overhead": [],
    }
    if version != "v2.0.0":
        geometry["zones"] = []
        geometry["overhead"] = []
    return geometry


def peer_geometry(version):
    geometry = {
        "walls": [wall("peer_wall_south", {"bottom": 0.0, "top": 10.0}, [move(1, 9), p(9, 9)])],
        "portals": [portal_texture("peer_door", "standard", ["light", "sight", "movement"], (4, 9), (5, 9), version)],
        "overhead": [],
    }
    if version != "v2.0.0":
        geometry["zones"] = []
    return geometry


def ground_entities(version):
    zone = {
        "id": "acoustic_water",
        "shape": "circle",
        "center": xy(4.5, 7),
        "radius": 3.0,
        "fade_radius": 2.0,
        "volume_max": 0.8,
        "audio_uri": "assets/sfx_water.ogg",
    }
    if version != "v2.0.0":
        # The 2.0.0-rc2 test suite rejects muffled_by_geometry without a factor.
        zone["muffled_by_geometry"] = True
        zone["muffling_factor"] = 0.5
    return {
        "format_version": "2.0.0",
        "lights": [
            {
                "id": "ground_torch",
                "type": "point",
                "position": {"x": 7.0, "y": 3.0, "z": 6.0},
                "color": "#ff8800",
                "bright_radius": 3.0,
                "dim_radius": 8.0,
                "decay": "inverse_square",
                "animation": {"type": "flicker", "speed": 1.5, "intensity_variance": 0.15},
            },
            {
                "id": "ground_lantern",
                "type": "directional",
                "position": {"x": 8.0, "y": 7.0, "z": 6.5},
                "color": "#ffdd99",
                "bright_radius": 4.0,
                "dim_radius": 9.0,
                "decay": "linear",
                "cone": {"rotation": 90.0, "arc": 60.0},
            },
        ],
        "landing_zones": [
            {
                "id": "lz_arrival",
                "name": "Ground Arrival",
                "is_default": True,
                "coordinates": [2.0, 2.0],
                "heading_degrees": 90.0,
                "properties": {"description": "Default spawn on the ground floor.", "camera_zoom_level": 1.1},
            },
            {
                "id": "lz_window",
                "name": "Window Anchor",
                "is_default": False,
                "coordinates": [8.0, 8.0],
                "heading_degrees": 180.0,
            },
        ],
        "events": [
            {
                "id": "ev_cellar_stairs",
                "type": "teleport",
                "trigger_bounds": {"shape": "circle", "center": xy(4, 2), "radius": 0.6},
                "conditions": {"requires_interaction": False},
                "destination": {
                    "type": "intra_map",
                    "uri": "internal://cellar#lz_cellar",
                    "prediction_trigger_radius": 1.0,
                },
            },
            {
                "id": "ev_peer_stairs",
                "type": "teleport",
                "trigger_bounds": {
                    "shape": "polygon",
                    "points": [xy(7, 1.5), xy(8.5, 1.5), xy(8.5, 2.5), xy(7, 2.5)],
                },
                "conditions": {"requires_interaction": True},
                "destination": {
                    "type": "inter_map",
                    "uri": "relative://peer.uvtt2z#lz_peer_arrival",
                    "prediction_trigger_radius": 2.0,
                },
            },
        ],
        "audio": {"zones": [zone]},
        "emitters": [
            {
                "id": "weather_snow",
                "type": "snow",
                "is_global": False,
                "bounds": {
                    "shape": "polygon",
                    "points": [xy(0, 0), xy(10, 0), xy(10, 10), xy(0, 10)],
                },
                "height": {"bottom": 0.0, "top": 10.0},
                "properties": {"intensity": 0.6, "speed": 3.0, "angle": 45.0, "color": "#ffffff"},
            }
        ],
    }


def landing_only_entities(identifier, name, coordinates):
    return {
        "format_version": "2.0.0",
        "lights": [],
        "landing_zones": [
            {
                "id": identifier,
                "name": name,
                "is_default": True,
                "coordinates": list(coordinates),
                "heading_degrees": 0.0,
            }
        ],
        "events": [],
        "audio": {"zones": []},
        "emitters": [],
    }


def map_image(size, cells, label, watermark=None):
    image = Image.new("RGB", (size, size), (232, 222, 204))
    draw = ImageDraw.Draw(image)
    step = size / cells
    for i in range(cells + 1):
        at = round(i * step)
        draw.line([(at, 0), (at, size)], fill=(196, 182, 158), width=1)
        draw.line([(0, at), (size, at)], fill=(196, 182, 158), width=1)
    inset = round(step)
    draw.rectangle([inset, inset, size - inset, size - inset], outline=(52, 62, 86), width=3)
    draw.text((inset + 8, inset + 8), label, fill=(48, 44, 40))
    if watermark:
        draw.text((inset + 8, size // 2), watermark, fill=(176, 52, 52))
    stream = io.BytesIO()
    image.save(stream, format="WEBP", quality=80, method=2)
    return stream.getvalue()


def ogg_stub(serial):
    """A two-page Ogg stream stub; enough for the OggS container signature."""
    def page(flags, sequence, payload):
        segments = [len(payload)] if payload else []
        header = bytearray(b"OggS")
        header += bytes([0, flags])
        header += (0).to_bytes(8, "little")
        header += serial.to_bytes(4, "little")
        header += sequence.to_bytes(4, "little")
        header += b"\x00\x00\x00\x00"  # CRC is not checked by the importer
        header += bytes([len(segments)]) + bytes(segments)
        return bytes(header) + payload
    return page(0x02, 0, bytes(range(16))) + page(0x04, 1, b"")


def encode(document):
    return json.dumps(document, indent=2).encode("utf-8")


def campaign_manifest(name, catalog):
    return {
        "format_version": "2.0.0",
        "uvtt_version": "2.0.0",
        "campaign_name": name,
        "author": AUTHOR,
        "license": LICENSE,
        "hardware_profile": HARDWARE,
        "map_catalog": catalog,
    }


def pack(path, files):
    """Write a deterministic archive with a path:digest manifest.hash receipt."""
    ordered = dict(sorted(files.items()))
    lines = [
        f"{name}:{hashlib.sha256(data).hexdigest()}"
        for name, data in ordered.items()
        if name != "manifest.hash"
    ]
    ordered["manifest.hash"] = ("\n".join(lines) + "\n").encode("utf-8")
    with ZipFile(path, "w") as archive:
        archive.writestr(ZipInfo("manifest.hash", date_time=(2026, 1, 1, 0, 0, 0)),
                         ordered.pop("manifest.hash"), compress_type=ZIP_DEFLATED)
        for name, data in ordered.items():
            stored = not name.endswith(".json")
            archive.writestr(ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0)), data,
                             compress_type=ZIP_STORED if stored else ZIP_DEFLATED)


def build_campaign(version):
    files = {}
    catalog = [
        {"id": "cellar", "name": "Cellar", "slug": "cellar", "path": "maps/cellar/", "z_index": -1},
        {"id": "ground", "name": "Ground Floor", "slug": "ground", "path": "maps/ground/", "z_index": 0},
    ]
    files["manifest.json"] = encode(campaign_manifest("UVTT v2 Conformance Campaign", catalog))
    files["preview.webp"] = map_image(512, CELLS, "Conformance Campaign preview")
    files["assets/sfx_water.ogg"] = ogg_stub(1)
    for slug, name, geometry, entities in [
        ("ground", "Ground Floor", ground_geometry(version), ground_entities(version)),
        ("cellar", "Cellar", cellar_geometry(version), landing_only_entities("lz_cellar", "Cellar Landing", (2.0, 2.0))),
    ]:
        folder = f"maps/{slug}/"
        files[folder + "manifest.json"] = encode({
            "format_version": "2.0.0",
            "uvtt_version": "2.0.0",
            "map_name": name,
            "resolution": RESOLUTION,
        })
        files[folder + "geometry.json"] = encode({
            "format_version": "2.0.0",
            "resolution": RESOLUTION,
            "geometry": geometry,
        })
        files[folder + "entities.json"] = encode(entities)
        files[folder + "map.webp"] = map_image(GRID * CELLS, CELLS, name)
        files[folder + "basemap.webp"] = map_image(320, CELLS, name, watermark="PREVIEW")
    return files


def build_peer(version):
    files = {}
    catalog = [{"id": "peer", "name": "Peer Map", "slug": "peer", "path": "maps/peer/", "z_index": 0}]
    files["manifest.json"] = encode(campaign_manifest("UVTT v2 Conformance Peer", catalog))
    files["preview.webp"] = map_image(512, CELLS, "Peer Map preview")
    folder = "maps/peer/"
    files[folder + "manifest.json"] = encode({
        "format_version": "2.0.0",
        "uvtt_version": "2.0.0",
        "map_name": "Peer Map",
        "resolution": RESOLUTION,
    })
    files[folder + "geometry.json"] = encode({
        "format_version": "2.0.0",
        "resolution": RESOLUTION,
        "geometry": peer_geometry(version),
    })
    files[folder + "entities.json"] = encode(
        landing_only_entities("lz_peer_arrival", "Peer Arrival", (2.0, 2.0))
    )
    files[folder + "map.webp"] = map_image(GRID * CELLS, CELLS, "Peer Map")
    files[folder + "basemap.webp"] = map_image(320, CELLS, "Peer Map", watermark="PREVIEW")
    return files


def main():
    for version in ("v2.0.0", "rc2"):
        target = OUT / version
        target.mkdir(parents=True, exist_ok=True)
        pack(target / "campaign.uvtt2z", build_campaign(version))
        pack(target / "peer.uvtt2z", build_peer(version))
        for name in ("campaign.uvtt2z", "peer.uvtt2z"):
            path = target / name
            print(f"{path.relative_to(OUT.parent.parent.parent)}: {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()

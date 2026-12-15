"""
Fetch real OpenStreetMap buildings, roads, and railways for central Chennai
using the Overpass API (with mirror failover and optional halved-bbox fallback),
and project coordinates to metres from the bbox centre.

Outputs in results/osm/:
  - buildings.json
  - roads.json
  - rail.json
  - meta.json
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
OSM_OUT_DIR = REPO_ROOT / "results" / "osm"

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
]

# Initial central Chennai bbox (Egmore, Anna Salai, Thousand Lights).
INITIAL_BBOX = (13.040, 80.235, 13.085, 80.275)  # (south, west, north, east)
METRES_PER_DEG_LAT = 111320.0
MAX_FILE_BYTES = 19 * 1024 * 1024


def halve_bbox(bbox: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    """Return a bbox with half the width and half the height around the same centre."""
    s, w, n, e = bbox
    lat_c = 0.5 * (s + n)
    lon_c = 0.5 * (w + e)
    half_h = 0.25 * (n - s)
    half_w = 0.25 * (e - w)
    return (
        round(lat_c - half_h, 6),
        round(lon_c - half_w, 6),
        round(lat_c + half_h, 6),
        round(lon_c + half_w, 6),
    )


def build_overpass_query(bbox: tuple[float, float, float, float], timeout_sec: int = 55) -> str:
    """Build Overpass QL query for buildings, roads, and railways inside `bbox`."""
    s, w, n, e = bbox
    box = f"{s},{w},{n},{e}"
    return (
        f"[out:json][timeout:{timeout_sec}];\n"
        "(\n"
        f'  way["building"]({box});\n'
        f'  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential)$"]({box});\n'
        f'  way["railway"~"^(rail|subway|light_rail)$"]({box});\n'
        ");\n"
        "out tags geom;"
    )


def query_overpass_mirror(endpoint: str, query: str, timeout_sec: int = 60) -> tuple[dict, float]:
    """POST an Overpass QL query to `endpoint` with a 60 s timeout."""
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=body,
        headers={
            "User-Agent": "QuantaQrious-QKD/1.0 (Quantum-Learn-A-Thon)",
            "Accept-Encoding": "gzip",
            "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
        },
        method="POST",
    )
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        raw = resp.read()
        encoding = (resp.headers.get("Content-Encoding") or "").lower()
        if "gzip" in encoding or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        data = json.loads(raw.decode("utf-8"))
    elapsed = time.perf_counter() - t0
    return data, elapsed


def parse_height_m(tags: dict) -> float:
    """
    Extract building height in metres from OSM tags:
    `height` -> `building:levels * 3.2` -> default 9.0 m.
    """
    raw_h = tags.get("height")
    if isinstance(raw_h, str):
        m = re.search(r"([0-9]+(?:\.[0-9]+)?)", raw_h.replace(",", "."))
        if m:
            val = float(m.group(1))
            if "ft" in raw_h.lower() or "'" in raw_h:
                val *= 0.3048
            if val > 0.5:
                return round(val, 1)

    raw_lvl = tags.get("building:levels")
    if isinstance(raw_lvl, str):
        m = re.search(r"([0-9]+(?:\.[0-9]+)?)", raw_lvl.replace(",", "."))
        if m:
            levels = float(m.group(1))
            if levels > 0:
                return round(levels * 3.2, 1)

    return 9.0


def project_geometry(
    geom: list[dict], lat0: float, lon0: float, cos_lat0: float
) -> list[list[float]]:
    """Project OSM way geometry into [x, y] metres from bbox centre, rounded to 0.1 m."""
    pts: list[list[float]] = []
    for node in geom:
        lat = node.get("lat")
        lon = node.get("lon")
        if lat is None or lon is None:
            continue
        x = round((float(lon) - lon0) * cos_lat0 * METRES_PER_DEG_LAT, 1)
        y = round((float(lat) - lat0) * METRES_PER_DEG_LAT, 1)
        if not pts or pts[-1][0] != x or pts[-1][1] != y:
            pts.append([x, y])
    return pts


def convert_overpass_elements(
    data: dict, bbox: tuple[float, float, float, float]
) -> tuple[dict, dict, dict]:
    """Convert raw Overpass JSON elements into buildings, roads, and rail dicts."""
    s, w, n, e = bbox
    lat0 = 0.5 * (s + n)
    lon0 = 0.5 * (w + e)
    cos_lat0 = math.cos(math.radians(lat0))

    buildings: list[dict] = []
    roads: list[dict] = []
    rail: list[dict] = []

    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        geom = el.get("geometry") or []
        if not geom:
            continue
        pts = project_geometry(geom, lat0, lon0, cos_lat0)

        if "building" in tags:
            if len(pts) >= 3:
                buildings.append({"h": parse_height_m(tags), "p": pts})
        elif "highway" in tags:
            if len(pts) >= 2:
                roads.append({"k": str(tags["highway"]), "p": pts})
        elif "railway" in tags:
            if len(pts) >= 2:
                rail.append({"k": str(tags["railway"]), "p": pts})

    buildings_obj = {"bbox": list(bbox), "buildings": buildings}
    roads_obj = {"roads": roads}
    rail_obj = {"rail": rail}
    return buildings_obj, roads_obj, rail_obj


def write_compact_outputs(
    buildings_obj: dict,
    roads_obj: dict,
    rail_obj: dict,
    bbox: tuple[float, float, float, float],
    endpoint: str,
    elapsed_sec: float,
    attribution: str,
    out_dir: Path = OSM_OUT_DIR,
) -> dict:
    """Write compact JSON files into `out_dir`, ensuring each file is under 20 MB."""
    out_dir.mkdir(parents=True, exist_ok=True)
    s, w, n, e = bbox
    lat0 = 0.5 * (s + n)
    lon0 = 0.5 * (w + e)

    files = {
        "buildings.json": json.dumps(buildings_obj, separators=(",", ":")),
        "roads.json": json.dumps(roads_obj, separators=(",", ":")),
        "rail.json": json.dumps(rail_obj, separators=(",", ":")),
    }

    sizes: dict[str, int] = {}
    for name, text in files.items():
        raw_bytes = text.encode("utf-8")
        if len(raw_bytes) > MAX_FILE_BYTES:
            raise ValueError(f"{name} size {len(raw_bytes)} exceeds 20 MB limit; halve bbox or tile.")
        (out_dir / name).write_bytes(raw_bytes)
        sizes[name] = len(raw_bytes)

    meta = {
        "bbox": list(bbox),
        "center_lat_lon": [round(lat0, 6), round(lon0, 6)],
        "projection": "equirectangular_metres_from_bbox_center",
        "counts": {
            "buildings": len(buildings_obj["buildings"]),
            "roads": len(roads_obj["roads"]),
            "rail": len(rail_obj["rail"]),
        },
        "file_sizes_bytes": sizes,
        "fetched_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fetch_duration_sec": round(elapsed_sec, 2),
        "source_endpoint": endpoint,
        "attribution": attribution,
    }
    meta_bytes = (json.dumps(meta, indent=2) + "\n").encode("utf-8")
    (out_dir / "meta.json").write_bytes(meta_bytes)
    return meta


def fetch_osm(bbox: tuple[float, float, float, float] = INITIAL_BBOX, out_dir: Path = OSM_OUT_DIR) -> dict:
    """Try Overpass mirrors on `bbox`, then halved bbox if needed."""
    bboxes = [bbox, halve_bbox(bbox)]
    last_error = "unknown error"

    for attempt_bbox in bboxes:
        query = build_overpass_query(attempt_bbox, timeout_sec=55)
        for endpoint in OVERPASS_MIRRORS:
            try:
                print(f"Querying {endpoint} for bbox={attempt_bbox} ...")
                data, elapsed = query_overpass_mirror(endpoint, query, timeout_sec=60)
                if "elements" not in data:
                    last_error = f"{endpoint}: response missing 'elements'"
                    print(f"  WARN: {last_error}")
                    continue
                b_obj, r_obj, rail_obj = convert_overpass_elements(data, attempt_bbox)
                meta = write_compact_outputs(
                    b_obj,
                    r_obj,
                    rail_obj,
                    attempt_bbox,
                    endpoint=endpoint,
                    elapsed_sec=elapsed,
                    attribution="© OpenStreetMap contributors, ODbL",
                    out_dir=out_dir,
                )
                print(
                    f"  OK in {elapsed:.2f}s -> buildings={meta['counts']['buildings']}, "
                    f"roads={meta['counts']['roads']}, rail={meta['counts']['rail']}"
                )
                return meta
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError) as exc:
                last_error = f"{endpoint}: {exc}"
                print(f"  FAILED: {last_error}")
                continue

    raise RuntimeError(f"All Overpass mirrors failed on initial and halved bboxes. Last error: {last_error}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch central Chennai OSM buildings, roads, and railways.")
    parser.add_argument(
        "--bbox",
        nargs=4,
        type=float,
        metavar=("SOUTH", "WEST", "NORTH", "EAST"),
        default=list(INITIAL_BBOX),
        help="Bounding box (south west north east).",
    )
    args = parser.parse_args()
    meta = fetch_osm(tuple(args.bbox))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()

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
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]

# Initial central Chennai bbox (Egmore, Anna Salai, Thousand Lights).
INITIAL_BBOX = (13.040, 80.235, 13.085, 80.275)  # (south, west, north, east)
METRES_PER_DEG_LAT = 111320.0
MAX_FILE_BYTES = 10 * 1024 * 1024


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
                buildings.append({"h": parse_height_m(tags), "t": str(tags["building"]), "p": pts})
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


def _project_point(lat: float, lon: float, lat0: float, lon0: float, cos_lat0: float) -> list[float]:
    """Project a single (lat, lon) point into [x, y] metres from bbox centre, rounded to 0.1 m."""
    x = round((float(lon) - lon0) * cos_lat0 * METRES_PER_DEG_LAT, 1)
    y = round((float(lat) - lat0) * METRES_PER_DEG_LAT, 1)
    return [x, y]


def _element_center_xy(el: dict, lat0: float, lon0: float, cos_lat0: float) -> list[float] | None:
    """Return projected [x, y] for a node or a way/relation with `center` or `geometry`."""
    if "lat" in el and "lon" in el:
        return _project_point(el["lat"], el["lon"], lat0, lon0, cos_lat0)
    center = el.get("center")
    if isinstance(center, dict) and "lat" in center and "lon" in center:
        return _project_point(center["lat"], center["lon"], lat0, lon0, cos_lat0)
    geom = el.get("geometry")
    if isinstance(geom, list) and geom:
        pts = project_geometry(geom, lat0, lon0, cos_lat0)
        if pts:
            mx = round(sum(p[0] for p in pts) / len(pts), 1)
            my = round(sum(p[1] for p in pts) / len(pts), 1)
            return [mx, my]
    return None


def _query_first_working_mirror(query: str, timeout_sec: int = 45) -> tuple[dict, str, float]:
    """Run `query` against the Overpass mirror list, stopping at the first working mirror."""
    last_error = "unknown error"
    for endpoint in OVERPASS_MIRRORS:
        try:
            print(f"Querying {endpoint} ...")
            data, elapsed = query_overpass_mirror(endpoint, query, timeout_sec=timeout_sec)
            if "elements" not in data:
                last_error = f"{endpoint}: response missing 'elements'"
                print(f"  WARN: {last_error}")
                continue
            return data, endpoint, elapsed
        except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError) as exc:
            last_error = f"{endpoint}: {exc}"
            print(f"  FAILED: {last_error}")
    raise RuntimeError(f"All Overpass mirrors failed. Last error: {last_error}")


def _write_json_checked(obj: dict, path: Path) -> int:
    """Write compact JSON and enforce < 10 MB file size."""
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    if len(raw) > MAX_FILE_BYTES:
        raise ValueError(f"{path.name} is {len(raw)} bytes (> 10 MB limit).")
    path.write_bytes(raw)
    return len(raw)


def _load_meta_bbox(out_dir: Path = OSM_OUT_DIR) -> tuple[dict, tuple[float, float, float, float], float, float, float]:
    """Read existing bbox and projection centre from results/osm/meta.json."""
    meta = json.loads((out_dir / "meta.json").read_text(encoding="utf-8"))
    bbox = tuple(float(v) for v in meta["bbox"])
    lat0, lon0 = float(meta["center_lat_lon"][0]), float(meta["center_lat_lon"][1])
    cos_lat0 = math.cos(math.radians(lat0))
    return meta, bbox, lat0, lon0, cos_lat0


def fetch_batch1_layers(out_dir: Path = OSM_OUT_DIR) -> dict:
    """Fetch water, green, and power layers for the exact existing bbox."""
    meta, bbox, lat0, lon0, cos_lat0 = _load_meta_bbox(out_dir)
    s, w, n, e = bbox
    box = f"{s},{w},{n},{e}"

    query = (
        "[out:json][timeout:40];\n"
        "(\n"
        f'  way["natural"="water"]({box});\n'
        f'  relation["natural"="water"]({box});\n'
        f'  way["waterway"~"^(river|canal)$"]({box});\n'
        f'  way["leisure"="park"]({box});\n'
        f'  way["landuse"~"^(grass|forest|recreation_ground)$"]({box});\n'
        f'  way["natural"="wood"]({box});\n'
        f'  way["power"~"^(line|minor_line)$"]({box});\n'
        f'  nwr["power"~"^(substation|tower)$"]({box});\n'
        ");\n"
        "out tags center geom;"
    )
    data, endpoint, elapsed = _query_first_working_mirror(query, timeout_sec=50)

    water_polys: list[dict] = []
    water_lines: list[dict] = []
    green_items: list[dict] = []
    power_lines: list[dict] = []
    power_points: list[dict] = []

    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        etype = el.get("type")

        # 1. Water
        if tags.get("natural") == "water":
            if etype == "way":
                pts = project_geometry(el.get("geometry") or [], lat0, lon0, cos_lat0)
                if len(pts) >= 3:
                    water_polys.append({"p": pts})
            elif etype == "relation":
                for mem in el.get("members") or []:
                    if mem.get("type") == "way" and mem.get("geometry"):
                        pts = project_geometry(mem["geometry"], lat0, lon0, cos_lat0)
                        if len(pts) >= 3:
                            water_polys.append({"p": pts})
        elif tags.get("waterway") in ("river", "canal") and etype == "way":
            pts = project_geometry(el.get("geometry") or [], lat0, lon0, cos_lat0)
            if len(pts) >= 2:
                water_lines.append({"k": str(tags["waterway"]), "p": pts})

        # 2. Green spaces
        green_kind = None
        if tags.get("leisure") == "park":
            green_kind = "park"
        elif tags.get("landuse") in ("grass", "forest", "recreation_ground"):
            green_kind = str(tags["landuse"])
        elif tags.get("natural") == "wood":
            green_kind = "wood"
        if green_kind and etype == "way":
            pts = project_geometry(el.get("geometry") or [], lat0, lon0, cos_lat0)
            if len(pts) >= 3:
                green_items.append({"k": green_kind, "p": pts})

        # 3. Power network
        pwr = tags.get("power")
        if pwr in ("line", "minor_line") and etype == "way":
            pts = project_geometry(el.get("geometry") or [], lat0, lon0, cos_lat0)
            if len(pts) >= 2:
                power_lines.append({"k": str(pwr), "p": pts})
        elif pwr in ("substation", "tower"):
            xy = _element_center_xy(el, lat0, lon0, cos_lat0)
            if xy is not None:
                power_points.append({"k": str(pwr), "x": xy[0], "y": xy[1]})

    sz_water = _write_json_checked({"polygons": water_polys, "lines": water_lines}, out_dir / "water.json")
    sz_green = _write_json_checked({"green": green_items}, out_dir / "green.json")
    sz_power = _write_json_checked({"lines": power_lines, "points": power_points}, out_dir / "power.json")

    meta["counts"]["water_polygons"] = len(water_polys)
    meta["counts"]["water_lines"] = len(water_lines)
    meta["counts"]["green"] = len(green_items)
    meta["counts"]["power_lines"] = len(power_lines)
    meta["counts"]["power_points"] = len(power_points)
    meta["file_sizes_bytes"]["water.json"] = sz_water
    meta["file_sizes_bytes"]["green.json"] = sz_green
    meta["file_sizes_bytes"]["power.json"] = sz_power
    meta["extras_fetched_at_utc"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    meta["extras_endpoint"] = endpoint
    (out_dir / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"Batch 1 OK in {elapsed:.2f}s via {endpoint}: "
        f"water=({len(water_polys)} poly, {len(water_lines)} line), "
        f"green={len(green_items)}, power=({len(power_lines)} line, {len(power_points)} pt)"
    )
    return meta


def fetch_batch2_layers(out_dir: Path = OSM_OUT_DIR) -> dict:
    """Fetch POI points and named road/landmark labels for the exact existing bbox."""
    meta, bbox, lat0, lon0, cos_lat0 = _load_meta_bbox(out_dir)
    s, w, n, e = bbox
    box = f"{s},{w},{n},{e}"

    query = (
        "[out:json][timeout:40];\n"
        "(\n"
        f'  nwr["amenity"~"^(hospital|school|college|police|fire_station)$"]({box});\n'
        f'  nwr["railway"~"^(station|halt|subway_entrance)$"]({box});\n'
        f'  node["highway"="bus_stop"]({box});\n'
        f'  nwr["man_made"~"^(mast|tower)$"]({box});\n'
        f'  way["highway"~"^(primary|secondary)$"]["name"]({box});\n'
        f'  nwr["name"]["tourism"~"^(attraction|museum|monument|gallery)$"]({box});\n'
        f'  nwr["name"]["historic"]({box});\n'
        f'  nwr["name"]["amenity"~"^(hospital|university|college|theatre|townhall)$"]({box});\n'
        f'  nwr["name"]["railway"="station"]({box});\n'
        f'  nwr["name"]["leisure"="park"]({box});\n'
        ");\n"
        "out tags center;"
    )
    data, endpoint, elapsed = _query_first_working_mirror(query, timeout_sec=50)

    pois: list[dict] = []
    seen_pois: set[tuple[str, float, float]] = set()
    road_buckets: dict[tuple[str, str], list[list[float]]] = {}
    landmarks: list[dict] = []
    seen_landmarks: set[tuple[str, str]] = set()

    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        xy = _element_center_xy(el, lat0, lon0, cos_lat0)
        if xy is None:
            continue
        name = str(tags["name"]).strip() if tags.get("name") else ""

        # 4. POIs
        poi_type = None
        amenity = tags.get("amenity")
        railway = tags.get("railway")
        if amenity in ("hospital", "school", "college", "police", "fire_station"):
            poi_type = str(amenity)
        elif railway in ("station", "halt", "subway_entrance"):
            if railway == "subway_entrance" or tags.get("station") == "subway" or tags.get("subway") == "yes":
                poi_type = "metro_station"
            else:
                poi_type = "railway_station"
        elif tags.get("highway") == "bus_stop":
            poi_type = "bus_stop"
        elif tags.get("man_made") in ("mast", "tower"):
            poi_type = "telecom_mast"

        if poi_type:
            key = (poi_type, xy[0], xy[1])
            if key not in seen_pois:
                seen_pois.add(key)
                entry = {"k": poi_type, "x": xy[0], "y": xy[1]}
                if name:
                    entry["n"] = name
                pois.append(entry)

        # 5a. Primary / secondary road names
        if el.get("type") == "way" and tags.get("highway") in ("primary", "secondary") and name:
            road_buckets.setdefault((name, str(tags["highway"])), []).append(xy)

        # 5b. Named landmarks
        lm_kind = None
        if name:
            if tags.get("tourism") in ("attraction", "museum", "monument", "gallery"):
                lm_kind = str(tags["tourism"])
            elif tags.get("historic"):
                lm_kind = "historic"
            elif amenity in ("hospital", "university", "college", "theatre", "townhall"):
                lm_kind = str(amenity)
            elif railway == "station":
                lm_kind = "metro_station" if (tags.get("station") == "subway" or tags.get("subway") == "yes") else "railway_station"
            elif tags.get("leisure") == "park":
                lm_kind = "park"
        if lm_kind and name:
            lm_key = (name, lm_kind)
            if lm_key not in seen_landmarks:
                seen_landmarks.add(lm_key)
                landmarks.append({"n": name, "k": lm_kind, "x": xy[0], "y": xy[1]})

    road_labels = []
    for (rname, rkind), pts in sorted(road_buckets.items()):
        mx = round(sum(p[0] for p in pts) / len(pts), 1)
        my = round(sum(p[1] for p in pts) / len(pts), 1)
        road_labels.append({"n": rname, "k": rkind, "x": mx, "y": my})

    sz_poi = _write_json_checked({"poi": pois}, out_dir / "poi.json")
    sz_labels = _write_json_checked({"roads": road_labels, "landmarks": landmarks}, out_dir / "labels.json")

    meta["counts"]["poi"] = len(pois)
    meta["counts"]["label_roads"] = len(road_labels)
    meta["counts"]["label_landmarks"] = len(landmarks)
    meta["file_sizes_bytes"]["poi.json"] = sz_poi
    meta["file_sizes_bytes"]["labels.json"] = sz_labels
    (out_dir / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"Batch 2 OK in {elapsed:.2f}s via {endpoint}: "
        f"poi={len(pois)}, label_roads={len(road_labels)}, label_landmarks={len(landmarks)}"
    )
    return meta


def add_building_types(out_dir: Path = OSM_OUT_DIR) -> dict:
    """Re-fetch way[building] for the exact existing bbox and add `"t"` (building tag) if < 10 MB."""
    meta, bbox, lat0, lon0, cos_lat0 = _load_meta_bbox(out_dir)
    s, w, n, e = bbox
    query = f'[out:json][timeout:40];way["building"]({s},{w},{n},{e});out tags geom;'
    data, endpoint, elapsed = _query_first_working_mirror(query, timeout_sec=50)

    buildings: list[dict] = []
    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if "building" not in tags:
            continue
        pts = project_geometry(el.get("geometry") or [], lat0, lon0, cos_lat0)
        if len(pts) >= 3:
            buildings.append({"h": parse_height_m(tags), "t": str(tags["building"]), "p": pts})

    sz_bldg = _write_json_checked({"bbox": list(bbox), "buildings": buildings}, out_dir / "buildings.json")
    meta["counts"]["buildings"] = len(buildings)
    meta["file_sizes_bytes"]["buildings.json"] = sz_bldg
    meta["buildings_include_type"] = True
    (out_dir / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Building types OK in {elapsed:.2f}s via {endpoint}: {len(buildings)} buildings ({sz_bldg} bytes)")
    return meta


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch central Chennai OSM buildings, roads, railways, and extra layers.")
    parser.add_argument(
        "--bbox",
        nargs=4,
        type=float,
        metavar=("SOUTH", "WEST", "NORTH", "EAST"),
        default=list(INITIAL_BBOX),
        help="Bounding box (south west north east).",
    )
    parser.add_argument("--batch1", action="store_true", help="Fetch water, green, and power for existing meta.json bbox.")
    parser.add_argument("--batch2", action="store_true", help="Fetch poi and labels for existing meta.json bbox.")
    parser.add_argument("--building-types", action="store_true", help="Add 't' building tag to existing buildings.json.")
    args = parser.parse_args()

    if args.batch1:
        fetch_batch1_layers()
    elif args.batch2:
        fetch_batch2_layers()
    elif args.building_types:
        add_building_types()
    else:
        meta = fetch_osm(tuple(args.bbox))
        print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()

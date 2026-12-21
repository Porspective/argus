"""Build matching periods for the BPS and a regional point-in-polygon index.

Run with a private download directory. Every source is pinned and checked.
The browser needs no mapping/geocoding service to associate a pin with a county.
"""

import argparse
from collections import defaultdict
import csv
import hashlib
import json
import math
from pathlib import Path
from urllib.request import urlopen

import shapefile
from shapely.geometry import shape

HERE = Path(__file__).resolve().parent
LOCK = json.loads((HERE / "housing-inputs.json").read_text())
SCALE = 100_000
TOLERANCE = 0.00065
PERIODS = ["2023", "2024", "2025", "202410", "202510", "202610"]


def read_sources(cache):
    cache.mkdir(parents=True, exist_ok=True)
    for name, entry in LOCK.items():
        path = cache / name
        if not path.exists():
            with urlopen(entry["url"], timeout=90) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise ValueError(f"Unexpected {name} revision. Check agency revisions first.")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
            raise ValueError(f"Different data vintage in {name}")


def totals(path, period):
    """Units in 1, 2, 3–4, 5+ unit buildings. Last value is total reported only."""
    data = {}
    with path.open(newline="", encoding="latin-1") as stream:
        rows = csv.reader(stream)
        next(rows)
        fields = next(rows)
        positions = (7, 10, 13, 16, 19, 22, 25, 28)
        assert len(fields) == 30 and all(fields[i].strip() == "Units" for i in positions)
        for row in rows:
            if not any(s.strip() for s in row):
                continue
            assert len(row) == 30 and row[0] == period
            fips = row[1] + row[2]
            if fips.endswith("000"):
                continue  # Statewide residuals don't belong to any one county.
            assert len(fips) == 5 and fips not in data
            values = [int(row[i]) for i in positions]
            assert min(values) >= 0 and sum(values[:4]) >= sum(values[4:])
            data[fips] = [values[0], values[1] + values[2], values[3], sum(values[4:])]
    return data


def encode(ring):
    # Round to 1e-5 degrees and delta-code subsequent vertices.
    previous = (0, 0)
    result = []
    for lng, lat in list(ring.coords)[:-1]:
        pair = (round(lng * SCALE), round(lat * SCALE))
        if pair != previous:
            result.extend([pair[0] - previous[0], pair[1] - previous[1]])
            previous = pair
    return result


def tile_ids(bounds):
    x0, y0, x1, y1 = bounds
    for x in range(math.floor(x0 / 12), math.floor(x1 / 12) + 1):
        for y in range(math.floor(y0 / 8), math.floor(y1 / 8) + 1):
            yield f"{x}_{y}"


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


def build(cache, output):
    read_sources(cache)
    output.mkdir(exist_ok=True, parents=True)
    series = []
    for period in PERIODS:
        name = f"co{period}a.txt" if len(period) == 4 else f"co{period[2:]}y.txt"
        series.append(totals(cache / name, period))
    rows = set().union(*series)
    boundaries = shapefile.Reader(str(cache / "us.zip"))
    regions = defaultdict(dict)
    examples = {}
    covered = set()
    for record in boundaries.iterShapeRecords():
        meta = record.record
        code = meta.GEOID
        if code not in rows:
            continue
        covered.add(code)
        name = meta.NAMELSAD + ", " + meta.STUSPS
        history = [s.get(code) for s in series]
        original = shape(record.shape.__geo_interface__)
        geometry = original.simplify(TOLERANCE, preserve_topology=True)
        pieces = geometry.geoms if geometry.geom_type == "MultiPolygon" else [geometry]
        for part in pieces:
            path = [encode(ring) for ring in [part.exterior, *part.interiors]]
            box = [round(x * SCALE) for x in part.bounds]
            for key in tile_ids(part.bounds):
                entry = regions[key].setdefault(code, [name, history, []])
                entry[-1].append([box, path])
        # Interior probes from the original geometry, before simplification.
        point = original.representative_point()
        examples[code] = [point.x, point.y]
    assert covered == rows, sorted(rows - covered)
    for key, region in sorted(regions.items()):
        write_json(output / (key + ".json"), dict(sorted(region.items())))
    stats = dict(
        periods=PERIODS,
        covered=len(covered),
        last=len(series[-1]),
        comparison=len(series[-2].keys() & series[-1].keys()),
        complete=len(set.intersection(*(set(s) for s in series))),
        tiles=sorted(regions),
    )
    write_json(output / "index.json", stats)
    write_json(cache / "interior.json", examples)
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source_cache", type=Path)
    parser.add_argument("--out", type=Path, default=HERE.parent / "docs/data/housing")
    args = parser.parse_args()
    build(args.source_cache, args.out)

"""Compare the shared JS reader with Rasterio and PyProj on an independent sample grid."""

import gzip
import json
import math
import sys
import numpy as np
import rasterio as rio
from pyproj import Transformer
from pathlib import Path


def run(split, name, zone, years):
    base = Path(sys.argv[1]) / split / name
    data = np.frombuffer(gzip.decompress(base.with_suffix(".gz").read_bytes()), dtype=np.uint8).reshape(
        (9, 512, 512)
    )
    meta = json.loads(base.with_suffix(".json").read_text())
    g = meta["grid"]
    for year in years:
        url = f"https://io-10m-annual-lulc.s3.us-west-2.amazonaws.com/{zone}_{year}.tif"
        with rio.Env(
            GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
            GDAL_HTTP_TIMEOUT="20",
            GDAL_CACHEMAX=25000000,
            VSI_CACHE="FALSE",
            CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
        ):
            with rio.open("/vsicurl/" + url, overview_level=1) as d:
                t = Transformer.from_crs(3857, d.crs, always_xy=True)
                x, y = Transformer.from_crs(4326, 3857, always_xy=True).transform(g["lon"], g["lat"])
                offsets = np.arange(0, 512, 3) + 0.5 - 256
                ox, oy = np.meshgrid(offsets, -offsets)
                step = 40 / math.cos(math.radians(g["lat"]))
                east, north = t.transform(x + ox * step, y + oy * step)
                i = ((east - d.transform.c) / d.transform.a).astype(int)
                j = ((north - d.transform.f) / d.transform.e).astype(int)
                valid = (i >= 0) & (j >= 0) & (i < d.width) & (j < d.height)
                if name == "Greenwich":
                    valid &= (ox < 0) if zone == "30U" else (ox >= 0)
                left, right = i[valid].min(), i[valid].max()
                top, bottom = j[valid].min(), j[valid].max()
                region = d.read(1, window=((top, bottom + 1), (left, right + 1)))
                vals = region[j[valid] - top, i[valid] - left]
                expected = data[year - 2017, ::3, ::3][valid]
                ok = expected == vals
                print(
                    name, year, zone, len(vals), ok.sum(), ok.mean(), d.crs, d.transform.a, flush=True
                )
                assert ok.mean() > 0.9985


run("test", "Norman", "14S", [2017, 2020, 2024, 2025])
run("test", "Sydney", "56H", [2020, 2025])
run("checks", "Greenwich", "30U", [2025])
run("checks", "Greenwich", "31U", [2025])

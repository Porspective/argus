"""Recreate and verify a published ARGUS scan in a temporary directory.
By default, use the lossless captures in the repository. Add --remote to
read those two observations again from AWS and compare every band.
"""

import argparse
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument(
    "study", choices=["nyc", "berlin", "hk", "austin", "norman", "vegas", "phoenix"]
)
parser.add_argument("--remote", action="store_true")
args = parser.parse_args()
folder = HERE.parent / "docs" / "data" / args.study
meta = json.loads((folder / "frames.json").read_text())
w = meta["grid"]["size"]


def unpack(file):
    with Image.open(file) as im:
        rgb = np.asarray(im)
    assert rgb.shape == (2 * w, w, 3)
    return np.concatenate(
        [np.moveaxis(rgb[:w], 2, 0), np.moveaxis(rgb[w:, :, :2], 2, 0)]
    )


with TemporaryDirectory() as tmp:
    d = Path(tmp)
    inputs = []
    for year in (2019, 2025):
        date = next(
            f["date"] for f in meta["frames"] if f["date"].startswith(str(year))
        )
        decoded = unpack(folder / (date + ".webp"))
        p = d / (date + ".raw")
        if args.remote:
            subprocess.run(["node", HERE / "read.cjs", args.study, date, p], check=True)
            if p.read_bytes() != decoded.tobytes():
                raise ValueError("Satellite source or decoder changed for " + date)
        else:
            decoded.tofile(p)
        inputs.append(p)
    subprocess.run(["node", HERE / "cache.cjs", *inputs, d / "scan"], check=True)
    expected = json.loads((folder / "result.json").read_text())
    observed = json.loads((d / "scan.json").read_text())
    for key in ("count", "total", "offsets", "model"):
        assert observed[key] == expected[key], key
    for key in ("hits", "simple"):
        assert len(observed[key]) == len(expected[key])
        for a, b in zip(observed[key], expected[key]):
            assert a["x"] == b["x"] and a["y"] == b["y"]
            assert abs(a["score"] - b["score"]) < 1e-6
    with Image.open(folder / "result.webp") as im:
        rgb = np.asarray(im)
    regenerated = np.fromfile(d / "scan.rgb", np.uint8).reshape(w, w, 3)
    np.testing.assert_array_equal(regenerated, rgb)
    print(
        args.study,
        observed["count"],
        "flagged. All packed pixels and rankings verified.",
    )

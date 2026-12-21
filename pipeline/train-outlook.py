"""Train and validate the growth ranking. This command never opens the test split.
Run with the same Python environment as learn.py. Export compact numerical trees.
"""

import json, sys, subprocess
from pathlib import Path
import os

for var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[var] = "1"
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

here = Path(__file__).resolve().parent
cache = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2])
splits = json.loads((here / "outlook-cities.json").read_text())
fields = json.loads(
    subprocess.check_output(
        ["node", "-p", "JSON.stringify(require('../docs/growth.js').featuresList)"], cwd=here
    )
)


def data(split):
    assert split in ["train", "validation"]
    stream = subprocess.check_output(["node", str(here / "outlook-bridge.cjs"), str(cache), split])
    data = np.frombuffer(stream, dtype="<f4").reshape(len(splits[split]), len(fields) + 5, 4096)
    places = []
    for j, city in enumerate(splits[split]):
        x = data[j, : len(fields)].T
        mask, y, seen, edge, momentum = data[j, len(fields) :]
        keep = (mask > 0) & (seen >= 0.95 * x[:, fields.index("eligible")])
        places.append((city[0], x[keep], y[keep], seen[keep], edge[keep], momentum[keep]))
    return places


def merit(places, pred):
    rates = []
    for (name, x, y, w, *_), values in zip(places, pred):
        k = int(np.ceil(0.1 * len(values)))
        ix = np.argsort(-values, kind="stable")[:k]
        rate = float(y[ix].sum() / y.sum()) if y.sum() > 0 else 0
        rates.append(rate)
    return round(float(np.mean(rates)), 6)


def compact(model, rate):
    trees = []
    for stage in model._predictors:
        branches = []
        for n in stage[0].nodes:
            if n["is_leaf"]:
                branches.append([-1, round(float(n["value"]), 10)])
            else:
                branches.append(
                    [int(n["feature_idx"]), float(n["num_threshold"]), int(n["left"]), int(n["right"])]
                )
        trees.append(branches)
    return {
        "format": 1,
        "fields": fields,
        "window": "2017-20 to 2022-23",
        "base": float(model._baseline_prediction.ravel()[0]),
        "link": "log" if model.loss == "poisson" else "linear",
        "rate": rate,
        "trees": trees,
    }


fit = data("train")
tune = data("validation")
X, Y, W = [np.concatenate([p[k] for p in fit], axis=0) for k in (1, 2, 3)]
print("Training cells", len(X), "Cities", len(fit), "Tuning", len(tune), flush=True)
print(
    "Prior edge and recent momentum",
    merit(tune, [p[4] for p in tune]),
    merit(tune, [p[5] for p in tune]),
    flush=True,
)
candidates = []
# The winning model is frozen before the 24 test cities are evaluated.
for loss, rate, leaves, rounds in [
    ("poisson", True, 11, 70),
    ("poisson", False, 15, 95),
    ("squared_error", False, 15, 80),
    ("poisson", True, 23, 125),
]:
    model = HistGradientBoostingRegressor(
        loss=loss,
        max_iter=rounds,
        learning_rate=0.075,
        max_leaf_nodes=leaves,
        l2_regularization=0.25,
        min_samples_leaf=160,
        max_bins=127,
        early_stopping=False,
        random_state=1749,
    )
    model.fit(X, Y / W if rate else Y, sample_weight=W if rate else None)
    predicted = [
        np.minimum(
            x[:, fields.index("eligible")],
            np.maximum(0, model.predict(x)) * (x[:, fields.index("eligible")] if rate else 1),
        ).astype("f4")
        for _, x, *rest in tune
    ]
    score = merit(tune, predicted)
    tag = [loss, rate, leaves, rounds]
    print(tag, score, flush=True)
    tree = compact(model, rate)
    candidates.append((score, tree, tag, predicted))
score, tree, tag, predicted = max(candidates, key=lambda x: x[0])
tree["training"] = {
    "places": len(fit),
    "cells": len(X),
    "validation": len(tune),
    "metric": "macro share of new built samples in top decile",
    "results": [[t, s] for s, _, t, _ in candidates],
    "selected": tag,
}
out.write_text(json.dumps(tree, separators=(",", ":")) + "\n")
(cache / "validation-predictions.json").write_text(
    json.dumps({row[0]: p.tolist() for row, p in zip(tune, predicted)}, separators=(",", ":"))
)
print("Frozen model", tag, "validation", score, flush=True)

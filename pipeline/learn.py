"""Reproduce ARGUS using CPU tools, public OSCD archives and the web engine.
Fit and choose cutoffs only on grouped training folds; evaluate separately.
Run from a fresh directory with Images.zip, Train.zip and Test.zip.
"""

import argparse
import hashlib
import io
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SEED = 217
MIRROR = "https://huggingface.co/datasets/hkristen/oscd/resolve/4958d786c1389ede1511d91a6ecf1a75c4074933/Onera%20Satellite%20Change%20Detection%20dataset%20-%20"
DIGEST = {
    "Images": "940b87887511058a933e67cd6d0e43e2eb825a55d8e79a50983dee7f23003656",
    "Train": "89fb54cd12ad0dbea6c447528139dec305b865294215434bf6dd170fb8fd3ca5",
    "Test": "2e195eaa1b788b99fa93ea8073e3780bc0b763000b0c49dbf70548acf1e5d67d",
}


def archive(name, download=False):
    path = Path(name + ".zip")
    if download and not path.exists():
        url = MIRROR + ("Images" if name == "Images" else name + "%20Labels") + ".zip"
        subprocess.run(
            ["curl", "--fail", "-L", "--retry", "2", url, "-o", str(path)], check=True
        )
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != DIGEST[name]:
            raise ValueError("Wrong input file " + name)
    return ZipFile(path)


def data(split, download=False):
    z = archive("Images", download)
    labels = archive(split, download)
    base = "Onera Satellite Change Detection dataset - "
    places = (
        z.read(base + "Images/" + split.lower() + ".txt").decode().strip().split(",")
    )
    for city in places:

        def band(t, k, city=city):
            f = base + f"Images/{city}/imgs_{t}_rect/B{k:02}.tif"
            with Image.open(io.BytesIO(z.read(f))) as im:
                return (
                    ((np.asarray(im, dtype=np.int32) + 12) // 25)
                    .clip(0, 255)
                    .astype("uint8")
                )

        pair = np.stack([band(t, k) for t in (1, 2) for k in (4, 3, 2, 8)])
        f = base + f"{split} Labels/{city}/cm/cm.png"
        truth = np.array(Image.open(io.BytesIO(labels.read(f))).convert("L")) > 127
        assert pair.shape[1:] == truth.shape, city
        yield city, pair, truth


def run_js(mode, pair):
    _, h, w = pair.shape
    p = subprocess.run(
        ["node", str(HERE / "bridge.cjs"), mode, str(w), str(h), "model.json"],
        input=pair.tobytes(),
        capture_output=True,
        check=False,
    )
    if p.returncode:
        raise RuntimeError(p.stderr.decode()[:900])
    arr = np.frombuffer(p.stdout, dtype="<f4").reshape(-1, h * w)
    return json.loads(p.stderr), arr


def cutoff(y, s, wt):
    # All equal scores are included together. Maximize pooled pixel F1
    # with weights that undo per-class sampling, never using a test city.
    k = np.argsort(-s, kind="stable")
    end = np.r_[s[k[:-1]] != s[k[1:]], True]
    tp = np.cumsum(y[k] * wt[k])[end]
    pos = tp[-1]
    f = 2 * tp / (np.cumsum(wt[k])[end] + pos)
    j = np.argmax(f)
    return float(s[k][end][j]), round(float(f[j]), 5)


def fit(download):
    from sklearn.ensemble import HistGradientBoostingClassifier

    rng = np.random.default_rng(SEED)

    def estimator():
        return HistGradientBoostingClassifier(
            learning_rate=0.09,
            max_iter=100,
            max_leaf_nodes=14,
            max_depth=6,
            l2_regularization=5,
            min_samples_leaf=60,
            early_stopping=False,
            random_state=SEED,
        )

    xs = []
    ys = []
    ws = []
    groups = []
    for j, (city, pair, y) in enumerate(data("Train", download)):
        names, arr = run_js("train", pair)
        y = y.ravel()
        for flag, cap in ((0, 35000), (1, 9500)):
            ids = np.flatnonzero(y == flag)
            if not len(ids):
                continue
            sel = rng.choice(ids, min(cap, len(ids)), replace=False)
            xs.append(arr[:, sel].T.copy())
            ys.append(y[sel])
            ws.append(np.full(len(sel), len(ids) / len(sel)))
            groups.append(np.full(len(sel), j % 5))
        print(city, y.size, int(y.sum()), flush=True)
    x = np.concatenate(xs)
    y = np.concatenate(ys)
    weights = np.concatenate(ws)
    group = np.concatenate(groups)
    raw = x[:, -1]
    x = x[:, :-1]
    cv = np.zeros(len(y), dtype=np.float32)
    # Train with square-root weights to modestly upweight rare changes.
    sample = np.sqrt(weights)
    for fold in range(5):
        a = group != fold
        m = estimator().fit(x[a], y[a], sample_weight=sample[a])
        cv[~a] = m.predict_proba(x[~a])[:, 1]
        print("fold", fold, flush=True)
    thresh, cvf = cutoff(y, cv, weights)
    baseline, bf = cutoff(y, raw, weights)
    fit = estimator().fit(x, y, sample_weight=sample)
    trees = []
    for step in fit._predictors:
        trees.append(
            [
                [float(n["value"])]
                if n["is_leaf"]
                else [
                    int(n["feature_idx"]),
                    float(n["num_threshold"]),
                    int(n["left"]),
                    int(n["right"]),
                ]
                for n in step[0].nodes
            ]
        )
    export = {
        "version": "1.0",
        "names": names,
        "bias": float(fit._baseline_prediction[0][0]),
        "threshold": thresh,
        "baseline": baseline,
        "fold_f1": [cvf, bf],
        "trees": trees,
    }
    Path("model.json").write_text(json.dumps(export, separators=(",", ":")) + "\n")
    expected = fit.predict_proba(x[:20000])[:, 1]
    check = np.zeros(len(expected)) + export["bias"]
    for tree in trees:

        def apply(n, ids, tree=tree):
            t = tree[n]
            if len(t) == 1:
                check[ids] += t[0]
                return
            left = x[ids, t[0]] <= np.float64(t[1])
            apply(t[2], ids[left])
            apply(t[3], ids[~left])

        apply(0, np.arange(len(expected)))
    np.testing.assert_allclose(1 / (1 + np.exp(-check)), expected, atol=2e-6)
    print(
        "Trained", x.shape, "Model / RGB cutoffs and CV F1", thresh, baseline, cvf, bf
    )


def metrics(tp, fp, fn, tn, hits, n):
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "hits": hits,
        "slots": n,
        "precision": round(tp / max(1, tp + fp), 5),
        "recall": round(tp / max(1, tp + fn), 5),
        "f1": round(2 * tp / max(1, 2 * tp + fp + fn), 5),
    }


def evaluate(download):
    model = json.loads(Path("model.json").read_text())
    report = {
        "version": model["version"],
        "cities": [],
        "sha256": hashlib.sha256(Path("model.json").read_bytes()).hexdigest(),
    }
    for city, pair, y in data("Test", download):
        peaks, res = run_js("eval", pair)
        row = {"city": city, "pixels": y.size, "changed": int(y.sum())}
        for name, s, threshold in zip(
            ["model", "baseline"], res, [model["threshold"], model["baseline"]]
        ):
            pred = s.reshape(y.shape) >= threshold
            hits = 0
            yy, xx = np.ogrid[: y.shape[0], : y.shape[1]]
            for p in peaks[name]:
                window = (xx - p["x"]) ** 2 + (yy - p["y"]) ** 2 <= 100
                hits += int(np.count_nonzero(window & y) >= 20)
            row[name] = metrics(
                *(
                    int(np.sum(arr))
                    for arr in (pred & y, pred & ~y, ~pred & y, ~pred & ~y)
                ),
                hits,
                5,
            )
        report["cities"].append(row)
        print(
            city,
            "F1 and top 5 hits",
            [(row[k]["f1"], row[k]["hits"]) for k in ("model", "baseline")],
        )
    for key in ("model", "baseline"):
        report[key] = metrics(
            *(
                sum(r[key][field] for r in report["cities"])
                for field in ("tp", "fp", "fn", "tn", "hits", "slots")
            )
        )
        print(key, report[key])
    Path("benchmark.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", choices=["fit", "evaluate"])
    parser.add_argument("--download", action="store_true")
    opts = parser.parse_args()
    (fit if opts.stage == "fit" else evaluate)(opts.download)

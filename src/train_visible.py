"""Train the deployed profile model on browser-visible features.

Run from the repository root:

    python -m src.train_visible --out models/release
    python -m src.train_visible --out models/release --check src/golden.json

The dataset is downloaded at a pinned revision and verified by checksum, the
split and every random seed are fixed, and XGBoost runs single-threaded, so the
same library versions give the same model. With --check, the script fails
unless its predictions on the golden profiles match the stored values, which is
how the Docker build proves it produced the expected model.

Only numpy, pandas, scikit-learn and xgboost are needed, so this runs inside the API image
build without the research dependencies.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from src.features import FEATURE_SCHEMA_VERSION, FEATURES, build_features, dataset_row_to_profile  # noqa: E402

MODEL_VERSION = "2.0.0"
DATASET_REPO = "jonggrang/twitter-human-bots"  # formerly airt-ml/twitter-human-bots
DATASET_REVISION = "0bfc6eece4c1c532f3e2cec75b6f7161c673232c"
DATASET_FILE = "twitter_human_bots_dataset.csv"
DATASET_SHA256 = "b9d97efe538751d8d990cd61cec1661c7cc75bb0a4b1f13dc9ff88115f900a94"
DATASET_URL = f"https://huggingface.co/datasets/{DATASET_REPO}/resolve/{DATASET_REVISION}/{DATASET_FILE}"

SEED = 42
BOT_FPR = 0.02  # share of validation humans allowed at or above the "likely bot" cut
UNCERTAIN_FPR = 0.10  # share of validation humans allowed at or above the "uncertain" cut

PARAMS = dict(
    n_estimators=600,
    max_depth=6,
    learning_rate=0.05,
    subsample=0.8,
    colsample_bytree=0.8,
    min_child_weight=3,
    gamma=0.1,
    random_state=SEED,
    eval_metric="aucpr",
    early_stopping_rounds=50,
    n_jobs=1,
    tree_method="hist",
)

# Missingness patterns the extension can produce. Training sees each one.
MASKS = {
    "all fields": (),
    "no join date": ("account_age_days",),
    "no bio": ("bio",),
    "checkmark unknown": ("verified_type",),
    "no join date or bio": ("account_age_days", "bio"),
    "only counts and handle": ("account_age_days", "bio", "verified_type"),
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def fetch_dataset(path: Path) -> Path:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"downloading {DATASET_URL}")
        urllib.request.urlretrieve(DATASET_URL, path)
    actual = sha256(path)
    if actual != DATASET_SHA256:
        raise SystemExit(f"dataset checksum mismatch: expected {DATASET_SHA256}, got {actual}")
    return path


def feature_matrix(profiles: list[dict], mask: tuple[str, ...] = ()) -> np.ndarray:
    rows = []
    for profile in profiles:
        if mask:
            profile = {**profile, **{field: None for field in mask}}
        rows.append(build_features(profile))
    return np.asarray(rows, dtype=np.float32)


def roc_auc(y: np.ndarray, p: np.ndarray) -> float:
    ranks = pd.Series(p).rank().to_numpy()
    pos = y == 1
    n_pos, n_neg = pos.sum(), (~pos).sum()
    return float((ranks[pos].sum() - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg))


def operating_point(y: np.ndarray, p: np.ndarray, cut: float) -> dict:
    flagged = p >= cut
    tp = int((flagged & (y == 1)).sum())
    fp = int((flagged & (y == 0)).sum())
    fn = int((~flagged & (y == 1)).sum())
    tn = int((~flagged & (y == 0)).sum())
    precision = tp / max(tp + fp, 1)
    recall = tp / max(tp + fn, 1)
    return {
        "threshold": round(float(cut), 4),
        "true_positive_rate": round(recall, 4),
        "false_positive_rate": round(fp / max(fp + tn, 1), 4),
        "precision": round(precision, 4),
        "f1": round(2 * precision * recall / max(precision + recall, 1e-9), 4),
        "confusion_matrix": [[tn, fp], [fn, tp]],
    }


def train(csv_path: Path) -> tuple[xgb.XGBClassifier, dict]:
    df = pd.read_csv(csv_path)
    df = df[df["account_type"].isin(["human", "bot"])].reset_index(drop=True)
    labels = (df["account_type"] == "bot").astype(int).to_numpy()
    profiles = [dataset_row_to_profile(row) for row in df.to_dict("records")]

    order = np.random.RandomState(SEED).permutation(len(df))
    n_train, n_val = int(0.70 * len(df)), int(0.15 * len(df))
    idx = {"train": order[:n_train], "val": order[n_train : n_train + n_val], "test": order[n_train + n_val :]}
    pick = lambda name: [profiles[i] for i in idx[name]]  # noqa: E731

    train_profiles, y_train = pick("train"), labels[idx["train"]]
    x_train = np.vstack([feature_matrix(train_profiles, mask) for mask in MASKS.values()])
    y_train_aug = np.concatenate([y_train] * len(MASKS))
    x_val, y_val = feature_matrix(pick("val")), labels[idx["val"]]

    model = xgb.XGBClassifier(scale_pos_weight=float((y_train == 0).sum() / (y_train == 1).sum()), **PARAMS)
    model.fit(x_train, y_train_aug, eval_set=[(x_val, y_val)], verbose=False)

    val_prob = model.predict_proba(x_val)[:, 1]
    human_val = np.sort(val_prob[y_val == 0])
    bot_cut = float(np.quantile(human_val, 1 - BOT_FPR))
    uncertain_cut = float(np.quantile(human_val, 1 - UNCERTAIN_FPR))

    y_test = labels[idx["test"]]
    test_by_mask = {}
    for name, mask in MASKS.items():
        prob = model.predict_proba(feature_matrix(pick("test"), mask))[:, 1]
        test_by_mask[name] = {
            "roc_auc": round(roc_auc(y_test, prob), 4),
            "likely_bot": operating_point(y_test, prob, bot_cut),
            "uncertain_or_bot": operating_point(y_test, prob, uncertain_cut),
        }

    info = {
        "model_name": "xgboost_visible",
        "model_type": "xgboost",
        "model_version": MODEL_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "features": FEATURES,
        "thresholds": {
            "likely_bot": round(bot_cut, 6),
            "uncertain": round(uncertain_cut, 6),
            "chosen_at_validation_false_positive_rate": {"likely_bot": BOT_FPR, "uncertain": UNCERTAIN_FPR},
        },
        "best_iteration": int(model.best_iteration),
        "split": {"method": "random", "seed": SEED, "train": len(idx["train"]), "val": len(idx["val"]), "test": len(idx["test"])},
        "test_metrics": test_by_mask,
        "dataset": {"repo": DATASET_REPO, "revision": DATASET_REVISION, "file": DATASET_FILE, "sha256": DATASET_SHA256, "license": "CC BY-SA 3.0 as declared on the dataset page"},
        "params": {k: v for k, v in PARAMS.items()},
        "versions": {"python": platform.python_version(), "numpy": np.__version__, "pandas": pd.__version__, "xgboost": xgb.__version__},
    }
    return model, info


def golden_probabilities(model: xgb.XGBClassifier, golden: list[dict]) -> list[float]:
    x = np.asarray([build_features(item["profile"]) for item in golden], dtype=np.float32)
    return [round(float(p), 6) for p in model.predict_proba(x)[:, 1]]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--csv", type=Path, default=Path("data/raw") / DATASET_FILE)
    parser.add_argument("--out", type=Path, default=Path("models/release"))
    parser.add_argument("--golden", type=Path, default=Path(__file__).resolve().parent / "golden.json")
    parser.add_argument("--check", action="store_true", help="fail unless golden predictions match the stored values")
    parser.add_argument("--update-golden", action="store_true", help="write this run's golden predictions back to the golden file")
    args = parser.parse_args()

    model, info = train(fetch_dataset(args.csv))

    golden = json.loads(args.golden.read_text())
    probs = golden_probabilities(model, golden["profiles"])
    for item, prob in zip(golden["profiles"], probs):
        item["probability"] = prob
    info["golden"] = golden["profiles"]

    if args.check:
        expected = {item["name"]: item["probability"] for item in json.loads(args.golden.read_text())["profiles"]}
        bad = [(item["name"], expected.get(item["name"]), item["probability"]) for item in golden["profiles"] if expected.get(item["name"]) is None or abs(expected[item["name"]] - item["probability"]) > 1e-4]
        if bad:
            raise SystemExit(f"golden predictions differ from {args.golden}: {bad}")
        print("golden predictions match")
    if args.update_golden:
        args.golden.write_text(json.dumps(golden, indent=2) + "\n")
        print(f"updated {args.golden}")

    args.out.mkdir(parents=True, exist_ok=True)
    model.save_model(args.out / "model.json")
    (args.out / "model_info.json").write_text(json.dumps(info, indent=2) + "\n")

    t = info["thresholds"]
    print(f"model {MODEL_VERSION}, best iteration {info['best_iteration']}, likely_bot >= {t['likely_bot']:.3f}, uncertain >= {t['uncertain']:.3f}")
    for name, m in info["test_metrics"].items():
        b, u = m["likely_bot"], m["uncertain_or_bot"]
        print(f"  {name:<20} AUC {m['roc_auc']:.3f} | likely_bot TPR {b['true_positive_rate']:.3f} FPR {b['false_positive_rate']:.3f} precision {b['precision']:.3f} | uncertain_or_bot TPR {u['true_positive_rate']:.3f} FPR {u['false_positive_rate']:.3f}")
    print(f"wrote {args.out}/model.json and model_info.json")


if __name__ == "__main__":
    main()

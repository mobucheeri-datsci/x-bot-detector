"""Shared fixtures. The API tests use a small model trained on synthetic data, so
they run without downloading the real dataset."""

from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

import numpy as np
import pytest
import xgboost as xgb

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src.features import FEATURE_SCHEMA_VERSION, FEATURES, build_features  # noqa: E402


def synthetic_profiles(n: int, seed: int = 0) -> tuple[list[dict], np.ndarray]:
    rng = np.random.default_rng(seed)
    profiles, labels = [], []
    for _ in range(n):
        bot = rng.random() < 0.35
        followers = int(rng.lognormal(2 if bot else 7, 2))
        profiles.append({
            "username": ("user" + str(rng.integers(10**7, 10**8))) if bot else "person_" + str(rng.integers(0, 99)),
            "followers_count": followers,
            "following_count": int(rng.lognormal(7 if bot else 5, 1)),
            "statuses_count": int(rng.lognormal(9 if bot else 7, 1)),
            "account_age_days": None if rng.random() < 0.2 else int(rng.integers(30, 5000)),
            "bio": None if rng.random() < 0.2 else ("" if bot and rng.random() < 0.5 else "I like coffee and code"),
            "verified_type": rng.choice(["none", "organization", None]) if not bot else "none",
        })
        labels.append(int(bot))
    return profiles, np.array(labels)


@pytest.fixture(scope="session")
def model_dir(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("model")
    profiles, y = synthetic_profiles(3000)
    x = np.asarray([build_features(p) for p in profiles], dtype=np.float32)
    model = xgb.XGBClassifier(n_estimators=40, max_depth=3, random_state=0, n_jobs=1, tree_method="hist")
    model.fit(x, y)
    model.save_model(out / "model.json")
    golden_profiles, _ = synthetic_profiles(5, seed=1)
    probs = model.predict_proba(np.asarray([build_features(p) for p in golden_profiles], dtype=np.float32))[:, 1]
    info = {
        "model_name": "xgboost_visible",
        "model_version": "test",
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "features": FEATURES,
        "thresholds": {"likely_bot": 0.8, "uncertain": 0.5},
        "golden": [{"name": f"g{i}", "profile": p, "probability": round(float(pr), 6)} for i, (p, pr) in enumerate(zip(golden_profiles, probs))],
    }
    (out / "model_info.json").write_text(json.dumps(info))
    return out


@pytest.fixture()
def client(model_dir, monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setenv("MODEL_DIR", str(model_dir))
    monkeypatch.delenv("API_SECRET", raising=False)
    import api.app as app_module

    app_module = importlib.reload(app_module)
    with TestClient(app_module.app) as test_client:
        yield test_client

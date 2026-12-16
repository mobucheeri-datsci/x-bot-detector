NEW = {"client_version": "1.2.0", "username": "someone", "followers_count": 500, "following_count": 400, "tweet_count": 3000, "account_age_days": 1500, "bio": "hello", "verified_type": "none"}
LEGACY = {"username": "someone", "display_name": "x", "bio": "", "followers_count": 500, "following_count": 400, "tweet_count": 3000,
          "favourites_count": 4500, "listed_count": 0, "account_age_days": 365, "recent_tweets": [], "has_default_avatar": False, "is_verified": True, "url": ""}


def test_health_passes_golden_check(client):
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["golden_check"] == "pass" and body["model_version"] == "test"


def test_predict_new_client(client):
    r = client.post("/predict", json=NEW)
    assert r.status_code == 200
    body = r.json()
    assert body["label"] in {"human", "uncertain", "bot"}
    assert 0 <= body["bot_probability"] <= 1 and body["missing_fields"] == []
    assert body["contributions"] is not None


def test_legacy_placeholders_are_treated_as_unknown(client):
    body = client.post("/predict", json=LEGACY).json()
    assert set(body["missing_fields"]) == {"account_age_days", "bio", "verified_type"}
    assert body["label"] in {"human", "uncertain", "bot"}  # old popup only knows these


def test_organizations_are_not_scored(client):
    body = client.post("/predict", json={**NEW, "verified_type": "organization"}).json()
    assert body["label"] == "organization" and body["display_label"] == "Verified organization"


def test_missing_counts(client):
    body = client.post("/predict", json={"client_version": "1.2.0", "username": "someone"}).json()
    assert body["label"] == "insufficient_data" and body["bot_probability"] is None
    legacy = client.post("/predict", json={"username": "someone", "display_name": "someone"}).json()
    assert legacy["label"] == "uncertain"


def test_validation_rejects_bad_input_without_internals(client):
    for bad in ({**NEW, "followers_count": -1}, {**NEW, "username": "no spaces"}, {**NEW, "bio": "x" * 5000}, {**NEW, "verified_type": "gold"}):
        r = client.post("/predict", json=bad)
        assert r.status_code == 422
        assert "Traceback" not in r.text and "xgboost" not in r.text


def test_batch_limit(client):
    assert client.post("/predict_batch", json={"profiles": [NEW] * 51}).status_code == 422
    assert len(client.post("/predict_batch", json={"profiles": [NEW] * 3}).json()["results"]) == 3


def test_thread_heuristic_is_capped_and_ignores_verification(client):
    r = client.post("/predict_thread_batch", json={"replies": [{"username": "Name12345678", "is_verified": True}, {"username": "jane"}]}).json()["results"]
    assert r[0]["flag"] == "possibly_suspicious" and r[1]["flag"] == "typical"


def test_service_refuses_to_start_without_model(tmp_path, monkeypatch):
    import importlib

    import pytest
    from fastapi.testclient import TestClient

    import api.app as app_module

    monkeypatch.setenv("MODEL_DIR", str(tmp_path))
    app_module = importlib.reload(app_module)
    with pytest.raises(app_module.ModelNotReady):
        with TestClient(app_module.app):
            pass


def test_client_ip_uses_trusted_proxy_entry():
    from types import SimpleNamespace

    from api.app import client_ip

    req = SimpleNamespace(headers={"x-forwarded-for": "1.2.3.4, 9.9.9.9"}, client=None)
    assert client_ip(req) == "9.9.9.9"


def test_explanations_skip_unknown_fields(client):
    body = client.post("/predict", json={**NEW, "account_age_days": None, "bio": None, "verified_type": None}).json()
    named = [e["feature"] for side in ("toward_bot", "toward_human") for e in body["contributions"][side]]
    assert not set(named) & {"account_age_days", "statuses_per_day", "vetted_verification", "has_description", "description_length"}
    assert all(e["value"] != "unknown" for side in ("toward_bot", "toward_human") for e in body["contributions"][side])

import math

from src.features import FEATURES, build_features, dataset_row_to_profile, missing_required


def test_vector_length_and_order():
    vec = build_features({"username": "a_1", "followers_count": 10, "following_count": 5, "statuses_count": 100, "account_age_days": 10, "bio": "hi #x @y example.com", "verified_type": "none"})
    assert len(vec) == len(FEATURES)
    named = dict(zip(FEATURES, vec))
    assert named["statuses_per_day"] == 10
    assert named["followers_to_following_ratio"] == 2
    assert named["screen_name_digits"] == 1 and named["screen_name_has_underscore"] == 1
    assert named["description_hashtag_count"] == 1 and named["description_mention_count"] == 1
    assert named["description_url_count"] == 1
    assert named["vetted_verification"] == 0


def test_unknown_fields_become_nan_but_empty_bio_does_not():
    named = dict(zip(FEATURES, build_features({"username": "a", "followers_count": 1, "following_count": 1, "statuses_count": 1})))
    for name in ("account_age_days", "statuses_per_day", "has_description", "description_length", "vetted_verification"):
        assert math.isnan(named[name]), name
    named = dict(zip(FEATURES, build_features({"username": "a", "followers_count": 1, "following_count": 1, "statuses_count": 1, "bio": ""})))
    assert named["has_description"] == 0 and named["description_length"] == 0


def test_verified_types():
    get = lambda t: dict(zip(FEATURES, build_features({"username": "a", "verified_type": t})))["vetted_verification"]  # noqa: E731
    assert get("organization") == 1 and get("government") == 1 and get("none") == 0
    assert math.isnan(get("blue")) and math.isnan(get(None))


def test_invalid_numbers_are_unknown():
    named = dict(zip(FEATURES, build_features({"username": "a", "followers_count": -5, "following_count": "x", "statuses_count": float("inf")})))
    assert all(math.isnan(named[n]) for n in ("followers_count", "following_count", "statuses_count"))
    assert missing_required({"followers_count": -5, "following_count": 1}) == ["followers_count", "statuses_count"]


def test_dataset_mapping():
    p = dataset_row_to_profile({"screen_name": "abc", "followers_count": 1, "friends_count": 2, "statuses_count": 3, "account_age_days": 4, "description": float("nan"), "verified": True})
    assert p["bio"] == "" and p["following_count"] == 2 and p["verified_type"] == "organization"

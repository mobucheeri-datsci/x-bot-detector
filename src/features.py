"""Profile features shared by training and serving.

This module is the single definition of the model's inputs. Training builds
every row through `build_features`, and the API calls the same function on each
request, so the two cannot drift apart.

Only fields that a browser can read on an X profile page today are used. X no
longer shows likes counts, and the extension cannot see the default theme, so
those fields are left out on purpose.

Verification is handled with care. In the 2020 training data a checkmark meant
an account X had vetted as notable. Today a blue checkmark can be bought, so it
says little. Gold (organization) and grey (government) checkmarks are still
vetted, so they map to the training data's "verified". A blue checkmark maps to
unknown, and no checkmark maps to not verified.

Missing values are passed to the model as NaN. XGBoost learns a default branch
for them, and training adds copies of each row with the optional fields masked,
so the model has seen every missingness pattern it can meet in production.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from typing import Any

FEATURE_SCHEMA_VERSION = "2"

FEATURES: list[str] = [
    "followers_count",
    "following_count",
    "statuses_count",
    "account_age_days",
    "statuses_per_day",
    "followers_to_following_ratio",
    "statuses_to_followers_ratio",
    "statuses_per_day_per_follower",
    "vetted_verification",
    "screen_name_length",
    "screen_name_digits",
    "screen_name_digit_ratio",
    "screen_name_has_underscore",
    "has_description",
    "description_length",
    "description_word_count",
    "description_url_count",
    "description_hashtag_count",
    "description_mention_count",
]

# Fields the extension must supply for a score to be meaningful.
REQUIRED_FIELDS: tuple[str, ...] = ("followers_count", "following_count", "statuses_count")

# Fields that may be unknown. The model scores without them.
OPTIONAL_FIELDS: tuple[str, ...] = ("account_age_days", "bio", "verified_type")

# Checkmark types as the extension reports them, mapped to the training data's meaning.
VERIFIED_TYPES: dict[str, float | None] = {
    "organization": 1.0,  # gold checkmark, vetted business or organization
    "government": 1.0,  # grey checkmark, vetted government or multilateral account
    "blue": None,  # blue checkmark, may be paid, so treated as unknown
    "none": 0.0,  # no checkmark
}

FEATURE_DESCRIPTIONS: dict[str, str] = {
    "followers_count": "followers",
    "following_count": "accounts followed",
    "statuses_count": "posts",
    "account_age_days": "account age",
    "statuses_per_day": "posts per day since joining",
    "followers_to_following_ratio": "followers per account followed",
    "statuses_to_followers_ratio": "posts per follower",
    "statuses_per_day_per_follower": "posting rate relative to followers",
    "vetted_verification": "gold or grey checkmark (vetted by X)",
    "screen_name_length": "length of the handle",
    "screen_name_digits": "digits in the handle",
    "screen_name_digit_ratio": "share of the handle that is digits",
    "screen_name_has_underscore": "handle contains an underscore",
    "has_description": "has a bio",
    "description_length": "length of the bio",
    "description_word_count": "words in the bio",
    "description_url_count": "links in the bio",
    "description_hashtag_count": "hashtags in the bio",
    "description_mention_count": "mentions in the bio",
}

_URL_RE = re.compile(r"https?://\S+|www\.\S+|\b[\w-]+\.(?:com|net|org|io|co|me|ly|link|news|tv)\b", re.IGNORECASE)
_NAN = float("nan")


def _number(value: Any) -> float | None:
    """Return a finite, non-negative float, or None when the value is unknown."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number) or number < 0:
        return None
    return number


def _text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    return str(value)


def build_features(profile: Mapping[str, Any]) -> list[float]:
    """Turn one profile into the model's feature vector, in `FEATURES` order.

    Expected keys: `username`, `followers_count`, `following_count`,
    `statuses_count`, and optionally `account_age_days`, `bio` and
    `verified_type` (a key of `VERIFIED_TYPES`). A missing
    or None value becomes NaN. An empty string bio means the account has no
    bio, while None means the bio could not be read.
    """
    followers = _number(profile.get("followers_count"))
    following = _number(profile.get("following_count"))
    statuses = _number(profile.get("statuses_count"))
    age = _number(profile.get("account_age_days"))
    if age is not None:
        age = max(age, 1.0)
    username = _text(profile.get("username")) or ""
    vetted = VERIFIED_TYPES.get(_text(profile.get("verified_type")) or "")
    bio = _text(profile.get("bio"))

    def ratio(numerator: float | None, denominator: float | None) -> float:
        if numerator is None or denominator is None:
            return _NAN
        return numerator / max(denominator, 1.0)

    statuses_per_day = ratio(statuses, age)
    per_day_per_follower = _NAN if math.isnan(statuses_per_day) or followers is None else statuses_per_day / max(followers, 1.0)

    digits = sum(ch.isdigit() for ch in username)

    if bio is None:
        bio_features = [_NAN] * 6
    else:
        stripped = bio.strip()
        bio_features = [
            float(len(stripped) > 0),
            float(len(stripped)),
            float(len(stripped.split())),
            float(len(_URL_RE.findall(stripped))),
            float(stripped.count("#")),
            float(stripped.count("@")),
        ]

    vector = [
        _NAN if followers is None else followers,
        _NAN if following is None else following,
        _NAN if statuses is None else statuses,
        _NAN if age is None else age,
        statuses_per_day,
        ratio(followers, following),
        ratio(statuses, followers),
        per_day_per_follower,
        _NAN if vetted is None else vetted,
        float(len(username)),
        float(digits),
        digits / max(len(username), 1),
        float("_" in username),
        *bio_features,
    ]
    assert len(vector) == len(FEATURES)
    return vector


def missing_required(profile: Mapping[str, Any]) -> list[str]:
    """Names of required fields that are absent or invalid."""
    return [name for name in REQUIRED_FIELDS if _number(profile.get(name)) is None]


def dataset_row_to_profile(row: Mapping[str, Any]) -> dict[str, Any]:
    """Map a row of the twitter-human-bots CSV onto the profile keys above."""
    return {
        "username": row.get("screen_name"),
        "followers_count": row.get("followers_count"),
        "following_count": row.get("friends_count"),
        "statuses_count": row.get("statuses_count"),
        "account_age_days": row.get("account_age_days"),
        # Legacy verification in 2020 was vetted, which matches today's gold and grey checkmarks.
        "verified_type": "organization" if bool(row.get("verified")) else "none",
        # Empty bios are stored as NaN in the CSV, and every account in it had a readable bio field.
        "bio": "" if _text(row.get("description")) is None else row.get("description"),
    }

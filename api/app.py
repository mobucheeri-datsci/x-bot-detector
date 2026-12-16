"""FastAPI backend for X Bot Detector.

Serves the browser-visible XGBoost profile model built by `src/train_visible.py`.
The service refuses to start unless the model and its metadata are present and
match the feature schema in `src/features.py`, and `/health` re-scores a set of
golden profiles so a broken deployment shows up as unhealthy.

Requests from extension 1.1.0 and earlier carry no `client_version`. Those
versions cannot read the join date, bio or checkmark on X's current pages and
send placeholder values instead, so the API treats those fields as unknown.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import math
import os
import re
import secrets
import sys
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

import numpy as np
import xgboost as xgb
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from src.features import (  # noqa: E402
    FEATURE_DESCRIPTIONS,
    FEATURE_SCHEMA_VERSION,
    FEATURES,
    build_features,
    missing_required,
)

log = logging.getLogger("xbd")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

MODEL_DIR = Path(os.environ.get("MODEL_DIR", Path(__file__).resolve().parent.parent / "models" / "release"))
GOLDEN_TOLERANCE = 1e-4

DISPLAY_LABELS = {
    "bot": "Posts like an automated account",
    "uncertain": "Unclear",
    "human": "Posts like a person",
    "organization": "Verified organization",
    "insufficient_data": "Not enough data",
}


class ModelNotReady(RuntimeError):
    pass


class Scorer:
    """Loads the model once and checks it against its own metadata."""

    def __init__(self, model_dir: Path):
        info_path, model_path = model_dir / "model_info.json", model_dir / "model.json"
        if not info_path.exists() or not model_path.exists():
            raise ModelNotReady(f"model files missing in {model_dir}")
        self.info = json.loads(info_path.read_text())
        if self.info.get("features") != FEATURES or str(self.info.get("feature_schema_version")) != FEATURE_SCHEMA_VERSION:
            raise ModelNotReady("model was trained on a different feature schema than src/features.py")
        self.booster = xgb.Booster()
        self.booster.load_model(str(model_path))
        # Early stopping keeps the trees past the best round in the file. Predict with the
        # best round only, exactly as the training wrapper did.
        best = self.info.get("best_iteration")
        self.iteration_range = (0, int(best) + 1) if best is not None else (0, 0)
        self.bot_cut = float(self.info["thresholds"]["likely_bot"])
        self.uncertain_cut = float(self.info["thresholds"]["uncertain"])
        self.version = self.info["model_version"]
        self.golden_ok, self.golden_detail = self.check_golden()
        if not self.golden_ok:
            raise ModelNotReady(f"golden predictions do not match: {self.golden_detail}")

    def probabilities(self, rows: list[list[float]]) -> np.ndarray:
        matrix = xgb.DMatrix(np.asarray(rows, dtype=np.float32), missing=np.nan)
        return self.booster.predict(matrix, iteration_range=self.iteration_range)

    def contributions(self, row: list[float]) -> np.ndarray:
        matrix = xgb.DMatrix(np.asarray([row], dtype=np.float32), missing=np.nan)
        return self.booster.predict(matrix, pred_contribs=True, iteration_range=self.iteration_range)[0][:-1]

    def check_golden(self) -> tuple[bool, list]:
        golden = self.info.get("golden") or []
        if not golden:
            return False, ["no golden profiles in model_info.json"]
        probs = self.probabilities([build_features(item["profile"]) for item in golden])
        bad = [
            {"name": item["name"], "expected": item["probability"], "got": round(float(p), 6)}
            for item, p in zip(golden, probs)
            if abs(float(p) - float(item["probability"])) > GOLDEN_TOLERANCE
        ]
        return not bad, bad


_scorer: Scorer | None = None


def scorer() -> Scorer:
    if _scorer is None:
        raise HTTPException(status_code=503, detail="model not loaded")
    return _scorer


# ---------------------------------------------------------------- request models

Count = Field(default=None, ge=0, le=10_000_000_000)


class PredictRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    username: str = Field(pattern=r"^[A-Za-z0-9_]{1,50}$")
    client_version: str | None = Field(default=None, max_length=20)
    followers_count: int | None = Count
    following_count: int | None = Count
    tweet_count: int | None = Count
    account_age_days: int | None = Field(default=None, ge=0, le=30_000)
    bio: str | None = Field(default=None, max_length=2_000)
    verified_type: Literal["organization", "government", "blue", "none"] | None = None
    # Sent by extension 1.1.0 and earlier. Accepted so old clients keep working, then ignored.
    is_verified: bool | None = None
    recent_tweets: list[str] | None = Field(default=None, max_length=50)


class Contribution(BaseModel):
    feature: str
    description: str
    value: str
    contribution: float
    percentage: float


class Contributions(BaseModel):
    toward_bot: list[Contribution]
    toward_human: list[Contribution]


class PredictResponse(BaseModel):
    username: str
    bot_probability: float | None
    bot_score: int
    label: str
    display_label: str
    confidence: str
    signals: list[str]
    contributions: Contributions | None = None
    override_applied: str | None = None
    threshold: float
    margin: float
    missing_fields: list[str]
    model_version: str


class BatchRequest(BaseModel):
    profiles: list[PredictRequest] = Field(max_length=50)


class BatchResponse(BaseModel):
    results: list[PredictResponse]


class ThreadReplyRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    username: str = Field(pattern=r"^[A-Za-z0-9_]{1,50}$")


class ThreadReplyResponse(BaseModel):
    username: str
    flag: str
    reasons: list[str]


class ThreadReplyBatchRequest(BaseModel):
    replies: list[ThreadReplyRequest] = Field(max_length=100)


class ThreadReplyBatchResponse(BaseModel):
    results: list[ThreadReplyResponse]


# ---------------------------------------------------------------- scoring

def normalize_request(req: PredictRequest) -> dict[str, Any]:
    """Map a request onto `build_features` keys, treating legacy placeholders as unknown."""
    legacy = req.client_version is None
    age = req.account_age_days
    bio = req.bio
    verified_type = req.verified_type
    if legacy:
        # Extension 1.1.0 sends 365 when it cannot find the join date and an empty bio
        # when it cannot find the bio, which is always the case on X's current pages.
        # Its checkmark detection matched any badge on the page, so it is ignored.
        if age == 365:
            age = None
        if bio == "":
            bio = None
        verified_type = None
    return {
        "username": req.username,
        "followers_count": req.followers_count,
        "following_count": req.following_count,
        "statuses_count": req.tweet_count,
        "account_age_days": age,
        "bio": bio,
        "verified_type": verified_type,
    }


def format_value(name: str, value: float) -> str:
    if math.isnan(value):
        return "unknown"
    if name in ("has_description", "screen_name_has_underscore", "vetted_verification"):
        return "yes" if value > 0.5 else "no"
    if name == "account_age_days":
        return f"{value / 365:.1f} yrs" if value >= 365 else f"{int(value)} days"
    if name in ("followers_count", "following_count", "statuses_count"):
        if value >= 1_000_000:
            return f"{value / 1_000_000:.1f}M"
        if value >= 1_000:
            return f"{value / 1_000:.1f}K"
        return str(int(value))
    if name == "statuses_per_day":
        return f"{value:.1f}/day"
    if name in ("screen_name_length", "description_length"):
        return f"{int(value)} chars"
    if value >= 1_000_000:
        return f"{value / 1_000_000:.1f}M"
    if value >= 1_000:
        return f"{value / 1_000:.1f}K"
    if float(value).is_integer():
        return str(int(value))
    return f"{value:.2f}"


def explain(s: Scorer, row: list[float]) -> Contributions:
    contribs = s.contributions(row)
    ranked = sorted(enumerate(contribs), key=lambda item: abs(item[1]), reverse=True)
    total = sum(abs(c) for _, c in ranked if abs(c) >= 0.01) or 1.0
    toward_bot: list[Contribution] = []
    toward_human: list[Contribution] = []
    for idx, value in ranked:
        if abs(value) < 0.01 or math.isnan(row[idx]):
            # Unknown fields still steer the model, but naming them as a reason confuses people.
            continue
        name = FEATURES[idx]
        entry = Contribution(
            feature=name,
            description=FEATURE_DESCRIPTIONS.get(name, name.replace("_", " ")),
            value=format_value(name, float(row[idx])),
            contribution=round(float(value), 3),
            percentage=round(float(abs(value) / total) * 100, 1),
        )
        target = toward_bot if value > 0 else toward_human
        if len(target) < 4:
            target.append(entry)
        if len(toward_bot) >= 4 and len(toward_human) >= 4:
            break
    return Contributions(toward_bot=toward_bot, toward_human=toward_human)


def signals_for(profile: dict[str, Any], label: str) -> list[str]:
    if label == "organization":
        return ["Verified organization. Accounts like this often post through scheduling tools, so this model does not score them."]
    if label == "insufficient_data":
        return ["Not enough of the profile was visible to score this account."]
    out = []
    followers, following = profile.get("followers_count"), profile.get("following_count")
    statuses, age = profile.get("statuses_count"), profile.get("account_age_days")
    if followers is not None and following is not None and following > 500 and followers < following / 10:
        out.append("Follows many more accounts than follow it back")
    if age is not None and age < 30:
        out.append("Account is less than 30 days old")
    if age and statuses is not None and statuses / max(age, 1) > 50:
        out.append("Posts more than 50 times a day on average")
    if profile.get("bio") == "":
        out.append("No bio")
    if profile.get("account_age_days") is None:
        out.append("Join date not visible, so the score is less certain")
    return out or ["No single strong signal. The score comes from the combination of features."]


def predict_one(s: Scorer, req: PredictRequest) -> PredictResponse:
    profile = normalize_request(req)
    legacy = req.client_version is None
    threshold = (s.bot_cut + s.uncertain_cut) / 2
    margin = (s.bot_cut - s.uncertain_cut) / 2
    missing = missing_required(profile) + [f for f in ("account_age_days", "bio", "verified_type") if profile.get(f) is None]
    base = dict(username=req.username, threshold=round(threshold, 4), margin=round(margin, 4), missing_fields=missing, model_version=s.version)

    if missing_required(profile):
        # Old clients only know human, uncertain and bot.
        label = "uncertain" if legacy else "insufficient_data"
        return PredictResponse(bot_probability=None, bot_score=50, label=label, display_label=DISPLAY_LABELS["insufficient_data"],
                               confidence="low", signals=signals_for(profile, "insufficient_data"), **base)

    row = build_features(profile)
    prob = float(s.probabilities([row])[0])
    if profile.get("verified_type") in ("organization", "government"):
        label = "organization"
    elif prob >= s.bot_cut:
        label = "bot"
    elif prob >= s.uncertain_cut:
        label = "uncertain"
    else:
        label = "human"

    distance = min(abs(prob - s.bot_cut), abs(prob - s.uncertain_cut))
    confidence = "low" if label == "uncertain" else ("medium" if distance < 0.1 else "high")
    return PredictResponse(
        bot_probability=round(prob, 4),
        bot_score=int(round(prob * 100)),
        label=label,
        display_label=DISPLAY_LABELS[label],
        confidence=confidence,
        signals=signals_for(profile, label),
        contributions=explain(s, row),
        **base,
    )


def score_thread_reply(username: str) -> ThreadReplyResponse:
    """Handle-only heuristic kept for extension 1.1.0. Newer versions run their own checks.

    A handle on its own is weak evidence: X suggests name-plus-digits handles to new
    human users. So this never returns more than "possibly_suspicious".
    """
    digits = sum(ch.isdigit() for ch in username)
    reasons = []
    if digits >= 6:
        reasons.append(f"handle contains {digits} digits")
    if re.search(r"\d{8,}$", username):
        reasons.append("handle ends in a long number, like an auto-suggested handle")
    if not reasons:
        return ThreadReplyResponse(username=username, flag="typical", reasons=["no signal in the handle alone"])
    return ThreadReplyResponse(username=username, flag="possibly_suspicious", reasons=reasons)


# ---------------------------------------------------------------- keys and rate limits
# Keys are HMAC-signed with API_SECRET, so they verify without a database. With
# API_SECRET unset (local development) authentication is off. With it set, keys
# are issued and rate limited per key, and keyless requests are rejected only
# once REQUIRE_API_KEY=1, so older extension versions keep working.

API_SECRET = os.environ.get("API_SECRET", "")
REQUIRE_API_KEY = os.environ.get("REQUIRE_API_KEY", "") == "1"
# Number of reverse proxies in front of the app that append to X-Forwarded-For.
TRUSTED_PROXY_HOPS = int(os.environ.get("TRUSTED_PROXY_HOPS", "1"))
KEY_PREFIX = "xbd1"
RATE_LIMITS = {"free": {"per_minute": 60, "per_day": 1000}, "anon": {"per_minute": 60, "per_day": 300}}
REGISTER_LIMIT_PER_HOUR = 5

_rate_buckets: dict[str, dict] = {}
_register_buckets: dict[str, dict] = {}


def _sign(payload: str) -> str:
    digest = hmac.new(API_SECRET.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def issue_api_key(tier: str = "free") -> str:
    payload = f"{tier}.{secrets.token_urlsafe(9)}.{int(time.time())}"
    return f"{KEY_PREFIX}.{payload}.{_sign(payload)}"


def verify_api_key(key: str) -> dict | None:
    parts = key.split(".")
    if len(parts) != 5 or parts[0] != KEY_PREFIX:
        return None
    if not hmac.compare_digest(parts[4], _sign(".".join(parts[1:4]))):
        return None
    return {"tier": parts[1], "key_id": parts[2]}


def _prune(store: dict, max_entries: int, max_age: float) -> None:
    if len(store) <= max_entries:
        return
    cutoff = time.time() - max_age
    for stale in [k for k, v in store.items() if v["seen"] < cutoff]:
        del store[stale]


def client_ip(request: Request) -> str:
    """The address added by the trusted proxy. Entries to its left are client supplied."""
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    if TRUSTED_PROXY_HOPS > 0 and len(forwarded) >= TRUSTED_PROXY_HOPS:
        return forwarded[-TRUSTED_PROXY_HOPS]
    return request.client.host if request.client else "unknown"


def check_rate_limit(bucket: str, tier: str, cost: int = 1) -> None:
    limits = RATE_LIMITS.get(tier, RATE_LIMITS["anon"])
    now = time.time()
    minute, day = int(now // 60), int(now // 86400)
    state = _rate_buckets.get(bucket)
    if state is None:
        _prune(_rate_buckets, 20_000, 86_400)
        state = _rate_buckets[bucket] = {"minute": minute, "minute_count": 0, "day": day, "day_count": 0, "seen": now}
    if state["minute"] != minute:
        state["minute"], state["minute_count"] = minute, 0
    if state["day"] != day:
        state["day"], state["day_count"] = day, 0
    state["seen"] = now
    if state["day_count"] + cost > limits["per_day"]:
        raise HTTPException(status_code=429, detail="daily scan limit reached", headers={"Retry-After": str((day + 1) * 86400 - int(now))})
    if state["minute_count"] + cost > limits["per_minute"]:
        raise HTTPException(status_code=429, detail="too many requests, slow down", headers={"Retry-After": str(max((minute + 1) * 60 - int(now), 1))})
    state["minute_count"] += cost
    state["day_count"] += cost


async def api_key_guard(request: Request, x_api_key: str = Header(default="", alias="X-API-Key")) -> dict:
    if not API_SECRET:
        return {"tier": "free", "bucket": f"ip:{client_ip(request)}"}
    key_info = verify_api_key(x_api_key) if x_api_key else None
    if key_info is None:
        if REQUIRE_API_KEY:
            raise HTTPException(status_code=401, detail="missing or invalid API key")
        return {"tier": "anon", "bucket": f"ip:{client_ip(request)}"}
    return {"tier": key_info["tier"], "bucket": f"key:{key_info['key_id']}"}


# ---------------------------------------------------------------- app

@asynccontextmanager
async def lifespan(app: FastAPI):
    global _scorer
    # Any failure here stops the server, so a broken deployment cannot serve wrong scores.
    _scorer = Scorer(MODEL_DIR)
    log.info("model %s loaded from %s, golden check passed", _scorer.version, MODEL_DIR)
    yield
    _scorer = None


app = FastAPI(title="X Bot Detector API", version="2.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(https://(x|twitter)\.com|chrome-extension://[a-p]{32})$",
    allow_credentials=False,
    allow_methods=["POST", "GET"],
    allow_headers=["Content-Type", "X-API-Key"],
)


@app.middleware("http")
async def request_log(request: Request, call_next):
    # Logs the route, status and latency only. No handles, profile data or addresses.
    request_id = uuid.uuid4().hex[:12]
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        log.exception("request %s %s failed", request_id, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "internal error", "request_id": request_id})
    response.headers["X-Request-ID"] = request_id
    log.info("request %s %s %s %d %.1fms", request_id, request.method, request.url.path, response.status_code, (time.perf_counter() - start) * 1000)
    return response


@app.post("/register")
def register(request: Request) -> dict:
    if not API_SECRET:
        raise HTTPException(status_code=503, detail="registration unavailable")
    ip = client_ip(request)
    now = time.time()
    hour = int(now // 3600)
    state = _register_buckets.get(ip)
    if state is None or state["hour"] != hour:
        _prune(_register_buckets, 5_000, 86_400)
        state = _register_buckets[ip] = {"hour": hour, "count": 0, "seen": now}
    state["seen"] = now
    if state["count"] >= REGISTER_LIMIT_PER_HOUR:
        raise HTTPException(status_code=429, detail="too many registrations from this address", headers={"Retry-After": str((hour + 1) * 3600 - int(now))})
    state["count"] += 1
    return {"api_key": issue_api_key("free"), "tier": "free"}


@app.post("/predict", response_model=PredictResponse)
def predict_endpoint(body: PredictRequest, auth: dict = Depends(api_key_guard)) -> PredictResponse:
    check_rate_limit(auth["bucket"], auth["tier"])
    return predict_one(scorer(), body)


@app.post("/predict_batch", response_model=BatchResponse)
def predict_batch_endpoint(body: BatchRequest, auth: dict = Depends(api_key_guard)) -> BatchResponse:
    check_rate_limit(auth["bucket"], auth["tier"], cost=max(len(body.profiles), 1))
    s = scorer()
    return BatchResponse(results=[predict_one(s, p) for p in body.profiles])


@app.post("/predict_thread_batch", response_model=ThreadReplyBatchResponse)
def predict_thread_batch_endpoint(body: ThreadReplyBatchRequest, auth: dict = Depends(api_key_guard)) -> ThreadReplyBatchResponse:
    check_rate_limit(auth["bucket"], auth["tier"])
    return ThreadReplyBatchResponse(results=[score_thread_reply(r.username) for r in body.replies])


@app.get("/health")
def health() -> JSONResponse:
    if _scorer is None:
        return JSONResponse(status_code=503, content={"status": "unavailable", "model_loaded": False})
    ok, detail = _scorer.check_golden()
    body = {
        "status": "ok" if ok else "degraded",
        "model_loaded": True,
        "model_name": _scorer.info.get("model_name", ""),
        "model_version": _scorer.version,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "golden_check": "pass" if ok else detail,
    }
    return JSONResponse(status_code=200 if ok else 503, content=body)

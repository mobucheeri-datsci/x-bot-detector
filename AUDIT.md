# X Bot Detector: Audit Report

Date: December 16, 2026
Scope: the full repository at commit `3221da6`, the live backend at `mobucheeri-twitter-bot-detector.hf.space`, the files in the Hugging Face Space, and the training dataset.
Status: investigation only. No code was changed.

## Update, December 19, 2026

Three things learned after this report was first written change how parts of it read:

- **CNN is in the training data, labeled "bot".** So are 8 more of the 10 benchmark organizations that appear in the data, among them Reuters, the New York Times and BBC World. Among verified accounts with over 1 million followers that post more than 30 times a day, 57% are labeled bot. Section 2.2's mechanism still holds, since the dropped likes field is what pushed CNN to 89. But the deeper cause is that the data defines "bot" as automated posting, which most large organizations do. Version 2 does not score gold or grey checkmark accounts for this reason.
- **The live page check in section 2.1 was run.** X removed almost all `data-testid` hooks, which confirmed that the profile scraper was half blind and the thread scanner found nothing.
- **Tier 1 status.** Items 1.1 to 1.6, 1.8 and 1.9 are built on branch `mb/tier1-fixes` with tests. Item 1.7 (documentation) is done. Still open:
  - Deploying the backend. It needs the `HF_TOKEN` secret and a merge to `main`.
  - Reading bio and checkmark color, which blocks the 1.2.0 release. Until the checkmark is read, 7 of the 50 benchmark organizations come out "Posts like an automated account".
- **Interface.** The extension's interface was redesigned after this report: a closed-by-default label on profiles, text markers on replies, and no colored verdict badges. The design system is in `DESIGN.md`, and the logo is new. Still unchecked: marker placement on the live x.com, which so far was only tested on fixture pages.

## 0. Executive summary

The project has a good story and real users, but five findings change the priority order of everything else. Each one was reproduced or observed on the live site, not inferred.

1. **The live backend is scoring without its feature scaler, so its output is close to noise.** The model was trained on z-scored features. The scaler statistics live in `data/processed/processed.pt`, which is not in the Space. `api/app.py` silently skips normalization when the file is missing. On the repo's own test split, the deployed model with raw inputs gets ROC-AUC 0.437 and F1 0.012 (versus 0.933 and 0.808 with the scaler). It can never output the BOT label, because its maximum probability is 0.645 and the BOT cut is 0.68. Every one of the 186 users is currently getting scores in a narrow band of roughly 6 to 55 out of 100 regardless of the account.
2. **The CNN and Al Jazeera false flags were not caused by missing follower count or account age.** They were caused by `favourites_count`. The extension sends it, but the API's `PredictRequest` model has no such field, so Pydantic drops it and the model sees 0 likes. With the scaler in place, CNN scores 89 and Al Jazeera 82 with complete follower, age and verified data, and 36 and 19 once a likes value is supplied. The README diagnosis and its first Future Work item point at the wrong cause.
3. **The model depends on fields a browser cannot see.** X no longer shows a likes count on profiles, and the extension never sends location, default theme or default avatar. Restoring the scaler alone would bring back a false positive rate of about 54% on humans, because likes would be 0 for everyone. The model has to be retrained on the fields the extension can actually read.
4. **The headline metrics do not describe real-world performance.** A random split of one August 2020 snapshot gives F1 0.81. A split by account creation date gives ROC-AUC 0.69. The human class is 29% legacy-verified and 23% above 100,000 followers, so ordinary small accounts look like bots to the model (24% false positive rate for unverified humans under 100 followers). The 50-organization benchmark passes only because it bypasses the API schema and injects an invented likes value.
5. **X has removed the page hooks the extension depends on.** A live check on December 16, 2026 found almost no `data-testid` attributes left on X: only two on the whole page, neither relevant. The profile name block, bio, join date, verified badge, post, reply and timeline-cell hooks are all gone, and so are `time[datetime]` elements. Today the extension reads follower, following and post counts and nothing else, so it scores every account as unverified, with no bio and a 365-day age. The thread scanner finds no replies at all. Section 2.1 has the details.

The positive side: the fix path is clear, and it lines up with your requirement that users never run anything themselves. The recommended target is a model that runs inside the extension, shipped through the Chrome Web Store, with no server in the user path at all. Details are in sections 3.3 and 9.

Section 8 covers what is new since the first version and verified against primary sources. That includes X's pay-per-use API (too expensive to call per profile), signals X now shows on its own pages (automated account labels, badge types, "About this account"), small models that run in the browser through Transformers.js v4 and Chrome's built-in Gemini Nano, and 2025 to 2026 research. The most useful paper is a June 2026 study showing account-history features stay robust when LLM bots rewrite their text. It comes with a new manually verified dataset.

### Evidence table

| Claim | How it was checked | Result |
|---|---|---|
| Space has no scaler file | Listed Space files | Only `api/`, `src/`, `models/checkpoints/best_model_info.json`, `xgboost_best.json`. The Space `.gitignore` excludes `*.pt` |
| Live API scores without normalization | Downloaded the deployed model, scored 5 profiles locally with raw inputs, compared with live `/predict` | Exact match to 4 decimals (0.2715, 0.2948, 0.5251, 0.3207, 0.2907) |
| Notebook examples no longer hold live | Sent the notebook's demo profiles to the live API | Notebook 95 BOT is 53 UNCERTAIN live. Notebook 93 BOT is 32 HUMAN live |
| `verified` and default avatar have no effect live | Toggled each on a fixed profile | Identical probability (0.3097) |
| Deployed model equals README model when normalized | Rebuilt the split and scaler from `src/data.py`, scored the test split | F1 0.8076, precision 0.8336, recall 0.7832, AUC 0.9329. Matches README |
| `favourites_count` is dropped | Read live `/openapi.json`, sent the same profile with and without the field | Field absent from schema. Scores identical |
| Dataset facts | Downloaded the CSV and profiled it | See section 4.1 |
| X page hooks are gone | Read-only DOM snippet run on five live pages in a logged-in browser, December 16, 2026 | Only 2 `data-testid` attributes left on each page. No `time[datetime]`. See section 2.1 |

X returns HTTP 403 to automated browsers from the audit environment, so the live page check in section 2.1 was run in your own logged-in browser with a read-only snippet. I could not find when the 92 and 84 scores were observed relative to the Space history. The Space has never contained a scaler file in any of its 10 commits, so those scores were most likely seen against a local backend where `processed.pt` exists.

## 1. Repository overview

| Area | Files | Notes |
|---|---|---|
| Extension (MV3) | `extension/manifest.json`, `background/service-worker.js`, `content/content.js`, `content/thread.js`, `popup/`, `report/` | Plain JavaScript, no build step, no tests |
| Backend | `api/app.py`, `Dockerfile`, `requirements.txt` | FastAPI, one file, 540 lines |
| Training | `src/config.py`, `src/data.py`, `src/train.py`, `src/models.py`, `src/embed_bios.py` | XGBoost plus two neural baselines |
| Evaluation | `src/orgs_eval.py`, `src/mgtab_eval.py`, `notebooks/analysis.ipynb` | Notebook committed with outputs (861 KB) |
| Ops | `.github/workflows/keepalive.yml` | Pings `/health` every 30 minutes. No CI |
| Docs | `README.md`, `PRIVACY.md`, `LICENSE`, issue templates | Two of three issue templates are corrupted YAML |

The git history starts on April 18, 2026 and has 50 commits. The Space was last pushed on December 3, 2026.

## 2. Extension

### 2.1 Do the selectors still match X?

**No.** X blocks automated browsers from the audit environment, so the check was run in your own browser (Brave, logged in, December 16, 2026). It used a read-only DOM snippet on five pages: CNN, Al Jazeera English, a small personal account, a thread with 258 replies opened from the home timeline, and CNN's "About this account" page. A second probe on CNN ruled out a timing problem.

What it found:

- **Almost every `data-testid` attribute is gone.** On every page the whole document had only `premium-signup-tab` and `SearchBox_Search_Input`, plus `editProfileButton` on the user's own profile. `primaryColumn`, `UserName`, `UserDescription`, `UserJoinDate`, `UserLocation`, `UserProfileHeader_Items`, `icon-verified`, `User-Name`, `tweet`, `tweetText` and `cellInnerDiv` all matched nothing, even though the content was on screen.
- **`time[datetime]` is gone too.** Post times appear only as relative text such as "3m" and "17m".
- **Structural hooks that survive:** `article` elements (20 on the thread page), links by `href` pattern (`/{handle}/following`, `/{handle}/verified_followers`, `/{handle}/about`), and visible text.
- **This was observed in one browser on one account.** X may be running an experiment for some accounts. It should be rechecked logged out and in Chrome, but the extension has to survive it either way.

Field by field, against the live page:

| Field | How `content.js` reads it | Live result |
|---|---|---|
| Display name | First `span` in `[data-testid="UserName"]` | **Broken.** Hook gone. Not used by the model |
| Bio | `[data-testid="UserDescription"]` | **Broken.** Hook gone. Every account is sent with an empty bio |
| Followers, following | Every `a[href]` on the page ending in `/followers`, `/verified_followers` or `/following`, keeping the largest number | **Works in English.** Text is "61.6M Followers" and "1,043 Following". The followers link now ends in `/verified_followers` even on accounts with no verified followers. Still unscoped, so other profiles' links can win, and still broken on decimal-comma locales (`parseNumber` turns "63,2 M" into 632M) |
| Post count | Every `span` and `div` whose text matches `<number> posts` | **Works in English.** "430.8K posts" appears in the top bar. Returns 0 in other UI languages and is expensive on long pages |
| Join date | First `span` containing "Joined", then `new Date(text)` | **Broken.** "Joined February 2007" is now the text of a link to `/{handle}/about`, and no `span` matched. Every account falls back silently to 365 days |
| Verified | `[data-testid="icon-verified"]` anywhere in the document | **Broken.** Hook gone, so every account is sent as unverified. Before the change it matched any badge on the page. CNN and Al Jazeera now show a gold (organization) badge, so a yes or no flag also loses the badge type |
| Likes | Invented as `tweet_count * 1.5` | **Confirmed absent.** No likes count on any profile, including the user's own |
| Recent posts | `[data-testid="tweetText"]` | **Broken.** Hook gone. Nothing is sent, which happens to fix the privacy gap in section 6 for now |
| Thread cells | `cellInnerDiv`, then `article[data-testid="tweet"]`, then `User-Name` | **Broken.** All three match nothing. Only a plain `article` selector would still work |
| Thread panel | Injected when `thread.js` starts on a `/status/` URL | **Did not appear** after opening the thread from the home timeline. The manifest match problem in section 2.3 is enough to cause this even before the selectors |
| Score panel placement | After the `UserName` block, else at the top of `main[role="main"]` | `UserName` is gone, so the panel goes to the fallback position if `main` still exists. Not checked |

What the extension sends for CNN today, and what each backend would do with it (deployed model, same feature code):

| Input | Live backend today (no scaler) | If only the scaler file were restored |
|---|---|---|
| CNN as scraped today: 61.6M followers, 1,043 following, 430.8K posts, no bio, unverified, age 365 | 27 | **76 (BOT)** |
| Al Jazeera English as scraped today: 10.1M followers, 76 following, 467.1K posts, same gaps | 26 | **87 (BOT)** |

So simply uploading the missing scaler file would bring back the CNN and Al Jazeera false flags at once. The fix has to be the retrain on visible fields in plan item 1.1, together with new selectors in 1.2.

Other things the live check confirmed:

- **No "Automated by" label** on any of the five pages. That is expected for these accounts and says nothing about how the label is marked up.
- **No Community Note** on the thread checked.
- **"About this account" is a full page at `/{handle}/about`**, reached from the join date link. It is not a popup. Section 8.2 describes it.
- **A new "Born" date** can appear in the header row next to "Joined", and so can a "Work experience" entry. The old `span`-scan for "Joined" could pick up neither reliably. A birth date is personal data and must never be read or sent.

### 2.2 Root cause of the CNN and Al Jazeera false flags

The README says the scraper fails to recover follower count and account age. The data says otherwise. These scores come from the deployed model file with the training scaler applied, using the same feature code as `api/app.py`:

| Input the API receives | CNN | Al Jazeera English |
|---|---|---|
| Benchmark input in `orgs_eval.py` (likes set to 0.4 x posts) | 36 | 19 |
| What the extension intends to send (likes set to 1.5 x posts) | 37 | 19 |
| **What the API actually receives (likes dropped, so 0)** | **89** | **82** |
| Same, and join date missed (age defaults to 365) | 84 | 92 |
| Same, and followers and following missed | 85 | 74 |
| Same, and verified missed | 79 | 70 |
| Header not rendered yet (posts and bio only) | 99 | 98 |
| Popup fallback (username only) | 21 | 21 |

Reported live scores were 92 and 84. The "likes dropped" row reproduces them within 2 to 3 points using approximate follower and post counts.

The chain of causes:

1. `extension/content/content.js:132` invents `favourites_count` because X does not show it.
2. `api/app.py:300` (`PredictRequest`) has no `favourites_count` field. Pydantic ignores unknown fields, so `extract_numeric` reads 0.
3. In training, only 0.9% of humans and 4.9% of bots have 0 likes. Zero likes combined with 400,000 posts is the strongest bot pattern the model knows (`favourites_to_statuses_ratio` is the top bot contributor in the notebook's own crypto bot example).
4. `src/orgs_eval.py` calls `predict()` directly with a Python dict, which bypasses the Pydantic schema, and supplies `max(int(tweets * 0.4), 50)` likes. So the benchmark tests an input that production can never produce. Its conclusion ("the benchmark clears the model") is not valid.
5. The news-organization override at `api/app.py:273` only fires when the bio contains a keyword from a fixed English list and age is above 365. It would not have rescued CNN (the masked bio has no keyword).

Incomplete scraping is still a real problem, but it is a second-order one. The scenarios that do come from scraping:

- `content.js:45` waits a fixed 2 seconds after navigation and scrapes once. There is no wait for the header and no retry. If the header is not rendered, the API receives zeros plus a 365-day age and returns a confident score ("header not rendered" row above).
- Every missing field is replaced by a plausible-looking default (0 followers, 365 days) instead of "unknown". The model cannot tell "missing" from "zero". The 365-day default also fails both `age > 365` checks, so the override and `is_established_account` switch off exactly when data is missing.
- `popup.js:65` scores a bare username with no data at all when the content script does not answer, and shows the result as a real score.

### 2.3 Other functional bugs

| Severity | Where | Problem |
|---|---|---|
| High | `manifest.json` content script 2 | `thread.js` only matches `*/status/*`. Chrome evaluates matches on full page loads, and X is a single-page app. Opening a post from the home timeline never injects the thread scanner. It only works after a hard reload on a post URL |
| High | `api/app.py:492` | Any verified reply author is returned as "typical: verified account". Verification is a paid subscription now, and paid accounts get reply priority, so this exempts a group that reply spam favors |
| High | `api/app.py:498-521` | The reply heuristic is only about digits in the handle. X suggests handles like `Name12345678` to new human users, which scores 4 signals and is labeled "suspicious". No evaluation of this rule exists anywhere in the repo |
| Medium | `thread.js:42-69` | After navigating away from a thread and back, `cleanupPanel` has removed the panel and `resetState` does not recreate it. The observer, scroll listener and 3-second interval keep running forever on non-thread pages |
| Medium | `thread.js:165-208` | A second batch can be sent while the first is in flight with the same handles (likely during a cold start). Totals are then double counted |
| Medium | `thread.js:191-196` | On any failure, including HTTP 429, handles are removed from `pending` and re-added on the next scan. The result is a retry every 2 to 3 seconds with no backoff for as long as the tab is open |
| Medium | `thread.js:107-129` | The original post's author, quoted posts, promoted posts and the "Discover more" posts under a thread are all counted as "replies" |
| Medium | `content.js:30-40` | The reserved-path list is short. Paths such as `/jobs`, `/login`, `/tos` and `/privacy` are treated as usernames. Because `injectRichPanel` falls back to inserting into `main`, a score panel can appear on non-profile pages |
| Medium | `content.js:42-46` | No cancellation. Navigating A to B within 2 seconds scrapes B's page twice, once under A's username. Suspended, protected and nonexistent accounts are scored as if they were empty profiles |
| Low | `service-worker.js:18-30` | Concurrent first requests each call `/register`. The server allows 5 registrations per hour per address |
| Low | `service-worker.js:43` | No request timeout. A sleeping Space leaves the popup on "Analysing profile..." with no end. Non-JSON 503 pages are shown to the user as raw HTML text |
| Low | `popup.js:75-90` | The end-user error tells people to open `chrome://extensions`, reload the extension and read the console |

### 2.4 Security

- `report/report.js:28` writes `threadUrl` from the query string into `innerHTML` without escaping, and `report.js:119` does the same with `r.flag`. The report page is listed in `web_accessible_resources` for `x.com`, so page content on X can open it with crafted data. The default MV3 content security policy blocks script execution, so this is HTML injection on an extension-origin page, not code execution. It is still the first thing a security-minded reviewer will find.
- Report data travels in the URL. The thread URL and every flagged handle end up in browser history.
- Fix for both: have the service worker open the report tab, pass data through `chrome.storage.session`, build the DOM with `textContent`, and delete `web_accessible_resources`.
- `popup.js:250` puts a server-provided string into `innerHTML`. Low risk today, same fix.

### 2.5 Permissions and Manifest V3

- MV3 compliance is fine: service worker, no remote code, no `eval`, default CSP.
- `activeTab` is redundant with the `x.com` host permissions. Chrome Web Store policy asks for the narrowest set and rejects "future proofing".
- The `hf.space` host permission is unnecessary because the server already sends CORS headers for extension origins. It adds a line to the install warning. It disappears entirely with in-extension inference.
- `twitter.com` matches can stay for redirects, but they double the permission surface for little benefit.

### 2.6 Caching and rate of API calls

- No result cache. Every profile visit is a network call, including revisits. `chrome.storage.local` holds only the single last popup result.
- Each profile visit sends one request. Each thread sends a batch per 20 new handles or every 2 seconds, plus the retry loop described above.
- The thread endpoint runs four regular expressions on a string. It does not need a server. Moving it into `thread.js` removes all thread traffic, the latency, and the transfer of every handle the user scrolls past.

## 3. Backend

### 3.1 Review of `api/app.py`

| Topic | Finding |
|---|---|
| Model loading | Missing scaler is silently ignored (`app.py:31-35`, `app.py:257`). This is the cause of the outage in section 0. The service should refuse to start when any artifact is missing or mismatched |
| Health check | `/health` reports `model_loaded: true` while predictions are wrong. The keepalive workflow has been green on a broken service. Health needs a golden-input prediction check |
| Input validation | No bounds. Negative followers produce `inf` and an HTTP 500. A follower count of 10^18 is accepted. `bio`, `recent_tweets` and `username` have no length limits. The batch limit is checked after the whole body is parsed |
| Error handling | `detail=str(e)` returns internal errors to the client. A negative input returned an XGBoost C++ stack trace with library paths |
| Schema | `favourites_count`, `location` and `default_profile` are read by `extract_numeric` but missing from `PredictRequest`. Five accepted fields are never used by the deployed model |
| Rate limiting | In-memory and per-process, reset on every restart. The client address is taken from the first `X-Forwarded-For` value, which the caller controls, so both the per-address limit and the registration limit can be bypassed with a header |
| API keys | HMAC design is sound and stateless. Keys never expire (the embedded timestamp is unused) and cannot be revoked. `REQUIRE_API_KEY` is off, so keys are optional |
| Batching | `/predict_batch` exists and the extension never calls it. `predict()` builds a matrix per row and runs the model twice (probability, then contributions) |
| Concurrency | CPU work runs inside `async def` handlers and blocks the event loop |
| Cold start | The image installs `torch` (CPU wheel, several hundred MB) only to unpickle a file that is not there. `torch.load(..., weights_only=False)` on a data file is also an unsafe pattern. The Space still ships `src/data.py` and `src/models.py` |
| Logging | `print` only. No request IDs, latency, or score distribution, so the scaler regression was invisible |
| Model versioning | None. The response has no model or feature-schema version. `best_model_info.json` has metrics but no data hash, feature list or library versions |
| Deployment | The Space is a hand-maintained copy. Its `requirements.txt`, `.gitignore` and `.dockerignore` differ from the repo. Nothing ties a Space revision to a git commit |
| Misleading output | `generate_signals` can return "Text patterns indicate automated content". The XGBoost model reads no text. `confidence` is distance from the threshold, not a calibrated quantity |
| Framework hygiene | `@app.on_event("startup")` is deprecated in favor of lifespan handlers. API title still says "Twitter Bot Detector API" |
| Tests | None |

### 3.2 The override

`api/app.py:270-277` caps the probability for verified accounts with a keyword bio. It was added after the CNN incident, it reads features by hardcoded index (`raw_numeric[16]`, `[35]`), and on the benchmark it changes 2 of 50 scores without changing a label. It treats a symptom of the likes bug. Once the model is retrained on visible features it should be removed, or replaced by an explicit "large verified organization" abstention that is evaluated.

### 3.3 Should the model run inside the extension?

Yes. This is the single change that best serves both real users and the portfolio, and it satisfies the requirement that nobody runs a server or any code of their own. Users install from the Chrome Web Store and it works, offline included.

| | Remote API (today) | In-extension inference |
|---|---|---|
| User setup | None | None |
| Privacy | Every viewed profile and every handle in every thread goes to a server | Nothing leaves the browser. The privacy policy becomes one page |
| Latency | 100 to 450 ms warm, tens of seconds on a cold Space | Under 5 ms |
| Reliability | Free Space sleeps, in-memory limits reset, keepalive cron required | No moving parts |
| Rate limits, keys, abuse | Needed | Not needed. `/register`, key storage and the 429 path all go away |
| Training and serving skew | Two feature implementations plus a schema in between (the cause of both major bugs) | One feature implementation in the extension, tested against Python with fixtures |
| Model updates | Instant | Requires a store release and review (usually days) |
| Monitoring | Possible but not built | Only through opt-in feedback |
| Model secrecy | Weights are already public in the Space | Public |
| Package size | 60 KB | Plus 0.5 to 3 MB for the model, plus the runtime |

Runtime options for a tree model:

- **ONNX with onnxruntime-web.** `onnxmltools.convert_xgboost` produces a `TreeEnsembleClassifier`, and the WASM backend supports the `ai.onnx.ml` domain. The current WASM binary is about 15 MB, which is five times the size of the model it would run. It needs `wasm-unsafe-eval` in the manifest CSP, a bundled (not remotely loaded) WASM file, and in practice an offscreen document or single-threaded mode because service workers cannot spawn the worker threads it wants. Per-feature contributions (`pred_contribs`) are not available through ONNX and would have to be reimplemented.
- **A small JavaScript tree evaluator over XGBoost's JSON dump.** A few hundred lines with no dependencies and no CSP change. It can also compute per-feature contributions with the same path-attribution logic. It needs careful handling of the base score, the sigmoid and missing-value routing, which is exactly what a parity test suite is for.

Recommendation: export to ONNX in the training pipeline as the versioned interchange artifact and use it in Python parity tests, but ship the JavaScript evaluator for the tree model. Adopt a WASM runtime only when a text model for reply content (sections 4.7 and 8.3) needs it. Transformers.js v4, which runs on ONNX Runtime with WebGPU and a WASM fallback, is the practical choice at that point. This is a more defensible engineering decision to explain in an interview than shipping a 15 MB runtime for 200 trees.

The Hugging Face Space can stay as a public demo and API for the portfolio, fed by the same artifact, but it should not be in the extension's request path.

## 4. Model and data

### 4.1 What the dataset actually is

- The Hugging Face repository has been renamed. `airt-ml/twitter-human-bots` now redirects to `jonggrang/twitter-human-bots`. Its dataset card contains only a license line.
- It appears to be a copy of the Kaggle dataset "Twitter Bots Accounts" (same file name, row count and class counts), which is published as CC0 and credits the Botometer bot repository. The copy was not diffed against the original, and no primary source lists which source datasets were merged. The README's CC BY-SA 3.0 statement follows the Hugging Face tag, which may not be the original terms.
- All 37,438 rows are one snapshot taken on August 18 and 19, 2020. Accounts were created between July 2006 and April 2019. The README's "covers 2018 to 2020" is not accurate.
- Minimum account age is 483 days. **The model has never seen a new account.** Maximum is 5,158 days, so today every account created before late 2012 is outside the training range.
- Humans: 28.9% verified (legacy verification), 23% above 100,000 followers, median 1,046 followers. Bots: 2.5% verified, median 25 followers. "Human" in this data largely means "notable account".
- `location` uses the string "unknown" for 13,023 rows. `src/data.py:59` only fills NaN, so `has_location` is 1 for 99.99% of rows and `profile_completeness` is inflated. In production location is never sent, so the model sees a value that was essentially absent in training.
- `lang` and `geo_enabled` exist in the CSV and are unused.

### 4.2 Training and serving skew

This is the main technical story of the audit. Measured on the repo's test split with the deployed model and the correct scaler:

| Scenario | F1 | ROC-AUC | Humans flagged |
|---|---|---|---|
| All fields present (the README number) | 0.808 | 0.933 | 8.1% |
| Likes missing, as in production | 0.608 | 0.754 | 54.1% |
| Likes, location, theme and avatar missing | 0.601 | 0.744 | 55.2% |
| Same, with account ages moved forward to December 2026 | 0.524 | 0.703 | 37.4% |
| All fields present, ages moved forward only | 0.734 | 0.896 | 6.7% |
| No scaler (what is live today) | 0.012 | 0.437 | 0.3% |

Feature code exists twice (`src/data.py` with pandas, `api/app.py:73` by hand), with a third partial copy in `content.js`. There is no test that the copies agree.

### 4.3 Feature engineering

- 12 of the 37 features are monotonic transforms or reciprocals of others (six log copies, `friends_to_followers_ratio` versus `followers_to_friends_ratio`, `tweets_per_follower` versus `statuses_to_followers_ratio`, which are the same formula). Trees are invariant to monotonic transforms, so these add nothing to XGBoost and dilute the per-feature explanations shown to users.
- Z-scoring is unnecessary for trees. Retraining on raw features gives F1 0.8077 and AUC 0.9330, identical to the scaled model. Removing the scaler removes the artifact that broke production.
- The four account-type features that the README credits for handling organizations add nothing measurable (F1 0.8070 without them, 0.8076 with them).
- Removing `verified` and its derivatives costs nothing on this split (F1 0.8069), which is good news because the meaning of verification changed in 2023.
- `account_age_days` is a collection-time artifact. Yang et al. (2020) exclude it for that reason.
- The bio URL pattern `http|www\.|\.com|\.net` counts ".com" inside ordinary words and email addresses.
- A model restricted to the 31 features the extension can really observe reaches F1 0.773 and AUC 0.910 on the random split. That is the honest ceiling for the current product on this dataset.

### 4.4 Split strategy and leakage

- The split is a single unstratified random 70/15/15 with one seed. No account appears twice (0 duplicate IDs), so there is no row-level leakage.
- The leakage risk is at the source level. If the file is an aggregate of bot-repository datasets, each source is almost entirely one class, and a random split lets the model learn "which source did this come from". The temporal split supports this: training on older accounts and testing on accounts created after December 2015 gives ROC-AUC 0.695 with all features and 0.749 with visible features only, against 0.933 on the random split.
- `src/train.py:383` sorts the models by test-set F1 and saves the winner as "best". That is model selection on the test set. The effect here is small because XGBoost also wins on validation, but a reviewer will notice.
- The test set has been used across several rounds of feature changes (the account-type features were added after deployment and re-scored on the same split).
- 5-fold cross-validation gives F1 0.820 with a standard deviation of 0.004. The bootstrap 95% interval for the reported test F1 is 0.794 to 0.821. The README reports four decimals with no interval, and treats a 0.0025 difference in the SBERT ablation as a regression when it is inside the noise.

### 4.5 Threshold tuning and evaluation

- The threshold (0.58) maximizes F1 on validation. The notebook argues that false positives cost more than false negatives, which calls for a threshold chosen at a fixed false positive rate, not an F1 optimum.
- At 0.58 the model flags 8.1% of humans. In the wild the share of bots among profiles a user opens is well under the 33% in this dataset. With the measured rates, a flag is correct 83% of the time at 33% prevalence, 52% at 10%, 34% at 5% and 16% at 2%. The product shows the same red BOT badge in all of these worlds.
- Recall at a 1% false positive rate is 0.54, and 0.73 at 5%. These are the numbers that matter for a tool that labels people.
- Probabilities are overconfident in the middle because of `scale_pos_weight` (predictions of 0.5 to 0.6 are bots 35% of the time). The UI presents `probability x 100` as a score out of 100 with no calibration step.
- Subgroups: unverified humans with fewer than 1,000 followers are flagged 13.7% of the time, and those with fewer than 100 followers 23.8% of the time, against 0.6% for verified humans. Recall on verified bots is 0.32 (60 accounts).
- The "External Validation on MGTAB" section trains a new model on MGTAB's 788 precomputed features. It shows that XGBoost works on a second dataset. It does not validate the deployed model, and the title suggests it does. The split there is 80/10/10 and the paper's averaging method is unknown, so the comparison to published baselines is loose.
- The notebook still cites "Liu et al." with baselines of about 0.84, 0.86 and 0.89, and says the result "matches" the Random Forest baseline. The README was corrected to Shi et al. with 0.868, 0.783 and 0.904 and says "3 points below". `src/mgtab_eval.py:95-98` prints the old numbers.

### 4.6 Newer datasets and the LLM-era gap

Compiled by a research pass. Licenses should be rechecked on the source pages before any use.

| Dataset | Year | Contents | Access | License | Use here |
|---|---|---|---|---|---|
| TwiBot-22 | 2022 | 1M users, 88M posts, graph | Request by email | CC BY-NC-ND 4.0, research only | Evaluation only. Do not ship weights trained on it |
| MGTAB | 2023 | 10,199 labeled users, features and relations, no raw text | Open link | CC BY-NC-ND 4.0 | Evaluation only (already used) |
| Fox8-23 | 2023 | 1,140 ChatGPT-driven bot accounts and 1,140 humans, up to 200 posts each with profiles | Open on Zenodo | CC BY 4.0 | Best candidate for both profile and text signals. Attribution required |
| BotSim-24 | 2024 | Reddit, 1,000 simulated LLM bots, 1,907 humans | GitHub | None stated | Unclear rights. Evaluation at most |
| TweepFake | 2020 | 25,836 posts, half machine generated (up to GPT-2) | Kaggle | CC BY-NC-SA 4.0 | Pre-LLM generators. Low value |
| MultiSocial | 2024 | 472,097 short social texts, 22 languages, 7 LLMs | Request, academic | Research only, no sharing | Evaluation only if access is granted |
| RAID | 2024 | Millions of generations, includes Reddit, no posts from X | Open | MIT | Useful negative control for text detectors |
| NRP-X | 2026 | Human X posts with synthetic LLM replies | Not checked | Not checked | Closest match to the reply-thread use case. Worth a look |

Three cautions from the literature that should shape the plan:

- Profile-metadata detectors do not transfer across datasets. Yang et al. (AAAI 2020) report cross-dataset AUC that sometimes falls below 0.5. Hays et al. (WWW 2023) show that shallow trees reach near state-of-the-art inside each benchmark and near chance across them, because the benchmarks encode how they were collected.
- Li, Kang and De Bie (arXiv 2612.16595, December 2026) show that on Fox8-23 and BotSim-24 a TF-IDF plus logistic regression baseline reaches AUC 1.00, still 1.00 after self-revealing phrases are removed. A single profile attribute separates the classes too: post count gives AUC 0.955 on Fox8-23, and bio presence gives 0.922 on BotSim-24. The authors tie this to how the bots and humans were collected or generated. A high score on those sets proves little.
- Yang and Menczer found the Fox8 botnet through self-revealing phrases, and report that off-the-shelf LLM-text classifiers failed on those accounts in the wild.

The honest conclusion is that no public dataset will let you claim "detects LLM bots" with a number. The credible portfolio move is leave-one-dataset-out evaluation, a small hand-labeled set of current accounts, and clear language about uncertainty.

### 4.7 Proposed signals for LLM-style replies

What the extension can read in a thread without any extra requests: reply text, reply timestamp (`time[datetime]`), order, handle, display name, badge type, visible engagement counts, links and media, language, and the parent post's text and time.

| Signal group | Examples | Why it is plausible | Cost |
|---|---|---|---|
| Thread-level duplication | Near-identical replies from different accounts in one thread (character shingles, MinHash) | Coordinated reply campaigns reuse templates. Group signals are the direction the field favors | Cheap, local, explainable |
| Timing | Reply latency after the parent post, several accounts replying within seconds, latency shorter than reading time | Automation responds faster and more regularly than people | Cheap, but coarse. X no longer exposes `time[datetime]`, only relative text such as "3m", so latency is known to about a minute for recent replies and less precisely for older ones |
| Relevance | Low lexical or embedding overlap with the parent post, generic praise or agreement that would fit any post | Low-effort engagement farming | Lexical version is cheap. Embedding version needs a small model |
| Self-revealing text | "as an AI language model", prompt fragments, refusal boilerplate | Documented discovery method for Fox8 | Trivial. High precision, low recall |
| Promotion | Link or handle in the reply, crypto and giveaway terms, the same link across accounts | Classic spam | Cheap |
| Account-in-thread | Paid badge plus generic reply, handle pattern, same account replying many times | Combines weak signals | Cheap |
| Cross-thread memory | Local store of hashed reply shingles per handle, to spot the same text across threads | Template reuse over time | Local storage only, nothing transmitted |

Design rules that keep this defensible:

- Present these as "signals seen in this reply" with the evidence, not as a bot verdict. Short-text AI detection is unreliable, and accusing a person is the costly error.
- Score the thread as well as the reply ("7 near-identical replies in this thread") because group evidence is much stronger than any single reply.
- Start with rules and a small linear model on hashed character n-grams. Train on Fox8-23 plus human replies, evaluate leave-one-source-out, and report the result even if it is modest.
- Build a hand-labeled evaluation set of a few hundred current replies. That set is worth more to a reviewer than another benchmark number.
- A learned text encoder is a later step and is the point where onnxruntime-web becomes justified.

## 5. Engineering quality

What a reviewer will notice in the first ten minutes:

| Area | Finding |
|---|---|
| Tests | None, in Python or JavaScript. Both production bugs would have been caught by one end-to-end test that posts a fixture profile and checks the score |
| CI | The only workflow is a keepalive ping. No lint, no tests, no build, no deploy |
| Dependencies | `requirements.txt` has 15 unpinned packages and mixes training, notebook and serving needs (`jupyter`, `seaborn`, `sentence-transformers` in the API image). `ijson` is unused. The Space has a different list. No lock file |
| Packaging | No `pyproject.toml`. Every script edits `sys.path`. Scripts must be run from specific directories |
| Typing and lint | No type hints outside the Pydantic models. No ruff, mypy, eslint or prettier configuration |
| Reproducibility | Seeds are set for the split and XGBoost but not for PyTorch. Model artifacts carry no data hash or library versions. The notebook depends on gitignored artifacts and cannot be rerun from a clean clone without several manual steps. `torch.save` of a dict is the data format |
| Duplication | `train_xgboost` and `train_xgboost_fused` are 80 near-identical lines. Feature logic exists in three places. Reserved-path lists, color maps and `escapeHtml` are copied across four JavaScript files |
| Dead code | The neural inference branch, `prepare_text`, `generate_signals` and `/predict_batch` are unused in production. `TwiBotDataset` is named after a different dataset |
| Config | `src/config.py` imports torch and picks a device at import time, so the API needs torch to read a list of feature names |
| Docker | Installs `git` for no reason, runs as root, copies the whole repo, and the repo has no `.dockerignore` |
| JavaScript | `innerHTML` templates throughout, `console.info` logging in production, magic timeouts, no build or packaging step, no version stamp shared with the backend |
| Repository hygiene | `bug_report.yml` and `inaccurate_score.yml` are corrupted and do not parse as YAML, so two of the three issue forms are broken on GitHub. Ten commits are titled only "README.md". Issue placeholders name a real person's handle, and the notebook names a celebrity as an example, after other commits removed named figures from screenshots |
| Language | The codebase and UI mix British and American spelling ("organisation", "Analysing", "licence") |
| Notebook | The narrative says of a demo profile that "every tweet begins with BREAKING" although no posts are passed in. It cites an SBERT-only F1 of 0.6463 with no code. Section 5's "crypto_gains_2026" example uses a different username and different numbers than section 4. It states that XGBoost was deployed because it has the fewest false positives, while the code picks by F1 |

## 6. Privacy and store compliance

Differences between `PRIVACY.md` and what the code does:

| Policy statement | What the code does |
|---|---|
| Section 2 lists the data read from the page. Post text is not on the list | `content.js:112` reads up to 20 post texts from the profile timeline and sends them to the server on every profile visit. The deployed model does not use them |
| The extension reads only "publicly visible information" and does not access protected accounts "you do not have permission to view" | It reads whatever the logged-in user can see. For a protected account the user follows, the bio and posts are not public and are transmitted |
| Listed count and default avatar status are read | Neither is read. Both are always sent as 0 or false |
| "No data about you" and no "browsing history" | The server receives every profile the user opens and every handle in every thread they scroll, tied to a stable per-install key and an IP address. Chrome Web Store policy classifies "web browsing activity" and "website content" as user data, and counts scraping a visited page as handling it |
| The backend does not persist IP addresses beyond the request | `api/app.py:358-435` keeps IP-keyed rate limit and registration counters in memory for up to a day, and for anonymous requests the bucket key is the IP itself. The retention table says counters are keyed by the anonymous key only |
| The key "identifies an installation, not you" and "cannot be linked" to you | It is a persistent unique identifier that links all of one user's lookups together and arrives with their IP address |
| The cache is "overwritten each time a new profile or thread is analysed" | It is written only when the popup is opened on a profile |
| The only persistence is `chrome.storage.local` | The thread report puts the thread URL and flagged handles into a URL, which goes into browser history |
| Security issues should be reported through public GitHub issues "rather than disclosing it publicly" | A public issue is public disclosure. Enable GitHub private vulnerability reporting and add `SECURITY.md` |
| "The repository is actively monitored" | Worth keeping only if true |

Store-facing points:

- The privacy practices tab in the developer dashboard should declare website content and web browsing activity while the remote API exists. I cannot see what the listing currently declares.
- Limited Use requires an affirmative statement on a page linked from the listing, collection limited to what the single purpose needs, and a prominent description of any feature that uses browsing activity. Sending unused post text fails the minimization test.
- X's Terms of Service prohibit scraping without consent. They do not address an extension that reads the page the user is already viewing. Uploading that content to a server is the riskier pattern, and local inference removes it.
- The extension publishes automated judgments about identifiable people. The policy's GDPR section treats the extension user as the data subject in most places. The account holders being scored are data subjects too, and a wrong public label is the main harm. This is a design point more than a legal one: abstain when data is missing, avoid the word BOT for low-evidence cases, and keep the correction route visible.

With in-extension inference, most of this table disappears: no transmission, no key, no IP handling, no sub-processor.

## 7. README

| Location | Problem |
|---|---|
| "How to Run" items 1 and 2 | Says the extension is pending review and may not be approved. It is published with 186 users. Add the store link and badge, and move manual install to a development section |
| Tagline | "Scores any X profile and tweet thread ... backed by an XGBoost model". Threads use a digit-count rule, not the model |
| Tagline and Dataset | "Trained on 37,438 labelled accounts". Training used 26,206. The rest are validation and test |
| Dataset | Names `airt-ml/twitter-human-bots`, which now redirects to `jonggrang/twitter-human-bots`. "Covers 2018 to 2020" should read: accounts created 2006 to 2019, one snapshot from August 2020. Provenance and license need the caveats from section 4.1 |
| Feature Engineering | "z-score normalised with a scaler fit on the training split" is true of training and false of the deployed service |
| Post-Deployment Benchmark | The conclusion that the benchmark "clears the model and points at the DOM scraping path" is wrong (section 2.2). The benchmark feeds an invented likes value through a path production does not use |
| Limitations | "The live extension's only observed misclassifications ... trace to incomplete DOM scraping" has the wrong cause, and "only" is not supportable without any monitoring |
| Future Work 1 | "Recovering follower count and account age from X's hover cards would resolve the Al Jazeera and CNN errors". It would not |
| External Validation on MGTAB | The section title overstates what was done. The notebook contradicts the README's citation and baseline numbers |
| Ablation | A 0.0025 F1 difference is reported as a regression. It is inside the noise |
| Training Pipeline step 9 | Lists `/predict` and `/predict_batch`. The extension uses `/predict`, `/predict_thread_batch` and `/register` |
| Problem Statement | "None of them run inside the browser" is a strong claim about other tools and should be checked or softened |
| Evaluation | No confidence intervals, no false positive rate, no statement of the operating point's meaning for users |
| Run locally | Suggests editing `apiBase` to use localhost. Fine for development, but the README should say clearly that users never need this |
| Whole document | British spelling throughout. No architecture diagram, no model card, no changelog, no demo GIF, no badges. For a hiring manager the first screen should show what it does, a visual, the install link and the two or three most honest numbers |

## 8. What is new since the first version

The first version was built in April 2026 on a 2020 dataset and an April 2026 view of the tooling. This section covers resources that are new since then, or that were not used, and that can help now. Every item below was checked against a primary source (paper abstract, official documentation, model card or repository) by a separate verification pass. Items that could not be confirmed are labeled.

Constraint applied throughout: users install from the Chrome Web Store and nothing else. Anything that needs a user to run code, hold an API key or start a local server was ruled out. A server run by you is allowed but optional, and on-device options are preferred.

### 8.1 Services and APIs

| Resource | What it is now | Usable here? |
|---|---|---|
| X API, pay-per-use | Since February 6, 2026, X bills per resource returned: $0.010 per user read, $0.005 per post read, deduplicated within each UTC day. Legacy Basic and Pro plans were migrated to pay-per-use during 2026, so only pay-per-use and Enterprise remain. The v2 user object has `created_at`, `public_metrics` (including `like_count`), `verified_type`, `is_identity_verified`, `parody`, `affiliation` and `subscription_type`. It has no "About this account" fields | **Not per profile.** 1,000 users opening 300 distinct profiles a day each is about $3,000 a day. Possible as an opt-in "check this account" button behind your own cached backend with a daily cap. Its real value is offline: collecting a fresh, labeled evaluation set with exact `like_count` and `verified_type`. The Developer Agreement (updated April 27, 2026) bans training foundation or frontier models on X Content (III.A(k)) and deriving non-public information about users (III.A(g)). A small XGBoost classifier is neither, but read the agreement before relying on that |
| Botometer X | Archival mode. Returns precomputed scores from data collected before June 2023, through RapidAPI | No. Every account created after mid-2023, including most current reply bots, has no score |
| Bot Sentinel | X announced in August 2022 that it would revoke Bot Sentinel's API access. I found no public scoring API since | No (unverifiable as of December 2026) |
| AI text detection APIs | Pangram charges $0.05 per 100 words. Sapling charges $5 per million characters. Pangram's terms limit use to "internal business use". Sapling's terms require you to warrant rights to submitted content and take a broad license to it | No. Every reply in every thread would leave the device, the cost recurs, and the terms do not fit a public extension sending other people's posts |
| X Terms of Service (effective October 9, 2026) | Scraping "in any form" without consent is prohibited. Liquidated damages apply above 1,000,000 posts accessed in 24 hours | Reading the page a user is already viewing is not addressed. Uploading that content is the riskier pattern, which supports on-device inference |

### 8.2 Signals X now shows on its own pages

These need no API and fit on-device processing. Selectors must be checked in a logged-in browser.

| Signal | Status | How to use it |
|---|---|---|
| "About this account" (rolled out from November 21, 2025) | Shows the country or region an account is based in, username change count and date of the last change, original join date, and how the user connects (for example an app store). It opens when the user clicks the "Joined" date. **Live check, December 16, 2026:** it is a full page at `/{handle}/about`, not a popup. For CNN it showed four labeled rows: "Date joined: February 2007", "Account based in: United States" (with a warning icon whose tooltip was not read), "Verified: Since October 2012" (linking to X's help page) and "Connected via: Web". No username-change row appeared for CNN. Around November 24, 2025, X said location data is not accurate for all profiles because of an older IP database, and that some old accounts show a wrong creation country. Human Rights Watch raised safety concerns | Read it only when the user opens the page themselves. Its labeled rows are plain text, which makes it a more stable source than the profile header for join date and verified-since date. "Verified since" separates legacy verification (before 2023) from paid verification. Calling X's internal endpoints to fetch it automatically would break the terms and is fragile. Show username changes as a fact, never as a verdict. Do not use country as a model feature: it is inaccurate, and scoring people by country is a fairness and safety problem |
| Automated account label ("Automated by @handle") | Shown on the profile under the name. According to X's help pages it is part of a test program that operators join by invitation (help page returned 403, confirmed through search snippets only) | A strong, cheap, honest signal when present. Show "This account says it is automated" and skip the model |
| Verification type | Badge colors and types (paid, organization, government) are in the DOM and in the API as `verified_type` | Replace the single `verified` flag with the badge type. Treat paid verification as neutral, not human |
| Community Notes on posts | Notes render on posts in the DOM. Daily data snapshots are public as TSV files. The scoring code is Apache-2.0, but no data license is stated | Show "this post has a Community Note" in the thread panel. The bulk data is a possible research source once its terms are checked |
| Likes | Made private on June 12, 2024. The Likes tab is gone from other users' profiles. The API still exposes `like_count` | Confirms the root cause in section 2.2. Likes must be removed from the on-device model |

### 8.3 Models that can run in the browser

| Model | License | Size | Use |
|---|---|---|---|
| `Xenova/all-MiniLM-L6-v2` (quantized ONNX) | Apache-2.0 | 23 MB | Sentence embeddings for reply relevance to the parent post and near-duplicate detection across replies. Small enough to bundle or download on first use |
| `Xenova/multilingual-e5-small` (quantized ONNX) | MIT upstream (no license on the Xenova repo) | 118 MB | Multilingual alternative. The size comes from its large vocabulary. Better as an opt-in download |
| `onnx-community/tmr-ai-text-detector-ONNX` | MIT | 126 MB (int8) | RoBERTa-base AI text detector. Its card reports RAID AUROC 99.28% and TPR 90% at 1% FPR (self-reported), and warns of higher false positives on short and casual text. Only as an opt-in download, aggregated over several replies by the same account, never shown for a single reply |
| `fakespot-ai/roberta-base-ai-text-detection-v1` | Apache-2.0 | 125M parameters, no official ONNX | Alternative detector. Card says accuracy improves with longer text |
| `desklib/ai-text-detector-v1.01` | MIT | 434M parameters | Claims a top RAID position as of February 2025. Too large for an extension. Useful as a stronger offline labeler when building evaluation data |
| `SuperAnnotate/ai-detector` | SAIPL, a custom copyleft license with an AGPL-like network clause | 354M parameters | Avoid. The license would reach into the extension |
| `roberta-base-openai-detector`, `chatgpt-detector-roberta` | MIT, and no license respectively | 125M parameters | Avoid. Trained on GPT-2 output and on 2023 ChatGPT answers. Outdated, and one has no license |
| X bot models on Hugging Face (for example `junaid1993/distilroberta-bot-detection`, `nahiar/twitter-bot-detection`, `prithivMLmods/x-bot-profile-detection`) | Various | Small | None reports evaluation on TwiBot-22 or newer data. Not credible to ship. One is an avatar-image classifier |

Runtimes:

- **Transformers.js v4** (announced February 9, 2026, latest 4.3.2 from October 2026) has a WebGPU runtime rewritten with the ONNX Runtime team, falling back to WASM. WebGPU has worked in extension service workers since Chrome 124. It is the practical way to run the embedder and the detector above.
- **Chrome built-in Prompt API (Gemini Nano)** is available to extensions from Chrome 138. It needs 22 GB of free disk and either more than 4 GB of GPU memory or 16 GB of RAM with 4 cores. It is desktop only and supports English, Japanese, Spanish, German and French output. It costs nothing to ship because the browser supplies the model. It is suited to an optional "explain these signals" feature on capable machines, not to the core score.
- **Packaging rule:** WASM and JavaScript must ship inside the package, and `wasm-unsafe-eval` is allowed in the extension CSP. Chrome's policy says data such as JSON is not remote code. Downloading model weights at runtime is a reasonable reading of that rule, but the policy does not mention weights by name. Bundling the 23 MB embedder avoids the question.

### 8.4 Research from 2025 and 2026 that applies

| Paper | Finding | What it means here |
|---|---|---|
| Katyal, "Account-History Features for Social Bot Detection in the Era of Large Language Models", arXiv 2606.26127 (June 2026). Code MIT, data on Zenodo | On 2,432 manually verified X accounts, an account-history random forest reaches ROC-AUC 0.977 against 0.830 for content features. When bot posts are rewritten to look human, content AUC drops to 0.785. Under aggressive feature perturbation it drops to 0.466. The account-history model barely moves | Supports keeping the profile model as the backbone, rebuilt on what the browser sees. The dataset is a 2026, manually verified evaluation set you did not have in April. Check the Zenodo license before use |
| Li, Kang and De Bie, "Current Data and Evaluation Practice Fail to Show Whether Content-Based Detection of LLM-Era Bots Works", arXiv 2612.16595 (December 2026) | No existing dataset meets their four criteria for a valid benchmark. Trivial baselines saturate Fox8-23 and BotSim-24. Text signal should be reported as a function of how many posts are scored per account | Report reply signals by number of replies seen per account, and do not claim LLM detection from Fox8-23 results |
| Trokhymovych, Baeza-Yates, Flammini, Saez-Trumper and Menczer, "Adversarial Creation and Detection of AI-Generated Social Bot Content", arXiv 2606.07219 (June 2026) | Training on adversarial impersonation data (paired human and AI messages, multilingual) gives detectors that beat content-based bot detectors out of distribution | The most relevant approach for the reply text model. Check whether the data is released |
| Dawkins, Fraser and Kiritchenko, "When Detection Fails", ACL Findings 2025, arXiv 2506.09975 | Detection of AI-written social posts drops sharply when the attacker uses a fine-tuned model the defender has not seen. 505,159 generated posts | Expect text detectors to be evaded. Present text as one weak signal |
| Zhao and Qi, "MAG-Bot", arXiv 2608.16908 (July 2026) | Zero-shot LLM auditing of TwiBot-22 dossiers misses sparse accounts and coherent personas. A multi-agent setup raises F1 from 0.675 to 0.803 | An LLM judge alone is weak. Do not make Gemini Nano the scorer |
| Wang et al., "TRACE-Bot", arXiv 2604.02147 (April 2026) | Fusing behavioral features with AI text detector scores reaches 97.5% to 98.5% accuracy on two LLM bot datasets | Supports combining profile and text signals. Given the Li et al. critique, treat those accuracy numbers as dataset-specific |
| Ng and Carley, "Are LLM-Powered Social Media Bots Realistic?", SBP-BRiMS 2025, arXiv 2508.00998 | LLM bots differ from both older bots and humans in network and linguistic features | Older bot data does not represent LLM bots. Another reason the 2020 dataset cannot be the only source |
| Pante, Axelrod, Flammini, Menczer, Ferrara and Luceri, arXiv 2502.17344 (2025) | Claims of coordination fall apart without a control dataset of organic activity | Thread-level duplicate and timing signals need thresholds calibrated on ordinary threads, or they will flag memes and fan replies |
| Iannucci, Muratore, Matakos and Kivela, arXiv 2512.19677 (December 2025) | Time-decayed, multiplex co-action networks (retweets, hashtags, mentions, URLs) detect coordination | The time-decay idea transfers to reply timing within a thread. The paper itself does not model co-replies |
| Rodic, "Social Media Bot Detection Research: Review of Literature", arXiv 2503.22838 (March 2025) | Review of 49 studies | Useful background citation. I found no dedicated survey of LLM-era bot detection |

### 8.5 What to adopt, and what not to

Adopt, in order of value to users:

1. X's own signals from the page: automated label, badge type, Community Notes, and "About this account" when the user opens it. Shown as facts. Low effort.
2. A rebuilt profile model on browser-visible account-history features, evaluated also on the Katyal 2026 dataset. Medium effort.
3. On-device thread analysis with the 23 MB MiniLM embedder through Transformers.js: near-duplicate replies across accounts, replies arriving seconds after the post, generic replies with low relevance to the parent. Thresholds set on a control set of ordinary threads. Medium effort.
4. An opt-in AI text signal with the 126 MB `tmr` detector, aggregated per account over several replies and never shown for one reply. Medium effort, high false positive risk.
5. An optional Gemini Nano "explain this" feature on machines that support it. Low to medium effort. Optional by design.
6. Evaluation that follows the 2026 critiques: results by number of posts, leave-one-dataset-out, and a hand-labeled current set. Medium effort, high portfolio value.

Do not adopt: Botometer X (data ends in 2023), per-profile X API calls (cost), paid AI text APIs (cost, privacy and terms), existing Hugging Face bot models (no credible evaluation), and the country field as a model feature.

## 9. Prioritized upgrade plan

Ranking rule: effect on real users first, then portfolio value. Design constraint from you: the result must be fully deployed. Users install from the Chrome Web Store and nothing else. No local server, no localhost, no setup. The plan reaches that by moving inference into the extension in Tier 2, so the hosted backend stops being a dependency at all.

### Tier 1: quick fixes (days)

| # | Item | Files | Expected impact | Risk |
|---|---|---|---|---|
| 1.1 | **Restore meaningful scores.** Retrain XGBoost on raw (unscaled) features restricted to what the extension can see, save the feature list and version inside the model metadata, and deploy it to the Space. Use only fields the new selectors in 1.2 can read reliably today: followers, following, posts, join date and handle, with bio and badge type added only once 1.2 recovers them. Do not just upload the missing scaler file: on today's page that would score CNN 76 and Al Jazeera 87, both BOT (section 2.1). Make the API refuse to start if any artifact is missing. Add a golden-prediction check to `/health` | `src/data.py`, `src/train.py`, `src/config.py`, `api/app.py`, Space files, `keepalive.yml` | Largest single user impact. Every score today is noise. Also removes the likes bug and the scaler failure mode together | Low. Accuracy drops on paper from 0.81 to about 0.77 F1, which must be stated openly |
| 1.2 | **Rebuild scraping on hooks that still exist, and stop scoring missing data.** X removed the `data-testid` hooks (section 2.1). Anchor on links by `href` (`/{handle}/following`, `/{handle}/verified_followers`, `/{handle}/about`), read the join date from the text of the `/{handle}/about` link, find the profile header by walking up from those links and scope every read to it, and find the badge and bio by structure and accessible labels inside the header (needs one more live probe). Wait for the header with a bounded observer, send `null` for unknown fields, show "not enough data" when required fields are missing, add a self-check that shows "X changed its page" instead of a score, remove the popup's username-only fallback and the invented likes value, and never read the new "Born" date | `extension/content/content.js`, `extension/popup/popup.js`, `api/app.py` | The profile panel is half blind today and will stay wrong until this lands. Also removes confident scores on empty, suspended, protected and half-loaded profiles | Medium. X can change the page again, which is why the self-check matters. Bio and badge locators need one more probe |
| 1.3 | **Fix the thread scanner.** Today it finds no replies at all (section 2.1). Find replies through plain `article` elements and handle links instead of removed hooks. Register it on all X pages and activate on route change, compute the handle heuristic locally, remove the verified exemption, exclude the original poster and unrelated posts, fix the panel lifecycle, the duplicate batches and the retry loop. Reword labels to describe the evidence ("handle looks auto-generated") | `extension/manifest.json`, `extension/content/thread.js`, `api/app.py` (remove endpoint later) | Makes the feature work from the home timeline, where most users arrive. Removes most network traffic | Low |
| 1.4 | **Data minimization.** Stop sending post text, display name, URL and listed count | `content.js`, `api/app.py` | Closes the largest privacy policy gap immediately | Very low |
| 1.5 | **Report page hardening.** Remove `web_accessible_resources`, open the report from the service worker, pass data through `chrome.storage.session`, build the DOM without `innerHTML` | `manifest.json`, `service-worker.js`, `thread.js`, `report/report.js` | Removes the injection finding and keeps handles out of browser history | Low |
| 1.6 | **API safety.** Bounds and length limits on every field, generic error bodies, request timeout and friendly errors in the service worker, single-flight key registration | `api/app.py`, `service-worker.js`, `popup.js` | No more stack traces to clients or endless spinners | Low |
| 1.7 | **Truthful docs.** Correct every README item in section 7, rewrite `PRIVACY.md` to match the code after 1.4, repair the two issue templates, fix the notebook's MGTAB cell and `mgtab_eval.py`, replace real handles in examples, switch to American spelling | `README.md`, `PRIVACY.md`, `.github/ISSUE_TEMPLATE/*`, `notebooks/analysis.ipynb`, `src/mgtab_eval.py`, UI strings | Removes the claims a reviewer can disprove in minutes. Store compliance | Very low |
| 1.8 | **Permissions.** Drop `activeTab` and the `hf.space` host permission. Ship as 1.2.0 | `manifest.json` | Smaller install warning | Low. A permission change triggers store review |
| 1.9 | **X's own signals as facts.** Show the automated account label when present and skip the model for those accounts. Record the badge type instead of a yes or no `verified` flag. Show "has a Community Note" on posts in a thread. Read "About this account" only after the user opens it, show username changes as a fact, and never use country (section 8.2) | `content.js`, `thread.js`, popup | Honest, high-precision information that needs no model | Low to medium. Selectors need a live check. The automated label is still an X test program |

### Tier 2: medium upgrades (one to three weeks)

| # | Item | Files | Expected impact | Risk |
|---|---|---|---|---|
| 2.1 | **In-extension inference.** Export the model (XGBoost JSON for the runtime, ONNX as the interchange artifact), add a JavaScript tree evaluator with per-feature contributions, move feature building into one module, and delete the API calls, key handling and rate limit paths from the extension. Keep the Space as an optional public demo | new `extension/lib/model.js`, `extension/lib/features.js`, `extension/model/*.json`, `service-worker.js`, `content.js`, `manifest.json`, new `src/export.py` | Instant scores, works offline, nothing leaves the browser, no cold starts, no backend to keep alive. Meets the "fully deployed, zero setup" requirement by construction. Strong portfolio story | Medium. Needs exact parity tests. Model updates now require a store release |
| 2.2 | **One feature specification with parity tests.** A single JSON schema for features, fixture profiles with expected feature vectors and scores, checked in both Python and JavaScript | new `spec/features.json`, `tests/`, `extension/tests/` | Makes the class of bug behind both incidents impossible to ship silently | Low |
| 2.3 | **Tests and CI.** pytest for features, training smoke test and API. Vitest for parsing, the evaluator and DOM scraping against saved HTML fixtures. Ruff, mypy, ESLint and Prettier. GitHub Actions on every pull request. Pinned dependencies with a lock file, split into training, serving and dev groups. `pyproject.toml` and a proper package so the `sys.path` edits go away | `pyproject.toml`, `requirements*.txt` or lock file, `.github/workflows/ci.yml`, `package.json`, `tests/`, all of `src/` | The baseline a hiring manager expects. Protects every later change | Low |
| 2.4 | **Honest evaluation.** Stratified cross-validation with intervals, a temporal split, subgroup false positive rates, calibration (isotonic or Platt on validation), an operating point chosen at a fixed false positive rate, precision at realistic prevalence, model selection on validation only, a rerun of the organization benchmark through the real request path, and external evaluation on the Katyal 2026 dataset of 2,432 manually verified accounts once its license is checked. Publish as a model card | `src/train.py`, new `src/evaluate.py`, `src/orgs_eval.py`, `notebooks/analysis.ipynb`, new `MODEL_CARD.md`, `README.md` | Turns the weakest part of the project into its strongest talking point | Low. The numbers will look worse, which is the point |
| 2.5 | **Selector resilience.** One selector module with fallbacks, language-independent parsing (link structure, `href` patterns and accessible labels, never English words and never `data-testid`, which X has now removed once), a self-check that reports "X changed its page, update pending" instead of scoring, saved fixtures for several UI languages | new `extension/lib/selectors.js`, `content.js`, `thread.js`, fixtures | Works for non-English users. Fails visibly when X changes its markup | Medium. Fixtures need occasional refresh |
| 2.6 | **Product language and states.** Replace BOT and HUMAN with graded wording and an explicit abstain state, local result cache keyed by handle with expiry, options page with an on/off switch per feature, a "report a wrong score" link that pre-fills the issue form, accessible colors and labels | `popup/*`, `content/*.css`, `content.js`, new `options/` | Fewer harmful false accusations. Better reviews | Low |
| 2.7 | **Release automation.** Build and zip the extension in CI, stamp model and feature-schema versions into the package, tag releases, keep a changelog, optionally publish to the store through its API | `.github/workflows/release.yml`, `package.json`, `CHANGELOG.md` | Repeatable releases. Visible version history for the portfolio | Low to medium. Store API credentials are needed as repository secrets |
| 2.8 | **Privacy and store listing refresh** after 2.1 | `PRIVACY.md`, store dashboard, `SECURITY.md` | A one-page policy that is true. Declares on-device processing | Low |

### Tier 3: major upgrades (one to two months)

| # | Item | Files | Expected impact | Risk |
|---|---|---|---|---|
| 3.1 | **Reply-thread signals for LLM-style behavior, on device.** Thread-level duplicate detection, timing, relevance, self-revealing phrases and promotion signals as in section 4.7. Use the 23 MB `all-MiniLM-L6-v2` embedder through Transformers.js v4 for relevance and near duplicates. Set thresholds on a control set of ordinary threads (Pante et al. 2025). Report results by number of replies seen per account (Li et al. 2026). Show evidence per reply and per thread | new `extension/lib/thread-signals.js`, `thread.js`, new `src/text/`, fixtures and tests | The feature users will notice most, and the part of the project that speaks to current AI work | High. Short-text detection is unreliable. Must ship as "signals", with measured precision, not verdicts |
| 3.2 | **Modern data and cross-dataset evaluation.** Add Fox8-23 (CC BY 4.0) and the Katyal 2026 dataset for training if their terms allow, use TwiBot-22 and MGTAB for evaluation only under their research licenses, check for collection artifacts with trivial baselines first (Li et al. 2026), report leave-one-dataset-out results, and document every license | `src/data/`, `src/train.py`, `src/evaluate.py`, `MODEL_CARD.md`, `README.md` | Answers the "your data is from 2020" objection with evidence instead of a caveat | Medium. Dataset artifacts can inflate scores. License terms limit what can ship |
| 3.3 | **A current, hand-labeled evaluation set** of a few hundred accounts and replies, with a labeling guide and agreement statistics. Store only derived features, not profile text | new `eval/`, labeling guide, `MODEL_CARD.md` | The most convincing evidence available to a data science reviewer. Nobody else has this for your product | Medium. Labeling effort and ambiguity |
| 3.4 | **Opt-in feedback loop.** A user can mark a score as wrong. With explicit consent, an anonymous feature vector (no handle, no text) is sent to a small hosted endpoint. Use it for drift monitoring and periodic retraining | `popup/*`, new minimal `api/feedback.py`, `PRIVACY.md` | Real-world error measurement and a monitoring story | Medium. Reintroduces a small backend and a disclosure, both strictly opt-in |
| 3.5 | **Opt-in AI text signal.** If 3.1 is working, offer an opt-in download of `onnx-community/tmr-ai-text-detector-ONNX` (MIT, 126 MB int8) through Transformers.js. Average over several replies by the same account and never show it for a single reply. Consider training on adversarial impersonation data (Trokhymovych et al. 2026) if it is released | `extension/offscreen/*` or service worker, `manifest.json` CSP (`wasm-unsafe-eval`), options page | Higher ceiling for reply analysis | High. Short text means many false positives, fine-tuned generators evade it (Dawkins et al. 2025), large download, slower store review |
| 3.8 | **Optional on-device explanation with Gemini Nano.** On machines where Chrome's Prompt API is available, offer "explain these signals" in plain language from the evidence the extension already collected. Hidden when unavailable | `popup/*`, new `extension/lib/explain.js` | A visible use of current browser AI at no cost to you. Strong portfolio item | Medium. Hardware gated (22 GB disk, 4 GB GPU memory or 16 GB RAM), five languages, must never produce the verdict itself (MAG-Bot 2026) |
| 3.6 | **TypeScript and end-to-end tests.** Migrate the extension to TypeScript with a bundler, add Playwright tests that load the unpacked extension against fixture pages | `extension/` to `extension/src/`, `tsconfig.json`, build config, `e2e/` | Polished engineering signal. Safer refactors | Medium. Large diff with no direct user benefit, so it comes last |
| 3.7 | **Public write-up and demo.** A short case study of this audit (the skew bug, the temporal split result, the move on device), an architecture diagram, a demo GIF, and the Space as an interactive demo | `README.md`, `docs/`, Space | Converts the engineering work into something a hiring manager reads in two minutes | Low |

### Suggested order

1. Tier 1 items 1.1 to 1.4 as one release (1.2.0). This is the urgent part.
2. Tier 1 items 1.5 to 1.9 with 2.2 and 2.3, so that every later change is tested.
3. 2.1 (on-device inference) with 2.4 and 2.8 as release 2.0.0. From here on there is no server in the user path.
4. 2.5 to 2.7.
5. Tier 3, starting with 3.3 and 3.1, then 3.5 and 3.8 as optional features.

## 10. How the checks were run

- Live API: about 60 requests to `/predict` and `/health` with synthetic profile values, within the anonymous rate limit.
- Space: file listing, commit history and model download through the Hugging Face Hub.
- Dataset: `twitter_human_bots_dataset.csv` downloaded from the Hub and profiled with pandas.
- Reproduction: the repo's own `src/data.py` and `api/app.py` feature code, the deployed `xgboost_best.json`, XGBoost 3.4.1 and scikit-learn 1.10.0. Retraining experiments reuse the hyperparameters in `src/train.py`. Single runs unless stated, so treat third decimals as noise.
- The scripts used were kept outside the repository. They can become the first regression tests in Tier 2 if you want them.
- Dataset, policy and new-resource research was done through web sources, then a separate verification pass checked each claim in section 8 against the primary source (arXiv abstract, official documentation, model card or repository). That pass corrected five claims before they reached this report. Items still marked as unverified could not be confirmed.

<img src="assets/logo/master.svg" alt="X Bot Detector logo: a profile silhouette with a blue scan line across it" width="96">

# X Bot Detector

A browser extension that tells you, on the X profile or thread you are reading, whether an account posts like automation, and shows the reasons behind every estimate.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/x-bot-detector/fminbiljddoiikhamafjkfklnppbgjep). It also works in Brave and other Chromium browsers. Nothing to set up and no account needed.

## What it does

**On a profile.** One quiet line under the profile header gives a plain-language estimate and its score, such as "Unclear, 88 of 100". It opens on click into a small label with the reasons:

| Label | Meaning |
|---|---|
| Posts like a person | Nothing in the visible numbers looks automated |
| Unclear | Some signals point each way. The extension does not guess |
| Posts like an automated account | The visible numbers match automated accounts in the training data |
| Verified organization | A gold or grey checkmark. Organizations often post through scheduling tools, so they are not scored |
| Not enough data | Too little of the profile was visible to score it |

The opened label shows the evidence in two groups, "Toward automated" and "Toward person". Each line names a fact, such as 59 posts a day since joining, and a mark whose length shows how much that fact counted. The label also says which fields were not visible and so not used. An estimate is a second opinion, never a verdict, and every label links to a form for reporting a wrong one.

**On a thread.** Replies are checked in your browser, and nothing from the thread is sent anywhere. A small text marker, "Strong signals" or "Weak signals", appears after the handle only on replies that have one. Clicking it shows the reasons:

- The same text posted by several different accounts in the thread.
- Phrases chatbots use about themselves, such as "as an AI language model".
- Handles that look auto-suggested, which counts only as weak evidence.

A Community Note on a reply is shown as a fact, not counted as a signal.

A floating summary counts the accounts with strong, weak or no signals, steps through the flagged replies, and folds away. A full report opens in its own tab.

**The look.** The interface is designed to read as part of X. It uses X's own type and its light, dim and dark colors, with no colored badges, gauges or tinted rows. The design system is recorded in [DESIGN.md](DESIGN.md).

## How it works

```mermaid
flowchart LR
  P[X profile page] -->|counts, join date, handle| E[Extension]
  T[X thread page] -->|replies on screen| E
  E -->|thread checks, on device| U[Markers and report]
  E -->|5 profile numbers over HTTPS| A[FastAPI on a Hugging Face Space]
  A -->|XGBoost estimate and reasons| E
```

- **Reading X.** X removed almost all of its `data-testid` page hooks in December 2026. `extension/lib/xpage.js` reads pages through links by address pattern (`/{handle}/following`, `/{handle}/about`), plain `article` elements and visible text, and reports any field it cannot find as unknown instead of guessing.
- **Scoring.** `api/app.py` serves an XGBoost model trained on 19 features a browser can see. Training and serving build features through the same function in `src/features.py`. The service refuses to start unless the model matches its feature schema and reproduces a set of golden predictions, and `/health` repeats that check.
- **Reproducible deployment.** The Hugging Face Space trains the model during its Docker build from a pinned, checksummed dataset, so the deployed model can always be rebuilt from this repository.
- **Privacy.** Only the handle, three counts and the account age are sent. Thread checks run on device. See [PRIVACY.md](PRIVACY.md).

## The model

Details are in [MODEL_CARD.md](MODEL_CARD.md). The short version, on 5,617 held-out accounts:

- ROC-AUC is 0.908 with all fields visible, and 0.882 with only the counts and handle.
- "Posts like an automated account" is set so that 2% of humans get it. It catches 53% of bots, and 76% of bots get "Unclear" or worse.
- The estimate is weakest on small, unverified personal accounts, on accounts younger than the 2020 training data, and on organizations. The model card measures each one.

## What the audit found

The project was audited in December 2026 after a year without updates. The full report, with every figure reproduced, is in [AUDIT.md](AUDIT.md). The findings that changed the project:

1. **The live service had been scoring without its feature scaler.** The scaler file was never uploaded to the Space, and the API skipped scaling silently. Live scores were close to random: ROC-AUC 0.44 on the project's own test set.
2. **The famous CNN and Al Jazeera false flags were not a scraping bug.** The extension invented a likes count because X no longer shows one, and the API dropped the field because its request schema did not have it. The model then saw zero likes on accounts with 400,000 posts.
3. **CNN is in the training data, labeled "bot".** So are Reuters, the New York Times, BBC World and the NFL. In this data "bot" means automated posting. That is why version 2 does not score organizations with a vetted checkmark.
4. **The headline F1 of 0.81 did not describe real use.** It came from a random split of one 2020 snapshot. Split by account creation date, the same approach scores far lower.
5. **X removed the page hooks the extension used,** which left the scraper half blind and the thread scanner finding nothing.

Version 2 rebuilt the model, the API and the page reading around these findings.

## Version 1 research

These experiments trained on 37 features, including likes and other fields the extension cannot see, so their numbers do not describe the deployed model. They are kept because their conclusions still hold. The analysis is in `notebooks/analysis.ipynb`.

- **Model comparison.** XGBoost (F1 0.808), a BiGRU-LSTM over GloVe bio embeddings (0.791) and a CNN-BiLSTM (0.750), all on the same random split. Gradient-boosted trees won on tabular profile features and trained in about a second, against 829 seconds for the BiGRU-LSTM.
- **Sentence-BERT bio embeddings.** Adding 384-dimensional `all-MiniLM-L6-v2` bio embeddings changed F1 by -0.0025, within the noise of a single split. 19% of bios are empty and the median bio is 53 characters.
- **MGTAB.** Trained on MGTAB's 788 precomputed features (Shi et al., 2023), the same XGBoost setup reached F1 0.836, against the paper's Random Forest at 0.868, GCN at 0.783 and RGT at 0.904. This shows the approach works on a second dataset. It does not validate the deployed model, and the comparison is approximate because the paper does not state how F1 is averaged.

## Development

Requires Python 3.13 and Node 22.

```bash
git clone https://github.com/mobucheeri-datsci/x-bot-detector
cd x-bot-detector
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt

python -m src.train_visible --out models/release   # downloads the data, trains, checks golden predictions
python -m pytest -q tests                          # API and feature tests
node --test tests/extension/xpage.test.cjs         # page-reading unit tests
```

Run the API locally:

```bash
MODEL_DIR=models/release uvicorn api.app:app --port 7861
```

End-to-end test of the unpacked extension against fixture pages that mirror X's current markup, with the API above running:

```bash
API_URL=http://localhost:7861 SHOTS=/tmp/xbd-shots node tests/extension/e2e.cjs
```

To try the extension, open `chrome://extensions`, turn on Developer mode, choose Load unpacked and select `extension/`. Point `API_BASE` in `extension/background/service-worker.js` at a local API if you want to use one.

Other scripts:

- `python -m src.orgs_eval` scores 50 verified organizations through the real API.
- `src/data.py`, `src/train.py`, `src/embed_bios.py` and `src/mgtab_eval.py` reproduce the version 1 research. They need the research dependencies in `requirements.txt`.

## Deployment

- `.github/workflows/ci.yml` runs the tests on every push and pull request.
- `.github/workflows/deploy-space.yml` runs on merges to `main` that touch the backend. It runs the tests, uploads the API source to the Hugging Face Space in one commit, and waits until `/health` reports the new model version with a passing golden check. It needs a repository secret `HF_TOKEN`, a Hugging Face fine-grained token with write access to that Space only.
- Release the extension to the Chrome Web Store only after the matching backend is live.

## Repository structure

```
x-bot-detector/
├── extension/            Manifest V3 extension
│   ├── lib/              page reading (xpage.js) and theme detection
│   ├── content/          profile label, thread checks, injected styles (xbd.css, xbd-thread.css)
│   ├── background/       service worker: API calls, cache, report tabs
│   ├── popup/
│   ├── report/
│   └── icons/            16, 32, 48 and 128 pixel icons
├── api/app.py            FastAPI service
├── src/
│   ├── features.py       the 19 model features, shared by training and serving
│   ├── train_visible.py  reproducible training of the deployed model
│   ├── golden.json       golden profiles for build and health checks
│   ├── orgs_eval.py      organization benchmark through the API
│   └── ...               version 1 research code
├── tests/                pytest suites and extension tests
├── notebooks/analysis.ipynb
├── assets/logo/          logo sources (master.svg, small.svg)
├── docs/store-listing.md draft Chrome Web Store text
├── Dockerfile            two-stage build that trains, checks and serves
├── AUDIT.md  MODEL_CARD.md  PRIVACY.md  SECURITY.md
├── PRODUCT.md  DESIGN.md product brief and design system
└── .github/              CI, deployment and issue forms
```

## Limitations

- The training data is one snapshot from August 2020 of accounts created up to April 2019. It contains no LLM-era bots, and accounts younger than 483 days were never seen in training.
- The model only sees what a profile page shows. It cannot use the follow graph or full post history, which published work finds helpful.
- Detecting AI-written text in short replies is unreliable, so thread checks look for coordination and self-revealing phrases rather than judging single replies.
- Reading X depends on its page structure, which X changes without notice.
- Bio and checkmark color are not read yet. Until the checkmark is read, organizations get scored like any account.

## Next

The upgrade plan in [AUDIT.md](AUDIT.md) continues with:

- Running the model inside the extension, so no profile data leaves the browser.
- Reply-thread signals on device with a small sentence-embedding model.
- Evaluation on newer, manually verified data, such as the 2026 dataset of Katyal.

## License and acknowledgments

The source code is released under the [MIT License](LICENSE). Copyright (c) 2026 Mohamed Bucheeri. The MIT License covers the code, notebook, Dockerfile and extension files. It does not cover the data, model weights or third-party material below, which keep their own terms.

| Material | Status | Terms |
|---|---|---|
| twitter-human-bots (published as airt-ml/twitter-human-bots, now jonggrang/twitter-human-bots) | Not included. Downloaded by the training script at a pinned revision. | CC BY-SA 3.0 as declared on the dataset page. The dataset gives no source. It appears to copy the Kaggle dataset "Twitter Bots Accounts", which is CC0 and credits the Botometer bot repository. |
| MGTAB (Shi et al., 2023) | Not included. Used by `src/mgtab_eval.py` for research only. | CC BY-NC-ND 4.0, non-commercial use only. |
| GloVe Twitter vectors (Stanford NLP) | Not included. Version 1 research only. | Public Domain Dedication and License v1.0. |
| all-MiniLM-L6-v2 (Sentence-Transformers) | Not included. Version 1 ablation only. | Apache-2.0. |
| Trained XGBoost model | Built from source by the Hugging Face Space, not stored in this repository. | See below. |
| Logo and extension icons | Original artwork for this project. Sources are in `assets/logo/`. | MIT, with the project. |

The trained model is fitted on data declared CC BY-SA 3.0. Whether ShareAlike applies to a trained model is unsettled, so the model is not released under the MIT License. If you redistribute it, credit the dataset and keep it under CC BY-SA 3.0 terms.

X and the X logo are trademarks of their owner. This project is independent and is not affiliated with or endorsed by X.

Thanks to the publishers of the twitter-human-bots dataset, to Shi et al. for MGTAB and its baselines, to Stanford NLP for GloVe, and to the authors of XGBoost, scikit-learn, pandas, NumPy, FastAPI, PyTorch, Hugging Face `datasets` and Sentence-Transformers.

## References

Chen, T. and Guestrin, C. (2016). 'XGBoost: A scalable tree boosting system'. *Proceedings of the 22nd ACM SIGKDD International Conference on Knowledge Discovery and Data Mining*, pp. 785 to 794.

Cresci, S. (2020). 'A decade of social bot detection'. *Communications of the ACM*, 63(10), pp. 72 to 83.

Feng, S. et al. (2022). 'TwiBot-22: Towards graph-based Twitter bot detection'. *Advances in Neural Information Processing Systems*, 35, pp. 35254 to 35269.

Ferrara, E., Varol, O., Davis, C., Menczer, F. and Flammini, A. (2016). 'The rise of social bots'. *Communications of the ACM*, 59(7), pp. 96 to 104.

Grinsztajn, L., Oyallon, E. and Varoquaux, G. (2022). 'Why do tree-based models still outperform deep learning on typical tabular data?'. *Advances in Neural Information Processing Systems*, 35, pp. 507 to 520.

Hays, C., Schutzman, Z., Raghavan, M., Walk, E. and Zimmer, P. (2023). 'Simplistic collection and labeling practices limit the utility of benchmark datasets for Twitter bot detection'. *Proceedings of the ACM Web Conference 2023*. arXiv:2301.07015.

Katyal, G. (2026). 'Account-history features for social bot detection in the era of large language models'. *arXiv preprint*, arXiv:2606.26127.

Li, N., Kang, B. and De Bie, T. (2026). 'Current data and evaluation practice fail to show whether content-based detection of LLM-era bots works'. *arXiv preprint*, arXiv:2612.16595.

Pennington, J., Socher, R. and Manning, C. (2014). 'GloVe: Global vectors for word representation'. *Proceedings of the 2014 Conference on Empirical Methods in Natural Language Processing (EMNLP)*, pp. 1532 to 1543.

Reimers, N. and Gurevych, I. (2019). 'Sentence-BERT: Sentence embeddings using Siamese BERT-networks'. *Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing (EMNLP)*, pp. 3982 to 3992.

Shao, C., Ciampaglia, G.L., Varol, O., Yang, K.C., Flammini, A. and Menczer, F. (2018). 'The spread of low-credibility content by social bots'. *Nature Communications*, 9(1), p. 4787.

Shi, S., Qiao, K., Chen, J., Yang, S., Yang, J., Song, B., Wang, L. and Yan, B. (2023). 'MGTAB: A multi-relational graph-based Twitter account detection benchmark'. *arXiv preprint*, arXiv:2301.01123.

Yang, K.C., Varol, O., Hui, P.M. and Menczer, F. (2020). 'Scalable and generalizable social bot detection through data selection'. *Proceedings of the AAAI Conference on Artificial Intelligence*, 34(01), pp. 1096 to 1103.

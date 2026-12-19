# Model card: X Bot Detector profile model 2.0.0

## Summary

An XGBoost classifier that estimates whether an X account posts like automation, from numbers a browser can read on the account's profile page. It powers the profile estimate in the X Bot Detector extension, served from a Hugging Face Space. Thread checks in the extension do not use this model.

Built by `python -m src.train_visible`, which downloads the data at a pinned revision, checks its SHA-256, trains with fixed seeds, and checks a set of golden predictions. The Space trains the same model during its Docker build and refuses to start if the golden predictions differ.

## Intended use

- A second opinion for an everyday X user looking at one profile, shown with its reasons.
- Not for automated enforcement, blocking, reporting accounts, or any decision about a person.
- Not for organizations with a gold or grey checkmark, which the API does not score (see "Known failure modes").

## Inputs

19 features built by `src/features.py`, the same code at training and serving time:

- Follower, following and post counts, and the ratios between them.
- Account age in days and posts per day. Unknown when the join date is not visible.
- Whether X shows a gold or grey checkmark, which X vets. A blue checkmark can be bought, so it is treated as unknown. Legacy verification in the training data is mapped to the gold and grey meaning.
- Handle length, digits and underscore.
- Bio length, words, links, hashtags and mentions. Unknown when the bio is not visible.

Left out on purpose: likes (X no longer shows them), default profile theme (not visible), location (unreliable in the data) and the bio keyword flags of version 1 (no measurable gain).

Missing values go to the model as missing. Training adds copies of every row with the join date, the bio, the checkmark, or all three masked, so each missingness pattern the extension can produce was seen in training.

## Data

`twitter_human_bots_dataset.csv` from Hugging Face (originally `airt-ml/twitter-human-bots`, now `jonggrang/twitter-human-bots`, revision `0bfc6eec`), declared CC BY-SA 3.0. It appears to be a copy of the Kaggle dataset "Twitter Bots Accounts", which credits the Botometer bot repository. The source datasets are not documented.

- 37,438 accounts: 25,013 labeled human and 12,425 labeled bot.
- One snapshot taken August 18 and 19, 2020. Accounts were created between 2006 and April 2019, so the youngest account is 483 days old.
- 29% of humans have legacy verification and 23% have more than 100,000 followers.
- "Bot" in this data means automated posting, which includes many large organizations. CNN, Reuters, the New York Times, BBC World and the NFL are all labeled bot.

Split: random 70/15/15 with seed 42 (26,206 train, 5,615 validation, 5,617 test).

## Operating points

Thresholds are chosen on the validation set by false positive rate, not by F1, because wrongly labeling a person costs more than missing a bot.

| Label | Probability | Chosen so that, on validation humans |
|---|---|---|
| Posts like an automated account | 0.880 and above | 2% are labeled this |
| Unclear | 0.530 to 0.880 | 10% are labeled this or worse |
| Posts like a person | below 0.530 | |

## Results on the held-out test set

| Fields visible | ROC-AUC | "Automated": share of bots caught | "Automated": share of humans flagged | "Unclear or worse": share of bots | "Unclear or worse": share of humans |
|---|---|---|---|---|---|
| All | 0.908 | 0.529 | 0.021 | 0.763 | 0.113 |
| No join date | 0.896 | 0.470 | 0.020 | 0.761 | 0.131 |
| No bio | 0.899 | 0.506 | 0.021 | 0.751 | 0.116 |
| Checkmark unknown | 0.906 | 0.525 | 0.021 | 0.762 | 0.114 |
| Only counts and handle | 0.882 | 0.435 | 0.020 | 0.748 | 0.136 |

ROC-AUC with all fields has a 95% bootstrap interval of 0.900 to 0.917.

The "Automated" label is right 93% of the time on this test set, where a third of the accounts are bots. Among the profiles a person actually opens, far fewer are bots. At a 10% bot rate the same label would be right about 74% of the time, and at 5% about 57% of the time.

## Known failure modes

- **Small, unverified human accounts.** Among test humans with no checkmark and under 100 followers, 10% are labeled "Posts like an automated account" and 40% get "Unclear" or worse. For verified humans these rates are 0% and 0.7%.
- **Organizations.** The data labels many organizations as bots, so the model reads high-volume organizational posting as automated. The API does not score gold or grey checkmark accounts for this reason. Until the extension reads checkmark colors, 7 of the 50 organizations in `src/orgs_eval.py` are labeled "Posts like an automated account" from what the extension can read today.
- **Newer accounts and drift.** Trained on accounts created before December 2015 and tested on newer ones, ROC-AUC falls to 0.768. Accounts created after April 2019, including every LLM-era bot, are outside the training data entirely.
- **Calibration.** Probabilities are too high in the middle of the range. Accounts scored 0.50 to 0.60 are bots about 32% of the time, and accounts scored 0.80 to 0.90 about 70% of the time. The interface shows a label, a score out of 100 and the reasons. It presents the score as an estimate, never as a percentage chance of being a bot.
- **Collection artifacts.** If the data merges several source collections, the model may partly learn which collection an account came from. Published work finds that models like this one transfer poorly across datasets.

## Ethical considerations

The estimate concerns real people who did not ask to be scored. The extension never calls an account a bot, shows "Unclear" for a wide band, shows its reasons, and links to a form for reporting a wrong estimate. The service stores no profile data.

## License

The code is MIT. The trained model is fitted on data declared CC BY-SA 3.0, so it is not released under MIT. If you redistribute it, credit the dataset and keep it under CC BY-SA 3.0 terms.

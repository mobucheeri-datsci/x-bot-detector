---
title: X Bot Detector
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
short_description: Backend that scores X profiles for automated posting patterns
---

# X Bot Detector API

**Source code:** https://github.com/mobucheeri-datsci/x-bot-detector

Backend for the X Bot Detector browser extension. It scores X profiles from the fields a browser can see on the profile page, using an XGBoost model.

## How this Space is built

The model is not uploaded here. The Docker build downloads the training data at a pinned revision, checks its SHA-256, trains the model with fixed seeds, and fails unless the model reproduces a set of golden predictions stored in `src/golden.json`. The running service refuses to start without a model that passes the same check, and `/health` repeats it.

## Endpoints

- `POST /predict` scores one profile. Unknown fields may be sent as `null`.
- `POST /predict_batch` scores up to 50 profiles.
- `GET /health` reports the model version and the golden check.

Accounts with a gold (organization) or grey (government) checkmark are not scored, because organizations often post through scheduling tools and the training data labels many of them as bots.

## License

The source code is released under the MIT License. The [GitHub repository](https://github.com/mobucheeri-datsci/x-bot-detector) has the code, the LICENSE file and the full license notes.

The model is trained on twitter-human-bots (originally published as airt-ml/twitter-human-bots, now jonggrang/twitter-human-bots), which is declared as [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) on its dataset page. Whether ShareAlike applies to a trained model is unsettled, so the model is not released under the MIT License. If you redistribute it, credit the dataset and keep it under CC BY-SA 3.0 terms.

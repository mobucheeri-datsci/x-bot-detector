"""Benchmark: 50 verified organization accounts scored through the real API.

The first version of this script called the model directly and supplied a likes
count that the extension can never send, so it did not test what users saw. This
version sends each organization through the API in the shapes the extension
actually produces, and reports which of these accounts also appear in the
training data with which label.

Usage, from the repository root, after `python -m src.train_visible --out models/release`:

    python -m src.orgs_eval --model-dir models/release --csv data/raw/twitter_human_bots_dataset.csv
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Bios are masked. Each string is synthetic filler with the same word count, character length,
# hashtag and mention counts and news/org keyword flags as the real profile bio, so the
# bio-derived model inputs are unchanged and no X profile text is republished.
# Columns: handle, masked bio, followers, following, posts, account age in days.
orgs = [
    ("BBCBreaking", "news lorem ipsum dolo rsit amet cons ecte tura dipi scin geli tlor", 47_000_000, 3, 60_000, 8_500),
    ("BBCNews", "news emipsu mdolo rsita metco nsect etura", 14_000_000, 100, 700_000, 6_000),
    ("BBCWorld", "news dipisc ingeli tlorem ipsum dolor sitam", 41_000_000, 60, 580_000, 6_000),
    ("CNN", "#x etconse ctetura dipisci ngelit loremi psumdo lorsit ametco nsecte turadi piscin gelitl oremip sumdol", 63_000_000, 1_100, 426_000, 6_200),
    ("Reuters", "news orsita metcon sectet uradip iscin gelit lorem ipsum", 25_000_000, 1_400, 740_000, 6_400),
    ("AP", "news dolor sitam etcon secte turad ipisc ingel itlor emips umdol orsit ametc onsec tetur adipi scing elit", 17_000_000, 7_000, 320_000, 5_900),
    ("NPR", "news lorem ipsum dolor sitam etcon secte turad ipis cing elit lore", 9_000_000, 6_500, 280_000, 6_400),
    ("nytimes", "news mipsu mdolo rsita metc", 55_000_000, 900, 410_000, 6_500),
    ("washingtonpost", "onsect eturad ipisci ngelit", 19_000_000, 1_700, 360_000, 6_100),
    ("Guardian", "loremips umdolor sitamet consect eturadi piscing", 11_000_000, 100, 460_000, 6_000),
    ("AJEnglish", "news elitlo remips umdolo rsitam etcon", 9_600_000, 300, 424_800, 6_300),
    ("FinancialTimes", "news sectetu radipis cingel itlore mipsum dolors itamet consec tetura", 7_000_000, 1_200, 500_000, 6_000),
    ("business", "news dipiscing elitlorem", 9_500_000, 800, 700_000, 6_000),
    ("TheEconomist", "news ipsumd olorsi tametc onsect etura dipis", 28_000_000, 200, 200_000, 6_400),
    ("WIRED", "cingel itlor emips umdol orsit ametc", 11_000_000, 200, 350_000, 6_300),

    ("Apple", "", 10_500_000, 9, 6, 1_500),
    ("Microsoft", "onsect eturad ipisci ngelit loremi psumdo lorsi tamet", 14_000_000, 6_000, 25_000, 6_000),
    ("Google", "conse ctetu radip iscin geli", 33_000_000, 100, 22_000, 6_000),
    ("Meta", "team tlor emip sum dol", 4_500_000, 400, 7_000, 5_500),
    ("amazon", "orsit ametc onsec", 6_500_000, 300, 36_000, 5_700),
    ("Tesla", "", 28_000_000, 0, 7_000, 4_000),
    ("netflix", "tetur adipi scing elitl oremi psumd olors itam etco", 22_000_000, 700, 50_000, 5_500),
    ("Spotify", "team nsecte turadi piscin gelitl oremip sumdol orsita metco nsect", 4_500_000, 500, 70_000, 5_500),
    ("Adobe", "eturadi piscing elitlor emipsum dolorsi tametco nsectet uradipi scingel itlorem ipsumd olorsi", 1_400_000, 1_000, 30_000, 6_200),
    ("OpenAI", "team tametco nsectet uradipi scinge", 4_000_000, 50, 1_500, 2_500),

    ("Starbucks", "litlor emips umdol orsit ametc onsec tetur adipi scing elitl oremi psumd olors itame tcons", 11_000_000, 100_000, 95_000, 6_500),
    ("Nike", "ecte tura dipi scin gel itl ore mip sum", 10_500_000, 200, 35_000, 6_000),
    ("McDonalds", "dolor sitam etcon", 4_700_000, 200, 60_000, 5_900),
    ("CocaCola", "sectet uradip iscin gelit lorem ipsum", 3_500_000, 70_000, 250_000, 6_400),
    ("Walmart", "dolors itame tcons ectet", 1_300_000, 35_000, 90_000, 6_300),
    ("Target", "uradi pisci ngeli", 2_000_000, 6_000, 130_000, 6_400),
    ("IKEAUSA", "team @x tloremi psumdol orsitam etconse ctetura dipisc ingeli tlorem ipsumd", 600_000, 700, 160_000, 6_100),
    ("adidas", "olors itame tcons ectet uradi pisc inge litl orem", 4_300_000, 600, 80_000, 6_000),
    ("pepsi", "team ipsumd olorsi tametc onsect eturad ipisci ngelit loremi psumd", 3_300_000, 1_300, 65_000, 5_800),
    ("Disney", "team olorsit ametco nsecte turadi", 8_500_000, 500, 35_000, 6_000),

    ("espn", "pisci ngeli tlor", 45_000_000, 1_500, 700_000, 6_000),
    ("NBA", "team emips umdol orsit amet cons", 47_000_000, 2_000, 800_000, 6_300),
    ("NFL", "news team ectetu radipi scing elitl oremi psumd", 30_000_000, 8_000, 600_000, 6_400),
    ("premierleague", "team olorsit ametcon sectetu radipis", 35_000_000, 200, 350_000, 5_800),
    ("FIFAcom", "team cingeli tlorem ipsumd olorsi", 17_000_000, 200, 230_000, 6_400),
    ("MLB", "team tametc onsect etura dipis cinge", 11_000_000, 400, 650_000, 6_400),
    ("F1", "team litlor emipsu mdolor sitame tconse ctetu radip iscin", 11_000_000, 100, 320_000, 5_400),
    ("ChampionsLeague", "team gelitlo remipsu mdolors itametc onsect", 30_000_000, 200, 250_000, 5_800),

    ("NASA", "etura dipis cinge litlo remip", 75_000_000, 200, 78_000, 6_400),
    ("WHO", "sumdol orsita metcon sectet uradip iscing elitlo remip", 12_000_000, 1_500, 90_000, 5_900),
    ("UN", "team sumdol orsita metcon sectet uradi pisci ngeli tlore mipsu mdolo rsita metco nsect etura", 16_000_000, 5_000, 100_000, 6_400),
    ("UNICEF", "dipiscin gelitlor emipsumd olorsit ametcon sectetu radipis cingeli tloremi", 10_500_000, 4_000, 130_000, 6_400),
    ("RedCross", "psumd olors itame tcons ectet uradi pisci ngeli tlore mips umdo", 3_900_000, 8_000, 160_000, 6_400),
    ("NHSEngland", "news lorsit ametco nsecte turadi piscin gelitl oremi psumd olors itame", 1_400_000, 4_000, 80_000, 5_500),
    ("NWS", "team tconsec teturad ipiscin gelitlo remipsu mdolors itametc onsecte turadip iscinge litlor", 1_900_000, 200, 250_000, 6_300),
]


SCENARIOS = {
    "as extension 1.2.0 reads X today (no bio, checkmark unknown)": lambda bio: {"bio": None, "verified_type": None},
    "with bio, checkmark unknown": lambda bio: {"bio": bio, "verified_type": None},
    "with gold checkmark detected": lambda bio: {"bio": bio, "verified_type": "organization"},
}


def training_labels(csv_path: Path | None) -> dict[str, str]:
    if not csv_path or not csv_path.exists():
        return {}
    import pandas as pd

    df = pd.read_csv(csv_path, usecols=["screen_name", "account_type"])
    return {str(name).lower(): label for name, label in zip(df["screen_name"], df["account_type"])}


def evaluate(model_dir: Path, csv_path: Path | None, out_path: Path) -> dict:
    os.environ["MODEL_DIR"] = str(model_dir)
    os.environ.pop("API_SECRET", None)
    from fastapi.testclient import TestClient

    import logging

    import api.app as app_module

    # An offline evaluation, not traffic: switch off the per-client rate limit and request logs.
    app_module.check_rate_limit = lambda *args, **kwargs: None
    logging.disable(logging.INFO)

    rows = []
    with TestClient(app_module.app) as client:
        for handle, bio, followers, following, posts, age in orgs:
            row = {"username": handle}
            for name, extra in SCENARIOS.items():
                body = {
                    "client_version": "1.2.0",
                    "username": handle,
                    "followers_count": followers,
                    "following_count": following,
                    "tweet_count": posts,
                    "account_age_days": age,
                    **extra(bio),
                }
                result = client.post("/predict", json=body).json()
                row[name] = {"label": result["label"], "probability": result["bot_probability"]}
            rows.append(row)

    labels_in_training = training_labels(csv_path)
    overlap = {r["username"]: labels_in_training[r["username"].lower()] for r in rows if r["username"].lower() in labels_in_training}
    summary = {
        "n_organizations": len(rows),
        "labels_by_scenario": {name: dict(Counter(r[name]["label"] for r in rows)) for name in SCENARIOS},
        "in_training_data": overlap,
        "in_training_data_labels": dict(Counter(overlap.values())),
        "rows": rows,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2) + "\n")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model-dir", type=Path, default=Path("models/release"))
    parser.add_argument("--csv", type=Path, default=Path("data/raw/twitter_human_bots_dataset.csv"))
    parser.add_argument("--out", type=Path, default=Path("models/release/orgs_eval_results.json"))
    args = parser.parse_args()

    summary = evaluate(args.model_dir, args.csv, args.out)
    print(f"organizations: {summary['n_organizations']}")
    for name, counts in summary["labels_by_scenario"].items():
        print(f"  {name}: {counts}")
    if summary["in_training_data"]:
        print(f"in the training data: {len(summary['in_training_data'])}, labeled {summary['in_training_data_labels']}")
        print("  " + ", ".join(f"{k} ({v})" for k, v in summary["in_training_data"].items()))
    print(f"saved to {args.out}")


if __name__ == "__main__":
    main()

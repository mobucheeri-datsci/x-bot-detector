import os
import sys
import json
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from src.config import checkpoints

# Bios are masked. Each string is synthetic filler with the same word count, character length,
# hashtag and mention counts and news/org keyword flags as the real profile bio, so the
# bio-derived model inputs are unchanged and no X profile text is republished.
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


def evaluate():
    import numpy as np
    from api.app import predict, load_model, extract_numeric
    load_model()
    from api.app import _model, _numeric_mean, _numeric_std, _threshold
    rows = []
    fired = 0
    correct_with = 0
    correct_without = 0
    for username, bio, followers, following, tweets, age_days in orgs:
        profile = {
            "username": username,
            "bio": bio,
            "followers_count": followers,
            "following_count": following,
            "tweet_count": tweets,
            "favourites_count": max(int(tweets * 0.4), 50),
            "account_age_days": age_days,
            "is_verified": True,
            "has_default_avatar": False,
        }
        result_with = predict(profile)
        if result_with["override_applied"]:
            fired += 1
        raw = extract_numeric(profile)
        arr = np.array(raw, dtype=np.float32)
        if _numeric_mean is not None:
            arr = (arr - _numeric_mean) / _numeric_std
        prob_without = float(_model.predict_proba(arr.reshape(1, -1))[0, 1])
        delta = prob_without - _threshold
        if abs(delta) <= 0.1:
            label_without = "uncertain"
        elif delta > 0:
            label_without = "bot"
        else:
            label_without = "human"

        if result_with["label"] == "human":
            correct_with += 1
        if label_without == "human":
            correct_without += 1
        rows.append({
            "username": username,
            "label_with_override": result_with["label"],
            "score_with_override": result_with["bot_score"],
            "label_without_override": label_without,
            "score_without_override": int(round(prob_without * 100)),
            "override_fired": result_with["override_applied"] is not None,
        })

    summary = {
        "n_organisations": len(orgs),
        "override_fired_count": fired,
        "correctly_classified_human_with_override": correct_with,
        "correctly_classified_human_without_override": correct_without,
        "improvement": correct_with - correct_without,
        "rows": rows,
    }

    out_path = os.path.join(checkpoints, "orgs_eval_results.json")
    with open(out_path, "w") as f:
        json.dump(summary, f, indent=2)

    print(f"\norgs evaluated: {len(orgs)}")
    print(f"override fired on: {fired}/{len(orgs)} accounts")
    print(f"correctly classified as human without override: {correct_without}/{len(orgs)}")
    print(f"correctly classified as human with override: {correct_with}/{len(orgs)}")
    print(f"improvement from override: {correct_with - correct_without}")

    misses_with = [r for r in rows if r["label_with_override"] != "human"]
    if misses_with:
        print(f"\nstill misclassified with override ({len(misses_with)}):")
        for r in misses_with:
            print(f"  @{r['username']:<18} {r['label_with_override']:<9} ({r['score_with_override']}/100)")

    misses_without = [r for r in rows if r["label_without_override"] != "human"]
    if misses_without:
        print(f"\nmisclassified without override ({len(misses_without)}):")
        for r in misses_without:
            rescued = " (rescued by override)" if r["override_fired"] else ""
            print(f"  @{r['username']:<18} {r['label_without_override']:<9} ({r['score_without_override']}/100){rescued}")

    print(f"\nsaved to {out_path}")

if __name__ == "__main__":
    evaluate()

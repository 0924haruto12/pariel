"""移植元の Python 実装で計算した値を、移植の照合データとして書き出す。

使い方:
    python3 scripts/export-python-golden.py <移植元の analysis フォルダ>

- 入力はすべて手で書いた例で、実際のレースや払戻しのデータは使わない。
- 移植元が過去データから決めた定数は使わず、標準の Harville 式に固定する。
- 過去データの定数で計算する列と、乱数の実装が違う値は書き出さない（EXCLUDED）。
"""

import json
import sys
import tempfile
from pathlib import Path

RUNNERS = "1 2.5{}\n2 4.0{}\n3 6.5{}\n4 9.0{}\n5 14{}\n6 21{}\n7 33{}\n8 40{}"
FIELD = RUNNERS.format(*[""] * 8)
FIELD_P = RUNNERS.format(" 38", " 21", " 13", " 9", " 6", " 5", " 4", " 4")
SMALL_P = "1 1.8 50\n2 3.6 25\n3 7.2 15\n4 14.4 10"
BETS = "単勝 2 4.6\n複勝 2 1.8\n馬連 1-2 6.8\nワイド 2-3 5.5\n三連複 1-2-3 13"
WIN5 = "38 21 13 9 6 5\n55 18 9 6 4\n30 22 15 11 8 5\n25 20 16 12 9 7\n42 17 12 9 7 5"
PAID = "520 380 1240 460 890 2310 410 660 3150 540 720 480"

# (PARIEL の slug, 移植元の道具名, PARIEL の入力, 入力名の対応)
CASES = [
    ("dutch", "dutch", {"odds": "5.4 8.1 12.0", "budget": "3000"}, {}),
    ("dutch", "dutch", {"odds": "3.2 4.8 7.5 15.6 28.0", "budget": "12000"}, {}),
    ("torigami", "torigami", {"bets": "馬連 1-2 5.4 500\n馬連 1-3 8.1 300\n三連複 1-2-3 9.8 200"}, {}),
    ("torigami", "torigami", {"bets": "馬連 1-2 2.1 500\n馬連 1-3 8.1 300\nワイド 2-3 3.0 400"}, {}),
    ("kelly", "kelly", {"p": "22", "odds": "5.0", "bank": "100000", "fraction": "0.25"}, {}),
    ("kelly", "kelly", {"p": "9", "odds": "14.5", "bank": "250000", "fraction": "0.5"}, {}),
    ("win5-optimize", "win5_optimize", {"races": WIN5, "budget": "10000"}, {}),
    ("win5-optimize", "win5_optimize", {"races": WIN5, "budget": "3600"}, {}),
    ("luck", "luck", {"n": "200", "hits": "48", "odds": "5.2", "nullRoi": "80"}, {"nullRoi": "null"}),
    ("luck", "luck", {"n": "750", "hits": "61", "odds": "11.4", "nullRoi": "77.5"}, {"nullRoi": "null"}),
    ("devig", "devig", {"runners": FIELD}, {}),
    ("devig", "devig", {"runners": "1 1.6\n2 4.4\n3 6.1\n4 18.5"}, {}),
    ("portfolio-cvar", "portfolio_cvar_kelly",
     {"runners": FIELD_P, "bets": BETS, "bank": "100000", "maxRace": "5", "errScale": "10", "risk": "1.0", "harville": "standard"},
     {"maxRace": "max_race", "errScale": "err_scale", "harville": None}),
    ("portfolio-cvar", "portfolio_cvar_kelly",
     {"runners": FIELD_P, "bets": BETS, "bank": "100000", "maxRace": "5", "errScale": "10", "risk": "2.0", "harville": "standard"},
     {"maxRace": "max_race", "errScale": "err_scale", "harville": None}),
    ("portfolio-cvar", "portfolio_cvar_kelly",
     {"runners": SMALL_P, "bets": "単勝 1 2.3\n馬連 1-2 4.4", "bank": "300000", "maxRace": "8", "errScale": "5", "risk": "3.0", "harville": "standard"},
     {"maxRace": "max_race", "errScale": "err_scale", "harville": None}),
    ("roi-ci", "roi_ci", {"n": "200", "paid": PAID, "draws": "10000"}, {"draws": None}),
    ("roi-ci", "roi_ci", {"n": "90", "paid": "1980 640 7420 310 1150 880", "draws": "10000"}, {"draws": None}),
    ("best-of-n", "best_of_n", {"rules": "200", "n": "300", "odds": "8.0", "nullRoi": "80", "alike": "30", "seen": "125"}, {"nullRoi": "null"}),
    ("best-of-n", "best_of_n", {"rules": "40", "n": "900", "odds": "4.5", "nullRoi": "77.5", "alike": "0", "seen": "101"}, {"nullRoi": "null"}),
    ("sprt", "sprt", {"n": "200", "hits": "48", "odds": "5.2", "bad": "80", "good": "110", "alpha": "5", "beta": "10"}, {}),
    ("sprt", "sprt", {"n": "350", "hits": "31", "odds": "9.0", "bad": "80", "good": "115", "alpha": "5", "beta": "10"}, {}),
]

ALLOWED = {
    "devig": {
        "馬番",
        "オッズ",
        "比例",
        "べき乗",
        "Shin",
        "オッズ比",
        "オーバーラウンド",
        "べき乗法の指数",
        "Shin 法の z",
        "オッズ比 c",
    },
}
EXCLUDED = {
    "roi-ci": {"95%の範囲", "引き直しで100%を超えた割合"},  # 乱数の実装が違う値
}
RENAMED = {"devig": {"べき乗法の指数": "べき乗指数 k"}}


def numeric(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.dont_write_bytecode = True
    sys.path.insert(0, sys.argv[1])
    import toolbox
    from toolbox import maths
    from toolbox.core import Context

    maths.DISCOUNT = (1.0, 1.0)
    maths.Order.__init__.__defaults__ = ((1.0, 1.0),)

    cases = []
    with tempfile.TemporaryDirectory() as folder:
        for slug, name, inputs, renames in CASES:
            values = {renames.get(k, k): v for k, v in inputs.items() if renames.get(k, k) is not None}
            out = toolbox.run(name, values, Context(Path(folder)))
            skip, allow, rename = EXCLUDED.get(slug, set()), ALLOWED.get(slug), RENAMED.get(slug, {})
            keep_label = lambda label: (allow is None or label in allow) and label not in skip
            facts = {
                rename.get(f["label"], f["label"]): f["value"]
                for f in out["facts"]
                if numeric(f["value"]) and keep_label(f["label"])
            }
            tables = []
            for table in out["tables"]:
                keep = [
                    i for i, head in enumerate(table["head"])
                    if keep_label(head[0]) and any(numeric(row[i]) for row in table["rows"])
                ]
                tables.append({
                    "columns": [table["head"][i][0] for i in keep],
                    "rows": [[row[i] if numeric(row[i]) else None for i in keep] for row in table["rows"]],
                })
            cases.append({"tool": slug, "source": name, "inputs": inputs, "facts": facts, "tables": tables})

    path = Path(__file__).resolve().parent.parent / "src" / "data" / "python-golden.json"
    path.write_text(json.dumps({"cases": cases}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{path}: {len(cases)} cases")


if __name__ == "__main__":
    main()

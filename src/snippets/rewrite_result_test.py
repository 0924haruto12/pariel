import numpy as np
import pandas as pd


def past_rate(frame, key, mean=0.1, weight=10):
    daily = frame.groupby([key, "date"])["win"].agg(["size", "sum"])
    past = daily.groupby(level=key).cumsum() - daily
    rate = (past["sum"] + mean * weight) / (past["size"] + weight)
    return frame.join(rate.rename("rate"), on=[key, "date"])["rate"]


def test_rewriting_a_result_changes_only_later_days():
    rng = np.random.default_rng(0)
    frame = pd.DataFrame({
        "date": np.repeat(pd.date_range("2024-01-06", periods=8, freq="7D"), 60),
        "jockey": rng.integers(0, 20, 480),
        "win": rng.random(480) < 0.1,
    })
    before = past_rate(frame, "jockey")

    day = frame["date"].unique()[3]
    rewritten = frame.assign(win=np.where(frame["date"] == day, ~frame["win"], frame["win"]))
    after = past_rate(rewritten, "jockey")

    upto = frame["date"] <= day
    pd.testing.assert_series_equal(before[upto], after[upto])  # その日までは変わらない
    assert not before[~upto].equals(after[~upto])              # その後は変わる

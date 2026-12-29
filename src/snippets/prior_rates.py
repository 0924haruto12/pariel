def prior_rates(frame, keys, prefix, targets=("win", "top3"), count=True):
    """Starts and smoothed rates of each key using only earlier race days.

    Rows with a missing key or date get NaN: an undated row cannot be limited to earlier days.
    """
    # …（日付をそろえ、集計用の表 data を作る処理を省略）
    daily = data.groupby(keys + ["date"], sort=True, dropna=False)[["n"] + target_list].sum().reset_index()
    groups = daily.groupby(keys, sort=False, dropna=False)
    n = (groups["n"].cumsum() - daily["n"]).astype("float64")
    # …
    for target in target_list:
        mean, weight = SMOOTHING[target]
        col = f"{prefix}_{target}_rate"
        daily[col] = (groups[target].cumsum() - daily[target] + mean * weight) / (n + weight)
        names.append(col)
    # …（元の行に結合し、キーや日付のない行を欠損にする処理を省略）

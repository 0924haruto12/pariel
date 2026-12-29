def day_bootstrap_lower(values, dates, resamples=4000, seed=0):
    daily = pd.Series(values).groupby(pd.Series(dates).to_numpy()).agg(["sum", "size"])
    if len(daily) < 2:
        return None
    idx = np.random.default_rng(seed).integers(0, len(daily), (resamples, len(daily)))
    return float(np.percentile(daily["sum"].to_numpy()[idx].sum(1) / daily["size"].to_numpy()[idx].sum(1), 5))

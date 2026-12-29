def test_prior_rates_skip_same_day_and_mask_missing_keys(self):
    frame = pd.DataFrame({"k": ["a", "a", "a", None], "date": pd.to_datetime(["2020-01-01", "2020-01-01", "2020-01-08", "2020-01-08"]),
                          "win": [1, 0, 0, 1]})
    out = prior_rates(frame, ["k"], "x", ("win",))
    self.assertEqual(out["x_n"].iloc[:3].tolist(), [0, 0, 2])
    mean, weight = features_v2.SMOOTHING["win"]
    self.assertAlmostEqual(out["x_win_rate"].iloc[2], (1 + mean * weight) / (2 + weight))
    self.assertTrue(np.isnan(out["x_win_rate"].iloc[3]))


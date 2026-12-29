def sprt(ctx, n, hits, odds, bad, good, alpha, beta):
    # …（入力の検査を省略）
    p0, p1 = bad / odds, good / odds
    win, lose = math.log(p1 / p0), math.log((1 - p1) / (1 - p0))
    score, top, bottom = hits * win + (n - hits) * lose, math.log((1 - beta) / alpha), math.log(beta / (1 - alpha))
    # …（判定の文と表を作る処理を省略）
    drift = p1 * win + (1 - p1) * lose

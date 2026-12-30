/** レースごとの確率の、評価と較正。技術ノート06の本文、デモ、実験で共通に使う。 */

/** 1レース分の予測。score は確率の対数で、レースの中で同じ値を足しても意味は変わらない。 */
export interface Forecast {
  score: number[];
  winner: number;
}

/** スコアを beta 倍してから、合計が1になる確率に直す。 */
export function softmax(score: number[], beta = 1): number[] {
  const top = Math.max(...score) * beta;
  const weights = score.map((s) => Math.exp(s * beta - top));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

/** 勝った馬に付けた確率の、対数の平均（符号は逆）。小さいほど良い。 */
export function logLoss(races: Forecast[], beta = 1): number {
  let sum = 0;
  for (const { score, winner } of races) sum -= Math.log(softmax(score, beta)[winner]);
  return sum / races.length;
}

/** 全頭の「確率 − 結果」の2乗を、レースごとに足して平均する。 */
export function brierScore(races: Forecast[], beta = 1): number {
  let sum = 0;
  for (const { score, winner } of races) {
    softmax(score, beta).forEach((p, i) => {
      sum += (p - (i === winner ? 1 : 0)) ** 2;
    });
  }
  return sum / races.length;
}

/** ログ損失が最小になる倍率 beta を、ニュートン法で求める。 */
export function fitBeta(races: Forecast[]): number {
  let beta = 1;
  for (let step = 0; step < 50; step++) {
    let slope = 0;
    let curve = 0;
    for (const { score, winner } of races) {
      const p = softmax(score, beta);
      const mean = p.reduce((sum, v, i) => sum + v * score[i], 0);
      slope += mean - score[winner];
      curve += p.reduce((sum, v, i) => sum + v * (score[i] - mean) ** 2, 0);
    }
    const next = Math.max(beta / 4, beta - slope / curve);
    if (Math.abs(next - beta) < 1e-12) return next;
    beta = next;
  }
  return beta;
}

export interface Bin {
  count: number;
  /** 予測した確率の平均 */
  predicted: number;
  /** 実際に勝った割合 */
  observed: number;
}

/** 予測した確率の低い順に並べ、頭数が同じになるように分ける。 */
export function reliability(races: Forecast[], bins: number, beta = 1): Bin[] {
  const rows = races.flatMap(({ score, winner }) =>
    softmax(score, beta).map((p, i) => ({ p, won: i === winner ? 1 : 0 })),
  );
  rows.sort((a, b) => a.p - b.p);
  return Array.from({ length: bins }, (_, k) => {
    const part = rows.slice(Math.round((k * rows.length) / bins), Math.round(((k + 1) * rows.length) / bins));
    return {
      count: part.length,
      predicted: part.reduce((sum, r) => sum + r.p, 0) / part.length,
      observed: part.reduce((sum, r) => sum + r.won, 0) / part.length,
    };
  });
}

/** 予測と実際の差の、頭数で重み付けした平均（ECE）。 */
export function calibrationError(bins: Bin[]): number {
  const total = bins.reduce((sum, b) => sum + b.count, 0);
  return bins.reduce((sum, b) => sum + (b.count / total) * Math.abs(b.predicted - b.observed), 0);
}

export interface GroupRow {
  count: number;
  before: number;
  after: number;
  observed: number;
}

/** 補正前の確率の低い順に分け、同じ組の中で、補正前・補正後・実際の勝率を比べる。 */
export function compareGroups(races: Forecast[], groups: number, beta: number): GroupRow[] {
  const rows = races.flatMap(({ score, winner }) => {
    const after = softmax(score, beta);
    return softmax(score).map((before, i) => ({ before, after: after[i], won: i === winner ? 1 : 0 }));
  });
  rows.sort((a, b) => a.before - b.before);
  return Array.from({ length: groups }, (_, k) => {
    const part = rows.slice(Math.round((k * rows.length) / groups), Math.round(((k + 1) * rows.length) / groups));
    const mean = (of: (row: (typeof rows)[number]) => number) => part.reduce((sum, r) => sum + of(r), 0) / part.length;
    return { count: part.length, before: mean((r) => r.before), after: mean((r) => r.after), observed: mean((r) => r.won) };
  });
}

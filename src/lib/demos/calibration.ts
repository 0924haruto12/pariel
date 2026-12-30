import { brierScore, calibrationError, compareGroups, fitBeta, logLoss, reliability, softmax, type Forecast } from "../calibration";
import { formatNumber, percent } from "../format";
import { normalFrom, sfc32 } from "../random";
import { answer, fact, lineChart, table, type DemoDef } from "../types";

/** 本当の確率から勝ち馬を引き、予測のほうは差を times 倍にする。 */
function makeRaces(count: number, runners: number, times: number, rng: () => number): Forecast[] {
  return Array.from({ length: count }, () => {
    const p = softmax(Array.from({ length: runners }, () => normalFrom(rng)));
    let draw = rng();
    let winner = p.findIndex((v) => (draw -= v) < 0);
    if (winner < 0) winner = runners - 1;
    return { score: p.map((v) => times * Math.log(v)), winner };
  });
}

export const calibrationDemo: DemoDef = {
  slug: "calibration-demo",
  inputs: [
    {
      name: "times",
      label: "スコアの倍率（予測の極端さ）",
      type: "number",
      default: "1.6",
      low: 0.2,
      high: 4,
      step: "0.1",
      unit: "倍",
      note: "1が本当の確率です。1より大きいと過信した予測、小さいと控えめすぎる予測になります。",
    },
    { name: "races", label: "レース数（補正用と評価用、それぞれ）", type: "integer", default: "2000", low: 50, high: 5000, unit: "R" },
    { name: "runners", label: "1レースの頭数", type: "integer", default: "12", low: 4, high: 18, unit: "頭" },
    { name: "groups", label: "グループ数（信頼度図の分割数）", type: "integer", default: "10", low: 4, high: 20, unit: "組" },
    { name: "seed", label: "乱数シード", type: "integer", default: "1", low: 0, high: 1_000_000 },
  ],
  run(parsed) {
    const times = Number(parsed.times);
    const races = Number(parsed.races);
    const groups = Number(parsed.groups);
    const rng = sfc32(Number(parsed.seed));
    const make = () => makeRaces(races, Number(parsed.runners), times, rng);
    const beta = fitBeta(make());
    const test = make();
    const rows = compareGroups(test, groups, beta);
    const loss = [logLoss(test), logLoss(test, beta), logLoss(test, 1 / times)];
    const error = [calibrationError(reliability(test, groups)), calibrationError(reliability(test, groups, beta))];
    const top = rows[rows.length - 1];

    return answer(
      `スコアを ${formatNumber(beta, 2)} 倍に補正したところ、ログ損失は ${formatNumber(loss[0], 4)} から ${formatNumber(loss[1], 4)} になりました。予測確率が高いグループでは補正前の平均 ${percent(top.before)} に対し、実際の勝率は ${percent(top.observed)} です。`,
      [
        fact("補正の倍率 β", beta, "f3", `理想の値は 1 ÷ ${formatNumber(times, 1)} = ${formatNumber(1 / times, 3)}`),
        fact("ログ損失（補正前）", loss[0], "f4", `本当の確率なら ${formatNumber(loss[2], 4)}`),
        fact("ログ損失（補正後）", loss[1], "f4", "評価用レースで計算", loss[1] <= loss[0] ? "ok" : "bad"),
        fact("Brierスコア", brierScore(test, beta), "f4", `補正前は ${formatNumber(brierScore(test), 4)}`),
        fact("予測と実際の差（補正前）", error[0], "p", "グループごとの差の平均（ECE）"),
        fact("予測と実際の差（補正後）", error[1], "p", "0にはなりません（本文を参照）"),
      ],
      [
        table(
          [["グループ（予測の低い順）", "i"], ["頭数", "i"], ["補正前の予測", "p"], ["補正後の予測", "p"], ["実際の勝率", "p"]],
          rows.map((r, i) => [i + 1, r.count, r.before, r.after, r.observed]),
          "グループごとの予測と実際",
        ),
      ],
      [
        lineChart(
          "グループごとの予測と実際の勝率",
          rows.map((_, i) => i + 1),
          [
            ["実際の勝率", rows.map((r) => r.observed)],
            ["補正前の予測", rows.map((r) => r.before)],
            ["補正後の予測", rows.map((r) => r.after)],
          ],
          "グループ（予測の低い順）",
          "p",
        ),
      ],
      ["倍率は補正用レースだけで推定し、表とグラフは別に生成した評価用レースで算出しています。"],
    );
  },
};

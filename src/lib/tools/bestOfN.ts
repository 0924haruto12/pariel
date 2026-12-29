import { formatNumber } from "../format";
import { getQuantKernel } from "../quantEngine";
import { normalCdf } from "../quantFallback";
import { answer, BadInputError, fact, lineChart, table, type ToolDef } from "../types";

const CURVE_KS = [1, 10, 50, 100, 500, 1000, 5000];

export const bestOfNTool: ToolDef = {
  slug: "best-of-n",
  id: "best_of_n",
  usesWasm: true,
  category: "統計検証・リーク解析",
  group: "verification",
  algorithm: "数値積分 / 1因子モデル",
  title: "多数の条件を試したときの見かけの最高値",
  shortTitle: "多重検定",
  about:
    "実力が同じ条件をいくつも試すと、いちばん良い成績は偶然だけでも高く見えます。その期待値と、見つけた成績が偶然で出る確率を、条件どうしの相関を考慮して計算します。",
  seoTitle: "多数の条件を試したときの見かけの最高回収率（多重検定）｜PARIEL",
  seoDescription:
    "試した条件の数・点数・平均オッズ・条件どうしの相関から、偶然だけで出る最高回収率の期待値とFWER、Bonferroni上界をRust/WASMの数値積分で計算します。",
  keywords: ["データスヌーピング", "多重比較", "FWER", "Bonferroni", "erfc", "過剰適合"],
  inputs: [
    {
      name: "rules",
      label: "試した規則の数",
      type: "integer",
      default: "200",
      low: 1,
      high: 10_000_000,
      unit: "個",
    },
    {
      name: "n",
      label: "1つの規則の点数",
      type: "integer",
      default: "300",
      low: 1,
      high: 10_000_000,
      unit: "点",
    },
    {
      name: "odds",
      label: "平均オッズ",
      type: "number",
      default: "8.0",
      low: 1.01,
      step: "0.1",
      unit: "倍",
    },
    {
      name: "nullRoi",
      queryKey: "null",
      label: "本当の回収率",
      type: "percent",
      default: "80",
      low: 10,
      high: 200,
      step: "1",
      unit: "%",
    },
    {
      name: "alike",
      label: "規則どうしの相関",
      type: "percent",
      default: "30",
      low: 0,
      high: 99,
      step: "1",
      unit: "%",
      note: "似た条件を並べた探索ほど大きくします（0%で完全独立）。",
    },
    {
      name: "seen",
      label: "見つけた最高の回収率",
      type: "percent",
      default: "125",
      low: 1,
      high: 10_000,
      step: "1",
      unit: "%",
    },
  ],
  guide: {
    overview: [
      "200個の規則を試し、いちばん良かった回収率だけを取り上げると、実力がなくても100%を超えて見えます。初期値の条件では、最高値は平均で112%です。125%が偶然で出る確率も約7%あり、1つの規則だけを調べた場合（約0.06%）の100倍を超えます。",
      "このツールは、規則どうしに相関 ρ がある正規モデルを仮定し、k 個の最大値の期待値と、見つけた値以上が偶然で出る確率を数値積分で計算します。",
    ],
    formula:
      "σ = o · √(p(1−p) / n),   E[max] = μ + σ · √(1−ρ) · ∫₀^∞ (1 − Φ(x)^k − Φ(−x)^k) dx\nP(max ≥ seen) = ∫ [1 − Φ((z − √ρ·u)/√(1−ρ))^k] · φ(u) du",
    formulaNote:
      "o は平均オッズ、p は本当の回収率 ÷ 平均オッズ、μ は本当の回収率です。規則どうしに共通の因子 u を仮定し、似た規則を多く試した場合に補正しすぎないようにします。",
    pitfalls: [
      "「試した規則の数」には、最後に候補として残した数ではなく、過去のデータで比べた規則の総数を入れてください。",
      "正規分布で近似しています。平均オッズが高く点数が少ないと、実際の最高回収率はこの計算より高くなりやすくなります。",
    ],
    specs: [
      {
        label: "正規分布の計算（erfc）",
        detail:
          "|x| ≤ 1.2 ではべき級数、それより外側では連分数（Lentz法）で erfc を計算し、外部の数値ライブラリを使わずに Φ(z) を求めます。",
      },
      {
        label: "規則どうしの相関（1因子モデル）",
        detail:
          "Z_i = √ρ·U + √(1−ρ)·ε_i を仮定し、共通の因子 U について601点の数値積分を行って P(max Z_i ≥ z) を求めます。",
      },
      {
        label: "ほかの方法との比較",
        detail:
          "補正なしの p 値、相関を考慮した FWER、独立性を仮定しない Bonferroni 上界 min(1, k·p) を並べます。",
      },
    ],
  },
  run(parsed) {
    const rules = Number(parsed.rules);
    const n = Number(parsed.n);
    const odds = Number(parsed.odds);
    const nullRoi = Number(parsed.nullRoi);
    const alike = Number(parsed.alike);
    const seen = Number(parsed.seen);

    if (nullRoi / odds >= 1) {
      throw new BadInputError("このオッズでは、その回収率になりません。");
    }

    const out = getQuantKernel().bestOfNEval(
      rules,
      n,
      odds,
      nullRoi,
      alike,
      seen,
    );
    const top = out[0];
    const chance = out[1];
    const sd = out[2];
    const curveValues = CURVE_KS.map((_, i) => out[3 + i]);
    const zObs = sd > 0 ? (seen - nullRoi) / sd : 0;
    const pNaive = Math.max(0, Math.min(1, 1 - normalCdf(zObs)));
    const pBonferroni = Math.min(1, rules * pNaive);

    return answer(
      `本当の回収率がすべて ${formatNumber(100 * nullRoi, 0)}% でも、${formatNumber(rules, 0)}個試すと、いちばん良い規則は平均で ${formatNumber(100 * top, 0)}% に見えます。`,
      [
        fact("最高値の期待値 E[max]", top, "r", "", "", "", "見かけの最高の回収率"),
        fact(
          "偶然で出る確率（FWER）",
          chance,
          "p",
          `${formatNumber(rules, 0)}個のどれかが ${formatNumber(100 * seen, 0)}% 以上になる確率`,
          chance < 0.05 ? "ok" : "bad",
          "",
          "見つけた値が偶然で出る確率",
        ),
        fact("1つの規則のばらつき σ", sd, "r", "回収率の標準偏差", "", "", "1つの規則のばらつき"),
        fact("見つけた値の z", zObs, "f2", "本当の回収率から標準偏差いくつ分か"),
      ],
      [
        table(
          [
            ["試した数", "i"],
            ["見かけの最高の回収率", "r"],
          ],
          CURVE_KS.map((k, i) => [k, curveValues[i]]),
        ),
        table(
          [
            ["方法", "s"],
            ["p値", "e"],
            ["%", "p"],
            ["説明", "s"],
          ],
          [
            ["補正なし", pNaive, pNaive, "試した数を無視した値"],
            ["FWER（1因子モデル）", chance, chance, `相関 ${formatNumber(alike * 100, 0)}% を考慮`],
            ["Bonferroni 上界", pBonferroni, pBonferroni, "相関を仮定しない上界 min(1, k·p)"],
          ],
          "偶然で出る確率の比較",
        ),
      ],
      [
        lineChart(
          "試した規則の数と見かけの最高回収率",
          CURVE_KS.map((k) => `${k}個`),
          [["最高値の期待値", curveValues]],
          "試した数",
          "r",
          seen,
          "見つけた値",
        ),
      ],
      [
        "見つけた値が E[max] に近いなら、良い規則ではなく、偶然良かった規則を選んだ可能性があります。選ぶときに使っていない新しい期間で確かめてください。",
        "正規分布による近似です。オッズが高く点数が少ないと、実際の最高値はこれより高くなりやすくなります。",
      ],
    );
  },
};

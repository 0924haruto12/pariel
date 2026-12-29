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
  algorithm: "Gauss-Factor erfc Quadrature",
  title: "多重探索（データスヌーピング）E[max] & FWER 解析",
  shortTitle: "多重探索 E[max] 積分",
  about:
    "単因子相関モデルの下でE[max]とFWER P(max ≥ seen)を自前erfcによる数値積分で計算し、単一検定の楽観p値およびBonferroni上界との差を定量比較します。",
  seoTitle: "データスヌーピング・多重探索の偽回収率診断ツール｜PARIEL",
  seoDescription:
    "試した条件数・点数・平均オッズ・条件間の相関から、実力がなくても偶然生じる期待最大値E[max]とFWER・Bonferroni上界をRust/WASMで数値積分します。",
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
      "条件探索（グリッドサーチや特徴量スキャン）で200通りのルールを試し、一番良かった回収率125%だけを取り上げると、実力がなくても高確率で出現します。",
      "このツールは相関 ρ を持つ正規因子モデルの下で、k 個の最大値の期待値（台形則数値積分）と「観測された最高値以上が偶然出る確率」を算出します。",
    ],
    formula:
      "σ = o · √(p(1−p) / n),   E[max] = μ + σ · √(1−ρ) · ∫(1 − Φ(x)^k − Φ(−x)^k) dx\nP(max ≥ seen) = ∫ [1 − Φ((z − √ρ·u)/√(1−ρ))^k] · φ(u) du",
    formulaNote:
      "p = 本当の回収率 ÷ 平均オッズ。条件間に共通因子 u（寄与 √ρ）を仮定することで、似たルールを多数試した場合の過大補正を抑えます。",
    pitfalls: [
      "「試した規則の数」は実際に最終候補に残した数ではなく、過去データ上で覗いた・比べた条件の総数を入れてください。",
      "正規近似のため、平均オッズが高く点数が少ないケースでは、実際の見かけの最高回収率はさらに上振れしやすくなります。",
    ],
    specs: [
      {
        label: "自前実装 erfc（マジック係数表なし）",
        detail:
          "|x| ≤ 1.2 では冪級数展開、|x| > 1.2 では Lentz 連分数展開を用いて、外部数値ライブラリなしで 1e-14 級精度の正規累積分布 Φ(z) を実装しています。",
      },
      {
        label: "交換可能1因子相関モデル",
        detail:
          "Z_i = √ρ·U + √(1−ρ)·ε_i を仮定し、共通因子 U に関する601点ガウス重み数値積分で FWER P(max_i Z_i ≥ z_obs) を評価します。",
      },
      {
        label: "保守的上限との対比",
        detail:
          "補正なし単一検定 p = 1 − Φ(z_obs)、相関考慮の厳密 FWER、および独立性不要の Bonferroni 上界 min(1, k·p) を並べて過大・過小評価を確認できます。",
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
    const eMaxZ = sd > 0 ? (top - nullRoi) / sd : 0;
    const pNaive = Math.max(0, Math.min(1, 1 - normalCdf(zObs)));
    const pBonferroni = Math.min(1, rules * pNaive);

    return answer(
      `全部が本当は ${formatNumber(100 * nullRoi, 0)}% の規則でも、${formatNumber(rules, 0)}個試せば、最高で平均 ${formatNumber(100 * top, 0)}% に見えます。`,
      [
        fact("期待最大値 E[max]", top, "r", "", "", "", "見かけの最高の回収率"),
        fact(
          "多重比較 FWER p値",
          chance,
          "p",
          `相関 ρ = ${formatNumber(alike * 100, 0)}% 下の P(max ≥ seen)`,
          chance < 0.05 ? "ok" : "bad",
          "",
          "見つけた値が偶然で出る確率",
        ),
        fact("単一試行 SE σ", sd, "r", "1規則あたりの標準偏差", "", "", "1つの規則のばらつき"),
        fact("観測 z スコア", zObs, "f3", "(seen − nullRoi) / σ"),
        fact("E[max Z]", eMaxZ, "f3", "期待最大値の標準化スコア"),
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
            ["有意水準評価法", "s"],
            ["p値 / 誤陽性率", "e"],
            ["%表記", "p"],
            ["特徴", "s"],
          ],
          [
            ["単一検定（補正なし）", pNaive, pNaive, "探索数 k を無視した楽観値"],
            ["相関因子モデル FWER", chance, chance, `ρ = ${formatNumber(alike * 100, 0)}% の共通因子を考慮`],
            ["Bonferroni 上界", pBonferroni, pBonferroni, "min(1, k·p_single) の最悪ケース上界"],
          ],
          "単一検定・相関因子 FWER・Bonferroni 上界の比較",
        ),
      ],
      [
        lineChart(
          "試した規則の数と見かけの最高回収率",
          CURVE_KS.map((k) => `${k}個`),
          [["期待最大値", curveValues]],
          "試した数",
          "r",
          seen,
          "見つけた値",
        ),
      ],
      [
        "見つけた値がこの範囲なら、良い規則を見つけたのではなく、運の良い規則を選んだと考えるのが自然です。新しい期間の成績で確かめてください。",
        "正規近似です。オッズが高く点数が少ないと、実際の見かけはこれより大きくなります。",
      ],
    );
  },
};

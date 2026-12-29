import { formatNumber } from "../format";
import { getQuantKernel } from "../quantEngine";
import { answer, BadInputError, fact, lineChart, table, type ToolDef } from "../types";

const CURVE_KS = [1, 10, 50, 100, 500, 1000, 5000];

export const bestOfNTool: ToolDef = {
  slug: "best-of-n",
  id: "best_of_n",
  tier: "quant",
  usesWasm: true,
  category: "成績の検定",
  title: "多重探索（データスヌーピング）偽の最高回収率診断",
  shortTitle: "偽の最高回収率診断",
  about: "優位な規則が1つもなくても、条件を何十・何百個と試せば「見かけ上は優秀な規則」が現れます。その期待最大値と偶然確率を数値積分します。",
  seoTitle: "データスヌーピング・多重探索の偽回収率診断ツール｜PARIEL",
  seoDescription:
    "試した条件数・点数・平均オッズ・条件間の相関から、実力がなくても偶然生じる「見かけ上の最高回収率」をRust/WASMで数値計算。過剰適合の点検に必須。",
  keywords: ["データスヌーピング", "多重比較", "過剰適合", "バックテスト", "見かけの回収率"],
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
    faq: [
      {
        q: "見つけた値が「偽の最高回収率」以下ならどうすべき？",
        a: "偶然で十分に生じる水準であるため、そのルールをそのまま採用する根拠はありません。探索に使っていない新しい期間（フォワード・未閲覧OOS）で必ず検証してください。",
      },
      {
        q: "相関はどのくらいに設定すればいいですか？",
        a: "完全に別の条件なら 0%、同じモデルや特徴量の閾値違いを並べた場合なら 30〜70% 程度が現実的な目安です。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL 多重探索診断】${result.summary}`;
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

    return answer(
      `全部が本当は ${formatNumber(100 * nullRoi, 0)}% の規則でも、${formatNumber(rules, 0)}個試せば、最高で平均 ${formatNumber(100 * top, 0)}% に見えます。`,
      [
        fact("見かけの最高の回収率", top, "r"),
        fact(
          "見つけた値が偶然で出る確率",
          chance,
          "p",
          "",
          chance < 0.05 ? "ok" : "bad",
        ),
        fact("1つの規則のばらつき", sd, "r", "標準偏差"),
      ],
      [
        table(
          [
            ["試した数", "i"],
            ["見かけの最高の回収率", "r"],
          ],
          CURVE_KS.map((k, i) => [k, curveValues[i]]),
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

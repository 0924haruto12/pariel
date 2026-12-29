import { formatNumber } from "../format";
import { down100, kellyFraction, logGrowth } from "../math";
import { answer, barChart, fact, table, type ToolDef } from "../types";

const EDGE_NOTE =
  "的中率を過信すると、ケリーの金額は賭けすぎになります。実際には4分の1から半分までに抑えるのが無難です。";

export const kellyTool: ToolDef = {
  slug: "kelly",
  id: "kelly",
  tier: "core",
  category: "資金配分",
  title: "ケリー基準・最適賭け金計算",
  shortTitle: "ケリー基準",
  about: "資金の長期的な伸びがいちばん速くなる賭け金の割合と金額を、的中率とオッズから計算します。",
  seoTitle: "ケリー基準計算ツール（ハーフ・クォーター対応）｜PARIEL",
  seoDescription:
    "的中率・オッズ・資金からフルケリー・ハーフケリー・クォーターケリーの最適賭け金を100円単位で算出。賭けすぎたときの成長率低下もグラフで可視化します。",
  keywords: ["ケリー基準", "ハーフケリー", "クォーターケリー", "資金管理", "期待値"],
  inputs: [
    {
      name: "p",
      label: "的中率",
      type: "percent",
      default: "22",
      low: 0.1,
      high: 99.9,
      step: "0.1",
      unit: "%",
    },
    {
      name: "odds",
      label: "オッズ",
      type: "number",
      default: "5.0",
      low: 1.01,
      step: "0.1",
      unit: "倍",
    },
    {
      name: "bank",
      label: "資金",
      type: "number",
      default: "100000",
      low: 100,
      step: "1000",
      unit: "円",
    },
    {
      name: "fraction",
      label: "ケリーの割合",
      type: "choice",
      default: "0.25",
      options: [
        ["0.25", "4分の1"],
        ["0.5", "半分"],
        ["1", "全額"],
      ],
    },
  ],
  guide: {
    overview: [
      "ケリー基準は「同じ条件で繰り返し賭けたとき、複利での資金成長率を最大化する割合」を求める古典的な資金管理ルールです。",
      "期待値が100%を超えない場合は「賭けない（0円）」が最適解になります。また、全額ケリーの2倍を超えて賭けると期待値がプラスでも長期的な資金は減り始めます。",
    ],
    formula: "f* = (p × o − 1) ÷ (o − 1)\n期待対数成長率 g(f) = p × ln(1 + f(o − 1)) + (1 − p) × ln(1 − f)",
    formulaNote:
      "p は的中率（0〜1）、o はオッズ、f は資金に対する賭け割合です。金額は100円未満を切り捨てて算出します。",
    pitfalls: [
      "的中率 p の見積もりが実際より少しでも高いと、フルケリーでも大きく賭けすぎになり、急激なドローダウンを招きます。",
      "実務では見積もり誤差を見込んで、クォーターケリー（1/4）やハーフケリー（1/2）に抑えて使うのが一般的です。",
    ],
    faq: [
      {
        q: "ハーフケリー・クォーターケリーとは？",
        a: "フルケリー（全額）で出た割合を 0.5倍・0.25倍に縮める運用です。たとえばハーフケリーは理論上の成長率の75%を保ちながら、資金の振れ幅を大きく抑えられます。",
      },
      {
        q: "「賭けないのが最善です」と出るのはなぜですか？",
        a: "「的中率 × オッズ」が1.0倍（期待値100%）以下の場合、どんな賭け方でも繰り返すほど資金が減るため、ケリー基準では0円となります。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL ケリー基準計算】推奨賭け金は ${result.summary}`;
  },
  run(parsed) {
    const p = Number(parsed.p);
    const odds = Number(parsed.odds);
    const bank = Number(parsed.bank);
    const part = Number(parsed.fraction);
    const best = kellyFraction(p, odds);

    if (best === 0) {
      return answer(
        `期待値が ${formatNumber(100 * p * odds, 0)}% なので、賭けないのが最善です。`,
        [
          fact("期待値", p * odds, "r", "", "bad"),
          fact("必要なオッズ", 1 / p, "x"),
        ],
      );
    }

    const share = best * part;
    const gRate = logGrowth(p, odds, share);
    const doubleIn = gRate > 0 ? Math.log(2) / gRate : null;
    const multipliers: Array<[number, string]> = [
      [0.25, "4分の1"],
      [0.5, "半分"],
      [1, "全額"],
      [1.5, "1.5倍（賭けすぎ）"],
      [2, "2倍（賭けすぎ）"],
    ];
    const rows = multipliers.map(([k, name]) => {
      const g = logGrowth(p, odds, best * k);
      return [name, best * k, down100(bank * best * k), Number.isFinite(g) ? 100 * g : null];
    });

    return answer(
      `${down100(bank * share).toLocaleString("en-US")}円（資金の ${formatNumber(100 * share, 1)}%）です。`,
      [
        fact("期待値", p * odds, "r", "", "ok"),
        fact("全額ケリー", best, "p"),
        fact(
          "資金が2倍になるまで",
          doubleIn,
          "i",
          "平均の伸びで計算した場合",
          "",
          "回",
        ),
      ],
      [
        table(
          [
            ["賭け方", "s"],
            ["資金に対する割合", "p"],
            ["金額", "y"],
            ["1回の成長率（%）", "f3"],
          ],
          rows,
        ),
      ],
      [
        barChart(
          "ケリー倍率ごとの1回の成長率（%）",
          rows.map((r) => ({
            label: String(r[0]),
            value: typeof r[3] === "number" ? r[3] : null,
          })),
          "f3",
          0,
          "0%",
        ),
      ],
      [EDGE_NOTE],
    );
  },
};

import { formatNumber, formatSig2 } from "../format";
import { atLeast } from "../math";
import { answer, BadInputError, barChart, fact, table, type ToolDef } from "../types";

function likely(p: number): string {
  if (p > 0.1) return "偶然でも十分に起こります";
  if (p > 0.05) return "偶然でもたまに起こります";
  if (p > 0.01) return "偶然では起こりにくい結果です";
  return "偶然ではほとんど起こりません";
}

export const luckTool: ToolDef = {
  slug: "luck",
  id: "luck",
  tier: "core",
  category: "成績の検定",
  title: "「運か実力か」回収率の統計検定",
  shortTitle: "運か実力か検定",
  about: "購入点数・的中数・平均オッズから、「実力がなくても偶然この成績以上になる確率」を正確な二項検定で算出します。",
  seoTitle: "競馬の回収率は運か実力か？二項検定ツール（p値計算）｜PARIEL",
  seoDescription:
    "購入点数・的中数・的中時平均オッズを入力するだけで、回収率が偶然の上振れなのか実力によるものなのかを正確な二項検定（p値）で判定します。結果URLのシェアにも対応。",
  keywords: ["回収率 検定", "運か実力か", "p値", "二項検定", "有意差"],
  inputs: [
    {
      name: "n",
      label: "買った点数",
      type: "integer",
      default: "200",
      low: 1,
      high: 10_000_000,
      unit: "点",
    },
    {
      name: "hits",
      label: "的中した点数",
      type: "integer",
      default: "48",
      low: 0,
      high: 10_000_000,
      unit: "点",
    },
    {
      name: "odds",
      label: "的中時の平均オッズ",
      type: "number",
      default: "5.2",
      low: 1.01,
      step: "0.1",
      unit: "倍",
    },
    {
      name: "nullRoi",
      queryKey: "null",
      label: "実力がない場合の回収率",
      type: "percent",
      default: "80",
      low: 10,
      high: 200,
      step: "1",
      unit: "%",
      note: "単勝の払戻率は80%です。100にすると「損も得もしていない」という仮定になります。",
    },
  ],
  guide: {
    overview: [
      "数百点程度の買い目では、回収率120%であっても「ただ運が良かっただけ」で十分に起こり得ます。",
      "このツールは正則化不完全ベータ関数を用いた正確な二項検定により、「実力がない仮定（たとえば払戻率80%どおり・収支トントン100%）」のもとで現在の的中数以上になる確率（片側p値）を計算します。",
    ],
    formula: "基準的中率 p₀ = min(1, 仮定回収率 ÷ 的中時平均オッズ)\n偶然の確率 = P(X ≥ hits),  X ~ Binomial(n, p₀)",
    formulaNote:
      "正規近似を使わず二項分布の正確な上側確率を計算しているため、的中数が少ないケースでも偏りがありません。",
    pitfalls: [
      "条件を何十個も試して「いちばん回収率が良かった条件」だけを後から検定すると、p値は実態より極端に小さく出ます（多重比較の罠）。",
      "万馬券1本で回収率が大きく跳ねている場合、平均オッズによる二項検定では上振れの強さを過小評価します。大当たりを除いた成績でも試してみてください。",
    ],
    faq: [
      {
        q: "p値が何%を下回れば「実力がある」と言えますか？",
        a: "統計学では一般に5%未満が目安とされますが、複数の買い方を試したあとであれば1%や0.1%未満といった、より厳しい基準で見る必要があります。",
      },
      {
        q: "「入力した仮定」は80%と100%のどちらにすべきですか？",
        a: "「市場のランダム買い（控除率負け）より優れているか」なら80%（単勝の場合）、「本当に儲かっているか（控除率の壁を超えているか）」なら100%を基準にします。",
      },
    ],
  },
  shareText(result, raw) {
    const n = raw.n ?? "200";
    const hits = raw.hits ?? "48";
    const roi = result.facts[0]?.value;
    const chance = result.facts[1]?.value;
    const roiLabel = typeof roi === "number" ? `${formatNumber(100 * roi, 0)}%` : "—";
    const pLabel = typeof chance === "number" ? `${formatSig2(100 * chance)}%` : "—";
    return `【PARIEL 運か実力か検定】${n}点中${hits}的中（回収率${roiLabel}）→ 実力がなくても偶然起こる確率は ${pLabel}！`;
  },
  run(parsed) {
    const n = Number(parsed.n);
    const hits = Number(parsed.hits);
    const odds = Number(parsed.odds);
    const nullRoi = Number(parsed.nullRoi);

    if (hits > n) {
      throw new BadInputError("的中した点数が、買った点数より多くなっています。");
    }

    const hypotheses: Array<[string, number]> = [
      ["入力した仮定", nullRoi],
      ["払戻率どおり", 0.8],
      ["損も得もしない", 1.0],
    ];
    const rows = hypotheses.map(([name, roi]) => {
      const p0 = Math.min(1.0, roi / odds);
      return [name, roi, p0, p0 * n, atLeast(hits, n, p0)] as const;
    });
    const chance = rows[0][4];

    return answer(
      `実力がなくても、${formatSig2(100 * chance)}% の確率でこの成績以上になります。${likely(chance)}。`,
      [
        fact("回収率", (hits * odds) / n, "r"),
        fact("偶然の確率", chance, "p", "", chance < 0.05 ? "ok" : ""),
        fact("期待される的中数", rows[0][3], "f1", "", "", "本"),
      ],
      [
        table(
          [
            ["仮定", "s"],
            ["回収率", "r"],
            ["的中率", "p"],
            ["期待される的中数", "f1"],
            ["この成績以上の確率", "p"],
          ],
          rows.map((r) => [...r]),
        ),
      ],
      [
        barChart(
          "仮定ごとの偶然起こる確率",
          rows.map((r) => ({ label: r[0], value: r[4] })),
          "p",
          0.05,
          "有意水準 5%",
        ),
      ],
      [
        "条件をいくつも試して良いものを選んだ場合、この確率は小さく出すぎます。複数条件を比べたときは、試した数に応じた補正が必要です。",
      ],
    );
  },
};

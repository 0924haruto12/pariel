import { getQuantKernel } from "../quantEngine";
import { answer, BadInputError, fact, lineChart, table, type ToolDef } from "../types";

export const sprtTool: ToolDef = {
  slug: "sprt",
  id: "sprt",
  tier: "quant",
  usesWasm: true,
  category: "成績の検定",
  title: "Wald 逐次確率比検定（継続・撤退判定）",
  shortTitle: "SPRT 逐次判定",
  about: "毎回結果を見ながら判定しても誤判定率が増えない Wald の逐次確率比検定で、「継続」「撤退」「判定保留」とその境界線を計算します。",
  seoTitle: "Wald 逐次確率比検定（SPRT）継続・撤退ライン計算ツール｜PARIEL",
  seoDescription:
    "購入点数・的中数・平均オッズ・許容誤り率（α/β）から、SPRTの対数尤度比スコア・継続/撤退境界・平均判定点数（ASN）を算出します。",
  keywords: ["SPRT", "逐次確率比検定", "Wald", "撤退ライン", "継続判定", "フォワード検証"],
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
      name: "bad",
      label: "やめたい回収率（H₀）",
      type: "percent",
      default: "80",
      low: 10,
      high: 300,
      step: "1",
      unit: "%",
    },
    {
      name: "good",
      label: "続けたい回収率（H₁）",
      type: "percent",
      default: "110",
      low: 10,
      high: 1000,
      step: "1",
      unit: "%",
    },
    {
      name: "alpha",
      label: "誤って続ける確率（α）",
      type: "percent",
      default: "5",
      low: 0.1,
      high: 40,
      step: "0.5",
      unit: "%",
    },
    {
      name: "beta",
      label: "誤ってやめる確率（β）",
      type: "percent",
      default: "10",
      low: 0.1,
      high: 40,
      step: "0.5",
      unit: "%",
    },
  ],
  guide: {
    overview: [
      "通常の仮説検定では「毎回成績を見て有意になったら止める（ピーキング）」を行うと、第1種の過誤（誤陽性）が際限なく膨らみます。",
      "Wald の逐次確率比検定（SPRT）は、あらかじめ上下の対数尤度比の境界線を決めておくことで、1点ごとに確認しても α と β の誤り率を守りながら最小の平均サンプル数（ASN）で判断できます。",
    ],
    formula:
      "Λₙ = hits·ln(p₁/p₀) + (n − hits)·ln((1−p₁)/(1−p₀))\n上限 A = ln((1−β)/α),   下限 B = ln(β/(1−α))",
    formulaNote:
      "p₀ = H₀回収率 ÷ オッズ、p₁ = H₁回収率 ÷ オッズ。スコア Λₙ が上限 A 以上で「継続」、下限 B 以下で「撤退」を判定します。",
    pitfalls: [
      "仮説（H₀・H₁）と誤り率（α・β）は必ず検証を始める前に固定してください。途中で都合よく書き換えると統計保証が失われます。",
      "実際の配当が大きくばらつく場合、平均オッズによる二項SPRTは近似になります。極端な大穴が1本だけ混ざったときなどは注意して解釈してください。",
    ],
    faq: [
      {
        q: "「判定までの平均（ASN）」とは何ですか？",
        a: "もし本当の回収率が H₁（続けたい回収率）と等しかったときに、上限または下限へ到達して判定が終わるまでの平均的な点数です。",
      },
      {
        q: "表の「—」は何を意味しますか？",
        a: "その点数では、全外れでも下限に届かない（または全的中でも上限に届かない）ため、まだ判定が確定し得ないことを示します。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL SPRT 逐次判定】${result.summary}`;
  },
  run(parsed) {
    const n = Number(parsed.n);
    const hits = Number(parsed.hits);
    const odds = Number(parsed.odds);
    const bad = Number(parsed.bad);
    const good = Number(parsed.good);
    const alpha = Number(parsed.alpha);
    const beta = Number(parsed.beta);

    if (hits > n) {
      throw new BadInputError("的中した点数が、買った点数より多くなっています。");
    }
    const p0 = bad / odds;
    const p1 = good / odds;
    if (!(p0 < p1 && p1 < 1)) {
      throw new BadInputError(
        "「やめたい回収率」より「続けたい回収率」を高くし、どちらもオッズより小さくしてください。",
      );
    }

    const out = getQuantKernel().sprtEval(n, hits, odds, bad, good, alpha, beta);
    const score = out[0];
    const top = out[1];
    const bottom = out[2];
    const asn = out[3];

    const verdict =
      score >= top
        ? "続けてよい成績です"
        : score <= bottom
          ? "やめたほうがよい成績です"
          : "まだ判断できません";

    const rows: Array<[number, number | null, number | null]> = [];
    for (let i = 4; i < out.length; i += 3) {
      rows.push([
        out[i],
        out[i + 1] >= 0 ? out[i + 1] : null,
        out[i + 2] >= 0 ? out[i + 2] : null,
      ]);
    }

    return answer(
      `${verdict}。`,
      [
        fact(
          "いまの点",
          score,
          "f2",
          "",
          score >= top ? "ok" : score <= bottom ? "bad" : "",
        ),
        fact("続ける線", top, "f2", "これ以上で継続判定"),
        fact("やめる線", bottom, "f2", "これ以下で撤退判定"),
        fact("判定までの平均", asn, "i", "本当に続けたい回収率だった場合", "", "点"),
      ],
      [
        table(
          [
            ["点数", "i"],
            ["的中がこれ以下ならやめる", "i"],
            ["的中がこれ以上なら続ける", "i"],
          ],
          rows,
        ),
      ],
      [
        lineChart(
          "点数ごとの継続・撤退ライン（必要的中数）",
          rows.map((r) => `${r[0]}点`),
          [
            ["続ける線", rows.map((r) => r[2])],
            ["やめる線", rows.map((r) => r[1])],
          ],
          "点数",
          "i",
        ),
      ],
      [
        "毎回見て判定しても、間違える確率が増えない方法です（Wald の逐次確率比検定）。基準は、始める前に決めて動かさないでください。",
      ],
    );
  },
};

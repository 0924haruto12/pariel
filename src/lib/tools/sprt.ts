import { formatNumber } from "../format";
import { getQuantKernel } from "../quantEngine";
import { normalCdf } from "../quantFallback";
import { answer, BadInputError, fact, lineChart, table, type ToolDef } from "../types";

function invNormalCdf(p: number): number {
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (normalCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

export const sprtTool: ToolDef = {
  slug: "sprt",
  id: "sprt",
  usesWasm: true,
  category: "統計検証・リーク解析",
  group: "verification",
  algorithm: "Wald LLR / KL Drift / ASN",
  title: "Wald 逐次確率比検定（LLR 境界＆ASN 効率）",
  shortTitle: "Wald SPRT 逐次検定",
  about:
    "逐次ピーキング下で誤り率(α, β)を制御する Wald SPRT の対数尤度比 Λₙ・継続/撤退境界・KL ドリフト・ASN(H₀/H₁)を計算し、固定標本検定に対する標本削減効率を評価します。",
  seoTitle: "Wald 逐次確率比検定（SPRT）継続・撤退ライン計算ツール｜PARIEL",
  seoDescription:
    "購入点数・的中数・平均オッズ・許容誤り率（α/β）から、SPRTの対数尤度比Λₙ・継続/撤退境界・KLドリフト・ASN・固定標本N_fixedとの削減率を算出します。",
  keywords: ["SPRT", "逐次確率比検定", "Wald", "KLダイバージェンス", "ASN", "フォワード検証"],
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
    specs: [
      {
        label: "Wald の最適性定理",
        detail:
          "同一の第1種・第2種過誤率 (α, β) を満たすすべての逐次・固定検定の中で、H₀ / H₁ 下の期待判定サンプル数 ASN を最小化します（オーバーシュート無視時）。",
      },
      {
        label: "KL ドリフトと期待停止時間",
        detail:
          "1試行あたりの期待対数尤度比は D_KL(p₁‖p₀)（H₁下）・−D_KL(p₀‖p₁)（H₀下）に一致し、ASN = E[Λ_τ] ÷ drift で算出されます。",
      },
      {
        label: "固定標本検定 N_fixed との比較",
        detail:
          "同じ (α, β) を持つ片側正規近似固定検定 N_fixed = [(z_{1−α}σ₀ + z_{1−β}σ₁) / (p₁−p₀)]² と対比し、早期停止による標本削減率を示します。",
      },
    ],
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

    const dkl10 =
      p1 * Math.log(p1 / p0) + (1 - p1) * Math.log((1 - p1) / (1 - p0));
    const dkl01 =
      p0 * Math.log(p0 / p1) + (1 - p0) * Math.log((1 - p0) / (1 - p1));
    const asnH0 = ((1 - alpha) * bottom + alpha * top) / -dkl01;
    const zAlpha = invNormalCdf(1 - alpha);
    const zBeta = invNormalCdf(1 - beta);
    const nFixed = Math.ceil(
      ((zAlpha * Math.sqrt(p0 * (1 - p0)) + zBeta * Math.sqrt(p1 * (1 - p1))) /
        (p1 - p0)) **
        2,
    );
    const savingH1 = nFixed > 0 ? 1 - asn / nFixed : 0;
    const savingH0 = nFixed > 0 ? 1 - asnH0 / nFixed : 0;

    const verdict =
      score >= top
        ? "継続判定（Λₙ ≥ A）"
        : score <= bottom
          ? "撤退判定（Λₙ ≤ B）"
          : "判定保留（B < Λₙ < A）";

    const rows: Array<[number, number | null, number | null]> = [];
    for (let i = 4; i < out.length; i += 3) {
      rows.push([
        out[i],
        out[i + 1] >= 0 ? out[i + 1] : null,
        out[i + 2] >= 0 ? out[i + 2] : null,
      ]);
    }

    return answer(
      `${verdict}：Λₙ = ${formatNumber(score, 2)}（継続境界 A = ${formatNumber(top, 2)} / 撤退境界 B = ${formatNumber(bottom, 2)}）。`,
      [
        fact(
          "対数尤度比 Λₙ",
          score,
          "f2",
          `n = ${n}, hits = ${hits}`,
          score >= top ? "ok" : score <= bottom ? "bad" : "",
          "",
          "いまの点",
        ),
        fact("継続境界 A", top, "f2", "ln((1−β)/α)", "", "", "続ける線"),
        fact("撤退境界 B", bottom, "f2", "ln(β/(1−α))", "", "", "やめる線"),
        fact("平均判定数 ASN(H₁)", asn, "i", `固定検定比 −${formatNumber(savingH1 * 100, 0)}%`, "", "点", "判定までの平均"),
        fact("KL ドリフト D_KL(p₁‖p₀)", dkl10, "f4", "H₁下の1点あたり期待増分"),
        fact("平均判定数 ASN(H₀)", asnH0, "i", `固定検定比 −${formatNumber(savingH0 * 100, 0)}%`, "", "点"),
        fact("固定標本 N_fixed", nFixed, "i", "同一 (α, β) の正規近似", "", "点"),
      ],
      [
        table(
          [
            ["点数", "i"],
            ["撤退境界 (hits ≤)", "i", "的中がこれ以下ならやめる"],
            ["継続境界 (hits ≥)", "i", "的中がこれ以上なら続ける"],
          ],
          rows,
        ),
        table(
          [
            ["仮説 / 手法", "s"],
            ["期待判定点数", "i"],
            ["対 N_fixed 比", "p"],
            ["1試行 KL ドリフト", "f4"],
          ],
          [
            ["Wald SPRT（真値 H₁）", asn, asn / nFixed, dkl10],
            ["Wald SPRT（真値 H₀）", asnH0, asnH0 / nFixed, dkl01],
            ["固定標本検定（片側近似）", nFixed, 1.0, null],
          ],
          "Wald SPRT と固定標本検定の標本効率比較",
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

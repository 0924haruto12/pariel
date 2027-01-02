import { formatNumber } from "../format";
import { getQuantKernel, requireResult } from "../quantEngine";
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
  algorithm: "Wald SPRT / 平均標本数",
  title: "逐次確率比検定（SPRT）",
  shortTitle: "逐次検定（SPRT）",
  about:
    "成績を1点ごとに確認しながら継続か停止かを判定します。途中で何度確認しても誤判定率を事前に決めた水準の近くに保てます。判定までに必要な平均点数を、点数を固定した検定と比較できます。",
  seoTitle: "逐次確率比検定（SPRT）で続ける・やめるを判定｜PARIEL",
  seoDescription:
    "買った点数・的中数・平均オッズと許容する誤り率から、続ける線とやめる線、判定までの平均点数を計算し、点数を固定した検定と比べます。Rust/WASMで動きます。",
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
      "通常の仮説検定でデータが増えるたびに判定をくり返し、有意になった時点で打ち切ると、誤って効果ありとみなす確率が確認回数とともに膨らみます。",
      "Waldの逐次確率比検定（SPRT）は対数尤度比の上下境界をあらかじめ固定する手法です。1点ごとに確認しても誤判定率はおよそ α・β に収まり、判定までの平均点数（ASN）も短くできます。",
    ],
    formula:
      "Λₙ = hits·ln(p₁/p₀) + (n − hits)·ln((1−p₁)/(1−p₀))\n上限 A = ln((1−β)/α),   下限 B = ln(β/(1−α))",
    formulaNote:
      "p₀ = H₀回収率 ÷ オッズ、p₁ = H₁回収率 ÷ オッズです。Λₙ が上限 A 以上なら継続、下限 B 以下なら停止と判定します。",
    pitfalls: [
      "仮説（H₀・H₁）と誤り率（α・β）は必ず検証開始前に固定してください。途中で変更すると誤り率の保証が失われます。",
      "すべての的中を平均オッズで払い戻す前提の近似です。払戻しのばらつきが大きいときは実際の誤り率が α・β からずれます。",
    ],
    specs: [
      {
        label: "平均点数が最小になる性質",
        detail:
          "同じ誤り率を満たす検定の中で、H₀ と H₁ のどちらが正しい場合でも、判定までの平均点数が最小になります（Wald–Wolfowitz の定理。境界を行き過ぎる分は無視しています）。",
      },
      {
        label: "判定までの平均点数の計算",
        detail:
          "対数尤度比は1点あたり平均で D_KL(p₁‖p₀)（H₁ が正しい場合）、または −D_KL(p₀‖p₁)（H₀ が正しい場合）だけ動きます。停止時の期待値をこの値で割ると ASN になります。",
      },
      {
        label: "点数を固定した検定との比較",
        detail:
          "同じ α と β を満たす片側検定に必要な点数 N = [(z_{1−α}σ₀ + z_{1−β}σ₁) / (p₁−p₀)]² を正規近似で求め、早く止まることで減る割合を示します。",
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
      throw new BadInputError("的中した点数が買った点数より多くなっています。");
    }
    const p0 = bad / odds;
    const p1 = good / odds;
    if (!(p0 < p1 && p1 < 1)) {
      throw new BadInputError(
        "「やめたい回収率」より「続けたい回収率」を高くし、どちらも「平均オッズ × 100%」未満にしてください（的中率が100%未満になる範囲）。",
      );
    }

    const out = requireResult(getQuantKernel().sprtEval(n, hits, odds, bad, good, alpha, beta));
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
        ? "続ける"
        : score <= bottom
          ? "やめる"
          : "まだ判定できません";

    const rows: Array<[number, number | null, number | null]> = [];
    for (let i = 4; i < out.length; i += 3) {
      rows.push([
        out[i],
        out[i + 1] >= 0 ? out[i + 1] : null,
        out[i + 2] >= 0 ? out[i + 2] : null,
      ]);
    }

    return answer(
      `判定：${verdict}。対数尤度比は ${formatNumber(score, 2)} で、${formatNumber(top, 2)} 以上なら続ける、${formatNumber(bottom, 2)} 以下ならやめます。`,
      [
        fact(
          "対数尤度比 Λₙ",
          score,
          "f2",
          `${formatNumber(n, 0)}点中 ${formatNumber(hits, 0)}点的中`,
          score >= top ? "ok" : score <= bottom ? "bad" : "",
          "",
          "いまの点",
        ),
        fact("続ける境界 A", top, "f2", "ln((1−β)/α)", "", "", "続ける線"),
        fact("やめる境界 B", bottom, "f2", "ln(β/(1−α))", "", "", "やめる線"),
        fact("平均点数（H₁が正しい場合）", asn, "i", `点数を固定した検定より ${formatNumber(savingH1 * 100, 0)}% 少ない`, "", "点", "判定までの平均"),
        fact("1点あたりの増分 D_KL(p₁‖p₀)", dkl10, "f4", "H₁が正しい場合の平均"),
        fact("平均点数（H₀が正しい場合）", asnH0, "i", `点数を固定した検定より ${formatNumber(savingH0 * 100, 0)}% 少ない`, "", "点"),
        fact("点数を固定した検定", nFixed, "i", "同じ α と β に必要な点数", "", "点"),
      ],
      [
        table(
          [
            ["点数", "i"],
            ["やめる的中数（以下）", "i", "的中がこれ以下ならやめる"],
            ["続ける的中数（以上）", "i", "的中がこれ以上なら続ける"],
          ],
          rows,
        ),
        table(
          [
            ["方法", "s"],
            ["平均点数", "i"],
            ["固定した場合との比", "p"],
            ["1点あたりの増分", "f4"],
          ],
          [
            ["SPRT（H₁が正しい場合）", asn, asn / nFixed, dkl10],
            ["SPRT（H₀が正しい場合）", asnH0, asnH0 / nFixed, dkl01],
            ["点数を固定した検定", nFixed, 1.0, null],
          ],
          "点数を固定した検定との比較",
        ),
      ],
      [
        lineChart(
          "点数ごとの続ける線とやめる線（回収率）",
          rows.map((r) => `${r[0]}点`),
          [
            ["続ける線", rows.map((r) => (r[2] === null ? null : (r[2] * odds) / r[0]))],
            ["やめる線", rows.map((r) => (r[1] === null ? null : (r[1] * odds) / r[0]))],
          ],
          "点数",
          "r",
          (hits * odds) / n,
          `現在（${formatNumber(n, 0)}点）`,
        ),
      ],
      [
        "点数が増えるほど2本の線は近づき、判定に必要な回収率の差が小さくなります。",
      ],
    );
  },
};

import { formatNumber } from "../format";
import { readRunners } from "../parse";
import { getQuantKernel, requireResult } from "../quantEngine";
import { answer, barChart, fact, table, type ToolDef } from "../types";

const DEFAULT_RUNNERS =
  "1 2.5\n2 4.0\n3 6.5\n4 9.0\n5 14\n6 21\n7 33\n8 40";

export const devigTool: ToolDef = {
  slug: "devig",
  id: "devig",
  usesWasm: true,
  category: "最適化・最尤推定",
  group: "optimization",
  algorithm: "二分法 / Shin (1993)",
  title: "オッズから控除率を除く4つの方法",
  shortTitle: "控除率の除去",
  about:
    "オッズの逆数を足し合わせると控除率の分だけ1を超えます。この超過分を取り除いて勝率へ変換する4つの手法（比例・べき乗・Shin・オッズ比）を同じオッズに適用し、結果の違いを比較します。",
  seoTitle: "オッズから控除率を除く4つの方法（べき乗・Shin・オッズ比）｜PARIEL",
  seoDescription:
    "単勝オッズから控除率を除く4つの方法（比例、べき乗、Shin、オッズ比）をRust/WASMで計算し、各馬の推定勝率と方法による差を表とグラフで比べます。",
  keywords: ["控除率除去", "devig", "Shin法", "べき乗法", "オッズ比", "KLダイバージェンス"],
  inputs: [
    {
      name: "runners",
      label: "出走馬（馬番 オッズ）",
      type: "runners",
      need: false,
      rows: 9,
      default: DEFAULT_RUNNERS,
      note: "1行に1頭：馬番 オッズ（例：1 2.5）。勝率列を付けても控除率除去の比較にはオッズのみを使用します。",
    },
  ],
  guide: {
    overview: [
      "表示オッズの逆数和（オーバーラウンド）は控除率の分だけ100%を超えています。これを合計100%の勝率へ変換する方法は複数あり、人気薄の馬ほど手法ごとの勝率比が大きく開きます。",
      "ここでは同じオッズに4手法を適用して馬ごとの差を比較します。比例法以外の3手法は、確率合計が1になるパラメータを二分法で求めます。",
    ],
    formula:
      "比例: pᵢ ∝ 1/oᵢ\nべき乗: Σ (1/oᵢ)^k = 1\nShin (1993): Σ [(√(z² + 4(1−z)(1/oᵢ)²/S) − z) ÷ 2(1−z)] = 1\nオッズ比: Σ [rᵢ ÷ (c + rᵢ − c·rᵢ)] = 1  (rᵢ = 1/oᵢ)",
    formulaNote:
      "S = Σ(1/oᵢ) はオーバーラウンドです。べき乗・Shin・オッズ比はいずれも人気薄の勝率を強めに下げることで、本命-大穴バイアス（FLB）を表現しています。",
    pitfalls: [
      "各手法は控除率の掛かり方について異なる仮定を置いています。パリミュチュエル方式では控除率が全馬一律なので、比例以外の手法で変わる分は控除の偏りではなく投票の偏り（FLB）の補正として解釈します。",
      "1レースのオッズだけではどの手法が適切か決まりません。手法を変えても結論が揺らがないか確かめてください。",
    ],
    specs: [
      {
        label: "二分法の精度",
        detail:
          "最大200回（Shin、べき乗）または300回（オッズ比）の二分探索を行い、区間が倍精度で区別できなくなるまで絞り込みます。",
      },
      {
        label: "方法どうしの距離",
        detail:
          "比例正規化 p_prop を基準分布として、Shannon エントロピー H(p)、KLダイバージェンス D_KL(p ‖ p_prop)、全変動距離 TV = ½Σ|p − p_prop|、本命確率シフト量を算出します。",
      },
      {
        label: "本命-大穴バイアス",
        detail:
          "人気のない馬ほどオッズから計算した勝率が実際より高くなりやすい傾向を本命-大穴バイアス（Favorite-Longshot Bias）と呼びます。比例以外の3手法は、この傾向を異なる仮定で補正します。",
      },
    ],
  },
  run(parsed) {
    const runners = readRunners(String(parsed.runners ?? ""), false);
    const odds = runners.map((r) => r.odds);
    const overround = odds.reduce((sum, o) => sum + 1 / o, 0);

    const out = requireResult(getQuantKernel().devigCompare(Float64Array.from(odds)));
    const k = out[0];
    const z = out[1];
    const c = out[2];

    const rows = runners
      .map((r, i) => {
        const base = 3 + i * 4;
        const plain = out[base];
        const power = out[base + 1];
        const shin = out[base + 2];
        const ratio = out[base + 3];
        const spread =
          Math.max(plain, power, shin, ratio) - Math.min(plain, power, shin, ratio);
        return [r.no, r.odds, plain, power, shin, ratio, 100 * spread] as const;
      })
      .sort((a, b) => a[1] - b[1]);

    const widest = rows.reduce((best, cur) => (cur[6] > best[6] ? cur : best), rows[0]);

    const propDist = rows.map((r) => r[2]);
    const methodSpecs: Array<{ name: string; dist: number[] }> = [
      { name: "比例正規化", dist: propDist },
      { name: "べき乗法 (Power)", dist: rows.map((r) => r[3]) },
      { name: "Shin (1993)", dist: rows.map((r) => r[4]) },
      { name: "オッズ比 (Odds Ratio)", dist: rows.map((r) => r[5]) },
    ];
    const metricRows = methodSpecs.map(({ name, dist }) => {
      const sumP = dist.reduce((s, v) => s + v, 0);
      const residual = Math.abs(sumP - 1);
      const entropy = -dist.reduce((s, p) => s + (p > 0 ? p * Math.log(p) : 0), 0);
      const kl = dist.reduce(
        (s, p, i) => s + (p > 0 && propDist[i] > 0 ? p * Math.log(p / propDist[i]) : 0),
        0,
      );
      const tv = 0.5 * dist.reduce((s, p, i) => s + Math.abs(p - propDist[i]), 0);
      const favShiftPp = (dist[0] - propDist[0]) * 100;
      const favShiftText = `${favShiftPp >= 0 ? "+" : ""}${formatNumber(favShiftPp, 2)} pt`;
      return [name, residual, entropy, kl, tv, favShiftText];
    });

    return answer(
      `手法による差が最も大きいのは ${widest[0]}番で、推定勝率が最大 ${formatNumber(widest[6], 1)} ポイント変わります。`,
      [
        fact("オーバーラウンド", overround, "r", "1/オッズの合計（100%超過分が控除）"),
        fact("べき乗指数 k", k, "f3", "1より大きいほど穴馬を圧縮"),
        fact("Shin 法の z", z, "f3", "内部情報を持つ買い手の割合"),
        fact("オッズ比 c", c, "f3", "全馬に共通のオッズ比"),
      ],
      [
        table(
          [
            ["馬番", "i"],
            ["オッズ", "x"],
            ["比例", "p"],
            ["べき乗", "p"],
            ["Shin", "p"],
            ["オッズ比", "p"],
            ["差（ポイント）", "f2"],
          ],
          rows.map((r) => [...r]),
        ),
        table(
          [
            ["方法", "s"],
            ["|Σp − 1|", "e"],
            ["H(p) [nat]", "f4"],
            ["D_KL(p‖p_prop)", "e"],
            ["TV 距離", "f4"],
            ["本命シフト", "s"],
          ],
          metricRows,
          "比例法を基準にした分布の違い",
        ),
      ],
      [
        barChart(
          "方法による推定勝率の差（ポイント）",
          rows.map((r) => ({ label: `${r[0]}番 (${formatNumber(r[1], 1)}倍)`, value: r[6] })),
          "f2",
        ),
      ],
      [
        "4つの手法は超過分の割り振りに関する仮定のみが異なります。",
        "結果が判明しているレースが十分あれば、対数損失などで実際の勝率への当てはまりを比較できます。",
      ],
    );
  },
};

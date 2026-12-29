import { formatNumber } from "../format";
import { numbers } from "../parse";
import { getQuantKernel } from "../quantEngine";
import { answer, BadInputError, barChart, fact, table, type ToolDef } from "../types";

const DEFAULT_PAID = "520 380 1240 460 890 2310 410 660 3150 540 720 480";

export const roiCiTool: ToolDef = {
  slug: "roi-ci",
  id: "roi_ci",
  usesWasm: true,
  category: "統計検証・リーク解析",
  group: "verification",
  algorithm: "SplitMix64 / Tail Skew",
  title: "回収率ブートストラップ 95% CI ＆尾部分布診断",
  shortTitle: "Poisson Bootstrap CI",
  about:
    "固定シードSplitMix64によるPoisson(1)ブートストラップを最大20,000回実行し、正規近似区間との乖離・歪度γ₁・超過尖度γ₂・払戻しHHI集中度・上位的中依存を同時診断します。",
  seoTitle: "回収率ブートストラップ 95%信頼区間・歪度尖度・尾部分布診断｜PARIEL",
  seoDescription:
    "購入点数と的中払戻し一覧からRust/WASMで最大20,000回のPoissonブートストラップを実行。95%信頼区間・正規近似との差・歪度/超過尖度・HHI集中度を可視化します。",
  keywords: ["回収率", "ブートストラップ", "信頼区間", "歪度", "超過尖度", "Poisson bootstrap"],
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
      name: "paid",
      label: "的中した払戻し（100円あたり）",
      type: "lines",
      rows: 4,
      default: DEFAULT_PAID,
      note: "空白・カンマ・改行で区切ります（例：520 1240 3150）。",
    },
    {
      name: "draws",
      label: "リサンプリング回数",
      type: "choice",
      default: "10000",
      options: [
        ["4000", "4,000回"],
        ["10000", "10,000回"],
        ["20000", "20,000回"],
      ],
    },
  ],
  guide: {
    overview: [
      "回収率は数本の高配当に強く引っ張られる右に歪んだ分布を持つため、正規近似の標準誤差では信頼区間を正しく測れません。",
      "このツールは各的中結果に Poisson(1) の重みを掛けるブートストラップを最大 20,000 回（固定シード SplitMix64 / Rust WASM）実行し、95% 信頼区間と分布の歪みを可視化します。",
    ],
    formula:
      "ROI* = [Σ wᵢ · paidᵢ] ÷ (100 · n),   wᵢ ~ Poisson(1)\n95% 信頼区間 = [Q₀.₀₂₅(ROI*),  Q₀.₉₇₅(ROI*)]",
    formulaNote:
      "大点数 n に対して的中本数 m が小さい場合、通常の復元抽出は Poisson(1) 重み付けで極めて高速かつ高精度に近似できます。",
    pitfalls: [
      "的中数が 20 本より少ないときは、観測されなかった高配当の影響が分布に反映されず、信頼区間が実際より狭く出ます。",
      "大きい方から 1〜2 本を除くだけで回収率が 100% を大きく割る場合、その実績は再現性の低い運に支えられている可能性が高いです。",
    ],
    specs: [
      {
        label: "Poisson(1) ブートストラップ近似",
        detail:
          "n ≫ m（大点数・低的中率）において通常の復元抽出を各的中の重み w_i ~ Poisson(1)（Knuth法）へ置換し、O(draws × m) で高速サンプリングします。",
      },
      {
        label: "非正規性の定量診断",
        detail:
          "再抽出分布の3次・4次中心積率から歪度 γ₁ と超過尖度 γ₂ を計算し、正規近似区間（μ ± 1.96σ）とパーセンタイル区間の非対称誤差を比較します。",
      },
      {
        label: "再現可能な PRNG と集中度",
        detail:
          "Rust / TS 共通の固定シード SplitMix64（seed=1）を使用。払戻し構成比の二乗和 HHI = Σs_i² で少数大当たりへの集中度を定量化します。",
      },
    ],
  },
  run(parsed) {
    const n = Number(parsed.n);
    const draws = Number(parsed.draws);
    const paid = numbers(String(parsed.paid ?? ""), "払戻し", 0).sort(
      (a, b) => b - a,
    );
    if (paid.length > n) {
      throw new BadInputError("的中した点数が、買った点数より多くなっています。");
    }

    const out = getQuantKernel().bootstrapRoiCi(
      n,
      Float64Array.from(paid),
      draws,
      1n,
    );
    const roi = out[0];
    const low95 = out[1];
    const high95 = out[2];
    const over = out[3];
    const histMin = out[4];
    const histMax = out[5];
    const step = (histMax - histMin) / 16;

    const bootSd = out.length >= 28 ? out[23] : 0;
    const skewness = out.length >= 28 ? out[24] : 0;
    const excessKurtosis = out.length >= 28 ? out[25] : 0;
    const normLow95 = out.length >= 28 ? out[26] : low95;
    const normHigh95 = out.length >= 28 ? out[27] : high95;

    const totalPaid = paid.reduce((s, v) => s + v, 0);
    const hhi =
      totalPaid > 0
        ? paid.reduce((s, v) => {
            const share = v / totalPaid;
            return s + share * share;
          }, 0)
        : 0;
    const ks = [0, 1, 2, 3, 5, 10].filter((k) => k < paid.length);
    const depRows = ks.map((k) => {
      const removed = paid.slice(0, k).reduce((s, v) => s + v, 0);
      const rest = totalPaid - removed;
      return [
        k === 0 ? "全部" : `大きいほうから${k}本を除く`,
        rest / (100 * (n - k)),
        totalPaid > 0 ? removed / totalPaid : 0,
      ];
    });

    const histRows = Array.from({ length: 16 }, (_, i) => {
      const lo = (histMin + i * step) * 100;
      const hi = (histMin + (i + 1) * step) * 100;
      return {
        label: `${formatNumber(lo, 0)}〜${formatNumber(hi, 0)}%`,
        value: out[6 + i],
      };
    });

    const asymLowPp = (low95 - normLow95) * 100;
    const asymHighPp = (high95 - normHigh95) * 100;
    const pp = (v: number) => `${v >= 0 ? "+" : ""}${formatNumber(v, 1)} pp`;

    return answer(
      `回収率は ${formatNumber(100 * roi, 0)}%。95% の範囲は ${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}%（歪度 γ₁ = ${formatNumber(skewness, 2)}）です。`,
      [
        fact("回収率", roi, "r", "", roi >= 1 ? "ok" : "bad"),
        fact(
          "95%信頼区間",
          `${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}%`,
          "s",
          "Poisson(1) パーセンタイル法",
        ),
        fact("引き直しで100%超え", over, "p"),
        fact("歪度 γ₁", skewness, "f3", "正値で右裾が長い非対称分布"),
        fact("超過尖度 γ₂", excessKurtosis, "f3", "正規分布は 0（正値で厚い裾）"),
        fact("払戻し HHI", hhi, "f3", `実効的中本数 1/HHI = ${hhi > 0 ? formatNumber(1 / hhi, 1) : "—"}`),
      ],
      [
        table(
          [
            ["対象", "s"],
            ["回収率", "r"],
            ["除いた払戻しの割合", "p"],
          ],
          depRows,
          "大きな当たりへの依存度",
        ),
        table(
          [
            ["区間推定手法", "s"],
            ["下限 (2.5%)", "r"],
            ["上限 (97.5%)", "r"],
            ["区間幅", "s"],
            ["対正規近似差（下/上）", "s"],
          ],
          [
            [
              "Poisson(1) Bootstrap",
              low95,
              high95,
              `${formatNumber((high95 - low95) * 100, 1)} pp`,
              `${pp(asymLowPp)} / ${pp(asymHighPp)}`,
            ],
            [
              "正規近似 (μ ± 1.96σ)",
              normLow95,
              normHigh95,
              `${formatNumber((normHigh95 - normLow95) * 100, 1)} pp`,
              `σ = ${formatNumber(bootSd * 100, 1)} pp`,
            ],
          ],
          "正規近似 CI と Poisson Bootstrap CI の非対称性比較",
        ),
      ],
      [barChart("ブートストラップ回収率の分布（16区分）", histRows, "p")],
      [
        `リサンプリング回数 ${formatNumber(draws, 0)} 回（SplitMix64 固定シード = 1）。`,
        "当たりが20本より少ないときは、範囲がまだ狭く出すぎます。",
        "1〜2本を除くだけで100%を割るなら、その回収率は当たりの運に支えられています。",
      ],
    );
  },
};

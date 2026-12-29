import { formatNumber } from "../format";
import { numbers } from "../parse";
import { getQuantKernel } from "../quantEngine";
import { answer, BadInputError, barChart, fact, table, type ToolDef } from "../types";

const DEFAULT_PAID = "520 380 1240 460 890 2310 410 660 3150 540 720 480";

export const roiCiTool: ToolDef = {
  slug: "roi-ci",
  id: "roi_ci",
  tier: "quant",
  usesWasm: true,
  category: "成績の検定",
  title: "回収率ブートストラップ 95% 信頼区間＆大当たり除外",
  shortTitle: "回収率 95% CI",
  about: "的中した払戻し一覧から Poisson ブートストラップで回収率の 95% 信頼区間と分布を描き、大当たり 1〜10 本への依存度を診断します。",
  seoTitle: "回収率ブートストラップ 95%信頼区間・大当たり除外診断｜PARIEL",
  seoDescription:
    "購入点数と的中払戻し一覧を入力するだけで、Rust/WASMによる最大20,000回のPoissonブートストラップを実行。95%信頼区間・分布ヒストグラム・上位的中除外後の回収率を表示します。",
  keywords: ["回収率", "ブートストラップ", "信頼区間", "大当たり依存", "Poisson bootstrap"],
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
    faq: [
      {
        q: "なぜ毎回同じ入力なら同じ結果になりますか？",
        a: "再現性を重視し、固定シードの SplitMix64 擬似乱数を使っているためです。URL で共有すれば相手も完全に同じ信頼区間を再現できます。",
      },
      {
        q: "「引き直しで100%を超えた割合」の見方は？",
        a: "ブートストラップ再抽出のうち回収率 100% を上回った割合です。95% 以上なら統計的にプラス圏が堅い目安になりますが、的中本数が少ないときは過信しないでください。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL 回収率ブートストラップ診断】${result.summary}`;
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

    const totalPaid = paid.reduce((s, v) => s + v, 0);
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

    return answer(
      `回収率は ${formatNumber(100 * roi, 0)}%。95% の範囲は ${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}% です。`,
      [
        fact("回収率", roi, "r", "", roi >= 1 ? "ok" : "bad"),
        fact(
          "95%信頼区間",
          `${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}%`,
        ),
        fact("引き直しで100%超え", over, "p"),
        fact("リサンプリング回数", draws, "i", "", "", "回"),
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
      ],
      [barChart("ブートストラップ回収率の分布（16区分）", histRows, "p")],
      [
        "当たりが20本より少ないときは、範囲がまだ狭く出すぎます。",
        "1〜2本を除くだけで100%を割るなら、その回収率は当たりの運に支えられています。",
      ],
    );
  },
};

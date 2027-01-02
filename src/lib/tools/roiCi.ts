import { formatNumber } from "../format";
import { numbers } from "../parse";
import { getQuantKernel, requireResult } from "../quantEngine";
import { answer, BadInputError, barChart, fact, table, type ToolDef } from "../types";

/** 重みを引く回数（払戻しの本数 × リサンプリング回数）の上限。超えると、画面が数秒以上止まる。 */
const MAX_WEIGHTS = 20_000_000;

const DEFAULT_PAID = "520 380 1240 460 890 2310 410 660 3150 540 720 480";

export const roiCiTool: ToolDef = {
  slug: "roi-ci",
  id: "roi_ci",
  usesWasm: true,
  category: "統計検証・リーク解析",
  group: "verification",
  algorithm: "Poissonブートストラップ",
  title: "回収率の信頼区間（ブートストラップ）",
  shortTitle: "回収率の信頼区間",
  about:
    "的中した払戻しを最大20,000回リサンプリングし、回収率の95%信頼区間を算出します。正規近似との差、分布の歪み、高額的中への依存度も確認できます。",
  seoTitle: "回収率の95%信頼区間（ブートストラップ）｜PARIEL",
  seoDescription:
    "買った点数と的中した払戻しから、Rust/WASMで最大20,000回のPoissonブートストラップを行い、回収率の95%信頼区間、正規近似との差、大きな払戻しへの依存度を表示します。",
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
      note: "空白・カンマ・改行で区切ります（例：520 1240 3150）。リサンプリング20,000回では1,000本、10,000回では2,000本、4,000回では5,000本まで入力できます。",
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
      "回収率は少数の高配当に引っ張られて分布が右に歪むため、正規分布を仮定した信頼区間では実態とずれが生じます。",
      "ここでは的中した払戻しごとに Poisson(1) の重みを掛けて回収率を再計算する処理を最大20,000回くり返し、95%信頼区間と分布の歪みを求めます。",
    ],
    formula:
      "ROI* = [Σ wᵢ · paidᵢ] ÷ (100 · n),   wᵢ ~ Poisson(1)\n95% 信頼区間 = [Q₀.₀₂₅(ROI*),  Q₀.₉₇₅(ROI*)]",
    formulaNote:
      "購入点数 n に対して的中数 m が少ないとき、通常の復元抽出は Poisson(1) の重み付けでよく近似できます。外れを引き直す必要がないため計算も高速です。",
    pitfalls: [
      "的中数が20本未満だと、観測されていない高配当の影響が分布に現れず、信頼区間が実際より狭く出ます。",
      "上位1〜2本を除いただけで回収率が100%を大きく割り込むなら、その成績はごく少数の当たりに依存しています。",
    ],
    specs: [
      {
        label: "Poisson(1) の重みによる近似",
        detail:
          "復元抽出の代わりに、的中ごとの重み wᵢ ~ Poisson(1) を Knuth 法で生成します。計算量は O(リサンプリング回数 × 的中数) です。",
      },
      {
        label: "分布の歪み",
        detail:
          "引き直した回収率の分布から歪度 γ₁ と超過尖度 γ₂ を計算し、正規近似の区間（μ ± 1.96σ）とのずれを上下別に表示します。",
      },
      {
        label: "乱数と集中度",
        detail:
          "乱数は固定シードの SplitMix64 なので、同じ入力なら同じ結果になります。払戻しの構成比の二乗和（HHI）で、少数の当たりへの集中度を表します。",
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
      throw new BadInputError("的中した点数が買った点数より多くなっています。");
    }
    if (paid.length * draws > MAX_WEIGHTS) {
      throw new BadInputError(
        `リサンプリング${formatNumber(draws, 0)}回では、的中した払戻しは${formatNumber(MAX_WEIGHTS / draws, 0)}本までにしてください。`,
      );
    }

    const out = requireResult(getQuantKernel().bootstrapRoiCi(
      n,
      Float64Array.from(paid),
      draws,
      1n,
    ));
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
        k === 0 ? "すべて" : `高額の上位${k}本を除く`,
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
    const pp = (v: number) => `${v >= 0 ? "+" : ""}${formatNumber(v, 1)} pt`;

    return answer(
      `回収率は ${formatNumber(100 * roi, 0)}%、95%信頼区間は ${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}% です。`,
      [
        fact("回収率", roi, "r", "", roi >= 1 ? "ok" : "bad"),
        fact(
          "95%信頼区間",
          `${formatNumber(100 * low95, 0)}〜${formatNumber(100 * high95, 0)}%`,
          "s",
          "パーセンタイル法",
        ),
        fact("100%を超えた割合", over, "p", "全リサンプリング試行のうちの割合"),
        fact("歪度 γ₁", skewness, "f3", "正なら右側の裾が長い"),
        fact("超過尖度 γ₂", excessKurtosis, "f3", "正規分布は0、正なら裾が厚い"),
        fact("払戻しの集中度 HHI", hhi, "f3", `実質的な的中数 1/HHI = ${hhi > 0 ? formatNumber(1 / hhi, 1) : "—"}`),
      ],
      [
        table(
          [
            ["対象", "s"],
            ["回収率", "r"],
            ["除いた払戻しの割合", "p"],
          ],
          depRows,
          "高額的中への依存度",
        ),
        table(
          [
            ["方法", "s"],
            ["下限 (2.5%)", "r"],
            ["上限 (97.5%)", "r"],
            ["区間幅", "s"],
            ["正規近似との差（下限 / 上限）", "s"],
          ],
          [
            [
              "ブートストラップ",
              low95,
              high95,
              `${formatNumber((high95 - low95) * 100, 1)} pt`,
              `${pp(asymLowPp)} / ${pp(asymHighPp)}`,
            ],
            [
              "正規近似 (μ ± 1.96σ)",
              normLow95,
              normHigh95,
              `${formatNumber((normHigh95 - normLow95) * 100, 1)} pt`,
              `σ = ${formatNumber(bootSd * 100, 1)} pt`,
            ],
          ],
          "正規近似との比較",
        ),
      ],
      [barChart("リサンプリング後の回収率分布", histRows, "p")],
      [
        `リサンプリング回数は ${formatNumber(draws, 0)}回です。`,
        "的中数が20本未満では信頼区間が実際より狭く出ます。",
        "「高額的中への依存度」の表は、高額の当たりがなかった場合の回収率を示しています。",
      ],
    );
  },
};

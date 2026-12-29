import { formatNumber } from "../format";
import { getQuantKernel } from "../quantEngine";
import {
  answer,
  BadInputError,
  barChart,
  fact,
  table,
  type ToolDef,
} from "../types";

export interface LeakageSetup {
  jockeys: number;
  days: number;
  races: number;
  runners: number;
  /** 実力の標準偏差。0 なら全員が同じ実力。 */
  spread: number;
  priorWeight?: number;
  repeats?: number;
  seed: number;
}

export interface LeakageRates {
  all: number;
  sameDay: number;
  prior: number;
  oracle: number;
}

export function simulateLeakage(setup: LeakageSetup): LeakageRates {
  const out = getQuantKernel().simulateLeakage(
    setup.jockeys,
    setup.days,
    setup.races,
    setup.runners,
    setup.spread,
    setup.priorWeight ?? 10,
    setup.repeats ?? 200,
    BigInt(setup.seed),
  );
  if (out.length < 4) {
    throw new BadInputError("シミュレーション条件が許容範囲外です。");
  }
  return {
    all: out[0],
    sameDay: out[1],
    prior: out[2],
    oracle: out[3],
  };
}

export const leakageTool: ToolDef = {
  slug: "leakage",
  id: "leakage",
  usesWasm: true,
  category: "統計検証・リーク解析",
  group: "verification",
  algorithm: "モンテカルロ法 / 経験ベイズ",
  title: "時系列リークの影響を測る",
  shortTitle: "時系列リーク",
  about:
    "騎手の勝率を全期間・当日まで・前日までの3通りで集計し、合成レースでの的中率を比べます。未来の結果が混ざると、的中率がどれだけ高く見えるかを測ります。",
  seoTitle: "時系列リークの影響を測るシミュレーション（Rust / WASM）｜PARIEL",
  seoDescription:
    "勝率の集計に当日や将来の結果が混ざると、的中率がどれだけ高く見えるかを、合成データのシミュレーションで測ります。平滑化の重みや標本の大きさも変えられます。",
  keywords: [
    "ターゲットリーク",
    "時系列検証",
    "特徴量エンジニアリング",
    "経験ベイズ",
    "SplitMix64",
    "Rust WASM",
  ],
  inputs: [
    {
      name: "spread",
      label: "実力差の標準偏差 σ",
      type: "choice",
      default: "0",
      options: [
        ["0", "なし（σ = 0、全員が同じ実力）"],
        ["0.4", "中程度（σ = 0.4）"],
        ["0.8", "大きい（σ = 0.8）"],
      ],
    },
    {
      name: "priorWeight",
      label: "平滑化の重み（擬似出走数 α）",
      type: "number",
      default: "10",
      low: 0,
      high: 200,
      step: "1",
      unit: "回",
      note: "(wins + α/N) ÷ (starts + α)。α が小さいほど、出走の少ない騎手でリークの影響が大きくなります。",
    },
    {
      name: "jockeys",
      label: "騎手の人数",
      type: "integer",
      default: "120",
      low: 20,
      high: 400,
      unit: "人",
      note: "人数を増やすと1人あたりの出走が減り、リークによる過大評価が大きくなります。",
    },
    {
      name: "days",
      label: "開催日数",
      type: "integer",
      default: "24",
      low: 4,
      high: 60,
      unit: "日",
    },
    {
      name: "races",
      label: "1日のレース数",
      type: "integer",
      default: "12",
      low: 1,
      high: 24,
      unit: "R",
    },
    {
      name: "runners",
      label: "1レースの頭数",
      type: "integer",
      default: "12",
      low: 2,
      high: 18,
      unit: "頭",
    },
    {
      name: "repeats",
      label: "シミュレーションの回数",
      type: "choice",
      default: "200",
      options: [
        ["200", "200回"],
        ["1000", "1,000回"],
        ["2000", "2,000回"],
      ],
    },
    {
      name: "seed",
      label: "乱数シード（SplitMix64）",
      type: "integer",
      default: "1",
      low: 0,
      high: 1_000_000,
    },
  ],
  guide: {
    overview: [
      "騎手の勝率のような集計値を、全期間や当日を含めて計算すると、これから当てる1勝が特徴量に入ってしまいます。全員の実力が同じ（σ = 0）でも、見かけの的中率は無作為に選んだ場合を上回ります。",
      "このツールは後半の開催日を評価期間とし、全期間・当日まで・前日まで（リークなし）の集計と、真の実力で選んだ場合の4つを比べます。",
    ],
    formula:
      "r_d(j) = [W_{<d}(j) + α/N] ÷ [S_{<d}(j) + α]\nbias_all = Hit(all) − Hit(prior),   bias_day = Hit(sameDay) − Hit(prior)",
    formulaNote:
      "S_{<d} と W_{<d} は開催日 d より前の累積出走数・勝利数です。同じ日の別のレースも除くので、前日のうちに予測を作る運用と条件がそろいます。",
    pitfalls: [
      "α を0に近づけると、1戦1勝の騎手が勝率100%として選ばれるため、リークの有無にかかわらず結果が不安定になります。",
      "当日までの集計は、未来の日の結果を含みません。それでも同じ日の結果が混ざるため、実際の運用では再現できない的中率になります。",
    ],
    specs: [
      {
        label: "乱数と再現性",
        detail:
          "RustとTypeScriptで同じ乱数（SplitMix64 と Box-Muller 法）を使います。同じシードなら、両方の結果の差は 1e-9 以内です。",
      },
      {
        label: "出走者の抽出と同率の扱い",
        detail:
          "出走者は部分 Fisher-Yates シャッフルで重複なく選びます。勝率が同率1位の騎手が複数いるときは、的中を人数で割って数えます。",
      },
      {
        label: "計算量",
        detail:
          "O(回数 × 開催日 × レース数 × 頭数)。日ごとの累積値を配列に持ち、集計は1回の参照で済ませます。",
      },
    ],
  },
  run(parsed) {
    const setup: LeakageSetup = {
      jockeys: Number(parsed.jockeys),
      days: Number(parsed.days),
      races: Number(parsed.races),
      runners: Number(parsed.runners),
      spread: Number(parsed.spread),
      priorWeight: Number(parsed.priorWeight),
      repeats: Number(parsed.repeats),
      seed: Number(parsed.seed),
    };
    if (setup.runners > setup.jockeys) {
      throw new BadInputError("騎手の人数は、1レースの頭数以上にしてください。");
    }
    const rates = simulateLeakage(setup);
    const chance = 1 / setup.runners;
    const biasAll = (rates.all - rates.prior) * 100;
    const biasDay = (rates.sameDay - rates.prior) * 100;
    const pp = (v: number) => `${v >= 0 ? "+" : ""}${formatNumber(v, 2)} pt`;
    const pct = (v: number) => `${formatNumber(100 * v, 1)}%`;

    return answer(
      setup.spread === 0
        ? `全員が同じ実力でも、全期間で集計すると的中率が ${pct(rates.all)} に見えます。前日までの集計では ${pct(rates.prior)} で、無作為に選んだ場合（${pct(chance)}）とほぼ同じです。`
        : `前日までの集計では的中率 ${pct(rates.prior)}、真の実力で選ぶと ${pct(rates.oracle)} です。全期間の集計は、前日までより ${formatNumber(biasAll, 1)} ポイント高く見えます。`,
      [
        fact("全期間集計の過大評価", pp(biasAll), "s", `的中率 ${pct(rates.all)}`, "bad"),
        fact("当日までの集計の過大評価", pp(biasDay), "s", `的中率 ${pct(rates.sameDay)}`, "bad"),
        fact("前日までの集計", rates.prior, "p", "リークなしの的中率", "ok"),
        fact("真の実力で選択", rates.oracle, "p", `無作為に選ぶと ${pct(chance)}`),
      ],
      [
        table(
          [
            ["集計方式", "s"],
            ["使う期間", "s"],
            ["的中率", "p"],
            ["前日までとの差", "s"],
            ["真の実力との差", "s"],
          ],
          [
            [
              "全期間で集計",
              "全日程（未来を含む）",
              rates.all,
              pp(biasAll),
              pp((rates.all - rates.oracle) * 100),
            ],
            [
              "当日まで集計",
              "当日の結果を含む",
              rates.sameDay,
              pp(biasDay),
              pp((rates.sameDay - rates.oracle) * 100),
            ],
            [
              "前日まで集計",
              "前日の結果まで",
              rates.prior,
              "0.00 pt",
              pp((rates.prior - rates.oracle) * 100),
            ],
            [
              "真の実力で選択",
              "設定した実力の値",
              rates.oracle,
              pp((rates.oracle - rates.prior) * 100),
              "0.00 pt",
            ],
            [
              "無作為に選択",
              "なし（1 ÷ 頭数）",
              chance,
              pp((chance - rates.prior) * 100),
              pp((chance - rates.oracle) * 100),
            ],
          ],
          "集計に使う期間と的中率",
        ),
      ],
      [
        barChart(
          "勝率が最も高い騎手を選んだときの的中率",
          [
            { label: "全期間（リーク）", value: rates.all, tone: "bad" },
            { label: "当日まで（リーク）", value: rates.sameDay, tone: "bad" },
            { label: "前日まで", value: rates.prior, tone: "std" },
            { label: "真の実力で選択", value: rates.oracle, tone: "std" },
            { label: "無作為に選択", value: chance, tone: "std" },
          ],
          "p",
          chance,
          "無作為",
        ),
      ],
      [
        `${setup.repeats}回のシミュレーション × 後半 ${setup.days - Math.floor(setup.days / 2)} 日 × ${setup.races} R（α = ${setup.priorWeight}、シード ${setup.seed}）。`,
        "データはすべて合成です。実際のレース結果は使っていません。",
      ],
    );
  },
};

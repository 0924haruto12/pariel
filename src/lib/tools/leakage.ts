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
  category: "時系列リーク解析",
  group: "verification",
  algorithm: "Day-Exclusive Prior / SplitMix64",
  title: "時系列ターゲットリーク定量シミュレータ",
  shortTitle: "時系列リーク定量解析",
  about:
    "全期間集計・当日込み集計・前日まで排他的集計・オラクル上限の4条件を固定シードSplitMix64で反復シミュレーションし、未来情報混入と平滑化重みαのバイアス量を定量化します。",
  seoTitle: "時系列ターゲットリーク定量シミュレータ（Rust / WASM）｜PARIEL",
  seoDescription:
    "対象エンティティの勝率集計に当日・将来の結果が混ざる際の過大評価バイアス（+pp）を、経験ベイズ平滑化重みと標本サイズを変えてRust/WASMで厳密検証します。",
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
      label: "平滑化重み（擬似出走数 α）",
      type: "number",
      default: "10",
      low: 0,
      high: 200,
      step: "1",
      unit: "回",
      note: "(wins + α/N) ÷ (starts + α)。α が小さいほど少数出走でのリーク増幅が大きくなります。",
    },
    {
      name: "jockeys",
      label: "エンティティ数（騎手）",
      type: "integer",
      default: "120",
      low: 20,
      high: 400,
      unit: "人",
      note: "人数を増やすと1人あたりの出走が減り、リークによる過大評価が拡大します。",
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
      label: "モンテカルロ反復数",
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
      "グループ集計特徴量（ターゲットエンコーディング）を全期間や当日込みで計算すると、予測対象の1勝がそのまま説明変数へ流れ込みます。実力差 σ = 0 の完全ノイズ環境であっても、見かけの的中率は偶然水準を大幅に上回ります。",
      "このエンジンは後半の開催日を評価期間（Out-of-Time）とし、同率首位は期待値 1/tied で処理して、全期間・当日込み・前日まで排他的（リークなし）・真の実力（オラクル）の4方式を同時比較します。",
    ],
    formula:
      "r_d(j) = [W_{<d}(j) + α/N] ÷ [S_{<d}(j) + α]\nbias_all = Hit(all) − Hit(prior),   bias_day = Hit(sameDay) − Hit(prior)",
    formulaNote:
      "S_{<d} と W_{<d} は開催日 d より前の累積出走数・勝利数です。同日内の別レースも除外することで、1日単位のバッチ推論と時系列順序を完全に一致させます。",
    pitfalls: [
      "平滑化重み α = 0 に近づけると、1戦1勝のエンティティが勝率100%として最上位に選出されるため、リーク有無を問わず評価の分散が極端に増えます。",
      "全期間リークと当日リークの差は小さい場合でも、同じ開催日の後続レースを跨ぐ特徴量混入は実運用で再現不可能な精度を生みます。",
    ],
    specs: [
      {
        label: "再現性と乱数設計",
        detail:
          "Rust / TypeScript 共通の 64-bit SplitMix64 ＋ Box-Muller 正規乱数を使用し、同一シードでビットに近い完全再現と両言語パリティを保証します。",
      },
      {
        label: "サンプリングとタイ処理",
        detail:
          "各レースの出走者は部分 Fisher-Yates シャッフルで重複なく抽出。同率1位のエンティティが複数ある場合は均等選択期待値 1/tied を加算します。",
      },
      {
        label: "計算量",
        detail:
          "O(repeats × days × races × runners)。累積配列を日次 copyWithin で更新し、評価時の集計走査を O(1) 参照化しています。",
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
      throw new BadInputError("エンティティ数は、1レースの頭数以上にしてください。");
    }
    const rates = simulateLeakage(setup);
    const chance = 1 / setup.runners;
    const biasAll = (rates.all - rates.prior) * 100;
    const biasDay = (rates.sameDay - rates.prior) * 100;
    const pp = (v: number) => `${v >= 0 ? "+" : ""}${formatNumber(v, 2)} pp`;
    const pct = (v: number) => `${formatNumber(100 * v, 1)}%`;

    return answer(
      setup.spread === 0
        ? `実力差なし（σ=0）でも全期間集計は ${pp(biasAll)} 過大評価されます。前日まで排他的集計は ${pct(rates.prior)}（無作為基準 ${pct(chance)}）です。`
        : `前日まで排他的集計は ${pct(rates.prior)}（オラクル上限 ${pct(rates.oracle)}）。全期間集計は ${pp(biasAll)} のリークバイアスを含みます。`,
      [
        fact("全期間リークバイアス", pp(biasAll), "s", `的中率 ${pct(rates.all)}`, "bad"),
        fact("当日リークバイアス", pp(biasDay), "s", `的中率 ${pct(rates.sameDay)}`, "bad"),
        fact("前日まで集計", rates.prior, "p", "リークなし（OOT）", "ok"),
        fact("オラクル上限", rates.oracle, "p", `無作為基準 ${pct(chance)}`),
      ],
      [
        table(
          [
            ["集計方式", "s"],
            ["参照ウィンドウ", "s"],
            ["的中率", "p"],
            ["対前日バイアス", "s"],
            ["対オラクル差", "s"],
          ],
          [
            [
              "全期間で集計",
              "[0, D)（未来込み）",
              rates.all,
              pp(biasAll),
              pp((rates.all - rates.oracle) * 100),
            ],
            [
              "当日まで集計",
              "[0, d]（当日込み）",
              rates.sameDay,
              pp(biasDay),
              pp((rates.sameDay - rates.oracle) * 100),
            ],
            [
              "前日まで集計",
              "[0, d)（排他的）",
              rates.prior,
              "0.00 pp",
              pp((rates.prior - rates.oracle) * 100),
            ],
            [
              "オラクル（真値）",
              "真の潜在強さ",
              rates.oracle,
              pp((rates.oracle - rates.prior) * 100),
              "0.00 pp",
            ],
            [
              "無作為基準",
              "1 / N",
              chance,
              pp((chance - rates.prior) * 100),
              pp((chance - rates.oracle) * 100),
            ],
          ],
          "集計ウィンドウ別の的中率とリークバイアス比較",
        ),
      ],
      [
        barChart(
          "最上位選出時の的中率比較",
          [
            { label: "全期間（漏れ）", value: rates.all },
            { label: "当日込（漏れ）", value: rates.sameDay },
            { label: "前日まで（正常）", value: rates.prior },
            { label: "オラクル上限", value: rates.oracle },
            { label: "無作為 (1/N)", value: chance },
          ],
          "p",
          chance,
          "無作為",
        ),
      ],
      [
        `反復 ${setup.repeats} 回 × 後半 ${setup.days - Math.floor(setup.days / 2)} 日 × ${setup.races} R（α = ${setup.priorWeight}、シード ${setup.seed}）。`,
        "実データは一切使用せず、すべてブラウザ内 Rust / WASM で合成・評価しています。",
      ],
    );
  },
};

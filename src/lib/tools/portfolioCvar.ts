import { formatNumber } from "../format";
import { readRunners, readTickets, ticketName } from "../parse";
import { getQuantKernel } from "../quantEngine";
import {
  answer,
  BadInputError,
  barChart,
  fact,
  lineChart,
  table,
  type TicketKind,
  type ToolDef,
} from "../types";

const DEFAULT_RUNNERS =
  "1 2.5 38\n2 4.0 21\n3 6.5 13\n4 9.0 9\n5 14 6\n6 21 5\n7 33 4\n8 40 4";

const DEFAULT_BETS =
  "単勝 2 4.6\n複勝 2 1.8\n馬連 1-2 6.8\nワイド 2-3 5.5\n三連複 1-2-3 13";

const KIND_CODE: Record<TicketKind, number> = {
  win: 0,
  place: 1,
  quinella: 2,
  wide: 3,
  exacta: 4,
  trio: 5,
  trifecta: 6,
  bracket: 99,
};

function singleKellyHalf(p: number, odds: number): number {
  if (odds <= 1) return 0;
  return Math.max(0, (p * odds - 1) / (odds - 1)) * 0.5;
}

export const portfolioCvarTool: ToolDef = {
  slug: "portfolio-cvar",
  id: "portfolio_cvar",
  usesWasm: true,
  category: "最適化・最尤推定",
  group: "optimization",
  algorithm: "SPG + Capped Simplex / O(N³)",
  title: "同時相関・誤差縮小ポートフォリオ最適化＆CVaR",
  shortTitle: "同時相関 SPG & CVaR",
  about:
    "上位3着の全順列O(N³)から同時的中集合を厳密列挙し、Baker-McHale誤差縮小ペナルティ付きCRRA効用をキャップ付き単体上のSPG法（Barzilai-Borweinステップ）で最適化します。",
  seoTitle: "同時相関ケリー最適化・CVaRリスク計算ツール（SPG / Rust WASM）｜PARIEL",
  seoDescription:
    "単勝・複勝・馬連・ワイド・馬単・三連複・三連単の同時的中確率を全順列列挙し、誤差縮小付きCRRA/ケリー凸最適化（SPG）で100円単位の最適配分とCVaRを算出します。",
  keywords: ["同時相関ケリー", "ポートフォリオ最適化", "CVaR", "SPG法", "CRRA", "Baker-McHale"],
  inputs: [
    {
      name: "runners",
      label: "出走馬（馬番 オッズ 勝率%）",
      type: "runners",
      need: true,
      rows: 8,
      default: DEFAULT_RUNNERS,
      note: "1行に1頭：馬番 オッズ 勝率(%)。勝率の合計が100%前後になるよう全頭に入力します。",
    },
    {
      name: "bets",
      label: "買い目とオッズ",
      type: "lines",
      rows: 6,
      default: DEFAULT_BETS,
      note: "1行に1点：券種 組み合わせ オッズ（最大50点）。枠連は非対応です。",
    },
    {
      name: "bank",
      label: "資金",
      type: "number",
      default: "100000",
      low: 100,
      step: "1000",
      unit: "円",
    },
    {
      name: "maxRace",
      label: "1レースの投資上限",
      type: "percent",
      default: "5",
      low: 0.5,
      high: 50,
      step: "0.5",
      unit: "%",
      note: "資金に対する割合です。1点あたりの上限は投資上限の60%に設定されます。",
    },
    {
      name: "errScale",
      label: "勝率の推定誤差（相対）",
      type: "percent",
      default: "10",
      low: 0,
      high: 50,
      step: "1",
      unit: "%",
      note: "大きいほど、高オッズの穴馬券に対する配分を強く抑えます。",
    },
    {
      name: "risk",
      label: "リスク姿勢（CRRA η）",
      type: "choice",
      default: "1.0",
      options: [
        ["1.0", "標準ケリー（η=1、0.5倍安全係数）"],
        ["2.0", "安定寄り（CRRA η=2）"],
        ["3.0", "落ち込み抑制（CRRA η=3）"],
      ],
    },
    {
      name: "harville",
      label: "2・3着モデル",
      type: "choice",
      default: "standard",
      options: [
        ["standard", "標準 Harville (1.0 / 1.0)"],
        ["flat", "フラット補正プリセット (0.85 / 0.75)"],
      ],
    },
  ],
  guide: {
    overview: [
      "同じレースで単勝・馬連・ワイド・三連複を同時に買うと、同じ馬が崩れたときにまとめて外れる強い相関（重複リスク）が生じます。単独のケリー公式で別々に計算すると、合計リスクが過大になります。",
      "このツールは上位3着の全順列 O(N³) から各買い目の同時的中集合を厳密に列挙し、キャップ付き単体制約のもとで CRRA 効用（η=1 でケリー）＋Baker-McHale 誤差縮小ペナルティを Spectral Projected Gradient（SPG）法で最適化します。",
    ],
    formula:
      "min_{f ∈ C}  ½ Σ (oᵢ pᵢ σ)² fᵢ²  −  Σ ω_s · U_η(1 − Σ fᵢ + Σ_{i ∈ H_s} oᵢ fᵢ)\nC = { 0 ≤ fᵢ ≤ 0.6·M,  Σ fᵢ ≤ M }",
    formulaNote:
      "H_s は着順パターン s で同時的中する買い目集合、ω_s は Harville モデルによる厳密な発生確率です。CVaR は最悪 5% テールにおける平均損失額を示します。",
    pitfalls: [
      "すべての買い目の期待値が 100% 未満の場合、最適配分は 0 円（見送り）になります。",
      "複勝は 5 頭以上（8 頭以上は 3着以内、5〜7 頭は 2着以内）、ワイドは 4 頭以上（常に 3着以内）のレースで計算できます。",
    ],
    specs: [
      {
        label: "同時状態空間の圧縮",
        detail:
          "上位3着の N(N−1)(N−2) 通りの順列を「同時的中する買い目インデックス集合」ごとに BTreeMap で集約し、最適化ループ内の状態評価回数を大幅に削減します。",
      },
      {
        label: "SPG（Spectral Projected Gradient）",
        detail:
          "Barzilai-Borwein ステップ長 α = sᵀs / sᵀy を [1e-4, 1e4] に制限し、52回の二分探索によるキャップ付き単体射影と Armijo 直線探索で KKT 条件を満たします。",
      },
      {
        label: "95% CVaR（Expected Shortfall）",
        detail:
          "離散損失分布を降順ソートして上位5%テールを厳密積分し、最悪確率質量 acc_p で割った条件付き期待損失を算出します。",
      },
    ],
  },
  run(parsed) {
    const runners = readRunners(String(parsed.runners ?? ""), true);
    if (runners.length < 3) {
      throw new BadInputError("3頭以上のレースで計算します。");
    }
    const tickets = readTickets(String(parsed.bets ?? ""), true);
    if (tickets.length > 50) {
      throw new BadInputError("買い目は50点までにしてください。");
    }

    const indexByNo = new Map<number, number>(runners.map((r, i) => [r.no, i]));

    const kinds = new Uint32Array(tickets.length);
    const h0 = new Uint32Array(tickets.length);
    const h1 = new Uint32Array(tickets.length);
    const h2 = new Uint32Array(tickets.length);
    const ticketOdds = new Float64Array(tickets.length);

    for (let i = 0; i < tickets.length; i++) {
      const t = tickets[i];
      if (t.kind === "bracket") {
        throw new BadInputError("枠連はこのツールでは計算できません。");
      }
      if (t.kind === "place" && runners.length < 5) {
        throw new BadInputError("4頭以下のレースでは、複勝は発売されません。");
      }
      if (t.kind === "wide" && runners.length < 4) {
        throw new BadInputError("3頭以下のレースでは、ワイドは発売されません。");
      }
      for (const horseNo of t.horses) {
        if (!indexByNo.has(horseNo)) {
          throw new BadInputError(
            `出走馬にいない馬番があります：${ticketName(t.kind, t.horses)}`,
          );
        }
      }
      kinds[i] = KIND_CODE[t.kind];
      h0[i] = indexByNo.get(t.horses[0]) ?? 0;
      h1[i] = t.horses.length > 1 ? (indexByNo.get(t.horses[1]) ?? 0) : 0;
      h2[i] = t.horses.length > 2 ? (indexByNo.get(t.horses[2]) ?? 0) : 0;
      ticketOdds[i] = t.odds;
    }

    const bank = Number(parsed.bank);
    const maxRace = Number(parsed.maxRace);
    const errScale = Number(parsed.errScale);
    const eta = Number(parsed.risk);
    const [discB, discC] =
      parsed.harville === "flat" ? [0.85, 0.75] : [1.0, 1.0];

    const out = getQuantKernel().solvePortfolioCvar(
      Float64Array.from(runners.map((r) => r.p)),
      kinds,
      h0,
      h1,
      h2,
      ticketOdds,
      bank,
      maxRace,
      errScale,
      eta,
      discB,
      discC,
    );

    const cost = out[0];
    const roi = out[1];
    const profitProb = out[3];
    const torigamiProb = out[4];
    const logG = out[5];
    const cvar95 = out[6];

    const telBase = 7 + tickets.length * 3;
    const hasTelemetry = out.length >= telBase + 6;
    const permCount = hasTelemetry ? out[telBase] : runners.length * (runners.length - 1) * (runners.length - 2);
    const stateCount = hasTelemetry ? out[telBase + 1] : 0;
    const spgIters = hasTelemetry ? out[telBase + 2] : 0;
    const finalPgInf = hasTelemetry ? out[telBase + 3] : 0;
    const finalObj = hasTelemetry ? out[telBase + 4] : 0;
    const traceLen = hasTelemetry ? Math.trunc(out[telBase + 5]) : 0;
    const traceIters: string[] = [];
    const traceLogPg: number[] = [];
    for (let i = 0; i < traceLen; i++) {
      const base = telBase + 6 + i * 3;
      traceIters.push(`${out[base]}`);
      traceLogPg.push(Math.max(-16, Math.log10(Math.max(1e-16, out[base + 2]))));
    }

    const entries = tickets.map((t, i) => {
      const base = 7 + i * 3;
      const prob = out[base];
      const share = out[base + 1];
      const stake = out[base + 2];
      return {
        name: ticketName(t.kind, t.horses),
        odds: t.odds,
        prob,
        ev: prob * t.odds,
        soloHalf: singleKellyHalf(prob, t.odds),
        share,
        stake,
        ratio: cost > 0 ? stake / cost : 0,
      };
    });

    if (cost <= 0) {
      const bestEv = Math.max(...entries.map((e) => e.ev));
      return answer(
        `期待値と誤差を織り込むと、この買い目は見送りが最善です（最高期待値 ${formatNumber(100 * bestEv, 0)}%）。`,
        [fact("最高期待値", bestEv, "r", "", "bad")],
        [
          table(
            [
              ["買い目", "s"],
              ["オッズ", "x"],
              ["確率", "p"],
              ["期待値", "r"],
            ],
            entries.map((e) => [e.name, e.odds, e.prob, e.ev]),
          ),
        ],
      );
    }

    const sorted = [...entries].sort((a, b) => b.stake - a.stake || b.ev - a.ev);
    const compression = permCount > 0 ? 1 - stateCount / permCount : 0;
    const charts = [
      barChart(
        "買い目ごとの配分比率",
        sorted
          .filter((r) => r.stake > 0)
          .map((r) => ({ label: r.name, value: r.ratio })),
        "p",
      ),
      ...(traceLen > 1
        ? [
            lineChart(
              "SPG 射影勾配残差 log₁₀(‖PG‖∞) の推移",
              traceIters,
              [["log₁₀(‖PG‖∞)", traceLogPg]],
              "SPG 反復",
              "f1",
            ),
          ]
        : []),
    ];

    return answer(
      `合計 ${formatNumber(cost, 0)}円（資金の ${formatNumber((100 * cost) / bank, 1)}%）、期待回収率 ${formatNumber(100 * roi, 0)}%、プラス確率 ${formatNumber(100 * profitProb, 1)}%、トリガミ確率 ${formatNumber(100 * torigamiProb, 1)}% です。`,
      [
        fact("合計購入額", cost, "y"),
        fact("期待回収率", roi, "r", "", roi >= 1 ? "ok" : "bad"),
        fact("プラスになる確率", profitProb, "p"),
        fact("トリガミ確率", torigamiProb, "p"),
        fact("最悪5%の平均損失（CVaR）", cvar95, "y"),
        fact("期待対数成長率", 100 * logG, "f3", "", "", "%"),
        fact("SPG 反復", spgIters, "i", `最終目的関数 ${formatNumber(finalObj, 4)}`, "", "回"),
        fact("射影勾配残差 ‖PG‖∞", finalPgInf, "e", "キャップ付き単体上のKKT残差"),
        fact("状態空間 |S| / 順列数", `${formatNumber(stateCount, 0)} / ${formatNumber(permCount, 0)}`, "s", `圧縮率 ${formatNumber(compression * 100, 1)}%`),
      ],
      [
        table(
          [
            ["買い目", "s"],
            ["オッズ", "x"],
            ["確率", "p"],
            ["期待値", "r"],
            ["単独0.5ケリー", "p"],
            ["同時最適割合", "p"],
            ["配分額", "y"],
            ["構成比", "p"],
          ],
          sorted.map((r) => [
            r.name,
            r.odds,
            r.prob,
            r.ev,
            r.soloHalf,
            r.share,
            r.stake,
            r.ratio,
          ]),
        ),
        table(
          [
            ["ソルバ指標", "s"],
            ["値", "s"],
            ["補足", "s"],
          ],
          [
            ["全順列数 N(N−1)(N−2)", formatNumber(permCount, 0), `${runners.length}頭の上位3着順列`],
            ["集約状態数 |S|", formatNumber(stateCount, 0), `同一的中集合への圧縮率 ${formatNumber(compression * 100, 1)}%`],
            ["SPG 受理反復数", `${formatNumber(spgIters, 0)} 回`, "上限 100 回（Barzilai-Borwein）"],
            ["最終目的関数値", formatNumber(finalObj, 6), "誤差罰則 − 期待CRRA効用"],
            ["最終射影勾配 ‖PG‖∞", finalPgInf === 0 ? "0" : finalPgInf.toExponential(2), "単位ステップ射影後の最大変化"],
          ],
          "Harville 状態空間と SPG ソルバ診断",
        ),
      ],
      charts,
      [
        "同じ軸馬に依存する複数買い目は、同時外れリスクを避けるため単独計算より配分が抑えられます。",
        "標準ケリー（η=1）時は安全のため0.5倍スケーリングを適用しています。",
      ],
    );
  },
};

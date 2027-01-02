import { formatNumber } from "../format";
import { readRunners, readTickets, ticketName } from "../parse";
import { getQuantKernel, requireResult } from "../quantEngine";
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
  "単勝 2 5.2\n複勝 2 1.6\n馬連 1-2 4.9\nワイド 2-3 4.5\n三連複 1-2-3 6.6";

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
  algorithm: "射影勾配法（SPG）/ CVaR",
  title: "同時的中を考慮した資金配分",
  shortTitle: "資金配分の最適化",
  about:
    "3着までの着順をすべて数え上げ、同時に的中する買い目の組ごとに確率をまとめます。推定誤差のペナルティを付けた期待効用を、射影勾配法（SPG）で最大化する配分を求めます。",
  seoTitle: "同時的中を考慮した資金配分の最適化とCVaR（Rust / WASM）｜PARIEL",
  seoDescription:
    "単勝・複勝・馬連・ワイド・馬単・三連複・三連単が同時に的中する確率を着順列挙で求め、推定誤差ペナルティ付きのCRRA/ケリー最適化で100円単位の配分とCVaRを計算します。",
  keywords: ["同時相関ケリー", "ポートフォリオ最適化", "CVaR", "SPG法", "CRRA", "ケリー基準"],
  inputs: [
    {
      name: "runners",
      label: "出走馬（馬番 オッズ 勝率%）",
      type: "runners",
      need: true,
      rows: 8,
      default: DEFAULT_RUNNERS,
      note: "1行に1頭：馬番 オッズ 勝率(%)。全頭の勝率の合計が100%前後になるよう入力します。",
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
      default: "20",
      low: 0.5,
      high: 50,
      step: "0.5",
      unit: "%",
      note: "資金に対する割合です。1点あたりの上限は投資上限の60%に設定されます。η=1 では配分を半分にした後の金額に上限が適用されます。",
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
      note: "大きいほど、期待払戻しの大きい買い目への配分を抑えます。",
    },
    {
      name: "risk",
      label: "リスク回避度（CRRA η）",
      type: "choice",
      default: "1.0",
      options: [
        ["1.0", "ケリー基準の半分（η=1、配分を0.5倍）"],
        ["2.0", "安定寄り（η=2）"],
        ["3.0", "さらに安定寄り（η=3）"],
      ],
    },
    {
      name: "harville",
      label: "2・3着モデル",
      type: "choice",
      default: "standard",
      options: [
        ["standard", "Harville モデル"],
        ["flat", "人気馬の2・3着を弱める補正（0.85 / 0.75）"],
      ],
    },
  ],
  guide: {
    overview: [
      "同じレースで単勝・馬連・ワイド・三連複を同時に買うと、同じ馬が崩れたときにまとめて外れます。買い目ごとに単独でケリー基準を適用して足し上げると過剰投資になります。",
      "ここでは3着までの着順をすべて数え上げて的中買い目の集合ごとに集約したうえで、CRRA効用（η=1 で対数効用＝ケリー基準）の期待値から推定誤差ペナルティを引いた目的関数を射影勾配法（SPG）で最大化します。",
    ],
    formula:
      "min_{f ∈ C}  ½ Σ [(oᵢ pᵢ σ)² + ε] fᵢ²  −  Σ ω_s · U_η(1 − Σ fᵢ + Σ_{i ∈ H_s} oᵢ fᵢ)\nC = { 0 ≤ fᵢ ≤ 0.6·M,  Σ fᵢ ≤ M }",
    formulaNote:
      "H_s は着順 s で的中する買い目集合、ω_s は Harville モデルによる着順確率、σ は勝率の相対誤差、M は投資上限です。η=1 では2倍の上限（最大85%）で解いてから配分を半分にするので、半分にした後の合計が M に収まります。ε = 1e-4 は解を安定させる正則化項で、CVaR は損失が大きい側から5%の平均損失を表します。",
    pitfalls: [
      "すべての買い目の期待値が100%以下なら、配分は0円（見送り）になります。",
      "複勝は 5 頭以上（8 頭以上は 3着以内、5〜7 頭は 2着以内）、ワイドは 4 頭以上（常に 3着以内）のレースで計算できます。",
    ],
    specs: [
      {
        label: "着順の集約",
        detail:
          "N(N−1)(N−2) 通りの着順を、的中する買い目の組が同じものどうしで BTreeMap に集約します。初期値の8頭では336通りが11通りになります。",
      },
      {
        label: "射影勾配法（SPG）",
        detail:
          "ステップ幅は Barzilai-Borwein 法（α = sᵀs / sᵀy を 1e-4〜1e4 に制限）で決めます。投資上限を満たす範囲への射影には二分探索を、更新の採否には Armijo 条件を使います。",
      },
      {
        label: "CVaR（期待ショートフォール）",
        detail:
          "損失を大きい順に並べ、確率の合計が5%になるところまでの平均を計算します。",
      },
    ],
  },
  run(parsed) {
    const runners = readRunners(String(parsed.runners ?? ""), true);
    if (runners.length < 3) {
      throw new BadInputError("3頭以上のレースを入力してください。");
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
        throw new BadInputError("複勝は5頭以上のレースで計算できます。");
      }
      if (t.kind === "wide" && runners.length < 4) {
        throw new BadInputError("ワイドは4頭以上のレースで計算できます。");
      }
      for (const horseNo of t.horses) {
        if (!indexByNo.has(horseNo)) {
          throw new BadInputError(
            `出走馬に含まれていない馬番があります：${ticketName(t.kind, t.horses)}`,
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

    const out = requireResult(getQuantKernel().solvePortfolioCvar(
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
    ));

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
        `この条件では買わないのが最適です。最も期待値が高い買い目でも ${formatNumber(100 * bestEv, 0)}% にとどまります。`,
        [fact("最も高い期待値", bestEv, "r", "", "bad")],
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
        "買い目ごとの配分",
        sorted
          .filter((r) => r.stake > 0)
          .map((r) => ({ label: r.name, value: r.ratio })),
        "p",
      ),
      ...(traceLen > 1
        ? [
            lineChart(
              "射影勾配の大きさ log₁₀(‖PG‖∞)",
              traceIters,
              [["log₁₀(‖PG‖∞)", traceLogPg]],
              "反復回数",
              "f1",
            ),
          ]
        : []),
    ];

    return answer(
      `合計 ${formatNumber(cost, 0)}円（資金の ${formatNumber((100 * cost) / bank, 1)}%）を配分します。利益が出る確率は ${formatNumber(100 * profitProb, 0)}%、期待回収率は ${formatNumber(100 * roi, 0)}% です。`,
      [
        fact("合計購入額", cost, "y"),
        fact("期待回収率", roi, "r", "", roi >= 1 ? "ok" : "bad"),
        fact("利益が出る確率", profitProb, "p", "", "", "", "プラスになる確率"),
        fact("トリガミの確率", torigamiProb, "p", "当たっても損をする確率", "", "", "トリガミ確率"),
        fact("CVaR（最悪5%の平均損失）", cvar95, "y", "", "", "", "最悪5%の平均損失（CVaR）"),
        fact("期待対数成長率", 100 * logG, "f3", "", "", "%"),
        fact("反復回数", spgIters, "i", `目的関数 ${formatNumber(finalObj, 4)}`, "", "回"),
        fact("射影勾配 ‖PG‖∞", finalPgInf, "e", "0に近いほど最適解に近い"),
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
            ["項目", "s"],
            ["値", "s"],
            ["補足", "s"],
          ],
          [
            ["着順の数 N(N−1)(N−2)", formatNumber(permCount, 0), `${runners.length}頭の3着まで`],
            ["集約後の状態数", formatNumber(stateCount, 0), `${formatNumber(compression * 100, 1)}% 減`],
            ["反復回数", `${formatNumber(spgIters, 0)} 回`, "上限100回"],
            ["目的関数の値", formatNumber(finalObj, 6), "誤差のペナルティ − 期待効用"],
            ["射影勾配 ‖PG‖∞", finalPgInf === 0 ? "0" : finalPgInf.toExponential(2), "負の勾配方向へステップ幅1進んで射影したときの最大変化量"],
          ],
          "計算の内訳",
        ),
      ],
      charts,
      [
        "同じ馬を含む買い目はまとめて外れるので、単独で計算した場合より配分が小さくなります。0円になる買い目もあります。",
        "η=1 ではケリー基準の配分を半分（0.5倍）にしており、投資上限は半分にした後の金額に適用されます。初期値のオッズと勝率は説明用の仮データです。",
      ],
    );
  },
};

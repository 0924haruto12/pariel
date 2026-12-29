import { formatNumber } from "../format";
import { getQuantKernel } from "../quantEngine";
import {
  answer,
  BadInputError,
  fact,
  lineChart,
  table,
  type ToolDef,
} from "../types";

export const conditionalLogitTool: ToolDef = {
  slug: "conditional-logit",
  id: "conditional_logit",
  usesWasm: true,
  category: "最適化・最尤推定",
  group: "optimization",
  algorithm: "Newton-LM / Analytic Hessian",
  title: "Conditional Logit 最尤推定（解析ヘッセ＆LM減衰）",
  shortTitle: "Conditional Logit MLE",
  about:
    "レース内ソフトマックス（Conditional Logit）の負の対数尤度に対し、解析勾配・厳密ヘッセ行列・Levenberg-Marquardt減衰付きNewton法をRust/WASMで実行し、二次収束と多重共線性の影響を可視化します。",
  seoTitle:
    "Conditional Logit 最尤推定ソルバ（Newton-LM / Rust WASM）｜PARIEL",
  seoDescription:
    "レース内ソフトマックスモデルの最尤推定を解析勾配・厳密3×3ヘッセ行列・LM減衰・Armijo直線探索で解くRust/WASM検証ツール。収束トレース・条件数・漸近標準誤差をリアルタイム算出します。",
  keywords: [
    "Conditional Logit",
    "最尤推定",
    "Newton法",
    "Levenberg-Marquardt",
    "ヘッセ行列",
    "多重共線性",
  ],
  inputs: [
    {
      name: "races",
      label: "レース数",
      type: "integer",
      default: "300",
      low: 5,
      high: 5000,
      unit: "R",
    },
    {
      name: "runners",
      label: "1レースの頭数",
      type: "integer",
      default: "12",
      low: 2,
      high: 28,
      unit: "頭",
    },
    {
      name: "corr",
      label: "特徴量相関 ρ（x₀, x₁）",
      type: "percent",
      default: "60",
      low: 0,
      high: 99,
      step: "1",
      unit: "%",
      note: "高くするほど多重共線性が強まり、ヘッセ条件数 κ(H) と漸近標準誤差 SE が増大します。",
    },
    {
      name: "beta0",
      label: "真の係数 β₀",
      type: "number",
      default: "1.10",
      low: -10,
      high: 10,
      step: "0.05",
    },
    {
      name: "beta1",
      label: "真の係数 β₁",
      type: "number",
      default: "-0.45",
      low: -10,
      high: 10,
      step: "0.05",
    },
    {
      name: "beta2",
      label: "真の係数 β₂",
      type: "number",
      default: "0.75",
      low: -10,
      high: 10,
      step: "0.05",
    },
    {
      name: "seed",
      label: "乱数シード（SplitMix64）",
      type: "integer",
      default: "42",
      low: 0,
      high: 1_000_000,
    },
  ],
  guide: {
    overview: [
      "Conditional Logit（レース内ソフトマックス）は、グループごとに和が1となる多項選択モデルです。目的関数は厳密に凸であり、各レースの確率分布に基づく中心化共分散行列がそのまま解析ヘッセ行列になります。",
      "このデモは固定シード SplitMix64 で相関 ρ を持つ設計行列 X と勝者ラベルを合成し、純Rust実装の Newton-LM ソルバ（Armijo 直線探索＋ULP雑音域での勾配ノルム・フォールバック）で ‖∇L‖∞ < 1e-10 まで解きます。",
    ],
    formula:
      "p_{r,i} = exp(x_{r,i}·β) / Σ_j exp(x_{r,j}·β)\n∇L(β) = Σ_r (μ_r − x_{r,w}),   H(β) = Σ_r Σ_i p_{r,i}(x_{r,i} − μ_r)(x_{r,i} − μ_r)ᵀ\n(H + λI) Δ = ∇L,   SE(β̂_j) = √(H⁻¹)_{jj}",
    formulaNote:
      "μ_r = Σ_i p_{r,i} x_{r,i} はレース r 内の期待特徴量ベクトルです。log-sum-exp シフトにより指数オーバーフローを防ぎ、固有値は3×3実対称行列の三角関数閉形式解で算出します。",
    pitfalls: [
      "特徴量相関 ρ を 95% 以上へ上げると、ヘッセ行列の最小固有値が潰れて条件数 κ(H) が急上昇します。推定値 β̂ は不偏に近いままでも、漸近標準誤差 SE と係数間の相殺誤差が大きくなります。",
      "最適解近傍では損失の減少量（~1e-14）が倍精度丸め誤差（ULP）を下回るため、Armijo 判定だけでは停止しやすいことがあります。本実装では ‖∇L‖∞ が1%以上改善するステップをフォールバック採用して機械精度まで追い込みます。",
    ],
    specs: [
      {
        label: "収束判定と直線探索",
        detail:
          "‖∇L‖∞ < 1e-10 を停止条件に、LM減衰列 [0, 1e-12, 1e-9, 1e-6, 1e-3, 1e-1] と最大40回のArmijoバックトラッキング（c₁=1e-4）を組み合わせます。",
      },
      {
        label: "計算量とメモリ",
        detail:
          "1反復あたり O(R·N·d²)（d=3 固定）。3×3線形方程式は部分ピボット付きガウス消去でヒープ確保なしに求解します。",
      },
      {
        label: "識別性の診断",
        detail:
          "最終ヘッセ行列の最大/最小固有値比 κ(H) = λ_max / λ_min と逆行列対角成分の平方根 √(H⁻¹)_jj（Fisher情報量の下界）を同時出力します。",
      },
    ],
  },
  run(parsed) {
    const races = Number(parsed.races);
    const runners = Number(parsed.runners);
    const corr = Number(parsed.corr);
    const beta0 = Number(parsed.beta0);
    const beta1 = Number(parsed.beta1);
    const beta2 = Number(parsed.beta2);
    const seed = Number(parsed.seed);

    if (corr >= 0.996) {
      throw new BadInputError("特徴量相関 ρ は 99% 以下にしてください。");
    }

    const out = getQuantKernel().fitConditionalLogitDemo(
      races,
      runners,
      corr,
      beta0,
      beta1,
      beta2,
      BigInt(seed),
    );
    if (out.length < 15) {
      throw new BadInputError("入力値が許容範囲外です。");
    }

    const converged = out[0] >= 0.5;
    const iters = out[1];
    const finalNll = out[2];
    const nullNll = out[3];
    const finalGradInf = out[4];
    const brier = out[5];
    const condH = out[6];
    const betaHat = [out[7], out[8], out[9]];
    const se = [out[10], out[11], out[12]];
    const maxLm = out[13];
    const traceLen = Math.trunc(out[14]);

    const betaTrue = [beta0, beta1, beta2];
    const traceRows: Array<[number, number, number, number, number]> = [];
    const logGradSeries: number[] = [];
    const iterLabels: string[] = [];

    for (let i = 0; i < traceLen; i++) {
      const base = 15 + i * 5;
      const it = out[base];
      const meanNll = out[base + 1];
      const gInf = out[base + 2];
      const sc = out[base + 3];
      const lam = out[base + 4];
      traceRows.push([it, meanNll, gInf, sc, lam]);
      iterLabels.push(`${it}`);
      logGradSeries.push(Math.max(-16, Math.log10(Math.max(1e-16, gInf))));
    }

    const paramRows = ["β₀", "β₁", "β₂"].map((name, i) => {
      const diff = betaHat[i] - betaTrue[i];
      const z = se[i] > 1e-15 ? diff / se[i] : 0;
      return [name, betaTrue[i], betaHat[i], diff, se[i], z];
    });

    const nllGain = nullNll - finalNll;

    return answer(
      `${converged ? "収束" : "未収束"}（${iters} 反復）：最終勾配 ‖∇L‖∞ = ${finalGradInf === 0 ? "0" : finalGradInf.toExponential(2)}、ヘッセ条件数 κ(H) = ${formatNumber(condH, 2)}。`,
      [
        fact("収束反復数", iters, "i", converged ? "‖∇L‖∞ < 1e-10 到達" : "上限到達", converged ? "ok" : "bad", "回"),
        fact("最終勾配 ‖∇L‖∞", finalGradInf, "e", "停止閾値 1.00e-10", finalGradInf < 1e-10 ? "ok" : "bad"),
        fact("平均 NLL", finalNll, "f4", `一様基準 ln(${runners}) = ${formatNumber(nullNll, 4)}`),
        fact("ヘッセ条件数 κ(H)", condH, "f2", maxLm > 0 ? `最大 LM λ = ${maxLm.toExponential(1)}` : "減衰不要（λ = 0）", condH > 50 ? "bad" : "ok"),
        fact("Brier Score", brier, "f4", "1レースあたり二乗誤差和"),
        fact("NLL 改善量", nllGain, "f4", "null NLL − final NLL"),
      ],
      [
        table(
          [
            ["パラメータ", "s"],
            ["真値 β_true", "f4"],
            ["推定値 β̂", "f4"],
            ["偏差 Δβ", "f4"],
            ["漸近 SE", "f4"],
            ["z = Δβ/SE", "f2"],
          ],
          paramRows,
          "パラメータ復元と漸近標準誤差（√(H⁻¹)_jj）",
          "ρ を 0% と 95% で比較すると、β₀/β₁ の漸近 SE が大きく膨らむことを確認できます。",
        ),
        table(
          [
            ["iter", "i"],
            ["平均 NLL", "f4"],
            ["‖∇L‖∞", "e"],
            ["step α", "f3"],
            ["LM λ", "e"],
          ],
          traceRows,
          "Newton-LM 最適化トレース",
          "二次収束領域に入ると、‖∇L‖∞ の桁数が1反復ごとに倍減します。",
        ),
      ],
      [
        lineChart(
          "log₁₀(‖∇L‖∞) の収束推移",
          iterLabels,
          [["log₁₀(‖∇L‖∞)", logGradSeries]],
          "反復回数",
          "f1",
          -10,
          "停止閾値 1e-10",
        ),
      ],
      [
        `合成データ: ${races}レース × ${runners}頭（${(races * runners).toLocaleString("ja-JP")}行）、x₁ = ρx₀ + √(1−ρ²)u₂、シード ${seed}。`,
        "Fisher 情報行列 H は中心化共分散和であるため理論上半正定値ですが、極端な共線性時は LM 減衰で正定値性を保護します。",
      ],
    );
  },
};

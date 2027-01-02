import { formatNumber } from "../format";
import { getQuantKernel, requireResult } from "../quantEngine";
import {
  answer,
  BadInputError,
  fact,
  lineChart,
  table,
  type ToolDef,
} from "../types";

/**
 * すべてのレースで勝ち馬を1番手にできるデータ（分離）では、係数を大きくするほど損失が0に近づき、最適解がない。
 * 勾配も0に近づいて停止条件を満たすので、損失の合計で見分ける。分離していないデータでは、どの係数でも
 * 勝ち馬の確率が1/2以下のレースが残り、損失の合計は ln 2 以上になる。
 */
function isSeparated(meanLoss: number, races: number): boolean {
  return meanLoss * races < Math.LN2;
}

export const conditionalLogitTool: ToolDef = {
  slug: "conditional-logit",
  id: "conditional_logit",
  usesWasm: true,
  category: "最適化・最尤推定",
  group: "optimization",
  algorithm: "ニュートン法 / 解析ヘッセ行列",
  title: "条件付きロジットの最尤推定",
  shortTitle: "条件付きロジット",
  about:
    "レースの中で1頭が勝つ確率を表すモデルを合成データに当てはめます。解析勾配と解析ヘッセ行列を使うニュートン法をRustで実装し、収束の様子や特徴量どうしの相関が標準誤差に与える影響を表示します。",
  seoTitle:
    "条件付きロジットの最尤推定（ニュートン法 / Rust WASM）｜PARIEL",
  seoDescription:
    "レース内ソフトマックスモデルの最尤推定を、解析勾配・3×3の解析ヘッセ行列・LM減衰・Armijo直線探索で解くRust/WASMのデモ。収束の過程、条件数、漸近標準誤差を表示します。",
  keywords: [
    "条件付きロジット",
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
      note: "高くするほど多重共線性が強まり、条件数 κ(H) と標準誤差が拡大します。",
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
      "条件付きロジット（レース内ソフトマックス）は、レースごとに勝率の合計が1になる選択モデルです。負の対数尤度は凸関数で、各レースの確率で重み付けした特徴量の共分散行列を足し合わせると、そのままヘッセ行列になります。",
      "このデモは、相関 ρ を持つ特徴量と勝ち馬を固定シードで合成し、Rustで書いたニュートン法（LM減衰とArmijo直線探索付き）で ‖∇L‖∞ < 1e-10 まで解きます。",
    ],
    formula:
      "p_{r,i} = exp(x_{r,i}·β) / Σ_j exp(x_{r,j}·β)\n∇L(β) = Σ_r (μ_r − x_{r,w}),   H(β) = Σ_r Σ_i p_{r,i}(x_{r,i} − μ_r)(x_{r,i} − μ_r)ᵀ\n(H + λI) Δ = ∇L,   SE_j = √(H⁻¹)_{jj}",
    formulaNote:
      "μ_r = Σ_i p_{r,i} x_{r,i} はレース r 内の期待特徴量ベクトルです。指数のオーバーフローは log-sum-exp で防ぎ、固有値は3×3実対称行列の閉形式で計算します。",
    pitfalls: [
      "相関 ρ を95%以上に上げるとヘッセ行列の最小固有値が小さくなり、条件数 κ(H) が急増します。推定値の偏り自体は小さいままでも標準誤差が膨らみ、β₀ と β₁ の誤差が逆方向に動きやすくなります。",
      "最適解付近では損失の減少幅（約1e-14）が倍精度の丸め誤差を下回るため、Armijo条件だけだと途中で止まりかねません。その場合は ‖∇L‖∞ が1%以上下がるステップも採用します。",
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
          "1反復あたり O(R·N·d²)（d=3 固定）。3×3線形方程式は部分ピボット付きガウス消去でヒープメモリを確保せずに解きます。",
      },
      {
        label: "識別性の診断",
        detail:
          "最終ヘッセ行列の最大/最小固有値比 κ(H) = λ_max / λ_min と逆行列対角成分の平方根 √(H⁻¹)_jj（クラメール・ラオの下界にあたる標準誤差）を表示します。",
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

    const out = requireResult(getQuantKernel().fitConditionalLogitDemo(
      races,
      runners,
      corr,
      beta0,
      beta1,
      beta2,
      BigInt(seed),
    ));

    const converged = out[0] >= 0.5;
    const iters = out[1];
    const finalNll = out[2];
    const nullNll = out[3];
    const finalGradInf = out[4];
    const brier = out[5];
    const condH = out[6];
    const betaHat = [out[7], out[8], out[9]];
    const se = [out[10], out[11], out[12]];
    const separated = isSeparated(finalNll, races);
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
      separated
        ? "このデータには最適解がありません。係数を大きくするほど当てはまりが良くなり続けるためです（データの分離）。レース数を増やすと起こりにくくなります。"
        : `${iters}回の反復で${converged ? "収束しました" : "収束しませんでした"}。最終勾配は ${finalGradInf === 0 ? "0" : finalGradInf.toExponential(1)}、ヘッセ行列の条件数は ${formatNumber(condH, 2)} です。`,
      [
        fact("収束反復数", iters, "i", separated ? "係数が発散（最適解なし）" : converged ? "‖∇L‖∞ < 1e-10 到達" : "停止条件に未到達", converged && !separated ? "ok" : "bad", "回"),
        fact("最終勾配 ‖∇L‖∞", finalGradInf, "e", separated ? "係数が発散しても0に近づきます" : "停止条件 1e-10 未満", finalGradInf < 1e-10 && !separated ? "ok" : "bad"),
        fact("平均 NLL", finalNll, "f4", `一様な予測では ln(${runners}) = ${formatNumber(nullNll, 4)}`),
        fact("ヘッセ条件数 κ(H)", condH, "f2", maxLm > 0 ? `最大 LM λ = ${maxLm.toExponential(1)}` : "減衰不要（λ = 0）", condH > 50 ? "bad" : "ok"),
        fact("Brier スコア", brier, "f4", "1レースあたりの二乗誤差の和"),
        fact("NLL 改善量", nllGain, "f4", "一様な予測との差"),
      ],
      [
        table(
          [
            ["パラメータ", "s"],
            ["真の値", "f4"],
            ["推定値", "f4"],
            ["差 Δβ", "f4"],
            ["標準誤差 SE", "f4"],
            ["z = Δβ/SE", "f2"],
          ],
          paramRows,
          "推定した係数と標準誤差",
          separated
            ? "最適解が存在しないため、推定値と標準誤差は計算を打ち切った時点の参考値であり、統計的な意味を持ちません。"
            : "相関 ρ を0%と95%で比べると、β₀ と β₁ の標準誤差が大きく変化します。",
        ),
        table(
          [
            ["反復", "i"],
            ["平均 NLL", "f4"],
            ["‖∇L‖∞", "e"],
            ["ステップ幅 α", "f3"],
            ["LM λ", "e"],
          ],
          traceRows,
          "反復ごとの収束の様子",
          "最適解の近くでは、勾配の指数（1e-3 の 3 の部分）が反復ごとに約2倍になります（2次収束）。",
        ),
      ],
      [
        lineChart(
          "勾配の大きさ log₁₀(‖∇L‖∞)",
          iterLabels,
          [["log₁₀(‖∇L‖∞)", logGradSeries]],
          "反復回数",
          "f1",
          -10,
          "停止条件",
        ),
      ],
      [
        `合成データ: ${races}レース × ${runners}頭（${(races * runners).toLocaleString("ja-JP")}行）、x₁ = ρx₀ + √(1−ρ²)u₂、シード ${seed}。`,
        "H は共分散行列の和なので半正定値です。相関が極端に強いときは、LM減衰を加えて解きます。",
      ],
    );
  },
};

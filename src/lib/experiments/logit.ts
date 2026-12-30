/** 技術ノート05の実験。ページを作るときに計算し、表と図に差し込む。 */
import { conditionalLogitSample, evaluateConditionalLogit, fitConditionalLogitDemoTs } from "../quantFallback";
import { getQuantKernel } from "../quantEngine";
import { normalFrom, sfc32 } from "../random";

interface Race {
  /** 馬ごとの特徴量 */
  x: number[][];
  winner: number;
}

/** 連立方程式を、部分ピボット付きのガウス消去で解く。 */
function solveLinear(matrix: number[][], right: number[]): number[] {
  const n = right.length;
  const a = matrix.map((row, i) => [...row, right[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    for (let row = col + 1; row < n; row++) {
      const f = a[row][col] / a[col][col];
      for (let k = col; k <= n; k++) a[row][k] -= f * a[col][k];
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = a[row][n];
    for (let k = row + 1; k < n; k++) sum -= a[row][k] * out[k];
    out[row] = sum / a[row][row];
  }
  return out;
}

const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);

export function raceChances(x: number[][], beta: number[]): number[] {
  const u = x.map((row) => dot(row, beta));
  const top = Math.max(...u);
  const w = u.map((v) => Math.exp(v - top));
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((v) => v / total);
}

/** 頭数も特徴量の数も自由な、条件付きロジットの当てはめ。 */
export function fitRaces(races: Race[]): number[] {
  const d = races[0].x[0].length;
  let beta = new Array<number>(d).fill(0);
  for (let iter = 0; iter < 30; iter++) {
    const grad = new Array<number>(d).fill(0);
    const hess = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (const { x, winner } of races) {
      const p = raceChances(x, beta);
      const mu = beta.map((_, a) => p.reduce((sum, v, i) => sum + v * x[i][a], 0));
      for (let a = 0; a < d; a++) grad[a] += mu[a] - x[winner][a];
      x.forEach((row, i) => {
        for (let a = 0; a < d; a++) {
          const scaled = p[i] * (row[a] - mu[a]);
          for (let b = 0; b <= a; b++) hess[a][b] += scaled * (row[b] - mu[b]);
        }
      });
    }
    for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) hess[b][a] = hess[a][b];
    const step = solveLinear(hess, grad);
    beta = beta.map((v, i) => v - step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-10) break;
  }
  return beta;
}

export function racesLoss(races: Race[], beta: number[]): number {
  return races.reduce((sum, r) => sum - Math.log(raceChances(r.x, beta)[r.winner]), 0) / races.length;
}

export function pick(p: number[], rng: () => number): number {
  let draw = rng();
  for (let i = 0; i < p.length; i++) {
    draw -= p[i];
    if (draw < 0) return i;
  }
  return p.length - 1;
}

export interface BinaryResult {
  bySize: Array<{ runners: number; sum: number; low: number; high: number }>;
  binaryLoss: number;
  conditionalLoss: number;
  /** 2つの損失の差の標準誤差 */
  gapError: number;
  binaryBeta: number[];
  conditionalBeta: number[];
}

/** 馬ごとに勝ち負けを当てるロジスティック回帰と、レース単位の条件付きロジットを比べる。 */
export function binaryVersusConditional(): BinaryResult {
  const truth = [0.8, -0.5];
  const rng = sfc32(5);
  const make = (count: number): Race[] =>
    Array.from({ length: count }, () => {
      const runners = 6 + Math.floor(rng() * 13);
      const x = Array.from({ length: runners }, () => truth.map(() => normalFrom(rng)));
      return { x, winner: pick(raceChances(x, truth), rng) };
    });
  const train = make(3000);
  const test = make(6000);

  let binary = [0, 0, 0];
  const chance = (row: number[]) => 1 / (1 + Math.exp(-(binary[0] + binary[1] * row[0] + binary[2] * row[1])));
  for (let iter = 0; iter < 20; iter++) {
    const grad = [0, 0, 0];
    const hess = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const { x, winner } of train) {
      x.forEach((row, i) => {
        const p = chance(row);
        const z = [1, ...row];
        for (let a = 0; a < 3; a++) {
          grad[a] += (p - (i === winner ? 1 : 0)) * z[a];
          for (let b = 0; b < 3; b++) hess[a][b] += p * (1 - p) * z[a] * z[b];
        }
      });
    }
    const step = solveLinear(hess, grad);
    binary = binary.map((v, i) => v - step[i]);
  }

  const beta = fitRaces(train);
  const sumOf = (race: Race) => race.x.reduce((sum, row) => sum + chance(row), 0);
  const bySize = [6, 12, 18].map((runners) => {
    const sums = test.filter((r) => r.x.length === runners).map(sumOf).sort((a, b) => a - b);
    return {
      runners,
      sum: sums.reduce((a, b) => a + b, 0) / sums.length,
      low: sums[Math.floor(0.05 * sums.length)],
      high: sums[Math.floor(0.95 * sums.length)],
    };
  });
  // 合計が1になるように割ってから比べる
  const binaryLoss = test.reduce((sum, r) => sum - Math.log(chance(r.x[r.winner]) / sumOf(r)), 0) / test.length;
  const conditionalLoss = racesLoss(test, beta);
  const spread = test.reduce((sum, r) => {
    const gap = Math.log(raceChances(r.x, beta)[r.winner]) - Math.log(chance(r.x[r.winner]) / sumOf(r));
    return sum + (gap - (binaryLoss - conditionalLoss)) ** 2;
  }, 0);
  return {
    bySize,
    binaryLoss,
    conditionalLoss,
    gapError: Math.sqrt(spread / test.length / test.length),
    binaryBeta: binary.slice(1),
    conditionalBeta: beta,
  };
}

/** 3つ目の特徴量を、レースの中で全頭同じ値にしたときの、ヘッセ行列の対角成分。 */
export function raceConstantCurvature(): [number, number, number] {
  const { x, winners } = conditionalLogitSample(300, 12, 0, [1.1, -0.45, 0], 42n);
  for (let r = 0; r < 300; r++) for (let i = 0; i < 12; i++) x[(r * 12 + i) * 3 + 2] = 1200 + 200 * (r % 7);
  const { hess } = evaluateConditionalLogit(x, winners, 12, [1.1, -0.45, 0.001]);
  return [hess[0][0], hess[1][1], hess[2][2]];
}

/** スコアが大きいときに、指数をそのまま計算した場合と、最大値を引いた場合。 */
export function overflowRows(): Array<{ top: number; plain: number; shifted: number }> {
  return [10, 700, 709, 710].map((top) => {
    const score = [top, top - 1, top - 3];
    const plain = Math.exp(score[0]) / score.reduce((sum, s) => sum + Math.exp(s), 0);
    const shifted = 1 / score.reduce((sum, s) => sum + Math.exp(s - top), 0);
    return { top, plain, shifted };
  });
}

type Beta = [number, number, number];
const norm = (g: number[]) => Math.max(...g.map(Math.abs));

export interface SolverRow {
  corr: number;
  condition: number;
  newton: number;
  gradient: number;
}

/** 対称行列の最大固有値を、べき乗法で求める。 */
function largestEigenvalue(hess: number[][]): number {
  let v = [1, 0.5, 0.25];
  let size = 0;
  for (let i = 0; i < 500; i++) {
    const w = hess.map((row) => dot(row, v));
    size = Math.sqrt(dot(w, w));
    v = w.map((e) => e / size);
  }
  return size;
}

/** 特徴量の相関を強くしたときの、ニュートン法と勾配降下法の反復回数（勾配が 1e-6 を下回るまで）。 */
export function newtonVersusGradient(): SolverRow[] {
  return [0, 0.6, 0.9, 0.97].map((corr) => {
    const truth: Beta = [1.1, -0.45, 0.75];
    const fit = fitConditionalLogitDemoTs(300, 12, corr, ...truth, 42n);
    let newton = 0;
    while (fit[17 + newton * 5] > 1e-6) newton += 1;
    const { x, winners } = conditionalLogitSample(300, 12, corr, truth, 42n);
    // 進む長さは、最適な点での曲がり具合から決める（1 / 最大固有値）
    const length = 1 / largestEigenvalue(evaluateConditionalLogit(x, winners, 12, [fit[7], fit[8], fit[9]]).hess);
    let beta: Beta = [1 / 3, 1 / 3, 1 / 3];
    let gradient = 0;
    for (;;) {
      const { grad } = evaluateConditionalLogit(x, winners, 12, beta);
      if (norm(grad) <= 1e-6 || gradient >= 5000) break;
      beta = beta.map((b, i) => b - length * grad[i]) as Beta;
      gradient += 1;
    }
    return { corr, condition: fit[6], newton, gradient };
  });
}

export interface TraceRow {
  iter: number;
  loss: number;
  gradient: number;
}

/** ツールの初期値と同じ設定での、反復ごとの勾配。 */
export function newtonTrace(): TraceRow[] {
  const out = fitConditionalLogitDemoTs(300, 12, 0.6, 1.1, -0.45, 0.75, 42n);
  return Array.from({ length: out[14] }, (_, i) => ({
    iter: out[15 + i * 5],
    loss: out[16 + i * 5],
    gradient: out[17 + i * 5],
  }));
}

export interface FarStartRow {
  start: number;
  /** 1回目の移動で、係数がどこまで飛ぶか（絶対値の最大） */
  firstJump: number;
  plain: number | null;
  guarded: number | null;
}

/** 遠い初期値から、そのままのニュートン法と、直線探索付きのニュートン法で解く。値は反復回数。 */
export function farStart(): FarStartRow[] {
  const { x, winners } = conditionalLogitSample(300, 12, 0.6, [1.1, -0.45, 0.75], 42n);
  const at = (b: number[]) => evaluateConditionalLogit(x, winners, 12, b as Beta);
  const run = (start: number, guard: boolean): { count: number | null; first: number } => {
    let beta = [start, start, start];
    let state = at(beta);
    let first = 0;
    for (let iter = 1; iter <= 60; iter++) {
      const step = solveLinear(state.hess, state.grad);
      const slope = dot(state.grad, step);
      if (!Number.isFinite(slope)) return { count: null, first };
      let scale = 1;
      let to = beta.map((b, i) => b - step[i]);
      let next = at(to);
      while (guard && !(next.loss <= state.loss - 1e-4 * scale * slope) && scale > 1e-9 && norm(next.grad) > 1e-8) {
        scale /= 2;
        to = beta.map((b, i) => b - scale * step[i]);
        next = at(to);
      }
      if (iter === 1) first = norm(to);
      beta = to;
      state = next;
      if (norm(state.grad) < 1e-8) return { count: iter, first };
      if (!Number.isFinite(state.loss)) return { count: null, first };
    }
    return { count: null, first };
  };
  return [0, 1, 2, 4].map((start) => {
    const plain = run(start, false);
    return { start, firstJump: plain.first, plain: plain.count, guarded: run(start, true).count };
  });
}

/** 最後の1歩で減るはずの損失と、損失そのものを倍精度で表すときの刻み。 */
export function lastStep(): { loss: number; spacing: number; gain: number; gradient: number } {
  const truth: Beta = [1.1, -0.45, 0.75];
  const { x, winners } = conditionalLogitSample(300, 12, 0.6, truth, 42n);
  let beta: Beta = [1 / 3, 1 / 3, 1 / 3];
  for (;;) {
    const state = evaluateConditionalLogit(x, winners, 12, beta);
    const step = solveLinear(state.hess, state.grad);
    if (norm(state.grad) < 1e-5) {
      const spacing = 2 ** (Math.floor(Math.log2(state.loss)) - 52);
      return { loss: state.loss, spacing, gain: dot(state.grad, step) / 2, gradient: norm(state.grad) };
    }
    beta = beta.map((b, i) => b - step[i]) as Beta;
  }
}

export interface ErrorRow {
  corr: number;
  /** β₀ の標準誤差（ヘッセ行列から計算した値の平均） */
  formula: number;
  /** β₀ の推定値の、実際のばらつき */
  actual: number;
  coverage: number;
  /** 影響を受けない β₂ の標準誤差 */
  other: number;
}

/** データを作り直して1,000回推定し、標準誤差の式が実際のばらつきと合うかを確かめる。 */
export function standardErrors(): ErrorRow[] {
  const trials = 1000;
  return [0, 0.6, 0.95].map((corr) => {
    const found: number[] = [];
    let formula = 0;
    let other = 0;
    let covered = 0;
    for (let seed = 1; seed <= trials; seed++) {
      const out = getQuantKernel().fitConditionalLogitDemo(300, 12, corr, 1.1, -0.45, 0.75, BigInt(seed));
      found.push(out[7]);
      formula += out[10] / trials;
      other += out[12] / trials;
      if (Math.abs(out[7] - 1.1) < 1.96 * out[10]) covered += 1;
    }
    const mean = found.reduce((a, b) => a + b, 0) / trials;
    const actual = Math.sqrt(found.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (trials - 1));
    return { corr, formula, actual, coverage: covered / trials, other };
  });
}

export interface BlendRow {
  label: string;
  market: number | null;
  own: number | null;
  loss: number;
}

export interface MarketRace {
  parts: number[][];
  winner: number;
  /** 市場の確率の対数 */
  market: number[];
  own: number[];
}

/**
 * 市場の確率と自分のスコアがある合成レース。強さは3つの部分の和で、
 * 市場は1つ目と2つ目、自分のモデルは2つ目と3つ目だけを知っている。
 */
export function marketRaces(count: number, seed: number): MarketRace[] {
  const rng = sfc32(seed);
  return Array.from({ length: count }, () => {
    const parts = Array.from({ length: 12 }, () => [normalFrom(rng), 0.6 * normalFrom(rng), 0.35 * normalFrom(rng)]);
    const winner = pick(raceChances(parts, [1, 1, 1]), rng);
    const market = raceChances(parts, [0.9, 0.9, 0]).map(Math.log);
    return { parts, winner, market, own: parts.map(([, b, c]) => b + c) };
  });
}

/** 市場の確率、自分のスコア、両方で当てはめたときの損失。 */
export function marketBlend(): BlendRow[] {
  const train = marketRaces(4000, 12);
  const test = marketRaces(20000, 13);
  const use = (rows: MarketRace[], columns: Array<"market" | "own">): Race[] =>
    rows.map((r) => ({ x: r.market.map((_, i) => columns.map((c) => r[c][i])), winner: r.winner }));
  const row = (label: string, columns: Array<"market" | "own">): BlendRow => {
    const beta = fitRaces(use(train, columns));
    const of = (c: "market" | "own") => (columns.includes(c) ? beta[columns.indexOf(c)] : null);
    return { label, market: of("market"), own: of("own"), loss: racesLoss(use(test, columns), beta) };
  };
  return [
    row("自分のモデルだけ", ["own"]),
    row("市場の確率だけ", ["market"]),
    row("両方", ["market", "own"]),
    {
      label: "本当の確率",
      market: null,
      own: null,
      loss: racesLoss(test.map((r) => ({ x: r.parts, winner: r.winner })), [1, 1, 1]),
    },
  ];
}

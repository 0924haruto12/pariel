import { conditionalLogitSample, evaluateConditionalLogit } from "./quantFallback";

/** 図に使う損失の面と、その上をニュートン法が進んだ経路。u と v は係数を -1〜1 に縮めた座標。 */
export interface LogitSurface {
  /** 損失の高さ（0 = 最小、1 = 図の範囲での最大）。heights[u][v] */
  heights: number[][];
  /** 経路上の点 [u, v, 高さ] */
  path: Array<[number, number, number]>;
  /** path の中で、各反復が終わった位置 */
  stops: number[];
  /** 損失が等しい線 */
  contours: Array<Array<[number, number]>>;
  iterations: number;
  /** 最後の勾配の大きさ */
  gradient: number;
}

export const SURFACE_GRID = 11;
const HALF_WIDTH = 2.6;
const PATH_SPLIT = 8;
const CONTOUR_HEIGHTS = [0.02, 0.09, 0.22, 0.42];

/**
 * 係数が2つの条件付きロジットを、減衰つきニュートン法で当てはめる。
 * 300レース × 12頭の合成データを使い、3つ目の係数は0に固定する。
 */
export function buildLogitSurface(): LogitSurface {
  cached ??= computeSurface();
  return cached;
}

let cached: LogitSurface | undefined;

function computeSurface(): LogitSurface {
  const runners = 12;
  const { x, winners } = conditionalLogitSample(300, runners, 0.6, [1.1, -0.45, 0], 42n);
  const evaluate = (b0: number, b1: number) =>
    evaluateConditionalLogit(x, winners, runners, [b0, b1, 0]);

  let beta: [number, number] = [-1.1, 1.6];
  const visited: Array<[number, number]> = [beta];
  let state = evaluate(...beta);
  const norm = () => Math.max(Math.abs(state.grad[0]), Math.abs(state.grad[1]));
  while (norm() > 1e-8 && visited.length < 30) {
    const [[a, b], [, d]] = state.hess;
    const [g0, g1] = state.grad;
    const det = a * d - b * b;
    const step = [(d * g0 - b * g1) / det, (a * g1 - b * g0) / det];
    const slope = g0 * step[0] + g1 * step[1];
    let scale = 1;
    let next = evaluate(beta[0] - step[0], beta[1] - step[1]);
    while (next.loss > state.loss - 1e-4 * scale * slope && scale > 1e-6) {
      scale /= 2;
      next = evaluate(beta[0] - scale * step[0], beta[1] - scale * step[1]);
    }
    beta = [beta[0] - scale * step[0], beta[1] - scale * step[1]];
    state = next;
    visited.push(beta);
  }

  const [m0, m1] = beta;
  const least = state.loss;
  const toLoss = (u: number, v: number) => evaluate(m0 + u * HALF_WIDTH, m1 + v * HALF_WIDTH).loss;
  const axis = Array.from({ length: SURFACE_GRID }, (_, i) => -1 + (2 * i) / (SURFACE_GRID - 1));
  const raw = axis.map((u) => axis.map((v) => toLoss(u, v) - least));
  const most = Math.max(...raw.flat());
  const height = (u: number, v: number) => (toLoss(u, v) - least) / most;

  const path: LogitSurface["path"] = [];
  const stops: number[] = [];
  visited.forEach(([b0, b1], i) => {
    const to = [(b0 - m0) / HALF_WIDTH, (b1 - m1) / HALF_WIDTH];
    const from = i > 0 ? path[path.length - 1] : null;
    for (let k = from ? 1 : PATH_SPLIT; k <= PATH_SPLIT; k++) {
      const f = k / PATH_SPLIT;
      const u = from ? from[0] + (to[0] - from[0]) * f : to[0];
      const v = from ? from[1] + (to[1] - from[1]) * f : to[1];
      path.push([u, v, height(u, v)]);
    }
    stops.push(path.length - 1);
  });

  // 損失は凸なので、最小点から外へ向かうと増え続ける。二分法で等しい高さの点を探す
  const contours = CONTOUR_HEIGHTS.map((level) =>
    Array.from({ length: 40 }, (_, i): [number, number] => {
      const theta = (i / 40) * 2 * Math.PI;
      const [c, s] = [Math.cos(theta), Math.sin(theta)];
      let lo = 0;
      let hi = 1 / Math.max(Math.abs(c), Math.abs(s));
      if (height(c * hi, s * hi) > level) {
        for (let k = 0; k < 24; k++) {
          const mid = (lo + hi) / 2;
          if (height(c * mid, s * mid) > level) hi = mid;
          else lo = mid;
        }
      }
      return [c * hi, s * hi];
    }),
  );

  const tidy = (n: number) => Number(n.toFixed(4));
  return {
    heights: raw.map((row) => row.map((h) => tidy(h / most))),
    path: path.map(([u, v, h]) => [tidy(u), tidy(v), tidy(h)]),
    stops,
    contours: contours.map((ring) => ring.map(([u, v]) => [tidy(u), tidy(v)])),
    iterations: visited.length - 1,
    gradient: norm(),
  };
}

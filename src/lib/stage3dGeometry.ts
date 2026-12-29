import {
  type Camera3D,
  curtainPath,
  type Point2D,
  polylinePath,
  projectPoint,
  type Vec3,
} from "./svg3d";

export const RULES = 400;
export const BETS = 400;
export const ODDS = 8;
export const ROI = 0.8;
export const FIRST_SEED = 24;
export const STEPS = 40;
export const SLICES = 28;

const X_END = 1.18;
const Z_END = 0.92;
const WALL_Z = -0.92;
const FLOOR_Y = -0.62;
const TOP_Y = 0.82;
/** はじめのうちは同じ収支が多く、順位が大きく入れ替わるので、経路はここから描く */
const PEAK_FROM = 6;
const RIB_STEPS: readonly number[] = [5, 10, 15, 20, 25, 30, 35];

export const DEFAULT_DESKTOP_CAMERA: Camera3D = {
  yaw: -0.56,
  pitch: 0.34,
  dist: 4.35,
  focal: 850,
  cx: 862,
  cy: 302,
};

export const DEFAULT_MOBILE_CAMERA: Camera3D = {
  yaw: -0.5,
  pitch: 0.34,
  dist: 4.35,
  focal: 660,
  cx: 312,
  cy: 184,
};

export interface ManifoldSlice {
  /** 0 = その時点の最低、1 = その時点の最高 */
  rank: number;
  points: Vec3[];
}

export interface ManifoldData {
  seed: number;
  ms: number;
  /** 収支0（回収率100%）の高さ */
  yZero: number;
  /** 400回後の回収率と、その高さ */
  ticks: Array<{ y: number; text: string }>;
  peakRoiPct: number;
  /** 各時点の400通りを成績順に並べた面。手前が最低、奥が最高 */
  slices: ManifoldSlice[];
  /** 400回後に最高だった1通りが、面の上でたどった位置 */
  peak: Vec3[];
}

export interface RenderedSlice {
  rank: number;
  depth: number;
  curtainD: string;
  ridgeD: string;
  /** 100%を超えている部分 */
  hotD: string;
  opacity: number;
  strokeWidth: number;
}

export interface ManifoldFrame {
  cageLines: string[];
  breakEvenD: string;
  yAxisTicks: Array<{ x: number; y: number; text: string }>;
  axisLabels: Array<{ x: number; y: number; text: string }>;
  slices: RenderedSlice[];
  ribs: Array<{ d: string; opacity: number }>;
  endWallD: string;
  endEdgeD: string;
  peakPath: string;
  peakLeaderD: string;
  peakPoint: { x: number; y: number };
  peakLabelAnchor: { x: number; y: number };
  peakRoiPct: number;
}

const zOfRank = (rank: number) => Z_END - rank * (Z_END - WALL_Z);

/** 収支の経路を、「回数 × 順位 × 収支」の面と、最高だった1通りの経路にする。 */
export function extractManifold(paths: Float32Array, seed: number, ms: number): ManifoldData {
  const width = BETS + 1;
  const stepSize = BETS / STEPS;
  const at = (rule: number, st: number) => paths[rule * width + Math.round(st * stepSize)];

  let peakRule = 0;
  for (let rule = 1; rule < RULES; rule++) {
    if (at(rule, STEPS) > at(peakRule, STEPS)) peakRule = rule;
  }

  const sorted = Array.from({ length: STEPS + 1 }, (_, st) =>
    Float64Array.from({ length: RULES }, (_, rule) => at(rule, st)).sort(),
  );
  const low = Math.min(...sorted.map((c) => c[0]));
  const high = Math.max(...sorted.map((c) => c[RULES - 1]));
  const span = Math.max(1, high - low);
  const normY = (v: number) => FLOOR_Y + 0.1 + ((v - low) / span) * 1.16;
  const normX = (st: number) => -X_END + (st / STEPS) * 2 * X_END;

  const slices: ManifoldSlice[] = Array.from({ length: SLICES }, (_, si) => {
    const rank = si / (SLICES - 1);
    const idx = Math.round(rank * (RULES - 1));
    return {
      rank,
      points: sorted.map((col, st) => ({ x: normX(st), y: normY(col[idx]), z: zOfRank(rank) })),
    };
  });

  const peak: Vec3[] = sorted.map((col, st) => {
    const v = at(peakRule, st);
    // 同じ収支が並ぶときは、その真ん中の順位に置く
    const first = col.findIndex((c) => c >= v);
    let last = first;
    while (last + 1 < RULES && col[last + 1] <= v) last++;
    const rank = st === STEPS ? 1 : (first + last) / 2 / (RULES - 1);
    return { x: normX(st), y: normY(v), z: zOfRank(rank) };
  });

  return {
    seed,
    ms,
    yZero: normY(0),
    ticks: [0.8, 1, 1.2].map((roi) => ({
      y: normY((roi - 1) * BETS),
      text: `${Math.round(roi * 100)}%`,
    })),
    peakRoiPct: Math.round(100 * (1 + at(peakRule, STEPS) / BETS)),
    slices,
    peak,
  };
}

function lerp(a: Vec3, b: Vec3, f: number): Vec3 {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

function trimSeries(pts: Vec3[], sweep: number): Vec3[] {
  const scaled = sweep * STEPS;
  const whole = Math.min(STEPS, Math.floor(scaled));
  const out = pts.slice(0, whole + 1);
  if (whole < STEPS && scaled > whole) out.push(lerp(pts[whole], pts[whole + 1], scaled - whole));
  return out;
}

/** 高さ level より上にある部分だけを、線分に分けて返す。 */
function partsAbove(pts: Vec3[], level: number): Vec3[][] {
  const parts: Vec3[][] = [];
  let current: Vec3[] = [];
  pts.forEach((p, i) => {
    const prev = pts[i - 1];
    if (prev && prev.y > level !== p.y > level) {
      current.push(lerp(prev, p, (level - prev.y) / (p.y - prev.y)));
      if (p.y <= level) {
        parts.push(current);
        current = [];
      }
    }
    if (p.y > level) current.push(p);
  });
  if (current.length > 1) parts.push(current);
  return parts;
}

/** 面を1コマ分、SVGのパスに変換する。 */
export function renderManifoldFrame(data: ManifoldData, cam: Camera3D, sweep = 1): ManifoldFrame {
  const s = Math.max(0.02, Math.min(1, sweep));
  const project = (p: Vec3) => projectPoint(p, cam);
  const line = (...pts: Vec3[]) => polylinePath(pts.map(project));
  const wallLine = (y: number) =>
    line({ x: -X_END, y, z: WALL_Z }, { x: X_END, y, z: WALL_Z });

  const slices: RenderedSlice[] = data.slices.map((sl) => {
    const trimmed = trimSeries(sl.points, s);
    const top = trimmed.map(project);
    const base = trimmed.map((p) => project({ x: p.x, y: FLOOR_Y, z: p.z }));
    return {
      rank: sl.rank,
      depth: top.reduce((sum, p) => sum + p.depth, 0) / top.length,
      curtainD: curtainPath(top, base),
      ridgeD: polylinePath(top),
      hotD: partsAbove(trimmed, data.yZero)
        .map((part) => polylinePath(part.map(project)))
        .join(""),
      opacity: 0.3 + 0.42 * sl.rank,
      strokeWidth: 0.8 + 0.4 * sl.rank,
    };
  });
  slices.sort((a, b) => b.depth - a.depth);

  const ribs = RIB_STEPS.map((st) => {
    if (s * STEPS < st) return { d: "", opacity: 0 };
    const pts: Point2D[] = data.slices.map((sl) => project(sl.points[st]));
    return { d: polylinePath(pts), opacity: Math.min(1, (s * STEPS - st) / 3 + 0.35) };
  });

  // 計算の先端にできる断面。カメラから見えるときだけ描く
  const cut = data.slices.map((sl) => {
    const trimmed = trimSeries(sl.points, s);
    return trimmed[trimmed.length - 1];
  });
  const cameraX = -cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw);
  const cutVisible = cameraX > cut[0].x;
  const cutTop = cut.map(project);
  const cutBase = cut.map((p) => project({ x: p.x, y: FLOOR_Y, z: p.z }));

  const peakPts = trimSeries(data.peak, s).map(project);
  const peakTrack = peakPts.slice(PEAK_FROM);
  const peakPoint = peakPts[peakPts.length - 1];
  const labelX = peakPoint.x - 34;
  const labelY = Math.max(56, peakPoint.y - 46);

  return {
    cageLines: [
      line({ x: -X_END, y: FLOOR_Y, z: WALL_Z }, { x: -X_END, y: TOP_Y, z: WALL_Z }),
      line({ x: X_END, y: FLOOR_Y, z: WALL_Z }, { x: X_END, y: TOP_Y, z: WALL_Z }),
      ...data.ticks.map((t) => wallLine(t.y)),
      wallLine(FLOOR_Y),
      line({ x: -X_END, y: FLOOR_Y, z: Z_END }, { x: X_END, y: FLOOR_Y, z: Z_END }),
      line({ x: X_END, y: FLOOR_Y, z: Z_END }, { x: X_END, y: FLOOR_Y, z: WALL_Z }),
      line({ x: -X_END, y: FLOOR_Y, z: Z_END }, { x: -X_END, y: FLOOR_Y, z: WALL_Z }),
    ],
    breakEvenD: wallLine(data.yZero),
    yAxisTicks: data.ticks.map((t) => {
      const p = project({ x: X_END + 0.06, y: t.y, z: WALL_Z });
      return { x: p.x, y: p.y + 4, text: t.text };
    }),
    axisLabels: [
      { x: -X_END, text: "0回" },
      { x: 0, text: "200回" },
      { x: X_END, text: "400回" },
    ].map((t) => {
      const p = project({ x: t.x, y: FLOOR_Y - 0.1, z: Z_END + 0.1 });
      return { x: p.x, y: p.y + 6, text: t.text };
    }),
    slices,
    ribs,
    endWallD: cutVisible ? curtainPath(cutTop, cutBase) : "",
    endEdgeD: cutVisible ? polylinePath(cutTop) : "",
    peakPath: peakTrack.length > 1 ? polylinePath(peakTrack) : "",
    peakLeaderD: `M${peakPoint.x.toFixed(1)} ${peakPoint.y.toFixed(1)}L${(labelX + 14).toFixed(1)} ${(labelY + 14).toFixed(1)}`,
    peakPoint: { x: peakPoint.x, y: peakPoint.y },
    peakLabelAnchor: { x: labelX, y: labelY },
    peakRoiPct: data.peakRoiPct,
  };
}

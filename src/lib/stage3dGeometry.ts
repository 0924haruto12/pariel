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

export const FLOOR_Y = -0.66;
export const RIB_STEPS: readonly number[] = [8, 16, 24, 32, 40];

export const DEFAULT_DESKTOP_CAMERA: Camera3D = {
  yaw: -0.46,
  pitch: 0.36,
  dist: 4.5,
  focal: 820,
  cx: 825,
  cy: 345,
};

export interface ManifoldSlice {
  rank: number;
  z: number;
  points: Vec3[];
}

export interface ManifoldData {
  seed: number;
  ms: number;
  yZero: number;
  peakRoiPct: number;
  slices: ManifoldSlice[];
  peak: Vec3[];
}

export interface RenderedSlice {
  rank: number;
  depth: number;
  curtainD: string;
  ridgeD: string;
  opacity: number;
  strokeWidth: number;
}

export interface ManifoldFrame {
  floorLines: string[];
  zeroPlaneD: string;
  zeroEdgeD: string;
  zeroLabel: { x: number; y: number; text: string };
  axisLabels: Array<{ x: number; y: number; text: string }>;
  slices: RenderedSlice[];
  ribs: Array<{ d: string; opacity: number }>;
  peakPath: string;
  peakDropD: string;
  peakPoint: { x: number; y: number };
  peakPlanePoint: { x: number; y: number };
  peakRoiPct: number;
}

/** Extract a 3D rank-stratified manifold of 28 slices + outlier peak from raw paths. */
export function extractManifold(
  paths: Float32Array,
  seed: number,
  ms: number,
): ManifoldData {
  const width = BETS + 1;
  const end = (rule: number) => paths[rule * width + BETS];
  const ranked = Array.from({ length: RULES }, (_, i) => i).sort(
    (a, b) => end(a) - end(b),
  );
  const peakRule = ranked[RULES - 1];

  let peakMax = 0;
  for (let t = 0; t <= BETS; t++) {
    peakMax = Math.max(peakMax, paths[peakRule * width + t]);
  }
  const yLow = Math.min(-20, end(ranked[8]) * 1.04);
  const yHigh = Math.max(20, peakMax * 1.1 + 10);
  const span = Math.max(1, yHigh - yLow);
  const normY = (v: number) => -0.62 + ((v - yLow) / span) * 1.4;
  const normX = (step: number) => -1.18 + (step / STEPS) * 2.36;
  const stepSize = BETS / STEPS;

  const slices: ManifoldSlice[] = [];
  for (let si = 0; si < SLICES; si++) {
    const rankIdx = Math.min(
      RULES - 2,
      Math.round((si / (SLICES - 1)) * (RULES - 2)),
    );
    const rule = ranked[rankIdx];
    const z = -0.92 + (si / (SLICES - 1)) * 1.84;
    const pts: Vec3[] = [];
    for (let st = 0; st <= STEPS; st++) {
      const t = Math.round(st * stepSize);
      pts.push({
        x: normX(st),
        y: normY(paths[rule * width + t]),
        z,
      });
    }
    slices.push({ rank: si / (SLICES - 1), z, points: pts });
  }

  const peak: Vec3[] = [];
  for (let st = 0; st <= STEPS; st++) {
    const t = Math.round(st * stepSize);
    peak.push({
      x: normX(st),
      y: normY(paths[peakRule * width + t]),
      z: 1.0,
    });
  }

  const peakRoiPct = Math.round(100 * (1 + end(peakRule) / BETS));
  return {
    seed,
    ms,
    yZero: normY(0),
    peakRoiPct,
    slices,
    peak,
  };
}

function interpolateVec3(a: Vec3, b: Vec3, frac: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    z: a.z + (b.z - a.z) * frac,
  };
}

function trimSeries(pts: Vec3[], sweep: number): Vec3[] {
  const scaled = Math.max(0.02, Math.min(1, sweep)) * STEPS;
  const whole = Math.min(STEPS, Math.floor(scaled));
  const frac = scaled - whole;
  const out = pts.slice(0, whole + 1);
  if (whole < STEPS && frac > 0) {
    out.push(interpolateVec3(pts[whole], pts[whole + 1], frac));
  }
  return out;
}

/** Project one animation frame of the 3D manifold into pure SVG path strings. */
export function renderManifoldFrame(
  data: ManifoldData,
  cam: Camera3D,
  sweep = 1,
): ManifoldFrame {
  const s = Math.max(0.02, Math.min(1, sweep));

  // Floor wireframe grid at y = FLOOR_Y
  const floorLines: string[] = [];
  for (let gx = -1.18; gx <= 1.19; gx += 0.59) {
    floorLines.push(
      polylinePath([
        projectPoint({ x: gx, y: FLOOR_Y, z: -1.0 }, cam),
        projectPoint({ x: gx, y: FLOOR_Y, z: 1.04 }, cam),
      ]),
    );
  }
  for (let gz = -0.92; gz <= 0.94; gz += 0.46) {
    floorLines.push(
      polylinePath([
        projectPoint({ x: -1.18, y: FLOOR_Y, z: gz }, cam),
        projectPoint({ x: 1.18, y: FLOOR_Y, z: gz }, cam),
      ]),
    );
  }

  // Translucent break-even plane (ROI = 100%)
  const zCorners = [
    projectPoint({ x: -1.18, y: data.yZero, z: -0.96 }, cam),
    projectPoint({ x: 1.18, y: data.yZero, z: -0.96 }, cam),
    projectPoint({ x: 1.18, y: data.yZero, z: 1.02 }, cam),
    projectPoint({ x: -1.18, y: data.yZero, z: 1.02 }, cam),
  ];
  const zeroPlaneD = polylinePath(zCorners, true);
  const zeroEdgeD = polylinePath([zCorners[2], zCorners[1]]);
  const zeroLblPt = projectPoint({ x: 1.24, y: data.yZero, z: 0.98 }, cam);

  const axisLabels = [
    { ...projectPoint({ x: -1.18, y: FLOOR_Y - 0.08, z: 1.12 }, cam), text: "t = 0" },
    { ...projectPoint({ x: 0, y: FLOOR_Y - 0.08, z: 1.12 }, cam), text: "200" },
    { ...projectPoint({ x: 1.18, y: FLOOR_Y - 0.08, z: 1.12 }, cam), text: "400" },
  ];

  // Back-to-front depth-sorted occlusion slices
  const slices: RenderedSlice[] = data.slices.map((sl) => {
    const trimmed = trimSeries(sl.points, s);
    const topPts = trimmed.map((p) => projectPoint(p, cam));
    const basePts = trimmed.map((p) =>
      projectPoint({ x: p.x, y: FLOOR_Y, z: p.z }, cam),
    );
    const midDepth =
      topPts.reduce((acc, p) => acc + p.depth, 0) / Math.max(1, topPts.length);
    return {
      rank: sl.rank,
      depth: midDepth,
      curtainD: curtainPath(topPts, basePts),
      ridgeD: polylinePath(topPts),
      opacity: 0.22 + 0.56 * sl.rank * sl.rank,
      strokeWidth: 0.75 + 0.55 * sl.rank,
    };
  });
  slices.sort((a, b) => b.depth - a.depth);

  // Cross-sectional z-ribs for topological depth
  const visibleLimit = s * STEPS;
  const ribs = RIB_STEPS.map((st) => {
    const active = visibleLimit >= st;
    if (!active) return { d: "", opacity: 0 };
    const pts: Point2D[] = data.slices.map((sl) =>
      projectPoint(sl.points[st], cam),
    );
    const fade = Math.min(1, (visibleLimit - st) / 3 + 0.35);
    return { d: polylinePath(pts), opacity: fade };
  });

  // Warm-amber peak outlier curve + vertical drop to 100% plane
  const peakTrimmed = trimSeries(data.peak, s);
  const peakPts = peakTrimmed.map((p) => projectPoint(p, cam));
  const lastVec = peakTrimmed[peakTrimmed.length - 1];
  const footVec: Vec3 = { x: lastVec.x, y: data.yZero, z: lastVec.z };
  const peakPoint = peakPts[peakPts.length - 1];
  const peakPlanePoint = projectPoint(footVec, cam);

  return {
    floorLines,
    zeroPlaneD,
    zeroEdgeD,
    zeroLabel: { x: zeroLblPt.x, y: zeroLblPt.y, text: "100%" },
    axisLabels,
    slices,
    ribs,
    peakPath: polylinePath(peakPts),
    peakDropD: polylinePath([peakPoint, peakPlanePoint]),
    peakPoint: { x: peakPoint.x, y: peakPoint.y },
    peakPlanePoint: { x: peakPlanePoint.x, y: peakPlanePoint.y },
    peakRoiPct: data.peakRoiPct,
  };
}

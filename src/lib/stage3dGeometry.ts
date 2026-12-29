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

export const FLOOR_Y = -0.58;
export const RIB_STEPS: readonly number[] = [8, 16, 24, 32, 40];

export const DEFAULT_DESKTOP_CAMERA: Camera3D = {
  yaw: -0.34,
  pitch: 0.28,
  dist: 4.35,
  focal: 820,
  cx: 830,
  cy: 350,
};

export const DEFAULT_MOBILE_CAMERA: Camera3D = {
  yaw: -0.32,
  pitch: 0.26,
  dist: 3.75,
  focal: 500,
  cx: 316,
  cy: 225,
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
  y80: number;
  y120: number;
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
  cageLines: string[];
  cornerTicks: Array<{ x: number; y: number }>;
  yAxisTicks: Array<{ x: number; y: number; text: string }>;
  floorLines: string[];
  zeroPlaneD: string;
  zeroEdgeD: string;
  zeroLabel: { x: number; y: number; text: string };
  axisLabels: Array<{ x: number; y: number; text: string }>;
  slices: RenderedSlice[];
  ribs: Array<{ d: string; opacity: number }>;
  peakPath: string;
  peakCurtainD: string;
  peakFloorD: string;
  peakDropD: string;
  peakLeaderD: string;
  peakPoint: { x: number; y: number };
  peakPlanePoint: { x: number; y: number };
  peakLabelAnchor: { x: number; y: number; align: "start" | "end" };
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
    y80: normY(-0.2 * BETS),
    y120: normY(0.2 * BETS),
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
  flipX = 960,
): ManifoldFrame {
  const s = Math.max(0.02, Math.min(1, sweep));
  const yTop = 0.84;

  // Back bounding cage wall (pillars + top crossbar + ROI elevation guides)
  const cageLines: string[] = [
    polylinePath([
      projectPoint({ x: -1.18, y: FLOOR_Y, z: -0.96 }, cam),
      projectPoint({ x: -1.18, y: yTop, z: -0.96 }, cam),
    ]),
    polylinePath([
      projectPoint({ x: 1.18, y: FLOOR_Y, z: -0.96 }, cam),
      projectPoint({ x: 1.18, y: yTop, z: -0.96 }, cam),
    ]),
    polylinePath([
      projectPoint({ x: -1.18, y: yTop, z: -0.96 }, cam),
      projectPoint({ x: 1.18, y: yTop, z: -0.96 }, cam),
    ]),
    polylinePath([
      projectPoint({ x: -1.18, y: data.y80, z: -0.96 }, cam),
      projectPoint({ x: 1.18, y: data.y80, z: -0.96 }, cam),
    ]),
    polylinePath([
      projectPoint({ x: -1.18, y: data.yZero, z: -0.96 }, cam),
      projectPoint({ x: 1.18, y: data.yZero, z: -0.96 }, cam),
    ]),
    polylinePath([
      projectPoint({ x: -1.18, y: data.y120, z: -0.96 }, cam),
      projectPoint({ x: 1.18, y: data.y120, z: -0.96 }, cam),
    ]),
  ];

  const cornerTicks: Array<{ x: number; y: number }> = [
    projectPoint({ x: -1.18, y: FLOOR_Y, z: -0.96 }, cam),
    projectPoint({ x: 1.18, y: FLOOR_Y, z: -0.96 }, cam),
    projectPoint({ x: 1.18, y: FLOOR_Y, z: 1.02 }, cam),
    projectPoint({ x: -1.18, y: FLOOR_Y, z: 1.02 }, cam),
  ].map((p) => ({ x: p.x, y: p.y }));

  const yAxisTicks = [
    { ...projectPoint({ x: -1.27, y: data.y80, z: -0.96 }, cam), text: "80%" },
    { ...projectPoint({ x: -1.27, y: data.yZero, z: -0.96 }, cam), text: "100%" },
    { ...projectPoint({ x: -1.27, y: data.y120, z: -0.96 }, cam), text: "120%" },
  ].map((p) => ({ x: p.x, y: p.y + 3, text: p.text }));

  // Floor wireframe grid at y = FLOOR_Y
  const floorLines: string[] = [];
  for (let gx = -1.18; gx <= 1.19; gx += 0.59) {
    floorLines.push(
      polylinePath([
        projectPoint({ x: gx, y: FLOOR_Y, z: -0.96 }, cam),
        projectPoint({ x: gx, y: FLOOR_Y, z: 1.02 }, cam),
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
    { ...projectPoint({ x: -1.18, y: FLOOR_Y - 0.08, z: 1.14 }, cam), text: "t = 0" },
    { ...projectPoint({ x: 0, y: FLOOR_Y - 0.08, z: 1.14 }, cam), text: "200" },
    { ...projectPoint({ x: 1.18, y: FLOOR_Y - 0.08, z: 1.14 }, cam), text: "400" },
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
      opacity: 0.24 + 0.64 * Math.pow(sl.rank, 1.5),
      strokeWidth: 0.7 + 0.65 * sl.rank,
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

  // Warm-amber peak outlier curve + curtain to 100% plane + floor shadow + leader callout
  const peakTrimmed = trimSeries(data.peak, s);
  const peakPts = peakTrimmed.map((p) => projectPoint(p, cam));
  const peakPlanePts = peakTrimmed.map((p) =>
    projectPoint({ x: p.x, y: data.yZero, z: p.z }, cam),
  );
  const peakFloorPts = peakTrimmed.map((p) =>
    projectPoint({ x: p.x, y: FLOOR_Y, z: p.z }, cam),
  );
  const peakPoint = peakPts[peakPts.length - 1];
  const peakPlanePoint = peakPlanePts[peakPlanePts.length - 1];

  const flipLeft = peakPoint.x > flipX;
  const dir = flipLeft ? -1 : 1;
  const elbowX = peakPoint.x + dir * 20;
  const elbowY = Math.max(48, peakPoint.y - 52);
  const endX = elbowX + dir * 22;
  const peakLeaderD = `M${peakPoint.x.toFixed(1)} ${peakPoint.y.toFixed(1)}L${elbowX.toFixed(1)} ${elbowY.toFixed(1)}L${endX.toFixed(1)} ${elbowY.toFixed(1)}`;

  return {
    cageLines,
    cornerTicks,
    yAxisTicks,
    floorLines,
    zeroPlaneD,
    zeroEdgeD,
    zeroLabel: { x: zeroLblPt.x, y: zeroLblPt.y, text: "100%" },
    axisLabels,
    slices,
    ribs,
    peakPath: polylinePath(peakPts),
    peakCurtainD: curtainPath(peakPts, peakPlanePts),
    peakFloorD: polylinePath(peakFloorPts),
    peakDropD: polylinePath([peakPoint, peakPlanePoint]),
    peakLeaderD,
    peakPoint: { x: peakPoint.x, y: peakPoint.y },
    peakPlanePoint: { x: peakPlanePoint.x, y: peakPlanePoint.y },
    peakLabelAnchor: {
      x: endX + dir * 6,
      y: elbowY + 4,
      align: flipLeft ? "end" : "start",
    },
    peakRoiPct: data.peakRoiPct,
  };
}

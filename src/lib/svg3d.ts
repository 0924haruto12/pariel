export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
  depth: number;
}

export interface Camera3D {
  yaw: number;
  pitch: number;
  dist: number;
  focal: number;
  cx: number;
  cy: number;
}

/** Right-handed perspective projection: rotate Y (yaw), then X (pitch). */
export function projectPoint(p: Vec3, cam: Camera3D): Point2D {
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);

  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y2 = p.y * cp - z1 * sp;
  const z2 = p.y * sp + z1 * cp;

  const denom = Math.max(0.6, cam.dist - z2);
  const scale = cam.focal / denom;
  return {
    x: cam.cx + x1 * scale,
    y: cam.cy - y2 * scale,
    depth: denom,
  };
}

/** Compact 1-decimal SVG polyline path. */
export function polylinePath(pts: Point2D[], close = false): string {
  if (pts.length === 0) return "";
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += `L${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
  }
  return close ? `${d}Z` : d;
}

/** Closed vertical curtain polygon for back-to-front hidden-line occlusion. */
export function curtainPath(topPts: Point2D[], basePts: Point2D[]): string {
  if (topPts.length === 0 || topPts.length !== basePts.length) return "";
  let d = `M${topPts[0].x.toFixed(1)} ${topPts[0].y.toFixed(1)}`;
  for (let i = 1; i < topPts.length; i++) {
    d += `L${topPts[i].x.toFixed(1)} ${topPts[i].y.toFixed(1)}`;
  }
  for (let i = basePts.length - 1; i >= 0; i--) {
    d += `L${basePts[i].x.toFixed(1)} ${basePts[i].y.toFixed(1)}`;
  }
  return `${d}Z`;
}

export interface OptimSurfaceFrame {
  baseLines: string[];
  uLines: Array<{ d: string; depth: number }>;
  vLines: Array<{ d: string; depth: number }>;
  descentPath: string;
  descentGlow: string;
  stepPoints: Array<{ x: number; y: number; visible: boolean }>;
  minimumPoint: { x: number; y: number };
  headPoint: { x: number; y: number };
  axisLabels: Array<{ x: number; y: number; text: string }>;
}

const OPTIM_GRID = 11;
const DESCENT_STEPS: ReadonlyArray<[number, number]> = [
  [-0.88, 0.72],
  [-0.64, 0.14],
  [-0.36, -0.05],
  [-0.17, 0.015],
  [-0.068, 0.008],
  [-0.022, 0.002],
  [0.0, 0.0],
];

function optimY(u: number, v: number): number {
  return -0.52 + 0.34 * u * u + 0.92 * v * v + 0.34 * u * v;
}

/** Build a 3D convex NLL wireframe bowl with animated Newton-LM descent path. */
export function buildOptimSurface3D(
  cam: Camera3D,
  progress = 1,
): OptimSurfaceFrame {
  const clamped = Math.max(0, Math.min(1, progress));
  const baseY = -0.62;
  const baseLines: string[] = [];
  for (let i = 0; i < OPTIM_GRID; i += 2) {
    const t = -1 + (2 * i) / (OPTIM_GRID - 1);
    const a = projectPoint({ x: t, y: baseY, z: -1 }, cam);
    const b = projectPoint({ x: t, y: baseY, z: 1 }, cam);
    const c = projectPoint({ x: -1, y: baseY, z: t }, cam);
    const d = projectPoint({ x: 1, y: baseY, z: t }, cam);
    baseLines.push(polylinePath([a, b]));
    baseLines.push(polylinePath([c, d]));
  }

  const grid: Point2D[][] = [];
  for (let ui = 0; ui < OPTIM_GRID; ui++) {
    const u = -1 + (2 * ui) / (OPTIM_GRID - 1);
    const row: Point2D[] = [];
    for (let vi = 0; vi < OPTIM_GRID; vi++) {
      const v = -1 + (2 * vi) / (OPTIM_GRID - 1);
      row.push(projectPoint({ x: u, y: optimY(u, v), z: v }, cam));
    }
    grid.push(row);
  }

  const uLines: Array<{ d: string; depth: number }> = [];
  const vLines: Array<{ d: string; depth: number }> = [];
  for (let ui = 0; ui < OPTIM_GRID; ui++) {
    const pts = grid[ui];
    const avgDepth = pts.reduce((s, p) => s + p.depth, 0) / pts.length;
    uLines.push({ d: polylinePath(pts), depth: avgDepth });
  }
  for (let vi = 0; vi < OPTIM_GRID; vi++) {
    const pts = grid.map((row) => row[vi]);
    const avgDepth = pts.reduce((s, p) => s + p.depth, 0) / pts.length;
    vLines.push({ d: polylinePath(pts), depth: avgDepth });
  }

  const fullPts = DESCENT_STEPS.map(([u, v]) =>
    projectPoint({ x: u, y: optimY(u, v) + 0.025, z: v }, cam),
  );
  const segCount = fullPts.length - 1;
  const scaled = clamped * segCount;
  const whole = Math.min(segCount, Math.floor(scaled));
  const frac = scaled - whole;

  const activePts: Point2D[] = fullPts.slice(0, whole + 1);
  if (whole < segCount && frac > 0) {
    const [u0, v0] = DESCENT_STEPS[whole];
    const [u1, v1] = DESCENT_STEPS[whole + 1];
    const u = u0 + (u1 - u0) * frac;
    const v = v0 + (v1 - v0) * frac;
    activePts.push(projectPoint({ x: u, y: optimY(u, v) + 0.025, z: v }, cam));
  }

  const descentPath = polylinePath(activePts);
  const stepPoints = fullPts.map((pt, i) => ({
    x: pt.x,
    y: pt.y,
    visible: i <= whole,
  }));
  const head = activePts[activePts.length - 1] ?? fullPts[0];
  const minPt = fullPts[fullPts.length - 1];

  const lblB0 = projectPoint({ x: 1.12, y: baseY, z: 0 }, cam);
  const lblB1 = projectPoint({ x: 0, y: baseY, z: 1.14 }, cam);
  const lblMin = projectPoint({ x: 0, y: optimY(0, 0) - 0.12, z: 0 }, cam);

  return {
    baseLines,
    uLines,
    vLines,
    descentPath,
    descentGlow: descentPath,
    stepPoints,
    minimumPoint: { x: minPt.x, y: minPt.y },
    headPoint: { x: head.x, y: head.y },
    axisLabels: [
      { x: lblB0.x, y: lblB0.y, text: "β₀" },
      { x: lblB1.x, y: lblB1.y, text: "β₁" },
      { x: lblMin.x, y: lblMin.y + 12, text: "∇L → 0" },
    ],
  };
}

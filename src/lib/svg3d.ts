import type { LogitSurface } from "./logitSurface";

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
  contours: string[];
  cageLines: string[];
  quads: Array<{ d: string; depth: number; shade: number }>;
  descentPath: string;
  shadowPath: string;
  stepPoints: Array<{ x: number; y: number; visible: boolean }>;
  headPoint: { x: number; y: number };
  axisLabels: Array<{ x: number; y: number; text: string }>;
}

const BASE_Y = -0.66;
const surfaceY = (height: number) => -0.5 + 1.15 * height;

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

const LIGHT_DIR = normalize3(-0.42, 0.84, 0.34);

/** 損失の面と、progress（0〜1）まで進んだニュートン法の経路を、1コマ分のSVGパスにする。 */
export function buildOptimSurface3D(
  surface: LogitSurface,
  cam: Camera3D,
  progress = 1,
): OptimSurfaceFrame {
  const project = (x: number, y: number, z: number) => projectPoint({ x, y, z }, cam);
  const n = surface.heights.length;
  const axis = Array.from({ length: n }, (_, i) => -1 + (2 * i) / (n - 1));

  const baseLines = axis
    .filter((_, i) => i % 2 === 0)
    .flatMap((t) => [
      polylinePath([project(t, BASE_Y, -1), project(t, BASE_Y, 1)]),
      polylinePath([project(-1, BASE_Y, t), project(1, BASE_Y, t)]),
    ]);
  const contours = surface.contours.map((ring) =>
    polylinePath(
      ring.map(([u, v]) => project(u, BASE_Y, v)),
      true,
    ),
  );
  const cageLines = [
    [0, 0],
    [n - 1, 0],
    [0, n - 1],
    [n - 1, n - 1],
  ].map(([ui, vi]) =>
    polylinePath([
      project(axis[ui], BASE_Y, axis[vi]),
      project(axis[ui], surfaceY(surface.heights[ui][vi]), axis[vi]),
    ]),
  );

  const world = surface.heights.map((row, ui) => row.map((h, vi) => ({ x: axis[ui], y: surfaceY(h), z: axis[vi] })));
  const grid = world.map((row) => row.map((p) => projectPoint(p, cam)));
  const cell = 2 / (n - 1);
  const quads: OptimSurfaceFrame["quads"] = [];
  for (let ui = 0; ui < n - 1; ui++) {
    for (let vi = 0; vi < n - 1; vi++) {
      const corners = [grid[ui][vi], grid[ui + 1][vi], grid[ui + 1][vi + 1], grid[ui][vi + 1]];
      const [y00, y10, y11, y01] = [
        world[ui][vi].y,
        world[ui + 1][vi].y,
        world[ui + 1][vi + 1].y,
        world[ui][vi + 1].y,
      ];
      const normal = normalize3(
        -(y10 + y11 - y00 - y01) / (2 * cell),
        1,
        -(y01 + y11 - y00 - y10) / (2 * cell),
      );
      const light = normal.x * LIGHT_DIR.x + normal.y * LIGHT_DIR.y + normal.z * LIGHT_DIR.z;
      quads.push({
        d: polylinePath(corners, true),
        depth: corners.reduce((sum, p) => sum + p.depth, 0) / 4,
        shade: Math.max(0.12, Math.min(1, light)),
      });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);

  // 反復ごとに同じ時間をかけて進める
  const last = surface.path.length - 1;
  const at = Math.max(0, Math.min(1, progress)) * last;
  const whole = Math.min(last, Math.floor(at));
  const walked = surface.path.slice(0, whole + 1);
  if (whole < last && at > whole) {
    const [a, b] = [surface.path[whole], surface.path[whole + 1]];
    walked.push([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * (at - whole)) as [number, number, number]);
  }
  const lift = 0.02;
  const top = walked.map(([u, v, h]) => project(u, surfaceY(h) + lift, v));
  const head = top[top.length - 1];

  const label = (x: number, z: number, text: string) => {
    const p = project(x, BASE_Y, z);
    return { x: p.x, y: p.y + 4, text };
  };

  return {
    baseLines,
    contours,
    cageLines,
    quads,
    descentPath: polylinePath(top),
    shadowPath: polylinePath(walked.map(([u, v]) => project(u, BASE_Y, v))),
    stepPoints: surface.stops.map((stop) => {
      const [u, v, h] = surface.path[stop];
      const p = project(u, surfaceY(h) + lift, v);
      return { x: p.x, y: p.y, visible: stop <= whole };
    }),
    headPoint: { x: head.x, y: head.y },
    axisLabels: [label(1.16, 0, "β₀"), label(0, 1.16, "β₁")],
  };
}

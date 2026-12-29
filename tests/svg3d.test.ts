import { describe, expect, it } from "vitest";
import { simulatePathsTs } from "../src/lib/quantFallback";
import {
  BETS,
  DEFAULT_DESKTOP_CAMERA,
  DEFAULT_MOBILE_CAMERA,
  extractManifold,
  FIRST_SEED,
  ODDS,
  renderManifoldFrame,
  ROI,
  RULES,
  SLICES,
} from "../src/lib/stage3dGeometry";
import { buildOptimSurface3D, projectPoint } from "../src/lib/svg3d";

describe("3D SVG perspective core", () => {
  it("orders nearer points with smaller depth and larger perspective scale", () => {
    const cam = { yaw: 0, pitch: 0, dist: 4, focal: 500, cx: 0, cy: 0 };
    const near = projectPoint({ x: 1, y: 0, z: 1 }, cam);
    const far = projectPoint({ x: 1, y: 0, z: -1 }, cam);
    expect(near.depth).toBeLessThan(far.depth);
    expect(near.x).toBeGreaterThan(far.x);
  });

  it("extracts 28 manifold slices and depth-sorts back-to-front with volumetric cage and peak curtain", () => {
    const paths = simulatePathsTs(RULES, BETS, ODDS, ROI, BigInt(FIRST_SEED));
    const data = extractManifold(paths, FIRST_SEED, 0.5);
    expect(data.slices).toHaveLength(SLICES);
    expect(data.peak).toHaveLength(41);

    const frameA = renderManifoldFrame(data, { ...DEFAULT_DESKTOP_CAMERA, yaw: -0.5 }, 1);
    const frameB = renderManifoldFrame(data, { ...DEFAULT_DESKTOP_CAMERA, yaw: 2.6 }, 1);
    const frameMob = renderManifoldFrame(data, DEFAULT_MOBILE_CAMERA, 1);

    for (const frame of [frameA, frameB, frameMob]) {
      expect(frame.slices).toHaveLength(SLICES);
      expect(frame.cageLines.length).toBeGreaterThan(0);
      expect(frame.yAxisTicks).toHaveLength(3);
      expect(frame.cornerTicks).toHaveLength(4);
      for (let i = 1; i < frame.slices.length; i++) {
        expect(frame.slices[i - 1].depth).toBeGreaterThanOrEqual(frame.slices[i].depth);
      }
      for (const path of [
        frame.peakPath,
        frame.peakCurtainD,
        frame.peakFloorD,
        frame.peakDropD,
        frame.peakLeaderD,
        frame.zeroPlaneD,
        ...frame.cageLines,
      ]) {
        expect(path).not.toContain("NaN");
        expect(path).not.toContain("Infinity");
      }
      expect(frame.slices.every((s) => !s.curtainD.includes("NaN") && !s.ridgeD.includes("NaN"))).toBe(true);
    }

    // Opposite viewing angles must invert front-to-back slice order.
    expect(frameA.slices[0].rank).not.toBe(frameB.slices[0].rank);
  });

  it("builds finite 3D convex optimization shaded mesh, contours, and descent shadow", () => {
    const cam = { yaw: -0.58, pitch: 0.48, dist: 3.9, focal: 520, cx: 280, cy: 170 };
    const start = buildOptimSurface3D(cam, 0);
    const end = buildOptimSurface3D(cam, 1);
    expect(start.uLines).toHaveLength(11);
    expect(start.vLines).toHaveLength(11);
    expect(end.quads).toHaveLength(100);
    expect(end.contours).toHaveLength(4);
    expect(end.cageLines).toHaveLength(3);
    expect(end.stepDrops).toHaveLength(7);

    for (let i = 1; i < end.quads.length; i++) {
      expect(end.quads[i - 1].depth).toBeGreaterThanOrEqual(end.quads[i].depth);
    }
    for (const q of end.quads) {
      expect(q.shade).toBeGreaterThanOrEqual(0);
      expect(q.shade).toBeLessThanOrEqual(1);
      expect(q.d).not.toContain("NaN");
    }
    for (const c of end.contours) {
      expect(c.endsWith("Z")).toBe(true);
      expect(c).not.toContain("NaN");
    }
    expect(end.descentShadowPath).not.toContain("NaN");
    expect(end.descentPath).not.toContain("NaN");
    expect(end.descentPath.length).toBeGreaterThan(start.descentPath.length);
    expect(end.stepPoints.every((p) => p.visible)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { simulatePathsTs } from "../src/lib/quantFallback";
import {
  BETS,
  DEFAULT_DESKTOP_CAMERA,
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

  it("extracts 28 manifold slices and depth-sorts back-to-front for opposing yaws", () => {
    const paths = simulatePathsTs(RULES, BETS, ODDS, ROI, BigInt(FIRST_SEED));
    const data = extractManifold(paths, FIRST_SEED, 0.5);
    expect(data.slices).toHaveLength(SLICES);
    expect(data.peak).toHaveLength(41);

    const frameA = renderManifoldFrame(data, { ...DEFAULT_DESKTOP_CAMERA, yaw: -0.5 }, 1);
    const frameB = renderManifoldFrame(data, { ...DEFAULT_DESKTOP_CAMERA, yaw: 2.6 }, 1);

    for (const frame of [frameA, frameB]) {
      expect(frame.slices).toHaveLength(SLICES);
      for (let i = 1; i < frame.slices.length; i++) {
        expect(frame.slices[i - 1].depth).toBeGreaterThanOrEqual(frame.slices[i].depth);
      }
      expect(frame.peakPath).not.toContain("NaN");
      expect(frame.zeroPlaneD).not.toContain("NaN");
      expect(frame.slices.every((s) => !s.curtainD.includes("NaN") && !s.ridgeD.includes("NaN"))).toBe(true);
    }

    // Opposite viewing angles must invert front-to-back slice order.
    expect(frameA.slices[0].rank).not.toBe(frameB.slices[0].rank);
  });

  it("builds finite 3D convex optimization surface paths", () => {
    const cam = { yaw: -0.58, pitch: 0.48, dist: 3.9, focal: 520, cx: 280, cy: 174 };
    const start = buildOptimSurface3D(cam, 0);
    const end = buildOptimSurface3D(cam, 1);
    expect(start.uLines).toHaveLength(11);
    expect(start.vLines).toHaveLength(11);
    expect(end.descentPath).not.toContain("NaN");
    expect(end.descentPath.length).toBeGreaterThan(start.descentPath.length);
    expect(end.stepPoints.every((p) => p.visible)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { buildLogitSurface } from "../src/lib/logitSurface";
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

const expectFinite = (paths: string[]) => {
  for (const d of paths) expect(d).not.toMatch(/NaN|Infinity/);
};

describe("3Dの投影", () => {
  it("手前の点ほど大きく写る", () => {
    const cam = { yaw: 0, pitch: 0, dist: 4, focal: 500, cx: 0, cy: 0 };
    const near = projectPoint({ x: 1, y: 0, z: 1 }, cam);
    const far = projectPoint({ x: 1, y: 0, z: -1 }, cam);
    expect(near.depth).toBeLessThan(far.depth);
    expect(near.x).toBeGreaterThan(far.x);
  });
});

describe("トップの3D図", () => {
  const paths = simulatePathsTs(RULES, BETS, ODDS, ROI, BigInt(FIRST_SEED));
  const data = extractManifold(paths, FIRST_SEED, 0);

  it("各時点で成績順に並び、金色の線は最後に面の頂上へ着く", () => {
    expect(data.slices).toHaveLength(SLICES);
    for (let i = 1; i < SLICES; i++) {
      data.slices[i].points.forEach((p, st) => {
        expect(p.y).toBeGreaterThanOrEqual(data.slices[i - 1].points[st].y);
      });
    }
    const summit = data.slices[SLICES - 1].points.at(-1)!;
    expect(data.peak.at(-1)).toEqual(summit);

    const ends = Array.from({ length: RULES }, (_, r) => paths[r * (BETS + 1) + BETS]);
    expect(data.peakRoiPct).toBe(Math.round(100 * (1 + Math.max(...ends) / BETS)));
  });

  it("目盛りの100%は、収支が0の高さと同じになる", () => {
    expect(data.ticks.find((t) => t.text === "100%")?.y).toBe(data.yZero);
    const above = data.peak.at(-1)!.y > data.yZero;
    expect(above).toBe(data.peakRoiPct > 100);
  });

  it("どの向きでも奥から順に描き、裏側へ回すと順番が逆になる", () => {
    const front = renderManifoldFrame(data, DEFAULT_DESKTOP_CAMERA);
    const back = renderManifoldFrame(data, { ...DEFAULT_DESKTOP_CAMERA, yaw: 2.6 });
    const partial = renderManifoldFrame(data, DEFAULT_MOBILE_CAMERA, 0.37);
    for (const frame of [front, back, partial]) {
      for (let i = 1; i < frame.slices.length; i++) {
        expect(frame.slices[i - 1].depth).toBeGreaterThanOrEqual(frame.slices[i].depth);
      }
      expectFinite([
        ...frame.cageLines,
        ...frame.slices.flatMap((s) => [s.curtainD, s.ridgeD, s.hotD]),
        ...frame.ribs.map((r) => r.d),
        frame.endWallD,
        frame.peakPath,
        frame.peakLeaderD,
      ]);
    }
    expect(front.slices[0].rank).toBe(1);
    expect(back.slices[0].rank).toBe(0);
    expect(front.endWallD).not.toBe("");
    expect(back.endWallD).toBe("");
  });
});

describe("ツール一覧の3D図", () => {
  const surface = buildLogitSurface();
  const cam = { yaw: -0.62, pitch: 0.46, dist: 4.6, focal: 520, cx: 280, cy: 172 };

  it("経路は、損失を下げながら勾配が0の点に着く", () => {
    expect(surface.gradient).toBeLessThan(1e-8);
    expect(surface.stops).toHaveLength(surface.iterations + 1);
    const heights = surface.stops.map((i) => surface.path[i][2]);
    for (let i = 1; i < heights.length; i++) {
      expect(heights[i]).toBeLessThanOrEqual(heights[i - 1]);
    }
    expect(surface.path.at(-1)).toEqual([0, 0, 0]);
    expect(Math.min(...surface.heights.flat())).toBeGreaterThanOrEqual(0);
  });

  it("面を奥から順に描き、経路は進み具合に応じて伸びる", () => {
    const start = buildOptimSurface3D(surface, cam, 0);
    const end = buildOptimSurface3D(surface, cam, 1);
    for (let i = 1; i < end.quads.length; i++) {
      expect(end.quads[i - 1].depth).toBeGreaterThanOrEqual(end.quads[i].depth);
    }
    expect(end.descentPath.length).toBeGreaterThan(start.descentPath.length);
    expect(end.stepPoints.every((p) => p.visible)).toBe(true);
    expectFinite([...end.quads.map((q) => q.d), ...end.contours, end.descentPath, end.shadowPath]);
  });
});

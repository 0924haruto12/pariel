import { describe, expect, it } from "vitest";
import { defaultFinishOrders, luckCurve, parityGaps } from "../src/lib/exhibits";
import { goldenValueCount } from "../src/lib/golden";
import { getDefaultRawInputs, runTool } from "../src/lib/tools";
import { portfolioCvarTool } from "../src/lib/tools/portfolioCvar";

describe("トップの図", () => {
  it("着順の表から求めた的中確率が、配分の計算で使う確率と一致する", () => {
    const { names, orders } = defaultFinishOrders();
    expect(orders).toHaveLength(8 * 7 * 6);
    expect(orders.reduce((sum, o) => sum + o.chance, 0)).toBeCloseTo(1, 12);
    const table = runTool(portfolioCvarTool, getDefaultRawInputs(portfolioCvarTool)).tables[0];
    names.forEach((name, i) => {
      const chance = orders.reduce((sum, o) => sum + (o.hits[i] ? o.chance : 0), 0);
      const row = table.rows.find((r) => r[0] === name);
      expect(chance, name).toBeCloseTo(row?.[2] as number, 10);
    });
  });

  it("照合の図は、照合した値をすべて含む", () => {
    expect(parityGaps()).toHaveLength(goldenValueCount());
  });

  it("100%を超える試行数は、1つ前では超えない境目になっている", () => {
    const { points, crossing } = luckCurve();
    expect(points[0].best).toBeCloseTo(0.8, 9);
    expect(crossing).toBeGreaterThan(1);
    const before = points.filter((p) => p.tried < crossing);
    const after = points.filter((p) => p.tried >= crossing);
    expect(Math.max(...before.map((p) => p.best))).toBeLessThanOrEqual(1);
    expect(Math.min(...after.map((p) => p.best))).toBeGreaterThan(1);
  });
});

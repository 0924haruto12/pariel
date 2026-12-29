import { describe, expect, it } from "vitest";
import { leakageDemo, simulateLeakage } from "../src/lib/demos/leakage";
import { getDefaultRawInputs, runTool } from "../src/lib/tools";

const setup = { jockeys: 120, days: 24, races: 12, runners: 12, spread: 0, seed: 1 };

describe("未来の情報が混ざるデモ", () => {
  it("実力差がなければ、前日までの集計は無作為と変わらず、漏れのある集計だけが良く見える", () => {
    for (const seed of [1, 2, 3]) {
      const rates = simulateLeakage({ ...setup, seed });
      expect(Math.abs(rates.prior - 1 / 12)).toBeLessThan(0.006);
      expect(rates.oracle).toBeCloseTo(1 / 12, 12);
      expect(rates.sameDay).toBeGreaterThan(0.12);
      expect(rates.all).toBeGreaterThan(0.12);
    }
  });

  it("実力差があれば、前日までの集計も無作為を上回り、本当の実力は超えない", () => {
    const rates = simulateLeakage({ ...setup, spread: 0.8 });
    expect(rates.prior).toBeGreaterThan(1 / 12 + 0.02);
    expect(rates.prior).toBeLessThan(rates.oracle);
    expect(rates.all).toBeGreaterThan(rates.prior);
  });

  it("同じシードなら同じ結果になる", () => {
    const run = () => runTool(leakageDemo, getDefaultRawInputs(leakageDemo)).summary;
    expect(run()).toBe(run());
  });
});

/** 技術ノート06の本文が前提にしている結果。 */
import { describe, expect, it } from "vitest";
import { fitBeta, logLoss, reliability, softmax } from "../src/lib/calibration";
import { calibrationDemo } from "../src/lib/demos/calibration";
import {
  beforeAfter,
  betaOnOwnData,
  distort,
  errorOfTruth,
  pairedRaces,
  pickedAfterRefit,
  pickedByValue,
  sameRanking,
  trueForecasts,
} from "../src/lib/experiments/calibration";
import { getDefaultRawInputs, runTool } from "../src/lib/tools";

describe("06 確率の評価と較正", () => {
  it("順位が同じなら的中率も同じで、損失は本当の確率のときに最も小さい", () => {
    const [exact, over, under] = sameRanking();
    expect(over.hit).toBe(exact.hit);
    expect(under.hit).toBe(exact.hit);
    expect(Math.abs(exact.claimed - exact.hit)).toBeLessThan(0.01);
    expect(over.claimed).toBeGreaterThan(over.hit + 0.1);
    for (const other of [over, under]) {
      expect(other.loss).toBeGreaterThan(exact.loss);
      expect(other.brier).toBeGreaterThan(exact.brier);
    }
  });

  it("差を広げた倍率の逆数で、元に戻る", () => {
    const { beta, loss, error, groups } = beforeAfter();
    expect(Math.abs(beta - 1 / 1.6)).toBeLessThan(0.03);
    expect(loss[0] - loss[1]).toBeGreaterThan(0.05);
    expect(loss[1] - loss[2]).toBeLessThan(0.001);
    expect(error[1]).toBeLessThan(error[0] / 5);
    // 高い組は予測しすぎ、低い組は予測が足りない
    expect(groups[9].before).toBeGreaterThan(groups[9].observed);
    expect(groups[0].before).toBeLessThan(groups[0].observed);
  });

  it("求めた倍率の前後では、損失が大きくなる", () => {
    const races = distort(trueForecasts(500, 7), 1.4);
    const beta = fitBeta(races);
    expect(logLoss(races, beta)).toBeLessThan(logLoss(races, beta + 0.01));
    expect(logLoss(races, beta)).toBeLessThan(logLoss(races, beta - 0.01));
  });

  it("組は頭数が同じで、全頭を1回ずつ含む", () => {
    const races = trueForecasts(100, 3);
    const bins = reliability(races, 7);
    expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(1200);
    expect(Math.max(...bins.map((b) => b.count)) - Math.min(...bins.map((b) => b.count))).toBeLessThanOrEqual(1);
    expect(softmax(races[0].score).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it("正しい予測でも、レースが少ないとECEは0にならない", () => {
    const rows = errorOfTruth();
    for (const row of rows) expect(Math.abs(row.measured / row.theory - 1)).toBeLessThan(0.2);
    expect(rows[0].measured).toBeGreaterThan(5 * rows[2].measured);
  });

  it("学習データで決めた倍率は1になる", () => {
    const rows = betaOnOwnData();
    for (const row of rows) {
      expect(row.onTrain).toBeCloseTo(1, 8);
      expect(row.onOther).toBeLessThan(1);
      expect(row.after).toBeLessThanOrEqual(row.before);
    }
    expect(rows[0].onOther).toBeLessThan(rows[3].onOther);
  });

  it("同じレースで比べると、必要なレース数が減る", () => {
    const rows = pairedRaces();
    const saved = rows.map((r) => r.needSeparate / r.needPaired);
    expect(saved[0]).toBeGreaterThan(100);
    expect(saved[0]).toBeGreaterThan(saved[1]);
    expect(saved[1]).toBeGreaterThan(saved[2]);
  });

  it("期待値で選ぶと、自分のモデルだけの予測は大きく外れる", () => {
    const [ownAll, own, , both] = pickedByValue();
    expect(ownAll.predicted).toBeCloseTo(ownAll.observed, 10);
    expect(own.observed).toBeLessThan(own.predicted / 2);
    expect(own.returned!).toBeLessThan(0.8);
    expect(Math.abs(both.predicted - both.observed)).toBeLessThan(0.01);
    expect(both.returned!).toBeGreaterThan(1);
  });

  it("自分のスコアの係数が大きいほど予測は高くなり、実際の回収率は下がる", () => {
    const rows = pickedAfterRefit();
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].share).toBeGreaterThan(rows[i - 1].share);
      expect(rows[i].claimed).toBeGreaterThan(rows[i - 1].claimed);
      expect(rows[i].returned).toBeLessThan(rows[i - 1].returned);
    }
    expect(rows[0].returned).toBeGreaterThan(rows[0].claimed);
    expect(rows[3].returned).toBeLessThan(rows[3].claimed);
  });

  it("デモは、どの入力の端でも計算できる", () => {
    const base = getDefaultRawInputs(calibrationDemo);
    const changes: Array<Record<string, string>> = [
      {},
      { times: "0.2" },
      { times: "4" },
      { races: "50", runners: "4", groups: "20" },
      { races: "5000", runners: "18" },
    ];
    for (const change of changes) {
      const result = runTool(calibrationDemo, { ...base, ...change });
      expect(result.facts).toHaveLength(6);
      for (const { value } of result.facts) expect(Number.isFinite(value)).toBe(true);
    }
  });
});

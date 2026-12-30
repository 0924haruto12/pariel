/** 技術ノート05の本文が前提にしている結果。 */
import { describe, expect, it } from "vitest";
import {
  binaryVersusConditional,
  farStart,
  lastStep,
  marketBlend,
  newtonTrace,
  newtonVersusGradient,
  overflowRows,
  raceConstantCurvature,
  standardErrors,
} from "../src/lib/experiments/logit";
import { withWasm } from "../src/lib/wasmAtBuild";

describe("05 条件付きロジット", () => {
  it("馬ごとに当てるモデルは、頭数が増えるほど勝率の合計が大きくなる", () => {
    const { bySize, binaryLoss, conditionalLoss, gapError } = binaryVersusConditional();
    const [small, middle, large] = bySize.map((r) => r.sum);
    expect(small).toBeLessThan(1);
    expect(middle).toBeGreaterThan(small);
    expect(large).toBeGreaterThan(1);
    // 合計が1になるように割っても、レース単位のモデルのほうが良い
    expect(binaryLoss - conditionalLoss).toBeGreaterThan(2 * gapError);
  });

  it("最大値を引けば、指数があふれる大きさでも同じ確率になる", () => {
    const rows = overflowRows();
    expect(rows.find((r) => r.top === 709)?.plain).toBeCloseTo(rows[0].shifted, 10);
    expect(rows.find((r) => r.top === 710)?.plain).toBeNaN();
    for (const row of rows) expect(row.shifted).toBeCloseTo(rows[0].shifted, 12);
  });

  it("全馬で同じ特徴量は、ヘッセ行列の成分が0になる", () => {
    const [a, b, constant] = raceConstantCurvature();
    expect(Math.min(a, b)).toBeGreaterThan(1);
    expect(Math.abs(constant)).toBeLessThan(1e-9);
  });

  it("解の近くでは、勾配の桁が反復ごとにおよそ2倍になる", () => {
    const digits = newtonTrace().map((r) => -Math.log10(r.gradient));
    expect(digits[4] / digits[3]).toBeGreaterThan(1.8);
    expect(digits[5]).toBeGreaterThan(13);
  });

  it("相関が強いと、勾配降下法だけ反復が増える", () => {
    const rows = newtonVersusGradient();
    expect(new Set(rows.map((r) => r.newton)).size).toBe(1);
    for (let i = 1; i < rows.length; i++) expect(rows[i].gradient).toBeGreaterThan(2 * rows[i - 1].gradient);
    const ratio = rows.slice(1).map((r) => r.gradient / r.condition);
    expect(Math.max(...ratio) / Math.min(...ratio)).toBeLessThan(1.2);
  });

  it("遠い初期値では、縮める処理がないと解けない", () => {
    const rows = farStart();
    expect(rows[0].plain).toBe(rows[0].guarded);
    expect(rows.filter((r) => r.start >= 2).every((r) => r.plain === null)).toBe(true);
    expect(rows.every((r) => r.guarded !== null && r.guarded <= 6)).toBe(true);
  });

  it("最後の1歩で減る損失は、倍精度の刻みより小さい", () => {
    const { gain, spacing } = lastStep();
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(spacing / 1000);
  });

  it("標準誤差の式は、実際のばらつきと合う", () => {
    const rows = withWasm(standardErrors);
    for (const row of rows) {
      expect(Math.abs(row.formula / row.actual - 1)).toBeLessThan(0.05);
      expect(Math.abs(row.coverage - 0.95)).toBeLessThan(0.02);
    }
    expect(rows[2].formula / rows[0].formula).toBeGreaterThan(2.5);
    expect(rows[2].other / rows[0].other).toBeLessThan(1.05);
  });

  it("市場の情報に自分のモデルを足すと、損失が下がり、係数は小さくなる", () => {
    const [own, market, both, truth] = marketBlend();
    expect(own.loss).toBeGreaterThan(market.loss);
    expect(market.loss).toBeGreaterThan(both.loss + 0.005);
    expect(both.loss).toBeGreaterThan(truth.loss);
    expect(both.own!).toBeLessThan(own.own! / 2);
  });
});

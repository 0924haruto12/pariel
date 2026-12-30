/** 技術ノートの本文が前提にしている結果を確かめる。計算を変えて本文と合わなくなったら、ここで失敗する。 */
import { describe, expect, it } from "vitest";
import { parityGaps } from "../src/lib/exhibits";
import { GOLDEN_CASES } from "../src/lib/golden";
import { compareGolden, relativeGap } from "../src/lib/goldenCheck";
import { bestOfNEvalTs } from "../src/lib/quantFallback";
import {
  PYTHON_ERFC,
  PYTHON_ROUND,
  bootstrapCoverage,
  devigExample,
  harvilleRows,
  kellyCheck,
  leakByHistory,
  leakHitRate,
  maxByCorrelation,
  missingFlagLeak,
  neededBets,
  peekingErrors,
  quantileNoise,
  scaleAndRound,
  sizingUnderError,
  soloVersusJoint,
  sprtOperating,
  summationErrors,
  tailErrors,
} from "../src/lib/noteExperiments";
import { withWasm } from "../src/lib/wasmAtBuild";

describe("01 時系列リーク", () => {
  it("当日を含めた的中率は、計算式とシミュレーションが合う", () => {
    for (const row of leakByHistory()) {
      expect(Math.abs(row.all - row.allTheory)).toBeLessThan(0.02);
      expect(Math.abs(row.sameDay - row.sameDayTheory)).toBeLessThan(0.02);
      expect(Math.abs(row.prior - 1 / 12)).toBeLessThan(0.015);
      expect(row.all).toBeGreaterThan(row.prior);
    }
  });

  it("自分の結果を含まなければ、的中率は頭数分の1になる", () => {
    // 出走が多いほど、1勝の影響は小さくなる
    expect(leakHitRate(200, 0.1, 12, 10)).toBeGreaterThan(leakHitRate(2000, 0.1, 12, 10));
    expect(leakHitRate(2000, 0.1, 12, 10)).toBeGreaterThan(1 / 12);
  });

  it("欠損の印は、完走した行だけで作ると結果を漏らす", () => {
    const [wrong, right] = missingFlagLeak();
    expect(wrong.gain).toBeGreaterThan(100 * right.gain);
    expect(wrong.winRate).toBeLessThan(right.winRate);
    expect(Math.abs(right.winRate - 1 / 12)).toBeLessThan(0.01);
  });
});

describe("02 数値照合", () => {
  it("601個の和の目安を超える誤差は、移植元で桁落ちする1個だけ", () => {
    const unit = 2 ** -53;
    const bound = (601 * unit) / (1 - 601 * unit);
    const over = () =>
      GOLDEN_CASES.flatMap((golden) => compareGolden(golden)).filter((c) => !(c.gap < bound)).map((c) => c.label);
    expect(withWasm(over)).toEqual(["見つけた値が偶然で出る確率"]);
    expect(over()).toEqual(["見つけた値が偶然で出る確率"]);
    expect(Math.max(...parityGaps())).toBeLessThan(2e-12);
  });

  it("桁落ちした1個は、移植元よりこのサイトの値のほうが正確", () => {
    // 同じ601点の和を40桁で計算した値（mpmath）
    const exact = 0.0006667621020522964;
    const golden = GOLDEN_CASES.filter((c) => c.tool === "best-of-n")[1];
    expect(golden.inputs).toMatchObject({ rules: "40", n: "900", odds: "4.5", nullRoi: "77.5", alike: "0", seen: "101" });
    expect(relativeGap(golden.facts["見つけた値が偶然で出る確率"], exact)).toBeGreaterThan(1.6e-12);
    expect(relativeGap(bestOfNEvalTs(40, 900, 4.5, 0.775, 0, 1.01)[1], exact)).toBeLessThan(5e-15);
  });

  it("区間に分けた和は、順に足した和より誤差が小さい", () => {
    const rows = summationErrors();
    for (const row of rows) expect(row.pairwise).toBeLessThan(row.loop);
    expect(rows[2].loop).toBeGreaterThan(1e-11);
    expect(rows[2].loop).toBeLessThan(1e-9);
  });

  it("裾の確率は、引き算では崩れ、連分数では崩れない", () => {
    const rows = tailErrors();
    expect(rows).toHaveLength(PYTHON_ERFC.length);
    for (const row of rows) expect(row.direct).toBeLessThan(1e-13);
    expect(rows[5].subtract).toBeGreaterThan(1e-6);
    expect(rows[6].subtract).toBeGreaterThan(0.5);
  });

  it("丸めの例は、1.005 だけが Python と一致する", () => {
    const same = PYTHON_ROUND.filter(([value, digits, python]) => scaleAndRound(value, digits) === python);
    expect(same.map(([value]) => value)).toEqual([1.005]);
  });

  it("引き直しのばらつきは、理論値に近い", () => {
    const rows = quantileNoise();
    for (const row of rows) expect(Math.abs(row.measured / row.theory - 1)).toBeLessThan(0.3);
    expect(rows[2].measured).toBeLessThan(rows[0].measured);
  });
});

describe("03 多重検定と逐次検定", () => {
  it("必要な点数は、オッズが高いほど増える", () => {
    const needed = neededBets().map((r) => r.needed);
    expect(needed).toEqual([...needed].sort((a, b) => a - b));
    expect(needed[2]).toBeGreaterThan(5000);
    expect(needed[2]).toBeLessThan(6500);
  });

  it("日の中の相関があると、1点ずつの引き直しだけが間違える", () => {
    const [none, , strong] = bootstrapCoverage();
    expect(Math.abs(none.ticket - 0.05)).toBeLessThan(0.02);
    expect(strong.ticket).toBeGreaterThan(0.1);
    expect(Math.abs(strong.day - 0.05)).toBeLessThan(0.02);
  });

  it("試した数が増えると最高値は上がり、条件が似ていると下がる", () => {
    const rows = maxByCorrelation();
    expect(rows[2].best0).toBeGreaterThan(rows[0].best0);
    for (const row of rows) {
      expect(row.exact).toBeLessThan(row.rough);
      expect(row.best0).toBeGreaterThan(row.best30);
      expect(row.best30).toBeGreaterThan(row.best60);
    }
  });

  it("途中で40回見ると誤りが増え、ボンフェローニ補正では厳しすぎる", () => {
    const rows = peekingErrors();
    expect(Math.abs(rows[0].fixed - 0.05)).toBeLessThan(0.015);
    expect(rows[5].fixed).toBeGreaterThan(0.2);
    expect(rows[5].bonferroni).toBeLessThan(0.03);
  });

  it("逐次検定の誤りは、設定した上限の近くに収まる", () => {
    const { rows, formula } = sprtOperating();
    expect(rows[0].go).toBeLessThan(0.06);
    expect(rows[2].stop).toBeLessThan(0.11);
    expect(Math.abs(rows[2].average / formula - 1)).toBeLessThan(0.15);
    // 中間の実力では、判定までが長くなる
    expect(rows[1].average).toBeGreaterThan(rows[2].average);
  });
});

describe("04 控除率の除去と資金配分", () => {
  it("控除率を除いた確率は、どの方法でも合計が1になる", () => {
    const { rows, total } = devigExample();
    expect(total).toBeGreaterThan(1);
    for (const key of ["plain", "power", "shin", "ratio"] as const) {
      expect(rows.reduce((sum, row) => sum + row[key], 0)).toBeCloseTo(1, 9);
    }
    const longest = rows[rows.length - 1];
    expect(longest.power).toBeLessThan(longest.plain);
    expect(longest.shin).toBeLessThan(longest.plain);
  });

  it("3着以内の確率の合計は3になる", () => {
    const rows = harvilleRows();
    expect(rows.reduce((sum, row) => sum + row.standard, 0)).toBeCloseTo(3, 9);
    expect(rows.reduce((sum, row) => sum + row.flat, 0)).toBeCloseTo(3, 9);
  });

  it("買い目ごとに計算して足すと賭けすぎになる", () => {
    const { rows: [solo, joint], states, orders } = soloVersusJoint();
    expect(states).toBeLessThan(orders);
    expect(solo.total).toBeGreaterThan(joint.total);
    expect(solo.growth).toBeLessThan(0);
    expect(joint.growth).toBeGreaterThan(0);
  });

  it("1点だけなら、式との差のほとんどは 1e-4 の2次の項で説明できる", () => {
    for (const { p, odds, formula, solver } of kellyCheck()) {
      const f = 2 * formula; // 半分にする前の配分
      const curvature = (p * (odds - 1) ** 2) / (1 + f * (odds - 1)) ** 2 + (1 - p) / (1 - f) ** 2;
      const expected = (1e-4 * f) / curvature / 2;
      expect(Math.abs(formula - solver - expected)).toBeLessThan(1e-7);
    }
  });

  it("勝率に誤差があると、最適な配分のままでは資金が減る", () => {
    const [full, , half, , quarter] = sizingUnderError();
    expect(full.growth).toBeLessThan(0);
    expect(half.growth).toBeGreaterThan(0);
    expect(quarter.growth).toBeGreaterThan(half.growth);
  });
});

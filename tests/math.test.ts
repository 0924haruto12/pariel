import { describe, expect, it } from "vitest";
import {
  atLeast,
  betaCdf,
  down100,
  kellyFraction,
  lgamma,
  logGrowth,
  splitEvenly,
} from "../src/lib/math";

describe("math", () => {
  it("rounds down to 100-yen units", () => {
    expect(down100(0)).toBe(0);
    expect(down100(99)).toBe(0);
    expect(down100(100)).toBe(100);
    expect(down100(2999.9)).toBe(2900);
  });

  it("computes kellyFraction and logGrowth", () => {
    expect(kellyFraction(0.22, 5.0)).toBeCloseTo(0.025, 12);
    expect(kellyFraction(0.2, 5.0)).toBe(0);
    expect(kellyFraction(0.15, 5.0)).toBe(0);
    expect(kellyFraction(0.5, 1.0)).toBe(0);
    expect(logGrowth(0.22, 5.0, 0.025)).toBeGreaterThan(0);
    expect(logGrowth(0.22, 5.0, 1.0)).toBe(-Infinity);
    expect(logGrowth(0.22, 5.0, 1.5)).toBe(-Infinity);
  });

  it("splits evenly in 100-yen units with exact tie-breaking", () => {
    expect(splitEvenly([5.4, 8.1, 12.0], 3000)).toEqual([1400, 900, 700]);
    expect(splitEvenly([5.4, 8.1, 12.0], 200)).toBeNull();
    expect(splitEvenly([2.0, 2.0], 500)).toEqual([300, 200]);
    expect(splitEvenly([], 1000)).toBeNull();
    expect(splitEvenly([1.1, 100.0], 300)).toEqual([200, 100]);
  });

  it("computes lgamma accurately", () => {
    expect(lgamma(1)).toBeCloseTo(0, 12);
    expect(lgamma(5)).toBeCloseTo(Math.log(24), 12);
    expect(lgamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12);
    // Reflection path (z < 0.5)
    expect(lgamma(0.25)).toBeCloseTo(Math.log(3.6256099082219083), 11);
  });

  it("computes betaCdf and binomial upper tail atLeast", () => {
    expect(betaCdf(0, 2, 3)).toBe(0);
    expect(betaCdf(1, 2, 3)).toBe(1);
    expect(betaCdf(0.5, 1, 1)).toBeCloseTo(0.5, 12);
    // Known Binomial(10, 0.5): P(X >= 5) = 638 / 1024
    expect(atLeast(5, 10, 0.5)).toBeCloseTo(638 / 1024, 12);
    expect(atLeast(0, 10, 0.5)).toBe(1);
    expect(atLeast(11, 10, 0.5)).toBe(0);
    expect(atLeast(10, 10, 0.5)).toBeCloseTo(1 / 1024, 12);
    expect(atLeast(10, 10, 1.0)).toBe(1);
    // Extreme tail
    expect(atLeast(40, 50, 0.2)).toBeLessThan(1e-18);
    // Large n
    expect(atLeast(5000, 10_000, 0.5)).toBeCloseTo(0.5039893221562023, 8);
  });
});

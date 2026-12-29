import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  bestOfNEvalTs,
  bootstrapRoiCiTs,
  devigCompareTs,
  fitConditionalLogitDemoTs,
  simulateLeakageTs,
  simulatePathsTs,
  solvePortfolioCvarTs,
  sprtEvalTs,
} from "../src/lib/quantFallback";
import {
  best_of_n_eval,
  bootstrap_roi_ci,
  devig_compare,
  fit_conditional_logit_demo,
  initSync,
  simulate_leakage,
  simulate_paths,
  solve_portfolio_cvar,
  sprt_eval,
} from "../src/wasm/pariel_core.js";

function expectCloseArray(actual: Float64Array, expected: Float64Array, tol = 1e-9) {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i++) {
    expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(tol);
  }
}

describe("Rust/WASM <-> TypeScript parity", () => {
  beforeAll(() => {
    const wasmBytes = readFileSync(
      resolve(process.cwd(), "src/wasm/pariel_core_bg.wasm"),
    );
    initSync({ module: wasmBytes });
  });

  it("matches devigCompare within 1e-12", () => {
    const odds = new Float64Array([2.5, 4.0, 6.5, 9.0, 14.0, 21.0, 33.0, 40.0]);
    expectCloseArray(devig_compare(odds), devigCompareTs(odds), 1e-12);

    const noVig = new Float64Array([2.0, 2.0]);
    expectCloseArray(devig_compare(noVig), devigCompareTs(noVig), 1e-12);
  });

  it("matches solvePortfolioCvar within 1e-9 (standard Kelly & CRRA)", () => {
    const p = new Float64Array([0.38, 0.21, 0.13, 0.09, 0.06, 0.05, 0.04, 0.04]);
    const kinds = new Uint32Array([0, 1, 2, 3, 5]);
    const h0 = new Uint32Array([1, 1, 0, 1, 0]);
    const h1 = new Uint32Array([0, 0, 1, 2, 1]);
    const h2 = new Uint32Array([0, 0, 0, 0, 2]);
    const odds = new Float64Array([4.6, 1.8, 6.8, 5.5, 13.0]);

    for (const eta of [1.0, 2.0, 3.0]) {
      for (const [db, dc] of [
        [1.0, 1.0],
        [0.85, 0.75],
      ]) {
        const wasmOut = solve_portfolio_cvar(
          p,
          kinds,
          h0,
          h1,
          h2,
          odds,
          100_000,
          0.05,
          0.1,
          eta,
          db,
          dc,
        );
        const tsOut = solvePortfolioCvarTs(
          p,
          kinds,
          h0,
          h1,
          h2,
          odds,
          100_000,
          0.05,
          0.1,
          eta,
          db,
          dc,
        );
        expectCloseArray(wasmOut, tsOut, 1e-9);
      }
    }
  });

  it("matches deterministic SplitMix64 bootstrapRoiCi bit-close", () => {
    const paid = new Float64Array([
      3150, 2310, 1240, 890, 720, 660, 540, 520, 480, 460, 410, 380,
    ]);
    expectCloseArray(
      bootstrap_roi_ci(200, paid, 10_000, 1n),
      bootstrapRoiCiTs(200, paid, 10_000, 1n),
      1e-12,
    );
  });

  it("matches bestOfNEval within 1e-12", () => {
    expectCloseArray(
      best_of_n_eval(200, 300, 8.0, 0.8, 0.3, 1.25),
      bestOfNEvalTs(200, 300, 8.0, 0.8, 0.3, 1.25),
      1e-12,
    );
    expectCloseArray(
      best_of_n_eval(50, 500, 4.5, 1.0, 0.0, 1.15),
      bestOfNEvalTs(50, 500, 4.5, 1.0, 0.0, 1.15),
      1e-12,
    );
  });

  it("matches sprtEval within 1e-12", () => {
    expectCloseArray(
      sprt_eval(200, 48, 5.2, 0.8, 1.1, 0.05, 0.1),
      sprtEvalTs(200, 48, 5.2, 0.8, 1.1, 0.05, 0.1),
      1e-12,
    );
    expectCloseArray(
      sprt_eval(150, 10, 5.0, 0.8, 1.1, 0.05, 0.1),
      sprtEvalTs(150, 10, 5.0, 0.8, 1.1, 0.05, 0.1),
      1e-12,
    );
  });

  it("matches simulate_paths and 6-horse wide/place portfolio parity", () => {
    expect(simulate_paths(40, 25, 8.0, 0.8, 24n)).toEqual(
      simulatePathsTs(40, 25, 8.0, 0.8, 24n),
    );

    const p6 = new Float64Array([0.3, 0.25, 0.15, 0.12, 0.1, 0.08]);
    const kinds = new Uint32Array([1, 2, 3]);
    const h0 = new Uint32Array([0, 0, 0]);
    const h1 = new Uint32Array([0, 1, 1]);
    const h2 = new Uint32Array([0, 0, 0]);
    const odds = new Float64Array([1.5, 3.0, 2.0]);
    expectCloseArray(
      solve_portfolio_cvar(p6, kinds, h0, h1, h2, odds, 100_000, 0.05, 0.1, 1.0, 1.0, 1.0),
      solvePortfolioCvarTs(p6, kinds, h0, h1, h2, odds, 100_000, 0.05, 0.1, 1.0, 1.0, 1.0),
      1e-9,
    );
  });

  it("matches fit_conditional_logit_demo within 1e-9", () => {
    expectCloseArray(
      fit_conditional_logit_demo(300, 12, 0.6, 1.1, -0.45, 0.75, 42n),
      fitConditionalLogitDemoTs(300, 12, 0.6, 1.1, -0.45, 0.75, 42n),
      1e-9,
    );
    expectCloseArray(
      fit_conditional_logit_demo(300, 12, 0.95, 1.1, -0.45, 0.75, 42n),
      fitConditionalLogitDemoTs(300, 12, 0.95, 1.1, -0.45, 0.75, 42n),
      1e-9,
    );
  });

  it("matches simulate_leakage within 1e-12", () => {
    expectCloseArray(
      simulate_leakage(120, 24, 12, 12, 0.0, 10.0, 200, 1n),
      simulateLeakageTs(120, 24, 12, 12, 0.0, 10.0, 200, 1n),
      1e-12,
    );
    expectCloseArray(
      simulate_leakage(120, 24, 12, 12, 0.8, 10.0, 200, 1n),
      simulateLeakageTs(120, 24, 12, 12, 0.8, 10.0, 200, 1n),
      1e-12,
    );
  });
});

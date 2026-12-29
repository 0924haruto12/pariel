import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GOLDEN_CASES, goldenValueCount } from "../src/lib/golden";
import { compareGolden, TOLERANCE } from "../src/lib/goldenCheck";
import { type QuantKernel, setQuantKernel, tsQuantKernel } from "../src/lib/quantEngine";
import { TOOLS } from "../src/lib/tools";
import * as wasm from "../src/wasm/pariel_core.js";

describe.each(["Rust / WASM", "TypeScript"] as const)(
  "移植元 (Python) との数値照合: %s",
  (engineName) => {
    let compared = 0;

    beforeAll(() => {
      if (engineName === "TypeScript") return setQuantKernel(tsQuantKernel);
      wasm.initSync({
        module: readFileSync(resolve(process.cwd(), "src/wasm/pariel_core_bg.wasm")),
      });
      const kernel: QuantKernel = {
        engineName,
        devigCompare: wasm.devig_compare,
        solvePortfolioCvar: wasm.solve_portfolio_cvar,
        bootstrapRoiCi: wasm.bootstrap_roi_ci,
        bestOfNEval: wasm.best_of_n_eval,
        sprtEval: wasm.sprt_eval,
        fitConditionalLogitDemo: wasm.fit_conditional_logit_demo,
        simulateLeakage: wasm.simulate_leakage,
      };
      setQuantKernel(kernel);
    });
    afterAll(() => setQuantKernel(tsQuantKernel));

    it.each(GOLDEN_CASES.map((c, i) => [`${i + 1}. ${c.tool}`, c] as const))(
      "%s",
      (_name, golden) => {
        for (const { label, gap } of compareGolden(golden)) {
          expect(gap, `${golden.tool} / ${label}`).toBeLessThanOrEqual(TOLERANCE);
          compared += 1;
        }
      },
    );

    it("全項目を比べている", () => {
      expect(compared).toBe(goldenValueCount());
      const goldenToolCount = TOOLS.filter((t) => goldenValueCount(t.slug) > 0).length;
      expect(new Set(GOLDEN_CASES.map((c) => c.tool)).size).toBe(goldenToolCount);
    });
  },
);

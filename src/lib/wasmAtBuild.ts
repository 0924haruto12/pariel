/**
 * ページを作るときに、本物の WASM で計算する。図と本文の数字がブラウザでの照合と食い違わないようにするため。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as wasm from "../wasm/pariel_core.js";
import { type QuantKernel, setQuantKernel, tsQuantKernel } from "./quantEngine";

let kernel: QuantKernel | undefined;

export function withWasm<T>(compute: () => T): T {
  if (!kernel) {
    wasm.initSync({ module: readFileSync(resolve(process.cwd(), "src/wasm/pariel_core_bg.wasm")) });
    kernel = {
      engineName: "Rust / WASM",
      devigCompare: wasm.devig_compare,
      solvePortfolioCvar: wasm.solve_portfolio_cvar,
      bootstrapRoiCi: wasm.bootstrap_roi_ci,
      bestOfNEval: wasm.best_of_n_eval,
      sprtEval: wasm.sprt_eval,
      fitConditionalLogitDemo: wasm.fit_conditional_logit_demo,
      simulateLeakage: wasm.simulate_leakage,
    };
  }
  setQuantKernel(kernel);
  try {
    return compute();
  } finally {
    setQuantKernel(tsQuantKernel);
  }
}

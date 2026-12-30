import { setQuantKernel } from "../lib/quantEngine";
import init, {
  best_of_n_eval,
  bootstrap_roi_ci,
  devig_compare,
  fit_conditional_logit_demo,
  simulate_leakage,
  simulate_paths,
  solve_portfolio_cvar,
  sprt_eval,
} from "../wasm/pariel_core.js";
import wasmUrl from "../wasm/pariel_core_bg.wasm?url";

/** 累積損益の経路。initWasmEngine() が成功した後に呼ぶ。 */
export const simulatePaths = simulate_paths;

let initPromise: Promise<boolean> | null = null;

export function initWasmEngine(): Promise<boolean> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      await init({ module_or_path: wasmUrl });
      setQuantKernel({
        engineName: "Rust / WASM",
        devigCompare: (odds) => devig_compare(odds),
        solvePortfolioCvar: (
          winProbs,
          ticketKinds,
          h0,
          h1,
          h2,
          ticketOdds,
          bank,
          maxRace,
          errScale,
          riskAversion,
          discountB,
          discountC,
        ) =>
          solve_portfolio_cvar(
            winProbs,
            ticketKinds,
            h0,
            h1,
            h2,
            ticketOdds,
            bank,
            maxRace,
            errScale,
            riskAversion,
            discountB,
            discountC,
          ),
        bootstrapRoiCi: (n, paid, draws, seed) =>
          bootstrap_roi_ci(n, paid, draws, seed),
        bestOfNEval: (rules, n, odds, nullRoi, alike, seen) =>
          best_of_n_eval(rules, n, odds, nullRoi, alike, seen),
        sprtEval: (n, hits, odds, badRoi, goodRoi, alpha, beta) =>
          sprt_eval(n, hits, odds, badRoi, goodRoi, alpha, beta),
        fitConditionalLogitDemo: (races, runners, corr, beta0, beta1, beta2, seed) =>
          fit_conditional_logit_demo(races, runners, corr, beta0, beta1, beta2, seed),
        simulateLeakage: (
          jockeys,
          days,
          races,
          runners,
          spread,
          priorWeight,
          repeats,
          seed,
        ) =>
          simulate_leakage(
            jockeys,
            days,
            races,
            runners,
            spread,
            priorWeight,
            repeats,
            seed,
          ),
      });
      return true;
    } catch (error) {
      console.warn("WebAssemblyを読み込めないため、TypeScript版で計算します。", error);
      return false;
    }
  })();
  return initPromise;
}

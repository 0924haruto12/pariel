import { setQuantKernel } from "../lib/quantEngine";
import init, {
  best_of_n_eval,
  bootstrap_roi_ci,
  devig_compare,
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
      });
      return true;
    } catch {
      return false;
    }
  })();
  return initPromise;
}

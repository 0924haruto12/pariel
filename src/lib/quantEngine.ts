import {
  bestOfNEvalTs,
  bootstrapRoiCiTs,
  devigCompareTs,
  fitConditionalLogitDemoTs,
  simulateLeakageTs,
  solvePortfolioCvarTs,
  sprtEvalTs,
} from "./quantFallback";
import { BadInputError } from "./types";

export interface QuantKernel {
  engineName: "Rust / WASM" | "TypeScript";
  devigCompare: (odds: Float64Array) => Float64Array;
  solvePortfolioCvar: (
    winProbs: Float64Array,
    ticketKinds: Uint32Array,
    h0: Uint32Array,
    h1: Uint32Array,
    h2: Uint32Array,
    ticketOdds: Float64Array,
    bank: number,
    maxRace: number,
    errScale: number,
    riskAversion: number,
    discountB: number,
    discountC: number,
  ) => Float64Array;
  bootstrapRoiCi: (
    n: number,
    paid: Float64Array,
    draws: number,
    seed: bigint,
  ) => Float64Array;
  bestOfNEval: (
    rules: number,
    n: number,
    odds: number,
    nullRoi: number,
    alike: number,
    seen: number,
  ) => Float64Array;
  sprtEval: (
    n: number,
    hits: number,
    odds: number,
    badRoi: number,
    goodRoi: number,
    alpha: number,
    beta: number,
  ) => Float64Array;
  fitConditionalLogitDemo: (
    races: number,
    runners: number,
    corr: number,
    beta0: number,
    beta1: number,
    beta2: number,
    seed: bigint,
  ) => Float64Array;
  simulateLeakage: (
    jockeys: number,
    days: number,
    races: number,
    runners: number,
    spread: number,
    priorWeight: number,
    repeats: number,
    seed: bigint,
  ) => Float64Array;
}

export const tsQuantKernel: QuantKernel = {
  engineName: "TypeScript",
  devigCompare: devigCompareTs,
  solvePortfolioCvar: solvePortfolioCvarTs,
  bootstrapRoiCi: bootstrapRoiCiTs,
  bestOfNEval: bestOfNEvalTs,
  sprtEval: sprtEvalTs,
  fitConditionalLogitDemo: fitConditionalLogitDemoTs,
  simulateLeakage: simulateLeakageTs,
};

let activeKernel: QuantKernel = tsQuantKernel;

export function getQuantKernel(): QuantKernel {
  return activeKernel;
}

/** どの計算も、範囲外の入力には空配列を返す。そのときは入力の見直しを求める。 */
export function requireResult(out: Float64Array): Float64Array {
  if (out.length === 0) {
    throw new BadInputError("入力の組み合わせが、計算できる範囲を超えています。値を見直してください。");
  }
  return out;
}

export function setQuantKernel(kernel: QuantKernel): void {
  activeKernel = kernel;
}

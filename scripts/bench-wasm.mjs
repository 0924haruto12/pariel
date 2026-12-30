/**
 * WASM版とTypeScript版の所要時間を比べる。技術ノート08の表は、この結果を書き写したもの。
 *   node scripts/bench-wasm.mjs
 */
import { readFileSync } from "node:fs";
import * as ts from "../src/lib/quantFallback.ts";
import * as wasm from "../src/wasm/pariel_core.js";

wasm.initSync({ module: readFileSync(new URL("../src/wasm/pariel_core_bg.wasm", import.meta.url)) });

const f64 = (...values) => Float64Array.from(values);
const u32 = (...values) => Uint32Array.from(values);
const field = Array.from({ length: 28 }, (_, i) => 1 / (i + 3));
const total = field.reduce((a, b) => a + b, 0);

const jobs = [
  ["損益の経路 400本×400回", "simulate_paths", "simulatePathsTs", [400, 400, 8, 0.8, 1n]],
  ["リークの実験 200回", "simulate_leakage", "simulateLeakageTs", [120, 24, 12, 12, 0, 10, 200, 1n]],
  ["ブートストラップ 8,000回", "bootstrap_roi_ci", "bootstrapRoiCiTs",
    [300, f64(520, 380, 1240, 460, 890, 2310, 410, 660, 3150, 540, 720, 480), 8000, 1n]],
  ["資金配分 28頭5点", "solve_portfolio_cvar", "solvePortfolioCvarTs",
    [f64(...field.map((v) => v / total)), u32(0, 2, 3, 5, 5), u32(0, 0, 0, 0, 0), u32(0, 1, 2, 1, 1), u32(0, 0, 0, 2, 3),
      f64(8, 20, 9, 30, 45), 1e5, 0.2, 0.2, 1, 1, 1]],
  ["条件付きロジット 300レース", "fit_conditional_logit_demo", "fitConditionalLogitDemoTs", [300, 12, 0.6, 1.1, -0.45, 0.75, 42n]],
  ["最高値の期待値", "best_of_n_eval", "bestOfNEvalTs", [400, 300, 8, 0.8, 0.3, 1.25]],
  ["控除率の除去 6頭", "devig_compare", "devigCompareTs", [f64(1.6, 4.4, 6.1, 18.5, 42, 90)]],
  ["逐次検定", "sprt_eval", "sprtEvalTs", [200, 48, 5.2, 0.8, 1.1, 0.05, 0.1]],
];

/** 十分に温めてから、9回測った中央値（ミリ秒）。1回の計測は、8ミリ秒以上になるまで繰り返す。 */
function measure(run) {
  let start = performance.now();
  for (let i = 0; i < 200 && performance.now() - start < 400; i++) run();
  let count = 0;
  start = performance.now();
  while (performance.now() - start < 8) {
    run();
    count += 1;
  }
  const samples = Array.from({ length: 9 }, () => {
    const from = performance.now();
    for (let i = 0; i < count; i++) run();
    return (performance.now() - from) / count;
  });
  return samples.sort((a, b) => a - b)[4];
}

console.log(`Node.js ${process.version} / ${process.arch}`);
for (const [label, inWasm, inTs, args] of jobs) {
  const a = measure(() => wasm[inWasm](...args));
  const b = measure(() => ts[inTs](...args));
  console.log(`${label}\tWASM ${a.toPrecision(3)} ms\tTypeScript ${b.toPrecision(3)} ms\t${(b / a).toFixed(2)}倍`);
}

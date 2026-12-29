import { GOLDEN_CASES } from "../lib/golden";
import { compareGolden, TOLERANCE } from "../lib/goldenCheck";
import { initWasmEngine } from "./wasmLoader";

const panel = document.querySelector<HTMLElement>("[data-golden-check]");
const summary = panel?.querySelector<HTMLElement>("[data-check-summary]");
const shift = panel?.querySelector<HTMLSelectElement>("[data-check-shift]");

function gapText(gap: number): string {
  return gap === 0 ? "0" : gap.toExponential(1);
}

function check(panel: HTMLElement, summary: HTMLElement, shift: number): void {
  const started = performance.now();
  const byTool = new Map<string, number[]>();
  for (const golden of GOLDEN_CASES) {
    const gaps = compareGolden(golden, shift).map((c) => c.gap);
    byTool.set(golden.tool, [...(byTool.get(golden.tool) ?? []), ...gaps]);
  }
  const elapsed = performance.now() - started;

  let total = 0;
  let failed = 0;
  for (const row of panel.querySelectorAll<HTMLElement>("[data-check-tool]")) {
    const gaps = byTool.get(row.dataset.checkTool ?? "") ?? [];
    const bad = gaps.filter((gap) => !(gap <= TOLERANCE)).length;
    total += gaps.length;
    failed += bad;
    const worst = row.querySelector<HTMLElement>("[data-check-gap]");
    const result = row.querySelector<HTMLElement>("[data-check-result]");
    if (worst) worst.textContent = gapText(Math.max(0, ...gaps));
    if (result) {
      result.textContent = bad === 0 ? "一致" : `${bad}個が不一致`;
      result.className = `align-left ${bad === 0 ? "val-pos" : "val-neg"}`;
    }
  }
  summary.textContent =
    failed === 0
      ? `${total}個すべて一致しました（${elapsed.toFixed(0)}ミリ秒）。`
      : `${total}個のうち${failed}個が、許容範囲を超えてずれています。`;
}

if (panel && summary && shift) {
  const ready = await initWasmEngine();
  if (ready) {
    const run = () => check(panel, summary, Number(shift.value));
    shift.addEventListener("change", run);
    run();
  } else {
    summary.textContent = "WebAssemblyを読み込めないため、照合できませんでした。";
  }
}

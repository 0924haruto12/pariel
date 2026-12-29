import { formatValue, tableToCsv } from "../lib/format";
import { relativeGap, TOLERANCE } from "../lib/goldenCheck";
import { getQuantKernel, setQuantKernel, tsQuantKernel } from "../lib/quantEngine";
import {
  buildQueryString,
  clearToolInputs,
  loadToolInputs,
  readQueryInputs,
  saveToolInputs,
} from "../lib/storage";
import { renderTableHtml } from "../lib/tableHtml";
import { getDefaultRawInputs, getDemoBySlug, runTool } from "../lib/tools";
import { BadInputError, type DemoDef, type RawInputs, type ToolResult, type ValueKind } from "../lib/types";
import { renderChartHtml } from "./chart";
import { initWasmEngine } from "./wasmLoader";

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderResultHtml(result: ToolResult, engineBadge = ""): string {
  const factsHtml =
    result.facts.length > 0
      ? `<div class="kpi-grid">${result.facts
          .map((f) => {
            const toneClass = f.tone ? ` tone-${f.tone}` : "";
            const val = formatValue(f.value, f.kind);
            const suffix = f.unit && val !== "—" ? `<span class="kpi-unit">${esc(f.unit)}</span>` : "";
            const note = f.note ? `<p class="kpi-note">${esc(f.note)}</p>` : "";
            return `<div class="kpi-card${toneClass}"><span class="kpi-label">${esc(f.label)}</span><div class="kpi-value">${esc(val)}${suffix}</div>${note}</div>`;
          })
          .join("")}</div>`
      : "";

  const chartsHtml = result.charts.map(renderChartHtml).join("");

  const tablesHtml = result.tables.map((tbl, idx) => renderTableHtml(tbl, idx)).join("");

  const notesHtml =
    result.notes.length > 0
      ? `<ul class="result-notes">${result.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`
      : "";

  const badgeHtml = engineBadge
    ? `<span class="engine-badge">${esc(engineBadge)}</span>`
    : "";

  return `<div class="summary-banner"><div class="summary-head"><span class="summary-tag">結果</span>${badgeHtml}</div><p class="summary-text">${esc(result.summary)}</p></div>${factsHtml}${chartsHtml}${tablesHtml}${notesHtml}`;
}

function readFormValues(form: HTMLFormElement, tool: DemoDef): RawInputs {
  const values: RawInputs = {};
  for (const spec of tool.inputs) {
    const field = form.elements.namedItem(spec.name);
    if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement ||
      field instanceof HTMLSelectElement
    ) {
      values[spec.name] = field.value;
    }
  }
  return values;
}

function applyFormValues(form: HTMLFormElement, tool: DemoDef, values: RawInputs): void {
  for (const spec of tool.inputs) {
    const field = form.elements.namedItem(spec.name);
    if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement ||
      field instanceof HTMLSelectElement
    ) {
      field.value = values[spec.name] ?? spec.default;
    }
  }
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function maxResultGap(a: ToolResult, b: ToolResult): { maxGap: number; count: number } {
  let maxGap = 0;
  let count = 0;
  a.facts.forEach((f, i) => {
    const bf = b.facts[i];
    if (typeof f.value === "number" && typeof bf?.value === "number") {
      const gap = relativeGap(f.value, bf.value);
      if (gap > maxGap) maxGap = gap;
      count += 1;
    }
  });
  a.tables.forEach((tbl, ti) => {
    const bt = b.tables[ti];
    if (!bt) return;
    tbl.rows.forEach((row, ri) => {
      const brow = bt.rows[ri];
      if (!brow) return;
      row.forEach((cell, ci) => {
        const bcell = brow[ci];
        if (typeof cell === "number" && typeof bcell === "number") {
          const gap = relativeGap(cell, bcell);
          if (gap > maxGap) maxGap = gap;
          count += 1;
        }
      });
    });
  });
  return { maxGap, count };
}

function hydrateWorkspace(root: HTMLElement): void {
  const slug = root.dataset.tool ?? "";
  const tool = getDemoBySlug(slug);
  if (!tool) return;

  const form = root.querySelector<HTMLFormElement>("[data-tool-form]");
  const output = root.querySelector<HTMLElement>("[data-tool-output]");
  const errorBox = root.querySelector<HTMLElement>("[data-tool-error]");
  const benchBox = root.querySelector<HTMLElement>("[data-tool-bench]");
  const benchBtn = root.querySelector<HTMLButtonElement>("[data-action='benchmark']");
  const copyBtn = root.querySelector<HTMLButtonElement>("[data-action='copy-url']");
  const exportJsonBtn = root.querySelector<HTMLButtonElement>("[data-action='export-json']");
  const resetBtn = root.querySelector<HTMLButtonElement>("[data-action='reset']");
  const toast = root.querySelector<HTMLElement>("[data-tool-toast]");

  if (!form || !output || !errorBox) return;

  const defaults = getDefaultRawInputs(tool);
  const saved = loadToolInputs(tool.slug);
  const fromQuery = readQueryInputs(tool.inputs, window.location.search);
  // 共有URLは初期値と同じ項目を省くので、端末に残る前回の入力とは混ぜない。
  const shared = Object.keys(fromQuery).length > 0;
  const initial: RawInputs = { ...defaults, ...(shared ? fromQuery : saved) };
  applyFormValues(form, tool, initial);

  let lastResult: ToolResult | null = null;
  let toastTimer = 0;

  const showToast = (msg: string) => {
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 2400);
  };

  const currentShareUrl = (values: RawInputs): string => {
    const qs = buildQueryString(tool.inputs, values);
    const base = `${window.location.origin}${window.location.pathname}`;
    return qs ? `${base}?${qs}` : base;
  };

  const updateUrl = (qs: string) => {
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  };

  const compute = (persist: boolean) => {
    const values = readFormValues(form, tool);
    if (persist) {
      saveToolInputs(tool.slug, values);
      updateUrl(buildQueryString(tool.inputs, values));
    }

    try {
      const t0 = performance.now();
      const result = runTool(tool, values);
      const elapsed = performance.now() - t0;
      const badge = tool.usesWasm
        ? `${getQuantKernel().engineName} · ${elapsed < 0.1 ? "<0.1" : elapsed.toFixed(1)} ms`
        : "";
      lastResult = result;
      errorBox.hidden = true;
      errorBox.textContent = "";
      output.innerHTML = renderResultHtml(result, badge);
      output.classList.remove("is-stale");
    } catch (err) {
      const message =
        err instanceof BadInputError
          ? err.message
          : "入力値を確認してください。";
      errorBox.textContent = message;
      errorBox.hidden = false;
      output.classList.add("is-stale");
    }
  };

  // Keep SSR markup for default WASM views to avoid flashing a TypeScript badge before WASM loads.
  const hasOverride =
    Object.keys(fromQuery).length > 0 || Object.keys(saved).length > 0;
  if (!tool.usesWasm || hasOverride) {
    compute(false);
  } else {
    try {
      lastResult = runTool(tool, readFormValues(form, tool));
    } catch {
      // Leave SSR output intact; WASM init callback will re-run compute.
    }
  }
  if (tool.usesWasm) {
    void initWasmEngine().then(() => {
      compute(false);
    });
  }

  let debounceTimer = 0;
  const hideBench = () => {
    if (benchBox) {
      benchBox.hidden = true;
      benchBox.innerHTML = "";
    }
  };
  form.addEventListener("input", () => {
    hideBench();
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => compute(true), 120);
  });
  form.addEventListener("change", () => {
    hideBench();
    window.clearTimeout(debounceTimer);
    compute(true);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    window.clearTimeout(debounceTimer);
    compute(true);
  });

  benchBtn?.addEventListener("click", async () => {
    if (!benchBox || !tool.usesWasm) return;
    benchBtn.disabled = true;
    benchBox.hidden = false;
    benchBox.innerHTML = `<p class="bench-loading">Rust / WASM と TypeScript ミラーを計測中…</p>`;
    try {
      const ready = await initWasmEngine();
      if (!ready) {
        benchBox.innerHTML = `<p class="bench-loading is-fail">WebAssembly を読み込めないため、比較計測を実行できませんでした。</p>`;
        return;
      }
      const values = readFormValues(form, tool);
      const wasmKernel = getQuantKernel();
      let wasmRes: ToolResult;
      let tsRes: ToolResult;
      let wasmMs = 0;
      let tsMs = 0;
      let batch = 5;
      try {
        setQuantKernel(wasmKernel);
        const p0 = performance.now();
        wasmRes = runTool(tool, values);
        const probeMs = Math.max(performance.now() - p0, 0.05);
        batch = Math.max(5, Math.min(300, Math.round(30 / probeMs)));

        const w0 = performance.now();
        for (let i = 0; i < batch; i++) runTool(tool, values);
        wasmMs = (performance.now() - w0) / batch;

        setQuantKernel(tsQuantKernel);
        tsRes = runTool(tool, values);
        const t0 = performance.now();
        for (let i = 0; i < batch; i++) runTool(tool, values);
        tsMs = (performance.now() - t0) / batch;
      } finally {
        setQuantKernel(wasmKernel);
      }

      const { maxGap, count } = maxResultGap(wasmRes, tsRes);
      const pass = maxGap <= TOLERANCE;
      const speedup = tsMs / Math.max(wasmMs, 1e-6);
      const fmtMs = (v: number) => (v < 0.01 ? "<0.01 ms" : `${v.toFixed(v < 1 ? 2 : 1)} ms`);
      const fmtGap = maxGap === 0 ? "0" : maxGap.toExponential(2);
      const maxBar = Math.max(wasmMs, tsMs, 0.001);
      const wasmPct = Math.max(3, (wasmMs / maxBar) * 100);
      const tsPct = Math.max(3, (tsMs / maxBar) * 100);
      benchBox.innerHTML = `
        <div class="bench-head">
          <span class="summary-tag">LIVE BENCHMARK &amp; PARITY</span>
          <span class="engine-badge${pass ? "" : " is-fail"}">${pass ? "PASS ≤ 1e-9" : "DIFF"}</span>
        </div>
        <dl class="bench-grid">
          <div><dt>Rust / WASM</dt><dd>${esc(fmtMs(wasmMs))}</dd></div>
          <div><dt>TypeScript</dt><dd>${esc(fmtMs(tsMs))}</dd></div>
          <div><dt>速度比 (TS/WASM)</dt><dd>${esc(speedup.toFixed(2))}×</dd></div>
          <div><dt>最大相対誤差 Δ (${count}値)</dt><dd>${esc(fmtGap)}</dd></div>
          <div><dt>バッチ回数</dt><dd>${batch} × 2</dd></div>
        </dl>
        <div class="bench-bars" aria-hidden="true">
          <div class="bench-bar-row">
            <span>WASM</span>
            <div class="bench-bar-track"><i class="is-wasm" style="width:${wasmPct.toFixed(1)}%"></i></div>
            <code>${esc(fmtMs(wasmMs))}</code>
          </div>
          <div class="bench-bar-row">
            <span>TypeScript</span>
            <div class="bench-bar-track"><i class="is-ts" style="width:${tsPct.toFixed(1)}%"></i></div>
            <code>${esc(fmtMs(tsMs))}</code>
          </div>
        </div>`;
    } catch (err) {
      const msg =
        err instanceof BadInputError ? err.message : "計測対象の入力値を確認してください。";
      benchBox.innerHTML = `<p class="bench-loading is-fail">${esc(msg)}</p>`;
    } finally {
      benchBtn.disabled = false;
    }
  });

  output.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>(".btn-csv");
    if (!btn || !lastResult) return;
    const idx = Number(btn.dataset.tableIndex ?? "0");
    const tbl = lastResult.tables[idx];
    if (!tbl) return;
    downloadFile(
      `pariel-${tool.slug}.csv`,
      tableToCsv(tbl),
      "text/csv;charset=utf-8;",
    );
    showToast("CSVを保存しました");
  });

  // Zero-dependency crosshair coordinate inspector for SVG line charts
  interface InspectData {
    xLabels: string[];
    xs: number[];
    series: Array<{ name: string; values: Array<number | null> }>;
    kind: ValueKind;
    w: number;
    h: number;
    padLeft: number;
    padRight: number;
    padTop: number;
    padBottom: number;
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
  }
  const inspectCache = new WeakMap<HTMLElement, InspectData>();
  const clearCursor = (card: HTMLElement) => {
    const cursor = card.querySelector<SVGGElement>("[data-cursor]");
    const readout = card.querySelector<HTMLElement>("[data-chart-readout]");
    if (cursor) cursor.setAttribute("hidden", "");
    if (readout) readout.textContent = "";
  };
  output.addEventListener("pointermove", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const svg = target.closest<SVGSVGElement>("svg.line-svg");
    const card = svg?.closest<HTMLElement>(".chart-card[data-line-inspect]");
    if (!svg || !card) return;
    let info = inspectCache.get(card);
    if (!info) {
      try {
        info = JSON.parse(card.dataset.lineInspect ?? "") as InspectData;
        inspectCache.set(card, info);
      } catch {
        return;
      }
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * info.w;
    const plotW = info.w - info.padLeft - info.padRight;
    if (plotW <= 0 || info.xs.length === 0) return;
    const rawX = info.xMin + ((svgX - info.padLeft) / plotW) * (info.xMax - info.xMin);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < info.xs.length; i++) {
      const dist = Math.abs(info.xs[i] - rawX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const px = info.padLeft + ((info.xs[bestIdx] - info.xMin) / (info.xMax - info.xMin || 1)) * plotW;
    const firstVal = info.series[0]?.values[bestIdx];
    const cursor = svg.querySelector<SVGGElement>("[data-cursor]");
    const line = cursor?.querySelector<SVGLineElement>("line.svg-cursor-line");
    const dot = cursor?.querySelector<SVGCircleElement>("circle.svg-cursor-dot");
    if (cursor && line) {
      cursor.removeAttribute("hidden");
      line.setAttribute("x1", px.toFixed(1));
      line.setAttribute("x2", px.toFixed(1));
      if (dot && typeof firstVal === "number" && Number.isFinite(firstVal)) {
        const py =
          info.padTop +
          ((info.yMax - firstVal) / (info.yMax - info.yMin || 1)) *
            (info.h - info.padTop - info.padBottom);
        dot.setAttribute("cx", px.toFixed(1));
        dot.setAttribute("cy", py.toFixed(1));
        dot.removeAttribute("hidden");
      } else if (dot) {
        dot.setAttribute("hidden", "");
      }
    }
    const readout = card.querySelector<HTMLElement>("[data-chart-readout]");
    if (readout) {
      const parts = info.series
        .map((s) => {
          const v = s.values[bestIdx];
          return typeof v === "number" && Number.isFinite(v)
            ? `${s.name} ${formatValue(v, info.kind)}`
            : null;
        })
        .filter((p): p is string => p !== null);
      readout.textContent = `${info.xLabels[bestIdx]} · ${parts.join(" / ")}`;
    }
  });
  output.addEventListener(
    "pointerleave",
    (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(".chart-card[data-line-inspect]")) {
        clearCursor(target);
      }
    },
    true,
  );
  output.addEventListener("pointerout", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const card = target.closest<HTMLElement>(".chart-card[data-line-inspect]");
    if (!card) return;
    const related = e.relatedTarget;
    if (!(related instanceof Node) || !card.contains(related)) {
      clearCursor(card);
    }
  });

  copyBtn?.addEventListener("click", async () => {
    const values = readFormValues(form, tool);
    const shareUrl = currentShareUrl(values);
    updateUrl(buildQueryString(tool.inputs, values));
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("結果URLをコピーしました");
    } catch {
      window.prompt("このURLをコピーしてください", shareUrl);
    }
  });

  exportJsonBtn?.addEventListener("click", () => {
    if (!lastResult) return;
    const values = readFormValues(form, tool);
    const payload = JSON.stringify(
      {
        tool: tool.slug,
        engine: tool.usesWasm ? getQuantKernel().engineName : "TypeScript",
        inputs: values,
        result: lastResult,
      },
      null,
      2,
    );
    downloadFile(
      `pariel-${tool.slug}.json`,
      payload,
      "application/json;charset=utf-8;",
    );
    showToast("JSONを保存しました");
  });

  resetBtn?.addEventListener("click", () => {
    hideBench();
    clearToolInputs(tool.slug);
    applyFormValues(form, tool, defaults);
    updateUrl("");
    compute(false);
    showToast("初期値に戻しました");
  });
}

document.querySelectorAll<HTMLElement>(".tool-workspace[data-tool]").forEach(hydrateWorkspace);

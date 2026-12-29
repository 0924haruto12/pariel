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
import { getDefaultRawInputs, getDemoBySlug, runTool } from "../lib/tools";
import { BadInputError, type DemoDef, type RawInputs, type ToolResult } from "../lib/types";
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
            return `<div class="kpi-card${toneClass}" data-spotlight><span class="kpi-label">${esc(f.label)}</span><div class="kpi-value">${esc(val)}${suffix}</div>${note}</div>`;
          })
          .join("")}</div>`
      : "";

  const chartsHtml = result.charts.map(renderChartHtml).join("");

  const tablesHtml = result.tables
    .map((tbl, idx) => {
      const titleHtml = tbl.title
        ? `<h3 class="card-heading">${esc(tbl.title)}</h3>`
        : `<h3 class="card-heading">計算結果の内訳</h3>`;
      const ths = tbl.head
        .map((h) => {
          const align = h.kind === "s" ? "left" : "right";
          return `<th class="align-${align}">${esc(h.label)}</th>`;
        })
        .join("");
      const trs = tbl.rows
        .map((row) => {
          const tds = row
            .map((cell, ci) => {
              const kind = tbl.head[ci]?.kind ?? "s";
              const align = kind === "s" ? "left" : "right";
              const val = formatValue(cell, kind);
              const isAlert = kind === "s" && val === "トリガミ";
              const isNeg =
                kind === "d" && typeof cell === "number" && cell < 0;
              const isPos =
                kind === "d" && typeof cell === "number" && cell > 0;
              const cls = [
                `align-${align}`,
                isAlert ? "badge-cell" : "",
                isNeg ? "val-neg" : "",
                isPos ? "val-pos" : "",
              ]
                .filter(Boolean)
                .join(" ");
              const inner = isAlert
                ? `<span class="status-badge is-bad">${esc(val)}</span>`
                : esc(val);
              return `<td class="${cls}">${inner}</td>`;
            })
            .join("");
          return `<tr>${tds}</tr>`;
        })
        .join("");
      const noteHtml = tbl.note ? `<p class="table-note">${esc(tbl.note)}</p>` : "";
      return `<section class="table-card"><div class="table-card-head">${titleHtml}<button type="button" class="btn-ghost btn-csv" data-table-index="${idx}">CSV保存</button></div><div class="table-scroll"><table class="data-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>${noteHtml}</section>`;
    })
    .join("");

  const notesHtml =
    result.notes.length > 0
      ? `<ul class="result-notes">${result.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`
      : "";

  const badgeHtml = engineBadge
    ? `<span class="engine-badge"><i class="live-dot" aria-hidden="true"></i>${esc(engineBadge)}</span>`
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

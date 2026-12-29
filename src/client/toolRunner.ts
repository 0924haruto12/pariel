import { formatValue, tableToCsv } from "../lib/format";
import { getQuantKernel } from "../lib/quantEngine";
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
            return `<div class="kpi-card${toneClass}"><span class="kpi-label">${esc(f.label)}</span><div class="kpi-value">${esc(val)}${suffix}</div>${note}</div>`;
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

function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function hydrateWorkspace(root: HTMLElement): void {
  const slug = root.dataset.tool ?? "";
  const tool = getDemoBySlug(slug);
  if (!tool) return;

  const form = root.querySelector<HTMLFormElement>("[data-tool-form]");
  const output = root.querySelector<HTMLElement>("[data-tool-output]");
  const errorBox = root.querySelector<HTMLElement>("[data-tool-error]");
  const copyBtn = root.querySelector<HTMLButtonElement>("[data-action='copy-url']");
  const shareLink = root.querySelector<HTMLAnchorElement>("[data-action='share-x']");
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

      if (shareLink) {
        const shareUrl = currentShareUrl(values);
        const text = tool.shareText(result, values);
        const intent = new URL("https://twitter.com/intent/tweet");
        intent.searchParams.set("text", text);
        intent.searchParams.set("url", shareUrl);
        shareLink.href = intent.toString();
      }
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
  form.addEventListener("input", () => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => compute(true), 120);
  });
  form.addEventListener("change", () => {
    window.clearTimeout(debounceTimer);
    compute(true);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    window.clearTimeout(debounceTimer);
    compute(true);
  });

  output.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>(".btn-csv");
    if (!btn || !lastResult) return;
    const idx = Number(btn.dataset.tableIndex ?? "0");
    const tbl = lastResult.tables[idx];
    if (!tbl) return;
    downloadCsv(`pariel-${tool.slug}.csv`, tableToCsv(tbl));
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

  resetBtn?.addEventListener("click", () => {
    clearToolInputs(tool.slug);
    applyFormValues(form, tool, defaults);
    updateUrl("");
    compute(false);
    showToast("初期値に戻しました");
  });
}

document.querySelectorAll<HTMLElement>(".tool-workspace[data-tool]").forEach(hydrateWorkspace);

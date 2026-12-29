import { formatValue } from "./format";
import type { Table, ValueKind } from "./types";

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const HEATBAR_KINDS: ReadonlySet<ValueKind> = new Set([
  "p",
  "y",
  "i",
  "f2",
  "f3",
  "f4",
  "d",
]);

/** Shared SSR + CSR renderer for quantitative data tables with inline micro-bars. */
export function renderTableHtml(tbl: Table, idx: number): string {
  const title = tbl.title || "計算結果の内訳";
  const colStats = tbl.head.map((h, ci) => {
    if (!HEATBAR_KINDS.has(h.kind) || tbl.rows.length < 2) {
      return { enabled: false, maxAbs: 0, maxVal: 0 };
    }
    let maxAbs = 0;
    let maxVal = -Infinity;
    for (const row of tbl.rows) {
      const v = row[ci];
      if (typeof v === "number" && Number.isFinite(v)) {
        maxAbs = Math.max(maxAbs, Math.abs(v));
        maxVal = Math.max(maxVal, v);
      }
    }
    return { enabled: maxAbs > 0, maxAbs, maxVal };
  });

  const ths = tbl.head
    .map((h) => `<th class="align-${h.kind === "s" ? "left" : "right"}">${esc(h.label)}</th>`)
    .join("");

  const trs = tbl.rows
    .map((row) => {
      const tds = row
        .map((cell, ci) => {
          const kind = tbl.head[ci]?.kind ?? "s";
          const val = formatValue(cell, kind);
          const isAlert = kind === "s" && val === "トリガミ";
          const isNeg = kind === "d" && typeof cell === "number" && cell < 0;
          const isPos = kind === "d" && typeof cell === "number" && cell > 0;
          const stat = colStats[ci];
          let barCls = "";
          let styleAttr = "";
          if (stat?.enabled && typeof cell === "number" && Number.isFinite(cell) && cell !== 0) {
            const pct = Math.max(2, (Math.abs(cell) / stat.maxAbs) * 100);
            const isPeak = kind !== "d" && Math.abs(cell - stat.maxVal) <= 1e-12 && cell > 0;
            barCls = [
              "has-bar",
              isPeak ? "is-bar-peak" : "",
              kind === "d" && cell > 0 ? "is-bar-pos" : "",
              kind === "d" && cell < 0 ? "is-bar-neg" : "",
            ]
              .filter(Boolean)
              .join(" ");
            styleAttr = ` style="--bar:${pct.toFixed(1)}%"`;
          }
          const cls = [
            kind === "s" ? "align-left" : "align-right is-num",
            isAlert ? "badge-cell" : "",
            isNeg ? "val-neg" : "",
            isPos ? "val-pos" : "",
            barCls,
          ]
            .filter(Boolean)
            .join(" ");
          const inner = isAlert
            ? `<span class="status-badge is-bad">${esc(val)}</span>`
            : esc(val);
          return `<td class="${cls}"${styleAttr}>${inner}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");

  const noteHtml = tbl.note ? `<p class="table-note">${esc(tbl.note)}</p>` : "";
  return `<section class="table-card"><div class="table-card-head"><div class="table-head-title"><span class="card-kicker">DATA</span><h3 class="card-heading">${esc(title)}</h3></div><div class="table-head-actions"><span class="table-meta">${tbl.rows.length} rows</span><button type="button" class="btn-ghost btn-csv" data-table-index="${idx}">CSV保存</button></div></div><div class="table-scroll"><table class="data-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>${noteHtml}</section>`;
}

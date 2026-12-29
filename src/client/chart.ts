import { axisText, formatNumber, formatValue } from "../lib/format";
import type { BarChartSpec, ChartSpec, LineChartSpec } from "../lib/types";

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function estimateTextWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    w += ch > "\u02ff" ? 12 : 6.6;
  }
  return w;
}

function computeTicks(
  lo: number,
  hi: number,
  targetSteps: number,
  whole = false,
): { values: number[]; step: number } {
  const raw = (hi - lo || 1) / targetSteps;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const mult = [1, 2, 2.5, 5, 10].find((m) => m * ten >= raw * 0.999) ?? 10;
  const step = whole ? Math.max(1, Math.round(mult * ten)) : mult * ten;
  const start = Math.floor(lo / step + 1e-9);
  const end = Math.ceil(hi / step - 1e-9);
  const values: number[] = [];
  for (let i = start; i <= end; i++) {
    values.push(Number((i * step).toPrecision(12)));
  }
  return { values, step };
}

function decimalsOf(x: number): number {
  for (const d of [0, 1, 2, 3]) {
    if (Math.abs(x * 10 ** d - Math.round(x * 10 ** d)) < 1e-6) {
      return d;
    }
  }
  return 4;
}

function renderBarChart(spec: BarChartSpec): string {
  const values = spec.rows
    .map((r) => r.value)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  if (values.length === 0) {
    return `<p class="chart-empty">グラフに表示できる値がありません。</p>`;
  }

  const all = spec.mark !== null ? [...values, spec.mark] : [...values];
  const isRatioOrSigned =
    spec.kind === "d" || spec.kind === "f1" || spec.kind === "f2" || spec.kind === "f3";
  const base = spec.mark !== null && isRatioOrSigned ? spec.mark : 0;
  const lo = Math.min(base, ...all);
  const hi = Math.max(base, ...all);
  const span = hi - lo || 1;
  const at = (v: number): number => ((v - lo) / span) * 100;
  const linePos = spec.mark !== null ? at(spec.mark) : null;
  const markAlign =
    linePos === null
      ? ""
      : linePos > 75
        ? "translateX(-100%)"
        : linePos < 25
          ? "translateX(0)"
          : "translateX(-50%)";

  const markHeader =
    spec.mark !== null && linePos !== null
      ? `<div class="bar-mark-row"><span></span><div class="bar-lane"><span class="bar-mark-label" style="left:${linePos.toFixed(2)}%;transform:${markAlign}">${esc(spec.markName ? `${spec.markName} ` : "")}${esc(formatValue(spec.mark, spec.kind))}</span></div><span></span></div>`
      : "";

  const rowsHtml = spec.rows
    .map((row) => {
      const val = row.value;
      const formatted = formatValue(val, spec.kind);
      const refLine =
        linePos !== null
          ? `<span class="bar-ref" style="left:${linePos.toFixed(2)}%"></span>`
          : "";
      let fill = "";
      if (val !== null && Number.isFinite(val)) {
        const left = at(Math.min(val, base));
        const width = Math.max(0.8, at(Math.max(val, base)) - left);
        const cls =
          spec.mark !== null && val < spec.mark
            ? "bar-fill is-neg"
            : spec.mark !== null && isRatioOrSigned && val > spec.mark
              ? "bar-fill is-pos"
              : val < 0
                ? "bar-fill is-neg"
                : "bar-fill";
        fill = `<span class="${cls}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></span>`;
      }
      return `<div class="bar-row" title="${esc(`${row.label}: ${formatted}`)}"><span class="bar-label">${esc(row.label)}</span><div class="bar-lane">${refLine}${fill}</div><span class="bar-val">${esc(formatted)}</span></div>`;
    })
    .join("");

  return `<div class="bar-chart" role="img" aria-label="${esc(`${spec.title}。数値は表に掲載しています。`)}">${markHeader}${rowsHtml}</div>`;
}

function renderLineChart(spec: LineChartSpec): string {
  const w = 640;
  const h = 230;
  const xs = spec.x.map((v, i) => (typeof v === "number" ? v : i));
  const texts = spec.x.some((v) => typeof v !== "number")
    ? spec.x.map((v) => String(v))
    : null;
  const allY = [
    ...spec.series.flatMap((s) => s.values),
    ...(spec.mark !== null ? [spec.mark] : []),
  ].filter((v): v is number => v !== null && Number.isFinite(v));

  if (xs.length === 0 || allY.length === 0) {
    return `<p class="chart-empty">グラフに表示できる値がありません。</p>`;
  }

  let lo = Math.min(...allY);
  let hi = Math.max(...allY);
  if (lo > 0 && lo < 0.5 * hi) lo = 0;
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.1 || 1;
    lo -= pad;
    hi += pad;
  }

  const top = Math.max(Math.abs(lo), Math.abs(hi));
  const yTicks = computeTicks(lo, hi, 4);
  const wholeX = xs.every((v) => Number.isInteger(v));
  const xTicks = computeTicks(xs[0], xs[xs.length - 1], 6, wholeX);

  const yLabels = yTicks.values.map((v) => axisText(v, spec.kind, yTicks.step, top));
  const padLeft = Math.max(46, Math.max(...yLabels.map(estimateTextWidth)) + 14);
  const padRight = 18;
  const padTop = 18;
  const padBottom = spec.xName ? 46 : 30;

  const yMin = yTicks.values[0];
  const yMax = yTicks.values[yTicks.values.length - 1];
  const xMin = xs[0];
  const xMax = xs[xs.length - 1];

  const X = (v: number) => padLeft + ((v - xMin) / (xMax - xMin || 1)) * (w - padLeft - padRight);
  const Y = (v: number) => padTop + ((yMax - v) / (yMax - yMin || 1)) * (h - padTop - padBottom);

  const gridSvg = yTicks.values
    .map((v, i) => {
      const yy = Y(v).toFixed(1);
      const cls = v === 0 ? "svg-zero" : "svg-grid";
      return `<line class="${cls}" x1="${padLeft}" x2="${w - padRight}" y1="${yy}" y2="${yy}"/><text class="svg-axis" x="${padLeft - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(yLabels[i])}</text>`;
    })
    .join("");

  const xMarkValues = texts
    ? xs.filter((_, i) => i % Math.max(1, Math.ceil(xs.length / 6)) === 0)
    : xTicks.values.filter((v) => v >= xMin - 1e-9 && v <= xMax + 1e-9);

  const xLabelsSvg = xMarkValues
    .map((v) => {
      const label = texts ? (texts[v] ?? "") : formatNumber(v, decimalsOf(xTicks.step));
      const overRight = X(v) + estimateTextWidth(label) / 2 > w;
      return `<text class="svg-axis" x="${overRight ? w - 2 : X(v).toFixed(1)}" y="${h - padBottom + 20}" text-anchor="${overRight ? "end" : "middle"}">${esc(label)}</text>`;
    })
    .join("");

  const xTitleSvg = spec.xName
    ? `<text class="svg-axis-title" x="${w - padRight}" y="${h - 6}" text-anchor="end">${esc(spec.xName)}</text>`
    : "";

  const refSvg =
    spec.mark !== null
      ? `<line class="svg-ref" x1="${padLeft}" x2="${w - padRight}" y1="${Y(spec.mark).toFixed(1)}" y2="${Y(spec.mark).toFixed(1)}"/>${spec.markName ? `<text class="svg-ref-label" x="${w - padRight - 4}" y="${Math.max(padTop + 10, Y(spec.mark) - 5).toFixed(1)}" text-anchor="end">${esc(spec.markName)} ${esc(formatValue(spec.mark, spec.kind))}</text>` : ""}`
      : "";

  const seriesSvg = spec.series
    .map((series, idx) => {
      const colorVar = idx === 0 ? "var(--accent-blue)" : "var(--accent-emerald)";
      let path = "";
      let area = "";
      const pts: Array<[number, number]> = [];
      series.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        const px = X(xs[i]);
        const py = Y(v);
        path += `${pts.length === 0 ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`;
        pts.push([px, py]);
      });
      if (idx === 0 && pts.length > 1) {
        const baseY = Y(yMin).toFixed(1);
        area = `<path class="svg-area" d="${path}L${pts[pts.length - 1][0].toFixed(1)} ${baseY}L${pts[0][0].toFixed(1)} ${baseY}Z"/>`;
      }
      const dots =
        pts.length <= 28
          ? pts
              .map(([px, py]) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.2" fill="${colorVar}" stroke="var(--surface)" stroke-width="1.5"/>`)
              .join("")
          : "";
      return `${area}<path class="svg-line" d="${path}" stroke="${colorVar}"/>${dots}`;
    })
    .join("");

  const legend =
    spec.series.length > 0
      ? `<div class="chart-legend">${spec.series
          .map(
            (s, i) =>
              `<span><i style="background:${i === 0 ? "var(--accent-blue)" : "var(--accent-emerald)"}"></i>${esc(s.name)}</span>`,
          )
          .join("")}</div>`
      : "";

  return `${legend}<svg class="line-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`${spec.title}。数値は表に掲載しています。`)}">${gridSvg}${refSvg}${seriesSvg}${xLabelsSvg}${xTitleSvg}</svg>`;
}

export function renderChartHtml(spec: ChartSpec): string {
  const body =
    spec.type === "bar" ? renderBarChart(spec) : renderLineChart(spec);
  return `<section class="chart-card"><h3 class="card-heading">${esc(spec.title)}</h3>${body}</section>`;
}

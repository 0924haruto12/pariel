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

function hashId(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function estimateTextWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    w += ch > "\u02ff" ? 11.4 : 6.6;
  }
  return w;
}

function truncateLabel(s: string, maxChars = 13): string {
  return s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s;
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

function fiducial(x: number, y: number): string {
  return `M${(x - 3.5).toFixed(1)} ${y.toFixed(1)}H${(x + 3.5).toFixed(1)}M${x.toFixed(1)} ${(y - 3.5).toFixed(1)}V${(y + 3.5).toFixed(1)}`;
}

function renderBarChart(spec: BarChartSpec, compact: boolean): string {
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
  const loRaw = Math.min(base, ...all);
  const hiRaw = Math.max(base, ...all);
  const ticks = computeTicks(loRaw, hiRaw === loRaw ? loRaw + 1 : hiRaw, compact ? 3 : 4);
  const lo = Math.min(loRaw, ticks.values[0]);
  const hi = Math.max(hiRaw, ticks.values[ticks.values.length - 1]);
  const span = hi - lo || 1;
  const topAbs = Math.max(Math.abs(lo), Math.abs(hi));

  const w = compact ? 340 : 540;
  const padLeft = compact
    ? Math.max(...spec.rows.map((r) => estimateTextWidth(truncateLabel(r.label)))) * 1.08 + 16
    : 126;
  const padRight = compact ? 56 : 72;
  const padTop = spec.mark !== null ? 36 : 20;
  const padBottom = 28;
  const rowPitch = 36;
  const barH = 17;
  const dx = 7;
  const dy = -5;
  const h = padTop + spec.rows.length * rowPitch + padBottom;
  const plotW = w - padLeft - padRight - dx;
  const X = (v: number) => padLeft + ((v - lo) / span) * plotW;

  const peakVal = Math.max(...values);

  const gridSvg = ticks.values
    .filter((v) => v >= lo - 1e-9 && v <= hi + 1e-9)
    .map((v) => {
      const px = X(v).toFixed(1);
      const cls = v === base ? "svg-zero" : "svg-grid";
      return `<line class="${cls}" x1="${px}" x2="${px}" y1="${padTop - 4}" y2="${h - padBottom}"/><text class="svg-axis" x="${px}" y="${h - 9}" text-anchor="middle">${esc(axisText(v, spec.kind, ticks.step, topAbs))}</text>`;
    })
    .join("");

  const fiducials =
    `<path class="svg-fiducial" d="${fiducial(padLeft, padTop - 4)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(padLeft + plotW, padTop - 4)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(padLeft, h - padBottom)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(padLeft + plotW, h - padBottom)}"/>`;

  const refSvg =
    spec.mark !== null
      ? (() => {
          const rx = X(spec.mark);
          const lbl = `${spec.markName ? `${spec.markName} ` : ""}${formatValue(spec.mark, spec.kind)}`;
          const bw = Math.max(54, estimateTextWidth(lbl) + 14);
          const bx = Math.max(padLeft, Math.min(padLeft + plotW - bw, rx - bw * 0.5));
          return `<polygon class="bar3d-ref-strip" points="${rx.toFixed(1)},${padTop - 4} ${(rx + dx).toFixed(1)},${padTop - 4 + dy} ${(rx + dx).toFixed(1)},${h - padBottom + dy} ${rx.toFixed(1)},${h - padBottom}"/><line class="svg-ref" x1="${rx.toFixed(1)}" x2="${rx.toFixed(1)}" y1="${padTop - 8}" y2="${h - padBottom}"/><rect class="ex-badge-bg" x="${bx.toFixed(1)}" y="6" width="${bw.toFixed(1)}" height="19" rx="2"/><text class="svg-ref-label" x="${(bx + bw * 0.5).toFixed(1)}" y="19" text-anchor="middle">${esc(lbl)}</text>`;
        })()
      : "";

  const rowsSvg = spec.rows
    .map((row, i) => {
      const val = row.value;
      const formatted = formatValue(val, spec.kind);
      const y = padTop + i * rowPitch + (rowPitch - barH) * 0.5;
      const lane = `<rect class="bar3d-track" x="${padLeft.toFixed(1)}" y="${y.toFixed(1)}" width="${plotW.toFixed(1)}" height="${barH}"/>`;
      const lbl = `<text class="bar3d-label" x="${(padLeft - 10).toFixed(1)}" y="${(y + barH * 0.5 + 4).toFixed(1)}" text-anchor="end">${esc(truncateLabel(row.label))}</text>`;
      const valText = `<text class="bar3d-val" x="${w - 4}" y="${(y + barH * 0.5 + 4).toFixed(1)}" text-anchor="end">${esc(formatted)}</text>`;

      let bar = "";
      if (val !== null && Number.isFinite(val)) {
        const x0 = X(Math.min(val, base));
        const x1 = X(Math.max(val, base));
        const bw = Math.max(2.6, x1 - x0);
        const rx = x0 + bw;
        const isNeg = val < 0 || (spec.mark !== null && isRatioOrSigned && val < spec.mark);
        const isPeak =
          !isNeg &&
          ((spec.mark !== null && isRatioOrSigned && val > spec.mark) ||
            (spec.rows.length > 1 && Math.abs(val - peakVal) <= 1e-12 && val > 0));
        const auto = isNeg ? "bad" : isPeak ? "peak" : "std";
        const tone = { bad: "bar3d-neg", peak: "bar3d-peak", std: "bar3d-std" }[row.tone ?? auto];
        const shadow = `<rect class="bar3d-shadow" x="${(x0 + 2).toFixed(1)}" y="${(y + barH + 2).toFixed(1)}" width="${(bw + 2).toFixed(1)}" height="3.5"/>`;
        const front = `<rect class="b3-front" x="${x0.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}"/>`;
        const top = `<polygon class="b3-top" points="${x0.toFixed(1)},${y.toFixed(1)} ${(x0 + dx).toFixed(1)},${(y + dy).toFixed(1)} ${(rx + dx).toFixed(1)},${(y + dy).toFixed(1)} ${rx.toFixed(1)},${y.toFixed(1)}"/>`;
        const side = `<polygon class="b3-side" points="${rx.toFixed(1)},${y.toFixed(1)} ${(rx + dx).toFixed(1)},${(y + dy).toFixed(1)} ${(rx + dx).toFixed(1)},${(y + barH + dy).toFixed(1)} ${rx.toFixed(1)},${(y + barH).toFixed(1)}"/>`;
        bar = `${shadow}<g class="bar3d-group ${tone}"><title>${esc(`${row.label}: ${formatted}`)}</title>${front}${top}${side}</g>`;
      }
      return `${lane}${bar}${lbl}${valText}`;
    })
    .join("");

  return `<svg class="bar-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`${spec.title}。数値は表に掲載しています。`)}">${gridSvg}${fiducials}${rowsSvg}${refSvg}</svg>`;
}

function renderLineChart(spec: LineChartSpec, compact: boolean, scope: string): { body: string; inspectAttr: string } {
  const w = compact ? 340 : 560;
  const h = compact ? 232 : 248;
  const maxXLabels = compact ? 4 : 6;
  const dx = 9;
  const dy = -7;
  const xs = spec.x.map((v, i) => (typeof v === "number" ? v : i));
  const texts = spec.x.some((v) => typeof v !== "number")
    ? spec.x.map((v) => String(v))
    : null;
  const allY = [
    ...spec.series.flatMap((s) => s.values),
    ...(spec.mark !== null ? [spec.mark] : []),
  ].filter((v): v is number => v !== null && Number.isFinite(v));

  if (xs.length === 0 || allY.length === 0) {
    return {
      body: `<p class="chart-empty">グラフに表示できる値がありません。</p>`,
      inspectAttr: "",
    };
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
  const xTicks = computeTicks(xs[0], xs[xs.length - 1], maxXLabels, wholeX);

  const yLabels = yTicks.values.map((v) => axisText(v, spec.kind, yTicks.step, top));
  const padLeft = Math.max(48, Math.max(...yLabels.map(estimateTextWidth)) + 14);
  const padRight = compact ? 52 : 64;
  const padTop = 26;
  const padBottom = spec.xName ? 46 : 30;
  const xRight = w - padRight;
  const yBot = h - padBottom;

  const yMin = yTicks.values[0];
  const yMax = yTicks.values[yTicks.values.length - 1];
  const xMin = xs[0];
  const xMax = xs[xs.length - 1];

  const X = (v: number) => padLeft + ((v - xMin) / (xMax - xMin || 1)) * (xRight - padLeft);
  const Y = (v: number) => padTop + ((yMax - v) / (yMax - yMin || 1)) * (yBot - padTop);

  // Recessed 2.5D architectural depth walls behind the plotting frame
  const depthFrame =
    `<path class="svg-depth-wall" d="M${padLeft} ${padTop}L${padLeft + dx} ${padTop + dy}H${xRight + dx}L${xRight} ${padTop}Z"/>` +
    `<path class="svg-depth-wall" d="M${xRight} ${padTop}L${xRight + dx} ${padTop + dy}V${yBot + dy}L${xRight} ${yBot}Z"/>` +
    `<rect class="svg-depth-back" x="${padLeft + dx}" y="${padTop + dy}" width="${xRight - padLeft}" height="${yBot - padTop}"/>`;

  const gridSvg = yTicks.values
    .map((v, i) => {
      const yy = Y(v).toFixed(1);
      const cls = v === 0 ? "svg-zero" : "svg-grid";
      return `<line class="${cls}" x1="${padLeft}" x2="${xRight}" y1="${yy}" y2="${yy}"/><text class="svg-axis" x="${padLeft - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(yLabels[i])}</text>`;
    })
    .join("");

  const xMarkValues = texts
    ? xs.filter((_, i) => i % Math.max(1, Math.ceil(xs.length / maxXLabels)) === 0)
    : xTicks.values.filter((v) => v >= xMin - 1e-9 && v <= xMax + 1e-9);

  const xGridSvg = xMarkValues
    .map((v) => {
      const px = X(v).toFixed(1);
      return `<line class="svg-grid-v" x1="${px}" x2="${px}" y1="${padTop}" y2="${yBot}"/>`;
    })
    .join("");

  const xLabelsSvg = xMarkValues
    .map((v) => {
      const label = texts ? (texts[v] ?? "") : formatNumber(v, decimalsOf(xTicks.step));
      const overRight = X(v) + estimateTextWidth(label) / 2 > xRight + 10;
      return `<text class="svg-axis" x="${overRight ? xRight : X(v).toFixed(1)}" y="${yBot + 20}" text-anchor="${overRight ? "end" : "middle"}">${esc(label)}</text>`;
    })
    .join("");

  const fiducials =
    `<path class="svg-fiducial" d="${fiducial(padLeft, padTop)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(xRight, padTop)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(padLeft, yBot)}"/>` +
    `<path class="svg-fiducial" d="${fiducial(xRight, yBot)}"/>`;

  const xTitleSvg = spec.xName
    ? `<text class="svg-axis-title" x="${xRight}" y="${h - 6}" text-anchor="end">${esc(spec.xName)}</text>`
    : "";

  const refSvg =
    spec.mark !== null
      ? (() => {
          const ry = Y(spec.mark);
          const strip = `<polygon class="ex-ref-wall" points="${padLeft},${ry.toFixed(1)} ${padLeft + dx},${(ry + dy).toFixed(1)} ${xRight + dx},${(ry + dy).toFixed(1)} ${xRight},${ry.toFixed(1)}"/>`;
          const lbl = spec.markName ? `${spec.markName} ${formatValue(spec.mark, spec.kind)}` : "";
          // 線と重ならないように、折れ線から遠いほうの端に書く
          const gapNear = (from: number, to: number) =>
            Math.min(
              ...spec.series.flatMap((sr) =>
                sr.values.flatMap((v, i) => {
                  const at = (X(xs[i]) - padLeft) / (xRight - padLeft);
                  return v !== null && at >= from && at <= to ? [Math.abs(Y(v) - (ry - 9))] : [];
                }),
              ),
            );
          const atLeft = gapNear(0, 0.35) > gapNear(0.65, 1);
          const tag = lbl
            ? `<text class="svg-ref-label" x="${atLeft ? padLeft + 6 : xRight - 4}" y="${Math.max(padTop + 11, ry - 5).toFixed(1)}" text-anchor="${atLeft ? "start" : "end"}">${esc(lbl)}</text>`
            : "";
          return `${strip}<line class="svg-ref" x1="${padLeft}" x2="${xRight}" y1="${ry.toFixed(1)}" y2="${ry.toFixed(1)}"/>${tag}`;
        })()
      : "";

  const gradId = `lc-grad-${hashId(`${scope}|${spec.title}|${spec.series.length}|${spec.x.length}|${compact}`)}`;
  const palette = [
    { color: "var(--accent-gold)", width: "2.2", dash: "" },
    { color: "var(--accent-blue)", width: "2.0", dash: "" },
    { color: "var(--text-secondary)", width: "1.6", dash: `stroke-dasharray="5 3"` },
  ];

  const seriesSvg = spec.series
    .map((series, idx) => {
      const style = palette[Math.min(idx, palette.length - 1)];
      let path = "";
      let area = "";
      let extra = "";
      const pts: Array<[number, number, number]> = [];
      series.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        const px = X(xs[i]);
        const py = Y(v);
        path += `${pts.length === 0 ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`;
        pts.push([px, py, v]);
      });
      if (idx === 0 && pts.length > 1) {
        const baseY = Y(yMin).toFixed(1);
        const last = pts[pts.length - 1];
        const endStr = formatValue(last[2], spec.kind);
        const endW = Math.max(38, estimateTextWidth(endStr) + 12);
        const endX = Math.min(w - endW - 2, last[0] + 10);
        area =
          `<path class="svg-area-gold" d="${path}L${last[0].toFixed(1)} ${baseY}L${pts[0][0].toFixed(1)} ${baseY}Z" fill="url(#${gradId})"/>` +
          `<path class="svg-shadow" d="${path}" transform="translate(3,5)"/>` +
          `<path class="svg-halo" d="${path}" stroke="${style.color}"/>`;
        extra =
          `<line class="s3d-drop" x1="${last[0].toFixed(1)}" x2="${last[0].toFixed(1)}" y1="${last[1].toFixed(1)}" y2="${baseY}"/>` +
          `<circle class="s3d-peak-ring" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="7"/>` +
          `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.4" fill="${style.color}" stroke="var(--surface)" stroke-width="1.6"/>` +
          `<rect class="svg-end-bg" x="${endX.toFixed(1)}" y="${(last[1] - 9).toFixed(1)}" width="${endW.toFixed(1)}" height="18" rx="2"/>` +
          `<text class="svg-end-label" x="${(endX + endW * 0.5).toFixed(1)}" y="${(last[1] + 4).toFixed(1)}" text-anchor="middle">${esc(endStr)}</text>`;
      }
      const dots =
        pts.length <= 24
          ? pts
              .map(([px, py]) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.7" fill="${style.color}" stroke="var(--surface)" stroke-width="1.4"/>`)
              .join("")
          : "";
      return `${area}<path class="svg-line" d="${path}" stroke="${style.color}" stroke-width="${style.width}" ${style.dash}/>${dots}${extra}`;
    })
    .join("");

  const legend =
    spec.series.length > 0
      ? `<div class="chart-legend">${spec.series
          .map((s, i) => {
            const st = palette[Math.min(i, palette.length - 1)];
            const dashed = i >= 2 ? " is-dashed" : "";
            return `<span><i class="swatch${dashed}" style="background:${st.color}"></i>${esc(s.name)}</span>`;
          })
          .join("")}</div>`
      : "";

  const cursorSvg = `<g class="svg-cursor" data-cursor hidden><line class="svg-cursor-line" y1="${padTop}" y2="${yBot}"/><circle class="svg-cursor-dot" r="4"/></g>`;
  const xLabels = spec.x.map((v) =>
    typeof v === "number" ? formatNumber(v, decimalsOf(xTicks.step)) : String(v),
  );
  const inspectPayload = JSON.stringify({
    xLabels,
    xs,
    series: spec.series.map((s) => ({ name: s.name, values: s.values })),
    kind: spec.kind,
    w,
    h,
    padLeft,
    padRight,
    padTop,
    padBottom,
    xMin,
    xMax,
    yMin,
    yMax,
  });

  const body = `${legend}<svg class="line-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`${spec.title}。数値は表に掲載しています。`)}"><defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="svg-area-top"/><stop offset="100%" class="svg-area-bot"/></linearGradient></defs>${depthFrame}${xGridSvg}${gridSvg}${fiducials}${refSvg}${seriesSvg}${cursorSvg}${xLabelsSvg}${xTitleSvg}</svg>`;
  return { body, inspectAttr: ` data-line-inspect="${esc(inspectPayload)}"` };
}

/**
 * compact はスマートフォン用。文字が縮まないように、狭い幅で描く。
 * scope は置き場所の名前。同じグラフを1ページに2回載せても、SVGのidが重ならないようにする。
 */
export function renderChartHtml(spec: ChartSpec, compact = false, scope = "tool"): string {
  if (spec.type === "bar") {
    return `<section class="chart-card"><div class="chart-card-head"><h3 class="card-heading">${esc(spec.title)}</h3></div>${renderBarChart(spec, compact)}</section>`;
  }
  const { body, inspectAttr } = renderLineChart(spec, compact, scope);
  return `<section class="chart-card"${inspectAttr}><div class="chart-card-head"><h3 class="card-heading">${esc(spec.title)}</h3><span class="chart-readout" data-chart-readout></span></div>${body}</section>`;
}

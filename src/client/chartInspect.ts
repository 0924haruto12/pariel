import { formatValue } from "../lib/format";
import type { ValueKind } from "../lib/types";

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

/** 折れ線グラフの上でポインターを動かすと、いちばん近い点の値を見出しの横に出す。root の中を後から描き直してもよい。 */
export function attachChartInspector(root: HTMLElement): void {
  const inspectCache = new WeakMap<HTMLElement, InspectData>();
  const clearCursor = (card: HTMLElement) => {
    const cursor = card.querySelector<SVGGElement>("[data-cursor]");
    const readout = card.querySelector<HTMLElement>("[data-chart-readout]");
    if (cursor) cursor.setAttribute("hidden", "");
    if (readout) readout.textContent = "";
  };
  root.addEventListener("pointermove", (e) => {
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
  root.addEventListener(
    "pointerleave",
    (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(".chart-card[data-line-inspect]")) {
        clearCursor(target);
      }
    },
    true,
  );
  root.addEventListener("pointerout", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const card = target.closest<HTMLElement>(".chart-card[data-line-inspect]");
    if (!card) return;
    const related = e.relatedTarget;
    if (!(related instanceof Node) || !card.contains(related)) {
      clearCursor(card);
    }
  });
}

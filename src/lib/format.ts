import type { CellValue, Table, ValueKind } from "./types";

/**
 * Round using half-to-even (banker's rounding) to stay consistent across
 * sentences, KPI cards, and tables.
 */
export function roundHalfEven(v: number, digits: number): number {
  const scale = 10 ** digits;
  const scaled = v * scale;
  const half = Math.abs(scaled % 1);
  if (Math.abs(half - 0.5) < 1e-12) {
    const rounded = 2 * Math.round(scaled / 2);
    return Object.is(rounded / scale, -0) ? 0 : rounded / scale;
  }
  const fixed = Number(v.toFixed(digits));
  return Object.is(fixed, -0) ? 0 : fixed;
}

export function formatNumber(
  v: number,
  digits: number,
  signDisplay: "auto" | "never" | "always" | "exceptZero" = "auto",
): string {
  const rounded = roundHalfEven(v, digits);
  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay,
  });
}

export function formatValue(value: CellValue | undefined, kind: ValueKind): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (typeof value === "string" || kind === "s") {
    return String(value);
  }
  if (kind === "p" || kind === "r") {
    const size = Math.abs(100 * value);
    const d =
      kind === "r" ? 0 : size > 0 && size < 0.01 ? 4 : size > 0 && size < 1 ? 2 : 1;
    return `${formatNumber(100 * value, d)}%`;
  }
  if (kind === "x") {
    return `${formatNumber(value, 1)}倍`;
  }
  if (kind === "y") {
    return `${formatNumber(value, 0)}円`;
  }
  if (kind === "d") {
    return `${formatNumber(value, 0, "exceptZero")}円`;
  }
  if (kind === "f1" || kind === "f2" || kind === "f3" || kind === "f4") {
    return formatNumber(value, Number(kind[1]));
  }
  if (kind === "e") {
    return value === 0 ? "0" : value.toExponential(2);
  }
  return formatNumber(value, 0);
}

function countDecimals(x: number): number {
  for (const d of [0, 1, 2, 3]) {
    if (Math.abs(x * 10 ** d - Math.round(x * 10 ** d)) < 1e-6) {
      return d;
    }
  }
  return 4;
}

export function axisText(
  v: number,
  kind: ValueKind,
  step: number,
  top: number,
): string {
  if (kind === "p" || kind === "r") {
    return `${formatNumber(100 * v, countDecimals(100 * step))}%`;
  }
  if (kind === "e") {
    return v === 0 ? "0" : v.toExponential(1);
  }
  if ((kind === "y" || kind === "d") && top >= 1e5) {
    return v ? `${formatNumber(v / 1e4, countDecimals(step / 1e4))}万` : "0";
  }
  return formatNumber(v, countDecimals(step));
}

export function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function tableToCsv(tbl: Table): string {
  const header = tbl.head.map((h) => csvCell(h.label)).join(",");
  const body = tbl.rows.map((row) =>
    row
      .map((cell, i) => {
        const formatted = formatValue(cell, tbl.head[i]?.kind ?? "s");
        return csvCell(formatted === "—" ? "" : formatted);
      })
      .join(","),
  );
  return `\uFEFF${[header, ...body].join("\r\n")}`;
}

/** 0.123 → 12.3% */
export function percent(v: number, digits = 1): string {
  return `${formatNumber(100 * v, digits)}%`;
}

/** 1.42e-14 の形。0 はそのまま 0 と書く。 */
export function scientific(v: number, digits = 1): string {
  return v === 0 ? "0" : v.toExponential(digits);
}

import type { GoldenCase } from "./golden";
import { getToolBySlug, runTool } from "./tools";
import type { CellValue } from "./types";

export const TOLERANCE = 1e-9;

export interface Compared {
  label: string;
  gap: number;
}

/** 相対誤差。数値でなければ不一致として扱う。 */
export function relativeGap(actual: CellValue | undefined, expected: number): number {
  if (typeof actual !== "number") return Infinity;
  return actual === expected ? 0 : Math.abs(actual - expected) / Math.abs(expected);
}

/** Python版の計算値と、移植版の計算結果を1つずつ比べる。 */
export function compareGolden(golden: GoldenCase, shift = 0): Compared[] {
  const tool = getToolBySlug(golden.tool);
  if (!tool) throw new Error(`unknown tool: ${golden.tool}`);
  const result = runTool(tool, golden.inputs);
  const found: Compared[] = [];
  const compare = (label: string, actual: CellValue | undefined, expected: number) => {
    const shifted = typeof actual === "number" ? actual * (1 + shift) : actual;
    found.push({ label, gap: relativeGap(shifted, expected) });
  };

  for (const [label, expected] of Object.entries(golden.facts)) {
    compare(
      label,
      result.facts.find((f) => (f.goldenKey ?? f.label) === label)?.value,
      expected,
    );
  }
  golden.tables.forEach((table, t) => {
    const actual = result.tables[t];
    if (actual.rows.length !== table.rows.length) {
      throw new Error(`${golden.tool}: 表の行数が違います`);
    }
    table.columns.forEach((column, c) => {
      const at = actual.head.findIndex((h) => (h.goldenKey ?? h.label) === column);
      table.rows.forEach((row, r) => {
        const expected = row[c];
        if (expected !== null) compare(`${column}[${r}]`, actual.rows[r][at], expected);
      });
    });
  });
  return found;
}

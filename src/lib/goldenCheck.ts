import type { GoldenCase } from "./golden";
import { getToolBySlug, runTool } from "./tools";
import type { CellValue, ToolResult } from "./types";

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

/**
 * Rust版とTypeScript版の差。1より大きい値は相対誤差、それ以外は差の絶対値で測る。
 * 収束の残差のように0に近い値を相対誤差で比べると、丸め誤差だけで大きな差に見えるため。
 */
export function engineGap(a: number, b: number): number {
  return a === b ? 0 : Math.abs(a - b) / Math.max(1, Math.abs(b));
}

/** 同じ入力で計算した2つの結果を、数値ごとに比べる。 */
export function maxResultGap(a: ToolResult, b: ToolResult): { maxGap: number; count: number } {
  const pairs: Array<[CellValue | undefined, CellValue | undefined]> = [
    ...a.facts.map((f, i) => [f.value, b.facts[i]?.value] as [CellValue, CellValue | undefined]),
    ...a.tables.flatMap((table, t) =>
      table.rows.flatMap((row, r) =>
        row.map((cell, c) => [cell, b.tables[t]?.rows[r]?.[c]] as [CellValue, CellValue | undefined]),
      ),
    ),
  ];
  let maxGap = 0;
  let count = 0;
  for (const [x, y] of pairs) {
    if (typeof x !== "number") continue;
    count += 1;
    maxGap = Math.max(maxGap, typeof y === "number" ? engineGap(x, y) : Infinity);
  }
  return { maxGap, count };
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

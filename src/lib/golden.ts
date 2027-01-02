import data from "../data/python-golden.json";
import type { RawInputs } from "./types";

export interface GoldenCase {
  /** PARIEL の slug */
  tool: string;
  /** 移植元でのツール名 */
  source: string;
  inputs: RawInputs;
  facts: Record<string, number>;
  tables: Array<{ columns: string[]; rows: Array<Array<number | null>> }>;
}

/** 移植元の Python 実装で計算した照合データ（scripts/export-python-golden.py で生成）。 */
export const GOLDEN_CASES = data.cases as unknown as GoldenCase[];

/** 照合する数値の個数。slug を渡すと、そのツールの分だけを数える。 */
export function goldenValueCount(slug?: string): number {
  return GOLDEN_CASES.filter((c) => !slug || c.tool === slug).reduce(
    (sum, c) =>
      sum +
      Object.keys(c.facts).length +
      c.tables.reduce(
        (cells, t) => cells + t.rows.flat().filter((v) => v !== null).length,
        0,
      ),
    0,
  );
}

export function goldenSource(slug: string): string | undefined {
  return GOLDEN_CASES.find((c) => c.tool === slug)?.source;
}

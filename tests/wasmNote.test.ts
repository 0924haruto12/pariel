/** 技術ノート08の本文が前提にしている結果。 */
import { describe, expect, it } from "vitest";
import { engineGaps, inspectWasm, MEASURED, memoryGrowth } from "../src/lib/experiments/wasm";

describe("08 RustをWebAssemblyにする", () => {
  it("配信するファイルに、関数名の一覧が残っていない", () => {
    const file = inspectWasm();
    // 区画の番号と長さは、種類ごとに2〜5バイト
    const inside = file.sections.reduce((sum, s) => sum + s.size, 0);
    expect(file.size - inside).toBeGreaterThan(8);
    expect(file.size - inside).toBeLessThan(8 + 5 * file.sections.length);
    expect(file.sections.filter((s) => s.name === "custom").every((s) => s.size < 1000)).toBe(true);
    expect(file.sections.find((s) => s.name === "code")!.size / file.size).toBeGreaterThan(0.85);
    // 本文の表に書いた 144.0KB と比べる。Rustの版が変わると少し動くので、5%まで認める
    expect(Math.abs(file.size / 144_000 - 1)).toBeLessThan(0.05);
    expect(file.brotli).toBeLessThan(file.gzip);
  });

  it("2つの実装の差は、許容誤差よりずっと小さい", () => {
    const rows = engineGaps();
    expect(rows).toHaveLength(7);
    for (const row of rows) expect(row.gap, row.tool).toBeLessThan(1e-12);
  });

  it("メモリは増えたままで、前に作った配列は無効になる", () => {
    const { before, after, oldLength, newLength } = memoryGrowth();
    // 2,000本 × 1,001点（最初の点を含む）
    expect(newLength).toBe(2000 * 1001);
    expect(after - before).toBeGreaterThanOrEqual(4 * newLength);
    expect(oldLength).toBe(0);
  });

  it("本文に書いた比と、計測値の表が合う", () => {
    const [paths] = MEASURED;
    expect(Math.round(23.3 / paths.wasm)).toBe(70);
    expect(MEASURED.filter((m) => m.wasm > m.ts).map((m) => m.label)).toEqual(["控除率の除去", "最高値の期待値"]);
  });
});

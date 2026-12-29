import { describe, expect, it } from "vitest";
import { formatSig2, formatValue, roundHalfEven, tableToCsv } from "../src/lib/format";
import { table } from "../src/lib/types";

describe("format", () => {
  it("applies banker's rounding (half to even)", () => {
    expect(roundHalfEven(2.5, 0)).toBe(2);
    expect(roundHalfEven(3.5, 0)).toBe(4);
    expect(roundHalfEven(1.25, 1)).toBe(1.2);
    expect(roundHalfEven(1.35, 1)).toBe(1.4);
  });

  it("formats values by kind", () => {
    expect(formatValue(null, "y")).toBe("—");
    expect(formatValue(3000, "y")).toBe("3,000円");
    expect(formatValue(560, "d")).toBe("+560円");
    expect(formatValue(-200, "d")).toBe("-200円");
    expect(formatValue(0, "d")).toBe("0円");
    expect(formatValue(2.5, "x")).toBe("2.5倍");
    expect(formatValue(0.1234, "p")).toBe("12.3%");
    expect(formatValue(0.0045, "p")).toBe("0.45%");
    expect(formatValue(0.000045, "p")).toBe("0.0045%");
    expect(formatValue(1.1, "r")).toBe("110%");
    expect(formatValue(0.12345, "f3")).toBe("0.123");
  });

  it("formats significant digits cleanly", () => {
    expect(formatSig2(0.4567)).toBe("0.46");
    expect(formatSig2(12.34)).toBe("12");
    expect(formatSig2(0.0000123)).toBe("1.2e-05");
    expect(formatSig2(0)).toBe("0");
  });

  it("exports UTF-8 BOM CSV with proper escaping", () => {
    const tbl = table(
      [
        ["買い目", "s"],
        ["金額", "y"],
      ],
      [
        ['馬連 "1-2"', 1000],
        ["メモ", null],
      ],
    );
    const csv = tableToCsv(tbl);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"馬連 ""1-2""","1,000円"');
    expect(csv).toContain("メモ,");
  });
});

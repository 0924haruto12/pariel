import { describe, expect, it } from "vitest";
import { formatValue, roundHalfEven, tableToCsv } from "../src/lib/format";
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
    expect(formatValue(0.12345, "f4")).toBe("0.1234");
    expect(formatValue(0.12355, "f4")).toBe("0.1236");
    expect(formatValue(0, "e")).toBe("0");
    expect(formatValue(0.0000123, "e")).toBe("1.23e-5");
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

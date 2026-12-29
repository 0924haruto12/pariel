import { describe, expect, it } from "vitest";
import {
  numbers,
  parseInputs,
  readRunners,
  readTickets,
  ticketName,
  tokens,
} from "../src/lib/parse";
import { BadInputError, type FieldSpec } from "../src/lib/types";

describe("parse", () => {
  it("normalizes full-width characters and splits tokens", () => {
    expect(tokens("５．４、８．１　１２．０")).toEqual(["5.4", "8.1", "12.0"]);
    expect(tokens("馬単 １→２ １２．３ ５００円")).toEqual([
      "馬単",
      "1>2",
      "12.3",
      "500円",
    ]);
  });

  it("parses numbers with suffixes and validates bounds", () => {
    expect(numbers("5.4倍, 8.1円 12%")).toEqual([5.4, 8.1, 12]);
    expect(() => numbers("", "オッズ")).toThrow(BadInputError);
    expect(() => numbers("0.5", "オッズ", 1)).toThrow(BadInputError);
    expect(() => numbers("abc", "オッズ")).toThrow(BadInputError);
  });

  it("parses tickets, comments, defaults, and rejects invalid rows", () => {
    const parsed = readTickets(
      "# メモ行\n\n馬連 5-2 10.5 300円\n枠連 3-3 8.0\n３連単 １→３→２ 120.5倍 100",
    );
    expect(parsed).toEqual([
      { kind: "quinella", horses: [2, 5], odds: 10.5, stake: 300 },
      { kind: "bracket", horses: [3, 3], odds: 8.0, stake: 100 },
      { kind: "trifecta", horses: [1, 3, 2], odds: 120.5, stake: 100 },
    ]);
    expect(ticketName("quinella", [2, 5])).toBe("馬連 2 - 5");
    expect(ticketName("trifecta", [1, 3, 2])).toBe("三連単 1 > 3 > 2");

    expect(() => readTickets("馬連 1-1 5.0 100")).toThrow(BadInputError);
    expect(() => readTickets("枠連 9-1 5.0 100")).toThrow(BadInputError);
    expect(() => readTickets("馬連 1-2 0.9 100")).toThrow(BadInputError);
    expect(() => readTickets("単勝 1")).toThrow(BadInputError);
    expect(() => readTickets("# only comment")).toThrow(BadInputError);
  });

  it("validates structured field specs", () => {
    const specs: FieldSpec[] = [
      { name: "p", label: "勝率", type: "percent", default: "20", low: 0.1, high: 99.9, unit: "%" },
      { name: "n", label: "回数", type: "integer", default: "10", low: 1, high: 100, unit: "回" },
      { name: "mode", label: "方式", type: "choice", default: "a", options: [["a", "A"], ["b", "B"]] },
    ];
    expect(parseInputs(specs, { p: "25%", n: "1,00", mode: "b" })).toEqual({
      p: 0.25,
      n: 100,
      mode: "b",
    });
    expect(parseInputs(specs, { p: "２５．５％", n: "１，００", mode: "a" })).toEqual({
      p: 0.255,
      n: 100,
      mode: "a",
    });
    expect(() => parseInputs(specs, { n: "10.5" })).toThrow(BadInputError);
    expect(() => parseInputs(specs, { p: "100" })).toThrow(BadInputError);
    expect(() => parseInputs(specs, { mode: "z" })).toThrow(BadInputError);
  });

  it("parses runners with neutral proportional normalization and validates chances", () => {
    const basic = readRunners("1 2.0\n2 2.0\n3 4.0", false);
    expect(basic[0].market).toBeCloseTo(0.4, 12);
    expect(basic[2].market).toBeCloseTo(0.2, 12);
    expect(basic[0].typed).toBe(false);

    const typed = readRunners("# memo\n１ 2.5 50%\n２ 4.0 50%", true);
    expect(typed[0].p).toBeCloseTo(0.5, 12);
    expect(typed[0].typed).toBe(true);

    expect(() => readRunners("1 2.5", false)).toThrow(BadInputError);
    expect(() => readRunners("1 2.5 50\n1 4.0 50", true)).toThrow(BadInputError);
    expect(() => readRunners("1 2.5\n2 4.0", true)).toThrow(BadInputError);
    expect(() => readRunners("1 2.5 50\n2 4.0", false)).toThrow(BadInputError);
    expect(() => readRunners("1 2.5 80\n2 4.0 80", true)).toThrow(BadInputError);
  });
});

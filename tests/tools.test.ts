import { describe, expect, it } from "vitest";
import { renderChartHtml } from "../src/client/chart";
import { buildQueryString } from "../src/lib/storage";
import { getDefaultRawInputs, getToolBySlug, runTool, TOOLS } from "../src/lib/tools";
import { lineChart } from "../src/lib/types";
import { BadInputError } from "../src/lib/types";

describe("tools", () => {
  it("runs all 7 Rust/WASM tools cleanly on default inputs and renders charts", () => {
    expect(TOOLS).toHaveLength(7);
    for (const tool of TOOLS) {
      const defaults = getDefaultRawInputs(tool);
      const result = runTool(tool, defaults);
      expect(result.summary.length).toBeGreaterThan(0);
      expect(result.facts.length).toBeGreaterThan(0);
      expect(result.tables.length).toBeGreaterThan(0);
      expect(result.charts.length).toBeGreaterThan(0);
      expect(tool.algorithm.length).toBeGreaterThan(0);
      expect(tool.guide.specs.length).toBeGreaterThan(0);
      for (const chart of result.charts) {
        const html = renderChartHtml(chart);
        expect(html).toContain(chart.title);
      }
    }
  });

  it("validates error paths and edge cases on the 7 quant/WASM tools", () => {
    const devig = getToolBySlug("devig")!;
    expect(devig.usesWasm).toBe(true);
    const devigRes = runTool(devig, { runners: "1 2.0\n2 2.0" });
    expect(devigRes.facts[1].value).toBeCloseTo(1.0, 6);

    const pcvar = getToolBySlug("portfolio-cvar")!;
    expect(() =>
      runTool(pcvar, {
        runners: "1 2.0 50\n2 2.0 50",
        bets: "単勝 1 2.0",
        bank: "100000",
        maxRace: "5",
        errScale: "10",
        risk: "1.0",
        harville: "standard",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(pcvar, {
        runners: "1 2.5 50\n2 4.0 30\n3 6.0 20",
        bets: "枠連 1-2 5.0",
        bank: "100000",
        maxRace: "5",
        errScale: "10",
        risk: "1.0",
        harville: "standard",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(pcvar, {
        runners: "1 2.5 50\n2 4.0 30\n3 6.0 20",
        bets: "複勝 1 1.5",
        bank: "100000",
        maxRace: "5",
        errScale: "10",
        risk: "1.0",
        harville: "standard",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(pcvar, {
        runners: "1 2.5 50\n2 4.0 30\n3 6.0 20",
        bets: "ワイド 1-2 2.0",
        bank: "100000",
        maxRace: "5",
        errScale: "10",
        risk: "1.0",
        harville: "standard",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(pcvar, {
        runners: "1 2.0 40\n2 3.0 30\n3 5.0 20\n4 10.0 10",
        bets: "複勝 1 1.5",
        bank: "100000",
        maxRace: "5",
        errScale: "10",
        risk: "1.0",
        harville: "standard",
      }),
    ).toThrow(BadInputError);
    const wide4 = runTool(pcvar, {
      runners: "1 2.0 40\n2 3.0 30\n3 5.0 20\n4 10.0 10",
      bets: "ワイド 1-2 2.0",
      bank: "100000",
      maxRace: "5",
      errScale: "10",
      risk: "1.0",
      harville: "standard",
    });
    expect(wide4.tables[0].rows[0][2] as number).toBeGreaterThan(0);
    const wide6 = runTool(pcvar, {
      runners: "1 2.5 30\n2 3.5 25\n3 6.0 15\n4 8.0 12\n5 10.0 10\n6 14.0 8",
      bets: "馬連 1-2 3.0\nワイド 1-2 2.0",
      bank: "100000",
      maxRace: "5",
      errScale: "10",
      risk: "1.0",
      harville: "standard",
    });
    const quinellaRow6 = wide6.tables[0].rows.find((r) => r[0] === "馬連 1 - 2")!;
    const wideRow6 = wide6.tables[0].rows.find((r) => r[0] === "ワイド 1 - 2")!;
    expect(wideRow6[2] as number).toBeGreaterThan(quinellaRow6[2] as number);
    const noEdgePcvar = runTool(pcvar, {
      runners: "1 2.5 38\n2 4.0 21\n3 6.5 13\n4 9.0 9\n5 14 6\n6 21 5\n7 33 4\n8 40 4",
      bets: "単勝 1 1.5",
      bank: "100000",
      maxRace: "5",
      errScale: "10",
      risk: "1.0",
      harville: "standard",
    });
    expect(noEdgePcvar.summary).toContain("買わないのが最適");

    const roiCi = getToolBySlug("roi-ci")!;
    expect(() =>
      runTool(roiCi, { n: "2", paid: "100 200 300", draws: "4000" }),
    ).toThrow(BadInputError);

    const bestOfN = getToolBySlug("best-of-n")!;
    expect(() =>
      runTool(bestOfN, {
        rules: "100",
        n: "200",
        odds: "1.5",
        nullRoi: "160",
        alike: "20",
        seen: "180",
      }),
    ).toThrow(BadInputError);
    const bnQs = buildQueryString(bestOfN.inputs, {
      rules: "200",
      n: "300",
      odds: "8.0",
      nullRoi: "100",
      alike: "30",
      seen: "125",
    });
    expect(bnQs).toBe("null=100");

    const sprt = getToolBySlug("sprt")!;
    expect(() =>
      runTool(sprt, {
        n: "100",
        hits: "101",
        odds: "5.2",
        bad: "80",
        good: "110",
        alpha: "5",
        beta: "10",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(sprt, {
        n: "100",
        hits: "20",
        odds: "5.2",
        bad: "110",
        good: "80",
        alpha: "5",
        beta: "10",
      }),
    ).toThrow(BadInputError);

    const cl = getToolBySlug("conditional-logit")!;
    expect(cl.usesWasm).toBe(true);
    expect(runTool(cl, getDefaultRawInputs(cl)).summary).toContain("収束");
    expect(() =>
      runTool(cl, {
        ...getDefaultRawInputs(cl),
        corr: "99.8",
      }),
    ).toThrow(BadInputError);

    const leak = getToolBySlug("leakage")!;
    expect(leak.usesWasm).toBe(true);
    expect(() =>
      runTool(leak, {
        ...getDefaultRawInputs(leak),
        jockeys: "10",
        runners: "12",
      }),
    ).toThrow(BadInputError);
  });

  it("renders line chart legends without a misleading trailing-value max label", () => {
    const html = renderChartHtml(
      lineChart(
        "推移",
        [1, 2, 3],
        [
          ["系列A", [10, 50, 20]],
          ["系列B", [5, 15, 30]],
        ],
      ),
    );
    expect(html).toContain("系列A");
    expect(html).toContain("系列B");
    expect(html).not.toContain("最大");
  });
});

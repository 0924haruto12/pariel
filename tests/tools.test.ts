import { describe, expect, it } from "vitest";
import { renderChartHtml } from "../src/client/chart";
import { buildQueryString, readQueryInputs } from "../src/lib/storage";
import { getDefaultRawInputs, getToolBySlug, runTool, TOOLS } from "../src/lib/tools";
import { lineChart } from "../src/lib/types";
import { BadInputError } from "../src/lib/types";

describe("tools", () => {
  it("runs all 10 tools cleanly on default inputs and renders charts", () => {
    expect(TOOLS).toHaveLength(10);
    for (const tool of TOOLS) {
      const defaults = getDefaultRawInputs(tool);
      const result = runTool(tool, defaults);
      expect(result.summary.length).toBeGreaterThan(0);
      expect(result.facts.length).toBeGreaterThan(0);
      expect(result.tables.length).toBeGreaterThan(0);
      expect(result.charts.length).toBeGreaterThan(0);
      for (const chart of result.charts) {
        const html = renderChartHtml(chart);
        expect(html).toContain(chart.title);
      }
      const share = tool.shareText(result, defaults);
      expect(share).toContain("PARIEL");
      expect(share).not.toContain("%%");
    }
  });

  it("handles dutch warning when synthetic odds < 1 and tight budget error", () => {
    const dutch = getToolBySlug("dutch")!;
    const bad = runTool(dutch, { odds: "1.5 1.5", budget: "1000" });
    expect(bad.facts[0].tone).toBe("bad");
    expect(bad.notes.join("")).toContain("1倍を下回る");
    expect(() => runTool(dutch, { odds: "2.0 3.0 4.0", budget: "200" })).toThrow(
      BadInputError,
    );
  });

  it("detects torigami and clean portfolios", () => {
    const torigami = getToolBySlug("torigami")!;
    const hit = runTool(torigami, {
      bets: "馬連 1-2 1.8 500\n馬連 1-3 5.0 500",
    });
    expect(hit.summary).toContain("1点がトリガミ");
    const clean = runTool(torigami, {
      bets: "馬連 1-2 4.0 500\n馬連 1-3 4.0 500",
    });
    expect(clean.summary).toBe("トリガミになる買い目はありません。");
  });

  it("handles kelly with no edge and extreme edge", () => {
    const kelly = getToolBySlug("kelly")!;
    const noEdge = runTool(kelly, {
      p: "20",
      odds: "4.0",
      bank: "100000",
      fraction: "0.25",
    });
    expect(noEdge.summary).toContain("賭けないのが最善");
    expect(noEdge.tables).toHaveLength(0);

    const bigEdge = runTool(kelly, {
      p: "80",
      odds: "5.0",
      bank: "100000",
      fraction: "1",
    });
    expect(bigEdge.tables[0].rows[3][3]).toBeNull(); // 1.5x full kelly >= 100%
  });

  it("validates win5-optimize race count and zero-hit cases", () => {
    const win5 = getToolBySlug("win5-optimize")!;
    expect(() =>
      runTool(win5, { races: "50 30\n50 30\n50 30", budget: "10000" }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(win5, {
        races: "60 50\n50 30\n50 30\n50 30\n50 30",
        budget: "10000",
      }),
    ).toThrow(BadInputError);
    expect(() =>
      runTool(win5, {
        races: "0\n50\n50\n50\n50",
        budget: "10000",
      }),
    ).toThrow(BadInputError);
  });

  it("validates luck hits <= n and maps query param nullRoi <-> null", () => {
    const luck = getToolBySlug("luck")!;
    expect(() =>
      runTool(luck, { n: "10", hits: "11", odds: "5.0", nullRoi: "80" }),
    ).toThrow(BadInputError);

    const qs = buildQueryString(luck.inputs, {
      n: "300",
      hits: "48",
      odds: "5.2",
      nullRoi: "100",
    });
    expect(qs).toBe("n=300&null=100");
    expect(readQueryInputs(luck.inputs, `?${qs}`)).toEqual({
      n: "300",
      nullRoi: "100",
    });
  });

  it("validates error paths and edge cases on the 5 quant/WASM tools", () => {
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
    expect(noEdgePcvar.summary).toContain("見送りが最善");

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

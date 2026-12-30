import { calibrationDemo } from "../demos/calibration";
import { ledgerDemo } from "../demos/ledger";
import { parseInputs } from "../parse";
import type { DemoDef, RawInputs, ToolDef, ToolResult } from "../types";
import { bestOfNTool } from "./bestOfN";
import { conditionalLogitTool } from "./conditionalLogit";
import { devigTool } from "./devig";
import { leakageTool } from "./leakage";
import { portfolioCvarTool } from "./portfolioCvar";
import { roiCiTool } from "./roiCi";
import { sprtTool } from "./sprt";

export const TOOLS: ToolDef[] = [
  conditionalLogitTool,
  portfolioCvarTool,
  devigTool,
  leakageTool,
  roiCiTool,
  bestOfNTool,
  sprtTool,
];

/** Rust / WASM ツールの実装ファイル（リポジトリルートからの相対パス）。 */
export const TOOL_RUST_SOURCE: Partial<Record<string, string>> = {
  "conditional-logit": "crates/pariel-core/src/optim.rs",
  "portfolio-cvar": "crates/pariel-core/src/portfolio.rs",
  devig: "crates/pariel-core/src/devig.rs",
  leakage: "crates/pariel-core/src/leakage.rs",
  "roi-ci": "crates/pariel-core/src/bootstrap.rs",
  "best-of-n": "crates/pariel-core/src/stats.rs",
  sprt: "crates/pariel-core/src/stats.rs",
};

const TOOL_MAP = new Map<string, ToolDef>(TOOLS.map((t) => [t.slug, t]));

export function getToolBySlug(slug: string): ToolDef | undefined {
  return TOOL_MAP.get(slug);
}

const NOTE_DEMOS: DemoDef[] = [calibrationDemo, ledgerDemo];

/** ツールのほか、技術ノート専用のデモも探す。 */
export function getDemoBySlug(slug: string): DemoDef | undefined {
  return getToolBySlug(slug) ?? NOTE_DEMOS.find((demo) => demo.slug === slug);
}

export function getDefaultRawInputs(tool: DemoDef): RawInputs {
  const raw: RawInputs = {};
  for (const spec of tool.inputs) {
    raw[spec.name] = spec.default;
  }
  return raw;
}

export function runTool(tool: DemoDef, raw: RawInputs): ToolResult {
  const parsed = parseInputs(tool.inputs, raw);
  return tool.run(parsed);
}

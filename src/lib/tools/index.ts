import { leakageDemo } from "../demos/leakage";
import { parseInputs } from "../parse";
import type { DemoDef, RawInputs, ToolDef, ToolResult } from "../types";
import { bestOfNTool } from "./bestOfN";
import { devigTool } from "./devig";
import { dutchTool } from "./dutch";
import { kellyTool } from "./kelly";
import { luckTool } from "./luck";
import { portfolioCvarTool } from "./portfolioCvar";
import { roiCiTool } from "./roiCi";
import { sprtTool } from "./sprt";
import { torigamiTool } from "./torigami";
import { win5OptimizeTool } from "./win5Optimize";

export const TOOLS: ToolDef[] = [
  // Quant & verification tools powered by Rust / WebAssembly (5)
  devigTool,
  portfolioCvarTool,
  roiCiTool,
  bestOfNTool,
  sprtTool,
  // Core general calculators (5)
  dutchTool,
  torigamiTool,
  kellyTool,
  win5OptimizeTool,
  luckTool,
];

/** Rust / WASM ツールの実装ファイル（リポジトリルートからの相対パス）。 */
export const TOOL_RUST_SOURCE: Partial<Record<string, string>> = {
  devig: "crates/pariel-core/src/devig.rs",
  "portfolio-cvar": "crates/pariel-core/src/portfolio.rs",
  "roi-ci": "crates/pariel-core/src/bootstrap.rs",
  "best-of-n": "crates/pariel-core/src/stats.rs",
  sprt: "crates/pariel-core/src/stats.rs",
};

export const CORE_TOOLS: ToolDef[] = TOOLS.filter((t) => t.tier === "core");
export const QUANT_TOOLS: ToolDef[] = TOOLS.filter((t) => t.tier === "quant");

const TOOL_MAP = new Map<string, ToolDef>(TOOLS.map((t) => [t.slug, t]));

export function getToolBySlug(slug: string): ToolDef | undefined {
  return TOOL_MAP.get(slug);
}

/** ツールのほか、技術ノート専用のデモも探す。 */
export function getDemoBySlug(slug: string): DemoDef | undefined {
  return slug === leakageDemo.slug ? leakageDemo : getToolBySlug(slug);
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

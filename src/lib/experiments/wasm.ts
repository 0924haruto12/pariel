/** 技術ノート08の数値。ファイルの中身と、2つの実装の差は、ページを作るときに調べる。 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { engineGap } from "../goldenCheck";
import { getDefaultRawInputs, runTool, TOOLS } from "../tools";
import type { ToolResult } from "../types";
import { withWasm } from "../wasmAtBuild";

const bytes = readFileSync(resolve(process.cwd(), "src/wasm/pariel_core_bg.wasm"));

export interface SectionRow {
  name: string;
  size: number;
  /** 中に入っている項目の数。数を持たない区画は null */
  count: number | null;
}

export interface WasmFile {
  size: number;
  gzip: number;
  brotli: number;
  sections: SectionRow[];
  imports: string[];
  exports: number;
}

const SECTION_NAMES = [
  "custom", "type", "import", "function", "table", "memory", "global", "export", "start", "element", "code", "data", "data count",
];

/** 仕様どおりに先頭から読み、区画ごとの大きさを調べる。 */
export function inspectWasm(): WasmFile {
  let at = 8; // 目印の4バイトと、版の4バイト
  const readNumber = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[at++];
      value |= (byte & 0x7f) << shift;
      if (byte < 0x80) return value >>> 0;
    }
  };
  const sections: SectionRow[] = [];
  while (at < bytes.length) {
    const id = bytes[at++];
    const size = readNumber();
    const end = at + size;
    const count = [1, 2, 3, 7, 10, 11].includes(id) ? readNumber() : null;
    sections.push({ name: SECTION_NAMES[id], size, count });
    at = end;
  }
  const module = new WebAssembly.Module(bytes);
  return {
    size: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    brotli: brotliCompressSync(bytes).length,
    sections,
    imports: WebAssembly.Module.imports(module).map((e) => e.name),
    exports: WebAssembly.Module.exports(module).length,
  };
}

/** 結果の中の数値を、順番に並べる。 */
function numbersOf(result: ToolResult): number[] {
  return [...result.facts.map((f) => f.value), ...result.tables.flatMap((t) => t.rows.flat())].filter(
    (v): v is number => typeof v === "number",
  );
}

export interface EngineRow {
  tool: string;
  values: number;
  same: number;
  gap: number;
}

/** 7つのツールの初期値を、WASMとTypeScriptの両方で計算して比べる。 */
export function engineGaps(): EngineRow[] {
  return TOOLS.map((tool) => {
    const raw = getDefaultRawInputs(tool);
    const a = numbersOf(withWasm(() => runTool(tool, raw)));
    const b = numbersOf(runTool(tool, raw));
    if (a.length !== b.length) throw new Error(`${tool.slug}: 値の数が違います`);
    const gaps = a.map((v, i) => (v === b[i] ? 0 : engineGap(v, b[i])));
    return { tool: tool.shortTitle, values: a.length, same: a.filter((v, i) => v === b[i]).length, gap: Math.max(...gaps) };
  });
}

/** 大きな計算の前後で、WASMのメモリと、前に作った配列がどうなるか。 */
export function memoryGrowth(): { before: number; after: number; oldLength: number; newLength: number } {
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    "./pariel_core_bg.js": { __wbindgen_init_externref_table: () => {} },
  });
  const memory = exports.memory as WebAssembly.Memory;
  const simulate = exports.simulate_paths as (...args: Array<number | bigint>) => [number, number];
  const free = exports.__wbindgen_free as (at: number, size: number, align: number) => void;
  const before = memory.buffer.byteLength;
  const old = new Uint8Array(memory.buffer);
  const [pointer, length] = simulate(2000, 1000, 8, 0.8, 1n);
  free(pointer, length * 4, 4);
  return { before, after: memory.buffer.byteLength, oldLength: old.length, newLength: length };
}

/** scripts/bench-wasm.mjs の結果（2026-12-30、Node.js v24.21.0、Apple M5）。単位はミリ秒。 */
export const MEASURED: Array<{ label: string; wasm: number; ts: number }> = [
  { label: "損益の経路", wasm: 0.334, ts: 2.2 },
  { label: "リークの実験", wasm: 8.32, ts: 43.4 },
  { label: "信頼区間", wasm: 1.49, ts: 5.72 },
  { label: "資金配分", wasm: 0.522, ts: 7.81 },
  { label: "条件付きロジット", wasm: 0.593, ts: 1.35 },
  { label: "逐次検定", wasm: 0.000488, ts: 0.000681 },
  { label: "控除率の除去", wasm: 0.019, ts: 0.0143 },
  { label: "最高値の期待値", wasm: 0.484, ts: 0.348 },
];

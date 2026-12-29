export class BadInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadInputError";
  }
}

export type ValueKind =
  | "s"
  | "i"
  | "f1"
  | "f2"
  | "f3"
  | "f4"
  | "e"
  | "p"
  | "x"
  | "y"
  | "d"
  | "r";

export type Tone = "" | "ok" | "bad";

export type CellValue = string | number | null;

export interface Fact {
  label: string;
  value: CellValue;
  kind: ValueKind;
  note: string;
  tone: Tone;
  unit: string;
  goldenKey?: string;
}

export interface TableHead {
  label: string;
  kind: ValueKind;
  goldenKey?: string;
}

export interface Table {
  title: string;
  head: TableHead[];
  rows: CellValue[][];
  note: string;
}

export interface BarChartRow {
  label: string;
  value: number | null;
  low?: number | null;
  high?: number | null;
  /** 棒の色。省くと、最大の値だけを強調する */
  tone?: BarTone;
}

export type BarTone = "std" | "peak" | "bad";

export interface BarChartSpec {
  type: "bar";
  title: string;
  rows: BarChartRow[];
  kind: ValueKind;
  mark: number | null;
  markName: string;
}

export interface LineSeries {
  name: string;
  values: Array<number | null>;
}

export interface LineBand {
  name: string;
  low: Array<number | null>;
  high: Array<number | null>;
}

export interface LineChartSpec {
  type: "line";
  title: string;
  x: Array<number | string>;
  series: LineSeries[];
  xName: string;
  kind: ValueKind;
  mark: number | null;
  markName: string;
  bands: LineBand[];
}

export type ChartSpec = BarChartSpec | LineChartSpec;

export interface ToolResult {
  summary: string;
  facts: Fact[];
  tables: Table[];
  charts: ChartSpec[];
  notes: string[];
}

export interface BaseFieldSpec {
  name: string;
  queryKey?: string;
  label: string;
  default: string;
  note?: string;
  optional?: boolean;
  unit?: string;
}

export interface NumberFieldSpec extends BaseFieldSpec {
  type: "number" | "integer" | "percent";
  low?: number;
  high?: number;
  step?: string;
  placeholder?: string;
}

export interface ChoiceFieldSpec extends BaseFieldSpec {
  type: "choice";
  options: Array<[string, string]>;
}

export interface TextFieldSpec extends BaseFieldSpec {
  type: "text" | "lines";
  size?: number;
  rows?: number;
  placeholder?: string;
  inputMode?: "text" | "decimal";
}

export interface RunnersFieldSpec extends BaseFieldSpec {
  type: "runners";
  need: boolean;
  rows?: number;
  placeholder?: string;
}

export type FieldSpec =
  | NumberFieldSpec
  | ChoiceFieldSpec
  | TextFieldSpec
  | RunnersFieldSpec;

export type RawInputs = Record<string, string>;
export type ParsedInputs = Record<string, string | number | null>;

export interface RunnerInput {
  no: number;
  odds: number;
  p: number;
  market: number;
  typed: boolean;
}

export interface ToolSpecItem {
  label: string;
  detail: string;
}

export interface ToolGuide {
  overview: string[];
  formula: string;
  formulaNote: string;
  pitfalls: string[];
  specs: ToolSpecItem[];
}

/** 入力欄と計算を持つ、画面に埋め込めるデモ。 */
export interface DemoDef {
  slug: string;
  usesWasm?: boolean;
  inputs: FieldSpec[];
  run: (parsed: ParsedInputs) => ToolResult;
}

export interface ToolDef extends DemoDef {
  id: string;
  category: string;
  group: "optimization" | "verification";
  algorithm: string;
  title: string;
  shortTitle: string;
  about: string;
  seoTitle: string;
  seoDescription: string;
  keywords: string[];
  guide: ToolGuide;
}

export type TicketKind =
  | "win"
  | "place"
  | "bracket"
  | "quinella"
  | "wide"
  | "exacta"
  | "trio"
  | "trifecta";

export interface TicketInput {
  kind: TicketKind;
  horses: number[];
  odds: number;
  stake: number;
}

export function fact(
  label: string,
  value: CellValue,
  kind: ValueKind = "s",
  note = "",
  tone: Tone = "",
  unit = "",
  goldenKey?: string,
): Fact {
  return goldenKey === undefined
    ? { label, value, kind, note, tone, unit }
    : { label, value, kind, note, tone, unit, goldenKey };
}

export function table(
  head: Array<[string, ValueKind] | [string, ValueKind, string]>,
  rows: CellValue[][],
  title = "",
  note = "",
): Table {
  return {
    title,
    head: head.map(([label, kind, goldenKey]) =>
      goldenKey === undefined ? { label, kind } : { label, kind, goldenKey },
    ),
    rows,
    note,
  };
}

export function barChart(
  title: string,
  rows: BarChartRow[],
  kind: ValueKind = "p",
  mark: number | null = null,
  markName = "",
): BarChartSpec {
  return { type: "bar", title, rows, kind, mark, markName };
}

export function lineChart(
  title: string,
  x: Array<number | string>,
  series: Array<[string, Array<number | null>]>,
  xName = "",
  kind: ValueKind = "f2",
  mark: number | null = null,
  markName = "",
  bands: LineBand[] = [],
): LineChartSpec {
  return {
    type: "line",
    title,
    x,
    series: series.map(([name, values]) => ({ name, values })),
    xName,
    kind,
    mark,
    markName,
    bands,
  };
}

export function answer(
  summary: string,
  facts: Fact[] = [],
  tables: Table[] = [],
  charts: ChartSpec[] = [],
  notes: string[] = [],
): ToolResult {
  return { summary, facts, tables, charts, notes };
}

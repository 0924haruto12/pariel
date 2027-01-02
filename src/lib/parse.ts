import {
  BadInputError,
  type FieldSpec,
  type NumberFieldSpec,
  type ParsedInputs,
  type RawInputs,
  type RunnerInput,
  type TicketInput,
  type TicketKind,
} from "./types";

const KIND_JA: Record<TicketKind, string> = {
  win: "単勝",
  place: "複勝",
  bracket: "枠連",
  quinella: "馬連",
  wide: "ワイド",
  exacta: "馬単",
  trio: "三連複",
  trifecta: "三連単",
};

const ORDERED: ReadonlySet<TicketKind> = new Set(["exacta", "trifecta"]);

const SIZE: Record<TicketKind, number> = {
  win: 1,
  place: 1,
  bracket: 2,
  quinella: 2,
  wide: 2,
  exacta: 2,
  trio: 3,
  trifecta: 3,
};

const LIMIT = 40_000;

const KIND_WORDS: Record<string, TicketKind> = {
  単勝: "win",
  単: "win",
  複勝: "place",
  複: "place",
  枠連: "bracket",
  馬連: "quinella",
  ワイド: "wide",
  馬単: "exacta",
  三連複: "trio",
  "3連複": "trio",
  三連単: "trifecta",
  "3連単": "trifecta",
};

const FULLWIDTH_MAP: Record<string, string> = {
  "０": "0",
  "１": "1",
  "２": "2",
  "３": "3",
  "４": "4",
  "５": "5",
  "６": "6",
  "７": "7",
  "８": "8",
  "９": "9",
  "．": ".",
  "，": ",",
  "：": ":",
  "％": "%",
  "－": "-",
  "＞": ">",
  "→": ">",
};

const FULLWIDTH_RE = /[０-９．，：％－＞→]/g;
const SPLIT_RE = /[\s,、:：\t]+/;
const POS_RE = /^(\d+(?:\.\d+)?)(?:%|倍|円|番|人気)?$/;
const DIGITS_RE = /\d+/g;

export function normalizeText(raw: string): string {
  return raw.replace(FULLWIDTH_RE, (ch) => FULLWIDTH_MAP[ch] ?? ch);
}

/** Split one line into tokens after full-width normalization. */
export function tokens(line: string): string[] {
  const normalized = normalizeText(line).trim();
  if (!normalized) return [];
  return normalized.split(SPLIT_RE).filter((t) => t.length > 0);
}

function parseFiniteFloat(raw: string): number {
  if (!raw) return Number.NaN;
  return Number(raw);
}

function positive(token: string, what: string, line: string): number {
  const match = POS_RE.exec(token);
  if (!match) {
    throw new BadInputError(`${what}を読み取れません：「${line.trim().slice(0, 40)}」`);
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    throw new BadInputError(`${what}を読み取れません：「${line.trim().slice(0, 40)}」`);
  }
  return value;
}

/** Parse space/comma/newline separated numbers with optional trailing %, 倍, 円. */
export function numbers(
  raw: string,
  what = "数字",
  low: number | null = null,
  high: number | null = null,
): number[] {
  const found: number[] = [];
  for (const token of tokens(raw.replaceAll("\n", " "))) {
    const cleaned = token.replace(/[%倍円]+$/, "");
    const value = parseFiniteFloat(cleaned);
    if (!Number.isFinite(value)) {
      throw new BadInputError(`${what}を読み取れません：「${token.slice(0, 20)}」`);
    }
    if ((low !== null && value < low) || (high !== null && value > high)) {
      throw new BadInputError(`${what}が許容範囲外です：「${token.slice(0, 20)}」`);
    }
    found.push(value);
  }
  if (found.length === 0) {
    throw new BadInputError(`${what}を1つ以上入力してください。`);
  }
  return found;
}

/**
 * Parse lines of runners: "馬番 オッズ [勝率(%)]".
 * Uses neutral proportional normalization (exponent 1.0) when win chances are omitted.
 */
export function readRunners(raw: string, needChance: boolean): RunnerInput[] {
  const found: Array<{ no: number; odds: number; p: number | null }> = [];
  let typed = 0;

  for (const line of raw.split(/\r?\n/)) {
    const parts = tokens(line);
    if (parts.length === 0 || line.trimStart().startsWith("#")) {
      continue;
    }
    if (parts.length < 2) {
      throw new BadInputError(
        `馬番とオッズを並べて入力してください：「${line.trim().slice(0, 40)}」`,
      );
    }
    const no = positive(parts[0], "馬番", line);
    const odds = positive(parts[1], "オッズ", line);
    if (!Number.isInteger(no) || no < 1 || no > 28) {
      throw new BadInputError(`馬番を読み取れません：「${line.trim().slice(0, 40)}」`);
    }
    if (odds < 1) {
      throw new BadInputError(
        `オッズは1.0倍以上で入力してください：「${line.trim().slice(0, 40)}」`,
      );
    }
    const chance = parts.length > 2 ? positive(parts[2], "勝率", line) / 100 : null;
    if (chance !== null) typed += 1;
    found.push({ no, odds, p: chance });
  }

  if (found.length < 2) {
    throw new BadInputError("出走馬を2頭以上入力してください。");
  }
  if (found.length > 28 || new Set(found.map((r) => r.no)).size !== found.length) {
    throw new BadInputError("馬番が重複しているか、頭数が上限（28頭）を超えています。");
  }
  if ((typed !== 0 && typed !== found.length) || (needChance && typed === 0)) {
    throw new BadInputError(
      needChance
        ? "勝率はすべての馬に入力してください。"
        : "勝率はすべての馬に入力するか、すべて省略してください。",
    );
  }

  const rawInv = found.map((r) => 1 / r.odds);
  const invSum = rawInv.reduce((sum, v) => sum + v, 0);
  const fair = rawInv.map((v) => v / invSum);

  const probTotal =
    typed > 0 ? found.reduce((sum, r) => sum + (r.p ?? 0), 0) : 1.0;
  if (typed > 0 && (probTotal < 0.8 || probTotal > 1.2)) {
    throw new BadInputError(
      `勝率の合計が ${Math.round(100 * probTotal)}% です。全頭の合計が100%前後（80〜120%）になるよう入力してください。`,
    );
  }

  return found.map((r, i) => ({
    no: r.no,
    odds: r.odds,
    market: fair[i],
    p: typed > 0 ? (r.p ?? 0) / probTotal : fair[i],
    typed: typed > 0,
  }));
}

/** Parse lines such as "馬連 1-2 12.3 500" (stake defaults to 100 yen). */
export function readTickets(raw: string, needOdds = true): TicketInput[] {
  const found: TicketInput[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const parts = tokens(line);
    if (parts.length === 0 || line.trimStart().startsWith("#")) {
      continue;
    }
    const kind = KIND_WORDS[parts[0]];
    if (!kind || parts.length < (needOdds ? 3 : 2)) {
      throw new BadInputError(
        `「券種 組み合わせ${needOdds ? " オッズ" : ""} 金額」の順で入力してください：「${line.trim().slice(0, 40)}」`,
      );
    }
    const matches = parts[1].match(DIGITS_RE) ?? [];
    let horses = matches.map((h) => Number.parseInt(h, 10));
    const uniqueCount = new Set(horses).size;
    const maxNo = kind === "bracket" ? 8 : 28;
    if (
      horses.length !== SIZE[kind] ||
      (kind !== "bracket" && uniqueCount !== horses.length) ||
      horses.includes(0) ||
      horses.some((h) => h > maxNo)
    ) {
      throw new BadInputError(
        `組み合わせを読み取れません：「${line.trim().slice(0, 40)}」`,
      );
    }
    horses = ORDERED.has(kind) ? horses : [...horses].sort((a, b) => a - b);
    const odds = needOdds ? positive(parts[2], "オッズ", line) : 1.0;
    if (needOdds && odds < 1) {
      throw new BadInputError(
        `オッズは1.0倍以上で入力してください：「${line.trim().slice(0, 40)}」`,
      );
    }
    const moneyParts = parts.slice(needOdds ? 3 : 2);
    const stake =
      moneyParts.length > 0 ? positive(moneyParts[0], "金額", line) : 100;
    found.push({ kind, horses, odds, stake });
  }
  if (found.length === 0) {
    throw new BadInputError("買い目を1つ以上入力してください。");
  }
  if (found.length > 400) {
    throw new BadInputError("買い目は400点までにしてください。");
  }
  return found;
}

export function ticketName(kind: TicketKind, horses: number[]): string {
  const sep = ORDERED.has(kind) ? " > " : " - ";
  return `${KIND_JA[kind]} ${horses.join(sep)}`;
}

function readNumberValue(raw: string, spec: NumberFieldSpec): number {
  const cleaned = normalizeText(raw).replaceAll(",", "").trim().replace(/%$/, "");
  const value = parseFiniteFloat(cleaned);
  if (!Number.isFinite(value)) {
    throw new BadInputError(`「${spec.label}」は数値で入力してください。`);
  }
  const unit = spec.unit ?? "";
  if (spec.low !== undefined && value < spec.low) {
    throw new BadInputError(
      `「${spec.label}」は ${spec.low}${unit} 以上にしてください。`,
    );
  }
  if (spec.high !== undefined && value > spec.high) {
    throw new BadInputError(
      `「${spec.label}」は ${spec.high}${unit} 以下にしてください。`,
    );
  }
  return value;
}

export function readField(
  spec: FieldSpec,
  rawInput: string | number | null | undefined,
): string | number | null {
  const raw = rawInput === null || rawInput === undefined ? "" : String(rawInput).trim();
  const limit =
    spec.type === "text" || spec.type === "lines" ? (spec.size ?? LIMIT) : LIMIT;
  if (raw.length > limit) {
    throw new BadInputError(`「${spec.label}」が長すぎます。`);
  }
  if (!raw) {
    if (spec.optional) return null;
    if (spec.type !== "choice") {
      throw new BadInputError(`「${spec.label}」を入力してください。`);
    }
  }
  if (spec.type === "number") {
    return readNumberValue(raw, spec);
  }
  if (spec.type === "percent") {
    return readNumberValue(raw, spec) / 100;
  }
  if (spec.type === "integer") {
    const value = readNumberValue(raw, spec);
    if (!Number.isInteger(value)) {
      throw new BadInputError(`「${spec.label}」は整数で入力してください。`);
    }
    return value;
  }
  if (spec.type === "choice") {
    const allowed = new Set(spec.options.map(([value]) => value));
    const chosen = raw || spec.default;
    if (!allowed.has(chosen)) {
      throw new BadInputError(`「${spec.label}」の選択値が正しくありません。`);
    }
    return chosen;
  }
  return raw;
}

export function parseInputs(
  specs: FieldSpec[],
  rawMap: RawInputs,
): ParsedInputs {
  const parsed: ParsedInputs = {};
  for (const spec of specs) {
    const raw = Object.prototype.hasOwnProperty.call(rawMap, spec.name)
      ? rawMap[spec.name]
      : spec.default;
    parsed[spec.name] = readField(spec, raw);
  }
  return parsed;
}

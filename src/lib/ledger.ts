/** ハッシュでつないだ台帳。技術ノート07の本文、デモ、実験で共通に使う。 */
import { sha256 } from "./sha256";

export interface Entry {
  fields: string[];
  /** 1つ前の行のハッシュ */
  prev: string;
  hash: string;
}

/** 最初の行の「1つ前」に使う、決まった値。 */
export const GENESIS = "0".repeat(64);

/** 項目ごとに、UTF-8での長さを先に書いてつなぐ。項目の切れ目がずれても、同じ文字列にならない。 */
export function encode(fields: string[]): string {
  return fields.map((f) => `${new TextEncoder().encode(f).length}:${f}`).join("");
}

export function entryHash(prev: string, fields: string[]): string {
  return sha256(encode([prev, ...fields]));
}

export function append(ledger: Entry[], fields: string[]): Entry[] {
  const prev = ledger.at(-1)?.hash ?? GENESIS;
  return [...ledger, { fields, prev, hash: entryHash(prev, fields) }];
}

export type Problem = "content" | "link" | "head";

export interface Verdict {
  ok: boolean;
  /** 最初に合わなくなった行（0から数える）。最後のハッシュだけが違うときは行数と同じ */
  at: number | null;
  problem: Problem | null;
}

/** 先頭から順に確かめる。savedHead は、台帳の外に控えておいた最後のハッシュ。 */
export function verify(ledger: Entry[], savedHead?: string): Verdict {
  let prev = GENESIS;
  for (const [at, entry] of ledger.entries()) {
    if (entry.prev !== prev) return { ok: false, at, problem: "link" };
    if (entry.hash !== entryHash(prev, entry.fields)) return { ok: false, at, problem: "content" };
    prev = entry.hash;
  }
  if (savedHead !== undefined && prev !== savedHead) return { ok: false, at: ledger.length, problem: "head" };
  return { ok: true, at: null, problem: null };
}

export type Tamper = "none" | "edit" | "rehash" | "drop" | "swap" | "tail";

/** at 番目の行に、細工をする。 */
export function tamper(ledger: Entry[], how: Tamper, at: number): Entry[] {
  const edited = (entry: Entry): string[] => entry.fields.map((f, i) => (i === ODDS_FIELD ? "12.4" : f));
  switch (how) {
    case "none":
      return ledger;
    case "edit":
      return ledger.map((e, i) => (i === at ? { ...e, fields: edited(e) } : e));
    case "rehash":
      // 書き換えた行から後ろを、すべてつなぎ直す
      return ledger.reduce<Entry[]>(
        (out, e, i) => (i < at ? [...out, e] : append(out, i === at ? edited(e) : e.fields)),
        [],
      );
    case "drop":
      return ledger.filter((_, i) => i !== at);
    case "swap":
      return ledger.map((e, i) => (i === at ? (ledger[at + 1] ?? e) : i === at + 1 ? ledger[at] : e));
    case "tail":
      return ledger.slice(0, at);
  }
}

const ODDS_FIELD = 4;

/** デモと実験に使う、作り物の8件の判断。 */
export const SAMPLE_ROWS: string[][] = [
  ["2026-12-26T01:05:00Z", "1R", "3番", "0.21", "5.6", "選ぶ"],
  ["2026-12-26T01:35:00Z", "2R", "7番", "0.09", "8.8", "見送る"],
  ["2026-12-26T02:05:00Z", "3R", "1番", "0.34", "2.4", "見送る"],
  ["2026-12-26T02:35:00Z", "4R", "5番", "0.17", "7.1", "選ぶ"],
  ["2026-12-26T03:25:00Z", "5R", "2番", "0.12", "7.9", "見送る"],
  ["2026-12-26T03:55:00Z", "6R", "9番", "0.28", "4.3", "選ぶ"],
  ["2026-12-26T04:25:00Z", "7R", "4番", "0.06", "15.2", "見送る"],
  ["2026-12-26T04:55:00Z", "8R", "6番", "0.23", "5.1", "選ぶ"],
];

export function sampleLedger(): Entry[] {
  return SAMPLE_ROWS.reduce<Entry[]>(append, []);
}

/** 技術ノート07の実験。ページを作るときに、本物の SQLite を動かして結果を差し込む。 */
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { encode, sampleLedger, tamper, verify, type Tamper } from "../ledger";
import { sha256 } from "../sha256";
import schema from "../../snippets/ledger.sql?raw";

const RULE = sha256("rule v1");
const PAGE = sha256("page");
const VALUES = `'2026-12-26T01:05:00Z', '2026-12-26T01:15:00Z', '${RULE}', '${PAGE}', 3, 0.21, 5.6, 'pick'`;
const EDITED = VALUES.replace("5.6", "12.4");

function attempt(db: DatabaseSync, sql: string): string | null {
  try {
    db.exec(sql);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

function inFolder<T>(run: (folder: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), "pariel-ledger-"));
  try {
    return run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface OverwriteRow {
  label: string;
  sql: string;
  /** 更新と削除のトリガーだけの表で、行が変わったか */
  simple: boolean;
  /** このノートの表で、行が変わったか */
  final: boolean;
}

/** 行を書き換える操作を、2種類の表で試す。毎回、新しい表に1行だけ入れてから実行する。 */
export function overwriteAttempts(): OverwriteRow[] {
  // 更新と削除のトリガーだけを付けた、ふつうの表
  const simple = schema
    .replace(/CREATE TRIGGER decisions_no_replace[\s\S]*?END;/, "")
    .replaceAll("STRICT, WITHOUT ROWID", "STRICT");
  const changed = (ddl: string, sql: string): boolean => {
    const db = new DatabaseSync(":memory:");
    db.exec(ddl);
    db.exec(`INSERT INTO decisions VALUES ('a', ${VALUES})`);
    attempt(db, sql);
    const rows = db.prepare("SELECT id, odds FROM decisions").all() as Array<{ id: string; odds: number }>;
    db.close();
    return !(rows.length === 1 && rows[0].id === "a" && rows[0].odds === 5.6);
  };
  const columns = "id, taken_at, closes_at, rule_sha256, page_sha256, horse, p, odds, action";
  return [
    ["更新", "UPDATE decisions SET odds = 12.4", "UPDATE decisions SET odds = 12.4"],
    ["削除", "DELETE FROM decisions", "DELETE FROM decisions"],
    ["あれば更新", "INSERT … ON CONFLICT DO UPDATE", `INSERT INTO decisions VALUES ('a', ${VALUES}) ON CONFLICT (id) DO UPDATE SET odds = 12.4`],
    ["同じIDで置き換え", "INSERT OR REPLACE", `INSERT OR REPLACE INTO decisions VALUES ('a', ${EDITED})`],
    ["同じrowidで置き換え", "INSERT OR REPLACE（rowid を指定）", `INSERT OR REPLACE INTO decisions (rowid, ${columns}) VALUES (1, 'b', ${EDITED})`],
    ["トリガーを消して更新", "DROP TRIGGER → UPDATE", "DROP TRIGGER decisions_no_update; UPDATE decisions SET odds = 12.4"],
  ].map(([label, shown, sql]) => ({ label, sql: shown, simple: changed(simple, sql), final: changed(schema, sql) }));
}

/** 締切を過ぎた時刻、時差の書き方が違う時刻、存在しない日付を入れたときのエラー。 */
export function rejectedTimes(): {
  late: string | null;
  offset: string | null;
  missing: string | null;
  result: Array<string | null>;
  compare: number;
} {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const late = attempt(db, `INSERT INTO decisions VALUES ('a', ${VALUES.replace("T01:05", "T01:16")})`);
  const offset = attempt(db, `INSERT INTO decisions VALUES ('a', ${VALUES.replace("T01:05:00Z", "T10:05:00+09:00")})`);
  const missing = attempt(db, `INSERT INTO decisions VALUES ('a', ${VALUES.replaceAll("2026-12-26", "2026-02-30")})`);
  db.exec(`INSERT INTO decisions VALUES ('a', ${VALUES})`);
  const result = ["2026-12-26T10:40:00+09:00", "2026-12-26 01:40:00", "yesterday"].map((at) =>
    attempt(db, `INSERT INTO results VALUES ('a', 1, '${at}', 560, '速報')`),
  );
  const { value } = db.prepare("SELECT '2026-12-26T10:05:00+09:00' < '2026-12-26T01:15:00Z' AS value").get() as { value: number };
  db.close();
  return { late, offset, missing, result, compare: value };
}

export interface ResultRow {
  revision: number;
  recorded_at: string;
  paid: number;
  source: string;
}

/** 速報を入れた後に、確定した払戻しを足す。 */
export function correctionExample(): { all: ResultRow[]; current: ResultRow } {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  db.exec(`INSERT INTO decisions VALUES ('a', ${VALUES})`);
  db.exec("INSERT INTO results VALUES ('a', 1, '2026-12-26T01:22:00Z', 560, '速報'), ('a', 2, '2026-12-26T01:40:00Z', 540, '確定')");
  const columns = "revision, recorded_at, paid, source";
  const all = db.prepare(`SELECT ${columns} FROM results ORDER BY revision`).all() as unknown as ResultRow[];
  const current = db.prepare(`SELECT ${columns} FROM current_results`).get() as unknown as ResultRow;
  db.close();
  return { all, current };
}

/** 2つの接続から同時に書く。戻り値は、後から書こうとした側のエラー番号と、待った時間。 */
export function lockedWrites(): { upgrade: number; waited: number; immediate: string | null } {
  return inFolder((folder) => {
    const path = join(folder, "ledger.sqlite");
    const a = new DatabaseSync(path, { timeout: 2000 });
    a.exec("PRAGMA journal_mode = WAL; CREATE TABLE log (id INTEGER PRIMARY KEY, text TEXT)");
    const b = new DatabaseSync(path, { timeout: 2000 });
    // 読んでから書くまでの間に、別の接続が書き込む
    a.exec("BEGIN");
    a.prepare("SELECT COUNT(*) FROM log").get();
    b.exec("INSERT INTO log (text) VALUES ('b')");
    const start = performance.now();
    let upgrade = 0;
    try {
      a.exec("INSERT INTO log (text) VALUES ('a')");
    } catch (error) {
      upgrade = (error as { errcode: number }).errcode;
    }
    const waited = performance.now() - start;
    a.exec("ROLLBACK");
    // 最初から書き込みとして始めれば、読んだ内容が古くなることはない
    a.exec("BEGIN IMMEDIATE");
    a.prepare("SELECT COUNT(*) FROM log").get();
    const immediate = attempt(a, "INSERT INTO log (text) VALUES ('a')");
    a.exec("COMMIT");
    a.close();
    b.close();
    return { upgrade, waited, immediate };
  });
}

export interface CopyRow {
  label: string;
  rows: number;
  check: string;
}

/** 100行を書いた直後の台帳を、2つの方法で控える。 */
export function backupCopies(): CopyRow[] {
  return inFolder((folder) => {
    const path = join(folder, "ledger.sqlite");
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE log (id INTEGER PRIMARY KEY, text TEXT); PRAGMA wal_checkpoint(TRUNCATE)");
    const insert = db.prepare("INSERT INTO log (text) VALUES (?)");
    for (let i = 0; i < 100; i++) insert.run(`row ${i}`);
    const copied = join(folder, "copied.sqlite");
    const vacuumed = join(folder, "vacuumed.sqlite");
    copyFileSync(path, copied);
    db.exec(`VACUUM INTO '${vacuumed}'`);
    db.close();
    const read = (label: string, file: string): CopyRow => {
      const copy = new DatabaseSync(file);
      const { n } = copy.prepare("SELECT COUNT(*) AS n FROM log").get() as { n: number };
      const { integrity_check: check } = copy.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
      copy.close();
      return { label, rows: n, check };
    };
    return [read("ファイルコピー", copied), read("VACUUM INTO", vacuumed)];
  });
}

/** 項目をそのままつなぐと同じ文字列になる、別々の内容。 */
export function encodingCollision(): { a: string[]; b: string[]; plain: boolean; prefixed: [string, string] } {
  const a = ["3番", "1", "2.4"];
  const b = ["3番", "12", ".4"];
  return { a, b, plain: a.join("") === b.join(""), prefixed: [encode(a), encode(b)] };
}

export interface TamperRow {
  label: string;
  how: Tamper;
  /** 台帳だけを見て気づけるか */
  chain: boolean;
  /** 外に控えた最後のハッシュと比べれば気づけるか */
  head: boolean;
}

/** 4行目への細工に、気づけるかどうか。 */
export function tamperCases(): TamperRow[] {
  const ledger = sampleLedger();
  const head = ledger[ledger.length - 1].hash;
  const cases: Array<[string, Tamper]> = [
    ["行の中身だけを書き換える", "edit"],
    ["途中の行を削除する", "drop"],
    ["行の順番を入れ替える", "swap"],
    ["書き換えて後ろのハッシュも再計算する", "rehash"],
    ["末尾の行を削除する", "tail"],
  ];
  return cases.map(([label, how]) => {
    const touched = tamper(ledger, how, 3);
    return { label, how, chain: !verify(touched).ok, head: !verify(touched, head).ok };
  });
}

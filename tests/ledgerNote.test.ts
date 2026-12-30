/** 技術ノート07の本文が前提にしている結果。 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ledgerDemo } from "../src/lib/demos/ledger";
import {
  backupCopies,
  correctionExample,
  encodingCollision,
  lockedWrites,
  overwriteAttempts,
  rejectedTimes,
  tamperCases,
} from "../src/lib/experiments/ledger";
import { sampleLedger, verify } from "../src/lib/ledger";
import { sha256 } from "../src/lib/sha256";
import { getDefaultRawInputs, runTool } from "../src/lib/tools";

describe("07 追記専用の台帳", () => {
  it("SHA-256は、Node.jsの実装と一致する", () => {
    // 64バイトの区切りをまたぐ長さと、日本語を含める
    for (let length = 0; length <= 200; length++) {
      const text = "判a断b".repeat(60).slice(0, length);
      expect(sha256(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
    }
  });

  it("このノートの表では、トリガーを消さない限り書き換えられない", () => {
    const rows = overwriteAttempts();
    expect(rows.map((r) => r.simple)).toEqual([false, false, false, true, true, true]);
    expect(rows.map((r) => r.final)).toEqual([false, false, false, false, false, true]);
  });

  it("締切を過ぎた判断と、書き方の違う時刻、存在しない日付は入らない", () => {
    const { late, offset, missing, result, compare } = rejectedTimes();
    expect(late).toMatch(/taken_at < closes_at/);
    expect(offset).toMatch(/strftime.*taken_at/);
    expect(missing).toMatch(/strftime.*taken_at/);
    expect(result).toHaveLength(3);
    for (const error of result) expect(error).toMatch(/strftime.*recorded_at/);
    expect(compare).toBe(0);
  });

  it("訂正を足しても速報は残り、ビューは確定した値を返す", () => {
    const { all, current } = correctionExample();
    expect(all.map((r) => r.paid)).toEqual([560, 540]);
    expect(current).toEqual(all[1]);
  });

  it("読んだ後に別の接続が書くと、待たずに失敗する", () => {
    const { upgrade, waited, immediate } = lockedWrites();
    expect(upgrade).toBe(517);
    expect(waited).toBeLessThan(500);
    expect(immediate).toBeNull();
  });

  it("ファイルのコピーは行が抜けても、整合性の検査に通る", () => {
    const [copied, vacuumed] = backupCopies();
    expect(copied).toMatchObject({ rows: 0, check: "ok" });
    expect(vacuumed).toMatchObject({ rows: 100, check: "ok" });
  });

  it("長さを付けると、切れ目の違う内容を区別できる", () => {
    const { plain, prefixed } = encodingCollision();
    expect(plain).toBe(true);
    expect(prefixed[0]).not.toBe(prefixed[1]);
  });

  it("作り直しと末尾の削除は、控えと比べたときだけ気づける", () => {
    expect(verify(sampleLedger()).ok).toBe(true);
    const found = Object.fromEntries(tamperCases().map((r) => [r.how, [r.chain, r.head]]));
    expect(found).toEqual({ edit: [true, true], drop: [true, true], swap: [true, true], rehash: [false, true], tail: [false, true] });
  });

  it("デモの判定は、細工と控えの組み合わせどおりになる", () => {
    const base = getDefaultRawInputs(ledgerDemo);
    const verdict = (how: string, head: string, row = "4") => runTool(ledgerDemo, { ...base, how, head, row }).facts[0].value;
    expect(verdict("none", "yes")).toBe("問題なし");
    expect(verdict("edit", "no")).toBe("異常あり");
    expect(verdict("rehash", "no")).toBe("問題なし");
    expect(verdict("rehash", "yes")).toBe("異常あり");
    expect(verdict("tail", "no", "1")).toBe("問題なし");
    expect(verdict("tail", "yes", "1")).toBe("異常あり");
    expect(verdict("swap", "no", "7")).toBe("異常あり");
    expect(() => verdict("swap", "no", "8")).toThrow(/最後の行/);
  });
});

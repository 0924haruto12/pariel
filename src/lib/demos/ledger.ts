import { append, entryHash, sampleLedger, tamper, verify, type Entry, type Tamper } from "../ledger";
import { answer, BadInputError, fact, table, type DemoDef } from "../types";

const short = (hash: string) => hash.slice(0, 8);

const ACTIONS: Array<[Tamper, string]> = [
  ["none", "何もしない"],
  ["edit", "オッズを書き換える"],
  ["rehash", "書き換えて後続のハッシュも再計算する"],
  ["drop", "行を削除する"],
  ["swap", "次の行と入れ替える"],
  ["tail", "この行以降をすべて削除する"],
];

function statusOf(ledger: Entry[], at: number | null): string[] {
  return ledger.map((_, i) => (at === null || i < at ? "一致" : i === at ? "不一致" : "未確認"));
}

export const ledgerDemo: DemoDef = {
  slug: "ledger-demo",
  inputs: [
    { name: "how", label: "改ざんの種類", type: "choice", default: "edit", options: ACTIONS },
    { name: "row", label: "対象とする行", type: "integer", default: "4", low: 1, high: 8, unit: "行目" },
    {
      name: "head",
      label: "外部に保存した最終行のハッシュ",
      type: "choice",
      default: "no",
      options: [["no", "使わない"], ["yes", "比較する"]],
      note: "改ざん前に最終行のハッシュを別の場所へ保存しておいた場合です。",
    },
  ],
  run(parsed) {
    const how = String(parsed.how) as Tamper;
    const at = Number(parsed.row) - 1;
    const original = sampleLedger();
    if (how === "swap" && at === original.length - 1) {
      throw new BadInputError(`最後の行には次の行がないため入れ替えられません。${original.length - 1}行目までを選んでください。`);
    }
    const savedHead = original[original.length - 1].hash;
    const ledger = tamper(original, how, at);
    const useHead = parsed.head === "yes";
    const verdict = verify(ledger, useHead ? savedHead : undefined);
    const changed = how !== "none" && (ledger.length !== original.length || ledger.some((e, i) => e !== original[i]));
    const status = statusOf(ledger, verdict.at);
    const last = ledger.length > 0 ? ledger[ledger.length - 1].hash : append([], [])[0].prev;

    const reason = {
      content: `${(verdict.at ?? 0) + 1}行目で、内容から再計算したハッシュが保存済みの値と一致しません。`,
      link: `${(verdict.at ?? 0) + 1}行目が直前の行のハッシュと一致しません。`,
      head: "行どうしの連鎖は整合していますが、最終行のハッシュが外部に保存した値と異なります。",
    };
    const summary = verdict.problem
      ? `改ざんを検知できました。${reason[verdict.problem]}`
      : changed
        ? "改ざんを検知できませんでした。台帳の内部だけを見ると整合性が保たれています。"
        : "すべての行が正しくつながっています。";

    return answer(
      summary,
      [
        fact("判定", verdict.ok ? "問題なし" : "異常あり", "s", changed ? "実際には改ざんを加えています" : "改ざんはしていません", verdict.ok === changed ? "bad" : "ok"),
        fact("行数", ledger.length, "i", `元は${original.length}行`, "", "行"),
        fact("最終行のハッシュ", short(last), "s", `保存値：${short(savedHead)}`, last === savedHead ? "" : "bad"),
      ],
      [
        table(
          [["行", "i"], ["記録", "s"], ["前の行", "s"], ["保存値", "s"], ["再計算値", "s"], ["判定", "s"]],
          ledger.map((entry, i) => [
            i + 1, `${entry.fields[1]} ${entry.fields[2]} ${entry.fields[4]}倍 ${entry.fields[5]}`,
            short(entry.prev), short(entry.hash), short(entryHash(entry.prev, entry.fields)), status[i],
          ]),
          "台帳の中身",
          "「前の行」から「再計算値」まではハッシュの先頭8文字です。記録内容は説明用のサンプルです。",
        ),
      ],
    );
  },
};

import { readTickets, ticketName } from "../parse";
import { answer, barChart, fact, table, type ToolDef } from "../types";

const DEFAULT_BETS = "馬連 1-2 5.4 500\n馬連 1-3 8.1 300\n三連複 1-2-3 9.8 200";

export const torigamiTool: ToolDef = {
  slug: "torigami",
  id: "torigami",
  tier: "core",
  category: "買い目",
  title: "トリガミ検査・改善シミュレーター",
  shortTitle: "トリガミ検査",
  about: "当たっても購入総額を下回る買い目（トリガミ）を検出し、元を取るための金額や削る点数の目安を出します。",
  seoTitle: "トリガミ検査・改善シミュレーター｜PARIEL",
  seoDescription:
    "買い目・オッズ・金額を貼るだけでトリガミを自動判定。各買い目が単体で元を取るための必要金額と、払戻しの少ない順に外した場合の残り点数を即座に表示します。",
  keywords: ["トリガミ", "ガミ判定", "買い目チェック", "合成オッズ", "資金配分"],
  inputs: [
    {
      name: "bets",
      label: "買い目",
      type: "lines",
      default: DEFAULT_BETS,
      rows: 7,
      note: "1行に1点：券種 組み合わせ オッズ 金額（金額を省くと100円）。# で始まる行はメモとして無視します。",
      placeholder: "馬連 1-2 5.4 500\n馬連 1-3 8.1 300",
    },
  ],
  guide: {
    overview: [
      "せっかく的中したのに、払戻額が購入総額を下回って損になる状態を「トリガミ」と呼びます。",
      "このツールは各買い目が単独で的中したときの収支を一覧化し、トリガミになっている買い目の「最低限必要な金額」と「払戻しの低い順に削ったときに残る点数」を計算します。",
    ],
    formula: "単独的中時の収支 = オッズ × 金額 − 購入総額\n必要金額（100円単位切り上げ） = ⌈(購入総額 − 当該金額) ÷ (オッズ − 1) ÷ 100⌉ × 100",
    formulaNote:
      "必要金額は「ほかの買い目の金額を固定したまま、この1点だけで収支を0円以上にする最小額」を示します。",
    pitfalls: [
      "全体の合成オッズが1.0倍未満の場合、金額をどう調整してもトリガミをゼロにはできません。点数を減らすか、低オッズの買い目を整理してください。",
      "ワイドや単勝＋複勝のように「複数点が同時に当たる」買い方では、表でトリガミ表示でも合計払戻しはプラスになることがあります。",
    ],
    faq: [
      {
        q: "どの券種と書き方に対応していますか？",
        a: "単勝（単）・複勝（複）・枠連・馬連・ワイド・馬単・三連複（3連複）・三連単（3連単）に対応しています。全角数字や「1-2」「1→2」「5.4倍」「500円」といった表記も自動で読み取ります。",
      },
      {
        q: "金額を省略するとどうなりますか？",
        a: "金額を省略した行は100円として計算します。たとえば「馬連 1-2 5.4」とだけ入力すれば100円買いとして検査できます。",
      },
    ],
  },
  shareText(result) {
    const even = result.facts[1]?.value;
    const evenLabel = typeof even === "number" ? `${even.toFixed(1)}倍` : "—";
    return `【PARIEL トリガミ検査】${result.summary}（合成オッズ ${evenLabel}）`;
  },
  run(parsed) {
    const rawBets = String(parsed.bets ?? "");
    const tickets = readTickets(rawBets);
    const cost = tickets.reduce((sum, t) => sum + t.stake, 0);
    const rows: Array<Array<string | number | null>> = [];
    let badCount = 0;

    for (const t of tickets) {
      const back = t.odds * t.stake;
      const isShort = back < cost;
      const others = cost - t.stake;
      const need =
        t.odds > 1
          ? Math.ceil(others / (t.odds - 1) / 100 - 1e-9) * 100
          : null;
      rows.push([
        ticketName(t.kind, t.horses),
        t.odds,
        t.stake,
        back,
        back - cost,
        isShort ? "トリガミ" : "",
        isShort ? need : null,
      ]);
      if (isShort) badCount += 1;
    }

    const byPay = [...tickets].sort(
      (a, b) => a.odds * a.stake - b.odds * b.stake,
    );
    let dropIdx = 0;
    let kept = cost;
    while (dropIdx < byPay.length && byPay[dropIdx].odds * byPay[dropIdx].stake < kept) {
      kept -= byPay[dropIdx].stake;
      dropIdx += 1;
    }
    const leftCount = byPay.length - dropIdx;
    const even = 1 / tickets.reduce((sum, t) => sum + 1 / t.odds, 0);

    return answer(
      badCount > 0
        ? `${tickets.length}点のうち ${badCount}点がトリガミです。`
        : "トリガミになる買い目はありません。",
      [
        fact("購入額", cost, "y"),
        fact(
          "全体の合成オッズ",
          even,
          "x",
          "1倍を下回ると、配分を変えてもトリガミは消えません。",
          even < 1 ? "bad" : "",
        ),
        fact(
          "外して残る点数",
          leftCount,
          "i",
          "払戻しの少ない順に外した場合",
        ),
      ],
      [
        table(
          [
            ["買い目", "s"],
            ["オッズ", "x"],
            ["金額", "y"],
            ["払戻し", "y"],
            ["収支", "d"],
            ["判定", "s"],
            ["必要な金額", "y"],
          ],
          rows,
          "",
          "必要な金額は、ほかの買い目をそのままにしたとき、この1点で元が取れる金額です。",
        ),
      ],
      [
        barChart(
          "買い目ごとの収支（1点的中時）",
          tickets.map((t) => ({
            label: ticketName(t.kind, t.horses),
            value: t.odds * t.stake - cost,
          })),
          "d",
          0,
          "損益分岐",
        ),
      ],
      [
        "2点以上が同時に当たる買い方（ワイドなど）では、合計でプラスになることがあります。",
      ],
    );
  },
};

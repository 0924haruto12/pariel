import { formatNumber } from "../format";
import { splitEvenly } from "../math";
import { numbers } from "../parse";
import { answer, BadInputError, barChart, fact, table, type ToolDef } from "../types";

export const dutchTool: ToolDef = {
  slug: "dutch",
  id: "dutch",
  tier: "core",
  category: "資金配分",
  title: "合成オッズ・均等払戻し配分",
  shortTitle: "合成オッズ・配分",
  about: "複数の買い目のどれが当たっても払戻しが同じくらいになるように、予算を100円単位で配分します。",
  seoTitle: "合成オッズ計算・均等払戻し配分ツール（ダッチング）｜PARIEL",
  seoDescription:
    "複数のオッズと予算を入力するだけで、合成オッズ・損益分岐的中率・100円単位の均等払戻し配分（ダッチング）を即座に計算。トリガミ防止や買い目比較に。",
  keywords: ["合成オッズ", "ダッチング", "資金配分", "均等払戻し", "トリガミ防止"],
  inputs: [
    {
      name: "odds",
      label: "オッズ",
      type: "text",
      default: "5.4 8.1 12.0",
      note: "空白・カンマ・全角スペースで区切ります（例：5.4 8.1 12.0）。",
      placeholder: "5.4 8.1 12.0",
    },
    {
      name: "budget",
      label: "予算",
      type: "number",
      default: "3000",
      low: 100,
      high: 1e11,
      step: "100",
      unit: "円",
      note: "100円単位で配分します。",
    },
  ],
  guide: {
    overview: [
      "複数の買い目を買うときに「安い目が当たると損をする」「高い目が当たったときだけ儲かる」といった偏りをなくし、どれが当たっても払戻額が揃うように金額を割り振る計算（ダッチング）です。",
      "同時に、買い目全体を1点買いとみなしたときの「合成オッズ」と、元を取るために必要な的中率（損益分岐ライン）も算出します。",
    ],
    formula: "合成オッズ = 1 ÷ (1/o₁ + 1/o₂ + … + 1/oₙ)\n各買い目の理論配分 = 予算 × (1/oᵢ) ÷ Σ(1/oⱼ)",
    formulaNote:
      "理論値を100円単位で切り捨てたあと、予算の端数を「払戻しが最も低い買い目」から100円ずつ上乗せして平準化します。",
    pitfalls: [
      "合成オッズが1.0倍を下回っている場合は、どう配分しても的中時の払戻しが購入額を下回ります（買い目の絞り込みが必要です）。",
      "締切直前のオッズ下落で、想定より払戻しが減る場合があります。合成オッズは余裕を持って見ておくのが無難です。",
    ],
    faq: [
      {
        q: "合成オッズとは何ですか？",
        a: "複数の買い目を均等払戻しで組み合わせたとき、1点買いに換算した場合の実質オッズです。たとえば合成オッズが2.5倍なら、全体の的中率が40%を超えると期待値がプラスになります。",
      },
      {
        q: "予算を100円単位でちょうど使い切れますか？",
        a: "予算が100円の倍数かつ「点数 × 100円」以上であれば、すべての買い目に最低100円を割り当てたうえで予算を使い切るよう配分します。",
      },
      {
        q: "ワイドなど同時的中がある券種でも使えますか？",
        a: "計算自体は「1点だけ的中したとき」を基準に均等化します。2点以上同時に当たる可能性がある場合は、実際の合計払戻しは表の値より大きくなります。",
      },
    ],
  },
  shareText(result) {
    const synth = result.facts[0]?.value;
    const synthLabel = typeof synth === "number" ? `${synth.toFixed(1)}倍` : "—";
    return `【PARIEL 合成オッズ計算】合成オッズ ${synthLabel}／${result.summary}`;
  },
  run(parsed) {
    const rawOdds = String(parsed.odds ?? "");
    const budget = Number(parsed.budget);
    const odds = numbers(rawOdds, "オッズ", 1, 100_000);
    const stakes = splitEvenly(odds, budget);
    if (stakes === null) {
      throw new BadInputError(
        `${odds.length}点を買うには、${(odds.length * 100).toLocaleString("en-US")}円以上必要です。`,
      );
    }
    const cost = stakes.reduce((sum, s) => sum + s, 0);
    const backs = odds.map((o, i) => o * stakes[i]);
    const minBack = Math.min(...backs);
    const maxBack = Math.max(...backs);
    const together = 1 / odds.reduce((sum, o) => sum + 1 / o, 0);
    const rows = odds.map((o, i) => [i + 1, o, stakes[i], backs[i], backs[i] - cost]);

    return answer(
      `どれが当たっても ${formatNumber(minBack, 0)}〜${formatNumber(maxBack, 0)}円 戻ります。`,
      [
        fact("合成オッズ", together, "x", "", together < 1 ? "bad" : ""),
        fact("購入額", cost, "y"),
        fact(
          "損益分岐の的中率",
          1 / together,
          "p",
          "全体でこれ以上当たれば得になります。",
        ),
      ],
      [
        table(
          [
            ["買い目", "i"],
            ["オッズ", "x"],
            ["金額", "y"],
            ["払戻し", "y"],
            ["収支", "d"],
          ],
          rows,
        ),
      ],
      [
        barChart(
          "買い目ごとの払戻し（購入額との比較）",
          backs.map((b, i) => ({
            label: `${i + 1}点目 (${formatNumber(odds[i], 1)}倍)`,
            value: b,
          })),
          "y",
          cost,
          "購入額",
        ),
      ],
      together < 1
        ? ["合成オッズが1倍を下回るため、どう配分しても必ず損をします。"]
        : [],
    );
  },
};

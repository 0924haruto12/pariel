import { formatNumber } from "../format";
import { readRunners } from "../parse";
import { getQuantKernel } from "../quantEngine";
import { answer, barChart, fact, table, type ToolDef } from "../types";

const DEFAULT_RUNNERS =
  "1 2.5\n2 4.0\n3 6.5\n4 9.0\n5 14\n6 21\n7 33\n8 40";

export const devigTool: ToolDef = {
  slug: "devig",
  id: "devig",
  tier: "quant",
  usesWasm: true,
  category: "オッズと確率",
  title: "控除率除去 4手法比較（Power / Shin / オッズ比）",
  shortTitle: "控除率除去 4手法比較",
  about: "オッズに含まれる控除率（オーバーラウンド）を、比例・べき乗・Shin（1993）・オッズ比の4手法で同時に取り除き、モデル間の乖離を可視化します。",
  seoTitle: "控除率除去（De-vig）4手法比較ツール｜Power・Shin・オッズ比｜PARIEL",
  seoDescription:
    "単勝オッズから控除率を除く4手法（比例・べき乗法・Shinモデル・オッズ比法）をRust/WASMで高速比較。各馬の推定勝率と手法間の差を一覧・グラフ化します。",
  keywords: ["控除率除去", "devig", "Shin法", "べき乗法", "オッズ比", "フェアオッズ"],
  inputs: [
    {
      name: "runners",
      label: "出走馬（馬番 オッズ）",
      type: "runners",
      need: false,
      rows: 9,
      default: DEFAULT_RUNNERS,
      note: "1行に1頭：馬番 オッズ（例：1 2.5）。勝率列を付けても控除率除去の比較にはオッズのみを使用します。",
    },
  ],
  guide: {
    overview: [
      "表示されるオッズの逆数和（オーバーラウンド）は控除率の分だけ100%を超えています。これを真の勝率（合計100%）に戻す方法は複数あり、特に人気薄・穴馬では手法によって推定勝率が大きく変わります。",
      "このツールは代表的な4つの理論モデルを二分法（Rust / WebAssembly）で同時に解き、手法ごとの差が小さい馬・大きい馬をひと目で比較できます。",
    ],
    formula:
      "比例: pᵢ ∝ 1/oᵢ\nべき乗: Σ (1/oᵢ)^k = 1\nShin (1993): Σ [(√(z² + 4(1−z)(1/oᵢ)²/S) − z) ÷ 2(1−z)] = 1\nオッズ比: Σ [rᵢ ÷ (c + rᵢ − c·rᵢ)] = 1  (rᵢ = 1/oᵢ)",
    formulaNote:
      "S = Σ(1/oᵢ) はオーバーラウンドです。べき乗・Shin・オッズ比は、いずれも大穴の支持率をより強く圧縮して本命-大穴バイアス（FLB）を表現する理論モデルです。",
    pitfalls: [
      "どの手法も「控除率の偏り構造」に関する理論的仮定に依存します。パリミュチュエル市場では、控除率の一部は全馬に一律に掛かるため、べき乗・Shin・オッズ比は人気馬を高めに見積もる傾向があります。",
      "特定の1手法を盲信するより、「手法間の差が小さいゾーン」を基準に市場評価の堅牢さを点検する使い方が有効です。",
    ],
    faq: [
      {
        q: "Shin 法のパラメータ z とは何ですか？",
        a: "Hyun Song Shin（1993）のモデルにおける「インサイダー（優位な情報を持つ参加者）の取引比率」に相当するパラメータです。0 に近いほど通常の比例正規化と一致します。",
      },
      {
        q: "べき乗指数 k とオッズ比 c の意味は？",
        a: "k が 1.0 を大きく超えるほど穴馬の確率が強く割り引かれます。オッズ比法は各馬のオッズ（勝率/(1−勝率)）に共通の倍率 c を掛けて確率和を 1 に揃えます。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL 控除率除去 4手法比較】${result.summary}`;
  },
  run(parsed) {
    const runners = readRunners(String(parsed.runners ?? ""), false);
    const odds = runners.map((r) => r.odds);
    const overround = odds.reduce((sum, o) => sum + 1 / o, 0);

    const out = getQuantKernel().devigCompare(Float64Array.from(odds));
    const k = out[0];
    const z = out[1];
    const c = out[2];

    const rows = runners
      .map((r, i) => {
        const base = 3 + i * 4;
        const plain = out[base];
        const power = out[base + 1];
        const shin = out[base + 2];
        const ratio = out[base + 3];
        const spread =
          Math.max(plain, power, shin, ratio) - Math.min(plain, power, shin, ratio);
        return [r.no, r.odds, plain, power, shin, ratio, spread] as const;
      })
      .sort((a, b) => a[1] - b[1]);

    const widest = rows.reduce((best, cur) => (cur[6] > best[6] ? cur : best), rows[0]);

    return answer(
      `手法による差がいちばん大きいのは ${widest[0]}番で、${formatNumber(100 * widest[6], 1)} ポイントです。`,
      [
        fact("オーバーラウンド", overround, "r", "1/オッズの合計（100%超過分が控除）"),
        fact("べき乗指数 k", k, "f3", "1より大きいほど穴馬を圧縮"),
        fact("Shin 法の z", z, "f3", "情報取引者の比率パラメータ"),
        fact("オッズ比 c", c, "f3", "共通オッズ比倍率"),
      ],
      [
        table(
          [
            ["馬番", "i"],
            ["オッズ", "x"],
            ["比例", "p"],
            ["べき乗", "p"],
            ["Shin", "p"],
            ["オッズ比", "p"],
            ["手法間の差", "p"],
          ],
          rows.map((r) => [...r]),
        ),
      ],
      [
        barChart(
          "各馬の推定勝率の手法間スプレッド",
          rows.map((r) => ({ label: `${r[0]}番 (${formatNumber(r[1], 1)}倍)`, value: r[6] })),
          "p",
        ),
      ],
      [
        "べき乗・Shin・オッズ比はいずれも控除の歪みから理論的に導かれる正規化手法であり、市場構造によって適切な仮定が異なります。",
        "すべての手法で一貫して乖離が大きい買い目だけを評価対象に絞ると、モデル選択リスクを抑えられます。",
      ],
    );
  },
};

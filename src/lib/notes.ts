export interface Note {
  slug: string;
  no: string;
  title: string;
  /** 一覧と説明文に使う短い紹介 */
  summary: string;
  /** 関連するツールの slug */
  tools: string[];
}

export const NOTES: Note[] = [
  {
    slug: "no-future-leak",
    no: "01",
    title: "未来の情報を混ぜない学習",
    summary:
      "集計した勝率に、これから当てるレースの結果が混ざると、成績は実際より良く見えます。開催日ごとに集計し、その日の分を引いて防ぎます。",
    tools: [],
  },
  {
    slug: "python-to-rust",
    no: "02",
    title: "PythonからRustへの移植",
    summary:
      "Pythonで書いた運用の中心部分を、Rustで書き直しました。同じ入力で両方を動かし、計算結果を1つずつ比べて、予測や判断が変わらないことを確かめます。",
    tools: ["sprt"],
  },
  {
    slug: "luck-or-skill",
    no: "03",
    title: "偶然と実力の見分け方",
    summary:
      "良い成績が、偶然や条件の選びすぎでも出る水準かどうかを調べます。開催日単位の引き直し、試した数の補正、逐次検定を使い分けます。",
    tools: ["roi-ci", "best-of-n", "sprt", "luck"],
  },
  {
    slug: "odds-to-allocation",
    no: "04",
    title: "確率の推定と資金配分",
    summary:
      "オッズから控除率を除いて確率を求めます。同時に当たる買い目の関係と、確率の誤差を含めて、資金の配分を最適化します。",
    tools: ["devig", "portfolio-cvar", "kelly", "win5-optimize", "dutch", "torigami"],
  },
];

export function getNote(slug: string): Note {
  const note = NOTES.find((n) => n.slug === slug);
  if (!note) throw new Error(`unknown note: ${slug}`);
  return note;
}

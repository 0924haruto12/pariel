import { goldenValueCount } from "./golden";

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
    title: "時系列リークの防止",
    summary:
      "予測する時点で分からない結果が特徴量に混ざらないように、集計を前日までに限る方法です。混ざった場合の影響も測ります。",
    tools: ["leakage"],
  },
  {
    slug: "python-to-rust",
    no: "02",
    title: "Python と Rust の数値照合",
    summary:
      `Python版で計算した${goldenValueCount()}個の値とRust版の結果を、相対誤差 1e-9 以内で照合し、移植で生じるずれを見つける方法です。`,
    tools: ["sprt"],
  },
  {
    slug: "luck-or-skill",
    no: "03",
    title: "多重検定と逐次検定",
    summary:
      "たくさん試した中のいちばん良い成績が、偶然でどこまで良く見えるかを計算します。信頼区間と逐次検定で、続けるかやめるかを決めます。",
    tools: ["roi-ci", "best-of-n", "sprt"],
  },
  {
    slug: "odds-to-allocation",
    no: "04",
    title: "控除率の除去と資金配分",
    summary:
      "オッズから控除率を除いて勝率に直し、同時に当たる買い目をまとめて配分を最適化する方法です。",
    tools: ["devig", "portfolio-cvar"],
  },
];

export function getNote(slug: string): Note {
  const note = NOTES.find((n) => n.slug === slug);
  if (!note) throw new Error(`unknown note: ${slug}`);
  return note;
}

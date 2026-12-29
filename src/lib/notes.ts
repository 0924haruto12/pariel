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
    title: "時系列リークの分離",
    summary:
      "開催日単位の累積除外と経験ベイズ平滑化により、特徴量への未来情報混入を構造的に防ぐ。",
    tools: ["leakage"],
  },
  {
    slug: "python-to-rust",
    no: "02",
    title: "Python / Rust 数値パリティ",
    summary:
      "Python 参照値 288 件と Rust / WASM 実装を相対誤差 1e-9 以内で自動照合し、移植時の数値ドリフトを検知する。",
    tools: ["sprt"],
  },
  {
    slug: "luck-or-skill",
    no: "03",
    title: "多重検定と逐次停止",
    summary:
      "データスヌーピングの期待最大値 E[max]、Poisson ブートストラップ、Wald SPRT による統計的妥当性検証。",
    tools: ["roi-ci", "best-of-n", "sprt"],
  },
  {
    slug: "odds-to-allocation",
    no: "04",
    title: "暗示確率と凸最適化",
    summary:
      "4手法によるオッズの控除率除去、Harville O(N³) 同時的中列挙、SPG による誤差縮小ポートフォリオ最適化。",
    tools: ["conditional-logit", "devig", "portfolio-cvar"],
  },
];

export function getNote(slug: string): Note {
  const note = NOTES.find((n) => n.slug === slug);
  if (!note) throw new Error(`unknown note: ${slug}`);
  return note;
}

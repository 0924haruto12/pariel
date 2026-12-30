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
      "予測時点で分からない結果が特徴量に紛れ込まないよう、集計を前日までに限定する方法と、リークが起きた場合の影響を扱います。",
    tools: ["leakage"],
  },
  {
    slug: "python-to-rust",
    no: "02",
    title: "Python と Rust の数値照合",
    summary:
      `Python版で計算した${goldenValueCount()}個の値とRust版の結果を相対誤差 1e-9 以内で照合し、移植に伴う数値のずれを見つける手順です。`,
    tools: ["sprt"],
  },
  {
    slug: "luck-or-skill",
    no: "03",
    title: "多重検定と逐次検定",
    summary:
      "多数の条件を試した中の最高成績が、偶然だけでどこまで良く見えるかを計算します。信頼区間と逐次検定を使った継続・停止の判断基準もまとめました。",
    tools: ["roi-ci", "best-of-n", "sprt"],
  },
  {
    slug: "odds-to-allocation",
    no: "04",
    title: "控除率の除去と資金配分",
    summary:
      "オッズから控除率を取り除いて勝率へ変換し、同時に的中する買い目をまとめて配分比率を最適化する手順です。",
    tools: ["devig", "portfolio-cvar"],
  },
  {
    slug: "conditional-logit",
    no: "05",
    title: "条件付きロジットとニュートン法",
    summary:
      "1つのレースで1頭だけが勝つ構造をそのまま式にしたモデルです。勾配とヘッセ行列を導き、ニュートン法で係数と標準誤差を求めます。",
    tools: ["conditional-logit"],
  },
  {
    slug: "probability-calibration",
    no: "06",
    title: "確率の評価と較正",
    summary:
      "的中率だけでは予測確率が正確かどうかは分かりません。ログ損失と信頼度図でずれを測り、1つの倍率で補正する方法を扱います。",
    tools: [],
  },
  {
    slug: "append-only-ledger",
    no: "07",
    title: "追記専用の台帳",
    summary:
      "判断時点の記録を後から書き換えられない形で残す設計です。SQLiteの制約で上書きを止め、ハッシュ連鎖で改ざんを検知します。",
    tools: [],
  },
  {
    slug: "rust-to-wasm",
    no: "08",
    title: "RustをWebAssemblyにする",
    summary:
      "Rustの計算処理をサーバーなしでブラウザ上に動かす方法です。バイナリの構造、値の受け渡し、実行速度、読み込み失敗時のフォールバックを検証します。",
    tools: ["leakage", "conditional-logit", "portfolio-cvar"],
  },
];

export function getNote(slug: string): Note {
  const note = NOTES.find((n) => n.slug === slug);
  if (!note) throw new Error(`unknown note: ${slug}`);
  return note;
}

# PARIEL

競馬の予測・検証システムの開発で身につけた技術を、短い解説、実際のコード、動くデモで紹介する技術ノートです。

- `/` — 技術ノートの一覧
- `/notes/` 以下 — 技術ノート4本（情報の漏れ、Rust への移植、偶然と実力、確率と資金配分）
- `/tools/` 以下 — そのシステムの道具402個から移植したツール10個
- `/system/` — 題材になったシステムの構成、解いた課題

ノートの一覧は `src/lib/notes.ts`、本文は `src/pages/notes/` にあります。掲載するコードは次の2種類です。

- `pariel-core` と PARIEL のコード：ビルド時に実際のソースから切り出します（`src/lib/excerpt.ts`）。範囲が見つからなければビルドが失敗します。
- 移植元のシステムのコード：`src/snippets/` に写した抜粋です。省略した箇所には `…` の注記があります。

サイトは静的で、計算はすべてブラウザ内で行います。外部データの取得や投票の機能はありません。統計検証・最適化の5ツールは **Rust / WebAssembly（`crates/pariel-core`）** で計算します。

## 含まれているツール（10ツール）

### 高度数理・統計検証（Rust / WASM）
- `/tools/devig/` — 控除率除去 4手法比較（比例 / べき乗 / Shin 1993 / オッズ比）
- `/tools/portfolio-cvar/` — 同時相関・誤差縮小ポートフォリオ最適化（SPG / CRRA / 95% CVaR）
- `/tools/roi-ci/` — 回収率ブートストラップ 95% 信頼区間＆大当たり除外
- `/tools/best-of-n/` — 多重探索（データスヌーピング）偽の最高回収率診断
- `/tools/sprt/` — Wald 逐次確率比検定（継続・撤退判定）

### 基本計算ツール
- `/tools/dutch/` — 合成オッズ・均等払戻し配分（ダッチング）
- `/tools/torigami/` — トリガミ検査・改善シミュレーター
- `/tools/kelly/` — ケリー基準・最適賭け金計算
- `/tools/win5-optimize/` — WIN5 予算最適配分
- `/tools/luck/` — 「運か実力か」回収率の統計検定（正確な二項検定）

## 移植元（Python）との数値照合

`tests/pythonGolden.test.ts` が、移植元の Python 実装で計算した値（`src/data/python-golden.json`）と、このリポジトリの Rust / WASM 版・TypeScript 版を比べます。比較の関数（`src/lib/goldenCheck.ts`）は、技術ノート02の画面でも使っています。許容する差は相対誤差 1e-9 です。

照合データの入力は、すべて説明用に作った数値です。過去データから決めた定数を使う列と、乱数の実装が違う値は含めていません。移植元は非公開のため、作り直せるのは手元に移植元のコードがある場合だけです。

```sh
python3 scripts/export-python-golden.py <移植元の analysis フォルダ>
```

## 開発者の表示

連絡先のリンクは `src/lib/profile.ts` に書きます。トップの下部と、各ページのフッターに表示します。

## トップの図

`crates/pariel-core/src/paths.rs` が、本当の回収率が80%の買い方を400通り計算します。`src/client/stage.ts` が、その損益を描きます。01から04の図は `src/components/exhibits/` にあり、ビルド時に実際の計算エンジンで作ります。

## 開発コマンド

```sh
# Rust コアのテスト・Lint・WASM ビルド
cargo test --manifest-path crates/pariel-core/Cargo.toml
cargo clippy --manifest-path crates/pariel-core/Cargo.toml --all-targets -- -D warnings
npm run build:wasm

# Web アプリの開発・検証・静的ビルド
npm ci
npm run dev        # ローカル開発サーバー
npm run typecheck  # TypeScript 型チェック
npm test           # Vitest（WASM ⇔ TS 一致検証を含む）
npm run build      # dist/ へ静的ビルド
```

## デプロイ（月額0円）

生成済みの `src/wasm/` を含めてリポジトリに置いているため、`npm run build` だけで `dist/` を生成できます。Cloudflare Workers Static Assets 向けの構成（`wrangler.jsonc` と `public/_headers`）を用意しており、既定の公開オリジンは `https://pariel.0924h.com` です。別のオリジンでビルドする場合は環境変数 `PUBLIC_SITE_URL` を指定してください。

※ サイト本体は公開承認まで未配備の状態です。

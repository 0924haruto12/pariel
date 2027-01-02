<p align="center">
  <img src="./public/og.png" alt="PARIEL：競馬の予測・検証システムを開発して身につけた技術" width="100%" />
</p>

<h1 align="center">PARIEL</h1>

<p align="center">
  Technical notes and in-browser Rust / WebAssembly tools: conditional logit, probability calibration, bet sizing with simultaneous outcomes, temporal leakage, multiple / sequential testing, append-only ledgers, and Python-to-Rust-to-WebAssembly porting.
</p>

<p align="center">
  <a href="https://pariel.0924h.com/"><strong>pariel.0924h.com</strong></a>
</p>

<p align="center">
  <a href="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml">
    <img src="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <img src="https://img.shields.io/badge/Rust-%23!%5Bforbid(unsafe__code)%5D-27272a?style=flat-square&labelColor=08080a&logo=rust&logoColor=f5f5f7" alt="Rust #![forbid(unsafe_code)]" />
  <img src="https://img.shields.io/badge/WebAssembly-145KB-27272a?style=flat-square&labelColor=08080a&logo=webassembly&logoColor=f5f5f7" alt="WebAssembly 145KB" />
  <img src="https://img.shields.io/badge/Astro-TypeScript-27272a?style=flat-square&labelColor=08080a&logo=astro&logoColor=f5f5f7" alt="Astro + TypeScript" />
  <img src="https://img.shields.io/badge/Golden_Parity-288%2F288-f0b44c?style=flat-square&labelColor=08080a" alt="Golden Parity 288/288" />
</p>

---

競馬の予測・検証システムを開発して身につけた技術を、**8本の技術ノート**と、ブラウザで動く**7個のツール**で紹介するサイトのソースコードです。予測システム本体は非公開です。

- **ブラウザ内で計算:** 計算のためにサーバーと通信することはなく、外部データも取得しません。入力値はページのURLにも反映されます。馬券購入や自動投票の機能はありません。
- **結果の照合:** 予測システムのPython版で計算した288個の値とRust版の結果を相対誤差 `1e-9` 以内で比較し、Rust版（WASM）とTypeScript版の結果の差が `1e-9` 以内であることも確かめています。
- **コードの抜粋:** サイトに載せるRustとTypeScriptのコードはビルドのたびにこのリポジトリのソースから抜き出しており、アンカーが見つからない場合はビルドをエラーで停止させます。
- **ノートの数値:** 技術ノートの表と図の数値は `src/lib/noteExperiments.ts` と `src/lib/experiments/` の実験をビルド時に再計算して差し込んでいます。本文の結論と計算結果の整合性は `tests/` の `noteExperiments` と `*Note` テストで検証しています。所要時間のみ、計測日と環境を添えた固定値です。
- **再現性:** 乱数のシードは固定しているため（ツールは `SplitMix64`、ノートの実験は主に `sfc32`）、同じ入力なら同じ結果になります。

## Architecture

```text
  crates/pariel-core (Rust, #![forbid(unsafe_code)])
         │
         ├── cargo test / clippy -D warnings (11 unit tests + Python rounding cases)
         │
         └── wasm-bindgen ──► src/wasm/pariel_core_bg.wasm (145 KB)
                                        │
                                        ▼  same results within 1e-9
                              src/lib/quantFallback.ts (TypeScript SSG mirror)
                                        │
                                        ▼
                              Astro static site (20 pages, client-side only)
                                        ▲
                              121 Vitest tests (13 suites, 288/288 Python values)
```

- **Build-time excerpt checks:** `src/lib/excerpt.ts` extracts snippets directly from `crates/pariel-core/` and `src/lib/` during build and fails if an anchor drifts.
- **Zero-flicker hydration:** WASM pages pre-render with the TypeScript mirror during SSG, then transparently switch to `Rust / WASM` once initialized.
- **Build-time font trimming:** A Vite plugin in `astro.config.mjs` filters `@fontsource/ibm-plex-sans-jp` `unicode-range` blocks against `src/`, cutting CSS size to ~`81 KB` (`19 KB` gzipped). Notes also load the KaTeX stylesheet (`25 KB`, `4 KB` gzipped).
- **WASM fallback:** If the `.wasm` file cannot be fetched or compiled, the pages keep using the TypeScript mirror and log the reason to the console.
- **Build-time math:** Formulas are rendered to HTML with KaTeX during the build. No math script is sent to the browser.

## What's Inside

### Technical Notes

| # | Note | Path | Focus |
|---|---|---|---|
| 01 | 時系列リークの防止 | `/notes/no-future-leak/` | リーク量の理論式と実験・欠損フラグからの混入・結果を書き換えるテスト |
| 02 | PythonとRustの数値照合 | `/notes/python-to-rust/` | 許容誤差の設計・加算順序・桁落ち・丸め規則と表記・乱数・照合デモ |
| 03 | 多重検定と逐次検定 | `/notes/luck-or-skill/` | 必要点数・開催日ブートストラップ・最高値の期待値・途中確認の影響・SPRT |
| 04 | 控除率の除去と資金配分 | `/notes/odds-to-allocation/` | 控除率除去の4手法・Harville・ケリー基準・射影勾配法・推定誤差・CVaR |
| 05 | 条件付きロジットとニュートン法 | `/notes/conditional-logit/` | 勾配とヘッセ行列・オーバーフロー対策・勾配降下法との比較・直線探索・標準誤差・市場確率との統合 |
| 06 | 確率の評価と較正 | `/notes/probability-calibration/` | ログ損失・信頼度図・ECEの限界・温度スケーリング・予測どうしの比較・選択バイアス |
| 07 | 追記専用の台帳 | `/notes/append-only-ledger/` | SQLiteトリガーと抜け道・リビジョン追記・ハッシュ連鎖・同時書き込み・バックアップ取得 |
| 08 | RustをWebAssemblyにする | `/notes/rust-to-wasm/` | 値の受け渡し・メモリ拡張・バイナリ構造・読み込み失敗時の切替・2実装の誤差・速度比較 |

### Tools (`crates/pariel-core`)

#### 最適化・最尤推定

| Tool | Path | Algorithm | Source |
|---|---|---|---|
| 条件付きロジットの最尤推定 | `/tools/conditional-logit/` | Analytic gradient & 3×3 Hessian, LM-damped Newton, Armijo + ULP fallback | [`optim.rs`](./crates/pariel-core/src/optim.rs) |
| 同時的中を考慮した資金配分 | `/tools/portfolio-cvar/` | Harville $O(N^3)$ joint hit enumeration + SPG on CRRA utility with an estimation-error penalty, 95% CVaR | [`portfolio.rs`](./crates/pariel-core/src/portfolio.rs) |
| オッズから控除率を除く4つの方法 | `/tools/devig/` | Proportional / Power / Shin (1993) / Odds Ratio bisection + KL / TV metrics | [`devig.rs`](./crates/pariel-core/src/devig.rs) |

#### 統計検証・リーク解析

| Tool | Path | Algorithm | Source |
|---|---|---|---|
| 時系列リークの影響を測る | `/tools/leakage/` | Day-exclusive Empirical Bayes prior, partial Fisher-Yates, `SplitMix64` | [`leakage.rs`](./crates/pariel-core/src/leakage.rs) |
| 回収率の信頼区間 | `/tools/roi-ci/` | `SplitMix64` Poisson(1) bootstrap, skewness/kurtosis, normal CI gap & HHI | [`bootstrap.rs`](./crates/pariel-core/src/bootstrap.rs) |
| 多数の条件を試したときの見かけの最高値 | `/tools/best-of-n/` | Correlated factor-model `erfc` quadrature, FWER vs Bonferroni bound | [`stats.rs`](./crates/pariel-core/src/stats.rs) |
| 逐次確率比検定（SPRT） | `/tools/sprt/` | Wald Sequential Probability Ratio Test boundaries, KL drift, ASN vs $N_{\text{fixed}}$ | [`stats.rs`](./crates/pariel-core/src/stats.rs) |

Hero simulation: [`paths.rs`](./crates/pariel-core/src/paths.rs) generates 400 × 400 Monte Carlo return paths in WebAssembly (with a deterministic TypeScript fallback in `src/lib/quantFallback.ts`).

## Measured Performance

Node.js v24.21.0 on Apple M5, 2026-12-30. WASM release build (`opt-level = 3`, `lto = true`), median of 9 runs after warmup. Reproduce with `node scripts/bench-wasm.mjs`.

| Workload | WASM | TypeScript |
|---|---|---|
| `simulate_paths` — 400 strategies × 400 bets (`160,000` trials) | `0.33 ms` | `2.20 ms` |
| `fit_conditional_logit_demo` — 300 races × 12 runners, analytic Hessian Newton-LM | `0.59 ms` | `1.35 ms` |
| `solve_portfolio_cvar` — 28 runners, Harville $O(N^3)$ + SPG CRRA/CVaR | `0.52 ms` | `7.81 ms` |
| `simulate_leakage` — 120 entities × 24 days × 12 races × 12 runners × 200 repeats | `8.32 ms` | `43.40 ms` |
| `best_of_n_eval` — `erfc` quadrature, dominated by `powf` | `0.48 ms` | `0.35 ms` |

TypeScript is faster for two of the eight kernels (`best_of_n_eval` and `devig_compare`). Note 08 explains why.

## Verification & Build

```sh
# Rust core tests, lint, and WASM rebuild
cargo test --manifest-path crates/pariel-core/Cargo.toml
cargo clippy --manifest-path crates/pariel-core/Cargo.toml --all-targets -- -D warnings
npm run build:wasm

# Web typecheck, tests (incl. WASM vs. TypeScript and the 288 Python values), and build
npm ci
npm run typecheck
npm test
npm run build
```

Static output is emitted to `dist/` with security headers in [`public/_headers`](./public/_headers) and custom-domain Workers Static Assets config in [`wrangler.jsonc`](./wrangler.jsonc). Override the canonical origin with `PUBLIC_SITE_URL` if building for another host.

## Repository Structure

```text
.
├── .github/workflows/ci.yml   # Rust test/clippy, TS/Vitest/Astro with the committed WASM, then a WASM rebuild + retest
├── crates/pariel-core/        # Pure Rust (#![forbid(unsafe_code)]) quant & ML core
│   └── src/                   # bootstrap, devig, leakage, optim, paths, portfolio, stats, wasm
├── public/                    # _headers (CSP / WASM / caching), favicon, OG card
├── scripts/                   # WASM build script, benchmark & golden-value exporter
├── src/
│   ├── client/                # 3D perspective SVG hero stage, 3D optimization surface, SVG charts, hydration, WASM/TypeScript comparison
│   ├── components/            # Exhibits (computed at build time), snippets, workspace
│   ├── data/                  # Synthetic golden reference values (288 entries)
│   ├── lib/                   # Parsers, parity checker, TS fallback, 7 WASM tools, note experiments & demos
│   ├── pages/                 # Home, 8 notes, 7 tools, /system/, /about/, 404, SEO
│   ├── snippets/              # Python excerpts and the SQLite ledger schema referenced in notes
│   └── wasm/                  # Pre-built wasm-bindgen output (145 KB .wasm)
└── tests/                     # 13 Vitest suites (121 tests: parse, format, leakage, exhibits, notes, parity, svg3d)
```

## License

PARIEL's source code, text, and figures are released under the [MIT License](./LICENSE). Bundled third-party fonts and libraries keep their own licenses; see [`THIRD-PARTY-LICENSES.txt`](./public/THIRD-PARTY-LICENSES.txt).

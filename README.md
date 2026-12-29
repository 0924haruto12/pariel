<p align="center">
  <img src="./public/og.png" alt="PARIEL — 数理最適化・統計検証の Rust / WebAssembly 実装" width="100%" />
</p>

<h1 align="center">PARIEL</h1>

<p align="center">
  Technical notes and client-side Rust / WebAssembly engines for conditional logit MLE, portfolio optimization, temporal leakage analysis, cross-language parity testing, and statistical verification.
</p>

<p align="center">
  <a href="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml">
    <img src="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <img src="https://img.shields.io/badge/Rust-%23!%5Bforbid(unsafe__code)%5D-27272a?style=flat-square&labelColor=08080a&logo=rust&logoColor=f5f5f7" alt="Rust #![forbid(unsafe_code)]" />
  <img src="https://img.shields.io/badge/WebAssembly-203KB-27272a?style=flat-square&labelColor=08080a&logo=webassembly&logoColor=f5f5f7" alt="WebAssembly 203KB" />
  <img src="https://img.shields.io/badge/Astro-TypeScript-27272a?style=flat-square&labelColor=08080a&logo=astro&logoColor=f5f5f7" alt="Astro + TypeScript" />
  <img src="https://img.shields.io/badge/Golden_Parity-288%2F288-f0b44c?style=flat-square&labelColor=08080a" alt="Golden Parity 288/288" />
</p>

---

PARIEL は、予測・検証システムの設計と実装から抽出した **4本の技術ノート** と、**ブラウザ完結の最適化・最尤推定・統計検証・リーク解析エンジン（Rust / WebAssembly + TypeScript）** をまとめたエンジニアリング・ポートフォリオです。

- **外部データ・サーバー・自動投票ゼロ** — すべての数値計算がブラウザ内で完結し、入力値は外部へ送信されません。
- **検証可能性そのものを設計に組み込む** — 記事および各ツールページのコード片はビルド時に実ソースから自動抽出し、計算結果は **288 個の Python 参照値**（相対誤差 `1e-9` 以内）と **Rust / WASM ⇔ TypeScript パリティ**（全8関数）で常時照合しています。
- **ライブ WASM vs JS ベンチマーク** — 各ツール画面から同一入力で `Rust / WASM` と `TypeScript` ミラーの実測速度比および最大相対誤差 `Δ` を計測し、JSON / CSV 出力できます。
- **再現性重視の乱数設計** — 固定シード `SplitMix64`（＋Box-Muller 正規乱数）による決定的シミュレーションで、URL 共有時も完全に同じ結果を再現できます。

## Architecture

```text
  crates/pariel-core (Rust, #![forbid(unsafe_code)])
         │
         ├── cargo test / clippy -D warnings (10 unit tests)
         │
         └── wasm-bindgen ──► src/wasm/pariel_core_bg.wasm (203 KB)
                                        │
                                        ▼  exact numerical parity (1e-9)
                              src/lib/quantFallback.ts (TypeScript SSG mirror)
                                        │
                                        ▼
                              Astro static site (16 pages, client-side only)
                                        ▲
                              52 Vitest tests (8 suites, 288/288 Python parity)
```

- **Build-time excerpt checks:** `src/lib/excerpt.ts` extracts snippets directly from `crates/pariel-core/` and `src/lib/` during build and fails if an anchor drifts.
- **Zero-flicker hydration:** WASM pages pre-render with the exact TypeScript mirror during SSG, then transparently switch to `Rust / WASM` once initialized.
- **Build-time font trimming:** A Vite plugin in `astro.config.mjs` filters `@fontsource/ibm-plex-sans-jp` `unicode-range` blocks against `src/`, cutting CSS size to ~`84 KB` (`23.3 KB` gzipped).

## What's Inside

### Technical Notes

| # | Note | Path | Focus |
|---|---|---|---|
| 01 | 時系列リークの分離 | `/notes/no-future-leak/` | 開催日単位の累積除外・経験ベイズ平滑化・合成レース対照デモ |
| 02 | Python / Rust 数値パリティ | `/notes/python-to-rust/` | クロス言語パリティ検証・288個のライブ照合（誤差注入デモ付き） |
| 03 | 多重検定と逐次停止 | `/notes/luck-or-skill/` | Poisson ブートストラップ・多重比較補正 E[max]・Wald SPRT |
| 04 | 暗示確率と凸最適化 | `/notes/odds-to-allocation/` | 控除率除去 4手法・Harville 全順列同時相関・SPG CVaR 最適化 |

### Rust / WebAssembly Engines (`crates/pariel-core`)

#### Optimization & MLE

| Engine | Path | Algorithm | Source |
|---|---|---|---|
| Conditional Logit MLE | `/tools/conditional-logit/` | Analytic gradient & 3×3 Hessian, LM-damped Newton, Armijo + ULP fallback | [`optim.rs`](./crates/pariel-core/src/optim.rs) |
| 同時相関 SPG & CVaR | `/tools/portfolio-cvar/` | Harville $O(N^3)$ joint hit enumeration + SPG CRRA + 95% CVaR & KKT trace | [`portfolio.rs`](./crates/pariel-core/src/portfolio.rs) |
| De-vigging 4手法比較 | `/tools/devig/` | Proportional / Power / Shin (1993) / Odds Ratio bisection + KL / TV metrics | [`devig.rs`](./crates/pariel-core/src/devig.rs) |

#### Statistical Verification & ML Rigor

| Engine | Path | Algorithm | Source |
|---|---|---|---|
| 時系列リーク解析 | `/tools/leakage/` | Day-exclusive Empirical Bayes prior, partial Fisher-Yates, `SplitMix64` | [`leakage.rs`](./crates/pariel-core/src/leakage.rs) |
| Poisson Bootstrap CI | `/tools/roi-ci/` | `SplitMix64` Poisson(1) bootstrap, skewness/kurtosis, normal CI gap & HHI | [`bootstrap.rs`](./crates/pariel-core/src/bootstrap.rs) |
| 多重探索 E[max] 積分 | `/tools/best-of-n/` | Correlated factor-model `erfc` quadrature, FWER vs Bonferroni bound | [`stats.rs`](./crates/pariel-core/src/stats.rs) |
| Wald SPRT 逐次検定 | `/tools/sprt/` | Wald Sequential Probability Ratio Test boundaries, KL drift, ASN vs $N_{\text{fixed}}$ | [`stats.rs`](./crates/pariel-core/src/stats.rs) |

Hero simulation: [`paths.rs`](./crates/pariel-core/src/paths.rs) generates 400 × 400 Monte Carlo return paths in WebAssembly (with a deterministic TypeScript fallback in `src/lib/quantFallback.ts`).

## Measured Performance

Node.js v24 / WASM release build (`opt-level = "s"`, `lto = true`, median of 5–9 runs after warmup):

| Workload | Median Time |
|---|---|
| `simulate_paths` — 400 strategies × 400 bets (`160,000` trials) | `0.42 ms` |
| `fit_conditional_logit_demo` — 300 races × 12 runners, analytic Hessian Newton-LM | `1.02 ms` |
| `solve_portfolio_cvar` — 28 runners, Harville $O(N^3)$ + SPG CRRA/CVaR | `1.96 ms` |
| `simulate_leakage` — 120 entities × 24 days × 12 races × 12 runners × 200 repeats | `20.46 ms` |

## Verification & Build

```sh
# Rust core tests, lint, and WASM rebuild
cargo test --manifest-path crates/pariel-core/Cargo.toml
cargo clippy --manifest-path crates/pariel-core/Cargo.toml --all-targets -- -D warnings
npm run build:wasm

# Web typecheck, tests (incl. WASM <-> TS & 288/288 golden parity), and build
npm ci
npm run typecheck
npm test
npm run build
```

Static output is emitted to `dist/` with security headers in [`public/_headers`](./public/_headers) and custom-domain Workers Static Assets config in [`wrangler.jsonc`](./wrangler.jsonc). Override the canonical origin with `PUBLIC_SITE_URL` if building for another host.

## Repository Structure

```text
.
├── .github/workflows/ci.yml   # Rust test/clippy + WASM build + TS/Vitest/Astro CI
├── crates/pariel-core/        # Pure Rust (#![forbid(unsafe_code)]) quant & ML core
│   └── src/                   # bootstrap, devig, leakage, optim, paths, portfolio, stats, wasm
├── public/                    # _headers (CSP / WASM / caching), favicon, OG card
├── scripts/                   # WASM build script & golden-value exporter
├── src/
│   ├── client/                # 3D perspective SVG hero stage, 3D optimization surface, SVG charts, hydration, live benchmark
│   ├── components/            # Exhibits (built from live engines), snippets, workspace
│   ├── data/                  # Synthetic golden reference values (288 entries)
│   ├── lib/                   # Parsers, parity checker, TS fallback, 7 WASM tools
│   ├── pages/                 # Home, 4 notes, 7 tools, /system/, /about/, 404, SEO
│   ├── snippets/              # Annotated Python excerpts referenced in notes
│   └── wasm/                  # Pre-built wasm-bindgen output (203 KB .wasm)
└── tests/                     # 8 Vitest suites (52 tests: parse, format, leakage, exhibits, parity, svg3d)
```

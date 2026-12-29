<p align="center">
  <img src="./public/og.png" alt="PARIEL：競馬の予測・検証システムを開発して身につけた技術" width="100%" />
</p>

<h1 align="center">PARIEL</h1>

<p align="center">
  Technical notes and in-browser Rust / WebAssembly tools: conditional logit, bet sizing with simultaneous outcomes, temporal leakage, Python-to-Rust numerical checks, and multiple / sequential testing.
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

競馬の予測・検証システムを開発して身につけた技術を、**4本の技術ノート**と、ブラウザで動く**7個のツール**で紹介するサイトのソースコードです。予測システム本体は非公開です。

- **ブラウザ内で計算:** 計算のためにサーバーと通信することはなく、外部のデータも取得しません。入力した値はページのURLにも入ります。馬券の購入や自動投票の機能はありません。
- **結果の照合:** 予測システムのPython版で計算した288個の値と、Rust版の結果を相対誤差 `1e-9` 以内で比べます。Rust版（WASM）とTypeScript版の結果は、差が `1e-9` 以内であることを確かめます。
- **コードの抜粋:** サイトに載せるRustとTypeScriptのコードは、ビルドのたびにこのリポジトリのソースから抜き出します。該当する範囲が見つからなければ、ビルドが止まります。
- **再現性:** 乱数は固定シードの `SplitMix64` です。同じ入力なら同じ結果になります。

## Architecture

```text
  crates/pariel-core (Rust, #![forbid(unsafe_code)])
         │
         ├── cargo test / clippy -D warnings (10 unit tests)
         │
         └── wasm-bindgen ──► src/wasm/pariel_core_bg.wasm (203 KB)
                                        │
                                        ▼  same results within 1e-9
                              src/lib/quantFallback.ts (TypeScript SSG mirror)
                                        │
                                        ▼
                              Astro static site (16 pages, client-side only)
                                        ▲
                              62 Vitest tests (8 suites, 288/288 Python values)
```

- **Build-time excerpt checks:** `src/lib/excerpt.ts` extracts snippets directly from `crates/pariel-core/` and `src/lib/` during build and fails if an anchor drifts.
- **Zero-flicker hydration:** WASM pages pre-render with the TypeScript mirror during SSG, then transparently switch to `Rust / WASM` once initialized.
- **Build-time font trimming:** A Vite plugin in `astro.config.mjs` filters `@fontsource/ibm-plex-sans-jp` `unicode-range` blocks against `src/`, cutting CSS size to ~`73 KB` (`18 KB` gzipped).

## What's Inside

### Technical Notes

| # | Note | Path | Focus |
|---|---|---|---|
| 01 | 時系列リークの防止 | `/notes/no-future-leak/` | 前日までの集計・平滑化・リークの影響を測るデモ |
| 02 | Python と Rust の数値照合 | `/notes/python-to-rust/` | 288個の値の照合（ずれを加えて試せるデモ付き） |
| 03 | 多重検定と逐次検定 | `/notes/luck-or-skill/` | ブートストラップ・最高値の期待値・SPRT |
| 04 | 控除率の除去と資金配分 | `/notes/odds-to-allocation/` | 控除率を除く4つの方法・同時的中の列挙・最適化 |

### Tools (`crates/pariel-core`)

#### 最適化・最尤推定

| Tool | Path | Algorithm | Source |
|---|---|---|---|
| 条件付きロジットの最尤推定 | `/tools/conditional-logit/` | Analytic gradient & 3×3 Hessian, LM-damped Newton, Armijo + ULP fallback | [`optim.rs`](./crates/pariel-core/src/optim.rs) |
| 同時的中を考えた資金配分 | `/tools/portfolio-cvar/` | Harville $O(N^3)$ joint hit enumeration + SPG on CRRA utility with an estimation-error penalty, 95% CVaR | [`portfolio.rs`](./crates/pariel-core/src/portfolio.rs) |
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
├── .github/workflows/ci.yml   # Rust test/clippy + WASM build + TS/Vitest/Astro CI
├── crates/pariel-core/        # Pure Rust (#![forbid(unsafe_code)]) quant & ML core
│   └── src/                   # bootstrap, devig, leakage, optim, paths, portfolio, stats, wasm
├── public/                    # _headers (CSP / WASM / caching), favicon, OG card
├── scripts/                   # WASM build script & golden-value exporter
├── src/
│   ├── client/                # 3D perspective SVG hero stage, 3D optimization surface, SVG charts, hydration, WASM/TypeScript comparison
│   ├── components/            # Exhibits (computed at build time), snippets, workspace
│   ├── data/                  # Synthetic golden reference values (288 entries)
│   ├── lib/                   # Parsers, parity checker, TS fallback, 7 WASM tools
│   ├── pages/                 # Home, 4 notes, 7 tools, /system/, /about/, 404, SEO
│   ├── snippets/              # Annotated Python excerpts referenced in notes
│   └── wasm/                  # Pre-built wasm-bindgen output (203 KB .wasm)
└── tests/                     # 8 Vitest suites (62 tests: parse, format, leakage, exhibits, parity, svg3d)
```

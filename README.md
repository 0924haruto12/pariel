<p align="center">
  <img src="./public/og.png" alt="PARIEL — 予測をつくる。偶然を疑う。" width="100%" />
</p>

<h1 align="center">PARIEL</h1>

<p align="center">
  <strong>予測をつくる。偶然を疑う。</strong><br />
  Technical notes and client-side Rust / WebAssembly engines for leakage prevention, cross-language parity testing, statistical verification, and portfolio optimization.
</p>

<p align="center">
  <a href="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml">
    <img src="https://github.com/0924haruto12/pariel/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <img src="https://img.shields.io/badge/Rust-%23!%5Bforbid(unsafe__code)%5D-orange?logo=rust" alt="Rust #![forbid(unsafe_code)]" />
  <img src="https://img.shields.io/badge/WebAssembly-179KB-654ff0?logo=webassembly" alt="WebAssembly 179KB" />
  <img src="https://img.shields.io/badge/Astro-TypeScript-0ea5e9?logo=astro" alt="Astro + TypeScript" />
  <img src="https://img.shields.io/badge/Golden_Parity-531%2F531-10b981" alt="Golden Parity 531/531" />
</p>

---

PARIEL は、予測・検証システムの設計と実装から抽出した **4本の技術ノート** と、**ブラウザ完結の計算・検証エンジン（Rust / WebAssembly + TypeScript）** をまとめたポートフォリオです。

- **外部データ・サーバー・自動投票ゼロ** — すべての数値計算がブラウザ内で完結し、入力値は外部へ送信されません。
- **検証可能性そのものを設計に組み込む** — 記事内のコード片はビルド時に実ソースから自動抽出し、計算結果は **531 個の参照値**（相対誤差 `1e-9` 以内）と常時照合しています。
- **再現性重視の乱数設計** — 固定シード `SplitMix64` による決定的シミュレーションで、URL 共有時も完全に同じ結果を再現できます。

## Architecture

```text
  crates/pariel-core (Rust, #![forbid(unsafe_code)])
         │
         ├── cargo test / clippy -D warnings (8 unit tests)
         │
         └── wasm-bindgen ──► src/wasm/pariel_core_bg.wasm (179 KB)
                                        │
                                        ▼  exact numerical parity (1e-9)
                              src/lib/quantFallback.ts (TypeScript SSG mirror)
                                        │
                                        ▼
                              Astro static site (19 pages, client-side only)
                                        ▲
                              78 Vitest tests (531/531 Python golden values)
```

- **Build-time excerpt checks:** `src/lib/excerpt.ts` extracts snippets directly from `crates/pariel-core/` and `src/lib/` during build and fails if an anchor drifts.
- **Zero-flicker hydration:** WASM pages pre-render with the exact TypeScript mirror during SSG, then transparently switch to `Rust / WASM` once initialized.
- **Build-time font trimming:** A Vite plugin in `astro.config.mjs` filters `@fontsource/ibm-plex-sans-jp` `unicode-range` blocks against `src/`, cutting CSS size by ~61% gzipped (`52.9 KB` → `20.5 KB`).

## What's Inside

### Technical Notes

| # | Note | Path | Focus |
|---|---|---|---|
| 01 | 未来の情報を混ぜない学習 | `/notes/no-future-leak/` | 時系列リーク防止・開催日単位の累積除外・架空レースでの対照デモ |
| 02 | PythonからRustへの移植 | `/notes/python-to-rust/` | クロス言語パリティ検証・531個のライブ照合（誤差注入デモ付き） |
| 03 | 偶然と実力の見分け方 | `/notes/luck-or-skill/` | 開催日ブートストラップ・多重比較補正・Wald 逐次確率比検定 |
| 04 | 確率の推定と資金配分 | `/notes/odds-to-allocation/` | 控除率除去 4手法・Harville 全順列同時相関・CVaR 最適化 |

### Rust / WebAssembly Engines (`crates/pariel-core`)

| Tool | Path | Algorithm | Source |
|---|---|---|---|
| 控除率除去 4手法比較 | `/tools/devig/` | Proportional / Power / Shin (1993) / Odds Ratio bisection | [`devig.rs`](./crates/pariel-core/src/devig.rs) |
| 同時相関ケリー & CVaR | `/tools/portfolio-cvar/` | Harville $O(N^3)$ joint hit enumeration + SPG CRRA + 95% CVaR | [`portfolio.rs`](./crates/pariel-core/src/portfolio.rs) |
| 回収率 95% CI | `/tools/roi-ci/` | Deterministic `SplitMix64` Poisson(1) bootstrap + 16-bin histogram | [`bootstrap.rs`](./crates/pariel-core/src/bootstrap.rs) |
| 偽の最高回収率診断 | `/tools/best-of-n/` | Correlated factor-model numerical integration of $\mathbb{E}[\max]$ | [`stats.rs`](./crates/pariel-core/src/stats.rs) |
| SPRT 逐次判定 | `/tools/sprt/` | Wald Sequential Probability Ratio Test boundaries & ASN | [`stats.rs`](./crates/pariel-core/src/stats.rs) |

Hero simulation: [`paths.rs`](./crates/pariel-core/src/paths.rs) generates 400 × 400 Monte Carlo return paths in WebAssembly (with a deterministic TypeScript fallback in `src/lib/quantFallback.ts`).

### Core Calculators (TypeScript)

| Tool | Path | Summary |
|---|---|---|
| 合成オッズ・配分 | `/tools/dutch/` | 合成オッズ・均等払戻し配分（100円単位・タイブレーク厳密一致） |
| トリガミ検査 | `/tools/torigami/` | 単独的中時の収支検査・必要金額・削減シミュレーション |
| ケリー基準 | `/tools/kelly/` | フル / ハーフ / クォーターケリーと倍率別対数成長率 |
| WIN5 最適配分 | `/tools/win5-optimize/` | 予算制約下で的中率を最大化する動的計画法 |
| 運か実力か検定 | `/tools/luck/` | 正則化不完全ベータ関数による正確な二項検定 |

## Measured Performance

Node.js / WASM release build (`opt-level = "s"`, `lto = true`):

| Workload | Time |
|---|---|
| `simulate_paths` — 400 strategies × 400 bets (`160,000` trials) | `~1.2 ms` |
| `solve_portfolio_cvar` — 28 runners, Harville $O(N^3)$ + SPG CRRA/CVaR | `~3.2 ms` |

## Verification & Build

```sh
# Rust core tests, lint, and WASM rebuild
cargo test --manifest-path crates/pariel-core/Cargo.toml
cargo clippy --manifest-path crates/pariel-core/Cargo.toml --all-targets -- -D warnings
npm run build:wasm

# Web typecheck, tests (incl. WASM <-> TS & 531/531 golden parity), and build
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
├── crates/pariel-core/        # Pure Rust (#![forbid(unsafe_code)]) quant & simulation core
│   └── src/                   # bootstrap, devig, paths, portfolio, stats, wasm
├── public/                    # _headers (CSP / WASM / caching), favicon, OG card
├── scripts/                   # WASM build script & golden-value exporter
├── src/
│   ├── client/                # Canvas hero stage, SVG charts, hydration, WASM loader
│   ├── components/            # Exhibits (built from live engines), snippets, workspace
│   ├── data/                  # Synthetic golden reference values (531 entries)
│   ├── lib/                   # Core math, parsers, parity checker, TS fallback, 10 tools
│   ├── pages/                 # Home, 4 notes, 10 tools, /system/, /about/, 404, SEO
│   ├── snippets/              # Annotated Python excerpts referenced in notes
│   └── wasm/                  # Pre-built wasm-bindgen output (179 KB .wasm)
└── tests/                     # 8 Vitest suites (math, parse, leakage, exhibits, parity)
```

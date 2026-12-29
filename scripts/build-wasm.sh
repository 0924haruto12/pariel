#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MANIFEST="${ROOT_DIR}/crates/pariel-core/Cargo.toml"
OUT_DIR="${ROOT_DIR}/src/wasm"
WASM_PATH="${ROOT_DIR}/crates/pariel-core/target/wasm32-unknown-unknown/release/pariel_core.wasm"

cargo build --manifest-path "${MANIFEST}" --target wasm32-unknown-unknown --release
mkdir -p "${OUT_DIR}"
wasm-bindgen --target web --out-dir "${OUT_DIR}" "${WASM_PATH}"
ls -lh "${OUT_DIR}/pariel_core_bg.wasm"

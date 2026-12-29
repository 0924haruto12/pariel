/* tslint:disable */
/* eslint-disable */

export function best_of_n_eval(rules: number, n: number, odds: number, null_roi: number, alike: number, seen: number): Float64Array;

export function bootstrap_roi_ci(n: number, paid: Float64Array | number[], draws: number, seed: bigint): Float64Array;

export function devig_compare(odds: Float64Array | number[]): Float64Array;

export function fit_conditional_logit_demo(races: number, runners: number, corr: number, beta0: number, beta1: number, beta2: number, seed: bigint): Float64Array;

export function simulate_leakage(jockeys: number, days: number, races: number, runners: number, spread: number, prior_weight: number, repeats: number, seed: bigint): Float64Array;

export function simulate_paths(rules: number, bets: number, odds: number, roi: number, seed: bigint): Float32Array;

export function solve_portfolio_cvar(win_probs: Float64Array | number[], ticket_kinds: Uint32Array | number[], h0: Uint32Array | number[], h1: Uint32Array | number[], h2: Uint32Array | number[], ticket_odds: Float64Array | number[], bank: number, max_race: number, err_scale: number, risk_aversion: number, discount_b: number, discount_c: number): Float64Array;

export function sprt_eval(n: number, hits: number, odds: number, bad_roi: number, good_roi: number, alpha: number, beta: number): Float64Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly best_of_n_eval: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly bootstrap_roi_ci: (a: number, b: number, c: number, d: number, e: bigint) => [number, number];
    readonly devig_compare: (a: number, b: number) => [number, number];
    readonly fit_conditional_logit_demo: (a: number, b: number, c: number, d: number, e: number, f: number, g: bigint) => [number, number];
    readonly simulate_leakage: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: bigint) => [number, number];
    readonly simulate_paths: (a: number, b: number, c: number, d: number, e: bigint) => [number, number];
    readonly solve_portfolio_cvar: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number) => [number, number];
    readonly sprt_eval: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

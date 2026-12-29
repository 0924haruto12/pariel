use wasm_bindgen::prelude::*;

use crate::{bootstrap, devig, leakage, optim, paths, portfolio, stats};

#[wasm_bindgen]
pub fn devig_compare(odds: &[f64]) -> Vec<f64> {
    devig::devig_compare(odds)
}

#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn solve_portfolio_cvar(
    win_probs: &[f64],
    ticket_kinds: &[u32],
    h0: &[u32],
    h1: &[u32],
    h2: &[u32],
    ticket_odds: &[f64],
    bank: f64,
    max_race: f64,
    err_scale: f64,
    risk_aversion: f64,
    discount_b: f64,
    discount_c: f64,
) -> Vec<f64> {
    portfolio::solve_portfolio_cvar(
        win_probs,
        ticket_kinds,
        h0,
        h1,
        h2,
        ticket_odds,
        bank,
        max_race,
        err_scale,
        risk_aversion,
        discount_b,
        discount_c,
    )
}

#[wasm_bindgen]
pub fn bootstrap_roi_ci(n: u32, paid: &[f64], draws: u32, seed: u64) -> Vec<f64> {
    bootstrap::bootstrap_roi_ci(n, paid, draws, seed)
}

#[wasm_bindgen]
pub fn simulate_paths(rules: u32, bets: u32, odds: f64, roi: f64, seed: u64) -> Vec<f32> {
    paths::simulate_paths(rules, bets, odds, roi, seed)
}

#[wasm_bindgen]
pub fn best_of_n_eval(
    rules: u32,
    n: u32,
    odds: f64,
    null_roi: f64,
    alike: f64,
    seen: f64,
) -> Vec<f64> {
    stats::best_of_n_eval(rules, n, odds, null_roi, alike, seen)
}

#[wasm_bindgen]
pub fn sprt_eval(
    n: u32,
    hits: u32,
    odds: f64,
    bad_roi: f64,
    good_roi: f64,
    alpha: f64,
    beta: f64,
) -> Vec<f64> {
    stats::sprt_eval(n, hits, odds, bad_roi, good_roi, alpha, beta)
}

#[wasm_bindgen]
pub fn fit_conditional_logit_demo(
    races: u32,
    runners: u32,
    corr: f64,
    beta0: f64,
    beta1: f64,
    beta2: f64,
    seed: u64,
) -> Vec<f64> {
    optim::fit_conditional_logit_demo(races, runners, corr, beta0, beta1, beta2, seed)
}

#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn simulate_leakage(
    jockeys: u32,
    days: u32,
    races: u32,
    runners: u32,
    spread: f64,
    prior_weight: f64,
    repeats: u32,
    seed: u64,
) -> Vec<f64> {
    leakage::simulate_leakage(jockeys, days, races, runners, spread, prior_weight, repeats, seed)
}

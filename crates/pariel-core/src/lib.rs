//! Client-side quantitative verification, simulation, and portfolio optimization core
//! compiled to WebAssembly for PARIEL.
//!
//! All modules are deterministic, pure Rust, and free of `unsafe` code.

#![forbid(unsafe_code)]

pub mod bootstrap;
pub mod devig;
pub mod leakage;
pub mod optim;
pub mod paths;
pub mod portfolio;
pub mod stats;

#[cfg(target_arch = "wasm32")]
mod wasm;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn devig_sums_to_one_and_handles_no_vig() {
        let out = devig::devig_compare(&[2.0, 2.0]);
        assert_eq!(out.len(), 3 + 2 * 4);
        assert!((out[0] - 1.0).abs() < 1e-9);
        assert!(out[1].abs() < 1e-9);
        assert!((out[3] - 0.5).abs() < 1e-9);

        let odds = [2.5, 4.0, 6.5, 9.0, 14.0, 21.0, 33.0, 40.0];
        let res = devig::devig_compare(&odds);
        assert_eq!(res.len(), 3 + odds.len() * 4);
        for m in 0..4 {
            let sum: f64 = (0..odds.len()).map(|i| res[3 + i * 4 + m]).sum();
            assert!((sum - 1.0).abs() < 1e-12, "method {m} sum={sum}");
        }
        assert!(res[0] > 1.0);
        assert!(res[1] > 0.0 && res[1] < 0.5);
    }

    #[test]
    fn portfolio_cvar_produces_valid_allocations_and_risk() {
        let p = [0.38, 0.21, 0.13, 0.09, 0.06, 0.05, 0.04, 0.04];
        // win 2 (idx 1), place 2 (idx 1), quinella 1-2 (0,1), wide 2-3 (1,2), trio 1-2-3 (0,1,2)
        let kinds = [0u32, 1, 2, 3, 5];
        let h0 = [1u32, 1, 0, 1, 0];
        let h1 = [0u32, 0, 1, 2, 1];
        let h2 = [0u32, 0, 0, 0, 2];
        let odds = [4.6, 1.8, 6.8, 5.5, 13.0];

        let out = portfolio::solve_portfolio_cvar(
            &p, &kinds, &h0, &h1, &h2, &odds, 100_000.0, 0.05, 0.10, 1.0, 1.0, 1.0,
        );
        let head = 7 + kinds.len() * 3;
        assert!(out.len() >= head + 6);
        let trace_len = out[head + 5] as usize;
        assert_eq!(out.len(), head + 6 + trace_len * 3);
        assert!(out[head] > 0.0); // perm_count
        assert!(out[head + 1] > 0.0); // state_count
        assert!(trace_len >= 1);
        let cost = out[0];
        let roi = out[1];
        let hit_prob = out[2];
        let profit_prob = out[3];
        let torigami_prob = out[4];
        assert!((0.0..=5000.0).contains(&cost));
        assert!(hit_prob >= profit_prob - 1e-12);
        assert!(torigami_prob >= 0.0);
        if cost > 0.0 {
            assert!(roi > 0.9);
        }
    }

    #[test]
    fn race_limit_applies_after_halving() {
        let p = [0.38, 0.21, 0.13, 0.09, 0.06, 0.05, 0.04, 0.04];
        let total = |max_race: f64, eta: f64| -> f64 {
            let out = portfolio::solve_portfolio_cvar(
                &p, &[2u32, 5], &[0u32, 0], &[1u32, 1], &[0u32, 2], &[6.8, 13.0],
                1_000_000.0, max_race, 0.10, eta, 1.0, 1.0,
            );
            out[8] + out[11]
        };
        // a tight limit is used in full, whatever the utility
        for eta in [1.0, 2.0, 3.0] {
            assert!((total(0.01, eta) - 0.01).abs() < 1e-9);
        }
        // without a binding limit, the more risk-averse utility never bets more
        assert!(total(0.02, 1.0) >= total(0.02, 3.0) - 1e-9);
        assert!(total(0.4, 1.0) >= total(0.4, 3.0) - 1e-9);
    }

    #[test]
    fn bootstrap_is_deterministic_and_bounded() {
        let paid = [3150.0, 2310.0, 1240.0, 890.0, 720.0, 660.0, 540.0, 520.0, 480.0, 460.0, 410.0, 380.0];
        let a = bootstrap::bootstrap_roi_ci(200, &paid, 4000, 1);
        let b = bootstrap::bootstrap_roi_ci(200, &paid, 4000, 1);
        assert_eq!(a, b);
        assert_eq!(a.len(), 6 + 16 + 6);
        assert!(a[1] <= a[0] && a[0] <= a[2]);
        let hist_sum: f64 = a[6..22].iter().sum();
        assert!((hist_sum - 1.0).abs() < 1e-12);
        assert!(a[23] > 0.0); // boot_sd
        assert!(a[26] <= a[27]); // norm_low95 <= norm_high95
    }

    #[test]
    fn simulated_paths_share_the_true_return_and_match_the_expected_best() {
        let (rules, bets, odds, roi) = (4000u32, 400u32, 8.0, 0.8);
        let paths = paths::simulate_paths(rules, bets, odds, roi, 7);
        assert_eq!(paths, paths::simulate_paths(rules, bets, odds, roi, 7));
        let ends: Vec<f64> = paths
            .chunks(bets as usize + 1)
            .map(|path| {
                assert_eq!(path[0], 0.0);
                1.0 + path[bets as usize] as f64 / bets as f64
            })
            .collect();
        assert_eq!(ends.len(), rules as usize);
        let mean = ends.iter().sum::<f64>() / rules as f64;
        assert!((mean - roi).abs() < 0.01, "mean={mean}");

        // Average best of 400, against the numerically integrated expectation.
        let best = ends
            .chunks(400)
            .map(|group| group.iter().copied().fold(0.0, f64::max))
            .sum::<f64>()
            / 10.0;
        let expected = stats::best_of_n_eval(400, bets, odds, roi, 0.0, 1.0)[0];
        assert!((best - expected).abs() < 0.05, "best={best} expected={expected}");
    }

    #[test]
    fn erfc_and_normal_cdf_high_precision() {
        assert!((stats::normal_cdf(0.0) - 0.5).abs() < 1e-15);
        assert!((stats::normal_cdf(1.0) - 0.8413447460685429).abs() < 1e-14);
        assert!((stats::normal_cdf(1.959963984540054) - 0.975).abs() < 1e-13);
        assert!((stats::normal_cdf(-5.0) - 2.866515718791939e-7).abs() < 1e-15);
    }

    #[test]
    fn best_of_n_and_sprt_sanity() {
        let bn = stats::best_of_n_eval(200, 300, 8.0, 0.8, 0.3, 1.25);
        assert_eq!(bn.len(), 10);
        assert!(bn[0] > 0.8);
        assert!(bn[1] >= 0.0 && bn[1] <= 1.0);
        assert!(bn[3] < bn[9]); // monotonically grows with rules tried

        // independent rules far in the tail: 1 - (1 - p)^200 is 200 p, not zero
        let far = stats::best_of_n_eval(200, 300, 8.0, 0.8, 0.0, 2.0);
        let p = stats::normal_cdf(-(2.0 - 0.8) / far[2]);
        assert!(p > 0.0 && (far[1] / (200.0 * p) - 1.0).abs() < 1e-6);

        let sp = stats::sprt_eval(200, 48, 5.2, 0.8, 1.1, 0.05, 0.10);
        assert!(sp.len() >= 4 + 3 * 7);
        assert!(sp[1] > 0.0 && sp[2] < 0.0); // top > 0 > bottom
        assert!(sp[3] > 0.0); // ASN > 0
    }

    #[test]
    fn invalid_inputs_return_empty_without_panicking() {
        assert!(devig::devig_compare(&[]).is_empty());
        assert!(devig::devig_compare(&[2.0, 0.0]).is_empty());
        assert!(devig::devig_compare(&[2.0, f64::NAN]).is_empty());
        assert!(paths::simulate_paths(0, 10, 8.0, 0.8, 1).is_empty());
        assert!(paths::simulate_paths(10, 0, 8.0, 0.8, 1).is_empty());
        assert!(paths::simulate_paths(10, 10, 0.0, 0.8, 1).is_empty());
        assert!(stats::best_of_n_eval(10, 0, 8.0, 0.8, 0.0, 1.0).is_empty());
        assert!(stats::best_of_n_eval(10, 100, 8.0, 0.8, 1.0, 1.0).is_empty());
        assert!(stats::sprt_eval(10, 11, 5.2, 0.8, 1.1, 0.05, 0.10).is_empty());
        assert!(stats::sprt_eval(0, 0, 5.2, 0.8, 1.1, 0.05, 0.10).is_empty());

        let mismatched = portfolio::solve_portfolio_cvar(
            &[0.5, 0.3, 0.2],
            &[0u32],
            &[0u32, 1u32],
            &[0u32],
            &[0u32],
            &[2.0, 3.0],
            10_000.0,
            0.05,
            0.1,
            1.0,
            1.0,
            1.0,
        );
        assert!(mismatched.is_empty());

        assert!(bootstrap::bootstrap_roi_ci(0, &[100.0], 100, 1).is_empty());
        assert!(bootstrap::bootstrap_roi_ci(10, &[100.0], 0, 1).is_empty());
        assert!(bootstrap::bootstrap_roi_ci(10, &[f64::NAN], 100, 1).is_empty());
        assert!(bootstrap::bootstrap_roi_ci(10, &[-1.0], 100, 1).is_empty());
    }

    #[test]
    fn wide_pays_top_three_from_four_starters() {
        let p4 = [0.4, 0.3, 0.2, 0.1];
        let out4 = portfolio::solve_portfolio_cvar(
            &p4,
            &[1u32, 2, 3], // place 1, quinella 1-2, wide 1-2
            &[0u32, 0, 0],
            &[0u32, 1, 1],
            &[0u32, 0, 0],
            &[1.5, 3.0, 2.0],
            10_000.0,
            0.05,
            0.1,
            1.0,
            1.0,
            1.0,
        );
        let place_p = out4[7];
        let quinella_p = out4[7 + 3];
        let wide_p = out4[7 + 6];
        assert_eq!(place_p, 0.0);
        assert!(wide_p > quinella_p);

        let p6 = [0.3, 0.25, 0.15, 0.12, 0.1, 0.08];
        let out6 = portfolio::solve_portfolio_cvar(
            &p6,
            &[1u32, 2, 3],
            &[0u32, 0, 0],
            &[0u32, 1, 1],
            &[0u32, 0, 0],
            &[1.5, 3.0, 2.0],
            10_000.0,
            0.05,
            0.1,
            1.0,
            1.0,
            1.0,
        );
        assert!(out6[7] > 0.0); // place pays top 2 in 6-horse race
        assert!(out6[7 + 6] > out6[7 + 3]); // wide pays top 3 > quinella (top 2)
    }

    #[test]
    fn conditional_logit_converges_and_handles_collinearity_and_invalid_inputs() {
        let out = optim::fit_conditional_logit_demo(300, 12, 0.6, 1.1, -0.45, 0.75, 42);
        assert!(out.len() >= 15);
        let trace_len = out[14] as usize;
        assert_eq!(out.len(), 15 + trace_len * 5);
        assert_eq!(out[0], 1.0); // converged
        assert!(out[4] < 1e-10); // grad_inf
        assert!(out[2] < out[3]); // final_nll < null_nll
        assert!(out[6] >= 1.0); // cond_h
        assert!(out[10] > 0.0 && out[11] > 0.0 && out[12] > 0.0);

        let low = optim::fit_conditional_logit_demo(300, 12, 0.0, 1.1, -0.45, 0.75, 42);
        let high = optim::fit_conditional_logit_demo(300, 12, 0.95, 1.1, -0.45, 0.75, 42);
        assert_eq!(high[0], 1.0);
        assert!(high[4] < 1e-10);
        assert!(high[6] > low[6]); // collinearity increases condition number
        assert!(high[10] > low[10] && high[11] > low[11]); // and inflates SEs

        assert!(optim::fit_conditional_logit_demo(4, 12, 0.6, 1.0, 0.0, 0.0, 1).is_empty());
        assert!(optim::fit_conditional_logit_demo(100, 1, 0.6, 1.0, 0.0, 0.0, 1).is_empty());
        assert!(optim::fit_conditional_logit_demo(100, 12, 1.0, 1.0, 0.0, 0.0, 1).is_empty());
        assert!(optim::fit_conditional_logit_demo(100, 12, 0.5, f64::NAN, 0.0, 0.0, 1).is_empty());
    }

    #[test]
    fn leakage_sim_shows_bias_ordering_determinism_and_guards() {
        let zero = leakage::simulate_leakage(120, 24, 12, 12, 0.0, 10.0, 200, 1);
        assert_eq!(zero, leakage::simulate_leakage(120, 24, 12, 12, 0.0, 10.0, 200, 1));
        assert_eq!(zero.len(), 4);
        assert!((zero[2] - 1.0 / 12.0).abs() < 0.006);
        assert!((zero[3] - 1.0 / 12.0).abs() < 1e-12);
        assert!(zero[0] > 0.12 && zero[1] > 0.12);

        let skilled = leakage::simulate_leakage(120, 24, 12, 12, 0.8, 10.0, 200, 1);
        assert!(skilled[2] > 1.0 / 12.0 + 0.02);
        assert!(skilled[2] < skilled[3]);
        assert!(skilled[0] > skilled[2]);

        assert!(leakage::simulate_leakage(1, 24, 12, 12, 0.0, 10.0, 10, 1).is_empty());
        assert!(leakage::simulate_leakage(10, 24, 12, 12, 0.0, 10.0, 10, 1).is_empty());
        assert!(leakage::simulate_leakage(120, 1, 12, 12, 0.0, 10.0, 10, 1).is_empty());
        assert!(leakage::simulate_leakage(120, 24, 12, 12, -0.1, 10.0, 10, 1).is_empty());
        assert!(leakage::simulate_leakage(120, 24, 12, 12, 0.0, -1.0, 10, 1).is_empty());
    }
}

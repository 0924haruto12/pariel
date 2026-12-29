//! Monte Carlo cumulative-profit path generator for the hero simulation stage.

use crate::bootstrap::SplitMix64;

/// Cumulative profit (in stakes) of many strategies that all share the same true return.
/// Returns `rules` rows of `bets + 1` values, each row starting at zero.
pub fn simulate_paths(rules: u32, bets: u32, odds: f64, roi: f64, seed: u64) -> Vec<f32> {
    if rules == 0 || bets == 0 || !odds.is_finite() || odds <= 0.0 || !roi.is_finite() {
        return Vec::new();
    }
    let Some(len) = (bets as usize)
        .checked_add(1)
        .and_then(|width| (rules as usize).checked_mul(width))
    else {
        return Vec::new();
    };
    let hit = roi / odds;
    let mut rng = SplitMix64(seed);
    let mut out = Vec::with_capacity(len);
    for _ in 0..rules {
        let mut profit = 0.0_f64;
        out.push(profit as f32);
        for _ in 0..bets {
            profit += if rng.next_f64() < hit { odds - 1.0 } else { -1.0 };
            out.push(profit as f32);
        }
    }
    out
}

//! Deterministic temporal leakage simulator comparing full-period, same-day,
//! and day-exclusive Empirical Bayes prior win-rate aggregation.

use crate::bootstrap::SplitMix64;

/// Simulate synthetic race cards and measure top-ranked hit rate under four estimators:
/// `[all, same_day, prior, oracle]`.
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
    if !(2..=1000).contains(&jockeys)
        || !(2..=jockeys).contains(&runners)
        || !(2..=120).contains(&days)
        || !(1..=50).contains(&races)
        || !(1..=5000).contains(&repeats)
        || !spread.is_finite()
        || !(0.0..=5.0).contains(&spread)
        || !prior_weight.is_finite()
        || !(0.0..=1000.0).contains(&prior_weight)
    {
        return Vec::new();
    }

    let n_jockeys = jockeys as usize;
    let n_days = days as usize;
    let n_races = races as usize;
    let n_runners = runners as usize;
    let n_repeats = repeats as usize;
    let first_test_day = n_days / 2;
    let prior_num = prior_weight / n_runners as f64;
    let fallback_rate = 1.0 / n_runners as f64;

    let mut rng = SplitMix64(seed);
    let mut hit_all = 0.0;
    let mut hit_same_day = 0.0;
    let mut hit_prior = 0.0;
    let mut hit_oracle = 0.0;

    let mut entries = vec![0usize; n_days * n_races * n_runners];
    let mut winners = vec![0usize; n_days * n_races];
    let mut order: Vec<usize> = (0..n_jockeys).collect();
    let mut strength = vec![0.0; n_jockeys];
    let mut starts = vec![0.0; (n_days + 1) * n_jockeys];
    let mut wins = vec![0.0; (n_days + 1) * n_jockeys];

    let rate_before = |day: usize, j: usize, starts: &[f64], wins: &[f64]| -> f64 {
        let denom = starts[day * n_jockeys + j] + prior_weight;
        if denom == 0.0 {
            fallback_rate
        } else {
            (wins[day * n_jockeys + j] + prior_num) / denom
        }
    };

    for _ in 0..n_repeats {
        for s in &mut strength {
            *s = (spread * rng.next_normal()).exp();
        }
        starts[..n_jockeys].fill(0.0);
        wins[..n_jockeys].fill(0.0);

        for day in 0..n_days {
            let prev = day * n_jockeys;
            let next = (day + 1) * n_jockeys;
            starts.copy_within(prev..next, next);
            wins.copy_within(prev..next, next);

            for race in 0..n_races {
                let at = day * n_races + race;
                let mut total = 0.0;
                for slot in 0..n_runners {
                    let pick = slot + (rng.next_f64() * (n_jockeys - slot) as f64).floor() as usize;
                    let pick = pick.min(n_jockeys - 1);
                    order.swap(slot, pick);
                    let j = order[slot];
                    entries[at * n_runners + slot] = j;
                    starts[next + j] += 1.0;
                    total += strength[j];
                }
                let mut left = rng.next_f64() * total;
                let mut winner_slot = n_runners - 1;
                for (slot, &j) in order.iter().enumerate().take(n_runners) {
                    left -= strength[j];
                    if left < 0.0 {
                        winner_slot = slot;
                        break;
                    }
                }
                let winner = order[winner_slot];
                winners[at] = winner;
                wins[next + winner] += 1.0;
            }
        }

        for day in first_test_day..n_days {
            for race in (day * n_races)..((day + 1) * n_races) {
                let race_entries = &entries[(race * n_runners)..((race + 1) * n_runners)];
                let winner = winners[race];

                let mut best = [f64::NEG_INFINITY; 4];
                let mut tied = [0usize; 4];
                let mut won = [false; 4];

                for &j in race_entries {
                    let scores = [
                        rate_before(n_days, j, &starts, &wins),
                        rate_before(day + 1, j, &starts, &wins),
                        rate_before(day, j, &starts, &wins),
                        strength[j],
                    ];
                    let is_win = j == winner;
                    for m in 0..4 {
                        let v = scores[m];
                        if v > best[m] {
                            best[m] = v;
                            tied[m] = 0;
                            won[m] = false;
                        }
                        if v == best[m] {
                            tied[m] += 1;
                            won[m] |= is_win;
                        }
                    }
                }

                if won[0] {
                    hit_all += 1.0 / tied[0] as f64;
                }
                if won[1] {
                    hit_same_day += 1.0 / tied[1] as f64;
                }
                if won[2] {
                    hit_prior += 1.0 / tied[2] as f64;
                }
                if won[3] {
                    hit_oracle += 1.0 / tied[3] as f64;
                }
            }
        }
    }

    let count = (n_repeats * (n_days - first_test_day) * n_races) as f64;
    vec![
        hit_all / count,
        hit_same_day / count,
        hit_prior / count,
        hit_oracle / count,
    ]
}

//! Complementary error function, correlated multiple-testing maximum ROI, and Wald SPRT.

use std::f64::consts::{PI, SQRT_2};

/// High-precision complementary error function without magic coefficient tables.
/// Power series for |x| <= 1.2, Lentz continued fraction for |x| > 1.2.
pub fn erfc(x: f64) -> f64 {
    if x < 0.0 {
        return 2.0 - erfc(-x);
    }
    if x == 0.0 {
        return 1.0;
    }
    let inv_sqrt_pi = 1.0 / PI.sqrt();
    if x <= 1.2 {
        let x2 = 2.0 * x * x;
        let mut term = x;
        let mut sum = x;
        for n in 1..200 {
            term *= x2 / (2 * n + 1) as f64;
            sum += term;
            if term.abs() <= sum.abs() * 1e-16 {
                break;
            }
        }
        let erf = 2.0 * inv_sqrt_pi * (-x * x).exp() * sum;
        return (1.0 - erf).clamp(0.0, 1.0);
    }

    // Lentz continued fraction: 1 / (x + 0.5 / (x + 1.0 / (x + 1.5 / ...)))
    let tiny = 1e-300;
    let mut f = x;
    let mut c = f;
    let mut d = 0.0_f64;
    for k in 1..500 {
        let a = 0.5 * k as f64;
        d = x + a * d;
        if d.abs() < tiny {
            d = tiny;
        }
        c = x + a / c;
        if c.abs() < tiny {
            c = tiny;
        }
        d = 1.0 / d;
        let delta = c * d;
        f *= delta;
        if (delta - 1.0).abs() < 1e-15 {
            break;
        }
    }
    ((-x * x).exp() * inv_sqrt_pi / f).clamp(0.0, 1.0)
}

pub fn normal_cdf(z: f64) -> f64 {
    0.5 * erfc(-z / SQRT_2)
}

/// Correlated multiple-testing maximum ROI expectation and tail probability.
/// Returns `[top_expected, chance, sd, ...curve for k in [1, 10, 50, 100, 500, 1000, 5000]]`.
pub fn best_of_n_eval(
    rules: u32,
    n: u32,
    odds: f64,
    null_roi: f64,
    alike: f64,
    seen: f64,
) -> Vec<f64> {
    if rules == 0
        || n == 0
        || !odds.is_finite()
        || odds <= 1.0
        || !null_roi.is_finite()
        || null_roi <= 0.0
        || null_roi >= odds
        || !alike.is_finite()
        || !(0.0..1.0).contains(&alike)
        || !seen.is_finite()
    {
        return Vec::new();
    }
    let p = null_roi / odds;
    let sd = odds * (p * (1.0 - p) / n as f64).sqrt();
    let step = 0.02_f64;
    let cdf_pos: Vec<f64> = (1..=500).map(|i| normal_cdf(i as f64 * step)).collect();
    let cdf_neg: Vec<f64> = (1..=500).map(|i| normal_cdf(-(i as f64) * step)).collect();

    let expected = |k: u32| -> f64 {
        let kf = k as f64;
        let mut total = 0.5 - 0.5_f64.powf(kf);
        for (&cp, &cn) in cdf_pos.iter().zip(cdf_neg.iter()) {
            total += 1.0 - cp.powf(kf) - cn.powf(kf);
        }
        total * step
    };

    let own = (1.0 - alike).sqrt();
    let shared = alike.sqrt();
    let top = null_roi + sd * own * expected(rules);
    let z = (seen - null_roi) / sd;
    let inv_sqrt_2pi = 1.0 / (2.0 * PI).sqrt();

    let mut chance = 0.0;
    for i in -300..=300 {
        let u = i as f64 / 50.0;
        // 1 - (1 - tail)^rules, written so that a tiny tail is not lost to cancellation
        let tail = normal_cdf((shared * u - z) / own);
        let any_above = -(rules as f64 * (-tail).ln_1p()).exp_m1();
        chance += any_above * (-0.5 * u * u).exp() * inv_sqrt_2pi / 50.0;
    }

    let curve_ks = [1u32, 10, 50, 100, 500, 1000, 5000];
    let mut out = Vec::with_capacity(3 + curve_ks.len());
    out.push(top);
    out.push(chance.clamp(0.0, 1.0));
    out.push(sd);
    for k in curve_ks {
        out.push(null_roi + sd * own * expected(k));
    }
    out
}

/// Wald Sequential Probability Ratio Test.
/// Returns `[score, top, bottom, asn, ...(size, stop_low_or_neg1, stop_high_or_neg1) per size]`.
pub fn sprt_eval(
    n: u32,
    hits: u32,
    odds: f64,
    bad_roi: f64,
    good_roi: f64,
    alpha: f64,
    beta: f64,
) -> Vec<f64> {
    if n == 0
        || hits > n
        || odds <= 1.0
        || !(0.0 < bad_roi && bad_roi < good_roi && good_roi < odds)
        || !(0.0 < alpha && alpha < 0.5 && 0.0 < beta && beta < 0.5)
    {
        return Vec::new();
    }
    let p0 = bad_roi / odds;
    let p1 = good_roi / odds;
    let win = (p1 / p0).ln();
    let lose = ((1.0 - p1) / (1.0 - p0)).ln();
    let score = hits as f64 * win + (n - hits) as f64 * lose;
    let top = ((1.0 - beta) / alpha).ln();
    let bottom = (beta / (1.0 - alpha)).ln();
    let drift = p1 * win + (1.0 - p1) * lose;
    let asn = ((1.0 - beta) * top + beta * bottom) / drift;

    let mut sizes = vec![50u32, 100, 200, 500, 1000, 2000, 5000, n];
    sizes.sort_unstable();
    sizes.dedup();

    let mut out = Vec::with_capacity(4 + sizes.len() * 3);
    out.push(score);
    out.push(top);
    out.push(bottom);
    out.push(asn);
    for size in sizes {
        let sf = size as f64;
        let low_line = (bottom - sf * lose) / (win - lose);
        let high_line = (top - sf * lose) / (win - lose);
        let stop_low = if low_line >= 0.0 {
            low_line.floor().max(0.0)
        } else {
            -1.0
        };
        let stop_high = if high_line <= sf {
            high_line.ceil()
        } else {
            -1.0
        };
        out.push(sf);
        out.push(stop_low);
        out.push(stop_high);
    }
    out
}

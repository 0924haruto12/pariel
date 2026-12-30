//! Deterministic SplitMix64 PRNG and Poisson(1) bootstrap ROI confidence intervals.

pub(crate) struct SplitMix64(pub(crate) u64);

impl SplitMix64 {
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    pub(crate) fn next_f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / ((1u64 << 53) as f64)
    }

    pub(crate) fn next_normal(&mut self) -> f64 {
        let u1 = (1.0 - self.next_f64()).max(1e-15);
        let u2 = self.next_f64();
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }

    fn poisson_one(&mut self, limit: f64) -> f64 {
        let mut k = 0u32;
        let mut product = self.next_f64();
        while product > limit {
            k += 1;
            product *= self.next_f64();
        }
        k as f64
    }
}

fn quantile(ordered: &[f64], q: f64) -> f64 {
    let place = q * (ordered.len() - 1) as f64;
    let low = place.floor() as usize;
    let high = (low + 1).min(ordered.len() - 1);
    ordered[low] + (ordered[high] - ordered[low]) * (place - low as f64)
}

/// Deterministic Poisson(1) bootstrap ROI confidence interval, 16-bin histogram, and moments.
/// Returns `[roi, low95, high95, prob_over_100, hist_min, hist_max, ...16 bin fractions,
/// boot_mean, boot_sd, skewness, excess_kurtosis, norm_low95, norm_high95]`.
pub fn bootstrap_roi_ci(n: u32, paid: &[f64], draws: u32, seed: u64) -> Vec<f64> {
    if n == 0 || draws == 0 || paid.iter().any(|p| !p.is_finite() || *p < 0.0) {
        return Vec::new();
    }
    let n_f = n as f64;
    let paid_sum: f64 = paid.iter().sum();
    let roi = paid_sum / (100.0 * n_f);
    let draw_count = draws as usize;
    let mut rng = SplitMix64(seed);
    let limit = (-1.0_f64).exp();
    let denom = 100.0 * n_f;

    let mut found: Vec<f64> = Vec::with_capacity(draw_count);
    let mut over = 0usize;
    for _ in 0..draw_count {
        let mut total = 0.0;
        for &p in paid {
            total += p * rng.poisson_one(limit);
        }
        let sample_roi = total / denom;
        if sample_roi > 1.0 {
            over += 1;
        }
        found.push(sample_roi);
    }
    found.sort_by(|a, b| a.total_cmp(b));

    let low95 = quantile(&found, 0.025);
    let high95 = quantile(&found, 0.975);
    let prob_over = over as f64 / draw_count as f64;

    let mut hist_min = found[0];
    let mut hist_max = found[found.len() - 1];
    if (hist_max - hist_min).abs() < 1e-12 {
        hist_min = (hist_min - 0.05).max(0.0);
        hist_max += 0.05;
    }
    let width = hist_max - hist_min;
    const BINS: usize = 16;
    let mut counts = [0usize; BINS];
    for &v in &found {
        let raw_idx = ((v - hist_min) / width * BINS as f64).floor() as isize;
        let idx = raw_idx.clamp(0, (BINS - 1) as isize) as usize;
        counts[idx] += 1;
    }

    let boot_mean = found.iter().sum::<f64>() / draw_count as f64;
    let mut m2 = 0.0;
    let mut m3 = 0.0;
    let mut m4 = 0.0;
    for &v in &found {
        let d = v - boot_mean;
        let d2 = d * d;
        m2 += d2;
        m3 += d2 * d;
        m4 += d2 * d2;
    }
    let count_f = draw_count as f64;
    let boot_var = m2 / count_f;
    let boot_sd = boot_var.sqrt();
    let (skewness, excess_kurtosis) = if boot_sd <= 1e-15 {
        (0.0, 0.0)
    } else {
        (
            (m3 / count_f) / (boot_sd * boot_sd * boot_sd),
            (m4 / count_f) / (boot_var * boot_var) - 3.0,
        )
    };
    const Z975: f64 = 1.959963984540054;
    let norm_low95 = (roi - Z975 * boot_sd).max(0.0);
    let norm_high95 = roi + Z975 * boot_sd;

    let mut out = Vec::with_capacity(6 + BINS + 6);
    out.push(roi);
    out.push(low95);
    out.push(high95);
    out.push(prob_over);
    out.push(hist_min);
    out.push(hist_max);
    for c in counts {
        out.push(c as f64 / draw_count as f64);
    }
    out.push(boot_mean);
    out.push(boot_sd);
    out.push(skewness);
    out.push(excess_kurtosis);
    out.push(norm_low95);
    out.push(norm_high95);
    out
}

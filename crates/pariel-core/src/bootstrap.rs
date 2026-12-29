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

/// Deterministic Poisson(1) bootstrap ROI confidence interval and 16-bin histogram.
/// Returns `[roi, low95, high95, prob_over_100, hist_min, hist_max, ...16 bin fractions]`.
pub fn bootstrap_roi_ci(n: u32, paid: &[f64], draws: u32, seed: u64) -> Vec<f64> {
    let n_f = n.max(1) as f64;
    let paid_sum: f64 = paid.iter().sum();
    let roi = paid_sum / (100.0 * n_f);
    let draw_count = draws.max(1) as usize;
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

    let mut out = Vec::with_capacity(6 + BINS);
    out.push(roi);
    out.push(low95);
    out.push(high95);
    out.push(prob_over);
    out.push(hist_min);
    out.push(hist_max);
    for c in counts {
        out.push(c as f64 / draw_count as f64);
    }
    out
}

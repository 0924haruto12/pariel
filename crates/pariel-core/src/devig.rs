//! Implied-probability de-vigging solvers (proportional, power, Shin 1993, odds ratio).

fn scaled(values: &[f64]) -> Vec<f64> {
    let total: f64 = values.iter().sum();
    if total <= 0.0 {
        return vec![0.0; values.len()];
    }
    values.iter().map(|v| v / total).collect()
}

fn solve<F>(f: F, mut low: f64, mut high: f64, steps: usize) -> f64
where
    F: Fn(f64) -> f64,
{
    let rising = f(high) > f(low);
    for _ in 0..steps {
        let middle = 0.5 * (low + high);
        if middle == low || middle == high {
            break;
        }
        if (f(middle) > 0.0) == rising {
            high = middle;
        } else {
            low = middle;
        }
    }
    0.5 * (low + high)
}

/// Compare four textbook de-vigging methods on decimal odds.
/// Returns `[k, z, c, ...(plain, power, shin, ratio) per runner]`.
pub fn devig_compare(odds: &[f64]) -> Vec<f64> {
    if odds.is_empty() || odds.iter().any(|o| !o.is_finite() || *o <= 0.0) {
        return Vec::new();
    }
    let raw: Vec<f64> = odds.iter().map(|o| 1.0 / o).collect();
    let total: f64 = raw.iter().sum();
    let plain = scaled(&raw);

    let k = solve(
        |exp| odds.iter().map(|o| (1.0 / o).powf(exp)).sum::<f64>() - 1.0,
        0.01,
        50.0,
        200,
    );
    let power_raw: Vec<f64> = odds.iter().map(|o| (1.0 / o).powf(k)).collect();
    let power = scaled(&power_raw);

    let (z, shin) = if total <= 1.0 {
        (0.0, plain.clone())
    } else {
        let chances = |zv: f64| -> Vec<f64> {
            let denom = 2.0 * (1.0 - zv);
            raw.iter()
                .map(|r| ((zv * zv + 4.0 * (1.0 - zv) * r * r / total).sqrt() - zv) / denom)
                .collect()
        };
        let z_sol = solve(
            |zv| chances(zv).iter().sum::<f64>() - 1.0,
            0.0,
            0.99,
            200,
        );
        (z_sol, scaled(&chances(z_sol)))
    };

    let clamped: Vec<f64> = raw.iter().map(|r| r.min(1.0 - 1e-9)).collect();
    let c = solve(
        |cv| {
            clamped
                .iter()
                .map(|r| r / (cv + r - cv * r))
                .sum::<f64>()
                - 1.0
        },
        1e-6,
        1e6,
        300,
    );
    let ratio_raw: Vec<f64> = clamped.iter().map(|r| r / (c + r - c * r)).collect();
    let ratio = scaled(&ratio_raw);

    let mut out = Vec::with_capacity(3 + odds.len() * 4);
    out.push(k);
    out.push(z);
    out.push(c);
    for i in 0..odds.len() {
        out.push(plain[i]);
        out.push(power[i]);
        out.push(shin[i]);
        out.push(ratio[i]);
    }
    out
}

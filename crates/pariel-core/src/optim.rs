//! Pure-Rust conditional logit (within-race softmax) MLE solver with analytic
//! gradient, race-wise Hessian, escalating Levenberg-Marquardt damping, and
//! Armijo backtracking line search with ULP-regime gradient fallback.

use crate::bootstrap::SplitMix64;
use std::f64::consts::PI;

const D: usize = 3;
const MAX_ITERATIONS: usize = 40;
const GRADIENT_TOLERANCE: f64 = 1e-10;
const ARMIJO: f64 = 1e-4;
const LM_DAMPINGS: [f64; 6] = [0.0, 1e-12, 1e-9, 1e-6, 1e-3, 1e-1];

struct EvalState {
    loss: f64,
    grad: [f64; D],
    hess: [[f64; D]; D],
    grad_inf: f64,
    brier: f64,
}

fn dot3(a: &[f64; D], b: &[f64; D]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn inf_norm3(v: &[f64; D]) -> f64 {
    v[0].abs().max(v[1].abs()).max(v[2].abs())
}

fn evaluate_conditional_logit(
    x: &[[f64; D]],
    winners: &[usize],
    runners: usize,
    beta: &[f64; D],
) -> EvalState {
    let races = winners.len();
    let mut loss = 0.0;
    let mut grad = [0.0; D];
    let mut hess = [[0.0; D]; D];
    let mut brier = 0.0;
    let mut logits = vec![0.0; runners];
    let mut probs = vec![0.0; runners];

    for (r, &winner) in winners.iter().enumerate() {
        let base = r * runners;
        let mut max_logit = f64::NEG_INFINITY;
        for i in 0..runners {
            let l = dot3(&x[base + i], beta);
            logits[i] = l;
            if l > max_logit {
                max_logit = l;
            }
        }
        let mut sum_exp = 0.0;
        for i in 0..runners {
            let w = (logits[i] - max_logit).exp();
            probs[i] = w;
            sum_exp += w;
        }
        let log_sum_exp = max_logit + sum_exp.ln();
        loss += log_sum_exp - logits[winner];

        let inv_sum = 1.0 / sum_exp;
        let mut mu = [0.0; D];
        for i in 0..runners {
            let p = probs[i] * inv_sum;
            probs[i] = p;
            let yi = if i == winner { 1.0 } else { 0.0 };
            let diff = p - yi;
            brier += diff * diff;
            let xi = &x[base + i];
            mu[0] += p * xi[0];
            mu[1] += p * xi[1];
            mu[2] += p * xi[2];
        }
        let xw = &x[base + winner];
        for a in 0..D {
            grad[a] += mu[a] - xw[a];
        }
        for i in 0..runners {
            let p = probs[i];
            let xi = &x[base + i];
            let dx = [xi[0] - mu[0], xi[1] - mu[1], xi[2] - mu[2]];
            for a in 0..D {
                let pd = p * dx[a];
                for b in 0..D {
                    hess[a][b] += pd * dx[b];
                }
            }
        }
    }

    let inv_races = 1.0 / races as f64;
    let grad_inf = inf_norm3(&grad);
    EvalState {
        loss,
        grad,
        hess,
        grad_inf,
        brier: brier * inv_races,
    }
}

fn solve_3x3(mut a: [[f64; D]; D], mut b: [f64; D]) -> Option<[f64; D]> {
    for col in 0..D {
        let mut pivot_row = col;
        let mut pivot_abs = a[col][col].abs();
        for (row, r_data) in a.iter().enumerate().skip(col + 1) {
            let val = r_data[col].abs();
            if val > pivot_abs {
                pivot_abs = val;
                pivot_row = row;
            }
        }
        if !pivot_abs.is_finite() || pivot_abs < 1e-18 {
            return None;
        }
        if pivot_row != col {
            a.swap(col, pivot_row);
            b.swap(col, pivot_row);
        }
        let pivot = a[col][col];
        for row in (col + 1)..D {
            let factor = a[row][col] / pivot;
            a[row][col] = 0.0;
            for k in (col + 1)..D {
                a[row][k] -= factor * a[col][k];
            }
            b[row] -= factor * b[col];
        }
    }

    let mut x = [0.0; D];
    for row in (0..D).rev() {
        let mut sum = b[row];
        for k in (row + 1)..D {
            sum -= a[row][k] * x[k];
        }
        let v = sum / a[row][row];
        if !v.is_finite() {
            return None;
        }
        x[row] = v;
    }
    Some(x)
}

fn solve_hessian_lm(hess: &[[f64; D]; D], grad: &[f64; D]) -> Option<([f64; D], f64)> {
    for &lambda in &LM_DAMPINGS {
        let mut damped = *hess;
        for (i, row) in damped.iter_mut().enumerate() {
            row[i] += lambda;
        }
        if let Some(step) = solve_3x3(damped, *grad) {
            let directional = dot3(grad, &step);
            if directional.is_finite() && directional > 0.0 {
                return Some((step, lambda));
            }
        }
    }
    None
}

fn invert_3x3(hess: &[[f64; D]; D]) -> [[f64; D]; D] {
    for &lambda in &[0.0, 1e-12, 1e-9, 1e-6, 1e-3] {
        let mut damped = *hess;
        for (i, row) in damped.iter_mut().enumerate() {
            row[i] += lambda;
        }
        let mut inv = [[0.0; D]; D];
        let mut ok = true;
        for col in 0..D {
            let mut rhs = [0.0; D];
            rhs[col] = 1.0;
            if let Some(sol) = solve_3x3(damped, rhs) {
                for row in 0..D {
                    inv[row][col] = sol[row];
                }
            } else {
                ok = false;
                break;
            }
        }
        if ok {
            return inv;
        }
    }
    [[0.0; D]; D]
}

/// Exact eigenvalues of a real symmetric 3x3 matrix via trigonometric method.
fn sym_3x3_eigenvalues(a: &[[f64; D]; D]) -> [f64; D] {
    let p1 = a[0][1] * a[0][1] + a[0][2] * a[0][2] + a[1][2] * a[1][2];
    if p1 == 0.0 {
        let mut eigs = [a[0][0], a[1][1], a[2][2]];
        eigs.sort_by(|x, y| x.total_cmp(y));
        return eigs;
    }
    let q = (a[0][0] + a[1][1] + a[2][2]) / 3.0;
    let d0 = a[0][0] - q;
    let d1 = a[1][1] - q;
    let d2 = a[2][2] - q;
    let p2 = d0 * d0 + d1 * d1 + d2 * d2 + 2.0 * p1;
    let p = (p2 / 6.0).sqrt();
    let inv_p = 1.0 / p;
    let b = [
        [d0 * inv_p, a[0][1] * inv_p, a[0][2] * inv_p],
        [a[1][0] * inv_p, d1 * inv_p, a[1][2] * inv_p],
        [a[2][0] * inv_p, a[2][1] * inv_p, d2 * inv_p],
    ];
    let det_b = b[0][0] * (b[1][1] * b[2][2] - b[1][2] * b[2][1])
        - b[0][1] * (b[1][0] * b[2][2] - b[1][2] * b[2][0])
        + b[0][2] * (b[1][0] * b[2][1] - b[1][1] * b[2][0]);
    let r = (det_b * 0.5).clamp(-1.0, 1.0);
    let phi = r.acos() / 3.0;
    let eig3 = q + 2.0 * p * phi.cos();
    let eig1 = q + 2.0 * p * (phi + 2.0 * PI / 3.0).cos();
    let eig2 = 3.0 * q - eig1 - eig3;
    let mut eigs = [eig1, eig2, eig3];
    eigs.sort_by(|x, y| x.total_cmp(y));
    eigs
}

/// Deterministic synthetic conditional logit (within-race softmax) MLE demo.
/// Returns `[converged, iters, final_nll, null_nll, final_grad_inf, brier, cond_h,
/// beta0, beta1, beta2, se0, se1, se2, max_lm_lambda, trace_len,
/// ...(iter, mean_nll, grad_inf, step_scale, lm_lambda)]`.
pub fn fit_conditional_logit_demo(
    races: u32,
    runners: u32,
    corr: f64,
    beta0: f64,
    beta1: f64,
    beta2: f64,
    seed: u64,
) -> Vec<f64> {
    if !(5..=5000).contains(&races)
        || !(2..=28).contains(&runners)
        || !corr.is_finite()
        || !(0.0..=0.995).contains(&corr)
        || ![beta0, beta1, beta2]
            .iter()
            .all(|b| b.is_finite() && b.abs() <= 10.0)
    {
        return Vec::new();
    }

    let n_races = races as usize;
    let n_runners = runners as usize;
    let beta_true = [beta0, beta1, beta2];
    let orth = (1.0 - corr * corr).max(0.0).sqrt();

    let mut rng = SplitMix64(seed);
    let mut x = Vec::with_capacity(n_races * n_runners);
    let mut winners = Vec::with_capacity(n_races);
    let mut logits = vec![0.0; n_runners];
    let mut weights = vec![0.0; n_runners];

    for _ in 0..n_races {
        let mut max_logit = f64::NEG_INFINITY;
        for logit in logits.iter_mut().take(n_runners) {
            let u1 = rng.next_normal();
            let u2 = rng.next_normal();
            let u3 = rng.next_normal();
            let row = [u1, corr * u1 + orth * u2, u3];
            let l = dot3(&row, &beta_true);
            *logit = l;
            if l > max_logit {
                max_logit = l;
            }
            x.push(row);
        }
        let mut sum_w = 0.0;
        for i in 0..n_runners {
            let w = (logits[i] - max_logit).exp();
            weights[i] = w;
            sum_w += w;
        }
        let mut draw = rng.next_f64() * sum_w;
        let mut winner = n_runners - 1;
        for (i, &w) in weights.iter().enumerate() {
            draw -= w;
            if draw < 0.0 {
                winner = i;
                break;
            }
        }
        winners.push(winner);
    }

    let inv_races = 1.0 / n_races as f64;
    let mut beta = [1.0 / D as f64; D];
    let mut state = evaluate_conditional_logit(&x, &winners, n_runners, &beta);
    let mut trace: Vec<(f64, f64, f64, f64, f64)> = Vec::with_capacity(MAX_ITERATIONS + 1);
    trace.push((0.0, state.loss * inv_races, state.grad_inf, 1.0, 0.0));

    let mut converged = false;
    let mut iters = 0usize;
    let mut max_lm_lambda = 0.0_f64;

    for iter in 0..MAX_ITERATIONS {
        if state.grad_inf < GRADIENT_TOLERANCE {
            converged = true;
            break;
        }
        let Some((step, lambda)) = solve_hessian_lm(&state.hess, &state.grad) else {
            break;
        };
        if lambda > max_lm_lambda {
            max_lm_lambda = lambda;
        }
        let directional = dot3(&state.grad, &step);

        let mut accepted: Option<([f64; D], EvalState, f64)> = None;
        let mut fallback: Option<(f64, [f64; D], EvalState, f64)> = None;
        let mut scale = 1.0_f64;
        for _ in 0..40 {
            let candidate = [
                beta[0] - scale * step[0],
                beta[1] - scale * step[1],
                beta[2] - scale * step[2],
            ];
            let next = evaluate_conditional_logit(&x, &winners, n_runners, &candidate);
            if next.loss.is_finite() {
                if next.grad_inf < GRADIENT_TOLERANCE {
                    accepted = Some((candidate, next, scale));
                    break;
                }
                if next.loss <= state.loss - ARMIJO * scale * directional && candidate != beta {
                    accepted = Some((candidate, next, scale));
                    break;
                }
                if next.grad_inf < 0.99 * state.grad_inf
                    && fallback
                        .as_ref()
                        .is_none_or(|(best_g, _, _, _)| next.grad_inf < *best_g)
                {
                    fallback = Some((next.grad_inf, candidate, next, scale));
                }
            }
            scale *= 0.5;
        }

        let Some((next_beta, next_state, used_scale)) =
            accepted.or_else(|| fallback.map(|(_, cb, ns, sc)| (cb, ns, sc)))
        else {
            break;
        };
        beta = next_beta;
        state = next_state;
        iters = iter + 1;
        trace.push((
            iters as f64,
            state.loss * inv_races,
            state.grad_inf,
            used_scale,
            lambda,
        ));
        if state.grad_inf < GRADIENT_TOLERANCE {
            converged = true;
            break;
        }
    }

    let eigs = sym_3x3_eigenvalues(&state.hess);
    let cond_h = eigs[2] / eigs[0].max(1e-15);
    let inv_h = invert_3x3(&state.hess);
    let se = [
        inv_h[0][0].max(0.0).sqrt(),
        inv_h[1][1].max(0.0).sqrt(),
        inv_h[2][2].max(0.0).sqrt(),
    ];

    let mut out = Vec::with_capacity(15 + trace.len() * 5);
    out.push(if converged { 1.0 } else { 0.0 });
    out.push(iters as f64);
    out.push(state.loss * inv_races);
    out.push((n_runners as f64).ln());
    out.push(state.grad_inf);
    out.push(state.brier);
    out.push(cond_h);
    out.push(beta[0]);
    out.push(beta[1]);
    out.push(beta[2]);
    out.push(se[0]);
    out.push(se[1]);
    out.push(se[2]);
    out.push(max_lm_lambda);
    out.push(trace.len() as f64);
    for (it, mean_nll, g_inf, sc, lam) in trace {
        out.push(it);
        out.push(mean_nll);
        out.push(g_inf);
        out.push(sc);
        out.push(lam);
    }
    out
}

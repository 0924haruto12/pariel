//! Harville joint-hit enumeration and capped-simplex SPG CRRA/Kelly optimization with 95% CVaR.

use std::collections::BTreeMap;

fn pair_key(a: usize, b: usize) -> (usize, usize) {
    if a < b {
        (a, b)
    } else {
        (b, a)
    }
}

fn trio_key(a: usize, b: usize, c: usize) -> (usize, usize, usize) {
    let mut arr = [a, b, c];
    arr.sort_unstable();
    (arr[0], arr[1], arr[2])
}

fn project_capped_simplex(xs: &[f64], uppers: &[f64], cap: f64) -> Vec<f64> {
    let clipped: Vec<f64> = xs
        .iter()
        .zip(uppers.iter())
        .map(|(&x, &u)| x.clamp(0.0, u))
        .collect();
    let clipped_sum: f64 = clipped.iter().sum();
    if cap <= 0.0 || clipped_sum <= cap + 1e-13 {
        return clipped;
    }
    let hi = xs.iter().copied().fold(0.0_f64, f64::max);
    if hi <= 0.0 {
        return vec![0.0; xs.len()];
    }
    let mut lo = 0.0;
    let mut hi_b = hi;
    for _ in 0..52 {
        let mid = 0.5 * (lo + hi_b);
        let s: f64 = xs
            .iter()
            .zip(uppers.iter())
            .map(|(&x, &u)| (x - mid).clamp(0.0, u))
            .sum();
        if s > cap {
            lo = mid;
        } else {
            hi_b = mid;
        }
    }
    xs.iter()
        .zip(uppers.iter())
        .map(|(&x, &u)| (x - hi_b).clamp(0.0, u))
        .collect()
}

/// Simultaneous multi-ticket CRRA/Kelly optimization with a quadratic penalty on estimation error.
/// Ticket kind codes: 0=win, 1=place, 2=quinella, 3=wide, 4=exacta, 5=trio, 6=trifecta.
/// Returns `[cost, roi, hit_prob, profit_prob, torigami_prob, log_g, cvar95,
/// ...(prob, share, stake) per ticket,
/// perm_count, state_count, spg_iters, final_pg_inf, final_obj, trace_len,
/// ...(iter, obj, pg_inf) per trace entry]`.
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
    let n_runners = win_probs.len();
    let n_tickets = ticket_odds.len();
    if n_runners < 3
        || n_tickets == 0
        || ticket_kinds.len() != n_tickets
        || h0.len() != n_tickets
        || h1.len() != n_tickets
        || h2.len() != n_tickets
    {
        return Vec::new();
    }
    let place_paid: usize = if n_runners >= 8 {
        3
    } else if n_runners >= 5 {
        2
    } else {
        0
    };
    let wide_paid: usize = if n_runners >= 4 { 3 } else { 0 };

    let mut win_map: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let mut place_map: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let mut quinella_map: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    let mut wide_map: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    let mut exacta_map: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    let mut trio_map: BTreeMap<(usize, usize, usize), Vec<usize>> = BTreeMap::new();
    let mut trifecta_map: BTreeMap<(usize, usize, usize), Vec<usize>> = BTreeMap::new();

    for (idx, &k) in ticket_kinds.iter().enumerate() {
        let a = h0[idx] as usize;
        let b = h1[idx] as usize;
        let c = h2[idx] as usize;
        if a >= n_runners {
            continue;
        }
        match k {
            0 => win_map.entry(a).or_default().push(idx),
            1 => place_map.entry(a).or_default().push(idx),
            2 if b < n_runners => quinella_map.entry(pair_key(a, b)).or_default().push(idx),
            3 if b < n_runners => wide_map.entry(pair_key(a, b)).or_default().push(idx),
            4 if b < n_runners => exacta_map.entry((a, b)).or_default().push(idx),
            5 if b < n_runners && c < n_runners => {
                trio_map.entry(trio_key(a, b, c)).or_default().push(idx)
            }
            6 if b < n_runners && c < n_runners => {
                trifecta_map.entry((a, b, c)).or_default().push(idx)
            }
            _ => {}
        }
    }

    let b_pow: Vec<f64> = win_probs
        .iter()
        .map(|&p| if p > 0.0 { p.powf(discount_b) } else { 0.0 })
        .collect();
    let c_pow: Vec<f64> = win_probs
        .iter()
        .map(|&p| if p > 0.0 { p.powf(discount_c) } else { 0.0 })
        .collect();
    let total_b: f64 = b_pow.iter().sum();
    let total_c: f64 = c_pow.iter().sum();

    let mut cases_map: BTreeMap<Vec<usize>, f64> = BTreeMap::new();
    let mut hit_buf: Vec<usize> = Vec::with_capacity(8);

    for i in 0..n_runners {
        let rest_b = total_b - b_pow[i];
        if rest_b <= 1e-15 {
            continue;
        }
        let scale_i = win_probs[i] / rest_b;
        let ci = c_pow[i];
        for j in 0..n_runners {
            if j == i {
                continue;
            }
            let pij = scale_i * b_pow[j];
            let rest_c = total_c - ci - c_pow[j];
            if rest_c <= 1e-15 {
                continue;
            }
            let scale_ij = pij / rest_c;
            for (k, &ck) in c_pow.iter().enumerate() {
                if k == i || k == j {
                    continue;
                }
                let chance = scale_ij * ck;
                if chance <= 0.0 {
                    continue;
                }
                hit_buf.clear();
                if let Some(ws) = win_map.get(&i) {
                    hit_buf.extend_from_slice(ws);
                }
                if place_paid >= 2 && !place_map.is_empty() {
                    if let Some(ws) = place_map.get(&i) {
                        hit_buf.extend_from_slice(ws);
                    }
                    if let Some(ws) = place_map.get(&j) {
                        hit_buf.extend_from_slice(ws);
                    }
                    if place_paid == 3 {
                        if let Some(ws) = place_map.get(&k) {
                            hit_buf.extend_from_slice(ws);
                        }
                    }
                }
                if !exacta_map.is_empty() {
                    if let Some(ws) = exacta_map.get(&(i, j)) {
                        hit_buf.extend_from_slice(ws);
                    }
                }
                if !quinella_map.is_empty() {
                    if let Some(ws) = quinella_map.get(&pair_key(i, j)) {
                        hit_buf.extend_from_slice(ws);
                    }
                }
                if wide_paid == 3 && !wide_map.is_empty() {
                    if let Some(ws) = wide_map.get(&pair_key(i, j)) {
                        hit_buf.extend_from_slice(ws);
                    }
                    if let Some(ws) = wide_map.get(&pair_key(i, k)) {
                        hit_buf.extend_from_slice(ws);
                    }
                    if let Some(ws) = wide_map.get(&pair_key(j, k)) {
                        hit_buf.extend_from_slice(ws);
                    }
                }
                if !trio_map.is_empty() {
                    if let Some(ws) = trio_map.get(&trio_key(i, j, k)) {
                        hit_buf.extend_from_slice(ws);
                    }
                }
                if !trifecta_map.is_empty() {
                    if let Some(ws) = trifecta_map.get(&(i, j, k)) {
                        hit_buf.extend_from_slice(ws);
                    }
                }
                hit_buf.sort_unstable();
                *cases_map.entry(hit_buf.clone()).or_insert(0.0) += chance;
            }
        }
    }

    let cases: Vec<(f64, Vec<usize>)> = cases_map.into_iter().map(|(h, c)| (c, h)).collect();
    let mut probs = vec![0.0; n_tickets];
    for (ch, hit) in &cases {
        for &idx in hit {
            probs[idx] += ch;
        }
    }

    let eta = risk_aversion.max(1.0);
    // Log utility bets half of the optimum. The race limit applies to the halved bet,
    // so the optimum itself is searched under twice the limit.
    let scale = if (eta - 1.0).abs() < 1e-9 { 0.5 } else { 1.0 };
    let cap = (max_race / scale).min(0.85);
    let max_ticket = cap * 0.6;
    let uppers: Vec<f64> = (0..n_tickets)
        .map(|i| {
            if max_race > 0.0 && probs[i] * ticket_odds[i] >= 1.0 {
                max_ticket
            } else {
                0.0
            }
        })
        .collect();

    let perm_count = (n_runners * (n_runners - 1) * (n_runners - 2)) as f64;
    let state_count = cases.len() as f64;
    let mut spg_iters = 0usize;
    let mut final_pg_inf = 0.0_f64;
    let mut final_obj = 0.0_f64;
    let mut trace: Vec<(f64, f64, f64)> = Vec::new();

    let mut shares = vec![0.0; n_tickets];
    if uppers.iter().any(|&u| u > 0.0) {
        let pen: Vec<f64> = (0..n_tickets)
            .map(|i| {
                let t = ticket_odds[i] * probs[i] * err_scale;
                t * t + 1e-4
            })
            .collect();

        let obj_and_grad = |f: &[f64]| -> (f64, Vec<f64>) {
            let tot: f64 = f.iter().sum();
            let mut val = 0.0;
            let mut grad = vec![0.0; n_tickets];
            for i in 0..n_tickets {
                val += 0.5 * pen[i] * f[i] * f[i];
                grad[i] = pen[i] * f[i];
            }
            for (ch, hit) in &cases {
                let gross: f64 = hit.iter().map(|&i| f[i] * ticket_odds[i]).sum();
                let w = 1.0 - tot + gross;
                if w <= 1e-9 {
                    return (1e18, vec![0.0; n_tickets]);
                }
                let du = if (eta - 1.0).abs() < 1e-9 {
                    val -= ch * w.ln();
                    ch / w
                } else {
                    val -= ch * ((w.powf(1.0 - eta) - 1.0) / (1.0 - eta));
                    ch * w.powf(-eta)
                };
                for g in &mut grad {
                    *g += du;
                }
                for &i in hit {
                    grad[i] -= du * ticket_odds[i];
                }
            }
            (val, grad)
        };

        let mut f = vec![0.0; n_tickets];
        let (mut val, mut grad) = obj_and_grad(&f);
        let mut alpha = 1.0_f64;

        let pg_norm = |cur_f: &[f64], cur_grad: &[f64]| -> f64 {
            let shifted: Vec<f64> = cur_f
                .iter()
                .zip(cur_grad.iter())
                .map(|(&x, &g)| x - g)
                .collect();
            let proj = project_capped_simplex(&shifted, &uppers, cap);
            proj.iter()
                .zip(cur_f.iter())
                .map(|(&p, &x)| (p - x).abs())
                .fold(0.0_f64, f64::max)
        };

        final_obj = val;
        final_pg_inf = pg_norm(&f, &grad);
        trace.push((0.0, final_obj, final_pg_inf));

        for iter in 0..100 {
            let step_vec: Vec<f64> = f
                .iter()
                .zip(grad.iter())
                .map(|(&x, &g)| x - alpha * g)
                .collect();
            let cand = project_capped_simplex(&step_vec, &uppers, cap);
            let d: Vec<f64> = cand.iter().zip(f.iter()).map(|(&c, &x)| c - x).collect();
            let slope: f64 = grad.iter().zip(d.iter()).map(|(&g, &di)| g * di).sum();
            let max_d = d.iter().map(|v| v.abs()).fold(0.0_f64, f64::max);
            if slope >= -1e-13 || max_d < 1e-9 {
                break;
            }
            let mut step = 1.0_f64;
            let mut accepted: Option<(Vec<f64>, f64, Vec<f64>)> = None;
            for _ in 0..22 {
                let fn_vec: Vec<f64> = f
                    .iter()
                    .zip(d.iter())
                    .map(|(&x, &di)| x + step * di)
                    .collect();
                let (vn, gn) = obj_and_grad(&fn_vec);
                if vn <= val + 1e-4 * step * slope {
                    accepted = Some((fn_vec, vn, gn));
                    break;
                }
                step *= 0.5;
            }
            let Some((fn_vec, vn, gn)) = accepted else {
                break;
            };
            let mut sy = 0.0;
            let mut ss = 0.0;
            for i in 0..n_tickets {
                let si = fn_vec[i] - f[i];
                let yi = gn[i] - grad[i];
                sy += si * yi;
                ss += si * si;
            }
            f = fn_vec;
            val = vn;
            grad = gn;
            spg_iters = iter + 1;
            final_obj = val;
            final_pg_inf = pg_norm(&f, &grad);
            if trace.len() < 40 {
                trace.push((spg_iters as f64, final_obj, final_pg_inf));
            }
            alpha = if sy > 1e-16 {
                (ss / sy).clamp(1e-4, 1e4)
            } else {
                (alpha * 2.0).min(1e3)
            };
        }

        for i in 0..n_tickets {
            if f[i] > 1e-6 {
                shares[i] = f[i] * scale;
            }
        }
    } else {
        trace.push((0.0, 0.0, 0.0));
    }

    let stakes: Vec<f64> = shares
        .iter()
        .map(|&s| (bank * s / 100.0).floor() * 100.0)
        .collect();
    let cost: f64 = stakes.iter().sum();

    let (mut hit_prob, mut profit_prob, mut exp_back, mut log_g, mut cvar95) =
        (0.0, 0.0, 0.0, 0.0, 0.0);
    if cost > 0.0 && bank > 0.0 {
        let mut losses: Vec<(f64, f64)> = Vec::with_capacity(cases.len());
        for (ch, hit) in &cases {
            let back: f64 = hit.iter().map(|&i| stakes[i] * ticket_odds[i]).sum();
            if back > 0.0 {
                hit_prob += ch;
            }
            if back > cost + 1e-9 {
                profit_prob += ch;
            }
            exp_back += ch * back;
            let w = ((bank - cost + back) / bank).max(1e-9);
            log_g += ch * w.ln();
            losses.push((cost - back, *ch));
        }
        losses.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut acc_p = 0.0;
        let mut acc_l = 0.0;
        for (loss_yen, ch) in losses {
            if acc_p + ch >= 0.05 {
                acc_l += (0.05 - acc_p) * loss_yen;
                acc_p = 0.05;
                break;
            }
            acc_l += ch * loss_yen;
            acc_p += ch;
        }
        if acc_p > 0.0 {
            cvar95 = acc_l / acc_p;
        }
    }
    let roi = if cost > 0.0 { exp_back / cost } else { 0.0 };
    let torigami_prob = (hit_prob - profit_prob).max(0.0);

    let mut out = Vec::with_capacity(7 + n_tickets * 3 + 6 + trace.len() * 3);
    out.push(cost);
    out.push(roi);
    out.push(hit_prob);
    out.push(profit_prob);
    out.push(torigami_prob);
    out.push(log_g);
    out.push(cvar95);
    for i in 0..n_tickets {
        out.push(probs[i]);
        out.push(shares[i]);
        out.push(stakes[i]);
    }
    out.push(perm_count);
    out.push(state_count);
    out.push(spg_iters as f64);
    out.push(final_pg_inf);
    out.push(final_obj);
    out.push(trace.len() as f64);
    for (it, obj, pg) in trace {
        out.push(it);
        out.push(obj);
        out.push(pg);
    }
    out
}

/**
 * Exact pure-TypeScript mirror of `crates/pariel-core` used during Astro SSG
 * pre-rendering and as a transparent fallback before WebAssembly initializes.
 */

function scaled(values: number[]): number[] {
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return values.map(() => 0);
  return values.map((v) => v / total);
}

function solve(
  fn: (x: number) => number,
  lowInit: number,
  highInit: number,
  steps: number,
): number {
  let low = lowInit;
  let high = highInit;
  const rising = fn(high) > fn(low);
  for (let i = 0; i < steps; i++) {
    const mid = 0.5 * (low + high);
    if (mid === low || mid === high) break;
    if (fn(mid) > 0 === rising) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return 0.5 * (low + high);
}

export function devigCompareTs(odds: Float64Array): Float64Array {
  const n = odds.length;
  if (n === 0) return new Float64Array(0);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(odds[i]) || odds[i] <= 0) return new Float64Array(0);
  }

  const raw: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = 1 / odds[i];
    raw.push(r);
    total += r;
  }
  const plain = scaled(raw);

  const k = solve(
    (exp) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += (1 / odds[i]) ** exp;
      return s - 1;
    },
    0.01,
    50.0,
    200,
  );
  const power = scaled(raw.map((r) => r ** k));

  let z = 0;
  let shin = plain;
  if (total > 1) {
    const chances = (zv: number): number[] => {
      const denom = 2 * (1 - zv);
      return raw.map(
        (r) => (Math.sqrt(zv * zv + (4 * (1 - zv) * r * r) / total) - zv) / denom,
      );
    };
    z = solve(
      (zv) => chances(zv).reduce((sum, v) => sum + v, 0) - 1,
      0.0,
      0.99,
      200,
    );
    shin = scaled(chances(z));
  }

  const clamped = raw.map((r) => Math.min(r, 1 - 1e-9));
  const c = solve(
    (cv) => clamped.reduce((sum, r) => sum + r / (cv + r - cv * r), 0) - 1,
    1e-6,
    1e6,
    300,
  );
  const ratio = scaled(clamped.map((r) => r / (c + r - c * r)));

  const out = new Float64Array(3 + n * 4);
  out[0] = k;
  out[1] = z;
  out[2] = c;
  for (let i = 0; i < n; i++) {
    const base = 3 + i * 4;
    out[base] = plain[i];
    out[base + 1] = power[i];
    out[base + 2] = shin[i];
    out[base + 3] = ratio[i];
  }
  return out;
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a},${b}` : `${b},${a}`;
}

function trioKey(a: number, b: number, c: number): string {
  const arr = [a, b, c].sort((x, y) => x - y);
  return `${arr[0]},${arr[1]},${arr[2]}`;
}

function projectCappedSimplex(
  xs: number[],
  uppers: number[],
  cap: number,
): number[] {
  const clipped = xs.map((x, i) => Math.max(0, Math.min(uppers[i], x)));
  const clippedSum = clipped.reduce((s, v) => s + v, 0);
  if (cap <= 0 || clippedSum <= cap + 1e-13) return clipped;
  const hi = Math.max(0, ...xs);
  if (hi <= 0) return xs.map(() => 0);

  let lo = 0;
  let hiB = hi;
  for (let iter = 0; iter < 52; iter++) {
    const mid = 0.5 * (lo + hiB);
    let s = 0;
    for (let i = 0; i < xs.length; i++) {
      s += Math.max(0, Math.min(uppers[i], xs[i] - mid));
    }
    if (s > cap) {
      lo = mid;
    } else {
      hiB = mid;
    }
  }
  return xs.map((x, i) => Math.max(0, Math.min(uppers[i], x - hiB)));
}

export function solvePortfolioCvarTs(
  winProbs: Float64Array,
  ticketKinds: Uint32Array,
  h0: Uint32Array,
  h1: Uint32Array,
  h2: Uint32Array,
  ticketOdds: Float64Array,
  bank: number,
  maxRace: number,
  errScale: number,
  riskAversion: number,
  discountB: number,
  discountC: number,
): Float64Array {
  const nRunners = winProbs.length;
  const nTickets = ticketOdds.length;
  if (
    nRunners < 3 ||
    nTickets === 0 ||
    ticketKinds.length !== nTickets ||
    h0.length !== nTickets ||
    h1.length !== nTickets ||
    h2.length !== nTickets
  ) {
    return new Float64Array(0);
  }
  const placePaid = nRunners >= 8 ? 3 : nRunners >= 5 ? 2 : 0;
  const widePaid = nRunners >= 4 ? 3 : 0;

  const winMap = new Map<number, number[]>();
  const placeMap = new Map<number, number[]>();
  const quinellaMap = new Map<string, number[]>();
  const wideMap = new Map<string, number[]>();
  const exactaMap = new Map<string, number[]>();
  const trioMap = new Map<string, number[]>();
  const trifectaMap = new Map<string, number[]>();

  const pushMap = <K>(map: Map<K, number[]>, key: K, idx: number) => {
    const list = map.get(key);
    if (list) list.push(idx);
    else map.set(key, [idx]);
  };

  for (let idx = 0; idx < nTickets; idx++) {
    const k = ticketKinds[idx];
    const a = h0[idx];
    const b = h1[idx];
    const c = h2[idx];
    if (a >= nRunners) continue;
    if (k === 0) pushMap(winMap, a, idx);
    else if (k === 1) pushMap(placeMap, a, idx);
    else if (k === 2 && b < nRunners) pushMap(quinellaMap, pairKey(a, b), idx);
    else if (k === 3 && b < nRunners) pushMap(wideMap, pairKey(a, b), idx);
    else if (k === 4 && b < nRunners) pushMap(exactaMap, `${a},${b}`, idx);
    else if (k === 5 && b < nRunners && c < nRunners)
      pushMap(trioMap, trioKey(a, b, c), idx);
    else if (k === 6 && b < nRunners && c < nRunners)
      pushMap(trifectaMap, `${a},${b},${c}`, idx);
  }

  const bPow: number[] = [];
  const cPow: number[] = [];
  let totalB = 0;
  let totalC = 0;
  for (let i = 0; i < nRunners; i++) {
    const bp = winProbs[i] > 0 ? winProbs[i] ** discountB : 0;
    const cp = winProbs[i] > 0 ? winProbs[i] ** discountC : 0;
    bPow.push(bp);
    cPow.push(cp);
    totalB += bp;
    totalC += cp;
  }

  const casesMap = new Map<string, { chance: number; hit: number[] }>();
  for (let i = 0; i < nRunners; i++) {
    const restB = totalB - bPow[i];
    if (restB <= 1e-15) continue;
    const scaleI = winProbs[i] / restB;
    const ci = cPow[i];
    for (let j = 0; j < nRunners; j++) {
      if (j === i) continue;
      const pij = scaleI * bPow[j];
      const restC = totalC - ci - cPow[j];
      if (restC <= 1e-15) continue;
      const scaleIj = pij / restC;
      for (let k = 0; k < nRunners; k++) {
        if (k === i || k === j) continue;
        const chance = scaleIj * cPow[k];
        if (chance <= 0) continue;
        const hit: number[] = [];
        const addAll = (ws: number[] | undefined) => {
          if (ws) for (const idx of ws) hit.push(idx);
        };
        addAll(winMap.get(i));
        if (placePaid >= 2 && placeMap.size > 0) {
          addAll(placeMap.get(i));
          addAll(placeMap.get(j));
          if (placePaid === 3) addAll(placeMap.get(k));
        }
        if (exactaMap.size > 0) addAll(exactaMap.get(`${i},${j}`));
        if (quinellaMap.size > 0) addAll(quinellaMap.get(pairKey(i, j)));
        if (widePaid === 3 && wideMap.size > 0) {
          addAll(wideMap.get(pairKey(i, j)));
          addAll(wideMap.get(pairKey(i, k)));
          addAll(wideMap.get(pairKey(j, k)));
        }
        if (trioMap.size > 0) addAll(trioMap.get(trioKey(i, j, k)));
        if (trifectaMap.size > 0) addAll(trifectaMap.get(`${i},${j},${k}`));
        hit.sort((x, y) => x - y);
        const key = hit.join(",");
        const existing = casesMap.get(key);
        if (existing) existing.chance += chance;
        else casesMap.set(key, { chance, hit });
      }
    }
  }

  const cases = [...casesMap.values()];
  const probs = new Array<number>(nTickets).fill(0);
  for (const { chance, hit } of cases) {
    for (const idx of hit) probs[idx] += chance;
  }

  const eta = Math.max(1, riskAversion);
  // 対数効用では最適な配分を半分にして使う。上限は半分にした後の配分にかけるので、2倍の上限で解く
  const scale = Math.abs(eta - 1) < 1e-9 ? 0.5 : 1;
  const cap = Math.min(0.85, maxRace / scale);
  const maxTicket = cap * 0.6;
  const uppers = probs.map((p, i) =>
    maxRace > 0 && p * ticketOdds[i] >= 1 ? maxTicket : 0,
  );
  const shares = new Array<number>(nTickets).fill(0);

  const permCount = nRunners * (nRunners - 1) * (nRunners - 2);
  const stateCount = cases.length;
  let spgIters = 0;
  let finalPgInf = 0;
  let finalObj = 0;
  const trace: Array<[number, number, number]> = [];

  if (uppers.some((u) => u > 0)) {
    const pen = probs.map((p, i) => {
      const t = ticketOdds[i] * p * errScale;
      return t * t + 1e-4;
    });

    const objAndGrad = (f: number[]): { val: number; grad: number[] } => {
      const tot = f.reduce((s, v) => s + v, 0);
      let val = 0;
      const grad = new Array<number>(nTickets).fill(0);
      for (let i = 0; i < nTickets; i++) {
        val += 0.5 * pen[i] * f[i] * f[i];
        grad[i] = pen[i] * f[i];
      }
      for (const { chance, hit } of cases) {
        let gross = 0;
        for (const i of hit) gross += f[i] * ticketOdds[i];
        const w = 1 - tot + gross;
        if (w <= 1e-9) {
          return { val: 1e18, grad: new Array<number>(nTickets).fill(0) };
        }
        let du: number;
        if (Math.abs(eta - 1) < 1e-9) {
          val -= chance * Math.log(w);
          du = chance / w;
        } else {
          val -= chance * ((w ** (1 - eta) - 1) / (1 - eta));
          du = chance * w ** -eta;
        }
        for (let i = 0; i < nTickets; i++) grad[i] += du;
        for (const i of hit) grad[i] -= du * ticketOdds[i];
      }
      return { val, grad };
    };

    let f = new Array<number>(nTickets).fill(0);
    let { val, grad } = objAndGrad(f);
    let alpha = 1.0;

    const pgNorm = (curF: number[], curGrad: number[]): number => {
      const proj = projectCappedSimplex(
        curF.map((x, i) => x - curGrad[i]),
        uppers,
        cap,
      );
      let maxDiff = 0;
      for (let i = 0; i < proj.length; i++) {
        const diff = Math.abs(proj[i] - curF[i]);
        if (diff > maxDiff) maxDiff = diff;
      }
      return maxDiff;
    };

    finalObj = val;
    finalPgInf = pgNorm(f, grad);
    trace.push([0, finalObj, finalPgInf]);

    for (let iter = 0; iter < 100; iter++) {
      const cand = projectCappedSimplex(
        f.map((x, i) => x - alpha * grad[i]),
        uppers,
        cap,
      );
      const d = cand.map((c, i) => c - f[i]);
      const slope = grad.reduce((s, g, i) => s + g * d[i], 0);
      const maxD = Math.max(...d.map((v) => Math.abs(v)));
      if (slope >= -1e-13 || maxD < 1e-9) break;

      let step = 1.0;
      let accepted: { fn: number[]; vn: number; gn: number[] } | null = null;
      for (let ls = 0; ls < 22; ls++) {
        const fn = f.map((x, i) => x + step * d[i]);
        const next = objAndGrad(fn);
        if (next.val <= val + 1e-4 * step * slope) {
          accepted = { fn, vn: next.val, gn: next.grad };
          break;
        }
        step *= 0.5;
      }
      if (!accepted) break;

      let sy = 0;
      let ss = 0;
      for (let i = 0; i < nTickets; i++) {
        const si = accepted.fn[i] - f[i];
        const yi = accepted.gn[i] - grad[i];
        sy += si * yi;
        ss += si * si;
      }
      f = accepted.fn;
      val = accepted.vn;
      grad = accepted.gn;
      spgIters = iter + 1;
      finalObj = val;
      finalPgInf = pgNorm(f, grad);
      if (trace.length < 40) {
        trace.push([spgIters, finalObj, finalPgInf]);
      }
      alpha =
        sy > 1e-16
          ? Math.max(1e-4, Math.min(1e4, ss / sy))
          : Math.min(alpha * 2, 1e3);
    }

    for (let i = 0; i < nTickets; i++) {
      if (f[i] > 1e-6) shares[i] = f[i] * scale;
    }
  } else {
    trace.push([0, 0, 0]);
  }

  const stakes = shares.map((s) => Math.floor((bank * s) / 100) * 100);
  const cost = stakes.reduce((s, v) => s + v, 0);

  let hitProb = 0;
  let profitProb = 0;
  let expBack = 0;
  let logG = 0;
  let cvar95 = 0;

  if (cost > 0 && bank > 0) {
    const losses: Array<[number, number]> = [];
    for (const { chance, hit } of cases) {
      let back = 0;
      for (const i of hit) back += stakes[i] * ticketOdds[i];
      if (back > 0) hitProb += chance;
      if (back > cost + 1e-9) profitProb += chance;
      expBack += chance * back;
      const w = Math.max(1e-9, (bank - cost + back) / bank);
      logG += chance * Math.log(w);
      losses.push([cost - back, chance]);
    }
    losses.sort((a, b) => b[0] - a[0]);
    let accP = 0;
    let accL = 0;
    for (const [lossYen, chance] of losses) {
      if (accP + chance >= 0.05) {
        accL += (0.05 - accP) * lossYen;
        accP = 0.05;
        break;
      }
      accL += chance * lossYen;
      accP += chance;
    }
    if (accP > 0) cvar95 = accL / accP;
  }

  const roi = cost > 0 ? expBack / cost : 0;
  const torigamiProb = Math.max(0, hitProb - profitProb);

  const out = new Float64Array(7 + nTickets * 3 + 6 + trace.length * 3);
  out[0] = cost;
  out[1] = roi;
  out[2] = hitProb;
  out[3] = profitProb;
  out[4] = torigamiProb;
  out[5] = logG;
  out[6] = cvar95;
  for (let i = 0; i < nTickets; i++) {
    const base = 7 + i * 3;
    out[base] = probs[i];
    out[base + 1] = shares[i];
    out[base + 2] = stakes[i];
  }
  const telBase = 7 + nTickets * 3;
  out[telBase] = permCount;
  out[telBase + 1] = stateCount;
  out[telBase + 2] = spgIters;
  out[telBase + 3] = finalPgInf;
  out[telBase + 4] = finalObj;
  out[telBase + 5] = trace.length;
  for (let i = 0; i < trace.length; i++) {
    const base = telBase + 6 + i * 3;
    out[base] = trace[i][0];
    out[base + 1] = trace[i][1];
    out[base + 2] = trace[i][2];
  }
  return out;
}

const TWO_53 = 9007199254740992;

/** 32ビットどうしの積の上位32ビット。Math.imul は下位32ビットしか返さない。 */
function mulHigh(a: number, b: number): number {
  const a0 = a & 0xffff;
  const a1 = a >>> 16;
  const b0 = b & 0xffff;
  const b1 = b >>> 16;
  const middle = a1 * b0 + ((a0 * b0) >>> 16);
  const lower = a0 * b1 + (middle & 0xffff);
  return a1 * b1 + Math.floor(middle / 65536) + (lower >>> 16);
}

/** 64ビットの状態を、32ビットの整数2つで持つ。BigInt で書くより10倍ほど速い。 */
class SplitMix64 {
  private high: number;
  private low: number;
  constructor(seed: bigint) {
    this.high = Number((seed >> 32n) & 0xffffffffn) | 0;
    this.low = Number(seed & 0xffffffffn) | 0;
  }
  nextF64(): number {
    const sum = (this.low >>> 0) + 0x7f4a7c15;
    this.high = (this.high + 0x9e3779b9 + (sum > 0xffffffff ? 1 : 0)) | 0;
    this.low = sum | 0;
    // z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
    let low = this.low ^ ((this.low >>> 30) | (this.high << 2));
    let high = this.high ^ (this.high >>> 30);
    high = (mulHigh(low, 0x1ce4e5b9) + Math.imul(high, 0x1ce4e5b9) + Math.imul(low, 0xbf58476d)) | 0;
    low = Math.imul(low, 0x1ce4e5b9);
    // z = (z ^ (z >> 27)) * 0x94d049bb133111eb
    let mixed = low ^ ((low >>> 27) | (high << 5));
    high ^= high >>> 27;
    high = (mulHigh(mixed, 0x133111eb) + Math.imul(high, 0x133111eb) + Math.imul(mixed, 0x94d049bb)) | 0;
    low = Math.imul(mixed, 0x133111eb);
    // z ^= z >> 31。上位53ビットを 0 以上 1 未満の小数にする
    mixed = low ^ ((low >>> 31) | (high << 1));
    high ^= high >>> 31;
    return ((high >>> 0) * 0x200000 + (mixed >>> 11)) / TWO_53;
  }
  nextNormal(): number {
    const u1 = Math.max(1e-15, 1 - this.nextF64());
    const u2 = this.nextF64();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  poissonOne(limit: number): number {
    let k = 0;
    let product = this.nextF64();
    while (product > limit) {
      k += 1;
      product *= this.nextF64();
    }
    return k;
  }
}

function quantile(ordered: Float64Array, q: number): number {
  const place = q * (ordered.length - 1);
  const low = Math.floor(place);
  const high = Math.min(ordered.length - 1, low + 1);
  return ordered[low] + (ordered[high] - ordered[low]) * (place - low);
}

export function bootstrapRoiCiTs(
  n: number,
  paid: Float64Array,
  draws: number,
  seed: bigint,
): Float64Array {
  if (n <= 0 || draws <= 0 || paid.some((v) => !Number.isFinite(v) || v < 0)) {
    return new Float64Array(0);
  }
  let paidSum = 0;
  for (let i = 0; i < paid.length; i++) paidSum += paid[i];
  const denom = 100 * n;
  const roi = paidSum / denom;
  const drawCount = draws;
  const rng = new SplitMix64(seed);
  const limit = Math.exp(-1);

  const found = new Float64Array(drawCount);
  let over = 0;
  for (let d = 0; d < drawCount; d++) {
    let total = 0;
    for (let i = 0; i < paid.length; i++) {
      total += paid[i] * rng.poissonOne(limit);
    }
    const sample = total / denom;
    if (sample > 1) over += 1;
    found[d] = sample;
  }
  found.sort();

  const low95 = quantile(found, 0.025);
  const high95 = quantile(found, 0.975);
  const probOver = over / drawCount;

  let histMin = found[0];
  let histMax = found[found.length - 1];
  if (Math.abs(histMax - histMin) < 1e-12) {
    histMin = Math.max(0, histMin - 0.05);
    histMax += 0.05;
  }
  const width = histMax - histMin;
  const BINS = 16;
  const counts = new Array<number>(BINS).fill(0);
  for (let i = 0; i < found.length; i++) {
    const rawIdx = Math.floor(((found[i] - histMin) / width) * BINS);
    const idx = Math.max(0, Math.min(BINS - 1, rawIdx));
    counts[idx] += 1;
  }

  let sum = 0;
  for (let i = 0; i < drawCount; i++) sum += found[i];
  const bootMean = sum / drawCount;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (let i = 0; i < drawCount; i++) {
    const d = found[i] - bootMean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const bootVar = m2 / drawCount;
  const bootSd = Math.sqrt(bootVar);
  const skewness =
    bootSd <= 1e-15 ? 0 : m3 / drawCount / (bootSd * bootSd * bootSd);
  const excessKurtosis =
    bootSd <= 1e-15 ? 0 : m4 / drawCount / (bootVar * bootVar) - 3;
  const Z975 = 1.959963984540054;
  const normLow95 = Math.max(0, roi - Z975 * bootSd);
  const normHigh95 = roi + Z975 * bootSd;

  const out = new Float64Array(6 + BINS + 6);
  out[0] = roi;
  out[1] = low95;
  out[2] = high95;
  out[3] = probOver;
  out[4] = histMin;
  out[5] = histMax;
  for (let i = 0; i < BINS; i++) {
    out[6 + i] = counts[i] / drawCount;
  }
  out[22] = bootMean;
  out[23] = bootSd;
  out[24] = skewness;
  out[25] = excessKurtosis;
  out[26] = normLow95;
  out[27] = normHigh95;
  return out;
}

export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x === 0) return 1;
  const invSqrtPi = 1 / Math.sqrt(Math.PI);
  if (x <= 1.2) {
    const x2 = 2 * x * x;
    let term = x;
    let sum = x;
    for (let n = 1; n < 200; n++) {
      term *= x2 / (2 * n + 1);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * 1e-16) break;
    }
    const erf = 2 * invSqrtPi * Math.exp(-x * x) * sum;
    return Math.max(0, Math.min(1, 1 - erf));
  }

  const tiny = 1e-300;
  let f = x;
  let c = f;
  let d = 0;
  for (let k = 1; k < 500; k++) {
    const a = 0.5 * k;
    d = x + a * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = x + a / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return Math.max(0, Math.min(1, (Math.exp(-x * x) * invSqrtPi) / f));
}

export function normalCdf(z: number): number {
  return 0.5 * erfc(-z / Math.SQRT2);
}

export function simulatePathsTs(
  rules: number,
  bets: number,
  odds: number,
  roi: number,
  seed: bigint,
): Float32Array {
  if (
    rules <= 0 ||
    bets <= 0 ||
    !Number.isFinite(odds) ||
    odds <= 0 ||
    !Number.isFinite(roi)
  ) {
    return new Float32Array(0);
  }
  const hit = roi / odds;
  const rng = new SplitMix64(seed);
  const width = bets + 1;
  const out = new Float32Array(rules * width);
  for (let r = 0; r < rules; r++) {
    let profit = 0;
    const base = r * width;
    out[base] = 0;
    for (let t = 1; t <= bets; t++) {
      profit += rng.nextF64() < hit ? odds - 1 : -1;
      out[base + t] = profit;
    }
  }
  return out;
}

export function bestOfNEvalTs(
  rules: number,
  n: number,
  odds: number,
  nullRoi: number,
  alike: number,
  seen: number,
): Float64Array {
  if (
    rules <= 0 ||
    n <= 0 ||
    !Number.isFinite(odds) ||
    odds <= 1 ||
    !Number.isFinite(nullRoi) ||
    nullRoi <= 0 ||
    nullRoi >= odds ||
    !Number.isFinite(alike) ||
    alike < 0 ||
    alike >= 1 ||
    !Number.isFinite(seen)
  ) {
    return new Float64Array(0);
  }
  const p = nullRoi / odds;
  const sd = odds * Math.sqrt((p * (1 - p)) / n);
  const step = 0.02;
  const cdfPos: number[] = [];
  const cdfNeg: number[] = [];
  for (let i = 1; i <= 500; i++) {
    cdfPos.push(normalCdf(i * step));
    cdfNeg.push(normalCdf(-i * step));
  }

  const expected = (k: number): number => {
    let total = 0.5 - 0.5 ** k;
    for (let i = 0; i < cdfPos.length; i++) {
      total += 1 - cdfPos[i] ** k - cdfNeg[i] ** k;
    }
    return total * step;
  };

  const own = Math.sqrt(1 - alike);
  const shared = Math.sqrt(alike);
  const top = nullRoi + sd * own * expected(rules);
  const z = (seen - nullRoi) / sd;
  const invSqrt2Pi = 1 / Math.sqrt(2 * Math.PI);

  let chance = 0;
  for (let i = -300; i <= 300; i++) {
    const u = i / 50;
    // 1 − (1 − tail)^rules。小さな確率が引き算で消えないように書く
    const tail = normalCdf((shared * u - z) / own);
    const anyAbove = -Math.expm1(rules * Math.log1p(-tail));
    chance += (anyAbove * Math.exp(-0.5 * u * u) * invSqrt2Pi) / 50;
  }

  const curveKs = [1, 10, 50, 100, 500, 1000, 5000];
  const out = new Float64Array(3 + curveKs.length);
  out[0] = top;
  out[1] = Math.max(0, Math.min(1, chance));
  out[2] = sd;
  for (let i = 0; i < curveKs.length; i++) {
    out[3 + i] = nullRoi + sd * own * expected(curveKs[i]);
  }
  return out;
}

export function sprtEvalTs(
  n: number,
  hits: number,
  odds: number,
  badRoi: number,
  goodRoi: number,
  alpha: number,
  beta: number,
): Float64Array {
  if (
    n <= 0 ||
    hits < 0 ||
    hits > n ||
    odds <= 1 ||
    !(0 < badRoi && badRoi < goodRoi && goodRoi < odds) ||
    !(0 < alpha && alpha < 0.5 && 0 < beta && beta < 0.5)
  ) {
    return new Float64Array(0);
  }
  const p0 = badRoi / odds;
  const p1 = goodRoi / odds;
  const win = Math.log(p1 / p0);
  const lose = Math.log((1 - p1) / (1 - p0));
  const score = hits * win + (n - hits) * lose;
  const top = Math.log((1 - beta) / alpha);
  const bottom = Math.log(beta / (1 - alpha));
  const drift = p1 * win + (1 - p1) * lose;
  const asn = ((1 - beta) * top + beta * bottom) / drift;

  const sizes = [...new Set([50, 100, 200, 500, 1000, 2000, 5000, n])].sort(
    (a, b) => a - b,
  );
  const out = new Float64Array(4 + sizes.length * 3);
  out[0] = score;
  out[1] = top;
  out[2] = bottom;
  out[3] = asn;
  for (let i = 0; i < sizes.length; i++) {
    const sf = sizes[i];
    const lowLine = (bottom - sf * lose) / (win - lose);
    const highLine = (top - sf * lose) / (win - lose);
    const base = 4 + i * 3;
    out[base] = sf;
    out[base + 1] = lowLine >= 0 ? Math.max(0, Math.floor(lowLine)) : -1;
    out[base + 2] = highLine <= sf ? Math.ceil(highLine) : -1;
  }
  return out;
}

const CL_MAX_ITERATIONS = 40;
const CL_GRADIENT_TOLERANCE = 1e-10;
const CL_ARMIJO = 1e-4;
const CL_LM_DAMPINGS = [0.0, 1e-12, 1e-9, 1e-6, 1e-3, 1e-1];

function dot3(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function infNorm3(v: [number, number, number]): number {
  return Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
}

type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

interface ClEvalState {
  loss: number;
  grad: [number, number, number];
  hess: Mat3;
  gradInf: number;
  brier: number;
}

export function evaluateConditionalLogit(
  x: Float64Array,
  winners: Int32Array,
  runners: number,
  beta: [number, number, number],
): ClEvalState {
  const races = winners.length;
  let loss = 0;
  const grad: [number, number, number] = [0, 0, 0];
  const hess: Mat3 = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let brier = 0;
  const logits = new Float64Array(runners);
  const probs = new Float64Array(runners);

  for (let r = 0; r < races; r++) {
    const winner = winners[r];
    const baseRow = r * runners;
    let maxLogit = -Infinity;
    for (let i = 0; i < runners; i++) {
      const off = (baseRow + i) * 3;
      const l = x[off] * beta[0] + x[off + 1] * beta[1] + x[off + 2] * beta[2];
      logits[i] = l;
      if (l > maxLogit) maxLogit = l;
    }
    let sumExp = 0;
    for (let i = 0; i < runners; i++) {
      const w = Math.exp(logits[i] - maxLogit);
      probs[i] = w;
      sumExp += w;
    }
    const logSumExp = maxLogit + Math.log(sumExp);
    loss += logSumExp - logits[winner];

    const invSum = 1 / sumExp;
    const mu: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < runners; i++) {
      const p = probs[i] * invSum;
      probs[i] = p;
      const yi = i === winner ? 1 : 0;
      const diff = p - yi;
      brier += diff * diff;
      const off = (baseRow + i) * 3;
      mu[0] += p * x[off];
      mu[1] += p * x[off + 1];
      mu[2] += p * x[off + 2];
    }
    const wOff = (baseRow + winner) * 3;
    grad[0] += mu[0] - x[wOff];
    grad[1] += mu[1] - x[wOff + 1];
    grad[2] += mu[2] - x[wOff + 2];
    for (let i = 0; i < runners; i++) {
      const p = probs[i];
      const off = (baseRow + i) * 3;
      const dx0 = x[off] - mu[0];
      const dx1 = x[off + 1] - mu[1];
      const dx2 = x[off + 2] - mu[2];
      const dx = [dx0, dx1, dx2];
      for (let a = 0; a < 3; a++) {
        const pd = p * dx[a];
        hess[a][0] += pd * dx[0];
        hess[a][1] += pd * dx[1];
        hess[a][2] += pd * dx[2];
      }
    }
  }

  return {
    loss,
    grad,
    hess,
    gradInf: infNorm3(grad),
    brier: brier / races,
  };
}

function solve3x3(
  srcA: Mat3,
  srcB: [number, number, number],
): [number, number, number] | null {
  const a: Mat3 = [
    [srcA[0][0], srcA[0][1], srcA[0][2]],
    [srcA[1][0], srcA[1][1], srcA[1][2]],
    [srcA[2][0], srcA[2][1], srcA[2][2]],
  ];
  const b: [number, number, number] = [srcB[0], srcB[1], srcB[2]];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col][col]);
    for (let row = col + 1; row < 3; row++) {
      const val = Math.abs(a[row][col]);
      if (val > pivotAbs) {
        pivotAbs = val;
        pivotRow = row;
      }
    }
    if (!Number.isFinite(pivotAbs) || pivotAbs < 1e-18) return null;
    if (pivotRow !== col) {
      const tmpRow = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmpRow;
      const tmpB = b[col];
      b[col] = b[pivotRow];
      b[pivotRow] = tmpB;
    }
    const pivot = a[col][col];
    for (let row = col + 1; row < 3; row++) {
      const factor = a[row][col] / pivot;
      a[row][col] = 0;
      for (let k = col + 1; k < 3; k++) {
        a[row][k] -= factor * a[col][k];
      }
      b[row] -= factor * b[col];
    }
  }

  const x: [number, number, number] = [0, 0, 0];
  for (let row = 2; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < 3; k++) {
      sum -= a[row][k] * x[k];
    }
    const v = sum / a[row][row];
    if (!Number.isFinite(v)) return null;
    x[row] = v;
  }
  return x;
}

function solveHessianLm(
  hess: Mat3,
  grad: [number, number, number],
): { step: [number, number, number]; lambda: number } | null {
  for (const lambda of CL_LM_DAMPINGS) {
    const damped: Mat3 = [
      [hess[0][0] + lambda, hess[0][1], hess[0][2]],
      [hess[1][0], hess[1][1] + lambda, hess[1][2]],
      [hess[2][0], hess[2][1], hess[2][2] + lambda],
    ];
    const step = solve3x3(damped, grad);
    if (step) {
      const directional = dot3(grad, step);
      if (Number.isFinite(directional) && directional > 0) {
        return { step, lambda };
      }
    }
  }
  return null;
}

function invert3x3(hess: Mat3): Mat3 {
  for (const lambda of [0.0, 1e-12, 1e-9, 1e-6, 1e-3]) {
    const damped: Mat3 = [
      [hess[0][0] + lambda, hess[0][1], hess[0][2]],
      [hess[1][0], hess[1][1] + lambda, hess[1][2]],
      [hess[2][0], hess[2][1], hess[2][2] + lambda],
    ];
    const inv: Mat3 = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    let ok = true;
    for (let col = 0; col < 3; col++) {
      const rhs: [number, number, number] = [0, 0, 0];
      rhs[col] = 1;
      const sol = solve3x3(damped, rhs);
      if (!sol) {
        ok = false;
        break;
      }
      inv[0][col] = sol[0];
      inv[1][col] = sol[1];
      inv[2][col] = sol[2];
    }
    if (ok) return inv;
  }
  return [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
}

function sym3x3Eigenvalues(a: Mat3): [number, number, number] {
  const p1 = a[0][1] * a[0][1] + a[0][2] * a[0][2] + a[1][2] * a[1][2];
  if (p1 === 0) {
    const eigs: [number, number, number] = [a[0][0], a[1][1], a[2][2]];
    eigs.sort((x, y) => x - y);
    return eigs;
  }
  const q = (a[0][0] + a[1][1] + a[2][2]) / 3;
  const d0 = a[0][0] - q;
  const d1 = a[1][1] - q;
  const d2 = a[2][2] - q;
  const p2 = d0 * d0 + d1 * d1 + d2 * d2 + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  const invP = 1 / p;
  const b: Mat3 = [
    [d0 * invP, a[0][1] * invP, a[0][2] * invP],
    [a[1][0] * invP, d1 * invP, a[1][2] * invP],
    [a[2][0] * invP, a[2][1] * invP, d2 * invP],
  ];
  const detB =
    b[0][0] * (b[1][1] * b[2][2] - b[1][2] * b[2][1]) -
    b[0][1] * (b[1][0] * b[2][2] - b[1][2] * b[2][0]) +
    b[0][2] * (b[1][0] * b[2][1] - b[1][1] * b[2][0]);
  const r = Math.max(-1, Math.min(1, detB * 0.5));
  const phi = Math.acos(r) / 3;
  const eig3 = q + 2 * p * Math.cos(phi);
  const eig1 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  const eig2 = 3 * q - eig1 - eig3;
  const eigs: [number, number, number] = [eig1, eig2, eig3];
  eigs.sort((x, y) => x - y);
  return eigs;
}

/** 特徴量3つの合成レースと、真の係数から引いた勝ち馬を作る。 */
export function conditionalLogitSample(
  nRaces: number,
  nRunners: number,
  corr: number,
  betaTrue: [number, number, number],
  seed: bigint,
): { x: Float64Array; winners: Int32Array } {
  const orth = Math.sqrt(Math.max(0, 1 - corr * corr));

  const rng = new SplitMix64(seed);
  const x = new Float64Array(nRaces * nRunners * 3);
  const winners = new Int32Array(nRaces);
  const logits = new Float64Array(nRunners);
  const weights = new Float64Array(nRunners);

  for (let r = 0; r < nRaces; r++) {
    let maxLogit = -Infinity;
    const baseRow = r * nRunners;
    for (let i = 0; i < nRunners; i++) {
      const u1 = rng.nextNormal();
      const u2 = rng.nextNormal();
      const u3 = rng.nextNormal();
      const x0 = u1;
      const x1 = corr * u1 + orth * u2;
      const x2 = u3;
      const off = (baseRow + i) * 3;
      x[off] = x0;
      x[off + 1] = x1;
      x[off + 2] = x2;
      const l = x0 * betaTrue[0] + x1 * betaTrue[1] + x2 * betaTrue[2];
      logits[i] = l;
      if (l > maxLogit) maxLogit = l;
    }
    let sumW = 0;
    for (let i = 0; i < nRunners; i++) {
      const w = Math.exp(logits[i] - maxLogit);
      weights[i] = w;
      sumW += w;
    }
    let draw = rng.nextF64() * sumW;
    let winner = nRunners - 1;
    for (let i = 0; i < nRunners; i++) {
      draw -= weights[i];
      if (draw < 0) {
        winner = i;
        break;
      }
    }
    winners[r] = winner;
  }
  return { x, winners };
}

export function fitConditionalLogitDemoTs(
  races: number,
  runners: number,
  corr: number,
  beta0: number,
  beta1: number,
  beta2: number,
  seed: bigint,
): Float64Array {
  if (
    races < 5 ||
    races > 5000 ||
    runners < 2 ||
    runners > 28 ||
    !Number.isFinite(corr) ||
    corr < 0 ||
    corr > 0.995 ||
    ![beta0, beta1, beta2].every((b) => Number.isFinite(b) && Math.abs(b) <= 10)
  ) {
    return new Float64Array(0);
  }

  const nRaces = Math.trunc(races);
  const nRunners = Math.trunc(runners);
  const { x, winners } = conditionalLogitSample(
    nRaces,
    nRunners,
    corr,
    [beta0, beta1, beta2],
    seed,
  );

  const invRaces = 1 / nRaces;
  let beta: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
  let state = evaluateConditionalLogit(x, winners, nRunners, beta);
  const trace: Array<[number, number, number, number, number]> = [
    [0, state.loss * invRaces, state.gradInf, 1, 0],
  ];

  let converged = false;
  let iters = 0;
  let maxLmLambda = 0;

  for (let iter = 0; iter < CL_MAX_ITERATIONS; iter++) {
    if (state.gradInf < CL_GRADIENT_TOLERANCE) {
      converged = true;
      break;
    }
    const solved = solveHessianLm(state.hess, state.grad);
    if (!solved) break;
    const { step, lambda } = solved;
    if (lambda > maxLmLambda) maxLmLambda = lambda;
    const directional = dot3(state.grad, step);

    let accepted: {
      candidate: [number, number, number];
      next: ClEvalState;
      scale: number;
    } | null = null;
    let fallback: {
      gradInf: number;
      candidate: [number, number, number];
      next: ClEvalState;
      scale: number;
    } | null = null;
    let scale = 1.0;

    for (let ls = 0; ls < 40; ls++) {
      const candidate: [number, number, number] = [
        beta[0] - scale * step[0],
        beta[1] - scale * step[1],
        beta[2] - scale * step[2],
      ];
      const next = evaluateConditionalLogit(x, winners, nRunners, candidate);
      if (Number.isFinite(next.loss)) {
        if (next.gradInf < CL_GRADIENT_TOLERANCE) {
          accepted = { candidate, next, scale };
          break;
        }
        const moved =
          candidate[0] !== beta[0] ||
          candidate[1] !== beta[1] ||
          candidate[2] !== beta[2];
        if (next.loss <= state.loss - CL_ARMIJO * scale * directional && moved) {
          accepted = { candidate, next, scale };
          break;
        }
        if (
          next.gradInf < 0.99 * state.gradInf &&
          (!fallback || next.gradInf < fallback.gradInf)
        ) {
          fallback = { gradInf: next.gradInf, candidate, next, scale };
        }
      }
      scale *= 0.5;
    }

    const chosen = accepted ?? fallback;
    if (!chosen) break;
    beta = chosen.candidate;
    state = chosen.next;
    iters = iter + 1;
    trace.push([iters, state.loss * invRaces, state.gradInf, chosen.scale, lambda]);
    if (state.gradInf < CL_GRADIENT_TOLERANCE) {
      converged = true;
      break;
    }
  }

  const eigs = sym3x3Eigenvalues(state.hess);
  const condH = eigs[2] / Math.max(1e-15, eigs[0]);
  const invH = invert3x3(state.hess);
  const se: [number, number, number] = [
    Math.sqrt(Math.max(0, invH[0][0])),
    Math.sqrt(Math.max(0, invH[1][1])),
    Math.sqrt(Math.max(0, invH[2][2])),
  ];

  const out = new Float64Array(15 + trace.length * 5);
  out[0] = converged ? 1 : 0;
  out[1] = iters;
  out[2] = state.loss * invRaces;
  out[3] = Math.log(nRunners);
  out[4] = state.gradInf;
  out[5] = state.brier;
  out[6] = condH;
  out[7] = beta[0];
  out[8] = beta[1];
  out[9] = beta[2];
  out[10] = se[0];
  out[11] = se[1];
  out[12] = se[2];
  out[13] = maxLmLambda;
  out[14] = trace.length;
  for (let i = 0; i < trace.length; i++) {
    const base = 15 + i * 5;
    out[base] = trace[i][0];
    out[base + 1] = trace[i][1];
    out[base + 2] = trace[i][2];
    out[base + 3] = trace[i][3];
    out[base + 4] = trace[i][4];
  }
  return out;
}

export function simulateLeakageTs(
  jockeys: number,
  days: number,
  races: number,
  runners: number,
  spread: number,
  priorWeight: number,
  repeats: number,
  seed: bigint,
): Float64Array {
  if (
    jockeys < 2 ||
    jockeys > 1000 ||
    runners < 2 ||
    runners > jockeys ||
    days < 2 ||
    days > 120 ||
    races < 1 ||
    races > 50 ||
    repeats < 1 ||
    repeats > 5000 ||
    !Number.isFinite(spread) ||
    spread < 0 ||
    spread > 5 ||
    !Number.isFinite(priorWeight) ||
    priorWeight < 0 ||
    priorWeight > 1000
  ) {
    return new Float64Array(0);
  }

  const nJockeys = Math.trunc(jockeys);
  const nDays = Math.trunc(days);
  const nRaces = Math.trunc(races);
  const nRunners = Math.trunc(runners);
  const nRepeats = Math.trunc(repeats);
  const firstTestDay = Math.floor(nDays / 2);
  const priorNum = priorWeight / nRunners;
  const fallbackRate = 1 / nRunners;

  const rng = new SplitMix64(seed);
  let hitAll = 0;
  let hitSameDay = 0;
  let hitPrior = 0;
  let hitOracle = 0;

  const entries = new Uint16Array(nDays * nRaces * nRunners);
  const winners = new Uint16Array(nDays * nRaces);
  const order = Uint16Array.from({ length: nJockeys }, (_, i) => i);
  const strength = new Float64Array(nJockeys);
  const starts = new Float64Array((nDays + 1) * nJockeys);
  const wins = new Float64Array((nDays + 1) * nJockeys);

  const rateBefore = (day: number, j: number): number => {
    const denom = starts[day * nJockeys + j] + priorWeight;
    return denom === 0
      ? fallbackRate
      : (wins[day * nJockeys + j] + priorNum) / denom;
  };

  for (let rep = 0; rep < nRepeats; rep++) {
    for (let j = 0; j < nJockeys; j++) {
      strength[j] = Math.exp(spread * rng.nextNormal());
    }
    starts.fill(0, 0, nJockeys);
    wins.fill(0, 0, nJockeys);

    for (let day = 0; day < nDays; day++) {
      const prev = day * nJockeys;
      const next = (day + 1) * nJockeys;
      starts.copyWithin(next, prev, next);
      wins.copyWithin(next, prev, next);

      for (let race = 0; race < nRaces; race++) {
        const at = day * nRaces + race;
        let total = 0;
        for (let slot = 0; slot < nRunners; slot++) {
          const pick = Math.min(
            nJockeys - 1,
            slot + Math.floor(rng.nextF64() * (nJockeys - slot)),
          );
          const tmp = order[slot];
          order[slot] = order[pick];
          order[pick] = tmp;
          const j = order[slot];
          entries[at * nRunners + slot] = j;
          starts[next + j] += 1;
          total += strength[j];
        }
        let left = rng.nextF64() * total;
        let winnerSlot = nRunners - 1;
        for (let slot = 0; slot < nRunners; slot++) {
          left -= strength[order[slot]];
          if (left < 0) {
            winnerSlot = slot;
            break;
          }
        }
        const winner = order[winnerSlot];
        winners[at] = winner;
        wins[next + winner] += 1;
      }
    }

    for (let day = firstTestDay; day < nDays; day++) {
      for (let race = day * nRaces; race < (day + 1) * nRaces; race++) {
        const winner = winners[race];
        const best = [-Infinity, -Infinity, -Infinity, -Infinity];
        const tied = [0, 0, 0, 0];
        const won = [false, false, false, false];
        const rowOff = race * nRunners;

        for (let slot = 0; slot < nRunners; slot++) {
          const j = entries[rowOff + slot];
          const scores = [
            rateBefore(nDays, j),
            rateBefore(day + 1, j),
            rateBefore(day, j),
            strength[j],
          ];
          const isWin = j === winner;
          for (let m = 0; m < 4; m++) {
            const v = scores[m];
            if (v > best[m]) {
              best[m] = v;
              tied[m] = 0;
              won[m] = false;
            }
            if (v === best[m]) {
              tied[m] += 1;
              won[m] = won[m] || isWin;
            }
          }
        }

        if (won[0]) hitAll += 1 / tied[0];
        if (won[1]) hitSameDay += 1 / tied[1];
        if (won[2]) hitPrior += 1 / tied[2];
        if (won[3]) hitOracle += 1 / tied[3];
      }
    }
  }

  const count = nRepeats * (nDays - firstTestDay) * nRaces;
  return new Float64Array([
    hitAll / count,
    hitSameDay / count,
    hitPrior / count,
    hitOracle / count,
  ]);
}

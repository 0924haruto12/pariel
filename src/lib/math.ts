import type { TicketKind } from "./types";

export const KIND_JA: Record<TicketKind, string> = {
  win: "単勝",
  place: "複勝",
  bracket: "枠連",
  quinella: "馬連",
  wide: "ワイド",
  exacta: "馬単",
  trio: "三連複",
  trifecta: "三連単",
};

export const ORDERED: ReadonlySet<TicketKind> = new Set([
  "exacta",
  "trifecta",
]);

export const SIZE: Record<TicketKind, number> = {
  win: 1,
  place: 1,
  bracket: 2,
  quinella: 2,
  wide: 2,
  exacta: 2,
  trio: 3,
  trifecta: 3,
};

/** Round down to units of 100 yen. */
export function down100(yen: number): number {
  return Math.floor(yen / 100) * 100;
}

/** Share of the bankroll that maximizes expected log growth; 0 without an edge. */
export function kellyFraction(p: number, odds: number): number {
  if (odds <= 1) return 0;
  return Math.max(0, (p * odds - 1) / (odds - 1));
}

/** Expected log growth per bet for a given stake fraction. */
export function logGrowth(p: number, odds: number, share: number): number {
  if (share >= 1) return -Infinity;
  return p * Math.log(1 + share * (odds - 1)) + (1 - p) * Math.log(1 - share);
}

/**
 * Stakes in units of `unit` yen that make every winning ticket pay about the same,
 * matching exact tie-breaking (first max / first min index).
 */
export function splitEvenly(
  odds: number[],
  budget: number,
  unit = 100,
): number[] | null {
  const units = Math.floor(budget / unit);
  if (odds.length === 0 || units < odds.length) {
    return null;
  }
  const total = odds.reduce((sum, o) => sum + 1 / o, 0);
  const stakes = odds.map((o) => Math.max(1, Math.floor(units / o / total)));

  let current = stakes.reduce((sum, s) => sum + s, 0);
  while (current > units) {
    let bestIdx = 0;
    let bestVal = stakes[0] > 1 ? stakes[0] * odds[0] : -1;
    for (let i = 1; i < odds.length; i++) {
      const val = stakes[i] > 1 ? stakes[i] * odds[i] : -1;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    stakes[bestIdx] -= 1;
    current -= 1;
  }

  while (current < units) {
    let minIdx = 0;
    let minVal = stakes[0] * odds[0];
    for (let i = 1; i < odds.length; i++) {
      const val = stakes[i] * odds[i];
      if (val < minVal) {
        minVal = val;
        minIdx = i;
      }
    }
    stakes[minIdx] += 1;
    current += 1;
  }

  return stakes.map((s) => s * unit);
}

const LANCZOS_G = 7;
const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

/** Natural log of the Gamma function (9-term Lanczos approximation with reflection). */
export function lgamma(z: number): number {
  if (z < 0.5) {
    return (
      Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z)
    );
  }
  const zm1 = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm1 + i);
  }
  const t = zm1 + LANCZOS_G + 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (zm1 + 0.5) * Math.log(t) -
    t +
    Math.log(x)
  );
}

/** Regularized incomplete beta function I_x(a, b) using Lentz continued fraction. */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0.0;
  if (x >= 1) return 1.0;
  if (x > (a + 1) / (a + b + 2)) {
    return 1 - betaCdf(1 - x, b, a);
  }
  const front =
    Math.exp(
      lgamma(a + b) -
        lgamma(a) -
        lgamma(b) +
        a * Math.log(x) +
        b * Math.log1p(-x),
    ) / a;
  const tiny = 1e-300;
  let c = 1.0;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) > tiny ? d : tiny);
  let result = d;

  for (let m = 1; m < 50_000; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 + even * d;
    c = 1 + even / c;
    d = 1 / (Math.abs(d) > tiny ? d : tiny);
    c = Math.abs(c) > tiny ? c : tiny;
    result *= d * c;

    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + odd * d;
    c = 1 + odd / c;
    d = 1 / (Math.abs(d) > tiny ? d : tiny);
    c = Math.abs(c) > tiny ? c : tiny;
    result *= d * c;

    if (Math.abs(d * c - 1) < 1e-14) {
      break;
    }
  }

  return Math.min(1.0, Math.max(0.0, front * result));
}

/** Upper binomial tail P(X >= hits) for X ~ Binomial(n, p). */
export function atLeast(hits: number, n: number, p: number): number {
  if (hits <= 0) return 1.0;
  if (hits > n) return 0.0;
  return betaCdf(p, hits, n - hits + 1);
}

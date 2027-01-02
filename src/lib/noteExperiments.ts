/**
 * 技術ノートの本文に載せる実験。ページを作るときに計算し、結果を表と図に差し込む。
 * 乱数のシードは固定なので、何度作っても同じ値になる。
 */
import { finishOrders, type FinishOrder } from "./exhibits";
import { parseInputs, readRunners, readTickets, ticketName } from "./parse";
import { bestOfNEvalTs, devigCompareTs, erfc, normalCdf, simulateLeakageTs, solvePortfolioCvarTs, sprtEvalTs } from "./quantFallback";
import { normalFrom, sfc32 } from "./random";
import { getDefaultRawInputs } from "./tools";
import { portfolioCvarTool } from "./tools/portfolioCvar";

// ---------- 01 時系列リーク ----------

/** 標準偏差いくつ分、勝ち馬の騎手の勝率が高く出るか。1勝の重さを勝ち数のばらつきで割った値。 */
export function leakShift(starts: number, runners: number): number {
  const p = 1 / runners;
  return 1 / Math.sqrt((starts - 1) * p * (1 - p));
}

/** 二項分布の確率を、無視できる端を除いて並べる。 */
function binomial(n: number, p: number): Array<[k: number, chance: number]> {
  const out: Array<[number, number]> = [];
  let chance = (1 - p) ** n;
  for (let k = 0; k <= n; k++) {
    if (chance > 1e-12) out.push([k, chance]);
    chance *= ((n - k) / (k + 1)) * (p / (1 - p));
  }
  return out;
}

/**
 * 全員の実力が同じとき、自分の結果を含む勝率で1位を選ぶと当たる確率。
 * 出走数と勝ち数を二項分布とし、同点は頭数で分け合う。騎手どうしは独立とみなす。
 */
export function leakHitRate(races: number, rideRate: number, runners: number, weight: number): number {
  const p = 1 / runners;
  const winner = new Map<number, number>();
  const loser = new Map<number, number>();
  for (const [others, a] of binomial(races - 1, rideRate)) {
    for (const [wins, b] of binomial(others, p)) {
      const score = (won: number) => Math.round(((wins + won + weight * p) / (others + 1 + weight)) * 1e12);
      winner.set(score(1), (winner.get(score(1)) ?? 0) + a * b);
      loser.set(score(0), (loser.get(score(0)) ?? 0) + a * b);
    }
  }
  let below = 0;
  let total = 0;
  for (const score of [...new Set([...winner.keys(), ...loser.keys()])].sort((a, b) => a - b)) {
    const same = loser.get(score) ?? 0;
    const chance = winner.get(score) ?? 0;
    // 残り runners−1 人のうち m 人が同点なら 1/(m+1)。m について足すとこの形になる
    total += chance * (same > 0
      ? ((below + same) ** runners - below ** runners) / (runners * same)
      : below ** (runners - 1));
    below += same;
  }
  return total;
}

export interface LeakRow {
  days: number;
  starts: number;
  allTheory: number;
  all: number;
  sameDayTheory: number;
  sameDay: number;
  prior: number;
}

/** 開催日数を変えて、近似式とシミュレーションの的中率を並べる。 */
export function leakByHistory(): LeakRow[] {
  const [jockeys, races, runners] = [120, 12, 12];
  return [12, 24, 48, 96].map((days) => {
    const ride = runners / jockeys;
    const [all, sameDay, prior] = simulateLeakageTs(jockeys, days, races, runners, 0, 10, 200, 1n);
    let sameDayTheory = 0;
    const first = Math.floor(days / 2);
    for (let day = first; day < days; day++) {
      sameDayTheory += leakHitRate((day + 1) * races, ride, runners, 10) / (days - first);
    }
    return {
      days,
      starts: days * races * ride,
      allTheory: leakHitRate(days * races, ride, runners, 10),
      all,
      sameDayTheory,
      sameDay,
      prior,
    };
  });
}

export interface MissingFlagRow {
  label: string;
  flagged: number;
  unfinished: number;
  winRate: number;
  gain: number;
}

/**
 * 「記録がない」印が結果を漏らす例。父が本当に不明の馬が2%、完走しない馬が3%いる。
 * 着順が数字の行だけで過去成績の表を作ると、完走しなかった馬にも印が付く。
 */
export function missingFlagLeak(): MissingFlagRow[] {
  const [races, runners] = [40000, 12];
  const rng = sfc32(1);
  const wrong: Array<{ flagged: number; wonByFlagged: boolean }> = [];
  const right: Array<{ flagged: number; wonByFlagged: boolean }> = [];
  let unfinishedInWrong = 0;
  let unfinishedInRight = 0;
  for (let r = 0; r < races; r++) {
    const unknown = Array.from({ length: runners }, () => rng() < 0.02);
    const finished = Array.from({ length: runners }, () => rng() >= 0.03);
    const finishers = finished.flatMap((ok, i) => (ok ? [i] : []));
    const winner = finishers[Math.floor(rng() * finishers.length)];
    const flags = unknown.map((u, i) => u || !finished[i]);
    wrong.push({ flagged: flags.filter(Boolean).length, wonByFlagged: flags[winner] });
    right.push({ flagged: unknown.filter(Boolean).length, wonByFlagged: unknown[winner] });
    unfinishedInWrong += finished.filter((ok) => !ok).length;
    unfinishedInRight += finished.filter((ok, i) => !ok && unknown[i]).length;
  }
  const summarize = (
    label: string,
    rows: Array<{ flagged: number; wonByFlagged: boolean }>,
    unfinished: number,
  ): MissingFlagRow => {
    // 印だけを特徴量にした条件付きロジットを、1変数のニュートン法で当てはめる
    let beta = 0;
    for (let iter = 0; iter < 30; iter++) {
      let grad = 0;
      let hess = 0;
      for (const { flagged, wonByFlagged } of rows) {
        const share = (flagged * Math.exp(beta)) / (flagged * Math.exp(beta) + runners - flagged);
        grad += share - (wonByFlagged ? 1 : 0);
        hess += share * (1 - share);
      }
      beta -= grad / hess;
    }
    const loss = rows.reduce(
      (sum, { flagged, wonByFlagged }) =>
        sum + Math.log(flagged * Math.exp(beta) + runners - flagged) - (wonByFlagged ? beta : 0),
      0,
    );
    const flagged = rows.reduce((sum, row) => sum + row.flagged, 0);
    return {
      label,
      flagged: flagged / (races * runners),
      unfinished: unfinished / flagged,
      winRate: rows.filter((row) => row.wonByFlagged).length / flagged,
      gain: Math.log(runners) - loss / races,
    };
  };
  return [
    summarize("完走した行だけで作成", wrong, unfinishedInWrong),
    summarize("出走した全頭に行を作成", right, unfinishedInRight),
  ];
}

// ---------- 02 数値照合 ----------

function pairwiseSum(values: Float64Array, from = 0, to = values.length): number {
  if (to - from <= 8) {
    let sum = 0;
    for (let i = from; i < to; i++) sum += values[i];
    return sum;
  }
  const middle = (from + to) >> 1;
  return pairwiseSum(values, from, middle) + pairwiseSum(values, middle, to);
}

/** 0.1 を n 個足したときの、足し方ごとの相対誤差。 */
export function summationErrors(): Array<{ count: number; loop: number; pairwise: number }> {
  return [1e3, 1e5, 1e7].map((count) => {
    const values = new Float64Array(count).fill(0.1);
    let loop = 0;
    for (const v of values) loop += v;
    const exact = count / 10;
    return {
      count,
      loop: Math.abs(loop - exact) / exact,
      pairwise: Math.abs(pairwiseSum(values) - exact) / exact,
    };
  });
}

/** Python の math.erfc の値。 */
export const PYTHON_ERFC: Array<[x: number, value: number]> = [
  [0.5, 0.4795001221869535],
  [1, 0.15729920705028516],
  [2, 0.0046777349810472645],
  [3, 2.2090496998585438e-5],
  [4, 1.541725790028002e-8],
  [5, 1.537459794428035e-12],
  [6, 2.1519736712498913e-17],
];

/** 正規分布の裾を 1 − erf(x) で求めた場合と、連分数で直接求めた場合の相対誤差。 */
export function tailErrors(): Array<{ x: number; value: number; subtract: number; direct: number }> {
  return PYTHON_ERFC.map(([x, value]) => {
    let term = x;
    let sum = x;
    for (let n = 1; n < 400; n++) {
      term *= (2 * x * x) / (2 * n + 1);
      sum += term;
    }
    const erf = (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * sum;
    return { x, value, subtract: Math.abs(1 - erf - value) / value, direct: Math.abs(erfc(x) - value) / value };
  });
}

/** 10倍、100倍して丸めて戻す方法。Rust の f64::round と同じく、端数が半分なら0から遠いほうへ丸める。 */
export function scaleAndRound(value: number, digits: number): number {
  const scale = 10 ** digits;
  return (Math.sign(value) * Math.round(Math.abs(value) * scale)) / scale;
}

/** Python 3 の round(value, digits) の結果。tests/noteExperiments.test.ts と Rust のテストで照合する。 */
export const PYTHON_ROUND: Array<[value: number, digits: number, python: number]> = [
  [0.125, 2, 0.12],
  [0.0625, 3, 0.062],
  [2.675, 2, 2.67],
  [1.005, 2, 1.0],
  [14.25, 1, 14.2],
  [14.35, 1, 14.3],
];

export interface QuantileNoiseRow {
  draws: number;
  measured: number;
  theory: number;
}

/** 引き直しの回数ごとに、95%区間の下端がシードだけでどれだけ動くかを測る。 */
export function quantileNoise(): QuantileNoiseRow[] {
  const paid = [520, 380, 1240, 460, 890, 2310, 410, 660, 3150, 540, 720, 480];
  const q = 0.025;
  const zero = Math.exp(-1);
  const poissonOne = (rng: () => number) => {
    let u = rng();
    let chance = zero;
    let k = 0;
    while (u > chance && k < 12) {
      u -= chance;
      k += 1;
      chance /= k;
    }
    return k;
  };
  const sample = (draws: number, seed: number) => {
    const rng = sfc32(seed);
    return Float64Array.from({ length: draws }, () =>
      paid.reduce((sum, v) => sum + v * poissonOne(rng), 0) / 12000);
  };
  // 下端での分布の密度は、前後の分位点の間隔から求める
  const big = sample(200000, 1);
  const density = 0.01 / (lowerQuantile(big, q + 0.005) - lowerQuantile(big, q - 0.005));
  return [500, 2000, 8000].map((draws) => {
    const lows = Array.from({ length: 100 }, (_, s) => lowerQuantile(sample(draws, 1000 + s), q));
    const mean = lows.reduce((a, b) => a + b, 0) / lows.length;
    return {
      draws,
      measured: Math.sqrt(lows.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (lows.length - 1)),
      theory: Math.sqrt((q * (1 - q)) / draws) / density,
    };
  });
}

// ---------- 03 多重検定と逐次検定 ----------

export interface SampleSizeRow {
  odds: number;
  sd: number;
  spread300: number;
  needed: number;
}

/** 回収率110%と100%を、片側5%・検出力80%で見分けるのに必要な点数。 */
export function neededBets(good = 1.1, base = 1): SampleSizeRow[] {
  const [zAlpha, zPower] = [1.6448536269514722, 0.8416212335729143];
  const sdOf = (roi: number, odds: number) => odds * Math.sqrt((roi / odds) * (1 - roi / odds));
  return [2, 5, 10, 30, 100].map((odds) => {
    const needed = ((zAlpha * sdOf(base, odds) + zPower * sdOf(good, odds)) / (good - base)) ** 2;
    return { odds, sd: sdOf(base, odds), spread300: 1.96 * (sdOf(base, odds) / Math.sqrt(300)), needed: Math.ceil(needed) };
  });
}

function lowerQuantile(values: Float64Array, q: number): number {
  values.sort();
  const place = q * (values.length - 1);
  const low = Math.floor(place);
  return values[low] + ((values[low + 1] ?? values[low]) - values[low]) * (place - low);
}

export interface CoverageRow {
  correlation: number;
  design: number;
  ticket: number;
  day: number;
}

/**
 * 本当の回収率が100%のとき、「下から5%の値」が100%を超えてしまう割合。5%なら正しい。
 * 同じ日の買い目は、その日の当たりやすさ p(1±s) を共有する。
 */
export function bootstrapCoverage(): CoverageRow[] {
  const [days, perDay, odds, trials, draws] = [60, 10, 4, 2000, 400];
  const p = 1 / odds;
  return [0, 0.05, 0.15].map((correlation, at) => {
    const swing = Math.sqrt((correlation * (1 - p)) / p);
    const rng = sfc32(100 + at);
    let missTicket = 0;
    let missDay = 0;
    const byTicket = new Float64Array(draws);
    const byDay = new Float64Array(draws);
    const hits = new Uint8Array(days);
    for (let trial = 0; trial < trials; trial++) {
      let total = 0;
      for (let day = 0; day < days; day++) {
        const chance = p * (rng() < 0.5 ? 1 - swing : 1 + swing);
        let count = 0;
        for (let i = 0; i < perDay; i++) if (rng() < chance) count += 1;
        hits[day] = count;
        total += count;
      }
      const n = days * perDay;
      const rate = total / n;
      for (let d = 0; d < draws; d++) {
        // 1点ずつの引き直しは二項分布になるので、正規近似で引く
        byTicket[d] = odds * (rate + normalFrom(rng) * Math.sqrt((rate * (1 - rate)) / n));
        let sum = 0;
        for (let day = 0; day < days; day++) sum += hits[Math.floor(rng() * days)];
        byDay[d] = (odds * sum) / n;
      }
      if (lowerQuantile(byTicket, 0.05) > 1) missTicket += 1;
      if (lowerQuantile(byDay, 0.05) > 1) missDay += 1;
    }
    return {
      correlation,
      design: 1 + (perDay - 1) * correlation,
      ticket: missTicket / trials,
      day: missDay / trials,
    };
  });
}

export interface MaxRow {
  tried: number;
  exact: number;
  rough: number;
  best0: number;
  best30: number;
  best60: number;
}

/** k 個の最高値の期待値（標準偏差いくつ分か）と、条件どうしの相関を変えたときの最高回収率。 */
export function maxByCorrelation(): MaxRow[] {
  const best = (tried: number, alike: number) => bestOfNEvalTs(tried, 300, 8, 0.8, alike, 1.25);
  return [10, 100, 1000].map((tried) => {
    const [top, , sd] = best(tried, 0);
    return {
      tried,
      exact: (top - 0.8) / sd,
      rough: Math.sqrt(2 * Math.log(tried)),
      best0: top,
      best30: best(tried, 0.3)[0],
      best60: best(tried, 0.6)[0],
    };
  });
}

export interface PeekRow {
  looks: number;
  fixed: number;
  bonferroni: number;
}

/** 本当の回収率がちょうど100%の条件を途中で何度も検定したとき、一度でも「有意」と出る割合。 */
export function peekingErrors(): PeekRow[] {
  const [bets, odds, trials] = [2000, 5, 4000];
  const p = 1 / odds;
  const looksList = [1, 2, 5, 10, 20, 40];
  const bonferroniZ = looksList.map((looks) => {
    let [low, high] = [0, 6];
    for (let i = 0; i < 60; i++) {
      const middle = (low + high) / 2;
      if (normalCdf(-middle) > 0.05 / looks) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  });
  const fixed = looksList.map(() => 0);
  const strict = looksList.map(() => 0);
  const rng = sfc32(7);
  const block = bets / 40;
  for (let trial = 0; trial < trials; trial++) {
    const z = new Float64Array(41);
    let hits = 0;
    for (let look = 1; look <= 40; look++) {
      for (let i = 0; i < block; i++) if (rng() < p) hits += 1;
      const n = look * block;
      z[look] = (hits - n * p) / Math.sqrt(n * p * (1 - p));
    }
    looksList.forEach((looks, k) => {
      let top = -Infinity;
      for (let look = 40 / looks; look <= 40; look += 40 / looks) top = Math.max(top, z[look]);
      if (top > 1.6448536269514722) fixed[k] += 1;
      if (top > bonferroniZ[k]) strict[k] += 1;
    });
  }
  return looksList.map((looks, k) => ({ looks, fixed: fixed[k] / trials, bonferroni: strict[k] / trials }));
}

export interface SprtRow {
  label: string;
  roi: number;
  go: number;
  stop: number;
  open: number;
  average: number;
}

/** 逐次検定を1点ごとに続けたときの、判定の割合と平均の点数。 */
export function sprtOperating(): { rows: SprtRow[]; formula: number; top: number; bottom: number } {
  const [odds, bad, good, alpha, beta] = [5.2, 0.8, 1.1, 0.05, 0.1];
  const [, top, bottom, formula] = sprtEvalTs(200, 48, odds, bad, good, alpha, beta);
  const p0 = bad / odds;
  const p1 = good / odds;
  const win = Math.log(p1 / p0);
  const lose = Math.log((1 - p1) / (1 - p0));
  const [trials, limit] = [4000, 20000];
  const rows = [
    ["停止側の仮説", 0.8],
    ["2つの中間", 0.95],
    ["継続側の仮説", 1.1],
  ].map(([label, roi], at) => {
    const rng = sfc32(50 + at);
    const chance = (roi as number) / odds;
    let [go, stop, used] = [0, 0, 0];
    for (let trial = 0; trial < trials; trial++) {
      let score = 0;
      let n = 0;
      while (n < limit && score < top && score > bottom) {
        score += rng() < chance ? win : lose;
        n += 1;
      }
      if (score >= top) go += 1;
      else if (score <= bottom) stop += 1;
      used += n;
    }
    return {
      label: label as string,
      roi: roi as number,
      go: go / trials,
      stop: stop / trials,
      open: 1 - (go + stop) / trials,
      average: used / trials,
    };
  });
  return { rows, formula, top, bottom };
}

// ---------- 04 控除率の除去と資金配分 ----------

export interface DevigRow {
  odds: number;
  raw: number;
  plain: number;
  power: number;
  shin: number;
  ratio: number;
}

/** 4つの方法で控除率を除いた確率。 */
export function devigExample(): { rows: DevigRow[]; total: number; k: number; z: number; c: number } {
  const odds = [1.6, 4.4, 6.1, 18.5, 42, 90];
  const out = devigCompareTs(Float64Array.from(odds));
  return {
    rows: odds.map((o, i) => ({
      odds: o,
      raw: 1 / o,
      plain: out[3 + i * 4],
      power: out[4 + i * 4],
      shin: out[5 + i * 4],
      ratio: out[6 + i * 4],
    })),
    total: odds.reduce((sum, o) => sum + 1 / o, 0),
    k: out[0],
    z: out[1],
    c: out[2],
  };
}

const sample = (() => {
  const raw = parseInputs(portfolioCvarTool.inputs, getDefaultRawInputs(portfolioCvarTool));
  const runners = readRunners(String(raw.runners), true);
  const tickets = readTickets(String(raw.bets), true);
  return {
    runners,
    tickets,
    names: tickets.map((t) => ticketName(t.kind, t.horses)),
    odds: tickets.map((t) => t.odds),
    orders: finishOrders(runners, tickets),
  };
})();

/** 2・3着の確率を、勝率のべき乗で弱める。(1, 1) は標準のHarville。 */
export function placeChances(p: number[], second: number, third: number): number[] {
  const b = p.map((v) => v ** second);
  const c = p.map((v) => v ** third);
  const totalB = b.reduce((x, y) => x + y, 0);
  const totalC = c.reduce((x, y) => x + y, 0);
  const out = p.slice();
  p.forEach((pi, i) =>
    p.forEach((_, j) => {
      if (j === i) return;
      const pij = (pi * b[j]) / (totalB - b[i]);
      out[j] += pij;
      p.forEach((__, k) => {
        if (k !== i && k !== j) out[k] += (pij * c[k]) / (totalC - c[i] - c[j]);
      });
    }),
  );
  return out;
}

export function harvilleRows(): Array<{ no: number; win: number; standard: number; flat: number }> {
  const p = sample.runners.map((r) => r.p);
  const standard = placeChances(p, 1, 1);
  const flat = placeChances(p, 0.85, 0.75);
  return sample.runners.map((r, i) => ({ no: r.no, win: r.p, standard: standard[i], flat: flat[i] }));
}

const KIND = { win: 0, place: 1, quinella: 2, wide: 3, exacta: 4, trio: 5, trifecta: 6, bracket: 99 } as const;

/** 配分ツールと同じ計算。勝率だけを差し替えられる。戻り値は資金に対する割合。 */
function solveShares(p: number[], errScale: number, maxRace: number): { shares: number[]; states: number } {
  const at = (i: number, t: number) => {
    const horse = sample.tickets[t].horses[i];
    return horse === undefined ? 0 : sample.runners.findIndex((r) => r.no === horse);
  };
  const index = (i: number) => Uint32Array.from(sample.tickets.map((_, t) => at(i, t)));
  const kinds = Uint32Array.from(sample.tickets.map((t) => KIND[t.kind]));
  const out = solvePortfolioCvarTs(
    Float64Array.from(p), kinds, index(0), index(1), index(2), Float64Array.from(sample.odds),
    100000, maxRace, errScale, 1, 1, 1,
  );
  return {
    shares: sample.tickets.map((_, i) => out[8 + i * 3]),
    states: out[7 + sample.tickets.length * 3 + 1],
  };
}

/** 着順ごとの資金の倍率から、期待対数成長率と、悪いほうから5%の平均損失を求める。 */
function evaluate(orders: FinishOrder[], shares: number[]): { growth: number; cvar: number; total: number } {
  const total = shares.reduce((a, b) => a + b, 0);
  const outcomes = orders.map((o) => ({
    chance: o.chance,
    wealth: 1 - total + o.hits.reduce((sum, hit, i) => sum + (hit ? shares[i] * sample.odds[i] : 0), 0),
  }));
  const growth = outcomes.reduce((sum, o) => sum + o.chance * Math.log(Math.max(o.wealth, 1e-9)), 0);
  outcomes.sort((a, b) => a.wealth - b.wealth);
  let left = 0.05;
  let loss = 0;
  for (const o of outcomes) {
    const used = Math.min(left, o.chance);
    loss += used * (1 - o.wealth);
    left -= used;
    if (left <= 0) break;
  }
  return { growth, cvar: loss / 0.05, total };
}

export interface SizingRow {
  label: string;
  total: number;
  growth: number;
  cvar: number;
}

/** 買い目ごとのケリー基準を足した場合と、まとめて最適化した場合を比べる（推定誤差の罰則なし）。 */
export function soloVersusJoint(): { rows: SizingRow[]; states: number; orders: number } {
  const p = sample.runners.map((r) => r.p);
  const chance = sample.odds.map((_, i) =>
    sample.orders.reduce((sum, o) => sum + (o.hits[i] ? o.chance : 0), 0),
  );
  const solo = chance.map((q, i) => Math.max(0, (q * sample.odds[i] - 1) / (sample.odds[i] - 1)));
  const joint = solveShares(p, 0, 0.85);
  const half = (shares: number[]) => shares.map((s) => s / 2);
  const full = joint.shares.map((s) => s * 2); // ツールは η=1 の配分を半分にして返す
  const row = (label: string, shares: number[]): SizingRow => ({ label, ...evaluate(sample.orders, shares) });
  return {
    rows: [
      row("買い目ごとに計算して足す", solo),
      row("まとめて最適化", full),
      row("買い目ごとに計算して足す（半分）", half(solo)),
      row("まとめて最適化（半分）", half(full)),
    ],
    states: joint.states,
    orders: sample.orders.length,
  };
}

export interface SizeRuleRow {
  label: string;
  total: number;
  growth: number;
  worst: number;
}

/**
 * 勝率の見積もりが外れているときに、賭け金を抑える方法がどれだけ効くか。
 * 見積もりは、本当の勝率に相対20%の誤差を掛けて作る。成長率は本当の勝率で測る。
 */
export function sizingUnderError(): SizeRuleRow[] {
  const truth = sample.runners.map((r) => r.p);
  const trials = 400;
  const rng = sfc32(21);
  const guesses = Array.from({ length: trials }, () => {
    const noisy = truth.map((p) => p * Math.exp(0.2 * normalFrom(rng)));
    const sum = noisy.reduce((a, b) => a + b, 0);
    return noisy.map((v) => v / sum);
  });
  const measure = (label: string, penalty: number, multiple: number): SizeRuleRow => {
    const results = guesses.map((guess) =>
      evaluate(sample.orders, solveShares(guess, penalty, 0.85).shares.map((s) => s * 2 * multiple)),
    );
    const growths = Float64Array.from(results.map((r) => r.growth));
    return {
      label,
      total: results.reduce((sum, r) => sum + r.total, 0) / trials,
      growth: growths.reduce((a, b) => a + b, 0) / trials,
      worst: lowerQuantile(growths, 0.05),
    };
  };
  return [
    measure("最適な配分のまま", 0, 1),
    measure("ペナルティのみ", 0.2, 1),
    measure("半分にする", 0, 0.5),
    measure("ペナルティ＋半分", 0.2, 0.5),
    measure("4分の1にする", 0, 0.25),
  ];
}

/** 買い目が1点だけのときの、閉じた式と数値解の差。 */
export function kellyCheck(): Array<{ p: number; odds: number; formula: number; solver: number }> {
  return [
    [0.55, 2],
    [0.3, 4],
    [0.12, 10],
  ].map(([p, odds]) => {
    const others = Array.from({ length: 7 }, () => (1 - p) / 7);
    const zero = new Uint32Array(1);
    const out = solvePortfolioCvarTs(
      Float64Array.from([p, ...others]), zero, zero, zero, zero, Float64Array.from([odds]),
      100000, 0.85, 0, 1, 1, 1,
    );
    return { p, odds, formula: (p * odds - 1) / (odds - 1) / 2, solver: out[8] };
  });
}

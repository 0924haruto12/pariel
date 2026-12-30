/** 技術ノート06の実験。ページを作るときに計算し、表と図に差し込む。 */
import { brierScore, calibrationError, compareGroups, fitBeta, logLoss, reliability, softmax, type Forecast, type GroupRow } from "../calibration";
import { normalFrom, sfc32 } from "../random";
import { fitRaces, marketRaces, pick, raceChances, type MarketRace } from "./logit";

/** 本当の確率が分かっている合成レース。score に本当の確率の対数を入れる。 */
export function trueForecasts(count: number, seed: number, runners = 12, spread = 1): Forecast[] {
  const rng = sfc32(seed);
  return Array.from({ length: count }, () => {
    const p = softmax(Array.from({ length: runners }, () => spread * normalFrom(rng)));
    return { score: p.map(Math.log), winner: pick(p, rng) };
  });
}

/** スコアの差を times 倍に広げる。1より大きいと、差を付けすぎた予測になる。 */
export function distort(races: Forecast[], times: number): Forecast[] {
  return races.map(({ score, winner }) => ({ score: score.map((s) => s * times), winner }));
}

export interface ScoreRow {
  label: string;
  hit: number;
  /** 1番手に付けた確率の平均 */
  claimed: number;
  loss: number;
  brier: number;
}

/** 順位が同じで確率だけが違う予測を、4つの指標で比べる。 */
export function sameRanking(): ScoreRow[] {
  const races = trueForecasts(20000, 31);
  const row = (label: string, times: number): ScoreRow => {
    let hit = 0;
    let claimed = 0;
    for (const { score, winner } of races) {
      const p = softmax(score, times);
      const top = p.indexOf(Math.max(...p));
      claimed += p[top];
      if (top === winner) hit += 1;
    }
    return {
      label,
      hit: hit / races.length,
      claimed: claimed / races.length,
      loss: logLoss(races, times),
      brier: brierScore(races, times),
    };
  };
  return [row("本当の確率", 1), row("極端な予測（1.6倍）", 1.6), row("控えめな予測（0.6倍）", 0.6), row("全頭同じ確率", 0)];
}

export interface BeforeAfter {
  beta: number;
  groups: GroupRow[];
  /** 補正前、補正後、本当の確率でのログ損失 */
  loss: [number, number, number];
  error: [number, number];
}

let cached: BeforeAfter | undefined;

/** 差を付けすぎた予測を直す例。直す倍率は、別のデータで決める。 */
export function beforeAfter(): BeforeAfter {
  if (cached) return cached;
  const fit = distort(trueForecasts(3000, 32), 1.6);
  const test = distort(trueForecasts(20000, 33), 1.6);
  const beta = fitBeta(fit);
  cached = {
    beta,
    groups: compareGroups(test, 10, beta),
    loss: [logLoss(test), logLoss(test, beta), logLoss(test, 1 / 1.6)],
    error: [calibrationError(reliability(test, 10)), calibrationError(reliability(test, 10, beta))],
  };
  return cached;
}

export interface EceRow {
  races: number;
  measured: number;
  theory: number;
}

/** 本当の確率をそのまま予測にしても、レースが少ないと ECE は0にならない。 */
export function errorOfTruth(): EceRow[] {
  return [100, 1000, 10000].map((count, at) => {
    const repeats = [200, 40, 6][at];
    let measured = 0;
    let theory = 0;
    for (let i = 0; i < repeats; i++) {
      const bins = reliability(trueForecasts(count, 1000 * at + i), 10);
      measured += calibrationError(bins) / repeats;
      const total = count * 12;
      for (const { count: n, predicted: p } of bins) {
        theory += ((n / total) * Math.sqrt((2 * p * (1 - p)) / (Math.PI * n))) / repeats;
      }
    }
    return { races: count, measured, theory };
  });
}

export interface OwnDataRow {
  races: number;
  onTrain: number;
  onOther: number;
  before: number;
  after: number;
}

/** 30個の特徴量（効くのは4個）で当てはめたモデルを、学習データと別のデータで補正する。 */
export function betaOnOwnData(): OwnDataRow[] {
  const truth = [0.6, -0.4, 0.3, 0.2, ...new Array<number>(26).fill(0)];
  const rng = sfc32(8);
  const make = (count: number) =>
    Array.from({ length: count }, () => {
      const x = Array.from({ length: 12 }, () => truth.map(() => normalFrom(rng)));
      return { x, winner: pick(raceChances(x, truth), rng) };
    });
  const all = make(1600);
  const other = make(6000);
  const test = make(6000);
  return [100, 200, 400, 1600].map((races) => {
    const train = all.slice(0, races);
    const beta = fitRaces(train);
    const toForecast = (rows: typeof train): Forecast[] =>
      rows.map(({ x, winner }) => ({ score: x.map((row) => row.reduce((sum, v, i) => sum + v * beta[i], 0)), winner }));
    const onOther = fitBeta(toForecast(other));
    const held = toForecast(test);
    return { races, onTrain: fitBeta(toForecast(train)), onOther, before: logLoss(held), after: logLoss(held, onOther) };
  });
}

export interface PairedRow {
  times: number;
  gap: number;
  /** 1レースの損失のばらつき */
  single: number;
  /** 1レースの損失の差のばらつき */
  paired: number;
  needSeparate: number;
  needPaired: number;
}

/** 本当の確率と、差を times 倍にした予測を見分けるのに必要なレース数（片側5%、検出力80%）。 */
export function pairedRaces(): PairedRow[] {
  const races = trueForecasts(40000, 41);
  const sd = (values: number[]) => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1));
  };
  const lossOf = (times: number) => races.map(({ score, winner }) => -Math.log(softmax(score, times)[winner]));
  const base = lossOf(1);
  return [1.1, 1.3, 1.6].map((times) => {
    const other = lossOf(times);
    const gaps = other.map((v, i) => v - base[i]);
    const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const need = (spread: number) => Math.ceil(((1.6448536 + 0.8416212) * (spread / gap)) ** 2);
    const [a, b] = [sd(base), sd(other)];
    return { times, gap, single: a, paired: sd(gaps), needSeparate: need(Math.hypot(a, b)), needPaired: need(sd(gaps)) };
  });
}

export interface PickedRow {
  label: string;
  /** 全頭のうち選んだ割合。全頭なら1 */
  share: number;
  predicted: number;
  observed: number;
  /** 予測した回収率と、実際の回収率 */
  claimed: number | null;
  returned: number | null;
}

type Column = "market" | "own";

/** 指定した情報で当てはめ、別のレースで、全頭と、期待値が100%を超える馬の成績を求める。 */
function evaluatePicks(train: MarketRace[], test: MarketRace[], columns: Column[]) {
  const toX = (r: MarketRace) => r.market.map((_, i) => columns.map((c) => r[c][i]));
  const beta = fitRaces(train.map((r) => ({ x: toX(r), winner: r.winner })));
  const all = { n: 0, p: 0, won: 0 };
  const chosen = { n: 0, p: 0, won: 0, claimed: 0, paid: 0 };
  for (const race of test) {
    raceChances(toX(race), beta).forEach((p, i) => {
      const odds = 0.8 / Math.exp(race.market[i]);
      const won = i === race.winner ? 1 : 0;
      all.n += 1;
      all.p += p;
      all.won += won;
      if (p * odds > 1) {
        chosen.n += 1;
        chosen.p += p;
        chosen.won += won;
        chosen.claimed += p * odds;
        chosen.paid += won * odds;
      }
    });
  }
  return { beta, all, chosen };
}

/**
 * 全頭で較正したモデルから、期待値が100%を超える馬だけを選ぶ。
 * オッズは市場の確率から控除率20%で作る。
 */
export function pickedByValue(): PickedRow[] {
  const train = marketRaces(4000, 12);
  const test = marketRaces(60000, 13);
  return ([["自分のモデルだけ", ["own"]], ["市場の確率も入れる", ["market", "own"]]] as Array<[string, Column[]]>).flatMap(
    ([label, columns]) => {
      const { all, chosen } = evaluatePicks(train, test, columns);
      return [
        { label: `${label}：全頭`, share: 1, predicted: all.p / all.n, observed: all.won / all.n, claimed: null, returned: null },
        {
          label: `${label}：選んだ馬`,
          share: chosen.n / all.n,
          predicted: chosen.p / chosen.n,
          observed: chosen.won / chosen.n,
          claimed: chosen.claimed / chosen.n,
          returned: chosen.paid / chosen.n,
        },
      ];
    },
  );
}

export interface RefitRow {
  /** 自分のスコアの係数 */
  own: number;
  share: number;
  claimed: number;
  returned: number;
}

/** 学習データを作り直して、選んだ馬の予測と実際がどれだけ動くかを見る。係数の小さい順に並べる。 */
export function pickedAfterRefit(): RefitRow[] {
  const test = marketRaces(60000, 13);
  return [12, 71, 72, 73]
    .map((seed) => {
      const { beta, all, chosen } = evaluatePicks(marketRaces(4000, seed), test, ["market", "own"]);
      return { own: beta[1], share: chosen.n / all.n, claimed: chosen.claimed / chosen.n, returned: chosen.paid / chosen.n };
    })
    .sort((a, b) => a.own - b.own);
}

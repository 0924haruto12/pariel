import { formatNumber } from "../format";
import { answer, BadInputError, barChart, fact, table, type DemoDef } from "../types";

const REPEATS = 200;
const PRIOR_WEIGHT = 10;

/** 固定シードの擬似乱数（mulberry32）。 */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LeakageSetup {
  jockeys: number;
  days: number;
  races: number;
  runners: number;
  /** 実力の標準偏差。0 なら全員が同じ実力。 */
  spread: number;
  seed: number;
}

export interface LeakageRates {
  all: number;
  sameDay: number;
  prior: number;
  oracle: number;
}

/**
 * 架空のレースを作り、集計した勝率が最も高い騎手を選んだときの的中率を出す。
 * 評価するのは後半の開催日。同じ勝率の騎手が並んだときは、均等に選んだ場合の期待値を使う。
 */
export function simulateLeakage(setup: LeakageSetup): LeakageRates {
  const { jockeys, days, races, runners, spread, seed } = setup;
  const random = randomFrom(seed);
  const hits: LeakageRates = { all: 0, sameDay: 0, prior: 0, oracle: 0 };
  const firstTestDay = Math.floor(days / 2);
  const entries = new Uint16Array(days * races * runners);
  const winners = new Uint16Array(days * races);
  const order = Uint16Array.from({ length: jockeys }, (_, i) => i);
  const strength = new Float64Array(jockeys);
  // starts[d * jockeys + j]：d 日目より前の出走数。wins も同じ。
  const starts = new Float64Array((days + 1) * jockeys);
  const wins = new Float64Array((days + 1) * jockeys);

  for (let repeat = 0; repeat < REPEATS; repeat++) {
    for (let j = 0; j < jockeys; j++) {
      const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
      strength[j] = Math.exp(spread * normal);
    }
    starts.fill(0, 0, jockeys);
    wins.fill(0, 0, jockeys);
    for (let day = 0; day < days; day++) {
      const next = (day + 1) * jockeys;
      starts.copyWithin(next, day * jockeys, next);
      wins.copyWithin(next, day * jockeys, next);
      for (let race = 0; race < races; race++) {
        const at = day * races + race;
        let total = 0;
        for (let slot = 0; slot < runners; slot++) {
          const pick = slot + Math.floor(random() * (jockeys - slot));
          [order[slot], order[pick]] = [order[pick], order[slot]];
          entries[at * runners + slot] = order[slot];
          starts[next + order[slot]] += 1;
          total += strength[order[slot]];
        }
        let left = random() * total;
        let winner = runners - 1;
        for (let slot = 0; slot < runners; slot++) {
          left -= strength[order[slot]];
          if (left < 0) {
            winner = slot;
            break;
          }
        }
        winners[at] = order[winner];
        wins[next + order[winner]] += 1;
      }
    }

    const credit = (race: number, score: (jockey: number) => number): number => {
      let best = -Infinity;
      let tied = 0;
      let won = false;
      for (let slot = 0; slot < runners; slot++) {
        const jockey = entries[race * runners + slot];
        const value = score(jockey);
        if (value > best) {
          best = value;
          tied = 0;
          won = false;
        }
        if (value === best) {
          tied += 1;
          won ||= jockey === winners[race];
        }
      }
      return won ? 1 / tied : 0;
    };
    const rateBefore = (day: number) => (jockey: number) =>
      (wins[day * jockeys + jockey] + PRIOR_WEIGHT / runners) /
      (starts[day * jockeys + jockey] + PRIOR_WEIGHT);

    for (let day = firstTestDay; day < days; day++) {
      for (let race = day * races; race < (day + 1) * races; race++) {
        hits.all += credit(race, rateBefore(days));
        hits.sameDay += credit(race, rateBefore(day + 1));
        hits.prior += credit(race, rateBefore(day));
        hits.oracle += credit(race, (jockey) => strength[jockey]);
      }
    }
  }

  const count = REPEATS * (days - firstTestDay) * races;
  return {
    all: hits.all / count,
    sameDay: hits.sameDay / count,
    prior: hits.prior / count,
    oracle: hits.oracle / count,
  };
}

export const leakageDemo: DemoDef = {
  slug: "leakage",
  inputs: [
    {
      name: "spread",
      label: "騎手の実力差",
      type: "choice",
      default: "0",
      options: [
        ["0", "なし（全員が同じ実力）"],
        ["0.4", "あり"],
        ["0.8", "大きい"],
      ],
    },
    {
      name: "jockeys",
      label: "騎手の人数",
      type: "integer",
      default: "120",
      low: 20,
      high: 400,
      unit: "人",
      note: "人数を増やすと1人あたりの出走が減り、漏れの影響が大きくなります。",
    },
    { name: "days", label: "開催日数", type: "integer", default: "24", low: 4, high: 60, unit: "日" },
    { name: "races", label: "1日のレース数", type: "integer", default: "12", low: 1, high: 24, unit: "レース" },
    { name: "runners", label: "1レースの頭数", type: "integer", default: "12", low: 2, high: 18, unit: "頭" },
    { name: "seed", label: "乱数のシード", type: "integer", default: "1", low: 0, high: 1_000_000 },
  ],
  shareText: (result) => `【PARIEL 技術ノート：未来の情報を混ぜない学習】${result.summary}`,
  run(parsed) {
    const setup: LeakageSetup = {
      jockeys: Number(parsed.jockeys),
      days: Number(parsed.days),
      races: Number(parsed.races),
      runners: Number(parsed.runners),
      spread: Number(parsed.spread),
      seed: Number(parsed.seed),
    };
    if (setup.runners > setup.jockeys) {
      throw new BadInputError("騎手の人数は、1レースの頭数以上にしてください。");
    }
    const rates = simulateLeakage(setup);
    const chance = 1 / setup.runners;
    const percent = (value: number) => `${formatNumber(100 * value, 1)}%`;
    const rows: Array<[string, string, number]> = [
      ["全期間で集計", "当てるレースと、その後の結果まで含む", rates.all],
      ["当日まで集計", "当てるレースの結果を含む", rates.sameDay],
      ["前日まで集計", "予測の時点で分かる結果だけ", rates.prior],
    ];

    return answer(
      setup.spread === 0
        ? `実力差がないのに、全期間の集計では的中率が${percent(rates.all)}に見えます。前日までの集計では${percent(rates.prior)}で、無作為に選んだ場合の${percent(chance)}とほぼ同じです。`
        : `予測の時点で使える集計では、的中率は${percent(rates.prior)}です。全期間の集計では${percent(rates.all)}に見えますが、この成績は本番では出ません。`,
      [
        fact("全期間で集計", rates.all, "p", "漏れあり", "bad"),
        fact("当日まで集計", rates.sameDay, "p", "漏れあり", "bad"),
        fact("前日まで集計", rates.prior, "p", "漏れなし", "ok"),
      ],
      [
        table(
          [["集計の方法", "s"], ["集計に入る結果", "s"], ["的中率", "p"]],
          [
            ...rows,
            ["実力どおりに選ぶ", "騎手の本当の実力（現実には分からない）", rates.oracle],
            ["無作為に選ぶ", "なし", chance],
          ],
        ),
      ],
      [
        barChart("勝率が最も高い騎手を選んだときの的中率", [
          ...rows.map(([label, , value]) => ({ label, value })),
          { label: "実力どおり", value: rates.oracle },
          { label: "無作為", value: chance },
        ]),
      ],
      [
        `架空のレースを${REPEATS}回作り直し、後半の開催日で測った平均です。実際のレースデータは使っていません。`,
      ],
    );
  },
};

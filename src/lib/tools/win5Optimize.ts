import { formatNumber } from "../format";
import { numbers } from "../parse";
import { answer, BadInputError, fact, lineChart, table, type ToolDef } from "../types";

const DEFAULT_RACES =
  "38 21 13 9 6 5\n55 18 9 6 4\n30 22 15 11 8 5\n25 20 16 12 9 7\n42 17 12 9 7 5";

type LadderRow = [number, number, string, number, number];

function parseRaces(raw: string): number[][] {
  const found: number[][] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const values = numbers(line, "勝率", 0, 100).map((v) => v / 100);
    const total = values.reduce((sum, v) => sum + v, 0);
    if (total > 1.001) {
      throw new BadInputError(
        `1レースの勝率の合計が100%を超えています：「${line.trim().slice(0, 40)}」`,
      );
    }
    found.push(values.sort((a, b) => b - a));
  }
  return found;
}

function win5Ladder(found: number[][], limit: number): LadderRow[] {
  let best = new Map<number, { hit: number; chosen: number[] }>([
    [1, { hit: 1.0, chosen: [] }],
  ]);

  for (const row of found) {
    const following = new Map<number, { hit: number; chosen: number[] }>();
    let cover = 0;
    for (let i = 0; i < row.length; i++) {
      const n = i + 1;
      cover += row[i];
      for (const [points, state] of best.entries()) {
        const nextPoints = points * n;
        if (nextPoints > limit) continue;
        const nextHit = state.hit * cover;
        const prev = following.get(nextPoints);
        if (!prev || nextHit > prev.hit) {
          following.set(nextPoints, {
            hit: nextHit,
            chosen: [...state.chosen, n],
          });
        }
      }
    }
    best = following;
  }

  if (best.size === 0) {
    throw new BadInputError("勝率が0%のレースがあります。");
  }

  const sorted = [...best.entries()].sort((a, b) => a[0] - b[0]);
  const ladder: LadderRow[] = [];
  let top = 0;
  for (const [points, state] of sorted) {
    if (state.hit > top * 1.0000001) {
      top = state.hit;
      ladder.push([
        points,
        points * 100,
        state.chosen.join(" - "),
        state.hit,
        (points * 100) / state.hit,
      ]);
    }
  }
  if (ladder.length === 0) {
    throw new BadInputError("勝率が0%のレースがあります。");
  }
  return ladder;
}

export const win5OptimizeTool: ToolDef = {
  slug: "win5-optimize",
  id: "win5_optimize",
  tier: "core",
  category: "買い目",
  title: "WIN5 予算最適配分",
  shortTitle: "WIN5 最適配分",
  about: "予算の中で的中率がいちばん高くなる、5レースそれぞれの頭数配分を動的計画法で探索します。",
  seoTitle: "WIN5 予算最適配分シミュレーター（点数・的中率最適化）｜PARIEL",
  seoDescription:
    "5レース分の想定勝率と予算を入力するだけで、限られた点数内で的中率を最大化する頭数の選び方を自動探索。予算ごとの最善ラインも折れ線グラフで確認できます。",
  keywords: ["WIN5", "予算配分", "頭数最適化", "的中率", "点数計算"],
  inputs: [
    {
      name: "races",
      label: "各レースの勝率（%）",
      type: "lines",
      default: DEFAULT_RACES,
      rows: 6,
      note: "1行に1レース（計5行）。勝率を空白で区切って並べます（自動で高い順に整列します）。",
    },
    {
      name: "budget",
      label: "予算",
      type: "number",
      default: "10000",
      low: 100,
      high: 500_000,
      step: "100",
      unit: "円",
    },
  ],
  guide: {
    overview: [
      "WIN5 は5レースすべての1着を当てるため、総点数は各レースの頭数の掛け算になり、予算配分を誤ると点数だけが膨らんで的中率が伸びません。",
      "このツールは「どのレースに頭数を割けば、同じ予算で的中率が最も高くなるか」を全探索（動的計画法）で求め、予算帯ごとの効率的な境界ライン（パレート最適）を一覧とグラフで表示します。",
    ],
    formula: "総点数 = n₁ × n₂ × n₃ × n₄ × n₅\n全体的中率 = ∏ (各レース上位 nᵢ 頭の勝率合計)",
    formulaNote:
      "必要配当は「購入額 ÷ 的中率」で、平均してこの額を超えないと収支が合わない損益分岐ラインです。",
    pitfalls: [
      "的中率が最大化されても、人気サイドばかり選べば配当が下がって期待値が低下する点に注意してください。",
      "各レースの入力勝率が合計100%を超える場合はエラーになります。全頭の勝率を入れなくても動作します。",
    ],
    faq: [
      {
        q: "勝率は高い順に入力する必要がありますか？",
        a: "順不同で構いません。計算時に各レース内で自動的に高い順に並べ替えます。",
      },
      {
        q: "表の「予算ごとの最善の選び方」の見方は？",
        a: "それより少ない点数では絶対に達成できない、最も的中率が高い組み合わせだけを抽出しています。予算を少し増やしたときに的中率がどれだけ伸びるかの判断に便利です。",
      },
    ],
  },
  shareText(result) {
    return `【PARIEL WIN5 最適配分】${result.summary}`;
  },
  run(parsed) {
    const rawRaces = String(parsed.races ?? "");
    const budget = Number(parsed.budget);
    const found = parseRaces(rawRaces);
    if (found.length !== 5) {
      throw new BadInputError("5レース分を入れてください。");
    }
    const limit = Math.floor(budget / 100);
    const ladder = win5Ladder(found, limit);
    const shown = ladder.slice(-12);
    const [points, cost, chosen, hit, need] = ladder[ladder.length - 1];

    return answer(
      `${chosen} 頭ずつの ${points}点（${formatNumber(cost, 0)}円）で、的中率は ${formatNumber(100 * hit, 2)}% です。`,
      [
        fact("的中率", hit, "p"),
        fact("必要な配当", need, "y"),
        fact("点数", points, "i", "", "", "点"),
      ],
      [
        table(
          [
            ["点数", "i"],
            ["金額", "y"],
            ["各レースの頭数", "s"],
            ["的中率", "p"],
            ["必要な配当", "y"],
          ],
          shown,
          "予算ごとの最善の選び方",
        ),
      ],
      [
        lineChart(
          "点数と的中率の推移（予算ごとの最適解）",
          ladder.map((row) => row[0]),
          [["的中率", ladder.map((row) => row[3])]],
          "点数",
          "p",
        ),
      ],
      [
        "WIN5 の払戻率は 70% です。的中者がいない週の繰越金があるときだけ、実質の払戻率が上がります。",
      ],
    );
  },
};

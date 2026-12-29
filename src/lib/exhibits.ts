import { GOLDEN_CASES } from "./golden";
import { compareGolden } from "./goldenCheck";
import { getQuantKernel } from "./quantEngine";
import { getDefaultRawInputs } from "./tools";
import { portfolioCvarTool } from "./tools/portfolioCvar";
import { parseInputs, readRunners, readTickets, ticketName } from "./parse";
import type { TicketInput } from "./types";

/** 照合した値ごとの相対誤差。 */
export function parityGaps(): number[] {
  return GOLDEN_CASES.flatMap((golden) => compareGolden(golden).map((c) => c.gap));
}

export interface LuckCurve {
  points: Array<{ tried: number; best: number }>;
  /** 見かけの最高が100%を超える、最も少ない試行数 */
  crossing: number;
}

/** 本当の回収率が80%の条件を多数試したときの、見かけの最高回収率。 */
export function luckCurve(): LuckCurve {
  const best = (tried: number) => getQuantKernel().bestOfNEval(tried, 300, 8, 0.8, 0.3, 1.25)[0];
  const points = Array.from({ length: 41 }, (_, i) => Math.round(10 ** (i / 10)))
    .filter((tried, i, all) => tried !== all[i - 1])
    .map((tried) => ({ tried, best: best(tried) }));
  let crossing = 1;
  while (best(crossing) <= 1) crossing += 1;
  return { points, crossing };
}

export interface FinishOrder {
  chance: number;
  /** 買い目ごとの当たり外れ */
  hits: boolean[];
}

function isHit(ticket: TicketInput, order: number[]): boolean {
  const { kind, horses } = ticket;
  const places = horses.map((horse) => order.indexOf(horse));
  if (places.includes(-1)) return false;
  switch (kind) {
    case "win":
      return places[0] === 0;
    case "quinella":
      return Math.max(...places) <= 1;
    case "exacta":
    case "trifecta":
      return places.every((place, i) => place === i);
    case "bracket":
      return false;
    default:
      // 複勝、ワイド、三連複は、3着までに入っていれば当たり（8頭以上のレース）
      return true;
  }
}

/** 3着までの着順をすべて並べ、確率と、当たる買い目を求める（標準のHarville式）。 */
export function finishOrders(
  runners: Array<{ no: number; p: number }>,
  tickets: TicketInput[],
): FinishOrder[] {
  const orders: FinishOrder[] = [];
  for (const a of runners) {
    for (const b of runners) {
      if (b === a) continue;
      for (const c of runners) {
        if (c === a || c === b) continue;
        const chance = (a.p * (b.p / (1 - a.p)) * c.p) / (1 - a.p - b.p);
        const order = [a.no, b.no, c.no];
        orders.push({ chance, hits: tickets.map((ticket) => isHit(ticket, order)) });
      }
    }
  }
  return orders;
}

/** 配分ツールの入力例を、着順と買い目の対応表にする。 */
export function defaultFinishOrders(): { names: string[]; orders: FinishOrder[] } {
  const raw = parseInputs(portfolioCvarTool.inputs, getDefaultRawInputs(portfolioCvarTool));
  const runners = readRunners(String(raw.runners), true);
  const tickets = readTickets(String(raw.bets), true);
  return {
    names: tickets.map((ticket) => ticketName(ticket.kind, ticket.horses)),
    orders: finishOrders(runners, tickets),
  };
}

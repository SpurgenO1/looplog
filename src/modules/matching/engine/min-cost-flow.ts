// All returns together: the matching with the highest sum of points x quantity.
//
// Goods flow from the returns to the challans. One unit on a pair costs the points that
// are missing to the best score, and a unit that stays unmatched costs the most. Each
// step sends goods along the cheapest way, which may move goods that were placed
// before ("successive shortest paths"). Quantities are whole thousandths (BigInt) and
// costs are whole numbers, so the result is exact.
import { finish, prepare, type Group, type Part } from "./prepare";
import { MOST_POINTS, scorePairs, whyLeft, type Pair } from "./score";
import type { Matcher } from "./types";

/**
 * When two results are equally good, older returns go to older challans. This adds a
 * tiny cost, and "scale" keeps it smaller than any real difference: going round a
 * circle of changes can never add up to one point.
 */
function costs({ opens, returns }: Group) {
  const [m, n] = [returns.length, opens.length];
  const tiny = m * n;
  const scale = Math.min(m, n) * tiny + 1;
  const isExact = Number.isSafeInteger(2 * (Math.min(m, n) + 1) * (MOST_POINTS * scale + tiny));
  if (!isExact) return { pair: ({ points }: Pair) => MOST_POINTS - points, none: MOST_POINTS }; // thousands of lines: no wish about equal results
  return {
    pair: ({ points, from, to }: Pair) => (MOST_POINTS - points) * scale + tiny - from.order * to.order,
    none: MOST_POINTS * scale + tiny,
  };
}

function solve(group: Group, pairs: Pair[]): Part[] {
  const { opens, returns } = group;
  const cost = costs(group);
  const NONE = opens.length; // a challan that does not exist, with room for everything that stays unmatched
  const ways = returns.map((): { to: number; cost: number }[] => []);
  for (const pair of pairs) ways[pair.from.order]!.push({ to: pair.to.order, cost: cost.pair(pair) });
  for (const way of ways) way.push({ to: NONE, cost: cost.none });
  const room = opens.map((to) => to.pendingNow);
  /** What is placed so far: for each challan, how much of which return, and at which cost. */
  const placed = [...opens, null].map(() => new Map<number, { amount: bigint; cost: number }>());

  for (const source of returns) {
    let left = source.amount;
    while (left > 0n) {
      // The cheapest way from this return to every challan. Taking goods back from a challan gives their cost back.
      const toOpen = placed.map(() => ({ cost: Infinity, via: -1 }));
      const toReturn = returns.map(() => ({ cost: Infinity, via: -1 }));
      toReturn[source.order]!.cost = 0;
      const queue = [source.order];
      const waiting = new Set(queue);
      for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
        waiting.delete(from);
        for (const way of ways[from]!) {
          const reached = toReturn[from]!.cost + way.cost;
          if (reached >= toOpen[way.to]!.cost) continue;
          toOpen[way.to] = { cost: reached, via: from };
          for (const [other, there] of placed[way.to]!) {
            if (reached - there.cost >= toReturn[other]!.cost) continue;
            toReturn[other] = { cost: reached - there.cost, via: way.to };
            if (!waiting.has(other)) { waiting.add(other); queue.push(other); }
          }
        }
      }
      let end = NONE;
      for (const to of opens) if (room[to.order]! > 0n && toOpen[to.order]!.cost < toOpen[end]!.cost) end = to.order;

      // Back along that way: how much fits, and then move it.
      const steps: { to: number; from: number; next: number }[] = []; // "next" is the challan that "from" gives goods up at
      for (let to = end; ;) {
        const from = toOpen[to]!.via;
        const next = from === source.order ? -1 : toReturn[from]!.via;
        steps.push({ to, from, next });
        if (next < 0) break;
        to = next;
      }
      let amount = end === NONE || left < room[end]! ? left : room[end]!;
      for (const { from, next } of steps) if (next >= 0 && placed[next]!.get(from)!.amount < amount) amount = placed[next]!.get(from)!.amount;
      for (const { to, from, next } of steps) {
        const there = placed[to]!.get(from);
        placed[to]!.set(from, { amount: (there?.amount ?? 0n) + amount, cost: ways[from]!.find((way) => way.to === to)!.cost });
        if (next < 0) continue;
        const old = placed[next]!.get(from)!;
        if (old.amount === amount) placed[next]!.delete(from);
        else old.amount -= amount;
      }
      if (end !== NONE) room[end]! -= amount;
      left -= amount;
    }
  }
  return opens.flatMap((to) => [...placed[to.order]!].map(([from, { amount }]) => ({ from: returns[from]!, to, amount })));
}

export const minCostFlow: Matcher = {
  method: "MIN_COST_FLOW",
  match: (input, config) => finish("MIN_COST_FLOW", prepare(input), (group) => {
    const pairs = scorePairs(group, config);
    return {
      parts: solve(group, pairs),
      explain: (from, to) => pairs.find((pair) => pair.from === from && pair.to === to)!,
      whyLeft: (from, isFull) => whyLeft(group.opens, from, isFull),
    };
  }),
};

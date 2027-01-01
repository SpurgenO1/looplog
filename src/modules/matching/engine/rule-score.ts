// The best pair first: it gets as much as possible, then the next best, and so on.
// Each step looks only at one pair, so an early choice can spoil a later one.
import { finish, prepare, type Part } from "./prepare";
import { scorePairs, whyLeft } from "./score";
import type { Matcher } from "./types";

export const ruleScore: Matcher = {
  method: "RULE_SCORE",
  match: (input, config) => finish("RULE_SCORE", prepare(input), (group) => {
    const pairs = scorePairs(group, config);
    const room = group.opens.map((to) => to.pendingNow);
    const left = group.returns.map((from) => from.amount);
    const parts: Part[] = [];
    for (const { from, to } of [...pairs].sort((a, b) => b.points - a.points || a.from.order - b.from.order || a.to.order - b.to.order)) {
      const amount = left[from.order]! < room[to.order]! ? left[from.order]! : room[to.order]!;
      if (amount === 0n) continue;
      parts.push({ from, to, amount });
      room[to.order]! -= amount;
      left[from.order]! -= amount;
    }
    return { parts, explain: (from, to) => pairs.find((pair) => pair.from === from && pair.to === to)!, whyLeft: (from, isFull) => whyLeft(group.opens, from, isFull) };
  }),
};

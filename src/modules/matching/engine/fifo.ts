// Oldest challan first. It looks only at the item and the dates, as a storekeeper
// without any other clue would. Numbers and quantities on the paper are ignored.
import { finish, prepare, wasOut, type Part } from "./prepare";
import type { Matcher } from "./types";

export const fifo: Matcher = {
  method: "FIFO",
  match: (input) => finish("FIFO", prepare(input), ({ opens, returns, full }) => {
    const room = opens.map((to) => to.pendingNow);
    const parts: Part[] = [];
    for (const from of returns) {
      let left = from.amount;
      for (const to of opens) {
        const amount = left < room[to.order]! ? left : room[to.order]!;
        if (amount === 0n || !wasOut(to, from)) continue;
        parts.push({ from, to, amount });
        room[to.order]! -= amount;
        left -= amount;
      }
    }
    return {
      parts,
      explain: () => ({ points: null, reasons: [{ code: "OLDEST_OPEN" }] }),
      whyLeft: (from) => [{ code: [...opens, ...full].some((to) => wasOut(to, from)) ? "NOTHING_LEFT" : "NOTHING_OPEN" }],
    };
  }),
};

// How well a return fits a challan. The rule score and the minimum-cost flow both use
// these points, so a difference between them comes from the method, not from the points.
import { toText, wasOut, type Group, type Open, type Return } from "./prepare";
import type { MatchConfig, Reason } from "./types";

export const MOST_POINTS = 10_000;

/** A pair that may be matched. Without one, the method may not suggest it. */
export type Pair = { from: Return; to: Open; points: number; reasons: Reason[] };

const clean = (number: string) => number.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
const letters = (number: string) => clean(number).replace(/\d/g, "");
const digits = (number: string) => (number.match(/\d+/g) ?? []).map((group) => group.replace(/^0+(?=\d)/, ""));

/** "jw 26-27 / 7" is JW/26-27/0007. "7" or "27/7" is only a part of it, because last year may have had the same. */
export function readNumber(stated: string, real: string): "EXACT" | "PART" | null {
  if (clean(stated) === clean(real)) return "EXACT";
  const [wrote, has] = [digits(stated), digits(real)];
  if (wrote.length === 0 || wrote.length > has.length || wrote.join() !== has.slice(-wrote.length).join()) return null;
  const sameLetters = letters(stated) === letters(real);
  if (letters(stated) && !sameLetters) return null;
  return wrote.length === has.length ? "EXACT" : "PART";
}

const number = (from: Return) => (from.statedNumber && clean(from.statedNumber) ? from.statedNumber.trim() : null);

export function checkConfig(config: MatchConfig): void {
  const values = Object.values(config);
  if (!values.every((value) => Number.isInteger(value) && value >= 0)) throw new Error("points are whole numbers");
  const most = Math.max(config.numberExact, config.numberPart) + Math.max(config.quantityEquals, config.quantityFits) + config.oldest;
  if (most > MOST_POINTS) throw new Error("the points of one challan cannot be more than 10000");
}

/** Every pair that may be matched, for one item. */
export function scorePairs({ opens, returns }: Group, config: MatchConfig): Pair[] {
  checkConfig(config);
  // Goods and scrap of the same challan come back together, so their sum is compared with what is out.
  const bundle = (line: Return) => JSON.stringify([line.entryId, clean(line.statedNumber ?? "")]);
  const sums = new Map<string, bigint>();
  for (const line of returns) sums.set(bundle(line), (sums.get(bundle(line)) ?? 0n) + line.amount);

  return returns.flatMap((from) => {
    const stated = number(from);
    const readings = opens.map((to) => stated && readNumber(stated, to.challanNumber));
    const isNamed = readings.some(Boolean); // the number that they wrote is that of an open challan
    const together = sums.get(bundle(from))!;
    const possible = opens.filter((to) => wasOut(to, from));
    return possible.flatMap((to, i): Pair[] => {
      const reading = readings[to.order];
      const equals = together === to.pendingNow;
      if (isNamed && !reading && !equals) return []; // they wrote another challan, and nothing speaks for this one
      const quantity = { together: toText(together), pending: to.pending };
      const reasons: Reason[] = [
        stated
          ? { code: reading === "EXACT" ? "CHALLAN_NUMBER_EXACT" : reading === "PART" ? "CHALLAN_NUMBER_PART" : isNamed ? "CHALLAN_NUMBER_OTHER" : "CHALLAN_NUMBER_UNKNOWN", stated }
          : { code: "CHALLAN_NUMBER_MISSING" },
        { code: equals ? "QUANTITY_EQUALS_PENDING" : together < to.pendingNow ? "QUANTITY_FITS" : "QUANTITY_MORE_THAN_PENDING", ...quantity },
        i === 0 ? { code: "OLDEST_OPEN" } : { code: "AGE_PLACE", place: i + 1, of: possible.length },
      ];
      const points = (reading === "EXACT" ? config.numberExact : reading === "PART" ? config.numberPart : 0)
        + (equals ? config.quantityEquals : together < to.pendingNow ? config.quantityFits : 0)
        + Math.floor((config.oldest * (possible.length - i)) / possible.length);
      return [{ from, to, points: Math.max(1, points), reasons }]; // a possible challan is always better than none
    });
  });
}

/** Why goods are left over, after a method that uses the points. */
export function whyLeft(opens: Open[], from: Return, isFull: (to: Open) => boolean): Reason[] {
  const possible = opens.filter((to) => wasOut(to, from));
  const stated = number(from);
  const named = stated ? opens.filter((to) => readNumber(stated, to.challanNumber)) : [];
  if (stated && named.length > 0 && !named.some((to) => wasOut(to, from))) return [{ code: "NAMED_CHALLAN_LATER", stated }];
  if (possible.length === 0) return [{ code: "NOTHING_OPEN" }];
  if (stated && named.length > 0 && !possible.every(isFull)) return [{ code: "NAMED_CHALLAN_FULL", stated }];
  return [{ code: "NOTHING_LEFT" }];
}

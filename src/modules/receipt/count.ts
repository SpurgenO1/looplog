// How a return is turned into the unit of what was sent. The form uses this to show
// the result while typing, and the server checks the same before saving. The
// database works it out by itself, and its result is the one that is stored.
import Decimal from "decimal.js";
import type { ConversionMethod } from "@/generated/prisma/enums";
import { parseQuantity, QuantityError } from "@/lib/decimal";

export const OUTCOMES = ["GOOD", "SCRAP", "REJECTED", "PROCESS_LOSS", "SHORT"] as const;
export type Outcome = (typeof OUTCOMES)[number];
/** Nothing comes back, so these are counted as the item that was sent, in its own unit. */
export const isMissing = (outcome: string) => outcome === "PROCESS_LOSS" || outcome === "SHORT";

/** The newest version of a standard conversion: one unit of what comes back uses up "factor" of what was sent. */
export type Rule = { id: string; sourceItemId: string; receivedItemId: string; unitId: string; unit: string; decimals: number; factor: string };
export const findRule = (rules: Rule[], line: { sourceItemId: string; receivedItemId: string; unitId: string }) =>
  rules.find((rule) => rule.sourceItemId === line.sourceItemId && rule.receivedItemId === line.receivedItemId && rule.unitId === line.unitId);

const Exact = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
const LIMIT = new Exact("1e15");

export type Counted = { ok: true; method: ConversionMethod; quantity: string; equivalent: string };
export type CountProblem = { ok: false; error: "lineQuantityWrong" | "lineDecimals" | "weighedMissing" | "weighedWrong" | "tooLittle" };
const no = (error: CountProblem["error"]): CountProblem => ({ ok: false, error });

function read(typed: string, decimals: number, wrong: CountProblem["error"]): Decimal | CountProblem {
  try {
    return parseQuantity(typed, decimals);
  } catch (error) {
    if (!(error instanceof QuantityError)) throw error;
    return no(error.problem === "tooManyDecimals" ? "lineDecimals" : wrong);
  }
}

/** "weighed" is what someone measured this time. It is needed when there is no rule and the units differ. */
export function workOut({ quantity, decimals, weighed, rule, sameUnit, sourceDecimals }: {
  quantity: string; decimals: number; weighed: string; rule: { factor: string } | undefined; sameUnit: boolean; sourceDecimals: number;
}): Counted | CountProblem {
  const came = read(quantity, decimals, "lineQuantityWrong");
  if ("ok" in came) return came;
  if (!rule && sameUnit) return { ok: true, method: "SAME_UNIT", quantity: came.toFixed(), equivalent: came.toFixed() };
  if (weighed) {
    const used = read(weighed, sourceDecimals, "weighedWrong");
    if ("ok" in used) return used;
    const factor = new Exact(used).div(came).toDecimalPlaces(9); // stored with 9 decimal places
    return factor.gt(0) && factor.lt("1e9") ? { ok: true, method: "WEIGHED", quantity: came.toFixed(), equivalent: used.toFixed() } : no("weighedWrong");
  }
  if (!rule) return no("weighedMissing");
  const used = new Exact(came).times(rule.factor).toDecimalPlaces(sourceDecimals);
  if (used.gte(LIMIT)) return no("lineQuantityWrong");
  return used.gt(0) ? { ok: true, method: "STANDARD", quantity: came.toFixed(), equivalent: used.toFixed() } : no("tooLittle");
}

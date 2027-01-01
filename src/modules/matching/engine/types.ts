// What the matching engine takes and gives. Pure data: no database, no Next.js.
// Quantities are text with at most 3 decimal places, in the unit of the goods that were sent.

export const METHODS = ["FIFO", "RULE_SCORE", "MIN_COST_FLOW"] as const;
export type Method = (typeof METHODS)[number];

/** One line of an issued challan that still has goods out. */
export type OpenLine = {
  id: string; itemId: string; challanNumber: string; lineNo: number;
  /** YYYY-MM-DD */
  challanDate: string;
  pending: string;
};

/** One line of an inward entry that is not matched, or not fully. */
export type ReturnLine = {
  id: string; entryId: string; lineNo: number;
  /** The item that was sent, also when something else came back. */
  itemId: string;
  /** YYYY-MM-DD */
  receivedDate: string;
  /** As the job worker wrote it; null when they wrote nothing. */
  statedNumber: string | null;
  /** What is not matched yet. */
  quantity: string;
};

/** A challan line that went out, and has no more goods out. Nothing is matched to it, but the job worker may still write its number. */
export type FullLine = { itemId: string; challanNumber: string; /** YYYY-MM-DD */ challanDate: string };

/** Everything that is open between the company and one job worker. "full" needs only what "usefulFull" keeps. */
export type MatchInput = { open: OpenLine[]; returns: ReturnLine[]; full?: FullLine[] };

/** How much each clue counts, in points. 10000 points are a score of 1. */
export type MatchConfig = {
  /** The challan number that they wrote is this one. */
  numberExact: number;
  /** They wrote only a part of it, such as "7" for JW/26-27/0007. */
  numberPart: number;
  /** What came back together is exactly what is still out. */
  quantityEquals: number;
  /** It is less than what is still out. */
  quantityFits: number;
  /** For the oldest challan. Newer ones get less, in equal steps. */
  oldest: number;
};
export const DEFAULT_CONFIG: MatchConfig = { numberExact: 5000, numberPart: 3000, quantityEquals: 3000, quantityFits: 1500, oldest: 2000 };

/** Why a challan is suggested, or why goods are left over. The screens put these codes into words. */
export type Reason =
  | { code: "CHALLAN_NUMBER_EXACT" | "CHALLAN_NUMBER_PART"; stated: string }
  /** They wrote the number of another challan of ours. Suggested only because the quantity is exact. */
  | { code: "CHALLAN_NUMBER_OTHER"; stated: string }
  /** No challan of this item has the number that they wrote. */
  | { code: "CHALLAN_NUMBER_UNKNOWN"; stated: string }
  | { code: "CHALLAN_NUMBER_MISSING" }
  /** "together" is all that came back in the same entry for the same item and number. */
  | { code: "QUANTITY_EQUALS_PENDING" | "QUANTITY_FITS" | "QUANTITY_MORE_THAN_PENDING"; together: string; pending: string }
  /** Of those that still have goods out. */
  | { code: "OLDEST_OPEN" }
  /** 2 is the second oldest. */
  | { code: "AGE_PLACE"; place: number; of: number }
  // For goods that are left over:
  /** None of this item was out on the day when it came back. */
  | { code: "NOTHING_OPEN" }
  /** Everything that was out on that day is used up, here or by other returns. */
  | { code: "NOTHING_LEFT" }
  /** The challan whose number they wrote has no more goods out, and the quantity points to no other. */
  | { code: "NAMED_CHALLAN_FULL"; stated: string }
  /** The challan whose number they wrote was made after the goods came back. */
  | { code: "NAMED_CHALLAN_LATER"; stated: string };

export type Suggestion = {
  returnId: string;
  /** Null: leave it open until a person has looked at it. */
  openId: string | null;
  quantity: string;
  /** From "0.0000" to "1.0000". Null for FIFO, which has no score, and for goods that are left over. */
  score: string | null;
  reasons: Reason[];
};
/** In the order of the returns. For each return the best score first, then the oldest challan, and last what is left over. */
export type MatchResult = { method: Method; suggestions: Suggestion[] };

export interface Matcher {
  method: Method;
  /** The same input always gives the same result, in whatever order its lines are given. */
  match(input: MatchInput, config: MatchConfig): MatchResult;
}

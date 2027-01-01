// Reads the input, and writes the result. All three methods share this.
import type { FullLine, MatchInput, MatchResult, Method, OpenLine, Reason, ReturnLine, Suggestion } from "./types";

/** "96.5" is 96500n. Whole thousandths, so nothing is ever rounded. */
export function toThousandths(text: string): bigint {
  const found = /^(\d+)(?:\.(\d{1,3}))?$/.exec(text);
  if (!found) throw new Error(`not a quantity: ${text}`);
  return BigInt(found[1]!) * 1000n + BigInt((found[2] ?? "").padEnd(3, "0"));
}
export const toText = (thousandths: bigint): string => {
  const rest = String(thousandths % 1000n).padStart(3, "0").replace(/0+$/, "");
  return `${thousandths / 1000n}${rest && `.${rest}`}`;
};

/** "order" is the place from the oldest, among lines of the same item. */
export type Open = OpenLine & { order: number; pendingNow: bigint };
export type Return = ReturnLine & { order: number; amount: bigint };
/** Goods of one item. Different items never meet, so each is solved alone. */
export type Group = { opens: Open[]; returns: Return[]; full: FullLine[] };
export type Part = { from: Return; to: Open; amount: bigint };

const numbers = new Intl.Collator("en", { numeric: true }); // JW/9 comes before JW/10
const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const byAge = (a: OpenLine, b: OpenLine) =>
  compare(a.challanDate, b.challanDate) || numbers.compare(a.challanNumber, b.challanNumber) || compare(a.lineNo, b.lineNo) || compare(a.id, b.id);
const byArrival = (a: ReturnLine, b: ReturnLine) =>
  compare(a.receivedDate, b.receivedDate) || compare(a.entryId, b.entryId) || compare(a.lineNo, b.lineNo) || compare(a.id, b.id);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function check(lines: { id: string }[], days: string[], amounts: bigint[]) {
  if (new Set(lines.map((line) => line.id)).size !== lines.length) throw new Error("the same line is there twice");
  if (!days.every((day) => DAY.test(day))) throw new Error("a day must be YYYY-MM-DD");
  if (amounts.some((amount) => amount <= 0n)) throw new Error("a line without goods does not belong here");
}

/** Oldest first, so the order in which the lines were given never matters. */
export function prepare({ open, returns, full = [] }: MatchInput): Group[] {
  const groups = new Map<string, Group>();
  const group = (itemId: string) => {
    const found = groups.get(itemId) ?? { opens: [], returns: [], full: full.filter((line) => line.itemId === itemId) };
    groups.set(itemId, found);
    return found;
  };
  for (const line of [...open].sort(byAge)) {
    const { opens } = group(line.itemId);
    opens.push({ ...line, order: opens.length, pendingNow: toThousandths(line.pending) });
  }
  for (const line of [...returns].sort(byArrival)) {
    const { returns: rows } = group(line.itemId);
    rows.push({ ...line, order: rows.length, amount: toThousandths(line.quantity) });
  }
  const all = [...groups.values()];
  check(open, [...open, ...full].map((line) => line.challanDate), all.flatMap((one) => one.opens.map((line) => line.pendingNow)));
  check(returns, returns.map((line) => line.receivedDate), all.flatMap((one) => one.returns.map((line) => line.amount)));
  return all;
}

/** Goods cannot come back from a challan that was made later. */
export const wasOut = (to: { challanDate: string }, from: { receivedDate: string }) => to.challanDate <= from.receivedDate;

type Words = { points: number | null; reasons: Reason[] };
/** Puts the parts of each item together, and adds what is left over, so that every quantity is accounted for. */
export function finish(method: Method, groups: Group[], solve: (group: Group) => { parts: Part[]; explain: (from: Return, to: Open) => Words; whyLeft: (from: Return, full: (to: Open) => boolean) => Reason[] }): MatchResult {
  const rows: { from: Return; suggestions: Suggestion[] }[] = [];
  for (const group of groups) {
    const { parts, explain, whyLeft } = solve(group);
    const total = (some: Part[]) => some.reduce((sum, part) => sum + part.amount, 0n);
    const isFull = (to: Open) => total(parts.filter((part) => part.to === to)) === to.pendingNow;
    for (const from of group.returns) {
      const own = parts.filter((part) => part.from === from).map((part) => ({ ...part, ...explain(from, part.to) }));
      own.sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.to.order - b.to.order);
      const suggestions = own.map(({ to, amount, points, reasons }): Suggestion => ({
        returnId: from.id, openId: to.id, quantity: toText(amount), score: points === null ? null : `${Math.floor(points / 10000)}.${String(points % 10000).padStart(4, "0")}`, reasons,
      }));
      const left = from.amount - total(own);
      if (left > 0n) suggestions.push({ returnId: from.id, openId: null, quantity: toText(left), score: null, reasons: whyLeft(from, isFull) });
      rows.push({ from, suggestions });
    }
  }
  rows.sort((a, b) => byArrival(a.from, b.from));
  return { method, suggestions: rows.flatMap((row) => row.suggestions) };
}

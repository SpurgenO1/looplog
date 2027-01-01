// Goods that come back. An entry is saved whole and never edited: a wrong line is
// taken back in the ledger with a reason, and a new line takes its place.
import { randomUUID } from "node:crypto";
import { readDay, today, writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken, wasStopped } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { id as readId, isId, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { lockJobWorker, NothingToTakeBack, receive, takeBack } from "@/modules/ledger";
import { currentRules } from "./choices";
import { findRule, isMissing, OUTCOMES, workOut, type Outcome } from "./count";

export type Refusal = { ok: false; error: NonNullable<NonNullable<FormState>["error"]>; line?: number };
const no = (error: Refusal["error"], line?: number): Refusal => ({ ok: false, error, ...(line && { line }) });
type Result = { ok: true } | Refusal;

export const MOST_LINES = 50;

export type LineInput = {
  /** Its place on the screen, for the message when something is wrong. 0 when there is only one. */
  n: number;
  sourceItemId: string; outcome: Outcome;
  /** Null when it is the item that was sent, in its own unit. */
  back: { itemId: string; unitId: string } | null;
  quantity: string;
  /** What was measured this time, in the unit of what was sent; "" when it was not. */
  weighed: string;
  /** The rule on the screen; "" when there was none. Nobody saves with a rule that they did not see. */
  rule: string;
  /** Exactly as the job worker wrote it. */
  statedChallanNumber: string | null;
  /** Only for scrap: it stays with the job worker. */
  kept: boolean; agreedValue: string | null; note: string | null;
};
export type EntryInput = { jobWorkerId: string; receivedDate: Date; workerDocNumber: string | null; notes: string | null; lines: LineInput[] };

/** One line of the form. Its fields end with the name of the row, because not every row has every field. */
export function readLine(form: FormData, row: string, n = 0): LineInput | Refusal {
  const typed = (name: string, longest = 40) => text(form, `${name}.${row}`, longest);
  const sourceItemId = typed("source");
  if (!isId(sourceItemId)) return no("lineItemMissing", n);
  const outcome = OUTCOMES.find((name) => name === typed("outcome"));
  if (!outcome) return no("outcomeMissing", n);
  const [itemId = "", unitId = ""] = isMissing(outcome) ? [] : typed("back", 80).split(":");
  if (itemId && !(isId(itemId) && isId(unitId))) return no("lineItemMissing", n);
  const kept = outcome === "SCRAP" && typed("place") === "KEPT";
  return {
    n, sourceItemId, outcome, back: itemId ? { itemId, unitId } : null, quantity: typed("quantity"), weighed: isMissing(outcome) ? "" : typed("weighed"),
    rule: isMissing(outcome) ? "" : typed("rule"), statedChallanNumber: typed("challan") || null,
    kept, agreedValue: (kept && typed("value")) || null, note: (kept && typed("note", 300)) || null,
  };
}

export function readEntryForm(form: FormData): { ok: true; input: EntryInput } | Refusal {
  const jobWorkerId = readId(form, "jobWorkerId");
  if (!jobWorkerId) return no("jobWorkerMissing");
  const receivedDate = readDay(text(form, "receivedDate", 10));
  if (!receivedDate) return no("dateWrong");
  if (writeDay(receivedDate) > today()) return no("receivedFuture");
  const rows = form.getAll("row").slice(0, MOST_LINES + 1).map(String);
  if (rows.length > MOST_LINES) return no("entryTooLong");
  const lines: LineInput[] = [];
  for (const [i, row] of rows.entries()) {
    if (!text(form, `outcome.${row}`) && !text(form, `quantity.${row}`)) continue; // a row that was not used
    const line = readLine(form, row, i + 1);
    if ("ok" in line) return line;
    lines.push(line);
  }
  if (lines.length === 0) return no("linesMissing");
  return { ok: true, input: { jobWorkerId, receivedDate, lines, workerDocNumber: text(form, "workerDocNumber", 40) || null, notes: text(form, "notes", 300) || null } };
}

const isAmount = (typed: string) => {
  try {
    return Boolean(parseQuantity(typed, 2));
  } catch (error) {
    if (error instanceof QuantityError) return false;
    throw error;
  }
};

/** What the activity log keeps of a line. The screen puts the outcome into words, in either language. */
export type LineWords = { outcome: Outcome; kept: boolean; quantity: string; item: string };

async function prepare(tx: Tx, lines: LineInput[]) {
  const ids = lines.flatMap((line) => [line.sourceItemId, line.back?.itemId ?? line.sourceItemId]);
  const items = await tx.item.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, unitId: true, unit: { select: { code: true, decimals: true } } } });
  const rules = await currentRules(tx, lines.map((line) => line.sourceItemId));
  const ready = [];
  for (const line of lines) {
    const source = items.find((item) => item.id === line.sourceItemId);
    const back = line.back ? items.find((item) => item.id === line.back!.itemId) : source;
    if (!source || !back) return no("lineItemMissing", line.n);
    const unitId = line.back?.unitId ?? source.unitId;
    const rule = findRule(rules, { sourceItemId: source.id, receivedItemId: back.id, unitId });
    if (!rule && unitId !== back.unitId) return no("lineItemMissing", line.n); // another unit needs a rule
    if ((rule?.id ?? "") !== line.rule) return no("ruleChanged", line.n);
    const unit = rule ? { code: rule.unit, decimals: rule.decimals } : back.unit;
    const counted = workOut({
      quantity: line.quantity, decimals: unit.decimals, weighed: line.weighed, rule, sameUnit: unitId === source.unitId, sourceDecimals: source.unit.decimals,
    });
    if (!counted.ok) return no(counted.error, line.n);
    if (line.agreedValue && !isAmount(line.agreedValue)) return no("agreedValueWrong", line.n);
    ready.push({
      data: {
        outcome: line.outcome, statedChallanNumber: line.statedChallanNumber, receivedItemId: back.id, quantity: counted.quantity, receivedUnitId: unitId, sourceItemId: source.id,
        conversionMethod: counted.method, conversionId: counted.method === "STANDARD" ? rule!.id : null,
        // Only a measured quantity is sent. The database works out the others.
        ...(counted.method === "WEIGHED" && { equivalentQuantity: counted.equivalent }),
        keptByWorker: line.kept, agreedValue: line.agreedValue, note: line.note,
      },
      equivalent: counted.equivalent,
      words: { outcome: line.outcome, kept: line.kept, quantity: `${counted.quantity} ${unit.code}`, item: back.name } satisfies LineWords,
    });
  }
  return { ok: true as const, lines: ready };
}
type Ready = Extract<Awaited<ReturnType<typeof prepare>>, { ok: true }>["lines"][number];

type Stored = {
  outcome: Outcome; statedChallanNumber: string | null; receivedItemId: string; receivedUnitId: string; sourceItemId: string; keptByWorker: boolean; note: string | null; conversionMethod: string;
} & Record<"quantity" | "equivalentQuantity", { toFixed(): string }> & { agreedValue: { toFixed(places: number): string } | null };
const isSame = (old: Stored, { data, equivalent }: Ready) =>
  (["outcome", "statedChallanNumber", "receivedItemId", "receivedUnitId", "sourceItemId", "keptByWorker", "note", "conversionMethod"] as const).every((field) => old[field] === data[field])
  && old.quantity.toFixed() === data.quantity && old.equivalentQuantity.toFixed() === equivalent
  && (old.agreedValue?.toFixed(2) ?? null) === (data.agreedValue && parseQuantity(data.agreedValue, 2).toFixed(2));

/** The lines and their stock movements. In the same order for everyone, so that two entries at the same moment seldom block each other. */
async function post(tx: Tx, me: Acting, receiptId: string, lines: (Ready & { lineNo: number; replacesLineId?: string })[]): Promise<void> {
  const rows = lines.map(({ data, lineNo, replacesLineId }) => ({ ...data, id: randomUUID(), companyId: me.companyId, receiptId, lineNo, replacesLineId }));
  await tx.receiptLine.createMany({ data: rows });
  for (const row of rows.sort((a, b) => (a.receivedItemId + a.outcome).localeCompare(b.receivedItemId + b.outcome))) await receive(tx, me, row);
}

/** Someone else changed a rule or the same line in this very moment, so nothing was saved. */
function refused(error: unknown): Refusal {
  if (brokeRule(error, "not the current standard") || brokeRule(error, "needs a conversion")) return no("ruleChanged");
  if (error instanceof NothingToTakeBack || brokeRule(error, "take back the old line first") || isTaken(error) || wasStopped(error)) return no("tryAgain");
  throw error;
}

/** The form carries a request id, so pressing Save twice saves one entry. */
export async function saveEntry(me: Acting, requestId: string, input: EntryInput): Promise<{ ok: true; id: string } | Refusal> {
  const save = () => inCompany(me.actor, async (tx): Promise<{ ok: true; id: string } | Refusal> => {
    const { lines, ...head } = input;
    const firm = await tx.jobWorker.findUnique({ where: { id: head.jobWorkerId }, select: { name: true } });
    if (!firm) return no("jobWorkerMissing");
    const ready = await prepare(tx, lines);
    const saved = await tx.receipt.findFirst({ where: { clientRequestId: requestId }, include: { lines: { where: { replacesLineId: null }, orderBy: { lineNo: "asc" } } } });
    if (saved) { // pressed twice, or changed after going back to the form
      const same = ready.ok && saved.jobWorkerId === head.jobWorkerId && writeDay(saved.receivedDate) === writeDay(head.receivedDate)
        && saved.workerDocNumber === head.workerDocNumber && saved.notes === head.notes
        && saved.lines.length === ready.lines.length && saved.lines.every((line, i) => isSame(line, ready.lines[i]!));
      return same ? { ok: true, id: saved.id } : no("entrySaved");
    }
    if (!ready.ok) return ready;
    const { id } = await tx.receipt.create({ data: { ...head, companyId: me.companyId, clientRequestId: requestId, createdBy: me.membershipId }, select: { id: true } });
    await post(tx, me, id, ready.lines.map((line, i) => ({ ...line, lineNo: i + 1 })));
    await log(tx, me, { action: "receipt.create", entityType: "receipt", entityId: id, after: { name: firm.name, lines: ready.lines.map((line) => line.words) } });
    return { ok: true, id };
  });
  try {
    return await save();
  } catch (error) {
    if (isTaken(error)) return save().catch(refused); // pressed twice at the same moment: the first one has saved it
    return refused(error);
  }
}

const isNone = (quantity: string) => /^0+(\.0+)?$/.test(quantity);

/** Takes back a line, with its matches, and puts the right one in its place. 0 means that it did not come at all. */
export async function correctLine(me: Acting, lineId: string, input: LineInput, reason: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const at = await tx.receiptLine.findUnique({ where: { id: lineId }, select: { receipt: { select: { jobWorkerId: true } } } });
      if (!at) return no("notFound");
      await lockJobWorker(tx, at.receipt.jobWorkerId); // nobody matches this line while it is taken back
      const old = await tx.receiptLine.findUnique({
        where: { id: lineId },
        include: {
          balance: { select: { equivalent: true } }, receivedItem: { select: { name: true } }, receivedUnit: { select: { code: true } },
          receipt: { select: { id: true, jobWorker: { select: { name: true } }, _count: { select: { lines: true } } } },
        },
      });
      if (!old?.balance) return no("notFound");
      if (old.balance.equivalent.isZero()) return no("tryAgain"); // someone corrected it already
      const none = isNone(input.quantity);
      const ready = none ? null : await prepare(tx, [input]);
      if (ready && !ready.ok) return ready;
      const line = ready?.lines[0];
      if (line && isSame(old, line)) return no("nothingToCorrect");
      if (!reason) return no("reasonMissing");
      await takeBack(tx, me, old.id, reason);
      if (line) await post(tx, me, old.receipt.id, [{ ...line, lineNo: old.receipt._count.lines + 1, replacesLineId: old.id }]);
      await log(tx, me, {
        action: "receipt.correct", entityType: "receipt", entityId: old.receipt.id,
        before: { line: { outcome: old.outcome, kept: old.keptByWorker, quantity: `${old.quantity.toFixed()} ${old.receivedUnit.code}`, item: old.receivedItem.name } satisfies LineWords },
        after: { name: old.receipt.jobWorker.name, reason, line: line?.words ?? null },
      });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

/** Takes back every line, for an entry that should not be there, such as one for the wrong job worker. */
export async function cancelEntry(me: Acting, id: string, reason: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const at = await tx.receipt.findUnique({ where: { id }, select: { jobWorkerId: true } });
      if (!at) return no("notFound");
      await lockJobWorker(tx, at.jobWorkerId);
      const entry = await tx.receipt.findUnique({
        where: { id }, select: { jobWorker: { select: { name: true } }, lines: { where: { balance: { equivalent: { gt: 0 } } }, orderBy: [{ receivedItemId: "asc" }, { outcome: "asc" }], select: { id: true } } },
      });
      if (!entry) return no("notFound");
      if (entry.lines.length === 0) return { ok: true }; // pressed twice
      if (!reason) return no("reasonMissing");
      for (const line of entry.lines) await takeBack(tx, me, line.id, reason);
      await log(tx, me, { action: "receipt.cancel", entityType: "receipt", entityId: id, after: { name: entry.jobWorker.name, reason } });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

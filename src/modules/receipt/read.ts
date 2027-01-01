import type { ConversionMethod, Outcome } from "@/generated/prisma/enums";
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import { containing, PAGE_SIZE } from "@/modules/masters/shared";

type Names = { name: string; nameTa: string | null };
export type EntryLine = Names & {
  id: string; outcome: Outcome;
  /** What came back. */
  itemId: string; unitId: string; unit: string; quantity: string;
  /** What it used up of the goods that were sent. */
  source: Names & { id: string; unitId: string; unit: string }; equivalent: string; method: ConversionMethod; factor: string;
  statedChallanNumber: string | null;
  kept: boolean; agreedValue: string | null; note: string | null;
  /** How much of "equivalent" is matched to challans. */
  matched: string;
  /** False after it was taken back by a correction. */
  standing: boolean;
  /** Why it was taken back. Only staff and the accountant see it. */
  takenBack: { reason: string; at: Date } | null;
};
export type EntryView = {
  id: string; jobWorkerId: string; jobWorker: string; receivedDate: Date; workerDocNumber: string | null; notes: string | null; at: Date;
  /** Empty for a job worker: they do not see our staff. */
  by: string | null;
  /** In the order of the entry. A corrected line stands where the old one was. */
  lines: EntryLine[]; photos: { id: string }[];
  /** Every line was taken back. */
  cancelled: boolean;
};

const ITEM = { select: { id: true, name: true, nameTa: true, unitId: true, unit: { select: { code: true } } } } as const;
const LINES = { orderBy: { lineNo: "asc" }, include: { receivedItem: ITEM, sourceItem: ITEM, receivedUnit: { select: { code: true } }, balance: true } } as const;

/** In the order of the entry. A corrected line stands where the old one was. */
function inOrder<T extends { id: string; lineNo: number; replacesLineId: string | null }>(lines: T[]): T[] {
  const place = (line: T): number => {
    const old = lines.find((other) => other.id === line.replacesLineId);
    return old ? place(old) : line.lineNo;
  };
  return [...lines].sort((a, b) => place(a) - place(b) || a.lineNo - b.lineNo);
}

/** Null when it does not exist, or when this person may not see it. The database decides. */
export async function findEntry(tx: Tx, id: string): Promise<EntryView | null> {
  const found = await tx.receipt.findUnique({
    where: { id }, include: { jobWorker: { select: { name: true } }, lines: LINES, attachments: { orderBy: { createdAt: "asc" }, select: { id: true } } },
  });
  if (!found) return null;
  const person = await tx.membership.findUnique({ where: { id: found.createdBy }, select: { user: { select: { name: true } } } });
  const reversals = await tx.stockMovement.findMany({
    where: { receiptLineId: { in: found.lines.map((line) => line.id) }, reversesId: { not: null } }, select: { receiptLineId: true, reason: true, createdAt: true },
  });
  const lines = inOrder(found.lines).map((line): EntryLine => {
    const reversal = reversals.find((row) => row.receiptLineId === line.id);
    const { id: sourceId, name, nameTa, unitId, unit } = line.sourceItem;
    return {
      id: line.id, outcome: line.outcome, itemId: line.receivedItemId, name: line.receivedItem.name, nameTa: line.receivedItem.nameTa,
      unitId: line.receivedUnitId, unit: line.receivedUnit.code, quantity: line.quantity.toFixed(),
      source: { id: sourceId, name, nameTa, unitId, unit: unit.code }, equivalent: line.equivalentQuantity.toFixed(), method: line.conversionMethod, factor: line.conversionFactor.toFixed(),
      statedChallanNumber: line.statedChallanNumber, kept: line.keptByWorker, agreedValue: line.agreedValue && line.agreedValue.toFixed(2), note: line.note,
      matched: line.balance?.matched.toFixed() ?? "0", standing: Number(line.balance?.equivalent ?? 0) > 0,
      takenBack: reversal ? { reason: reversal.reason ?? "", at: reversal.createdAt } : null,
    };
  });
  return {
    id: found.id, jobWorkerId: found.jobWorkerId, jobWorker: found.jobWorker.name, receivedDate: found.receivedDate, workerDocNumber: found.workerDocNumber, notes: found.notes,
    at: found.createdAt, by: person?.user.name ?? null, lines, photos: found.attachments, cancelled: lines.every((line) => !line.standing),
  };
}
export const readEntry = (me: Acting, id: string) => inCompany(me.actor, (tx) => findEntry(tx, id));

export type EntryRow = {
  id: string; jobWorker: string; receivedDate: Date; workerDocNumber: string | null; cancelled: boolean;
  lines: (Names & { unit: string; quantity: string; outcome: Outcome; kept: boolean })[];
};

/** Newest first. One extra row is read to know if there are more. */
export async function listEntries(me: Acting, search: string, page: number): Promise<{ rows: EntryRow[]; more: boolean }> {
  const has = containing(search);
  const item = { OR: [{ name: has }, { nameTa: has }, { code: has }] };
  const found = await inCompany(me.actor, (tx) =>
    tx.receipt.findMany({
      where: search
        ? { OR: [{ workerDocNumber: has }, { jobWorker: { name: has } }, { lines: { some: { OR: [{ statedChallanNumber: has }, { receivedItem: item }, { sourceItem: item }] } } }] }
        : {},
      include: { jobWorker: { select: { name: true } }, lines: LINES },
      orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    }),
  );
  const rows = found.slice(0, PAGE_SIZE).map((row): EntryRow => {
    const lines = inOrder(row.lines);
    const standing = lines.filter((line) => Number(line.balance?.equivalent ?? 0) > 0);
    return {
      id: row.id, jobWorker: row.jobWorker.name, receivedDate: row.receivedDate, workerDocNumber: row.workerDocNumber, cancelled: standing.length === 0,
      lines: (standing.length ? standing : lines).map((line) => ({
        name: line.receivedItem.name, nameTa: line.receivedItem.nameTa, unit: line.receivedUnit.code, quantity: line.quantity.toFixed(), outcome: line.outcome, kept: line.keptByWorker,
      })),
    };
  });
  return { rows, more: found.length > PAGE_SIZE };
}

// Returned goods that wait for a person, and what the engine suggests for them.
// Reading only: opening a screen saves nothing.
import { createHash } from "node:crypto";
import type { Outcome } from "@/generated/prisma/enums";
import { writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import { DEFAULT_CONFIG, ENGINE_VERSION, match, usefulFull, type MatchInput, type Method, type Suggestion } from "./engine";

type Names = { name: string; nameTa: string | null };

export type WaitingWorker = { id: string; name: string; entries: number; since: Date };
/** Job workers with goods to match. The one whose goods wait longest comes first. */
export const listWaiting = (me: Acting) => inCompany(me.actor, (tx) => tx.$queryRaw<WaitingWorker[]>`
  SELECT j.id, j.name, count(DISTINCT o.receipt_id)::int AS entries, min(o.received_date) AS since
    FROM open_return o JOIN job_worker j ON j.id = o.job_worker_id WHERE NOT o.kept
   GROUP BY j.id, j.name ORDER BY since, j.name`);

export const countWaiting = async (me: Acting): Promise<number> => {
  const [row] = await inCompany(me.actor, (tx) => tx.$queryRaw<{ count: number }[]>`SELECT count(DISTINCT receipt_id)::int AS count FROM open_return WHERE NOT kept`);
  return row!.count;
};

/** A challan line that still has goods out. */
export type OpenChallan = Names & { id: string; challanId: string; number: string; date: Date; pending: string };
export type WaitingLine = Names & {
  id: string; outcome: Outcome; kept: boolean; statedNumber: string | null;
  /** What came back. */
  quantity: string; unit: string;
  /** What was sent for it. The quantities below are in its unit. */
  source: Names & { id: string; unit: string; decimals: number };
  equivalent: string;
  /** What is not matched yet. */
  left: string;
  suggestions: Suggestion[];
  /** Every open challan of the same goods, oldest first. The name is the work that was done. */
  open: OpenChallan[];
};
export type WaitingEntry = {
  id: string; receivedDate: Date; workerDocNumber: string | null; lines: WaitingLine[];
  /** Changes when anything changes that the person saw for this entry. */
  seen: string;
};
export type Work = { worker: { id: string; name: string }; method: Method; input: MatchInput; entries: WaitingEntry[] };

const ITEM = { select: { id: true, name: true, nameTa: true, unit: { select: { code: true, decimals: true } } } } as const;

/** Everything of one job worker that waits, oldest entry first. Null when there is no such job worker. */
export async function findWork(tx: Tx, me: Acting, jobWorkerId: string): Promise<Work | null> {
  const worker = await tx.jobWorker.findUnique({ where: { id: jobWorkerId }, select: { id: true, name: true } });
  if (!worker) return null;
  const { suggestionMethod: method } = await tx.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { suggestionMethod: true } });
  const waiting = await tx.$queryRaw<{ id: string; quantity: string }[]>`
    SELECT receipt_line_id AS id, trim_scale(quantity)::text AS quantity FROM open_return WHERE job_worker_id = ${jobWorkerId}::uuid AND NOT kept`;
  const left = new Map(waiting.map((row) => [row.id, row.quantity]));
  const lines = await tx.receiptLine.findMany({
    where: { id: { in: [...left.keys()] } }, orderBy: [{ receipt: { receivedDate: "asc" } }, { receipt: { createdAt: "asc" } }, { receiptId: "asc" }, { lineNo: "asc" }],
    include: { receivedItem: ITEM, sourceItem: ITEM, receivedUnit: { select: { code: true } }, receipt: { select: { receivedDate: true, workerDocNumber: true } } },
  });
  const challans = await tx.challanLine.findMany({
    where: { itemId: { in: lines.map((line) => line.sourceItemId) }, balance: { pending: { gt: 0 } }, challan: { jobWorkerId, status: "ISSUED" } },
    orderBy: [{ challan: { challanDate: "asc" } }, { challan: { createdAt: "asc" } }, { lineNo: "asc" }],
    include: { balance: { select: { pending: true } }, challan: { select: { number: true, challanDate: true } } },
  });
  const open = challans.map((line) => ({
    id: line.id, itemId: line.itemId, challanId: line.challanId, number: line.challan.number!, lineNo: line.lineNo, date: line.challan.challanDate,
    pending: line.balance!.pending.toFixed(), name: line.processName, nameTa: line.processNameTa,
  }));
  const full = await tx.challanLine.findMany({
    where: { itemId: { in: lines.map((line) => line.sourceItemId) }, balance: { pending: 0, sent: { gt: 0 } }, challan: { jobWorkerId, status: "ISSUED" } },
    orderBy: [{ challan: { challanDate: "asc" } }, { challan: { createdAt: "asc" } }, { lineNo: "asc" }], select: { itemId: true, challan: { select: { number: true, challanDate: true } } },
  });
  const returns = lines.map((line) => ({
    id: line.id, entryId: line.receiptId, lineNo: line.lineNo, itemId: line.sourceItemId, receivedDate: writeDay(line.receipt.receivedDate),
    statedNumber: line.statedChallanNumber, quantity: left.get(line.id)!,
  }));
  const input: MatchInput = {
    open: open.map(({ id, itemId, number, lineNo, date, pending }) => ({ id, itemId, challanNumber: number, lineNo, challanDate: writeDay(date), pending })),
    returns,
    full: usefulFull(full.map(({ itemId, challan }) => ({ itemId, challanNumber: challan.number!, challanDate: writeDay(challan.challanDate) })), returns),
  };
  const { suggestions } = match(method, input);

  const entries = new Map<string, WaitingEntry>();
  for (const line of lines) {
    const { unit, ...source } = line.sourceItem;
    const entry = entries.get(line.receiptId) ?? { id: line.receiptId, receivedDate: line.receipt.receivedDate, workerDocNumber: line.receipt.workerDocNumber, lines: [], seen: "" };
    entries.set(line.receiptId, entry);
    entry.lines.push({
      id: line.id, outcome: line.outcome, kept: line.keptByWorker, statedNumber: line.statedChallanNumber,
      name: line.receivedItem.name, nameTa: line.receivedItem.nameTa, quantity: line.quantity.toFixed(), unit: line.receivedUnit.code,
      source: { ...source, unit: unit.code, decimals: unit.decimals }, equivalent: line.equivalentQuantity.toFixed(), left: left.get(line.id)!,
      suggestions: suggestions.filter((one) => one.returnId === line.id),
      open: open.filter((one) => one.itemId === line.sourceItemId),
    });
  }
  for (const entry of entries.values()) {
    const items = entry.lines.map((line) => line.source.id);
    const shown = [
      ENGINE_VERSION, DEFAULT_CONFIG, method, input.returns.filter((line) => line.entryId === entry.id), input.open.filter((line) => items.includes(line.itemId)),
      entry.lines.map((line) => line.suggestions),
    ];
    entry.seen = createHash("sha256").update(JSON.stringify(shown)).digest("base64url");
  }
  return { worker, method, input, entries: [...entries.values()] };
}
export const readWork = (me: Acting, jobWorkerId: string) => inCompany(me.actor, (tx) => findWork(tx, me, jobWorkerId));

export type Match = { challanId: string; number: string; date: Date; quantity: string };
export type Unmatched = { quantity: string; /** Why it stays without a challan; null while it waits for a person. */ keptBecause: string | null };

/** For the screen of one inward entry: where each line went. */
export async function matchesOfEntry(tx: Tx, receiptId: string): Promise<{ matches: Map<string, Match[]>; unmatched: Map<string, Unmatched> }> {
  const found = await tx.matchAllocation.findMany({
    where: { receiptLine: { receiptId }, reversesId: null, reversedBy: { is: null } }, orderBy: [{ challanLine: { challan: { challanDate: "asc" } } }, { createdAt: "asc" }],
    select: { receiptLineId: true, quantity: true, challanLine: { select: { challan: { select: { id: true, number: true, challanDate: true } } } } },
  });
  const matches = new Map<string, Match[]>();
  for (const { receiptLineId, quantity, challanLine: { challan } } of found) {
    matches.set(receiptLineId, [...(matches.get(receiptLineId) ?? []), { challanId: challan.id, number: challan.number!, date: challan.challanDate, quantity: quantity.toFixed() }]);
  }
  const open = await tx.$queryRaw<{ id: string; quantity: string; kept: boolean; note: string | null }[]>`
    SELECT receipt_line_id AS id, trim_scale(quantity)::text AS quantity, kept, note FROM open_return WHERE receipt_id = ${receiptId}::uuid`;
  return { matches, unmatched: new Map(open.map((row) => [row.id, { quantity: row.quantity, keptBecause: row.kept ? row.note : null }])) };
}

export type Returned = { receiptId: string; date: Date; outcome: Outcome; kept: boolean; quantity: string };
/** For the screen of one challan: what came back for each line, oldest first. */
export async function returnsOfChallan(tx: Tx, challanId: string): Promise<Map<string, Returned[]>> {
  const found = await tx.matchAllocation.findMany({
    where: { challanLine: { challanId }, reversesId: null, reversedBy: { is: null } }, orderBy: [{ receiptLine: { receipt: { receivedDate: "asc" } } }, { createdAt: "asc" }],
    select: { challanLineId: true, quantity: true, receiptLine: { select: { outcome: true, keptByWorker: true, receipt: { select: { id: true, receivedDate: true } } } } },
  });
  const rows = new Map<string, Returned[]>();
  for (const { challanLineId, quantity, receiptLine: { outcome, keptByWorker, receipt } } of found) {
    rows.set(challanLineId, [...(rows.get(challanLineId) ?? []), { receiptId: receipt.id, date: receipt.receivedDate, outcome, kept: keptByWorker, quantity: quantity.toFixed() }]);
  }
  return rows;
}

export type KeptRow = Names & { receiptId: string; date: Date; quantity: string; unit: string; note: string };
/** Goods that stay without a challan, newest first. */
export const listKept = (me: Acting, jobWorkerId: string) => inCompany(me.actor, (tx) => tx.$queryRaw<KeptRow[]>`
  SELECT o.receipt_id AS "receiptId", o.received_date AS date, trim_scale(o.quantity)::text AS quantity, i.name, i.name_ta AS "nameTa", u.code AS unit, o.note
    FROM open_return o JOIN receipt_line l ON l.id = o.receipt_line_id JOIN item i ON i.id = l.source_item_id JOIN unit u ON u.id = i.unit_id
   WHERE o.job_worker_id = ${jobWorkerId}::uuid AND o.kept ORDER BY o.received_date DESC, o.decided_at DESC LIMIT 50`);

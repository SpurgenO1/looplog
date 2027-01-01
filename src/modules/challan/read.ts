import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { ChallanStatus, ConfirmationSource, DispatchSource, GoodsClass } from "@/generated/prisma/enums";
import { writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import { containing, PAGE_SIZE } from "@/modules/masters/shared";

export type Party = { name: string; address: string | null; stateCode: string | null; gstin: string | null };
export type Line = {
  id: string; itemId: string; processId: string;
  itemCode: string; name: string; nameTa: string | null; process: string; processTa: string | null;
  hsn: string | null; goodsClass: GoodsClass; unit: string;
  /** As written on the challan. */
  quantity: string;
  taxableValue: string | null;
  /** After corrections. Empty while it is a draft. */
  balance: Record<"sent" | "good" | "scrap" | "rejected" | "processLoss" | "short" | "pending", string> | null;
};
/** What someone counted when the goods came. A later count never changes an earlier one. */
export type Count = {
  id: string; source: ConfirmationSource; receivedDate: Date; at: Date; note: string | null; signedPhotoId: string | null;
  /** Who sent it. The name is empty when this person may not see it: a job worker does not see our staff. */
  by: string; who: string | null;
  lines: { lineId: string; sent: string; received: string }[];
};
/** The view challan_arrival in the database decides this, and explains each word. */
export type Arrival = { state: "WAITING" | "DIFFERS" | "RECOUNT" | "SETTLED" | "AGREED"; source: ConfirmationSource | null };

export type ChallanView = {
  id: string; status: ChallanStatus; number: string | null; qrToken: string;
  jobWorkerId: string; from: Party; to: Party;
  challanDate: Date; expectedReturnDate: Date | null; source: DispatchSource; vehicleNumber: string | null; notes: string | null;
  lines: Line[]; photos: { id: string }[];
  /** Null for a draft or a cancelled challan. */
  arrival: Arrival | null;
  /** Newest first. */
  counts: Count[];
  /** How staff closed the last dispute. Only staff and the accountant see it. */
  settled: { note: string; at: Date } | null;
};

const PARTY = { name: true, address: true, stateCode: true, gstin: true } as const;
const number = (value: { toFixed(): string }) => value.toFixed();

/** Only issued challans have one. */
export async function readArrivals(tx: Tx, ids: string[]): Promise<Map<string, Arrival>> {
  const rows = await tx.$queryRaw<(Arrival & { id: string })[]>`
    SELECT challan_id AS id, state, source::text FROM challan_arrival WHERE state IS NOT NULL AND challan_id = ANY(${ids}::uuid[])`;
  return new Map(rows.map(({ id, ...arrival }) => [id, arrival]));
}

/** Two people who change the same challan at the same moment wait for each other here. */
export async function lockChallan(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM challan WHERE id = ${id}::uuid FOR UPDATE`;
}

/** Null when it does not exist, or when this person may not see it. The database decides. */
export async function findChallan(tx: Tx, where: { id: string } | { qrToken: string }): Promise<ChallanView | null> {
  const found = await tx.challan.findUnique({
    where,
    include: {
      company: { select: PARTY }, jobWorker: { select: PARTY },
      lines: { orderBy: { lineNo: "asc" }, include: { balance: true } },
      attachments: { where: { kind: "PHOTO" }, orderBy: { createdAt: "asc" }, select: { id: true } },
      confirmations: { orderBy: { recordedAt: "desc" }, include: { lines: true } },
      resolutions: { orderBy: { resolvedAt: "desc" }, take: 1, select: { note: true, resolvedAt: true } },
    },
  });
  if (!found) return null;
  const arrival = (await readArrivals(tx, [found.id])).get(found.id) ?? null;
  const people = found.confirmations.length === 0 ? [] : await tx.membership.findMany({
    where: { id: { in: found.confirmations.map((count) => count.recordedBy) } }, select: { id: true, user: { select: { name: true } } },
  });
  // A draft shows both firms as they are now. After issue, they stay as printed.
  const draft = found.status === "DRAFT";
  const from = { name: found.fromName!, address: found.fromAddress, stateCode: found.fromStateCode, gstin: found.fromGstin };
  const to = { name: found.toName!, address: found.toAddress, stateCode: found.toStateCode, gstin: found.toGstin };
  return {
    id: found.id, status: found.status, number: found.number, qrToken: found.qrToken, jobWorkerId: found.jobWorkerId,
    from: draft ? found.company : from, to: draft ? found.jobWorker : to,
    challanDate: found.challanDate, expectedReturnDate: found.expectedReturnDate, source: found.source, vehicleNumber: found.vehicleNumber, notes: found.notes,
    photos: found.attachments, arrival,
    counts: found.confirmations.map((count) => ({
      id: count.id, source: count.source, receivedDate: count.receivedDate, at: count.recordedAt, note: count.note, signedPhotoId: count.signedAttachmentId,
      by: count.recordedBy, who: people.find((person) => person.id === count.recordedBy)?.user.name ?? null,
      lines: count.lines.map((line) => ({ lineId: line.challanLineId, sent: number(line.sentQuantity), received: number(line.receivedQuantity) })),
    })),
    settled: found.resolutions[0] ? { note: found.resolutions[0].note, at: found.resolutions[0].resolvedAt } : null,
    lines: found.lines.map(({ balance, ...line }) => ({
      id: line.id, itemId: line.itemId, processId: line.processId,
      itemCode: line.itemCode, name: line.itemName, nameTa: line.itemNameTa, process: line.processName, processTa: line.processNameTa,
      hsn: line.hsn, goodsClass: line.goodsClass, unit: line.unitCode,
      quantity: number(line.quantity), taxableValue: line.taxableValue && number(line.taxableValue),
      balance: balance && {
        sent: number(balance.sent), good: number(balance.good), scrap: number(balance.scrap), rejected: number(balance.rejected),
        processLoss: number(balance.processLoss), short: number(balance.short), pending: number(balance.pending),
      },
    })),
  };
}

export const readChallan = (me: Acting, id: string) => inCompany(me.actor, (tx) => findChallan(tx, { id }));
export const challanByCode = (me: Acting, qrToken: string) =>
  inCompany(me.actor, (tx) => tx.challan.findUnique({ where: { qrToken }, select: { id: true } }));

/** Changes when anything on the draft changes, so nobody issues something they did not see. */
export function fingerprint({ jobWorkerId, challanDate, expectedReturnDate, source, vehicleNumber, notes, lines }: ChallanView): string {
  const seen = [
    jobWorkerId, writeDay(challanDate), expectedReturnDate && writeDay(expectedReturnDate), source, vehicleNumber, notes,
    lines.map((line) => [line.itemId, line.name, line.hsn, line.processId, line.quantity, line.unit, line.taxableValue]),
  ];
  return createHash("sha256").update(JSON.stringify(seen)).digest("base64url");
}

export type ChallanRow = {
  id: string; number: string | null; jobWorker: string; challanDate: Date; arrival: Arrival | null;
  lines: { name: string; nameTa: string | null; unit: string; quantity: string; pending: string | null }[];
};
/** The lists a person can choose. "DIFFERS" holds the issued challans with an open difference. */
export const LISTS = ["ISSUED", "DIFFERS", "DRAFT", "CANCELLED"] as const;
export type List = (typeof LISTS)[number];
const OPEN_DIFFERENCE = { status: "ISSUED", disputeStatus: "DISPUTED" } as const satisfies Prisma.ChallanWhereInput;

async function readRows(tx: Tx, query: Pick<Prisma.ChallanFindManyArgs, "where" | "orderBy" | "skip" | "take">): Promise<ChallanRow[]> {
  const found = await tx.challan.findMany({
    ...query, include: { jobWorker: { select: { name: true } }, lines: { orderBy: { lineNo: "asc" }, include: { balance: { select: { sent: true, pending: true } } } } },
  });
  const arrivals = await readArrivals(tx, found.map((row) => row.id));
  return found.map((row) => ({
    id: row.id, number: row.number, jobWorker: row.toName ?? row.jobWorker.name, challanDate: row.challanDate, arrival: arrivals.get(row.id) ?? null,
    lines: row.lines.map((line) => ({
      name: line.itemName, nameTa: line.itemNameTa, unit: line.unitCode, pending: line.balance && number(line.balance.pending),
      quantity: number((row.status === "ISSUED" && line.balance?.sent) || line.quantity), // after corrections
    })),
  }));
}

/** Newest first. One extra row is read to know if there are more. */
export async function listChallans(me: Acting, list: List, search: string, page: number): Promise<{ rows: ChallanRow[]; more: boolean }> {
  const has = containing(search);
  const rows = await inCompany(me.actor, (tx) =>
    readRows(tx, {
      where: {
        ...(list === "DIFFERS" ? OPEN_DIFFERENCE : { status: list }),
        ...(search && { OR: [{ number: has }, { toName: has }, { jobWorker: { name: has } }, { lines: { some: { OR: [{ itemName: has }, { itemNameTa: has }, { itemCode: has }] } } }] }),
      },
      orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    }),
  );
  return { rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

export const countDifferences = (me: Acting) => inCompany(me.actor, (tx) => tx.challan.count({ where: OPEN_DIFFERENCE }));

const TO_CONFIRM = 10;
export type GoodsHere = { name: string; nameTa: string | null; unit: string; pending: string; since: Date };

/** For the home page of a job worker: what to confirm, oldest first, and what is still with them. The database shows them only their own. */
export async function myGoods(me: Acting): Promise<{ toConfirm: ChallanRow[]; more: boolean; goods: GoodsHere[] }> {
  return inCompany(me.actor, async (tx) => {
    const waiting = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM challan_arrival a JOIN challan c ON c.id = a.challan_id
       WHERE a.state IN ('WAITING', 'RECOUNT') ORDER BY c.challan_date, c.created_at LIMIT ${TO_CONFIRM + 1}`;
    const toConfirm = await readRows(tx, { where: { id: { in: waiting.slice(0, TO_CONFIRM).map((row) => row.id) } }, orderBy: [{ challanDate: "asc" }, { createdAt: "asc" }] });
    // Goods that came back are gone from here at once, also before staff match them to a challan.
    const goods = await tx.$queryRaw<GoodsHere[]>`
      SELECT i.name, i.name_ta AS "nameTa", u.code AS unit, (sum(b.pending) - coalesce(back.quantity, 0))::text AS pending, min(c.challan_date) AS since
        FROM challan c JOIN challan_line l ON l.challan_id = c.id JOIN challan_line_balance b ON b.challan_line_id = l.id
        JOIN item i ON i.id = l.item_id JOIN unit u ON u.id = l.unit_id
        LEFT JOIN (SELECT r.source_item_id, sum(x.equivalent - x.matched) AS quantity FROM receipt_line r JOIN receipt_line_balance x ON x.receipt_line_id = r.id
                    GROUP BY r.source_item_id) back ON back.source_item_id = i.id
       WHERE c.status = 'ISSUED' AND b.pending > 0
       GROUP BY i.id, i.name, i.name_ta, u.code, back.quantity HAVING sum(b.pending) > coalesce(back.quantity, 0) ORDER BY since, i.name`;
    return { toConfirm, more: waiting.length > TO_CONFIRM, goods };
  });
}

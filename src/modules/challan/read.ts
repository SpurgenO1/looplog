import { createHash } from "node:crypto";
import type { ChallanStatus, DispatchSource, GoodsClass } from "@/generated/prisma/enums";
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
export type ChallanView = {
  id: string; status: ChallanStatus; number: string | null; qrToken: string;
  jobWorkerId: string; from: Party; to: Party;
  challanDate: Date; expectedReturnDate: Date | null; source: DispatchSource; vehicleNumber: string | null; notes: string | null;
  lines: Line[]; photos: { id: string }[];
};

const PARTY = { name: true, address: true, stateCode: true, gstin: true } as const;
const number = (value: { toFixed(): string }) => value.toFixed();

/** Null when it does not exist, or when this person may not see it. The database decides. */
export async function findChallan(tx: Tx, where: { id: string } | { qrToken: string }): Promise<ChallanView | null> {
  const found = await tx.challan.findUnique({
    where,
    include: {
      company: { select: PARTY }, jobWorker: { select: PARTY },
      lines: { orderBy: { lineNo: "asc" }, include: { balance: true } },
      attachments: { where: { kind: "PHOTO" }, orderBy: { createdAt: "asc" }, select: { id: true } },
    },
  });
  if (!found) return null;
  // A draft shows both firms as they are now. After issue, they stay as printed.
  const draft = found.status === "DRAFT";
  const from = { name: found.fromName!, address: found.fromAddress, stateCode: found.fromStateCode, gstin: found.fromGstin };
  const to = { name: found.toName!, address: found.toAddress, stateCode: found.toStateCode, gstin: found.toGstin };
  return {
    id: found.id, status: found.status, number: found.number, qrToken: found.qrToken, jobWorkerId: found.jobWorkerId,
    from: draft ? found.company : from, to: draft ? found.jobWorker : to,
    challanDate: found.challanDate, expectedReturnDate: found.expectedReturnDate, source: found.source, vehicleNumber: found.vehicleNumber, notes: found.notes,
    photos: found.attachments,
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
  id: string; number: string | null; jobWorker: string; challanDate: Date;
  lines: { name: string; nameTa: string | null; unit: string; quantity: string; pending: string | null }[];
};
export const STATUSES = ["ISSUED", "DRAFT", "CANCELLED"] as const satisfies ChallanStatus[];

/** Newest first. One extra row is read to know if there are more. */
export async function listChallans(me: Acting, status: ChallanStatus, search: string, page: number): Promise<{ rows: ChallanRow[]; more: boolean }> {
  const has = containing(search);
  const found = await inCompany(me.actor, (tx) =>
    tx.challan.findMany({
      where: { status, ...(search && { OR: [{ number: has }, { toName: has }, { jobWorker: { name: has } }, { lines: { some: { OR: [{ itemName: has }, { itemNameTa: has }, { itemCode: has }] } } }] }) },
      include: { jobWorker: { select: { name: true } }, lines: { orderBy: { lineNo: "asc" }, include: { balance: { select: { sent: true, pending: true } } } } },
      orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    }),
  );
  return {
    more: found.length > PAGE_SIZE,
    rows: found.slice(0, PAGE_SIZE).map((row) => ({
      id: row.id, number: row.number, jobWorker: row.toName ?? row.jobWorker.name, challanDate: row.challanDate,
      lines: row.lines.map((line) => ({
        name: line.itemName, nameTa: line.itemNameTa, unit: line.unitCode, pending: line.balance && number(line.balance.pending),
        quantity: number((row.status === "ISSUED" && line.balance?.sent) || line.quantity), // after corrections
      })),
    })),
  };
}

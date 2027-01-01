// The stock ledger. Rows are only ever added. The database fills in both holders,
// the item and the quantity from the document, and updates the balances.
import type { Outcome } from "@/generated/prisma/enums";
import type { Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";

/** Goods of one challan line leave. A quantity that differs from the paper needs a reason. */
export async function dispatch(tx: Tx, me: Acting, challanLineId: string, corrected?: { quantity: string; reason: string }): Promise<void> {
  await tx.stockMovement.create({
    data: {
      companyId: me.companyId, kind: "DISPATCH", challanLineId, createdBy: me.membershipId,
      ...(corrected && { fromQuantity: corrected.quantity, reason: corrected.reason }),
    },
    select: { id: true },
  });
}

/** The dispatch that counts now: not a reversal, and not reversed. */
const standing = (tx: Tx, challanLineId: string) =>
  tx.stockMovement.findFirst({ where: { challanLineId, kind: "DISPATCH", reversesId: null, reversedBy: { is: null } }, select: { id: true } });

/**
 * Takes back the dispatch of a line, and first adds the right quantity if there is
 * one. In this order the balance never drops below what already came back.
 */
export async function correctDispatch(tx: Tx, me: Acting, challanLineId: string, quantity: string | null, reason: string): Promise<void> {
  const wrong = await standing(tx, challanLineId);
  if (quantity) await dispatch(tx, me, challanLineId, { quantity, reason });
  if (!wrong) return;
  await tx.stockMovement.create({
    data: { companyId: me.companyId, kind: "DISPATCH", challanLineId, reversesId: wrong.id, reason, createdBy: me.membershipId },
    select: { id: true },
  });
}

/** Goods of one line of an inward entry come back, are lost, or stay with the job worker as scrap. Only the first enters our store. */
export async function receive(tx: Tx, me: Acting, line: { id: string; outcome: Outcome; keptByWorker: boolean }): Promise<void> {
  const kind = line.outcome === "SHORT" || line.outcome === "PROCESS_LOSS" ? "LOSS" : line.keptByWorker ? "SCRAP_KEPT" : "RECEIPT";
  await tx.stockMovement.create({ data: { companyId: me.companyId, kind, receiptLineId: line.id, createdBy: me.membershipId }, select: { id: true } });
}

/** Someone else took the line back in the meantime. */
export class NothingToTakeBack extends Error {}

/** Takes back a line of an inward entry: first its matches to challans, then its movement. */
export async function takeBack(tx: Tx, me: Acting, receiptLineId: string, reason: string): Promise<void> {
  const by = { companyId: me.companyId, receiptLineId, reason, createdBy: me.membershipId };
  const standing = { receiptLineId, reversesId: null, reversedBy: { is: null } };
  const posted = await tx.stockMovement.findFirst({ where: standing, select: { id: true, kind: true } });
  if (!posted) throw new NothingToTakeBack();
  for (const match of await tx.matchAllocation.findMany({ where: standing, orderBy: { challanLineId: "asc" } })) {
    await tx.matchAllocation.create({
      data: { ...by, matchDecisionId: match.matchDecisionId, challanLineId: match.challanLineId, quantity: match.quantity.negated(), reversesId: match.id },
      select: { id: true },
    });
  }
  await tx.stockMovement.create({ data: { ...by, kind: posted.kind, reversesId: posted.id }, select: { id: true } });
}

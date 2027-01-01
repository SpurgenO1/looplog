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

/** Goods of many challan lines leave at once, each with the quantity of its paper. */
export async function dispatchAll(tx: Tx, me: Acting, challanLineIds: string[]): Promise<void> {
  await tx.stockMovement.createMany({ data: challanLineIds.map((challanLineId) => ({ companyId: me.companyId, kind: "DISPATCH", challanLineId, createdBy: me.membershipId })) });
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

/** Two people who match or take back goods of the same job worker wait for each other here. New entries and challans do not wait. */
export async function lockJobWorker(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM job_worker WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
}

/** Links goods of a return line to a challan line, in the unit of the goods that were sent. No goods move. */
export async function allocate(tx: Tx, me: Acting, match: { matchDecisionId: string; receiptLineId: string; challanLineId: string; quantity: string }): Promise<void> {
  await tx.matchAllocation.create({ data: { ...match, companyId: me.companyId, createdBy: me.membershipId }, select: { id: true } });
}

/** Takes back every match of a return line that still counts. Always in the same order, so that two people seldom block each other. */
export async function takeBackMatches(tx: Tx, me: Acting, receiptLineId: string, reason: string): Promise<{ challanLineId: string; quantity: string }[]> {
  const matches = await tx.matchAllocation.findMany({ where: { receiptLineId, reversesId: null, reversedBy: { is: null } }, orderBy: { challanLineId: "asc" } });
  for (const { id, matchDecisionId, challanLineId, quantity } of matches) {
    await tx.matchAllocation.create({
      data: { companyId: me.companyId, matchDecisionId, receiptLineId, challanLineId, quantity: quantity.negated(), reversesId: id, reason, createdBy: me.membershipId },
      select: { id: true },
    });
  }
  return matches.map(({ challanLineId, quantity }) => ({ challanLineId, quantity: quantity.toFixed() }));
}

/** Takes back a line of an inward entry: first its matches to challans, then its movement. */
export async function takeBack(tx: Tx, me: Acting, receiptLineId: string, reason: string): Promise<void> {
  const posted = await tx.stockMovement.findFirst({ where: { receiptLineId, reversesId: null, reversedBy: { is: null } }, select: { id: true, kind: true } });
  if (!posted) throw new NothingToTakeBack();
  await takeBackMatches(tx, me, receiptLineId, reason);
  await tx.stockMovement.create({
    data: { companyId: me.companyId, receiptLineId, reason, createdBy: me.membershipId, kind: posted.kind, reversesId: posted.id }, select: { id: true },
  });
}

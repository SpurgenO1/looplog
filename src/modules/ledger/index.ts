// The stock ledger. Rows are only ever added. The database fills in both holders,
// the item and the quantity from the document, and updates the balances.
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

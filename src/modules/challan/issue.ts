// Issuing gives the number and moves the stock. After that nothing is edited:
// a mistake is corrected with new ledger rows and a reason.
import Decimal from "decimal.js";
import { financialYear, readDay, today, writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { correctDispatch, dispatch } from "@/modules/ledger";
import type { Refusal } from "./drafts";
import { findChallan, fingerprint, lockChallan } from "./read";

const no = (error: Refusal["error"]): Refusal => ({ ok: false, error });
type Result = { ok: true } | Refusal;

/** Two people issuing at once wait for each other here, so no number is skipped or used twice. */
async function nextNumber(tx: Tx, me: Acting, day: Date): Promise<string> {
  const year = financialYear(day);
  const [row] = await tx.$queryRaw<{ number: number }[]>`
    INSERT INTO challan_series (company_id, financial_year, prefix, next_number) VALUES (${me.companyId}::uuid, ${year}, 'JW', 2)
    ON CONFLICT (company_id, financial_year, prefix) DO UPDATE SET next_number = challan_series.next_number + 1
    RETURNING next_number - 1 AS number`;
  return `JW/${year}/${String(row!.number).padStart(4, "0")}`;
}

/** Always in the same order, so two challans with the same items cannot block each other. */
const inOrder = <T extends { itemId: string }>(lines: T[]) => [...lines].sort((a, b) => a.itemId.localeCompare(b.itemId));

/** "seen" is the fingerprint of the draft on the screen. Pressing twice issues once. */
export async function issueChallan(me: Acting, id: string, seen: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const draft = await findChallan(tx, { id });
      if (!draft) return no("notFound");
      if (draft.status !== "DRAFT") return { ok: true };
      if (fingerprint(draft) !== seen) return no("draftChanged");
      if (writeDay(draft.challanDate) > today()) return no("dateFuture");
      const firm = await tx.jobWorker.findUnique({ where: { id: draft.jobWorkerId }, select: { isActive: true } });
      const off = await tx.item.count({ where: { id: { in: draft.lines.map((line) => line.itemId) }, isActive: false } });
      if (!firm?.isActive || off > 0) return no("notInUse");

      const number = await nextNumber(tx, me, draft.challanDate);
      await tx.challan.update({ where: { id }, data: { status: "ISSUED", number }, select: { id: true } });
      for (const line of inOrder(draft.lines)) await dispatch(tx, me, line.id);
      await log(tx, me, { action: "challan.issue", entityType: "challan", entityId: id, after: { number, name: draft.to.name } });
      return { ok: true };
    });
  } catch (error) {
    if (brokeRule(error, "issued challan cannot be edited")) return { ok: true }; // the other press was first
    throw error;
  }
}

/** Goods that came back cannot be un-sent, and two corrections at once must not both count. */
function refused(error: unknown): Refusal {
  if (brokeRule(error, "not_more_than_sent")) return no("alreadyBack");
  if (isTaken(error)) return no("tryAgain");
  throw error;
}

/** "seen" is the quantity on the screen. 0 means the goods did not go at all. */
export async function correctLine(me: Acting, input: { lineId: string; quantity: string; reason: string; seen: string }): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const line = await tx.challanLine.findUnique({
        where: { id: input.lineId },
        include: { balance: { select: { sent: true } }, unit: { select: { decimals: true } }, challan: { select: { id: true, status: true, number: true } } },
      });
      if (!line) return no("notFound");
      if (line.challan.status !== "ISSUED" || !line.balance) return no("notIssued");
      const sent = line.balance.sent.toFixed();
      if (sent !== input.seen) return no("tryAgain");
      const none = /^0+(\.0+)?$/.test(input.quantity.trim());
      let quantity: Decimal;
      try {
        quantity = none ? new Decimal(0) : parseQuantity(input.quantity, line.unit.decimals);
      } catch (error) {
        if (error instanceof QuantityError) return no(error.problem === "tooManyDecimals" ? "lineDecimals" : "lineQuantityWrong");
        throw error;
      }
      if (quantity.eq(sent)) return no("sameQuantity");
      if (!input.reason) return no("reasonMissing");
      await correctDispatch(tx, me, line.id, none ? null : quantity.toFixed(), input.reason);
      await log(tx, me, {
        action: "challan.correct", entityType: "challan", entityId: line.challan.id,
        before: { quantity: `${sent} ${line.unitCode}` },
        after: { quantity: `${quantity.toFixed()} ${line.unitCode}`, number: line.challan.number, name: line.itemName, reason: input.reason },
      });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

/** Reverses every dispatch, then marks the challan. The number stays used. */
export async function cancelChallan(me: Acting, id: string, reason: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      await lockChallan(tx, id);
      const challan = await tx.challan.findUnique({ where: { id }, select: { status: true, number: true, lines: { select: { id: true, itemId: true } } } });
      if (!challan) return no("notFound");
      if (challan.status === "CANCELLED") return { ok: true };
      if (challan.status !== "ISSUED") return no("notIssued");
      if (!reason) return no("reasonMissing");
      const arrived = { receivedQuantity: { gt: 0 }, confirmation: { challanId: id, replacedBy: { is: null } } }; // in the newest count
      if (await tx.challanConfirmationLine.count({ where: arrived })) return no("goodsArrived");
      for (const line of inOrder(challan.lines)) await correctDispatch(tx, me, line.id, null, reason);
      await tx.challan.update({ where: { id }, data: { status: "CANCELLED" }, select: { id: true } });
      await log(tx, me, { action: "challan.cancel", entityType: "challan", entityId: id, after: { number: challan.number, reason } });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

/** The only thing on an issued challan that can simply be changed. An empty day removes it. */
export async function changeReturnDate(me: Acting, id: string, typed: string): Promise<Result> {
  const day = typed ? readDay(typed) : null;
  if (typed && !day) return no("dateWrong");
  return inCompany(me.actor, async (tx): Promise<Result> => {
    const challan = await tx.challan.findUnique({ where: { id }, select: { status: true, number: true, challanDate: true, expectedReturnDate: true } });
    if (!challan) return no("notFound");
    if (challan.status !== "ISSUED") return no("notIssued");
    if (day && day < challan.challanDate) return no("returnTooEarly");
    const [before, after] = [challan.expectedReturnDate, day].map((date) => date && writeDay(date));
    if (before === after) return { ok: true };
    await tx.challan.update({ where: { id }, data: { expectedReturnDate: day }, select: { id: true } });
    await log(tx, me, {
      action: "challan.date", entityType: "challan", entityId: id,
      before: { expectedReturnDate: before ?? null }, after: { expectedReturnDate: after ?? null, number: challan.number },
    });
    return { ok: true };
  });
}

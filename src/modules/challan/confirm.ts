// What arrived at the job worker. The job worker counts and confirms, or staff
// record a signed challan. The sent quantity never changes here: a different
// count marks the challan as disputed, until staff close it with a note.
import { readDay, today, writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { id as readId, text } from "@/lib/form";
import { log } from "@/modules/audit";
import type { Acting, SignedIn } from "@/modules/auth/session";
import { MOST_LINES, type Refusal } from "./drafts";
import { withPicture } from "./photos";
import { type ChallanView, challanByCode, findChallan, type Line, lockChallan } from "./read";

const no = (error: Refusal["error"], line?: number): Refusal => ({ ok: false, error, ...(line && { line }) });
type Result = { ok: true } | Refusal;
/** A signed paper has small writing, so its photo is kept larger than a photo of goods. */
const SIGNED_LONGEST = 2400;

export type CountInput = {
  challanId: string;
  /** The newest count on the screen, or "" when there was none. */
  seen: string;
  receivedDate: string; note: string | null;
  /** True: everything came as written. False: "received" holds what was typed. */
  same: boolean;
  /** "sent" is the quantity on the screen, so nobody confirms a number that they did not see. */
  lines: { lineId: string; sent: string; received: string }[];
};

export function readCountForm(form: FormData): { ok: true; input: CountInput } | Refusal {
  const challanId = readId(form, "challanId");
  if (!challanId) return no("notFound");
  const choice = text(form, "choice", 20);
  if (choice !== "same" && choice !== "different") return no("choiceMissing");
  const column = (name: string) => form.getAll(name).slice(0, MOST_LINES).map((value) => (typeof value === "string" ? value.trim().slice(0, 40) : ""));
  const [ids, sent, received] = [column("lineId"), column("sent"), column("received")];
  return {
    ok: true,
    input: {
      challanId, seen: text(form, "seen", 36), receivedDate: text(form, "receivedDate", 10), note: text(form, "note", 300) || null, same: choice === "same",
      lines: ids.map((lineId, i) => ({ lineId, sent: sent[i] ?? "", received: received[i] ?? "" })),
    },
  };
}

type CountedLine = Line & { balance: NonNullable<Line["balance"]> };
/** What to count: everything that was sent, and anything that was counted before, even if it was corrected to 0 since. */
export function linesToCount({ lines, counts }: ChallanView): CountedLine[] {
  const before = counts[0]?.lines ?? [];
  return lines.filter((line): line is CountedLine =>
    line.balance !== null && (Number(line.balance.sent) !== 0 || before.some((row) => row.lineId === line.id && Number(row.received) !== 0)));
}

/** 0 is allowed here: nothing of this item came. Gives the quantity as text, or the name of the problem. */
function readReceived(typed: string, decimals: number): { quantity: string } | { problem: Refusal["error"] } {
  if (/^0+(\.0+)?$/.test(typed)) return { quantity: "0" };
  try {
    return { quantity: parseQuantity(typed, decimals).toFixed() };
  } catch (error) {
    if (!(error instanceof QuantityError)) throw error;
    return { problem: error.problem === "tooManyDecimals" ? "lineDecimals" : "lineReceivedWrong" };
  }
}

class SentChanged extends Error {}

async function saveCount(tx: Tx, me: Acting, input: CountInput, signed?: { storageKey: string; mimeType: string; sizeBytes: number }): Promise<Result> {
  await lockChallan(tx, input.challanId);
  const challan = await findChallan(tx, { id: input.challanId });
  if (!challan) return no("notFound");
  if (challan.status !== "ISSUED") return no("notIssued");
  const day = readDay(input.receivedDate);
  if (!day) return no("dateWrong");
  if (day < challan.challanDate) return no("receivedEarly");
  if (writeDay(day) > today()) return no("receivedFuture");
  if (signed && challan.counts.some((count) => count.source === "JOB_WORKER")) return no("jobWorkerConfirmed");

  const expected = linesToCount(challan);
  if (expected.length === 0) return no("nothingSent");
  const items = await tx.item.findMany({ where: { id: { in: expected.map((line) => line.itemId) } }, select: { id: true, unit: { select: { decimals: true } } } });
  const counted: { line: CountedLine; received: string }[] = [];
  for (const [i, line] of expected.entries()) {
    const typed = input.lines.find((row) => row.lineId === line.id);
    if (!typed || typed.sent !== line.balance.sent) return no("sentChanged");
    if (input.same) {
      counted.push({ line, received: line.balance.sent });
      continue;
    }
    const read = readReceived(typed.received, items.find((item) => item.id === line.itemId)?.unit.decimals ?? 0);
    if ("problem" in read) return no(read.problem, i + 1);
    counted.push({ line, received: read.quantity });
  }
  const different = counted.filter(({ line, received }) => received !== line.balance.sent);
  if (!input.same && different.length === 0) return no("nothingDiffers");

  const last = challan.counts[0];
  const alreadySaved = last?.by === me.membershipId && last.note === input.note && writeDay(last.receivedDate) === input.receivedDate
    && last.lines.length === counted.length
    && counted.every(({ line, received }) => last.lines.some((row) => row.lineId === line.id && row.sent === line.balance.sent && row.received === received));
  if (alreadySaved) return { ok: true }; // pressed twice
  if ((last?.id ?? "") !== input.seen) return no("tryAgain");

  const photo = signed && (await tx.attachment.create({
    data: { ...signed, kind: "SIGNED_CHALLAN", companyId: me.companyId, challanId: challan.id, createdBy: me.membershipId }, select: { id: true },
  }));
  const { id } = await tx.challanConfirmation.create({
    data: {
      companyId: me.companyId, challanId: challan.id, source: signed ? "STAFF" : "JOB_WORKER", signedAttachmentId: photo?.id, replacesId: last?.id,
      receivedDate: day, note: input.note, recordedBy: me.membershipId,
    },
    select: { id: true },
  });
  const saved = await tx.challanConfirmationLine.createManyAndReturn({
    data: counted.map(({ line, received }) => ({ companyId: me.companyId, confirmationId: id, challanLineId: line.id, receivedQuantity: received })),
    select: { challanLineId: true, sentQuantity: true },
  });
  // The database copies the sent quantity. If it was corrected in this very moment, nothing is saved.
  if (saved.some((row) => row.sentQuantity.toFixed() !== counted.find(({ line }) => line.id === row.challanLineId)?.line.balance.sent)) throw new SentChanged();
  await log(tx, me, {
    action: `challan.${signed ? (different.length ? "recordDiffer" : "record") : different.length ? "differ" : "confirm"}`, entityType: "challan", entityId: challan.id,
    after: { number: challan.number, name: challan.to.name, differences: different.map(({ line, received }) => `${line.name}: ${line.balance.sent} → ${received} ${line.unit}`) },
  });
  return { ok: true };
}

async function trySaving(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SentChanged || brokeRule(error, "a quantity for every line")) return no("sentChanged");
    if (brokeRule(error, "already confirmed")) return no("jobWorkerConfirmed");
    if (isTaken(error)) return no("tryAgain");
    throw error;
  }
}

/** The job worker says what came. The database checks that it is their own challan. */
export const confirmGoods = (me: Acting, input: CountInput): Promise<Result> =>
  trySaving(() => inCompany(me.actor, (tx) => saveCount(tx, me, input)));

/** Staff record what the signed paper says. It needs the photo, and is always shown as "recorded by staff". */
export const recordSigned = (me: Acting, input: CountInput, file: unknown): Promise<Result> =>
  trySaving(() => withPicture(me, file, SIGNED_LONGEST, (picture) => inCompany(me.actor, (tx) => saveCount(tx, me, input, picture))));

/** Closes a dispute. Both numbers stay as they are; a wrong sent quantity is corrected separately. */
export async function settleDifference(me: Acting, input: { challanId: string; seen: string; note: string }): Promise<Result> {
  return inCompany(me.actor, async (tx): Promise<Result> => {
    await lockChallan(tx, input.challanId);
    const challan = await findChallan(tx, { id: input.challanId });
    if (!challan) return no("notFound");
    if (challan.counts[0]?.id !== input.seen) return no("tryAgain"); // a newer count came in
    if (challan.arrival?.state !== "DIFFERS") return challan.settled ? { ok: true } : no("notFound");
    if (!input.note) return no("noteMissing");
    await tx.disputeResolution.create({ data: { companyId: me.companyId, challanId: challan.id, note: input.note, resolvedBy: me.membershipId }, select: { id: true } });
    await log(tx, me, { action: "challan.settle", entityType: "challan", entityId: challan.id, after: { number: challan.number, name: challan.to.name, reason: input.note } });
    return { ok: true };
  });
}

/**
 * Finds a scanned challan. One phone can work for several companies, so the others
 * that this phone may open are searched too. Nothing is switched without asking.
 */
export async function findScanned(me: SignedIn, qrToken: string): Promise<{ id: string; other?: { membershipId: string; companyName: string } } | null> {
  const here = await challanByCode(me, qrToken);
  if (here) return here;
  for (const { membershipId, companyName, actor } of me.companies) {
    if (membershipId === me.membershipId) continue;
    const found = await challanByCode({ companyId: actor.companyId, membershipId, actor }, qrToken);
    if (found) return { ...found, other: { membershipId, companyName } };
  }
  return null;
}

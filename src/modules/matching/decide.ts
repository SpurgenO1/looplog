// What a person decides about returned goods. The suggestions of all three methods
// are saved with the decision, in the same transaction, for the research log.
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { Prisma } from "@/generated/prisma/client";
import type { DecisionType } from "@/generated/prisma/enums";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken, wasStopped } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { isId } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { allocate, lockJobWorker, takeBackMatches } from "@/modules/ledger";
import { matchAll, METHODS } from "./engine";
import { findWork, type WaitingEntry, type WaitingLine, type Work } from "./work";

export type Refusal = { ok: false; error: NonNullable<NonNullable<FormState>["error"]>; line?: number };
const no = (error: Refusal["error"], line?: number): Refusal => ({ ok: false, error, ...(line && { line }) });
type Result = { ok: true } | Refusal;

/** So much of this return line belongs to this challan line. */
export type Pick = { returnId: string; openId: string; quantity: string };
const isNone = (quantity: string) => /^0*(\.0*)?$/.test(quantity);

/** Reads the fields "pick.<return line>.<challan line>". Empty fields and zeros mean nothing. */
export function readPicks(form: FormData): Pick[] | null {
  const picks: Pick[] = [];
  for (const [name, value] of form) {
    const [kind, returnId = "", openId = "", ...rest] = name.split(".");
    if (kind !== "pick") continue;
    if (typeof value !== "string" || !isId(returnId) || !isId(openId) || rest.length > 0) return null;
    const quantity = value.trim();
    if (isNone(quantity)) continue;
    if (picks.some((pick) => pick.returnId === returnId && pick.openId === openId)) return null;
    picks.push({ returnId, openId, quantity: quantity.slice(0, 40) });
  }
  return picks;
}

/** What the person saw: "seen" is the fingerprint of the entry on the screen, and the request id makes pressing twice count once. */
type Seen = { requestId: string; entryId: string; seen: string };

const sum = (picks: { quantity: string }[]) => picks.reduce((total, pick) => total.plus(pick.quantity), new Decimal(0));
const key = (picks: { openId: string | null; quantity: string }[]) => picks.map((pick) => `${pick.openId} ${new Decimal(pick.quantity).toFixed()}`).sort().join();
const suggested = (line: WaitingLine) => line.suggestions.filter((one) => one.openId !== null);

/** The database checks the last two again, whoever writes to it. */
function check(entry: WaitingEntry, picks: Pick[]): Refusal | null {
  const at = (line: WaitingLine) => (entry.lines.length > 1 ? entry.lines.indexOf(line) + 1 : undefined); // its place on the screen
  for (const pick of picks) {
    const line = entry.lines.find((one) => one.id === pick.returnId);
    if (!line?.open.some((open) => open.id === pick.openId)) return no("matchChanged");
    try {
      parseQuantity(pick.quantity, line.source.decimals);
    } catch (error) {
      if (error instanceof QuantityError) return no(error.problem === "tooManyDecimals" ? "lineDecimals" : "lineQuantityWrong", at(line));
      throw error;
    }
  }
  for (const line of entry.lines) {
    if (sum(picks.filter((pick) => pick.returnId === line.id)).gt(line.left)) return no("matchTooMuch", at(line));
    for (const open of line.open) if (sum(picks.filter((pick) => pick.openId === open.id)).gt(open.pending)) return no("matchMoreThanOut", at(line));
  }
  return null;
}

/** All three methods on the same goods. The input holds everything that was open; the suggestions are those for the lines that a person decides now. */
async function saveRun(tx: Tx, me: Acting, { worker, method, input }: Work, lines: WaitingLine[]): Promise<string> {
  const { engineVersion, config, results, timings } = matchAll(input);
  const run = await tx.matchRun.create({
    data: { companyId: me.companyId, jobWorkerId: worker.id, shownMethod: method, engineVersion, config, input, timings, createdBy: me.membershipId }, select: { id: true },
  });
  await tx.matchSuggestion.createMany({
    data: METHODS.flatMap((name) => results[name].suggestions.filter((one) => lines.some((line) => line.id === one.returnId)).map((one) => ({
      companyId: me.companyId, matchRunId: run.id, method: name, receiptLineId: one.returnId, challanLineId: one.openId, quantity: one.quantity, score: one.score,
      reasons: one.reasons satisfies Prisma.InputJsonValue,
    }))),
  });
  return run.id;
}

function typeOf(line: WaitingLine, picks: Pick[]): DecisionType {
  if (picks.length === 0) return "LEFT_UNMATCHED";
  if (suggested(line).length === 0) return "MANUAL";
  return key(picks) === key(suggested(line)) ? "ACCEPTED" : "CHANGED";
}

/** Someone else changed the same goods in this very moment, so nothing was saved. */
function refused(error: unknown): Refusal {
  const rules = ["not_more_than_sent", "matched_within_received", "share item and job worker", "decided at the same moment", "nothing is left without a challan"];
  if (rules.some((words) => brokeRule(error, words)) || isTaken(error)) return no("matchChanged");
  if (wasStopped(error)) return no("tryAgain");
  throw error;
}

/** Waits for others who match goods of this job worker, then reads again what is open now. */
async function lookAgain(tx: Tx, me: Acting, { entryId, seen }: Seen): Promise<{ ok: true; work: Work; entry: WaitingEntry } | Refusal> {
  const at = await tx.receipt.findUnique({ where: { id: entryId }, select: { jobWorkerId: true } });
  if (!at) return no("notFound");
  await lockJobWorker(tx, at.jobWorkerId);
  const work = await findWork(tx, me, at.jobWorkerId);
  const entry = work?.entries.find((one) => one.id === entryId);
  return work && entry?.seen === seen ? { ok: true, work, entry } : no("matchChanged");
}

/** True when this same press was saved before. */
async function savedBefore(tx: Tx, { requestId, entryId }: Seen, picks: Pick[] | null): Promise<boolean> {
  const saved = await tx.matchDecision.findMany({ where: { clientRequestId: requestId, receiptLine: { receiptId: entryId } }, include: { allocations: { where: { reversesId: null } } } });
  if (saved.length === 0) return false;
  if (!picks) return true;
  const all = (rows: Pick[]) => rows.map((pick) => `${pick.returnId} ${key([pick])}`).sort().join();
  return all(picks) === all(saved.flatMap((row) => row.allocations.map((one) => ({ returnId: one.receiptLineId, openId: one.challanLineId, quantity: one.quantity.toFixed() }))));
}

/** Matches one inward entry: as suggested when "picks" is null, otherwise as the person chose. */
export async function saveMatches(me: Acting, given: Seen & { picks: Pick[] | null }): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const found = await lookAgain(tx, me, given);
      if (!found.ok) return (await savedBefore(tx, given, given.picks)) ? { ok: true } : found;
      const { work, entry } = found;
      const picks = given.picks ?? entry.lines.flatMap(suggested).map((one) => ({ returnId: one.returnId, openId: one.openId!, quantity: one.quantity }));
      const problem = picks.length === 0 ? no("nothingChosen") : check(entry, picks);
      if (problem) return problem;

      const matchRunId = await saveRun(tx, me, work, entry.lines);
      const decisions = new Map<string, string>();
      for (const line of entry.lines) {
        const id = randomUUID();
        decisions.set(line.id, id);
        await tx.matchDecision.create({
          data: {
            id, companyId: me.companyId, matchRunId, receiptLineId: line.id, type: typeOf(line, picks.filter((pick) => pick.returnId === line.id)),
            clientRequestId: given.requestId, decidedBy: me.membershipId,
          },
          select: { id: true },
        });
      }
      const matches: string[] = [];
      for (const pick of picks.sort((a, b) => a.openId.localeCompare(b.openId))) {
        await allocate(tx, me, { matchDecisionId: decisions.get(pick.returnId)!, receiptLineId: pick.returnId, challanLineId: pick.openId, quantity: new Decimal(pick.quantity).toFixed() });
        const line = entry.lines.find((one) => one.id === pick.returnId)!;
        matches.push(words(line.open.find((open) => open.id === pick.openId)!.number, new Decimal(pick.quantity).toFixed(), line.source));
      }
      await log(tx, me, { action: "receipt.match", entityType: "receipt", entityId: entry.id, after: { name: work.worker.name, matches: matches.sort() } });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}
/** How the activity log writes a match, the same in both languages. */
const words = (number: string, quantity: string, item: { name: string; unit: string }) => `${number}: ${quantity} ${item.unit} ${item.name}`;

/** A person looked at goods that fit no challan, and explains why they stay so. */
export async function keepWithoutChallan(me: Acting, given: Seen & { returnId: string; note: string }): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const found = await lookAgain(tx, me, given);
      if (!found.ok) return (await savedBefore(tx, given, null)) ? { ok: true } : found;
      const line = found.entry.lines.find((one) => one.id === given.returnId);
      if (!line) return no("matchChanged");
      if (!given.note) return no("explanationMissing");
      const matchRunId = await saveRun(tx, me, found.work, [line]);
      await tx.matchDecision.create({
        data: { companyId: me.companyId, matchRunId, receiptLineId: line.id, type: "EXCESS_KEPT", note: given.note, clientRequestId: given.requestId, decidedBy: me.membershipId }, select: { id: true },
      });
      await log(tx, me, {
        action: "receipt.keep", entityType: "receipt", entityId: given.entryId,
        after: { name: found.work.worker.name, quantity: `${line.left} ${line.source.unit}`, source: line.source.name, reason: given.note },
      });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

/** One line of an inward entry, after waiting for others who match goods of the same job worker. */
async function lockLine(tx: Tx, id: string) {
  const find = { where: { id }, select: { receipt: { select: { id: true, jobWorkerId: true, jobWorker: { select: { name: true } } } }, sourceItem: { select: { name: true, unit: { select: { code: true } } } } } } as const;
  const line = await tx.receiptLine.findUnique(find);
  if (!line) return null;
  await lockJobWorker(tx, line.receipt.jobWorkerId);
  return { entryId: line.receipt.id, firm: line.receipt.jobWorker.name, source: { name: line.sourceItem.name, unit: line.sourceItem.unit.code } };
}

/** Goods that were kept without a challan wait for a person again. */
export async function openAgain(me: Acting, returnId: string, reason: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const line = await lockLine(tx, returnId);
      if (!line) return no("notFound");
      const [open] = await tx.$queryRaw<{ kept: boolean }[]>`SELECT kept FROM open_return WHERE receipt_line_id = ${returnId}::uuid`;
      if (!open?.kept) return { ok: true }; // pressed twice
      if (!reason) return no("reasonMissing");
      await tx.matchDecision.create({
        data: { companyId: me.companyId, receiptLineId: returnId, type: "LEFT_UNMATCHED", note: reason, clientRequestId: randomUUID(), decidedBy: me.membershipId }, select: { id: true },
      });
      await log(tx, me, { action: "receipt.reopen", entityType: "receipt", entityId: line.entryId, after: { name: line.firm, source: line.source.name, reason } });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

/** Takes back all matches of one line. Its goods wait for a person again, and the challans show them as out. */
export async function takeBackMatch(me: Acting, returnId: string, reason: string): Promise<Result> {
  try {
    return await inCompany(me.actor, async (tx): Promise<Result> => {
      const line = await lockLine(tx, returnId);
      if (!line) return no("notFound");
      if (!reason) return no("reasonMissing");
      const taken = await takeBackMatches(tx, me, returnId, reason);
      if (taken.length === 0) return { ok: true }; // pressed twice
      const challans = await tx.challanLine.findMany({ where: { id: { in: taken.map((one) => one.challanLineId) } }, select: { id: true, challan: { select: { number: true } } } });
      const matches = taken.map((one) => words(challans.find((challan) => challan.id === one.challanLineId)!.challan.number!, one.quantity, line.source));
      await log(tx, me, { action: "receipt.unmatch", entityType: "receipt", entityId: line.entryId, after: { name: line.firm, matches, reason } });
      return { ok: true };
    });
  } catch (error) {
    return refused(error);
  }
}

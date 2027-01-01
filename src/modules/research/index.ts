// A file for research about matching: what the three methods suggested, and what people decided.
// Only an owner can allow it. It has no names, and nothing that leads back to a person or a firm except the goods' own numbers.
import { randomBytes, randomInt } from "node:crypto";
import { inCompany, type Tx } from "@/lib/db";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { COMMON_UNITS } from "@/modules/masters/units";
import type { MatchInput, Reason } from "@/modules/matching/engine";
import { readNumber } from "@/modules/matching/engine/score";

export type Consent = { since: Date; by: string } | null;
async function findConsent(tx: Tx, companyId: string): Promise<Consent> {
  const { researchConsentAt: since, researchConsentBy: id } = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { researchConsentAt: true, researchConsentBy: true } });
  if (!since || !id) return null;
  const person = await tx.membership.findUnique({ where: { id }, select: { user: { select: { name: true } } } });
  return { since, by: person?.user.name ?? "?" };
}
export const readConsent = (me: Acting) =>
  inCompany(me.actor, async (tx) => ({ consent: await findConsent(tx, me.companyId), decisions: await tx.matchDecision.count() }));

/** The database writes the time, and refuses anyone but a signed-in owner. */
export async function changeConsent(me: Acting, allowed: boolean): Promise<void> {
  await inCompany(me.actor, async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM company WHERE id = ${me.companyId}::uuid FOR NO KEY UPDATE`;
    if (((await findConsent(tx, me.companyId)) !== null) === allowed) return; // pressed twice
    await tx.company.updateMany({ where: { id: me.companyId }, data: allowed ? { researchConsentAt: new Date(), researchConsentBy: me.membershipId } : { researchConsentAt: null, researchConsentBy: null } });
    await log(tx, me, { action: allowed ? "research.on" : "research.off", entityType: "company", entityId: me.companyId });
  });
}

/** Each thing gets a code such as "P-3f9a12c4". It is made by chance, and it is another one in the next file. */
function codes() {
  const given = new Map<string, string>();
  const used = new Set<string>();
  return (kind: string, id: string): string => {
    const key = `${kind} ${id}`;
    let code = given.get(key);
    while (!code) {
      const next = `${kind}-${randomBytes(4).toString("hex")}`;
      if (!used.has(next)) code = next;
    }
    used.add(code);
    given.set(key, code);
    return code;
  };
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
const isCommon = (unit: string) => COMMON_UNITS.some(({ code }) => code === unit);
/** The reasons of the methods, without the number that someone wrote by hand. */
const withoutNumber = (reasons: unknown) => (reasons as Reason[]).map((reason) => Object.fromEntries(Object.entries(reason).filter(([name]) => name !== "stated")));

export const FORMAT = "looplog-research-1";
const MOST_RUNS = 5000;

/** Null when no owner has allowed it. docs/research-file.md explains each field. */
export async function researchFile(me: Acting, most = MOST_RUNS): Promise<object | null> {
  return inCompany(me.actor, async (tx) => {
    if (!(await findConsent(tx, me.companyId))) return null;
    const runs = (await tx.matchRun.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: most,
      include: { suggestions: { orderBy: [{ method: "asc" }, { id: "asc" }] } },
    })).reverse();
    const decisions = await tx.matchDecision.findMany({
      where: { OR: [{ matchRunId: { in: runs.map((run) => run.id) } }, { matchRunId: null }] }, orderBy: [{ decidedAt: "asc" }, { id: "asc" }],
      include: { receiptLine: { select: { outcome: true, sourceItemId: true, keptByWorker: true } }, allocations: { where: { reversesId: null }, include: { reversedBy: { select: { id: true } } } } },
    });
    const isSample = (await tx.auditEvent.count({ where: { action: "sample.create" } })) > 0;
    const inputs = runs.map((run) => run.input as unknown as MatchInput);
    const known = new Set(inputs.flatMap(({ open, returns }) => [...open, ...returns].map((line) => line.itemId)));
    const items = await tx.item.findMany({ where: { id: { in: [...known] } }, select: { id: true, goodsClass: true, unit: { select: { code: true, decimals: true } } } });

    const code = codes();
    // Whole weeks, so a Monday stays a Monday. The number of weeks is not written down anywhere.
    const shift = (randomInt(520, 1560) * (randomInt(2) ? 1 : -1)) * WEEK;
    const day = (date: string | Date) => new Date(new Date(typeof date === "string" ? `${date}T00:00:00Z` : date.getTime() + 5.5 * 60 * 60 * 1000).getTime() + shift).toISOString().slice(0, 10);
    /** How what they wrote fits the challans that the method could see. The number itself can hold a name, so it stays out. */
    const stated = (typed: string | null, challans: string[]) => {
      if (!typed?.trim()) return null;
      const fits = [...new Set(challans)].flatMap((real) => { const how = readNumber(typed.trim(), real); return how ? [{ challan: code("C", real), fit: how }] : []; });
      return { fits };
    };

    await log(tx, me, { action: "export.research", entityType: "company", entityId: me.companyId, after: { count: decisions.length } });
    return {
      format: FORMAT,
      sampleData: isSample,
      company: code("F", me.companyId),
      cutToNewestRuns: runs.length === most ? most : null,
      items: items.map((item) => ({ item: code("P", item.id), unit: isCommon(item.unit.code) ? item.unit.code : "OTHER", decimals: item.unit.decimals, goodsClass: item.goodsClass }))
        .sort((a, b) => a.item.localeCompare(b.item)),
      runs: runs.map((run, i) => {
        const { open, returns, full = [] } = inputs[i]!;
        const numbers = [...open, ...full].map((line) => line.challanNumber);
        return {
          run: code("R", run.id), day: day(run.createdAt), jobWorker: code("W", run.jobWorkerId), shownMethod: run.shownMethod, engineVersion: run.engineVersion, config: run.config, microseconds: run.timings,
          open: open.map((line) => ({ line: code("L", line.id), item: code("P", line.itemId), challan: code("C", line.challanNumber), lineNo: line.lineNo, challanDate: day(line.challanDate), pending: line.pending })),
          full: full.map((line) => ({ item: code("P", line.itemId), challan: code("C", line.challanNumber), challanDate: day(line.challanDate) })),
          returns: returns.map((line) => ({
            line: code("B", line.id), entry: code("E", line.entryId), lineNo: line.lineNo, item: code("P", line.itemId), receivedDate: day(line.receivedDate), quantity: line.quantity,
            stated: stated(line.statedNumber, numbers),
          })),
          suggestions: run.suggestions.map((one) => ({
            method: one.method, return: code("B", one.receiptLineId), open: one.challanLineId && code("L", one.challanLineId), quantity: one.quantity.toFixed(), score: one.score && one.score.toFixed(4),
            reasons: withoutNumber(one.reasons),
          })),
        };
      }),
      decisions: decisions.map((one) => ({
        run: one.matchRunId && code("R", one.matchRunId), day: day(one.decidedAt), return: code("B", one.receiptLineId), item: code("P", one.receiptLine.sourceItemId),
        outcome: one.receiptLine.keptByWorker ? "SCRAP_KEPT" : one.receiptLine.outcome, type: one.type, keptQuantity: one.keptQuantity && one.keptQuantity.toFixed(),
        matches: one.allocations.map((match) => ({ open: code("L", match.challanLineId), quantity: match.quantity.toFixed(), takenBackLater: match.reversedBy !== null })),
      })),
    };
  }, { seconds: 60, snapshot: true });
}

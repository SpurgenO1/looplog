// A challan starts as a draft, which can be changed or deleted. Nothing moves yet.
import { randomBytes } from "node:crypto";
import { readDay, today, writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { id as readId, isId, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { dropFile } from "@/lib/storage";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";

export type Refusal = { ok: false; error: NonNullable<NonNullable<FormState>["error"]>; line?: number };
const no = (error: Refusal["error"], line?: number): Refusal => ({ ok: false, error, ...(line && { line }) });

export const MOST_LINES = 50;
/** Where the goods start. Goods that were already out before LOOPLOG come with the Excel import. */
export const SOURCES = ["STORE", "SUPPLIER"] as const;

export type ChallanInput = {
  jobWorkerId: string; challanDate: Date; expectedReturnDate: Date | null; source: (typeof SOURCES)[number]; vehicleNumber: string | null; notes: string | null;
  lines: { itemId: string; processId: string; quantity: string; taxableValue: string | null }[];
};

/** Quantities are checked later, when the unit of each item is known. */
export function readChallanForm(form: FormData): { ok: true; input: ChallanInput } | Refusal {
  const jobWorkerId = readId(form, "jobWorkerId");
  if (!jobWorkerId) return no("jobWorkerMissing");
  const challanDate = readDay(text(form, "challanDate", 10));
  if (!challanDate) return no("dateWrong");
  if (writeDay(challanDate) > today()) return no("dateFuture");
  const typedReturn = text(form, "expectedReturnDate", 10);
  const expectedReturnDate = typedReturn ? readDay(typedReturn) : null;
  if (typedReturn && !expectedReturnDate) return no("dateWrong");
  if (expectedReturnDate && expectedReturnDate < challanDate) return no("returnTooEarly");

  const column = (name: string) => form.getAll(name).slice(0, MOST_LINES + 1).map((value) => (typeof value === "string" ? value.trim().slice(0, 40) : ""));
  const [items, processes, quantities, values] = [column("itemId"), column("processId"), column("quantity"), column("taxableValue")];
  if (items.length > MOST_LINES) return no("tooManyLines");
  const lines: ChallanInput["lines"] = [];
  for (const [i, itemId] of items.entries()) {
    const [processId, quantity, taxableValue] = [processes[i] ?? "", quantities[i] ?? "", values[i] ?? ""];
    if (!itemId && !quantity && !taxableValue) continue; // an empty row at the end
    if (!isId(itemId)) return no("lineItemMissing", i + 1);
    if (!isId(processId)) return no("lineProcessMissing", i + 1);
    lines.push({ itemId, processId, quantity, taxableValue: taxableValue || null });
  }
  if (lines.length === 0) return no("linesMissing");
  return {
    ok: true,
    input: {
      jobWorkerId, challanDate, expectedReturnDate, lines,
      source: SOURCES.find((name) => name === text(form, "source")) ?? "STORE",
      vehicleNumber: text(form, "vehicleNumber", 20).toUpperCase() || null,
      notes: text(form, "notes", 300) || null,
    },
  };
}

function problemOf(typed: string, decimals: number): "lineQuantityWrong" | "lineDecimals" | null {
  try {
    parseQuantity(typed, decimals);
    return null;
  } catch (error) {
    if (!(error instanceof QuantityError)) throw error;
    return error.problem === "tooManyDecimals" ? "lineDecimals" : "lineQuantityWrong";
  }
}

async function checkLines(tx: Tx, lines: ChallanInput["lines"]): Promise<Refusal | null> {
  const items = await tx.item.findMany({ where: { id: { in: lines.map((line) => line.itemId) } }, select: { id: true, unit: { select: { decimals: true } } } });
  const processes = await tx.process.findMany({ where: { id: { in: lines.map((line) => line.processId) } }, select: { id: true } });
  for (const [i, line] of lines.entries()) {
    const item = items.find((row) => row.id === line.itemId);
    if (!item) return no("lineItemMissing", i + 1);
    if (!processes.some((row) => row.id === line.processId)) return no("lineProcessMissing", i + 1);
    const problem = problemOf(line.quantity, item.unit.decimals);
    if (problem) return no(problem, i + 1);
    if (line.taxableValue && problemOf(line.taxableValue, 2)) return no("lineValueWrong", i + 1);
  }
  return null;
}

/**
 * Adds a draft, or changes one when an id is given. The form carries a request id,
 * so pressing Save twice, or going back and saving again, changes the same draft.
 */
export async function saveDraft(me: Acting, which: { id: string } | { requestId: string }, input: ChallanInput): Promise<{ ok: true; id: string } | Refusal> {
  const save = () => inCompany(me.actor, async (tx): Promise<{ ok: true; id: string } | Refusal> => {
    const { lines, ...head } = input;
    const firm = await tx.jobWorker.findUnique({ where: { id: head.jobWorkerId }, select: { name: true } });
    if (!firm) return no("jobWorkerMissing");
    const problem = await checkLines(tx, lines);
    if (problem) return problem;

    const before = await tx.challan.findFirst({ where: "id" in which ? { id: which.id } : { clientRequestId: which.requestId }, select: { id: true, status: true } });
    if (!before && "id" in which) return no("notFound");
    if (before && before.status !== "DRAFT") return no("alreadyIssued");
    const { id } = before
      ? await tx.challan.update({ where: { id: before.id }, data: head, select: { id: true } })
      : await tx.challan.create({
          data: {
            ...head, companyId: me.companyId, createdBy: me.membershipId, qrToken: randomBytes(18).toString("base64url"),
            clientRequestId: (which as { requestId: string }).requestId,
          },
          select: { id: true },
        });
    await tx.challanLine.deleteMany({ where: { challanId: id } });
    await tx.challanLine.createMany({ data: lines.map((line, i) => ({ ...line, companyId: me.companyId, challanId: id, lineNo: i + 1 })) });
    await log(tx, me, { action: before ? "challan.update" : "challan.create", entityType: "challan", entityId: id, after: { name: firm.name } });
    return { ok: true, id };
  });
  try {
    return await save();
  } catch (error) {
    if (brokeRule(error, "issued challan cannot be")) return no("alreadyIssued");
    if (isTaken(error)) return save(); // pressed twice at the same moment: the first one has made it
    throw error;
  }
}

export async function deleteDraft(me: Acting, id: string): Promise<{ ok: true } | Refusal> {
  const files = await inCompany(me.actor, async (tx) => {
    const draft = await tx.challan.findUnique({ where: { id }, select: { status: true, jobWorker: { select: { name: true } }, attachments: { select: { storageKey: true } } } });
    if (!draft) return "notFound";
    if (draft.status !== "DRAFT") return "alreadyIssued";
    await tx.attachment.deleteMany({ where: { challanId: id } });
    await tx.challanLine.deleteMany({ where: { challanId: id } });
    await tx.challan.delete({ where: { id }, select: { id: true } });
    await log(tx, me, { action: "challan.delete", entityType: "challan", entityId: id, before: { name: draft.jobWorker.name } });
    return draft.attachments;
  });
  if (typeof files === "string") return no(files);
  for (const { storageKey } of files) await dropFile(storageKey);
  return { ok: true };
}

/** What the form offers: everything in use, plus what this draft already has. */
export async function challanChoices(me: Acting, draft?: { jobWorkerId: string; lines: { itemId: string; processId: string }[] }) {
  const used = (ids: string[]) => ({ OR: [{ isActive: true }, { id: { in: ids } }] });
  return inCompany(me.actor, async (tx) => ({
    jobWorkers: await tx.jobWorker.findMany({ where: used(draft ? [draft.jobWorkerId] : []), select: { id: true, name: true }, orderBy: { name: "asc" } }),
    items: (await tx.item.findMany({
      where: used(draft?.lines.map((line) => line.itemId) ?? []),
      select: { id: true, code: true, name: true, nameTa: true, unit: { select: { code: true, decimals: true } } }, orderBy: { name: "asc" },
    })).map(({ unit, ...item }) => ({ ...item, unit: unit.code, decimals: unit.decimals })),
    processes: await tx.process.findMany({ where: used(draft?.lines.map((line) => line.processId) ?? []), select: { id: true, name: true, nameTa: true }, orderBy: { name: "asc" } }),
  }));
}


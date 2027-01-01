import type { Language } from "@/generated/prisma/enums";
import { isLanguage } from "@/i18n/languages";
import { inCompany, type Tx } from "@/lib/db";
import { isTaken } from "@/lib/db/errors";
import { text } from "@/lib/form";
import { isGstin, isStateCode } from "@/lib/gstin";
import { normalisePhone } from "@/lib/phone";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { changes, containing, nextCode, PAGE_SIZE, readCode } from "./shared";

/** An empty code means: number it for me. */
export type JobWorkerDetails = {
  code: string; name: string; phone: string | null; address: string | null; stateCode: string | null; gstin: string | null; language: Language; isActive: boolean;
  /** The usual choice for scrap: it stays with them. Each return can differ. */
  keepsScrap: boolean;
};

export function readJobWorker(form: FormData, isNew: boolean): JobWorkerDetails | "nameMissing" | "phoneWrong" | "stateMissing" | "gstinWrong" | "gstinState" {
  const typedPhone = text(form, "phone", 30);
  const state = text(form, "stateCode", 2);
  const language = text(form, "language");
  const worker = {
    code: readCode(form, 40),
    name: text(form, "name", 120),
    phone: typedPhone ? normalisePhone(typedPhone) : null,
    address: text(form, "address", 300) || null,
    stateCode: isStateCode(state) ? state : null,
    gstin: text(form, "gstin", 20).replace(/\s/g, "").toUpperCase() || null,
    language: isLanguage(language) ? language : ("ta" as const),
    isActive: isNew || form.has("isActive"),
    keepsScrap: text(form, "scrap") === "KEPT",
  };
  if (!worker.name) return "nameMissing";
  if (typedPhone && !worker.phone) return "phoneWrong";
  if (worker.gstin && !isGstin(worker.gstin)) return "gstinWrong";
  if (worker.gstin && !worker.stateCode) return "stateMissing";
  if (worker.gstin && !worker.gstin.startsWith(worker.stateCode!)) return "gstinState";
  return worker;
}

const FIELDS = { code: true, name: true, phone: true, address: true, stateCode: true, gstin: true, language: true, isActive: true, keepsScrap: true } as const;
export type JobWorkerRow = JobWorkerDetails & { id: string };

export async function listJobWorkers(me: Acting, search: string, page: number): Promise<{ rows: JobWorkerRow[]; more: boolean }> {
  const has = containing(search);
  const digits = search.replace(/\D/g, "");
  const found = await inCompany(me.actor, (tx) =>
    tx.jobWorker.findMany({
      where: search ? { OR: [{ code: has }, { name: has }, ...(digits.length > 2 ? [{ phone: { contains: digits } }] : [])] } : {},
      select: { id: true, ...FIELDS },
      orderBy: [{ isActive: "desc" }, { name: "asc" }, { code: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    }),
  );
  return { rows: found.slice(0, PAGE_SIZE), more: found.length > PAGE_SIZE };
}

export const readJobWorkerPage = (me: Acting, id: string): Promise<JobWorkerRow | null> =>
  inCompany(me.actor, (tx) => tx.jobWorker.findUnique({ where: { id }, select: { id: true, ...FIELDS } }));

/** Also used when an owner invites someone from a new firm. The database gives each job worker a place in the stock ledger. */
export async function addJobWorker(tx: Tx, me: Acting, details: Partial<JobWorkerDetails> & { name: string }): Promise<{ id: string; name: string }> {
  const code = details.code || nextCode("JW", await tx.jobWorker.findMany({ select: { code: true } }));
  const { id, ...saved } = await tx.jobWorker.create({ data: { ...details, code, companyId: me.companyId }, select: { id: true, ...FIELDS } });
  await log(tx, me, { action: "job_worker.create", entityType: "job_worker", entityId: id, after: saved });
  return { id, name: saved.name };
}

/** Adds a job worker, or changes one when an id is given. */
export async function saveJobWorker(
  me: Acting, id: string | null, details: JobWorkerDetails,
): Promise<{ ok: true; id: string } | { ok: false; error: "notFound" | "codeTaken" }> {
  try {
    return await inCompany(me.actor, async (tx) => {
      if (!id) return { ok: true, id: (await addJobWorker(tx, me, details)).id };
      const before = await tx.jobWorker.findUnique({ where: { id }, select: FIELDS });
      if (!before) return { ok: false, error: "notFound" };
      const data = { ...details, code: details.code || before.code };
      const changed = changes(before, data);
      if (changed) {
        await tx.jobWorker.update({ where: { id }, data });
        await log(tx, me, { action: "job_worker.update", entityType: "job_worker", entityId: id, before: { name: before.name, ...changed.before }, after: changed.after });
      }
      return { ok: true, id };
    });
  } catch (error) {
    if (isTaken(error)) return { ok: false, error: "codeTaken" };
    throw error;
  }
}

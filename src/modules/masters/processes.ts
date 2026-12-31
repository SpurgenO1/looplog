import { inCompany } from "@/lib/db";
import { isTaken } from "@/lib/db/errors";
import { text } from "@/lib/form";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { changes, sameAs } from "./shared";

export type ProcessDetails = { name: string; nameTa: string | null; isActive: boolean };
export type ProcessRow = ProcessDetails & { id: string };

export function readProcess(form: FormData, isNew: boolean): ProcessDetails | "nameMissing" {
  const process = { name: text(form, "name", 80), nameTa: text(form, "nameTa", 80) || null, isActive: isNew || form.has("isActive") };
  return process.name ? process : "nameMissing";
}

export const listProcesses = (me: Acting): Promise<ProcessRow[]> =>
  inCompany(me.actor, (tx) => tx.process.findMany({ select: { id: true, name: true, nameTa: true, isActive: true }, orderBy: [{ isActive: "desc" }, { name: "asc" }] }));

/** Adds a process, or changes one when an id is given. "Plating" and "plating" count as the same name. */
export async function saveProcess(me: Acting, id: string | null, process: ProcessDetails): Promise<"ok" | "notFound" | "nameTaken"> {
  try {
    return await inCompany(me.actor, async (tx) => {
      const same = await tx.process.count({ where: { name: sameAs(process.name), ...(id && { id: { not: id } }) } });
      if (same > 0) return "nameTaken";
      if (!id) {
        const added = await tx.process.create({ data: { ...process, companyId: me.companyId } });
        await log(tx, me, { action: "process.create", entityType: "process", entityId: added.id, after: process });
        return "ok";
      }
      const before = await tx.process.findUnique({ where: { id }, select: { name: true, nameTa: true, isActive: true } });
      if (!before) return "notFound";
      const changed = changes(before, process);
      if (!changed) return "ok";
      await tx.process.update({ where: { id }, data: process });
      await log(tx, me, { action: "process.update", entityType: "process", entityId: id, before: { name: before.name, ...changed.before }, after: changed.after });
      return "ok";
    });
  } catch (error) {
    if (isTaken(error)) return "nameTaken";
    throw error;
  }
}

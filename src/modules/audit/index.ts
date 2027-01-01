import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";

/** Every kind of activity we log. Each one has a sentence in messages/en.json and ta.json. */
export const ACTIONS = [
  "company.create", "company.update",
  "login.password", "login.invite", "login.end", "password.change", "password.reset",
  "invite.create", "invite.cancel",
  "member.remove", "phone.end",
  "item.create", "item.update", "conversion.create", "conversion.update",
  "unit.create", "unit.update", "process.create", "process.update",
  "job_worker.create", "job_worker.update",
  "challan.create", "challan.update", "challan.delete", "challan.issue", "challan.correct", "challan.cancel", "challan.date", "challan.opening",
  "challan.confirm", "challan.differ", "challan.record", "challan.recordDiffer", "challan.settle",
  "photo.add", "photo.remove",
  "receipt.create", "receipt.correct", "receipt.cancel", "receipt.photo",
  "receipt.match", "receipt.unmatch", "receipt.keep", "receipt.reopen",
  "deadline.change", "reminder.open",
  "import.items", "import.job_workers", "import.open_challans",
  "export.report", "export.items", "export.job_workers", "export.research", "research.on", "research.off",
  "sample.create", "data.restore",
] as const;
export type Action = (typeof ACTIONS)[number];

type Entry = {
  action: Action;
  entityType: "company" | "membership" | "invite" | "session_access" | "item" | "item_conversion" | "unit" | "process" | "job_worker" | "challan" | "receipt" | "deadline_rule" | "import_batch";
  entityId: string;
  before?: Prisma.InputJsonObject;
  /** Never put a password or a code here. The database refuses details with such names. */
  after?: Prisma.InputJsonObject;
};

/** Saved in the same transaction as the change, so neither can exist without the other. */
export async function log(tx: Tx, by: { companyId: string; membershipId: string }, entries: Entry | Entry[]): Promise<void> {
  // createMany does not read the row back; a job worker may add to the log but not read it.
  await tx.auditEvent.createMany({ data: [entries].flat().map((entry) => ({ companyId: by.companyId, actorId: by.membershipId, ...entry })) });
}

export const PAGE_SIZE = 50;

export type Activity = {
  id: string;
  at: Date;
  who: string;
  action: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
};

/** Newest first, for the whole company or for one record. One extra row is read to know if there are older ones. */
export async function readLog(tx: Tx, page: number, entityId?: string): Promise<{ rows: Activity[]; more: boolean }> {
  const events = await tx.auditEvent.findMany({
    where: entityId ? { entityId } : {},
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const people = await tx.membership.findMany({
    where: { id: { in: [...new Set(events.map((event) => event.actorId))] } },
    select: { id: true, user: { select: { name: true } } },
  });
  const names = new Map(people.map((person) => [person.id, person.user.name]));
  const details = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
  return {
    more: events.length > PAGE_SIZE,
    rows: events.slice(0, PAGE_SIZE).map((event) => ({
      id: event.id,
      at: event.createdAt,
      who: names.get(event.actorId) ?? "?",
      action: event.action,
      before: details(event.before),
      after: details(event.after),
    })),
  };
}

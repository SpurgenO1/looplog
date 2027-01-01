// Reminders by WhatsApp, without a paid service: a person opens the chat and presses send.
import type { Language } from "@/generated/prisma/enums";
import { today, writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { log } from "@/modules/audit";
import type { SignedIn } from "@/modules/auth/session";
import { reminderMessage, whatsappAddress, type ReminderItem } from "./message";

/** Someone opened WhatsApp with this message. WhatsApp does not tell us if it was sent. */
export type Opened = { at: Date; who: string; message: string };
export type Reminder = { phone: string | null; /** Of the message, chosen for the job worker. */ language: Language; /** Null when nothing is left with them to ask for. */ message: string | null; last: Opened | null };

const CHALLANS = 3;
type Row = Omit<ReminderItem, "challans" | "moreChallans"> & { jobWorkerId: string; itemId: string; urgent: boolean; passed: boolean; by: Date | null; number: string; date: Date; challans: number };

/**
 * What to write to each job worker. When something is late or near its limit, only those goods are in
 * the message; otherwise all goods that are with them. Goods that already came back are not asked for.
 */
export async function findReminders(tx: Tx, me: SignedIn, jobWorkerIds: string[], appUrl: string): Promise<Map<string, Reminder>> {
  const workers = await tx.jobWorker.findMany({ where: { id: { in: jobWorkerIds } }, select: { id: true, name: true, phone: true, language: true } });
  const logins = await tx.membership.findMany({ where: { jobWorkerId: { in: jobWorkerIds }, disabledAt: null }, select: { jobWorkerId: true } });
  const rows = await tx.$queryRaw<Row[]>`
    SELECT * FROM (
      SELECT o.job_worker_id AS "jobWorkerId", o.item_id AS "itemId", i.name, i.name_ta AS "nameTa", u.code AS unit, trim_scale(h.quantity)::text AS quantity, h.since,
             o.number, o.challan_date AS date, bool_or(o.alert_since IS NOT NULL) OVER w AS urgent, bool_or(o.passed) OVER w AS passed, min(o.near) OVER w AS by,
             count(*) OVER w AS challans, row_number() OVER (PARTITION BY o.job_worker_id, o.item_id ORDER BY o.alert_since IS NULL, o.challan_date, o.number) AS place
        FROM (SELECT job_worker_id, item_id, number, challan_date, max(alert_since) AS alert_since, coalesce(bool_or(limit_state = 'PASSED'), false) AS passed, min(last_day) FILTER (WHERE limit_state = 'NEAR') AS near
                FROM goods_out WHERE job_worker_id = ANY(${jobWorkerIds}::uuid[]) GROUP BY job_worker_id, item_id, challan_id, number, challan_date) o
        JOIN goods_held h ON h.job_worker_id = o.job_worker_id AND h.item_id = o.item_id AND h.quantity > 0
        JOIN item i ON i.id = o.item_id JOIN unit u ON u.id = i.unit_id
      WINDOW w AS (PARTITION BY o.job_worker_id, o.item_id)) x
     WHERE place <= ${CHALLANS} ORDER BY since, name, "itemId", place`;
  const opened = await tx.$queryRaw<(Opened & { jobWorkerId: string })[]>`
    SELECT DISTINCT ON (r.job_worker_id) r.job_worker_id AS "jobWorkerId", r.opened_at AS at, r.message, p.name AS who
      FROM reminder_log r JOIN membership m ON m.id = r.opened_by JOIN app_user p ON p.id = m.user_id
     WHERE r.job_worker_id = ANY(${jobWorkerIds}::uuid[]) ORDER BY r.job_worker_id, r.opened_at DESC, r.id DESC`;

  return new Map(workers.map((worker) => {
    const own = rows.filter((row) => row.jobWorkerId === worker.id);
    const asked = own.some((row) => row.urgent) ? own.filter((row) => row.urgent) : own;
    const items = new Map<string, ReminderItem>();
    for (const { itemId, name, nameTa, unit, quantity, number, date, challans } of asked) {
      const item = items.get(itemId) ?? { name, nameTa, unit, quantity, challans: [], moreChallans: Math.max(Number(challans) - CHALLANS, 0) };
      items.set(itemId, item);
      item.challans.push({ number, date });
    }
    // When something is past its limit, no date is named: a later one would sound as if there were time.
    const near = asked.some((row) => row.passed) ? [] : asked.flatMap((row) => (row.by ? [row.by] : [])).sort((a, b) => a.getTime() - b.getTime());
    const last = opened.find((row) => row.jobWorkerId === worker.id);
    const facts = {
      worker: worker.name, company: me.companyName, items: [...items.values()], by: near[0] ?? null,
      link: logins.some((login) => login.jobWorkerId === worker.id) ? appUrl : null,
    };
    return [worker.id, {
      phone: worker.phone, language: worker.language, message: items.size > 0 ? reminderMessage(worker.language, facts) : null,
      last: last ? { at: last.at, who: last.who, message: last.message } : null,
    }];
  }));
}

/** True when something new happened after the last reminder, for example when the next alert day came. */
export const isDue = (since: Date | null, last: Opened | null) => since !== null && (!last || today(last.at) < writeDay(since));

/** Writes down that a person opens WhatsApp, and gives the address to open. */
export async function openReminder(me: SignedIn, jobWorkerId: string, appUrl: string): Promise<{ address: string } | "notFound" | "nothingToSend"> {
  return inCompany(me.actor, async (tx) => {
    const reminder = (await findReminders(tx, me, [jobWorkerId], appUrl)).get(jobWorkerId);
    if (!reminder) return "notFound";
    if (!reminder.phone || !reminder.message) return "nothingToSend";
    await tx.reminderLog.create({ data: { companyId: me.companyId, jobWorkerId, message: reminder.message, openedBy: me.membershipId }, select: { id: true } });
    const { name } = await tx.jobWorker.findUniqueOrThrow({ where: { id: jobWorkerId }, select: { name: true } });
    await log(tx, me, { action: "reminder.open", entityType: "job_worker", entityId: jobWorkerId, after: { name } });
    return { address: whatsappAddress(reminder.phone, reminder.message) };
  });
}

// How many goods each job worker had at the start, what went and came, and what they have at the end.
// Everything is counted on the day of the paper, after all corrections. So an old period changes when someone corrects it.
import type { Tx } from "@/lib/db";
import type { Period } from "./period";

/** What can happen to goods that were sent. Each takes them away from the job worker. */
export const WAYS_BACK = ["good", "scrap", "scrapKept", "rejected", "processLoss", "short"] as const;
export type WayBack = (typeof WAYS_BACK)[number];
/**
 * atStart + sent + opening - good - scrap - scrapKept - rejected - processLoss - short + extra = atEnd
 * "opening" went out before the company used LOOPLOG. "extra" came back but was never sent, and a person kept it without a challan.
 */
export type StatementLine = { code: string; name: string; nameTa: string | null; unit: string } & Record<"atStart" | "sent" | "opening" | WayBack | "extra" | "atEnd", string> & {
  /** Came back in this period, and is not matched to a challan yet. It is counted above already. */
  toMatch: string;
};
export type Statement = { jobWorkerId: string; jobWorker: string; gstin: string | null; lines: StatementLine[] };

/** Different items are never added up, because they can have different units. */
export async function findStatement(tx: Tx, { from, to }: Period): Promise<Statement[]> {
  const rows = await tx.$queryRaw<(StatementLine & Omit<Statement, "lines">)[]>`
    WITH happened AS (
      SELECT c.job_worker_id, l.item_id, c.challan_date AS day, CASE WHEN c.source = 'OPENING' THEN 'OPENING' ELSE 'SENT' END AS what, b.sent AS quantity, 1 AS sign
        FROM challan_line_balance b JOIN challan_line l ON l.id = b.challan_line_id JOIN challan c ON c.id = l.challan_id
       UNION ALL
      SELECT r.job_worker_id, l.source_item_id, r.received_date, x.what, x.quantity, x.sign
        FROM receipt_line_balance b JOIN receipt_line l ON l.id = b.receipt_line_id JOIN receipt r ON r.id = l.receipt_id
       CROSS JOIN LATERAL (VALUES (CASE WHEN l.kept_by_worker THEN 'SCRAP_KEPT' ELSE l.outcome::text END, b.equivalent, -1),
                                  ('EXTRA', b.kept, 1), ('TO_MATCH', b.equivalent - b.matched - b.kept, 0)) AS x(what, quantity, sign)
    ), added AS (
      SELECT job_worker_id, item_id,
             sum(quantity * sign) FILTER (WHERE day < ${from}::date) AS at_start, sum(quantity * sign) AS at_end, bool_or(day >= ${from}::date) AS moved,
             sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'SENT') AS sent, sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'OPENING') AS opening,
             sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'GOOD') AS good, sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'SCRAP') AS scrap,
             sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'SCRAP_KEPT') AS scrap_kept, sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'REJECTED') AS rejected,
             sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'PROCESS_LOSS') AS process_loss, sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'SHORT') AS short,
             sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'EXTRA') AS extra, sum(quantity) FILTER (WHERE day >= ${from}::date AND what = 'TO_MATCH') AS to_match
        FROM happened WHERE quantity <> 0 AND day <= ${to}::date GROUP BY job_worker_id, item_id
    )
    SELECT j.id AS "jobWorkerId", j.name AS "jobWorker", j.gstin, i.code, i.name, i.name_ta AS "nameTa", u.code AS unit,
           trim_scale(coalesce(a.at_start, 0))::text AS "atStart", trim_scale(coalesce(a.sent, 0))::text AS sent, trim_scale(coalesce(a.opening, 0))::text AS opening,
           trim_scale(coalesce(a.good, 0))::text AS good, trim_scale(coalesce(a.scrap, 0))::text AS scrap, trim_scale(coalesce(a.scrap_kept, 0))::text AS "scrapKept",
           trim_scale(coalesce(a.rejected, 0))::text AS rejected, trim_scale(coalesce(a.process_loss, 0))::text AS "processLoss", trim_scale(coalesce(a.short, 0))::text AS short,
           trim_scale(coalesce(a.extra, 0))::text AS extra, trim_scale(a.at_end)::text AS "atEnd", trim_scale(coalesce(a.to_match, 0))::text AS "toMatch"
      FROM added a JOIN job_worker j ON j.id = a.job_worker_id JOIN item i ON i.id = a.item_id JOIN unit u ON u.id = i.unit_id
     WHERE a.moved OR a.at_end <> 0
     ORDER BY j.name, j.id, i.name, i.code`;
  const firms = new Map<string, Statement>();
  for (const { jobWorkerId, jobWorker, gstin, ...line } of rows) {
    const firm = firms.get(jobWorkerId) ?? { jobWorkerId, jobWorker, gstin, lines: [] };
    firms.set(jobWorkerId, firm);
    firm.lines.push(line);
  }
  return [...firms.values()];
}

export type KeptScrap = {
  receiptId: string; date: Date; paperNumber: string | null; jobWorker: string; gstin: string | null;
  /** The goods that became scrap, in their own unit. */
  code: string; name: string; nameTa: string | null; usedUp: string; usedUnit: string;
  /** What the scrap was written down as. */
  scrapCode: string; scrapName: string; scrapNameTa: string | null; quantity: string; unit: string;
  agreedValue: string | null; note: string | null;
};
/** Scrap that stayed with the job worker. It never came into our store, so the accountant looks at it separately. */
export const findKeptScrap = (tx: Tx, { from, to }: Period): Promise<KeptScrap[]> => tx.$queryRaw<KeptScrap[]>`
  SELECT r.id AS "receiptId", r.received_date AS date, r.worker_doc_number AS "paperNumber", j.name AS "jobWorker", j.gstin,
         s.code, s.name, s.name_ta AS "nameTa", trim_scale(b.equivalent)::text AS "usedUp", su.code AS "usedUnit",
         g.code AS "scrapCode", g.name AS "scrapName", g.name_ta AS "scrapNameTa", trim_scale(l.quantity)::text AS quantity, u.code AS unit, l.agreed_value::text AS "agreedValue", l.note
    FROM receipt_line l JOIN receipt_line_balance b ON b.receipt_line_id = l.id JOIN receipt r ON r.id = l.receipt_id JOIN job_worker j ON j.id = r.job_worker_id
    JOIN item s ON s.id = l.source_item_id JOIN unit su ON su.id = s.unit_id JOIN item g ON g.id = l.received_item_id JOIN unit u ON u.id = l.received_unit_id
   WHERE l.kept_by_worker AND b.equivalent <> 0 AND r.received_date BETWEEN ${from}::date AND ${to}::date
   ORDER BY r.received_date, j.name, r.created_at, l.line_no`;

/** Challans of this period, and goods that are past their limit today. */
export async function countForReport(tx: Tx, { from, to }: Period): Promise<{ issued: number; cancelled: number; pastLimit: number }> {
  const [row] = await tx.$queryRaw<{ issued: number; cancelled: number; pastLimit: number }[]>`
    SELECT count(*) FILTER (WHERE status = 'ISSUED')::int AS issued, count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
           (SELECT count(DISTINCT challan_id)::int FROM goods_out WHERE limit_state = 'PASSED') AS "pastLimit"
      FROM challan WHERE challan_date BETWEEN ${from}::date AND ${to}::date`;
  return row!;
}

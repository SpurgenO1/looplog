// What is still out, with whom, for how long, and what needs a person. Reading only.
// The views goods_out and goods_held in the database work it out, so every screen says the same.
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import { PAGE_SIZE } from "@/modules/masters/shared";

type Names = { name: string; nameTa: string | null };

/** Issued challans that need a person. One challan can count in two of them. */
export type Urgent = { passed: number; near: number; late: number };
export const countUrgent = async (me: Acting): Promise<Urgent> => {
  const [row] = await inCompany(me.actor, (tx) => tx.$queryRaw<Urgent[]>`
    SELECT count(DISTINCT challan_id) FILTER (WHERE limit_state = 'PASSED')::int AS passed, count(DISTINCT challan_id) FILTER (WHERE limit_state = 'NEAR')::int AS near,
           count(DISTINCT challan_id) FILTER (WHERE late_days IS NOT NULL)::int AS late FROM goods_out`);
  return row!;
};

export type Held = Names & {
  unit: string;
  /** What is really with them. 0 or less when everything came back, and only the match is missing. */
  quantity: string;
  /** Came back, and waits to be matched to a challan. */
  toMatch: string;
};
export type Holder = Urgent & {
  id: string; name: string; phone: string | null;
  oldest: Date; age: number;
  /** The newest day on which something happened that someone should know. */
  since: Date | null;
  goods: Held[];
};

async function findGoods(tx: Tx, jobWorkerIds: string[]): Promise<Map<string, Held[]>> {
  const rows = await tx.$queryRaw<(Held & { jobWorkerId: string })[]>`
    SELECT h.job_worker_id AS "jobWorkerId", i.name, i.name_ta AS "nameTa", u.code AS unit, trim_scale(h.quantity)::text AS quantity, trim_scale(h.to_match)::text AS "toMatch"
      FROM goods_held h JOIN item i ON i.id = h.item_id JOIN unit u ON u.id = i.unit_id
     WHERE h.job_worker_id = ANY(${jobWorkerIds}::uuid[]) AND h.on_challans > 0 ORDER BY h.since, i.name`;
  const goods = new Map<string, Held[]>(jobWorkerIds.map((id) => [id, []]));
  for (const { jobWorkerId, ...row } of rows) goods.get(jobWorkerId)!.push(row);
  return goods;
}

/** Job workers with goods out. The most urgent comes first, then the one with the oldest challan. */
async function findHolders(tx: Tx, page: number, alertsOnly: boolean, only: string | null = null): Promise<Holder[]> {
  const rows = await tx.$queryRaw<Omit<Holder, "goods">[]>`
    SELECT j.id, j.name, j.phone, min(o.challan_date) AS oldest, max(o.age)::int AS age, max(o.alert_since) AS since,
           count(DISTINCT o.challan_id) FILTER (WHERE o.limit_state = 'PASSED')::int AS passed, count(DISTINCT o.challan_id) FILTER (WHERE o.limit_state = 'NEAR')::int AS near,
           count(DISTINCT o.challan_id) FILTER (WHERE o.late_days IS NOT NULL)::int AS late
      FROM goods_out o JOIN job_worker j ON j.id = o.job_worker_id
     WHERE ${only}::uuid IS NULL OR j.id = ${only}::uuid
     GROUP BY j.id, j.name, j.phone HAVING NOT ${alertsOnly}::boolean OR max(o.alert_since) IS NOT NULL
     ORDER BY bool_or(o.limit_state IS NOT DISTINCT FROM 'PASSED') DESC, bool_or(o.limit_state IS NOT DISTINCT FROM 'NEAR') DESC, bool_or(o.late_days IS NOT NULL) DESC, oldest, j.name, j.id
     LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}`;
  const goods = await findGoods(tx, rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, goods: goods.get(row.id)! }));
}

export const listHolders = (me: Acting, page: number): Promise<{ rows: Holder[]; more: boolean }> =>
  inCompany(me.actor, async (tx) => {
    const rows = await findHolders(tx, page, false);
    return { rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
  });

/** One item of a challan that is still out. */
export type OutLine = Names & {
  id: string; jobWorkerId: string; challanId: string; number: string; date: Date; age: number;
  unit: string; pending: string; toMatch: string;
  expected: Date | null; /** Null when it is not late. */ lateDays: number | null;
  /** The limit from the settings. All null when there is none. */
  lastDay: Date | null; daysLeft: number | null; limitState: "PASSED" | "NEAR" | null;
  /** Goods from a supplier: the limit counts from the challan date, until the job worker says when they came. */
  notConfirmed: boolean;
};

async function findLines(tx: Tx, jobWorkerIds: string[], alertsOnly: boolean, most: number, skip = 0): Promise<OutLine[]> {
  return tx.$queryRaw<OutLine[]>`
    SELECT x.challan_line_id AS id, x.job_worker_id AS "jobWorkerId", x.challan_id AS "challanId", x.number, x.challan_date AS date, x.age::int AS age,
           i.name, i.name_ta AS "nameTa", u.code AS unit, trim_scale(x.pending)::text AS pending, trim_scale(coalesce(h.to_match, 0))::text AS "toMatch",
           x.expected_return_date AS expected, x.late_days::int AS "lateDays", x.last_day AS "lastDay", x.days_left::int AS "daysLeft", x.limit_state AS "limitState", x.not_confirmed AS "notConfirmed"
      FROM (SELECT o.*, row_number() OVER (PARTITION BY o.job_worker_id ORDER BY
                     CASE WHEN o.limit_state = 'PASSED' THEN 0 WHEN o.limit_state = 'NEAR' THEN 1 WHEN o.late_days IS NOT NULL THEN 2 ELSE 3 END, o.challan_date, o.number, o.line_no) AS place
              FROM goods_out o WHERE o.job_worker_id = ANY(${jobWorkerIds}::uuid[]) AND (NOT ${alertsOnly}::boolean OR o.alert_since IS NOT NULL)) x
      JOIN item i ON i.id = x.item_id JOIN unit u ON u.id = i.unit_id
      LEFT JOIN goods_held h ON h.job_worker_id = x.job_worker_id AND h.item_id = x.item_id
     WHERE x.place > ${skip} AND x.place <= ${skip + most} ORDER BY x.job_worker_id, x.place`;
}

export const SHOWN_ALERTS = 5;
export type AlertGroup = Holder & { lines: OutLine[]; /** There are more than these. */ moreLines: boolean };

/** Everything that is late, or near or past its limit, by job worker. */
export async function findAlerts(tx: Tx, page: number): Promise<{ rows: AlertGroup[]; more: boolean }> {
  const found = await findHolders(tx, page, true);
  const rows = found.slice(0, PAGE_SIZE);
  const lines = await findLines(tx, rows.map((row) => row.id), true, SHOWN_ALERTS + 1);
  return {
    more: found.length > PAGE_SIZE,
    rows: rows.map((row) => {
      const own = lines.filter((line) => line.jobWorkerId === row.id);
      return { ...row, lines: own.slice(0, SHOWN_ALERTS), moreLines: own.length > SHOWN_ALERTS };
    }),
  };
}

export type WithWorker = { worker: { id: string; name: string; phone: string | null }; holder: Holder | null; lines: OutLine[]; more: boolean };
/** All that is out with one job worker. Null when there is no such job worker. */
export async function findWithWorker(tx: Tx, jobWorkerId: string, page: number): Promise<WithWorker | null> {
  const worker = await tx.jobWorker.findUnique({ where: { id: jobWorkerId }, select: { id: true, name: true, phone: true } });
  if (!worker) return null;
  const [holder = null] = await findHolders(tx, 1, false, jobWorkerId);
  const lines = await findLines(tx, [jobWorkerId], false, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE);
  return { worker, holder, lines: lines.slice(0, PAGE_SIZE), more: lines.length > PAGE_SIZE };
}

export type LastDay = Pick<OutLine, "lastDay" | "daysLeft" | "limitState" | "notConfirmed">;
/** For the screen of one challan: the limit of each line that still has goods out. */
export async function lastDaysOf(tx: Tx, challanId: string): Promise<Map<string, LastDay>> {
  const rows = await tx.$queryRaw<(LastDay & { id: string })[]>`
    SELECT challan_line_id AS id, last_day AS "lastDay", days_left::int AS "daysLeft", limit_state AS "limitState", not_confirmed AS "notConfirmed"
      FROM goods_out WHERE challan_id = ${challanId}::uuid`;
  return new Map(rows.map(({ id, ...row }) => [id, row]));
}

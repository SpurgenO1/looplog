// Goods that were already with a job worker when the company started with LOOPLOG. They are on an old paper challan,
// so the number and the day are those of the paper, and only what is still out is counted.
import { randomBytes, randomUUID } from "node:crypto";
import type { Tx } from "@/lib/db";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { dispatchAll } from "@/modules/ledger";

export type OpenChallan = {
  number: string; date: Date; jobWorkerId: string; jobWorker: string; expected: Date | null;
  lines: { itemId: string; processId: string; quantity: string; value: string | null }[];
};

/** An old number can look like ours. Then our next number is higher, so that no number comes twice. */
async function skipNumbers(tx: Tx, me: Acting, numbers: string[]): Promise<void> {
  const highest = new Map<string, number>();
  for (const number of numbers) {
    const [, year, count] = /^JW\/(\d\d-\d\d)\/(\d{1,7})$/.exec(number) ?? [];
    if (year && count) highest.set(year, Math.max(highest.get(year) ?? 0, Number(count)));
  }
  for (const [year, number] of [...highest].sort()) {
    await tx.$executeRaw`
      INSERT INTO challan_series (company_id, financial_year, prefix, next_number) VALUES (${me.companyId}::uuid, ${year}, 'JW', ${number + 1}::int)
      ON CONFLICT (company_id, financial_year, prefix) DO UPDATE SET next_number = greatest(challan_series.next_number, excluded.next_number)`;
  }
}

/** All of them together, because there can be hundreds. The same rules of the database hold as for any other challan. */
export async function addOpenChallans(tx: Tx, me: Acting, challans: OpenChallan[]): Promise<void> {
  const own = { companyId: me.companyId, createdBy: me.membershipId };
  const all = challans.map((challan) => ({ ...challan, id: randomUUID() }));
  await skipNumbers(tx, me, challans.map(({ number }) => number));
  await tx.challan.createMany({
    data: all.map(({ id, jobWorkerId, date, expected }) => ({
      ...own, id, jobWorkerId, challanDate: date, expectedReturnDate: expected, source: "OPENING" as const, qrToken: randomBytes(18).toString("base64url"), clientRequestId: randomUUID(),
    })),
  });
  const lines = all.flatMap(({ id: challanId, jobWorkerId, lines }) => lines.map((line, i) => ({ ...line, id: randomUUID(), lineNo: i + 1, challanId, jobWorkerId })));
  await tx.challanLine.createMany({
    data: lines.map(({ id, challanId, lineNo, itemId, processId, quantity, value }) => ({ id, companyId: me.companyId, challanId, lineNo, itemId, processId, quantity, taxableValue: value })),
  });
  await tx.$executeRaw`
    UPDATE challan SET status = 'ISSUED', number = paper.number
      FROM unnest(${all.map(({ id }) => id)}::uuid[], ${all.map(({ number }) => number)}::text[]) AS paper(id, number) WHERE challan.id = paper.id`;
  // In the same order as when a challan is issued, so that two people do not block each other.
  const inOrder = lines.sort((a, b) => a.itemId.localeCompare(b.itemId) || a.jobWorkerId.localeCompare(b.jobWorkerId));
  await dispatchAll(tx, me, inOrder.map(({ id }) => id));
  await log(tx, me, all.map(({ id, number, jobWorker }) => ({ action: "challan.opening", entityType: "challan", entityId: id, after: { number, name: jobWorker } })));
}

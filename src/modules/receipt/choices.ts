// What the inward form offers.
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import type { Rule } from "./count";

type Names = { name: string; nameTa: string | null };
type Held = Names & { jobWorkerId: string; itemId: string; unit: string; quantity: string };
/** What job workers have now, in the unit of each item. */
const readHeld = (tx: Tx) => tx.$queryRaw<Held[]>`
  SELECT h.job_worker_id AS "jobWorkerId", h.item_id AS "itemId", i.name, i.name_ta AS "nameTa", u.code AS unit, trim_scale(h.quantity)::text AS quantity
    FROM goods_held h JOIN item i ON i.id = h.item_id JOIN unit u ON u.id = i.unit_id WHERE h.quantity > 0 ORDER BY i.name`;

export type Returner = { id: string; name: string; goods: (Names & { unit: string; quantity: string })[] };

/** Job workers in use, and any other who still has goods. Those with goods come first. */
export async function listReturners(me: Acting): Promise<Returner[]> {
  return inCompany(me.actor, async (tx) => {
    const held = await readHeld(tx);
    const firms = await tx.jobWorker.findMany({
      where: { OR: [{ isActive: true }, { id: { in: held.map((row) => row.jobWorkerId) } }] }, orderBy: { name: "asc" }, select: { id: true, name: true },
    });
    return firms
      .map((firm) => ({ ...firm, goods: held.filter((row) => row.jobWorkerId === firm.id).map(({ name, nameTa, unit, quantity }) => ({ name, nameTa, unit, quantity })) }))
      .sort((a, b) => Number(b.goods.length > 0) - Number(a.goods.length > 0));
  });
}

/** The newest version of every conversion from these items. */
export async function currentRules(tx: Tx, sourceItemIds: string[]): Promise<Rule[]> {
  const rows = await tx.itemConversion.findMany({
    where: { sourceItemId: { in: sourceItemIds } }, orderBy: { version: "desc" }, include: { receivedUnit: { select: { code: true, decimals: true } } },
  });
  const newest = new Map<string, Rule>();
  for (const row of rows) {
    const pair = [row.sourceItemId, row.receivedItemId, row.receivedUnitId].join();
    if (newest.has(pair)) continue;
    newest.set(pair, {
      id: row.id, sourceItemId: row.sourceItemId, receivedItemId: row.receivedItemId, unitId: row.receivedUnitId,
      unit: row.receivedUnit.code, decimals: row.receivedUnit.decimals, factor: row.factor.toFixed(),
    });
  }
  return [...newest.values()];
}

export type ItemChoice = Names & { id: string; code: string; unitId: string; unit: string; decimals: number; /** How much of it this job worker has now. */ held: string | null };
export type EntryChoices = { worker: { id: string; name: string; keepsScrap: boolean }; items: ItemChoice[]; rules: Rule[] };

/** Null when there is no such job worker. "also" are items that an entry already has, even if they are not in use now. */
export async function entryChoices(me: Acting, jobWorkerId: string, also: string[] = []): Promise<EntryChoices | null> {
  return inCompany(me.actor, async (tx) => {
    const worker = await tx.jobWorker.findUnique({ where: { id: jobWorkerId }, select: { id: true, name: true, keepsScrap: true } });
    if (!worker) return null;
    const held = new Map((await readHeld(tx)).filter((row) => row.jobWorkerId === jobWorkerId).map((row) => [row.itemId, row.quantity]));
    const items = await tx.item.findMany({
      where: { OR: [{ isActive: true }, { id: { in: [...held.keys(), ...also] } }] }, orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, nameTa: true, unitId: true, unit: { select: { code: true, decimals: true } } },
    });
    return {
      worker, rules: await currentRules(tx, items.map((item) => item.id)),
      items: items.map(({ unit, ...item }) => ({ ...item, unit: unit.code, decimals: unit.decimals, held: held.get(item.id) ?? null })),
    };
  });
}

// What the inward form offers.
import type { Prisma } from "@/generated/prisma/client";
import { inCompany, type Tx } from "@/lib/db";
import type { Acting } from "@/modules/auth/session";
import type { Rule } from "./count";

type Names = { name: string; nameTa: string | null };
const HELD = { condition: "GOOD", quantity: { gt: 0 } } as const satisfies Prisma.HolderBalanceWhereInput;

export type Returner = { id: string; name: string; goods: (Names & { unit: string; quantity: string })[] };

/** Job workers in use, and any other who still has goods. Those with goods come first. */
export async function listReturners(me: Acting): Promise<Returner[]> {
  const found = await inCompany(me.actor, (tx) =>
    tx.jobWorker.findMany({
      where: { OR: [{ isActive: true }, { holder: { balances: { some: HELD } } }] }, orderBy: { name: "asc" },
      select: {
        id: true, name: true,
        holder: { select: { balances: { where: HELD, orderBy: { item: { name: "asc" } }, select: { quantity: true, item: { select: { name: true, nameTa: true, unit: { select: { code: true } } } } } } } },
      },
    }),
  );
  return found
    .map(({ id, name, holder }) => ({
      id, name, goods: (holder?.balances ?? []).map(({ quantity, item }) => ({ name: item.name, nameTa: item.nameTa, unit: item.unit.code, quantity: quantity.toFixed() })),
    }))
    .sort((a, b) => Number(b.goods.length > 0) - Number(a.goods.length > 0));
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
    const worker = await tx.jobWorker.findUnique({
      where: { id: jobWorkerId }, select: { id: true, name: true, keepsScrap: true, holder: { select: { balances: { where: HELD, select: { itemId: true, quantity: true } } } } },
    });
    if (!worker) return null;
    const { holder, ...firm } = worker;
    const held = new Map((holder?.balances ?? []).map((row) => [row.itemId, row.quantity.toFixed()]));
    const items = await tx.item.findMany({
      where: { OR: [{ isActive: true }, { id: { in: [...held.keys(), ...also] } }] }, orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, nameTa: true, unitId: true, unit: { select: { code: true, decimals: true } } },
    });
    return {
      worker: firm, rules: await currentRules(tx, items.map((item) => item.id)),
      items: items.map(({ unit, ...item }) => ({ ...item, unit: unit.code, decimals: unit.decimals, held: held.get(item.id) ?? null })),
    };
  });
}

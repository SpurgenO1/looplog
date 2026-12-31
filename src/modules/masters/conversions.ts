// A standard conversion says how much of the sent item one unit of the returned
// item uses up. It is never edited: a change adds a version, with a reason.
import Decimal from "decimal.js";
import { inCompany } from "@/lib/db";
import { isTaken } from "@/lib/db/errors";
import { parseQuantity, QuantityError } from "@/lib/decimal";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";

type Names = { id: string; name: string; nameTa: string | null };
export type ConversionVersion = { version: number; factor: string; reason: string | null; by: string; at: Date };
export type Conversion = {
  source: Names & { unit: string };
  received: Names;
  unitId: string;
  unit: string;
  /** Newest first. The first one is in use. */
  versions: [ConversionVersion, ...ConversionVersion[]];
};

/** Conversions where this item is sent or comes back. */
export async function listConversions(me: Acting, itemId: string): Promise<Conversion[]> {
  return inCompany(me.actor, async (tx) => {
    const names = { select: { id: true, name: true, nameTa: true, unit: { select: { code: true } } } } as const;
    const rows = await tx.itemConversion.findMany({
      where: { OR: [{ sourceItemId: itemId }, { receivedItemId: itemId }] },
      include: { sourceItem: names, receivedItem: names, receivedUnit: { select: { code: true } } },
      orderBy: { version: "desc" },
    });
    const people = await tx.membership.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.createdBy))] } }, select: { id: true, user: { select: { name: true } } },
    });
    const who = new Map(people.map((person) => [person.id, person.user.name]));
    const pairs = new Map<string, Conversion>();
    for (const row of rows) {
      const version = { version: row.version, factor: new Decimal(row.factor).toFixed(), reason: row.reason, by: who.get(row.createdBy) ?? "?", at: row.createdAt };
      const key = [row.sourceItemId, row.receivedItemId, row.receivedUnitId].join();
      const pair = pairs.get(key);
      if (pair) pair.versions.push(version);
      else {
        const { unit, ...source } = row.sourceItem;
        const { id, name, nameTa } = row.receivedItem;
        pairs.set(key, { source: { ...source, unit: unit.code }, received: { id, name, nameTa }, unitId: row.receivedUnitId, unit: row.receivedUnit.code, versions: [version] });
      }
    }
    return [...pairs.values()].sort((a, b) => a.received.name.localeCompare(b.received.name));
  });
}

const LARGEST = new Decimal("1e9");

/** 480 pieces that used up 96 kg give 0.2 kg for each piece. Null when the numbers make no sense. */
export function factorFrom(received: string, sent: string): string | null {
  try {
    const factor = parseQuantity(sent, 3).div(parseQuantity(received, 3)).toDecimalPlaces(9);
    return factor.gt(0) && factor.lt(LARGEST) ? factor.toFixed() : null;
  } catch (error) {
    if (error instanceof QuantityError) return null;
    throw error;
  }
}

export type NewConversion = {
  sourceItemId: string;
  receivedItemId: string;
  /** Only for the same item counted in another unit. Another item always comes back in its own unit. */
  unitId: string | null;
  factor: string;
  reason: string;
  /** The version the person was looking at; 0 for a new pair. */
  seen: number;
};

export async function saveConversion(
  me: Acting, input: NewConversion,
): Promise<"ok" | "notFound" | "otherUnitMissing" | "conversionExists" | "reasonMissing" | "tryAgain"> {
  const { sourceItemId, receivedItemId, factor } = input;
  const reason = input.reason || null;
  try {
    return await inCompany(me.actor, async (tx) => {
      const source = await tx.item.findUnique({ where: { id: sourceItemId }, include: { unit: true } });
      const received = await tx.item.findUnique({ where: { id: receivedItemId }, include: { unit: true } });
      if (!source || !received) return "notFound";
      const unit = sourceItemId === receivedItemId ? input.unitId && (await tx.unit.findUnique({ where: { id: input.unitId } })) : received.unit;
      if (!unit || (sourceItemId === receivedItemId && unit.id === source.unitId)) return "otherUnitMissing";

      const pair = { sourceItemId, receivedItemId, receivedUnitId: unit.id };
      const current = await tx.itemConversion.findFirst({ where: pair, orderBy: { version: "desc" } });
      if ((current?.version ?? 0) !== input.seen) return input.seen === 0 ? "conversionExists" : "tryAgain";
      const before = current ? new Decimal(current.factor).toFixed() : null;
      if (before === factor) return "ok";
      if (before && !reason) return "reasonMissing";

      const { id } = await tx.itemConversion.create({ data: { ...pair, factor, reason, companyId: me.companyId, createdBy: me.membershipId } });
      const words = { name: received.name, unit: unit.code, source: source.name, sourceUnit: source.unit.code };
      await log(tx, me, {
        action: before ? "conversion.update" : "conversion.create", entityType: "item_conversion", entityId: id,
        ...(before && { before: { factor: before } }), after: { ...words, factor, ...(reason && { reason }) },
      });
      return "ok";
    });
  } catch (error) {
    if (isTaken(error)) return "tryAgain"; // two people added the same version
    throw error;
  }
}

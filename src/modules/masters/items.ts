import { GoodsClass } from "@/generated/prisma/enums";
import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken } from "@/lib/db/errors";
import { id as readId, text } from "@/lib/form";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { changes, containing, nextCode, PAGE_SIZE, readCode } from "./shared";

export const GOODS_CLASSES = Object.values(GoodsClass);

/** An empty code means: number it for me. No unit means: keep the one it has. */
export type ItemDetails = {
  code: string; name: string; nameTa: string | null; unitId: string | null; goodsClass: GoodsClass; hsn: string | null; isActive: boolean;
};

export function readItem(form: FormData, isNew: boolean): ItemDetails | "nameMissing" | "unitMissing" | "hsnWrong" {
  const item = {
    code: readCode(form, 40),
    name: text(form, "name", 120),
    nameTa: text(form, "nameTa", 120) || null,
    unitId: readId(form, "unitId"),
    goodsClass: GOODS_CLASSES.find((name) => name === text(form, "goodsClass")) ?? "INPUT",
    hsn: text(form, "hsn", 20).replace(/\s/g, "") || null,
    isActive: isNew || form.has("isActive"),
  };
  if (!item.name) return "nameMissing";
  if (isNew && !item.unitId) return "unitMissing";
  if (item.hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(item.hsn)) return "hsnWrong";
  return item;
}

export type ItemRow = { id: string; code: string; name: string; nameTa: string | null; unit: string; goodsClass: GoodsClass; isActive: boolean };

/** Those in use come first. One extra row is read to know if there are more. */
export async function listItems(me: Acting, search: string, page: number): Promise<{ rows: ItemRow[]; more: boolean }> {
  const has = containing(search);
  const found = await inCompany(me.actor, (tx) =>
    tx.item.findMany({
      where: search ? { OR: [{ code: has }, { name: has }, { nameTa: has }] } : {},
      include: { unit: { select: { code: true } } },
      orderBy: [{ isActive: "desc" }, { name: "asc" }, { code: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    }),
  );
  return { rows: found.slice(0, PAGE_SIZE).map(({ unit, ...item }) => ({ ...item, unit: unit.code })), more: found.length > PAGE_SIZE };
}

export type ItemPage = Omit<ItemDetails, "unitId"> & { id: string; unitId: string; unit: string; unitLocked: boolean };

export async function readItemPage(me: Acting, id: string): Promise<ItemPage | null> {
  return inCompany(me.actor, async (tx) => {
    const item = await tx.item.findUnique({ where: { id }, include: { unit: { select: { code: true } } } });
    if (!item) return null;
    // The database decides; this only tells the person before they try.
    const either = { OR: [{ sourceItemId: id }, { receivedItemId: id }] };
    const used = (await tx.itemConversion.count({ where: either })) + (await tx.challanLine.count({ where: { itemId: id } })) + (await tx.receiptLine.count({ where: either }));
    return { ...item, unit: item.unit.code, unitLocked: used > 0 };
  });
}

/** For lists to choose from. */
export const chooseItems = (me: Acting) =>
  inCompany(me.actor, (tx) =>
    tx.item.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true, nameTa: true, unitId: true }, orderBy: { name: "asc" } }),
  );

const FIELDS = { code: true, name: true, nameTa: true, goodsClass: true, hsn: true, isActive: true, unitId: true, unit: { select: { code: true } } } as const;

async function unitCode(tx: Tx, id: string): Promise<string | undefined> {
  return (await tx.unit.findUnique({ where: { id }, select: { code: true } }))?.code;
}

/** The log shows the unit by its code. */
const forLog = ({ code, name, nameTa, goodsClass, hsn, isActive }: Omit<ItemDetails, "unitId">, unit: string) =>
  ({ code, name, nameTa, unit, goodsClass, hsn, isActive });

type Saved = { ok: true; id: string } | { ok: false; error: "notFound" | "unitMissing" | "codeTaken" | "unitLocked" };

/** Adds an item, or changes one when an id is given. */
export async function saveItem(me: Acting, id: string | null, details: ItemDetails): Promise<Saved> {
  try {
    return await inCompany(me.actor, async (tx) => {
      const old = id ? await tx.item.findUnique({ where: { id }, select: FIELDS }) : null;
      if (id && !old) return { ok: false, error: "notFound" };
      const unitId = details.unitId ?? old?.unitId;
      const unit = unitId && (await unitCode(tx, unitId));
      if (!unitId || !unit) return { ok: false, error: "unitMissing" };
      const code = details.code || old?.code || nextCode("I", await tx.item.findMany({ select: { code: true } }));
      const data = { ...details, code, unitId };
      const after = forLog(data, unit);

      if (!id || !old) {
        const added = await tx.item.create({ data: { ...data, companyId: me.companyId } });
        await log(tx, me, { action: "item.create", entityType: "item", entityId: added.id, after });
        return { ok: true, id: added.id };
      }
      const changed = changes(forLog(old, old.unit.code), after);
      if (changed) {
        await tx.item.update({ where: { id }, data });
        await log(tx, me, { action: "item.update", entityType: "item", entityId: id, before: { name: old.name, ...changed.before }, after: changed.after });
      }
      return { ok: true, id };
    });
  } catch (error) {
    if (isTaken(error)) return { ok: false, error: "codeTaken" };
    if (brokeRule(error, "unit of an item cannot change")) return { ok: false, error: "unitLocked" };
    throw error;
  }
}

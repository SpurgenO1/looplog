"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { factorFrom, saveConversion } from "@/modules/masters/conversions";
import { readItem, saveItem } from "@/modules/masters/items";

export const storeItem = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const isNew = !form.has("itemId");
  const item = readItem(form, isNew);
  if (typeof item === "string") return { error: item };
  const itemId = id(form, "itemId");
  if (!isNew && !itemId) return { error: "notFound" };
  const result = await saveItem(me, itemId, item);
  if (!result.ok) return { error: result.error };
  if (isNew) redirect(`/masters/items/${result.id}`);
  revalidatePath(`/masters/items/${result.id}`);
  return { done: "saved" };
});

export const storeConversion = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const [sourceItemId, receivedItemId] = [id(form, "sourceItemId"), id(form, "receivedItemId")];
  if (!sourceItemId) return { error: "notFound" };
  if (!receivedItemId) return { error: "itemMissing" };
  const factor = factorFrom(text(form, "receivedQuantity", 30), text(form, "sentQuantity", 30));
  if (!factor) return { error: "quantityWrong" };
  const result = await saveConversion(me, {
    sourceItemId, receivedItemId, factor, unitId: id(form, "unitId"), reason: text(form, "reason", 300), seen: Number(text(form, "seen", 6)) || 0,
  });
  if (result !== "ok") return { error: result };
  revalidatePath("/masters/items/[id]", "page");
  return { done: "saved" };
});

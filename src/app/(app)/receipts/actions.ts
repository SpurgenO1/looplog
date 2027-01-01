"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { addEntryPhoto } from "@/modules/challan/photos";
import { cancelEntry, correctLine, readEntryForm, readLine, saveEntry, type Refusal } from "@/modules/receipt/enter";

/** Shows the problem, or loads the entry again. */
function answer(result: { ok: true } | Refusal, done: NonNullable<FormState>["done"] = "saved"): FormState {
  if (!result.ok) return { error: result.error, line: result.line };
  revalidatePath("/receipts/[id]", "page");
  return { done };
}

export const enter = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const read = readEntryForm(form);
  if (!read.ok) return answer(read);
  const requestId = id(form, "requestId");
  if (!requestId) return { error: "notFound" };
  const saved = await saveEntry(me, requestId, read.input);
  if (!saved.ok) return answer(saved);
  redirect(`/receipts/${saved.id}`);
});

export const correct = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const lineId = id(form, "lineId");
  if (!lineId) return { error: "notFound" };
  const line = readLine(form, "0");
  return answer("ok" in line ? line : await correctLine(me, lineId, line, text(form, "reason", 300)));
});

export const cancel = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const receiptId = id(form, "receiptId");
  return receiptId ? answer(await cancelEntry(me, receiptId, text(form, "reason", 300))) : { error: "notFound" };
});

export const storePhoto = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const receiptId = id(form, "receiptId");
  return receiptId ? answer(await addEntryPhoto(me, receiptId, form.get("photo")), "photoAdded") : { error: "notFound" };
});

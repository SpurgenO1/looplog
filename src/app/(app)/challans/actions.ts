"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { JOB_WORKERS, memberAction, STAFF } from "@/modules/auth/current";
import { confirmGoods, readCountForm, recordSigned, settleDifference } from "@/modules/challan/confirm";
import { deleteDraft, readChallanForm, saveDraft, type Refusal } from "@/modules/challan/drafts";
import { cancelChallan, changeReturnDate, correctLine, issueChallan } from "@/modules/challan/issue";
import { addPhoto, removePhoto } from "@/modules/challan/photos";

/** Shows the problem, or loads the challan again. */
function answer(result: { ok: true } | Refusal, done: NonNullable<FormState>["done"] = "saved"): FormState {
  if (!result.ok) return { error: result.error, line: result.line };
  revalidatePath("/challans/[id]", "page");
  return { done };
}

export const storeDraft = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const read = readChallanForm(form);
  if (!read.ok) return answer(read);
  const [challanId, requestId] = [id(form, "challanId"), id(form, "requestId")];
  const which = challanId ? { id: challanId } : requestId && { requestId };
  if (!which) return { error: "notFound" };
  const saved = await saveDraft(me, which, read.input);
  if (!saved.ok) return answer(saved);
  revalidatePath("/challans/[id]", "page");
  redirect(`/challans/${saved.id}`);
});

export const dropDraft = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  if (!challanId) return { error: "notFound" };
  const result = await deleteDraft(me, challanId);
  if (!result.ok) return answer(result);
  redirect("/challans?status=DRAFT");
});

export const issue = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  return challanId ? answer(await issueChallan(me, challanId, text(form, "seen", 60))) : { error: "notFound" };
});

export const correct = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const lineId = id(form, "lineId");
  if (!lineId) return { error: "notFound" };
  return answer(await correctLine(me, { lineId, quantity: text(form, "quantity", 30), reason: text(form, "reason", 300), seen: text(form, "seen", 30) }));
});

export const cancel = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  return challanId ? answer(await cancelChallan(me, challanId, text(form, "reason", 300))) : { error: "notFound" };
});

export const storeReturnDate = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  return challanId ? answer(await changeReturnDate(me, challanId, text(form, "expectedReturnDate", 10))) : { error: "notFound" };
});

export const storePhoto = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  return challanId ? answer(await addPhoto(me, challanId, form.get("photo")), "photoAdded") : { error: "notFound" };
});

export const dropPhoto = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const photoId = id(form, "photoId");
  return photoId ? answer(await removePhoto(me, photoId)) : { error: "notFound" };
});

export const confirm = memberAction(JOB_WORKERS, async (me, form): Promise<FormState> => {
  const read = readCountForm(form);
  if (!read.ok) return answer(read);
  const result = await confirmGoods(me, read.input);
  if (!result.ok) return answer(result);
  revalidatePath("/challans/[id]", "page");
  redirect(`/challans/${read.input.challanId}`);
});

export const record = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const read = readCountForm(form);
  return answer(read.ok ? await recordSigned(me, read.input, form.get("photo")) : read);
});

export const settle = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const challanId = id(form, "challanId");
  return challanId ? answer(await settleDifference(me, { challanId, seen: text(form, "seen", 36), note: text(form, "note", 300) })) : { error: "notFound" };
});

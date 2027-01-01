"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { keepWithoutChallan, openAgain, readPicks, saveMatches, takeBackMatch, type Refusal } from "@/modules/matching/decide";

/** What every form on the matching screen sends. */
function readSeen(form: FormData) {
  const [requestId, entryId, jobWorkerId] = [id(form, "requestId"), id(form, "entryId"), id(form, "jobWorkerId")];
  return requestId && entryId && jobWorkerId ? { jobWorkerId, given: { requestId, entryId, seen: text(form, "seen", 60) } } : null;
}
/** The entry leaves the list when it is saved, so the page itself says that it was. */
function next(result: { ok: true } | Refusal, { jobWorkerId, given }: NonNullable<ReturnType<typeof readSeen>>): FormState {
  if (!result.ok) return { error: result.error, line: result.line };
  redirect(`/matching/${jobWorkerId}?saved=${given.entryId}`);
}

export const approve = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const sent = readSeen(form);
  return sent ? next(await saveMatches(me, { ...sent.given, picks: null }), sent) : { error: "notFound" };
});

export const choose = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const sent = readSeen(form);
  const picks = readPicks(form);
  return sent && picks ? next(await saveMatches(me, { ...sent.given, picks }), sent) : { error: "notFound" };
});

export const keep = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const sent = readSeen(form);
  const returnId = id(form, "returnId");
  return sent && returnId ? next(await keepWithoutChallan(me, { ...sent.given, returnId, note: text(form, "note", 300) }), sent) : { error: "notFound" };
});

/** These two stand on the screen of the inward entry. */
function answer(result: { ok: true } | Refusal): FormState {
  if (!result.ok) return { error: result.error };
  revalidatePath("/receipts/[id]", "page");
  return { done: "saved" };
}
export const undo = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const returnId = id(form, "returnId");
  return returnId ? answer(await takeBackMatch(me, returnId, text(form, "reason", 300))) : { error: "notFound" };
});

export const reopen = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const returnId = id(form, "returnId");
  return returnId ? answer(await openAgain(me, returnId, text(form, "reason", 300))) : { error: "notFound" };
});

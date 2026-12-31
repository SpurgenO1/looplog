"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { id } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { readJobWorker, saveJobWorker } from "@/modules/masters/job-workers";

export const storeJobWorker = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const isNew = !form.has("jobWorkerId");
  const details = readJobWorker(form, isNew);
  if (typeof details === "string") return { error: details };
  const jobWorkerId = id(form, "jobWorkerId");
  if (!isNew && !jobWorkerId) return { error: "notFound" };
  const result = await saveJobWorker(me, jobWorkerId, details);
  if (!result.ok) return { error: result.error };
  if (isNew) redirect("/masters/job-workers");
  revalidatePath(`/masters/job-workers/${result.id}`);
  return { done: "saved" };
});

"use server";

import { revalidatePath } from "next/cache";
import { id } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { readProcess, saveProcess } from "@/modules/masters/processes";

export const storeProcess = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const isNew = !form.has("processId");
  const process = readProcess(form, isNew);
  if (typeof process === "string") return { error: process };
  const processId = id(form, "processId");
  if (!isNew && !processId) return { error: "notFound" };
  const result = await saveProcess(me, processId, process);
  if (result !== "ok") return { error: result };
  revalidatePath("/masters/processes");
  return { done: "saved" };
});

"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/form-state";
import { memberAction, OWNER_ONLY } from "@/modules/auth/current";
import { changeLimit, readLimit } from "@/modules/deadline";

export const storeLimit = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const limit = readLimit(form);
  if (typeof limit === "string") return { error: limit };
  const result = await changeLimit(me, limit);
  if (result !== "ok") return { error: result };
  revalidatePath("/settings/limits");
  return { done: "saved" };
});

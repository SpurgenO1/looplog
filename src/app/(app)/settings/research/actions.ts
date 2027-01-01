"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/form-state";
import { memberAction, OWNER_ONLY } from "@/modules/auth/current";
import { changeConsent } from "@/modules/research";

export const storeConsent = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const allow = form.get("allow");
  if (allow !== "yes" && allow !== "no") return { error: "tryAgain" };
  await changeConsent(me, allow === "yes");
  revalidatePath("/settings/research");
  return { done: "saved" };
});

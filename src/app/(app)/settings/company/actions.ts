"use server";

import type { FormState } from "@/lib/form-state";
import { memberAction, OWNER_ONLY } from "@/modules/auth/current";
import { readCompany, updateCompany } from "@/modules/company";
import { revalidatePath } from "next/cache";

export const saveCompany = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const company = readCompany(form);
  if (typeof company === "string") return { error: company };
  await updateCompany(me, company);
  revalidatePath("/", "layout"); // the company name is shown at the top of every page
  return { done: "saved" };
});

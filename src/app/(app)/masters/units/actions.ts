"use server";

import { revalidatePath } from "next/cache";
import { commonUnitNames } from "@/i18n/units";
import { inCompany } from "@/lib/db";
import { id } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { memberAction, STAFF } from "@/modules/auth/current";
import { addCommonUnits, readUnit, saveUnit } from "@/modules/masters/units";

export const storeUnit = memberAction(STAFF, async (me, form): Promise<FormState> => {
  const unit = readUnit(form);
  if (typeof unit === "string") return { error: unit };
  const unitId = id(form, "unitId");
  if (form.has("unitId") && !unitId) return { error: "notFound" };
  const result = await saveUnit(me, unitId, unit);
  if (result !== "ok") return { error: result };
  revalidatePath("/masters/units");
  return { done: "saved" };
});

export const startUnits = memberAction(STAFF, async (me): Promise<FormState> => {
  const names = await commonUnitNames();
  await inCompany(me.actor, (tx) => addCommonUnits(tx, me, names));
  revalidatePath("/masters/units");
  return { done: "saved" };
});

"use server";

import type { FormState } from "@/lib/form-state";
import { changePassword } from "@/modules/auth/account";
import { EVERYONE, memberAction, requestFrom } from "@/modules/auth/current";

export const saveNewPassword = memberAction(EVERYONE, async (me, form): Promise<FormState> => {
  const result = await changePassword(me, {
    current: String(form.get("currentPassword") ?? ""),
    next: String(form.get("newPassword") ?? ""),
    address: (await requestFrom()).address,
  });
  return result === "ok" ? { done: "passwordChanged" } : { error: result };
});
